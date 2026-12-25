"""Fatura da compra: a fatura em que o banco cobrou vale mais que a data, em todo cálculo de fatura.

Hoje é 27/10/2026 (veja `conftest.TODAY`). O cartão do `card_with_purchases` fecha dia 10 e vence dia 17.
"""

from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from financeiro.domain.enums import LimitAlertKind
from financeiro.forecast.history import load_history
from financeiro.models import CreditCard, LimitAlert, Transaction
from financeiro.services.card_payments import payable_invoices
from financeiro.services.invoice_choice import ONLY_CARD, TOO_FAR
from financeiro.services.leftover.items import invoice_items
from financeiro.services.limits import month_spent
from financeiro.services.notices.reminders import invoice_reminders
from tests.factories import (
    create_card,
    create_category,
    create_goal,
    create_limit,
    create_transaction,
    create_transactions,
)
from tests.invoice_samples import invoice_pdf, row, upload

SEPTEMBER, OCTOBER, NOVEMBER, DECEMBER = (date(2026, month, 1) for month in (9, 10, 11, 12))
FIELDS = ("description", "kind", "amount_cents", "date", "category_id", "payment_method", "card_id", "notes")


def _choose(db, transaction_id: int, month: date | None) -> None:
    """Grava a fatura escolhida direto no banco, sem passar pela rota de mover."""
    db.get(Transaction, transaction_id).invoice_month = month
    db.commit()


def _purchase_on(client, card_id: int, day: str) -> dict:
    listed = client.get("/api/transactions", params={"card_id": card_id}).json()
    return next(purchase for purchase in listed if purchase["date"] == day)


def _invoice(client, card_id: int, month: str) -> dict:
    response = client.get(f"/api/cards/{card_id}/invoice", params={"month": month})
    assert response.status_code == 200, response.text
    return response.json()


def _needs(client, month: str) -> int:
    response = client.get("/api/summary/month", params={"month": month})
    assert response.status_code == 200, response.text
    return response.json()["needs"]["total_cents"]


def _year_needs(client) -> list[int]:
    year = client.get("/api/summary/year", params={"year": 2026}).json()
    return [month["needs"]["total_cents"] for month in year["months"]]


def _move(client, transaction_id: int, month: str | None):
    return client.put(f"/api/transactions/{transaction_id}/invoice", json={"invoice_month": month})


def _moved(response) -> list[tuple[int, str | None]]:
    assert response.status_code == 200, response.text
    return [(item["id"], item["invoice_month"]) for item in response.json()]


def _totals(client, card_id: int, *months: str) -> list[int]:
    return [_invoice(client, card_id, month)["total_cents"] for month in months]


def _used(client, card_id: int) -> int:
    return next(card["used_cents"] for card in client.get("/api/cards").json() if card["id"] == card_id)


