from datetime import date

import numpy as np
import pytest

from financeiro.forecast import BASE_ONNX, history, predict
from financeiro.forecast.features import FEATURE_VERSION
from financeiro.forecast.store import save_model
from tests.factories import (
    create_card,
    create_category,
    create_recurring,
    create_transaction,
    create_transactions,
)

METRICS = {"mae_model_cents": 1000, "mae_baseline_cents": 2000, "coverage_p90": 0.8, "months": 3}


@pytest.fixture(autouse=True)
def _clean_cache():
    predict.clear_cache()
    yield
    predict.clear_cache()


@pytest.fixture
def food(client):
    """Hoje (testes) é 27/10/2026. Histórico de agosto e setembro e R$ 100 gastos em outubro."""
    category = create_category(client, name="Comida fora", default_bucket="wants")
    for day in ("2026-08-10", "2026-09-10", "2026-10-05"):
        create_transaction(client, category["id"], amount_cents=10_000, date=day)
    return category


def _line(body: dict, category_id: int) -> dict:
    return next(item for item in body["categories"] if item["category_id"] == category_id)


def _fixed_prediction(monkeypatch, median: float, upper: float):
    """Saída fixa do modelo (em escala): os alertas não dependem dos números do modelo real."""
    monkeypatch.setattr(
        predict, "run_model", lambda _session, features: np.array([[median, upper]] * len(features))
    )


def test_forecast_with_the_base_model(client, food):
    response = client.get("/api/forecast")
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["month"], body["day"], body["source"]) == ("2026-10", 27, "base_model")
    line = _line(body, food["id"])
    assert (line["name"], line["spent_cents"]) == ("Comida fora", 10_000)
    assert line["p90_cents"] >= line["p50_cents"] >= line["spent_cents"]
    assert line["baseline_cents"] > 0
    assert body["total"]["spent_cents"] == 10_000


