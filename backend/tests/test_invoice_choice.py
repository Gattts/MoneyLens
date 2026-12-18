"""Fatura da compra: a fatura em que o banco cobrou vale mais que a data, em todo cálculo de fatura.

Hoje é 27/10/2026 (veja `conftest.TODAY`). O cartão do `card_with_purchases` fecha dia 10 e vence dia 17.
"""

from datetime import date

from financeiro.forecast.history import load_history
from financeiro.models import Transaction
from financeiro.services.card_payments import payable_invoices
from financeiro.services.leftover.items import invoice_items
from financeiro.services.limits import month_spent
from financeiro.services.notices.reminders import invoice_reminders
from tests.factories import create_card, create_category, create_transaction
from tests.invoice_samples import invoice_pdf, row, upload

SEPTEMBER, OCTOBER, NOVEMBER, DECEMBER = (date(2026, month, 1) for month in (9, 10, 11, 12))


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
