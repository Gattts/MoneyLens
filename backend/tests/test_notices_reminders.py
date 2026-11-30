"""Lembretes de vencimento: faturas ainda não pagas e fixas de despesa fora do cartão ainda não confirmadas.

O cartão padrão fecha dia 10 e vence dia 17; criado em 27/10 (hoje dos testes), o marco dele é 27/10. A compra
de 20/10 cai na fatura de novembro, que vence em 17/11.
"""

from datetime import date

import pytest

from financeiro.deps import get_today
from financeiro.models import CreditCard
from tests.factories import create_card, create_category, create_recurring, create_transaction


def at(app, day: date) -> None:
    app.dependency_overrides[get_today] = lambda: day


def _open(client, prefix: str) -> list[dict]:
    items = client.get("/api/notices").json()["items"]
    return [item for item in items if item["kind"].startswith(prefix) and item["closed_at"] is None]


def _filled(data: dict) -> dict:
    return {key: value for key, value in data.items() if value is not None}


@pytest.fixture
def nubank(client) -> dict:
    card = create_card(client)
    category = create_category(client)
    create_transaction(
        client,
        category["id"],
        description="Compra no cartão",
        amount_cents=7_880,
        date="2026-10-20",
        payment_method="credit_card",
        card_id=card["id"],
    )
    return card


