"""Avisos de sobra: "Vai faltar dinheiro" (leftover_short) e "Vai sobrar pouco" (leftover_low), por ciclo."""

from datetime import date
from typing import Any

from sqlalchemy import select

from financeiro.domain.enums import NoticeClosing
from financeiro.models import Notice
from tests.factories import create_transaction
from tests.leftover_samples import NOV_30, at, criterion, pix_fixa, save_balance


def _items(client, kind: str) -> list[dict[str, Any]]:
    return [item for item in client.get("/api/notices").json()["items"] if item["kind"] == kind]


def _open(client, kind: str) -> list[dict[str, Any]]:
    return [item for item in _items(client, kind) if item["closed_at"] is None]


def _filled(data: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in data.items() if value is not None}


def _keys(db) -> set[str]:
    db.expire_all()
    return set(db.scalars(select(Notice.key)))


def _change_fixa(client, description: str, **changes: Any) -> None:
    [rule] = [rule for rule in client.get("/api/recurring").json() if rule["description"] == description]
    body = {key: value for key, value in rule.items() if key != "id"} | changes
    response = client.put(f"/api/recurring/{rule['id']}", json=body)
    assert response.status_code == 200, response.text


def _freela(client, data: dict[str, Any]) -> dict[str, Any]:
    """Receita de R$ 200,00 em 08/12: o fim passa de -R$ 150,00 a R$ 50,00 (abaixo do limite de R$ 200,00)."""
    return create_transaction(
        client,
        data["income"]["id"],
        description="Freela",
        kind="income",
        amount_cents=20_000,
        date="2026-12-08",
        payment_method="pix",
    )


def test_short_notice_has_the_cycle_key_and_the_item(app, client, db):
    criterion(app, client)
    [notice] = _open(client, "leftover_short")
    assert _filled(notice["data"]) == {
        "horizon": "2026-12-24",
        "negative_on": "2026-12-10",
        "balance_cents": -15_000,
        "item_kind": "recurring",
        "description": "Aluguel",
    }
    assert _keys(db) == {"leftover:2026-12-24:short"}


def test_short_leaves_the_bell_and_low_comes_in_after_an_income(app, client, db):
    data = criterion(app, client)
    assert len(_open(client, "leftover_short")) == 1
    _freela(client, data)
    assert _items(client, "leftover_short") == []  # expirou: some do sino
    [low] = _open(client, "leftover_low")
    assert _filled(low["data"]) == {"horizon": "2026-12-24", "amount_cents": 5_000}
    assert "leftover:2026-12-24:low" in _keys(db)
    short = db.scalar(select(Notice).where(Notice.key == "leftover:2026-12-24:short"))
    assert short is not None
    assert short.closed_reason == NoticeClosing.EXPIRED  # situação que passou, não "Resolvido"


def test_short_comes_back_as_new_when_it_is_true_again(app, client):
    data = criterion(app, client)
    assert len(_open(client, "leftover_short")) == 1
    assert client.post("/api/notices/read", json={}).status_code == 200
    freela = _freela(client, data)
    assert _open(client, "leftover_short") == []
    assert client.delete(f"/api/transactions/{freela['id']}").status_code == 204
    [short] = _open(client, "leftover_short")
    assert short["read_at"] is None
    assert _open(client, "leftover_low") == []


def test_value_change_updates_the_notice_without_making_it_new(app, client):
    criterion(app, client)
    assert len(_open(client, "leftover_short")) == 1
    assert client.post("/api/notices/read", json={}).status_code == 200
    _change_fixa(client, "Aluguel", amount_cents=50_000)
    [short] = _open(client, "leftover_short")
    assert short["data"]["balance_cents"] == -20_000
    assert short["read_at"] is not None


def test_dismissed_notice_stays_out_in_the_cycle_and_returns_in_the_next(app, client, db):
    criterion(app, client)
    [short] = _open(client, "leftover_short")
    assert client.post(f"/api/notices/{short['id']}/close").status_code == 200
    assert _items(client, "leftover_short") == []
    assert _items(client, "leftover_short") == []  # a conferência seguinte não o traz de volta
    _change_fixa(client, "Salário", day_of_month=20)  # o horizonte passa a 19/12: outro ciclo
    [again] = _open(client, "leftover_short")
    assert again["id"] != short["id"]
    assert "leftover:2026-12-19:short" in _keys(db)


def test_invoice_item_data_for_another_person_card_and_overdue(app, client):
    data = criterion(app, client)
    picpay = data["picpay"]
    shared = {
        "name": picpay["name"],
        "limit_cents": picpay["limit_cents"],
        "closing_day": picpay["closing_day"],
        "due_day": picpay["due_day"],
        "paid_by_other": True,
    }
    assert client.put(f"/api/cards/{picpay['id']}", json=shared).status_code == 200
    save_balance(client, 20_000)  # a fatura de 07/12 já deixa o saldo em -R$ 100,00
    [short] = _open(client, "leftover_short")
    assert _filled(short["data"]) == {
        "horizon": "2026-12-24",
        "negative_on": "2026-12-07",
        "balance_cents": -10_000,
        "item_kind": "invoice",
        "card_id": picpay["id"],
        "card_name": "PicPay",
        "invoice_month": "2026-11",
        "paid_by_other": True,
        "due_date": "2026-12-07",
        "overdue": False,
    }
    at(app, date(2026, 12, 8))  # o banco cobrou em 07/12 e nenhum pagamento foi registrado
    save_balance(client, 10_000, "2026-12-08")
    [short] = _open(client, "leftover_short")
    assert (short["data"]["negative_on"], short["data"]["overdue"], short["data"]["due_date"]) == (
        "2026-12-08",
        True,
        "2026-12-07",
    )


def test_no_leftover_notice_without_balance(app, client, db):
    at(app, NOV_30)
    pix_fixa(client, "Aluguel", 45_000, 10, "2026-12")
    items = client.get("/api/notices").json()["items"]
    assert [item for item in items if item["kind"].startswith("leftover_")] == []
    assert not any(key.startswith("leftover:") for key in _keys(db))