def test_moved_purchase_counts_in_the_chosen_invoice(client, db, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    assert _invoice(client, card_id, "2026-10")["total_cents"] == 10_000
    assert _invoice(client, card_id, "2026-11")["total_cents"] == 30_000

    _choose(db, purchase["id"], NOVEMBER)

    october, november = _invoice(client, card_id, "2026-10"), _invoice(client, card_id, "2026-11")
    assert october["total_cents"] == 0
    assert purchase["id"] not in [listed["id"] for listed in october["transactions"]]
    assert november["total_cents"] == 40_000
    assert purchase["id"] in [listed["id"] for listed in november["transactions"]]


def test_moved_purchase_uses_the_limit_of_the_open_invoice(client, db, card_with_purchases):
    """A fatura de outubro já venceu antes do marco e não ocupa limite; a de novembro está aberta."""
    card_id = card_with_purchases["id"]
    before = _used(client, card_id)
    _choose(db, _purchase_on(client, card_id, "2026-10-05")["id"], NOVEMBER)
    assert _used(client, card_id) == before + 10_000


def test_moved_purchase_has_the_payment_date_of_the_chosen_invoice(client, db, card_with_purchases):
    card_id = card_with_purchases["id"]
    _choose(db, _purchase_on(client, card_id, "2026-10-05")["id"], NOVEMBER)
    assert _purchase_on(client, card_id, "2026-10-05")["payment_date"] == "2026-11-17"


def test_moved_purchase_changes_the_payment_month(client, db, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    october, november, year = _needs(client, "2026-10"), _needs(client, "2026-11"), _year_needs(client)

    _choose(db, purchase["id"], NOVEMBER)

    assert _needs(client, "2026-10") == october - 10_000
    assert _needs(client, "2026-11") == november + 10_000
    moved_year = _year_needs(client)
    assert sum(moved_year) == sum(year)
    assert (moved_year[9], moved_year[10]) == (year[9] - 10_000, year[10] + 10_000)
    assert _purchase_on(client, card_id, "2026-10-05")["payment_month"] == "2026-11"


def test_purchase_moved_from_three_months_before_is_found(client, db, user):
    """No cartão que vence no mês seguinte ao fechamento, a compra de 29/09 movida para a fatura de novembro
    só é paga em dezembro: três meses depois da data, fora da janela por data das consultas."""
    card = create_card(client, name="Fecha 28", closing_day=28, due_day=5)
    market = create_category(client)
    purchase = create_transaction(
        client,
        market["id"],
        amount_cents=7_700,
        date="2026-09-29",
        payment_method="credit_card",
        card_id=card["id"],
    )
    assert purchase["payment_month"] == "2026-11"  # a fatura da data é a de outubro, que vence em 05/11

    _choose(db, purchase["id"], NOVEMBER)

    assert (_needs(client, "2026-11"), _needs(client, "2026-12")) == (0, 7_700)
    assert _year_needs(client)[10:] == [0, 7_700]
    assert month_spent(db, user.id, DECEMBER, date(2026, 12, 31)) == {market["id"]: 7_700}
    assert month_spent(db, user.id, NOVEMBER, date(2026, 12, 31)) == {}


def test_moved_purchase_goes_to_the_leftover_reminders_and_payable_invoices(
    client, db, user, card_with_purchases
):
    card_id = card_with_purchases["id"]
    _choose(db, _purchase_on(client, card_id, "2026-10-05")["id"], NOVEMBER)

    items = invoice_items(db, user.id, date(2026, 10, 27), date(2026, 12, 31))
    november = next(item for item in items if item.invoice and item.invoice.invoice_month == NOVEMBER)
    assert november.amount_cents == -40_000

    day = date(2026, 11, 16)  # a de novembro fechou em 10/11 e vence em 17/11
    reminders = [notice.data for notice in invoice_reminders(db, user.id, day)]
    assert [(data.invoice_month, data.amount_cents) for data in reminders] == [(NOVEMBER, 40_000)]
    payable = payable_invoices(db, user.id, day)
    assert [(invoice.invoice_month, invoice.remaining_cents) for invoice in payable] == [(NOVEMBER, 40_000)]


def test_invoice_dates_preview_keeps_moved_purchases(client, db, card_with_purchases):
    """Com o fechamento de novembro em 03/11, a compra de 05/11 iria para dezembro: a movida já está lá."""
    card_id = card_with_purchases["id"]
    category_id = _purchase_on(client, card_id, "2026-10-05")["category_id"]
    extra = create_transaction(
        client,
        category_id,
        amount_cents=5_000,
        date="2026-11-05",
        payment_method="credit_card",
        card_id=card_id,
    )
    body = {"invoice_month": "2026-11", "closing_date": "2026-11-03"}
    url = f"/api/cards/{card_id}/invoice-dates/preview"
    assert [moved["id"] for moved in client.post(url, json=body).json()["moved"]] == [extra["id"]]

    _choose(db, extra["id"], DECEMBER)

    assert client.post(url, json=body).json()["moved"] == []


def test_payments_from_credits_see_the_moved_purchase(client, db, card):
    """A fatura do PDF vence em 12/10 (a de outubro); a anterior, a de setembro, vence em 17/09.

    Setembro tem R$ 100 pagos à mão e a compra de R$ 50 movida para outubro: não deve nada. O "PAGAMENTO" de
    20/09, depois do vencimento dela, antecipa a fatura importada.
    """
    category = create_category(client)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    create_transaction(client, category["id"], amount_cents=10_000, date="2026-09-05", **on_card)
    moved = create_transaction(client, category["id"], amount_cents=5_000, date="2026-09-06", **on_card)
    _choose(db, moved["id"], OCTOBER)
    payment = {"invoice_month": "2026-09", "paid_on": "2026-09-15", "amount_cents": 10_000}
    assert client.post(f"/api/cards/{card['id']}/payments", json=payment).status_code == 201

    pdf = invoice_pdf(
        row("08 de set. 2026", "LOJA", "R$ 50,00"),
        row("20 de set. 2026", "PAGAMENTO ON LINE", "R$ 30,00", credit=True),
        total="R$ 50,00",
    )
    assert upload(client, card["id"], pdf).status_code == 201

    from_pdf = [
        (paid["amount_cents"], month)
        for month in ("2026-09", "2026-10")
        for paid in _invoice(client, card["id"], month)["payments"]
        if paid["source"] == "card_invoice"
    ]
    assert from_pdf == [(3_000, "2026-10")]


def test_purchase_moved_to_an_earlier_invoice_is_paid_before_its_date(client, db, user, card_with_purchases):
    """A compra de 05/12 é da fatura de dezembro; na de novembro, é paga em novembro, antes da data dela."""
    card_id = card_with_purchases["id"]
    category_id = _purchase_on(client, card_id, "2026-10-05")["category_id"]
    early = create_transaction(
        client,
        category_id,
        amount_cents=1_234,
        date="2026-12-05",
        payment_method="credit_card",
        card_id=card_id,
    )
    november = _needs(client, "2026-11")

    _choose(db, early["id"], NOVEMBER)

    assert _needs(client, "2026-11") == november + 1_234
    history = [(expense.month, expense.amount_cents) for expense in load_history(db, user.id, DECEMBER)]
    assert (NOVEMBER, 1_234) in history


def test_move_to_the_next_invoice_and_back(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")

    response = _move(client, purchase["id"], "2026-11")
    assert _moved(response) == [(purchase["id"], "2026-11")]
    assert response.json()[0]["payment_month"] == "2026-11"
    assert _totals(client, card_id, "2026-10", "2026-11") == [0, 40_000]

    assert _moved(_move(client, purchase["id"], None)) == [(purchase["id"], None)]
    assert _totals(client, card_id, "2026-10", "2026-11") == [10_000, 30_000]

    _move(client, purchase["id"], "2026-11")
    assert _moved(_move(client, purchase["id"], "2026-10")) == [(purchase["id"], None)]  # a fatura da data
    assert _totals(client, card_id, "2026-10", "2026-11") == [10_000, 30_000]


def test_move_is_idempotent(client, card_with_purchases):
    """O pedido diz a fatura, não a direção: repetir não leva a compra para dezembro."""
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")

    _move(client, purchase["id"], "2026-11")
    assert _moved(_move(client, purchase["id"], "2026-11")) == [(purchase["id"], "2026-11")]
    assert _totals(client, card_id, "2026-11", "2026-12") == [40_000, 10_000]


def test_move_to_the_previous_invoice(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-15")  # a fatura da data é a de novembro

    assert _moved(_move(client, purchase["id"], "2026-10")) == [(purchase["id"], "2026-10")]
    assert _totals(client, card_id, "2026-10", "2026-11") == [30_000, 10_000]


def test_move_too_far_is_refused(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")

    for month in ("2026-12", "2026-08"):
        response = _move(client, purchase["id"], month)
        assert response.status_code == 422, month
        assert response.json()["errors"] == [{"field": "invoice_month", "message": TOO_FAR}]
    assert _totals(client, card_id, "2026-10") == [10_000]


def test_move_of_a_purchase_off_card_is_refused(client):
    category = create_category(client)
    pix = create_transaction(client, category["id"], amount_cents=1_000, date="2026-10-05")

    response = _move(client, pix["id"], "2026-11")

    assert response.status_code == 422
    assert response.json()["errors"] == [{"field": "invoice_month", "message": ONLY_CARD}]


def test_moving_a_parcel_moves_the_next_ones(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    listed = client.get("/api/transactions", params={"card_id": card_id}).json()
    first, second, third = sorted(
        (item for item in listed if item["installment_total"] == 3),
        key=lambda item: item["installment_number"],
    )

    moved = _move(client, second["id"], "2027-01")
    assert _moved(moved) == [(second["id"], "2027-01"), (third["id"], "2027-02")]
    assert _totals(client, card_id, "2026-11", "2026-12", "2027-01", "2027-02") == [30_000, 0, 10_000, 10_000]
    assert _purchase_on(client, card_id, first["date"])["invoice_month"] is None

    assert _moved(_move(client, second["id"], None)) == [(second["id"], None), (third["id"], None)]
    assert _totals(client, card_id, "2026-12", "2027-01", "2027-02") == [10_000, 10_000, 0]


def _irregular_series(client, db) -> tuple[int, list[dict]]:
    """Cartão que fecha dia 30: a parcela de 28/02 cai no fechamento de fevereiro e vai para março.

    Compra de R$ 300 em 3x em 29/01/2026; pela data, as parcelas são de janeiro, março e março.
    """
    card = create_card(client, closing_day=30, due_day=7)
    category = create_category(client)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    parcels = create_transactions(
        client, category["id"], amount_cents=30_000, date="2026-01-29", installments=3, **on_card
    )
    calendar = db.get(CreditCard, card["id"]).calendar
    by_date = [calendar.invoice_month_for(date.fromisoformat(parcel["date"])) for parcel in parcels]
    assert by_date == [date(2026, 1, 1), date(2026, 3, 1), date(2026, 3, 1)]
    return card["id"], parcels


def test_back_returns_an_irregular_series_to_the_invoices_of_the_dates(client, db):
    card_id, (first, second, third) = _irregular_series(client, db)
    moved = _move(client, first["id"], "2026-02")
    assert _moved(moved) == [(first["id"], "2026-02"), (second["id"], None), (third["id"], "2026-04")]

    back = _move(client, first["id"], None)

    assert _moved(back) == [(first["id"], None), (second["id"], None), (third["id"], None)]
    assert _totals(client, card_id, "2026-01", "2026-02", "2026-03", "2026-04") == [10_000, 0, 20_000, 0]


def test_choosing_the_invoice_of_the_date_records_nothing_in_an_irregular_series(client, db):
    card_id, (first, second, third) = _irregular_series(client, db)

    chosen = _move(client, first["id"], "2026-01")

    assert _moved(chosen) == [(first["id"], None), (second["id"], None), (third["id"], None)]
    assert _totals(client, card_id, "2026-01", "2026-02", "2026-03") == [10_000, 0, 20_000]


def test_changing_the_date_of_a_moved_parcel_brings_the_next_ones_back(client, card_with_purchases):
    """P-C: mudar a data de uma parcela movida é o "Voltar": ela e as seguintes voltam à fatura da data."""
    card_id = card_with_purchases["id"]
    listed = client.get("/api/transactions", params={"card_id": card_id}).json()
    _, second, third = sorted(
        (item for item in listed if item["installment_total"] == 3),
        key=lambda item: item["installment_number"],
    )
    _moved(_move(client, second["id"], "2027-01"))

    body = {field: second[field] for field in FIELDS} | {"date": "2026-11-21"}
    response = client.put(f"/api/transactions/{second['id']}", json=body)
    assert response.status_code == 200, response.text

    assert response.json()["invoice_month"] is None
    assert _purchase_on(client, card_id, third["date"])["invoice_month"] is None
    assert _totals(client, card_id, "2026-12", "2027-01", "2027-02") == [10_000, 10_000, 0]


def test_editing_the_date_forgets_the_choice(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    fields = ("description", "kind", "amount_cents", "date", "category_id", "payment_method", "card_id")
    body = {field: purchase[field] for field in (*fields, "notes")}
    url = f"/api/transactions/{purchase['id']}"

    _move(client, purchase["id"], "2026-11")
    kept = client.put(url, json=body | {"description": "Outra", "amount_cents": 12_345, "notes": "obs"})
    assert kept.json()["invoice_month"] == "2026-11"

    assert client.put(url, json=body | {"date": "2026-10-06"}).json()["invoice_month"] is None

    _move(client, purchase["id"], "2026-11")
    other_card = create_card(client, name="Outro")
    assert client.put(url, json=body | {"card_id": other_card["id"]}).json()["invoice_month"] is None

    client.put(url, json=body)
    _move(client, purchase["id"], "2026-11")
    pix = body | {"payment_method": "pix", "card_id": None}
    assert client.put(url, json=pix).json()["invoice_month"] is None


def test_manual_move_takes_over_an_imported_choice(client, db, card_with_purchases):
    """A escolha marcada por uma importação passa a ser da pessoa quando ela move à mão (mesmo à mesma)."""
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    pdf = invoice_pdf(row("05 de set. 2026", "LOJA", "R$ 50,00"), total="R$ 50,00")
    imported = upload(client, card_id, pdf)
    stored = db.get(Transaction, purchase["id"])
    stored.invoice_month, stored.invoice_import_id = NOVEMBER, imported.json()["id"]
    db.commit()

    assert _moved(_move(client, purchase["id"], "2026-11")) == [(purchase["id"], "2026-11")]

    db.refresh(stored)
    assert (stored.invoice_month, stored.invoice_import_id) == (NOVEMBER, None)


# Banca 15 (testador): limite, Painel e tetos com a compra movida; o que a edição e o modelo guardam.


def test_purchase_moved_out_of_a_closed_invoice_uses_the_limit_once(client):
    """Fecha 25, vence 5, criado hoje (27/10): a de outubro fechou em 25/10, vence em 05/11 e ocupa limite."""
    card = create_card(client, name="Fecha 25", closing_day=25, due_day=5)
    category = create_category(client)
    purchase = create_transaction(
        client,
        category["id"],
        amount_cents=10_000,
        date="2026-10-20",
        payment_method="credit_card",
        card_id=card["id"],
    )
    assert _used(client, card["id"]) == 10_000

    assert _move(client, purchase["id"], "2026-11").status_code == 200

    assert _used(client, card["id"]) == 10_000


def test_advance_on_the_open_invoice_counts_the_moved_purchase(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    assert _move(client, _purchase_on(client, card_id, "2026-10-05")["id"], "2026-11").status_code == 200
    payment = {"invoice_month": "2026-11", "paid_on": "2026-10-27", "amount_cents": 40_000}
    assert client.post(f"/api/cards/{card_id}/payments", json=payment).status_code == 201

    # novembro 400 (com a movida) + dezembro 100 + janeiro 100 − 400 antecipados
    assert _used(client, card_id) == 20_000


def test_partly_paid_invoice_with_the_moved_purchase_splits_the_month(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    assert _move(client, _purchase_on(client, card_id, "2026-10-05")["id"], "2026-11").status_code == 200
    payment = {"invoice_month": "2026-11", "paid_on": "2026-10-27", "amount_cents": 30_000}
    assert client.post(f"/api/cards/{card_id}/payments", json=payment).status_code == 201

    needs = client.get("/api/summary/month", params={"month": "2026-11"}).json()["needs"]

    assert (needs["realized_cents"], needs["pending_cents"], needs["total_cents"]) == (30_000, 10_000, 40_000)


def test_move_records_the_limit_alert(client, db, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    create_limit(client, purchase["category_id"], amount_cents=40_000)  # novembro: 300 de 400

    assert _move(client, purchase["id"], "2026-11").status_code == 200

    kinds = db.scalars(select(LimitAlert.kind).where(LimitAlert.month == NOVEMBER)).all()
    assert LimitAlertKind.REACHED_100 in kinds


def test_editing_the_category_keeps_the_choice(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    purchase = _purchase_on(client, card_id, "2026-10-05")
    assert _move(client, purchase["id"], "2026-11").status_code == 200
    other = create_category(client, name="Farmácia")
    body = {field: purchase[field] for field in FIELDS} | {"category_id": other["id"]}

    edited = client.put(f"/api/transactions/{purchase['id']}", json=body)

    assert edited.status_code == 200, edited.text
    assert edited.json()["invoice_month"] == "2026-11"


def test_editing_the_goal_keeps_the_choice(client, card):
    savings = create_category(client, name="Investimento", default_bucket="savings")
    first, second = create_goal(client), create_goal(client, name="Viagem")
    purchase = create_transaction(
        client,
        savings["id"],
        amount_cents=5_000,
        date="2026-10-05",
        payment_method="credit_card",
        card_id=card["id"],
        bucket="savings",
        goal_id=first["id"],
    )
    assert _move(client, purchase["id"], "2026-11").status_code == 200
    body = {field: purchase[field] for field in FIELDS} | {"bucket": "savings", "goal_id": second["id"]}

    edited = client.put(f"/api/transactions/{purchase['id']}", json=body)

    assert edited.status_code == 200, edited.text
    assert (edited.json()["goal_id"], edited.json()["invoice_month"]) == (second["id"], "2026-11")


def test_model_refuses_invoice_month_off_card(client, db):
    """O banco dos testes nasce dos modelos: o CHECK do modelo recusa a fatura escolhida fora do cartão."""
    category = create_category(client)
    pix = create_transaction(client, category["id"], amount_cents=1_000, date="2026-10-05")
    db.get(Transaction, pix["id"]).invoice_month = NOVEMBER
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_move_without_the_field_is_refused(client, card_with_purchases):
    purchase = _purchase_on(client, card_with_purchases["id"], "2026-10-05")
    assert _move(client, purchase["id"], "2026-11").status_code == 200

    response = client.put(f"/api/transactions/{purchase['id']}/invoice", json={})

    assert response.status_code == 422
    assert _purchase_on(client, card_with_purchases["id"], "2026-10-05")["invoice_month"] == "2026-11"


def test_move_two_invoices_from_the_date_after_a_move_is_refused(client, card_with_purchases):
    """A distância é medida da fatura da data, mesmo depois de mover."""
    purchase = _purchase_on(client, card_with_purchases["id"], "2026-10-05")
    assert _move(client, purchase["id"], "2026-11").status_code == 200

    assert _move(client, purchase["id"], "2026-12").status_code == 422
    assert _purchase_on(client, card_with_purchases["id"], "2026-10-05")["invoice_month"] == "2026-11"


def _series(client, card_id: int) -> list[dict]:
    listed = client.get("/api/transactions", params={"card_id": card_id}).json()
    return sorted(
        (item for item in listed if item["installment_total"] == 3), key=lambda i: i["installment_number"]
    )


def test_editing_a_moved_parcel_without_changing_the_date_keeps_the_choice(client, card_with_purchases):
    """O P-C vale só para a data: trocar a descrição da parcela movida não devolve a série."""
    card_id = card_with_purchases["id"]
    _, second, _ = _series(client, card_id)
    _moved(_move(client, second["id"], "2027-01"))

    body = {field: second[field] for field in FIELDS} | {"description": "Outra", "notes": "obs"}
    response = client.put(f"/api/transactions/{second['id']}", json=body)
    assert response.status_code == 200, response.text

    assert [item["invoice_month"] for item in _series(client, card_id)] == [None, "2027-01", "2027-02"]


def test_changing_the_date_of_a_parcel_that_was_not_moved_keeps_the_next_ones_moved(
    client, card_with_purchases
):
    """Só a parcela movida faz o "Voltar": a 1ª, na fatura da data, muda de data sem trazer as seguintes."""
    card_id = card_with_purchases["id"]
    first, second, _ = _series(client, card_id)
    _moved(_move(client, second["id"], "2027-01"))

    body = {field: first[field] for field in FIELDS} | {"date": "2026-10-21"}
    response = client.put(f"/api/transactions/{first['id']}", json=body)
    assert response.status_code == 200, response.text

    assert [item["invoice_month"] for item in _series(client, card_id)] == [None, "2027-01", "2027-02"]
