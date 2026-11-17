"""Detecções de cobrança pela API. Hoje é 27/10/2026: a conferência olha agosto, setembro e outubro."""

from datetime import date

import pytest

from financeiro.deps import get_today
from tests.factories import create_card, create_category, create_recurring, create_transaction


@pytest.fixture
def category(client) -> dict:
    return create_category(client)


def _notices(client, kind: str) -> list[dict]:
    return [item for item in client.get("/api/notices").json()["items"] if item["kind"] == kind]


def _open(client, kind: str) -> list[dict]:
    return [item for item in _notices(client, kind) if item["closed_at"] is None]


def _uber(client, category: dict, day: str) -> dict:
    return create_transaction(
        client, category["id"], description="UBER *TRIP", amount_cents=2_390, date=f"2026-10-{day}"
    )


def test_duplicate_charge_notice_and_deleting_one_closes_it(client, category):
    old, new = _uber(client, category, "10"), _uber(client, category, "11")
    [notice] = _open(client, "duplicate_charge")
    data = notice["data"]
    assert data["transaction_ids"] == [old["id"], new["id"]]
    assert (data["description"], data["amount_cents"]) == ("UBER *TRIP", 2_390)
    assert data["dates"] == ["2026-10-10", "2026-10-11"]
    assert client.delete(f"/api/transactions/{new['id']}").status_code == 204
    assert _open(client, "duplicate_charge") == []


def test_duplicate_out_of_the_window_leaves_the_bell(app, client, category):
    _uber(client, category, "10")
    _uber(client, category, "11")
    assert len(_open(client, "duplicate_charge")) == 1
    app.dependency_overrides[get_today] = lambda: date(2027, 1, 5)  # a janela passa a ser nov–jan
    assert _notices(client, "duplicate_charge") == []


def test_not_a_duplicate_never_comes_back(client, category):
    _uber(client, category, "10")
    _uber(client, category, "11")
    [notice] = _open(client, "duplicate_charge")
    assert client.post(f"/api/notices/{notice['id']}/close").status_code == 200
    assert _open(client, "duplicate_charge") == []
    assert len(_notices(client, "duplicate_charge")) == 1


def test_editing_breaks_the_pair_and_closes_it(client, category):
    _uber(client, category, "10")
    new = _uber(client, category, "11")
    assert len(_open(client, "duplicate_charge")) == 1
    body = {
        "description": "UBER *TRIP",
        "kind": "expense",
        "amount_cents": 2_490,
        "date": "2026-10-11",
        "category_id": category["id"],
        "payment_method": "pix",
    }
    assert client.put(f"/api/transactions/{new['id']}", json=body).status_code == 200
    assert _open(client, "duplicate_charge") == []


def test_price_increase_once_per_merchant_and_month(client, category):
    for day, amount in (("2026-08-05", 3_990), ("2026-09-05", 3_990), ("2026-10-05", 4_490)):
        create_transaction(client, category["id"], description="Streaming", amount_cents=amount, date=day)
    [notice] = _open(client, "price_increase")
    data = notice["data"]
    assert (data["previous_cents"], data["amount_cents"]) == (3_990, 4_490)
    assert (data["previous_month"], data["month"]) == ("2026-09", "2026-10")
    assert len(_notices(client, "price_increase")) == 1


def test_new_recurring_carries_the_fixa_draft(client, category):
    card = create_card(client)
    for day in ("2026-08-12", "2026-09-12", "2026-10-12"):
        create_transaction(
            client,
            category["id"],
            description="Spotify",
            amount_cents=2_190,
            date=day,
            payment_method="credit_card",
            card_id=card["id"],
        )
    [notice] = _open(client, "new_recurring")
    data = notice["data"]
    assert data["months"] == ["2026-08", "2026-09", "2026-10"]
    assert {key: data[key] for key in ("description", "amount_cents", "day_of_month", "start_month")} == {
        "description": "Spotify",
        "amount_cents": 2_190,
        "day_of_month": 12,
        "start_month": "2026-11",
    }
    assert (data["payment_method"], data["card_id"], data["category_id"]) == (
        "credit_card",
        card["id"],
        category["id"],
    )


def test_creating_the_fixa_closes_new_recurring(client, category):
    for day in ("2026-08-12", "2026-09-12", "2026-10-12"):
        create_transaction(client, category["id"], description="Spotify", amount_cents=2_190, date=day)
    assert len(_open(client, "new_recurring")) == 1
    create_recurring(client, category["id"], description="Spotify", amount_cents=2_190, start_month="2026-11")
    assert _open(client, "new_recurring") == []


def test_new_recurring_survives_the_turn_of_the_month(app, client, category):
    def spotify(day: str) -> None:
        create_transaction(client, category["id"], description="Spotify", amount_cents=2_190, date=day)

    for day in ("2026-08-12", "2026-09-12", "2026-10-12"):
        spotify(day)
    [before] = _open(client, "new_recurring")
    client.post("/api/notices/read", json={})
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 1)  # a cobrança de novembro ainda não veio
    [first_day] = _open(client, "new_recurring")
    assert (first_day["id"], first_day["read_at"] is not None) == (before["id"], True)
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 12)
    spotify("2026-11-12")
    [after] = _open(client, "new_recurring")
    assert (after["id"], after["read_at"] is not None) == (before["id"], True)
    assert after["data"]["months"] == ["2026-09", "2026-10", "2026-11"]