def test_own_model_is_used_when_saved(client, db, user, food):
    save_model(db, user.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    assert client.get("/api/forecast").json()["source"] == "model"


def test_model_of_an_old_feature_version_is_ignored(client, db, user, food):
    stale = save_model(db, user.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    stale.feature_version = FEATURE_VERSION - 1
    db.commit()
    assert client.get("/api/forecast").json()["source"] == "base_model"


def test_alert_when_spending_is_already_above_the_ceiling(client, monkeypatch, food):
    _fixed_prediction(monkeypatch, 0.0, 0.0)  # o modelo não espera mais nada: provável = teto = R$ 100
    line = _line(client.get("/api/forecast").json(), food["id"])
    assert (line["alert"], line["alert_reason"]) == (True, "above")
    assert line["p50_cents"] == 10_000  # nunca abaixo do comprometido


def test_alert_when_the_month_pace_goes_above_the_ceiling(client, monkeypatch, food):
    _fixed_prediction(monkeypatch, 0.0, 0.1)  # teto R$ 100 + R$ 10; ritmo: R$ 100 em 27 dias → R$ 114,81
    line = _line(client.get("/api/forecast").json(), food["id"])
    assert (line["alert"], line["alert_reason"]) == (True, "pace")


def test_no_alert_inside_the_range(client, monkeypatch, food):
    _fixed_prediction(monkeypatch, 0.5, 1.0)  # restante provável R$ 50, teto R$ 100 a mais
    line = _line(client.get("/api/forecast").json(), food["id"])
    assert (line["alert"], line["alert_reason"]) == (False, None)


def test_no_alert_before_day_seven_or_below_fifty_reais(client, app, monkeypatch, food):
    from financeiro.deps import get_today  # noqa: PLC0415

    _fixed_prediction(monkeypatch, 0.1, 0.2)
    app.dependency_overrides[get_today] = lambda: date(2026, 10, 6)
    assert _line(client.get("/api/forecast").json(), food["id"])["alert"] is False
    app.dependency_overrides[get_today] = lambda: date(2026, 10, 27)
    small = create_category(client, name="Banca", default_bucket="wants")
    create_transaction(client, small["id"], amount_cents=4_000, date="2026-10-20")
    assert _line(client.get("/api/forecast").json(), small["id"])["alert"] is False


def test_each_user_gets_only_their_own_model(client, other_client, db, user, second_user):
    """O modelo do outro usuário está quebrado: se fosse usado aqui, a previsão falharia."""
    save_model(db, user.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    save_model(db, second_user.id, b"nao e um modelo onnx", METRICS, trained_until=date(2026, 9, 1))
    assert client.get("/api/forecast").json()["source"] == "model"
    theirs = other_client.get("/api/forecast")
    assert theirs.status_code == 200
    assert theirs.json()["source"] == "base_model"  # modelo ilegível: volta para o base


def test_models_history_lists_only_my_versions(client, other_client, db, user):
    save_model(db, user.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    save_model(db, user.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    models = client.get("/api/forecast/models").json()
    assert [(item["version"], item["active"], item["trained_until"]) for item in models] == [
        (2, True, "2026-09"),
        (1, False, "2026-09"),
    ]
    assert models[0]["metrics"]["mae_model_cents"] == 1000
    assert "onnx" not in models[0]
    assert other_client.get("/api/forecast/models").json() == []


def test_reused_user_id_never_gets_the_previous_users_model(db):
    """No SQLite, excluir o usuário de maior id e criar outro reaproveita o id: o cache não pode misturar."""
    from financeiro.models import User  # noqa: PLC0415

    first = User(username="ana", username_key="ana", password_hash="x", is_admin=False)
    db.add(first)
    db.commit()
    save_model(db, first.id, BASE_ONNX.read_bytes(), METRICS, trained_until=date(2026, 9, 1))
    assert predict.forecast_month(db, first.id, date(2026, 10, 27)).source == "model"  # enche o cache
    reused_id = first.id
    db.delete(first)
    db.commit()
    second = User(username="bia", username_key="bia", password_hash="x", is_admin=False)
    db.add(second)
    db.commit()
    if second.id != reused_id:
        pytest.skip("este banco não reaproveita ids")
    save_model(db, second.id, b"modelo quebrado de outra pessoa", METRICS, trained_until=date(2026, 9, 1))
    assert predict.forecast_month(db, second.id, date(2026, 10, 27)).source == "base_model"


def test_forecast_says_how_many_closed_months_there_are(client, food):
    # agosto e setembro estão fechados; outubro é o mês atual e não conta
    assert client.get("/api/forecast").json()["history_months"] == 2


def test_forecast_without_history_has_zero_closed_months(client):
    assert client.get("/api/forecast").json()["history_months"] == 0


def test_committed_counts_card_invoice_and_entries_ahead(client, monkeypatch):
    """Hoje é 27/10. A compra de 15/09 num cartão que fecha 29 e vence 5 é paga em outubro; o Pix de
    30/10 já está lançado. Comprometido = 80 + 20 + 10; gasto até hoje = 80 + 20."""
    _fixed_prediction(monkeypatch, 0.0, 0.0)
    food = create_category(client, name="Comida fora", default_bucket="wants")
    card = create_card(client, closing_day=29, due_day=5)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    create_transaction(client, food["id"], amount_cents=8_000, date="2026-09-15", **on_card)
    create_transaction(client, food["id"], amount_cents=2_000, date="2026-10-05")
    create_transaction(client, food["id"], amount_cents=1_000, date="2026-10-30")
    body = client.get("/api/forecast").json()
    line = _line(body, food["id"])
    assert (line["spent_cents"], line["committed_cents"], line["p50_cents"]) == (10_000, 11_000, 11_000)
    assert body["total"]["committed_cents"] == 11_000
    assert line["alert_reason"] == "above"  # o comprometido já chegou ao máximo provável


def test_model_predicts_only_what_still_enters(client, monkeypatch, food):
    """Escala R$ 100 e R$ 100 comprometidos: restante provável R$ 20 e máximo R$ 40."""
    _fixed_prediction(monkeypatch, 0.2, 0.4)
    line = _line(client.get("/api/forecast").json(), food["id"])
    assert (line["committed_cents"], line["p50_cents"], line["p90_cents"]) == (10_000, 12_000, 14_000)


def test_statistic_gives_the_likely_value_when_it_beat_the_model_in_the_test(
    client, db, user, food, monkeypatch
):
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    worse = METRICS | {"mae_model_cents": 3_000, "mae_baseline_cents": 1_000}
    save_model(db, user.id, BASE_ONNX.read_bytes(), worse, trained_until=date(2026, 10, 1))
    body = client.get("/api/forecast").json()
    line = _line(body, food["id"])
    assert (body["source"], line["source"]) == ("statistic", "statistic")
    assert line["p50_cents"] == max(line["baseline_cents"], line["committed_cents"])
    assert line["p90_cents"] == max(10_000 + 9_000, line["p50_cents"])  # o máximo provável continua do modelo


@pytest.fixture
def investments(client):
    """Categoria do grupo Poupança: o lançamento nela é investimento."""
    return create_category(client, name="Investimentos", icon="📈", default_bucket="savings")


def _one_off_investments(client, category_id: int) -> None:
    for day in ("2026-08-10", "2026-09-10", "2026-10-05"):
        create_transaction(client, category_id, amount_cents=20_000, date=day)


def test_planned_investment_enters_only_by_the_fixa(client, monkeypatch, investments):
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    _one_off_investments(client, investments["id"])
    create_recurring(
        client,
        investments["id"],
        description="Aporte",
        amount_cents=50_000,
        day_of_month=30,
        payment_method="pix",
        start_month="2026-10",
    )
    body = client.get("/api/forecast").json()
    line = _line(body, investments["id"])
    assert (line["spent_cents"], line["committed_cents"], line["p50_cents"], line["p90_cents"]) == (
        0,
        50_000,
        50_000,
        50_000,
    )
    assert line["alert"] is False
    assert body["total"]["savings_cents"] == 50_000


def test_one_off_investments_stay_out_of_the_forecast(client, monkeypatch, investments):
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    _one_off_investments(client, investments["id"])
    body = client.get("/api/forecast").json()
    assert [line for line in body["categories"] if line["category_id"] == investments["id"]] == []
    assert (body["total"]["p50_cents"], body["total"]["savings_cents"]) == (0, 0)


def test_investment_installment_counts_like_a_fixa(client, monkeypatch, investments):
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    create_transactions(client, investments["id"], amount_cents=30_000, date="2026-09-20", installments=3)
    line = _line(client.get("/api/forecast").json(), investments["id"])
    assert (line["spent_cents"], line["committed_cents"], line["p50_cents"]) == (10_000, 10_000, 10_000)


def test_investment_fixa_on_the_card_counts_in_the_month_the_invoice_is_due(client, monkeypatch, investments):
    """A de 15/09, ainda a confirmar, vence em 05/10 e conta em outubro; a de 15/10 vence em novembro."""
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    card = create_card(client, closing_day=29, due_day=5)
    create_recurring(
        client,
        investments["id"],
        description="Aporte no cartão",
        amount_cents=50_000,
        day_of_month=15,
        payment_method="credit_card",
        card_id=card["id"],
        start_month="2026-09",
    )
    body = client.get("/api/forecast").json()
    line = _line(body, investments["id"])
    assert (line["spent_cents"], line["committed_cents"], line["p50_cents"]) == (0, 50_000, 50_000)
    assert body["total"]["savings_cents"] == 50_000


def test_investment_fixa_on_the_card_due_next_month_stays_out_of_this_forecast(
    client, monkeypatch, investments
):
    """A de 15/10 cai na fatura de outubro, que vence em 05/11: conta em novembro, não em outubro."""
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    card = create_card(client, closing_day=29, due_day=5)
    create_recurring(
        client,
        investments["id"],
        description="Aporte no cartão",
        amount_cents=50_000,
        day_of_month=15,
        payment_method="credit_card",
        card_id=card["id"],
        start_month="2026-10",
    )
    body = client.get("/api/forecast").json()
    assert [line for line in body["categories"] if line["category_id"] == investments["id"]] == []
    assert body["total"]["savings_cents"] == 0


def test_spending_and_planned_investment_in_one_category_add_up(client, monkeypatch):
    _fixed_prediction(monkeypatch, 0.0, 0.0)  # o modelo não espera mais nada dos gastos
    market = create_category(client)
    create_transaction(client, market["id"], amount_cents=10_000, date="2026-10-05")
    create_recurring(
        client,
        market["id"],
        description="Caixinha do mercado",
        amount_cents=5_000,
        day_of_month=30,
        payment_method="pix",
        start_month="2026-10",
        bucket="savings",
    )
    body = client.get("/api/forecast").json()
    assert len([line for line in body["categories"] if line["category_id"] == market["id"]]) == 1
    line = _line(body, market["id"])
    assert (line["committed_cents"], line["p50_cents"], line["p90_cents"]) == (15_000, 15_000, 15_000)
    assert body["total"]["savings_cents"] == 5_000


def test_history_skips_one_off_investments(client, db, user, investments):
    market = create_category(client)
    create_transaction(client, market["id"], amount_cents=10_000, date="2026-09-05")
    create_transaction(client, investments["id"], amount_cents=20_000, date="2026-09-10")  # aporte avulso
    create_transactions(client, investments["id"], amount_cents=30_000, date="2026-07-20", installments=3)
    until = date(2026, 10, 1)
    loaded = history.load_history(db, user.id, until)
    assert sorted((e.category_id, e.amount_cents, e.scheduled, e.savings) for e in loaded) == sorted(
        [(market["id"], 10_000, False, False)] + [(investments["id"], 10_000, True, True)] * 3
    )
    spending = history.spending_history(db, user.id, until)
    assert [(e.category_id, e.amount_cents) for e in spending] == [(market["id"], 10_000)]


def test_confirmed_investment_fixa_on_the_card_counts_in_the_month_the_invoice_is_due(
    client, monkeypatch, investments
):
    """Confirmada, a de 15/09 é da fatura de setembro, que vence em 05/10: já feita, conta em outubro."""
    _fixed_prediction(monkeypatch, 0.5, 0.9)
    card = create_card(client, closing_day=29, due_day=5)
    rule = create_recurring(
        client,
        investments["id"],
        description="Aporte no cartão",
        amount_cents=50_000,
        day_of_month=15,
        payment_method="credit_card",
        card_id=card["id"],
        start_month="2026-09",
    )
    confirmed = client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-09"})
    assert confirmed.status_code == 201, confirmed.text
    assert (confirmed.json()["date"], confirmed.json()["payment_month"]) == ("2026-09-15", "2026-10")
    body = client.get("/api/forecast").json()
    line = _line(body, investments["id"])
    assert (line["spent_cents"], line["committed_cents"], line["p50_cents"]) == (50_000, 50_000, 50_000)
    assert body["total"]["savings_cents"] == 50_000