def _pay(client, card: dict, paid_on: str, amount_cents: int) -> dict:
    body = {"invoice_month": "2026-11", "paid_on": paid_on, "amount_cents": amount_cents}
    response = client.post(f"/api/cards/{card['id']}/payments", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_invoice_due_in_two_days(app, client, nubank):
    at(app, date(2026, 11, 15))
    [notice] = _open(client, "invoice")
    assert notice["kind"] == "invoice_due_soon"
    assert _filled(notice["data"]) == {
        "card_id": nubank["id"],
        "card_name": "Nubank",
        "invoice_month": "2026-11",
        "due_date": "2026-11-17",
        "amount_cents": 7_880,
    }


def test_invoice_due_tomorrow_is_still_the_soon_notice(app, client, nubank):
    at(app, date(2026, 11, 15))
    [first] = _open(client, "invoice")
    at(app, date(2026, 11, 16))
    [second] = _open(client, "invoice")
    assert second["id"] == first["id"]


def _listed(client, prefix: str) -> list[dict]:
    """Abertos e fechados que o sino mostra."""
    return [item for item in client.get("/api/notices").json()["items"] if item["kind"].startswith(prefix)]


def test_the_previous_moment_leaves_the_bell(app, client, nubank):
    at(app, date(2026, 11, 15))
    assert [notice["kind"] for notice in _open(client, "invoice")] == ["invoice_due_soon"]
    at(app, date(2026, 11, 17))
    listed = [(item["kind"], item["closed_at"]) for item in _listed(client, "invoice")]
    assert listed == [("invoice_due_today", None)]


def test_paid_reminder_stays_in_the_bell_as_resolved(app, client, nubank):
    at(app, date(2026, 11, 17))
    _open(client, "invoice")
    _pay(client, nubank, "2026-11-17", 7_880)
    [paid] = _listed(client, "invoice")
    assert (paid["kind"], paid["closed_at"] is not None) == ("invoice_due_today", True)


def test_overdue_invoice_shows_what_is_left(app, client, nubank):
    at(app, date(2026, 11, 18))
    _pay(client, nubank, "2026-11-18", 3_000)
    [notice] = _open(client, "invoice")
    assert notice["kind"] == "invoice_overdue"
    assert notice["data"]["amount_cents"] == 4_880


def test_paying_the_invoice_closes_the_reminder(app, client, nubank):
    at(app, date(2026, 11, 17))
    assert len(_open(client, "invoice")) == 1
    _pay(client, nubank, "2026-11-17", 7_880)
    assert _open(client, "invoice") == []


def test_deleting_the_payment_reopens_the_reminder(app, client, nubank):
    at(app, date(2026, 11, 17))
    [before] = _open(client, "invoice")
    client.post("/api/notices/read", json={})
    [payment] = _pay(client, nubank, "2026-11-17", 7_880)["payments"]
    assert _open(client, "invoice") == []
    assert client.delete(f"/api/card-payments/{payment['id']}").status_code == 204
    [after] = _open(client, "invoice")
    assert after["id"] == before["id"]
    assert after["read_at"] is None


def test_no_reminder_for_zero_total_or_before_tracking(app, client, db):
    create_card(client, name="Vazio")
    late = create_card(client, name="Recente")
    category = create_category(client)
    create_transaction(
        client,
        category["id"],
        amount_cents=5_000,
        date="2026-10-20",
        payment_method="credit_card",
        card_id=late["id"],
    )
    db.get(CreditCard, late["id"]).payments_since = date(2026, 11, 20)
    db.commit()
    at(app, date(2026, 11, 17))
    assert _open(client, "invoice") == []


def test_archiving_the_card_closes_its_reminder(app, client, nubank):
    at(app, date(2026, 11, 17))
    assert len(_open(client, "invoice")) == 1
    body = {"name": "Nubank", "limit_cents": 300_000, "closing_day": 10, "due_day": 17, "archived": True}
    assert client.put(f"/api/cards/{nubank['id']}", json=body).status_code == 200
    assert _open(client, "invoice") == []


@pytest.fixture
def rent(client) -> dict:
    return create_recurring(client, create_category(client, name="Moradia")["id"], amount_cents=180_000)


def _recurring(client) -> set[tuple[str, str]]:
    return {(notice["kind"], notice["data"]["month"]) for notice in _open(client, "recurring")}


def test_recurring_reminders_by_occurrence_date(app, client, rent):
    at(app, date(2026, 11, 8))
    assert _recurring(client) == {("recurring_due_soon", "2026-11"), ("recurring_overdue", "2026-10")}
    [soon] = [notice for notice in _open(client, "recurring") if notice["kind"] == "recurring_due_soon"]
    assert _filled(soon["data"]) == {
        "rule_id": rent["id"],
        "description": "Aluguel",
        "month": "2026-11",
        "due_date": "2026-11-10",
        "amount_cents": 180_000,
    }


def test_recurring_due_today(app, client, rent):
    at(app, date(2026, 11, 10))
    assert ("recurring_due_today", "2026-11") in _recurring(client)


def test_overdue_recurring_only_within_31_days(app, client, rent):
    at(app, date(2026, 11, 11))
    assert _recurring(client) == {("recurring_overdue", "2026-11")}


def test_overdue_fixa_older_than_31_days_leaves_the_bell(app, client, rent):
    at(app, date(2026, 11, 10))
    assert ("recurring_overdue", "2026-10") in _recurring(client)
    at(app, date(2026, 11, 11))
    october = [item for item in _listed(client, "recurring") if item["data"]["month"] == "2026-10"]
    assert october == []


def test_card_and_income_recurring_have_no_reminder(app, client):
    card = create_card(client)
    create_recurring(
        client,
        create_category(client)["id"],
        description="Streaming",
        payment_method="credit_card",
        card_id=card["id"],
    )
    income = create_category(client, name="Salário", kind="income", default_bucket=None)
    create_recurring(client, income["id"], description="Salário", kind="income", payment_method="transfer")
    at(app, date(2026, 11, 10))
    assert _recurring(client) == set()


def test_confirming_closes_the_reminder(app, client, rent):
    at(app, date(2026, 11, 10))
    assert ("recurring_due_today", "2026-11") in _recurring(client)
    confirmed = client.post(f"/api/recurring/{rent['id']}/confirm", json={"month": "2026-11"})
    assert confirmed.status_code == 201, confirmed.text
    assert _recurring(client) == {("recurring_overdue", "2026-10")}


def test_deleting_the_fixa_closes_its_reminders(app, client, rent):
    at(app, date(2026, 11, 10))
    assert _recurring(client)
    assert client.delete(f"/api/recurring/{rent['id']}").status_code == 204
    assert _recurring(client) == set()


def test_reminder_uses_the_next_business_day_when_the_due_day_is_a_weekend(app, client):
    card = create_card(client, name="PicPay", closing_day=26, due_day=5)
    category = create_category(client)
    create_transaction(
        client,
        category["id"],
        amount_cents=31_905,
        date="2026-11-10",
        payment_method="credit_card",
        card_id=card["id"],
    )
    at(app, date(2026, 12, 5))  # sábado, o dia do contrato: o banco cobra na segunda, 07/12
    [notice] = _open(client, "invoice")
    assert (notice["kind"], notice["data"]["due_date"]) == ("invoice_due_soon", "2026-12-07")
    at(app, date(2026, 12, 6))
    assert [item["kind"] for item in _open(client, "invoice")] == ["invoice_due_soon"]
    at(app, date(2026, 12, 7))
    assert [item["kind"] for item in _open(client, "invoice")] == ["invoice_due_today"]
