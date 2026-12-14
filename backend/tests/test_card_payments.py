from datetime import date

import pytest
from sqlalchemy import select

from financeiro.deps import get_today
from financeiro.domain.enums import PaymentMethod, PaymentSource
from financeiro.domain.statements import ParsedStatement, ParsedStatementLine, StatementNature
from financeiro.models import CardPayment, CreditCard, InvoiceLine
from financeiro.services.card_payments import payable_invoices
from financeiro.services.invoices.statement_importer import import_statement
from tests.factories import create_card, create_category, create_transaction
from tests.invoice_samples import LOJA, PAYMENT, UBER, invoice_pdf, row, upload

TRACKED = date(2026, 9, 1)


def _track_from(db, card_id: int, since: date = TRACKED) -> None:
    card = db.get(CreditCard, card_id)
    card.payments_since = since
    db.commit()


def _pay(db, card_id: int, month: date, cents: int, paid_on: date) -> CardPayment:
    card = db.get(CreditCard, card_id)
    payment = CardPayment(
        user_id=card.user_id,
        card_id=card_id,
        invoice_month=month,
        paid_on=paid_on,
        amount_cents=cents,
        source=PaymentSource.MANUAL,
    )
    db.add(payment)
    db.commit()
    return payment


def _card(client, card_id: int) -> dict:
    return next(card for card in client.get("/api/cards").json() if card["id"] == card_id)


def _invoice(client, card_id: int, month: str) -> dict:
    return client.get(f"/api/cards/{card_id}/invoice", params={"month": month}).json()


def test_overdue_invoice_keeps_using_the_limit(client, db, card_with_purchases):
    """Hoje 27/10: a fatura de outubro (R$ 100) venceu em 19/10 (17/10 é sábado) sem pagamento registrado."""
    _track_from(db, card_with_purchases["id"])
    assert _card(client, card_with_purchases["id"])["used_cents"] == 60_000
    october = _invoice(client, card_with_purchases["id"], "2026-10")
    assert (october["status"], october["paid_cents"], october["remaining_cents"]) == ("overdue", 0, 10_000)


def test_payment_before_due_frees_the_limit(client, db):
    """Fecha dia 20 e vence dia 30: em 27/10 a fatura de outubro fechou e ainda não venceu."""
    card = create_card(client, closing_day=20, due_day=30)
    category = create_category(client)
    create_transaction(
        client,
        category["id"],
        amount_cents=10_000,
        date="2026-10-05",
        payment_method="credit_card",
        card_id=card["id"],
    )
    _track_from(db, card["id"])
    assert (_card(client, card["id"])["used_cents"], _invoice(client, card["id"], "2026-10")["status"]) == (
        10_000,
        "closed",
    )
    _pay(db, card["id"], date(2026, 10, 1), 10_000, date(2026, 10, 25))
    october = _invoice(client, card["id"], "2026-10")
    assert (october["status"], october["paid_on"], october["remaining_cents"]) == ("paid", "2026-10-25", 0)
    assert _card(client, card["id"])["used_cents"] == 0


def test_partial_payment_shows_remaining(client, db, card_with_purchases):
    _track_from(db, card_with_purchases["id"])
    _pay(db, card_with_purchases["id"], date(2026, 10, 1), 4_000, date(2026, 10, 16))
    october = _invoice(client, card_with_purchases["id"], "2026-10")
    assert (october["status"], october["paid_cents"], october["remaining_cents"]) == (
        "partially_paid",
        4_000,
        6_000,
    )
    assert _card(client, card_with_purchases["id"])["used_cents"] == 56_000


def test_invoice_lists_its_payments(client, db, card_with_purchases):
    _track_from(db, card_with_purchases["id"])
    first = _pay(db, card_with_purchases["id"], date(2026, 10, 1), 4_000, date(2026, 10, 16))
    second = _pay(db, card_with_purchases["id"], date(2026, 10, 1), 6_000, date(2026, 10, 20))
    october = _invoice(client, card_with_purchases["id"], "2026-10")
    assert october["payments"] == [
        {"id": first.id, "paid_on": "2026-10-16", "amount_cents": 4_000, "source": "manual"},
        {"id": second.id, "paid_on": "2026-10-20", "amount_cents": 6_000, "source": "manual"},
    ]
    assert (october["status"], october["paid_on"]) == ("paid", "2026-10-20")


def test_new_card_tracks_payments_from_today(client, db):
    card = create_card(client)
    assert db.scalar(select(CreditCard.payments_since).where(CreditCard.id == card["id"])) == date(
        2026, 10, 27
    )


def _pay_by_api(client, card_id: int, **overrides):
    body = {"invoice_month": "2026-10", "paid_on": "2026-10-16", "amount_cents": 10_000} | overrides
    return client.post(f"/api/cards/{card_id}/payments", json=body)


def test_manual_payment_marks_the_invoice_and_can_be_deleted(client, db, card_with_purchases):
    _track_from(db, card_with_purchases["id"])
    response = _pay_by_api(client, card_with_purchases["id"])
    assert response.status_code == 201, response.text
    october = response.json()
    assert (october["month"], october["status"], october["paid_on"]) == ("2026-10", "paid", "2026-10-16")
    [payment] = october["payments"]
    assert payment["source"] == "manual"
    assert client.delete(f"/api/card-payments/{payment['id']}").status_code == 204
    assert _invoice(client, card_with_purchases["id"], "2026-10")["status"] == "overdue"


def test_open_invoice_accepts_a_prepayment(client, card_with_purchases):
    response = _pay_by_api(
        client, card_with_purchases["id"], invoice_month="2026-11", paid_on="2026-10-27", amount_cents=12_000
    )
    assert response.status_code == 201, response.text
    november = response.json()
    assert (november["status"], november["paid_cents"], november["remaining_cents"]) == (
        "open",
        12_000,
        18_000,
    )


def test_future_invoice_cannot_be_paid(client, card_with_purchases):
    response = _pay_by_api(client, card_with_purchases["id"], invoice_month="2026-12", paid_on="2026-10-27")
    assert response.status_code == 422
    assert response.json()["errors"] == [
        {"field": "invoice_month", "message": "Esta fatura ainda não abriu."}
    ]


def test_payment_dated_after_today_is_refused(client, card_with_purchases):
    response = _pay_by_api(client, card_with_purchases["id"], paid_on="2026-10-28")
    assert response.status_code == 422
    assert response.json()["errors"] == [
        {"field": "paid_on", "message": "A data do pagamento não pode ser depois de hoje."}
    ]


@pytest.mark.parametrize(("cents", "expected"), [(30_000, ("paid", 0)), (12_000, ("partially_paid", 18_000))])
def test_prepaid_invoice_is_paid_or_partially_paid_after_closing(
    app, client, card_with_purchases, cents, expected
):
    prepaid = _pay_by_api(
        client, card_with_purchases["id"], invoice_month="2026-11", paid_on="2026-10-27", amount_cents=cents
    )
    assert prepaid.status_code == 201, prepaid.text
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 11)  # fechou em 10/11
    november = _invoice(client, card_with_purchases["id"], "2026-11")
    assert (november["status"], november["remaining_cents"]) == expected


def test_prepayment_frees_the_limit_only_up_to_the_open_invoice(client, card_with_purchases):
    card_id = card_with_purchases["id"]
    _pay_by_api(client, card_id, invoice_month="2026-11", paid_on="2026-10-27", amount_cents=12_000)
    assert _card(client, card_id)["used_cents"] == 38_000
    _pay_by_api(client, card_id, invoice_month="2026-11", paid_on="2026-10-27", amount_cents=30_000)
    assert _card(client, card_id)["used_cents"] == 20_000  # 42 mil pagos, mas a aberta só tem 30 mil


def test_payment_date_before_the_invoice_period_is_refused(client, card_with_purchases):
    response = _pay_by_api(client, card_with_purchases["id"], paid_on="2026-09-09")
    assert response.status_code == 422
    assert response.json()["errors"] == [
        {"field": "paid_on", "message": "A data é anterior ao período desta fatura."}
    ]


def test_zero_amount_is_refused(client, card_with_purchases):
    response = _pay_by_api(client, card_with_purchases["id"], amount_cents=0)
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "amount_cents"


def test_archived_card_still_records_payments(client, card_with_purchases):
    archived = {"name": "Nubank", "limit_cents": 300_000, "closing_day": 10, "due_day": 17, "archived": True}
    assert client.put(f"/api/cards/{card_with_purchases['id']}", json=archived).status_code == 200
    assert _pay_by_api(client, card_with_purchases["id"]).status_code == 201


def test_card_with_payment_cannot_be_deleted(client):
    card = create_card(client, name="Sem compras")
    assert _pay_by_api(client, card["id"], amount_cents=100).status_code == 201
    response = client.delete(f"/api/cards/{card['id']}")
    assert response.status_code == 409


def _upload_with_payment(client, card_id: int) -> dict:
    """A fatura que vence 12/10 (a de outubro, prevista para 17/10) traz o crédito "PAGAMENTO ON LINE"
    (R$ 100,00 em 07/09), que paga a fatura anterior, a de setembro (vence 17/09)."""
    response = upload(client, card_id, invoice_pdf(UBER, LOJA, PAYMENT))
    assert response.status_code == 201, response.text
    return response.json()


def test_next_invoice_registers_the_payment_of_the_previous_one(client, db, card, transport):
    _track_from(db, card["id"], date(2026, 8, 1))
    body = _upload_with_payment(client, card["id"])
    september = _invoice(client, card["id"], "2026-09")
    [payment] = september["payments"]
    assert (payment["paid_on"], payment["amount_cents"], payment["source"]) == (
        "2026-09-07",
        10_000,
        "card_invoice",
    )
    line = next(line for line in body["lines"] if line["skip_reason"] == "payment")
    assert line["payment_id"] == payment["id"]
    assert all(other["payment_id"] is None for other in body["lines"] if other is not line)


def test_payment_from_an_invoice_is_removed_only_by_undoing_the_import(client, db, card, transport):
    _track_from(db, card["id"], date(2026, 8, 1))
    body = _upload_with_payment(client, card["id"])
    [payment] = _invoice(client, card["id"], "2026-09")["payments"]
    refused = client.delete(f"/api/card-payments/{payment['id']}")
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Desfaça a importação da fatura para tirar este pagamento."
    assert client.delete(f"/api/invoice-imports/{body['id']}").status_code == 204
    assert _invoice(client, card["id"], "2026-09")["payments"] == []


def test_payment_of_an_invoice_before_the_mark_changes_nothing(client, card, transport):
    """O cartão acompanha pagamentos desde hoje (27/10): a fatura de setembro venceu antes do marco."""
    used_before = _card(client, card["id"])["used_cents"]
    _upload_with_payment(client, card["id"])
    september = _invoice(client, card["id"], "2026-09")
    assert (september["status"], len(september["payments"])) == ("paid_before_tracking", 1)
    assert _card(client, card["id"])["used_cents"] == used_before


def _closed_invoice_card(client, db, name: str = "Inter", cents: int = 12_345) -> dict:
    """Fecha dia 20 e vence dia 30: em 27/10 a fatura de outubro já fechou e ainda não venceu."""
    card = create_card(client, name=name, closing_day=20, due_day=30)
    category = create_category(client, name=f"Compras {name}")
    create_transaction(
        client,
        category["id"],
        amount_cents=cents,
        date="2026-10-05",
        payment_method="credit_card",
        card_id=card["id"],
    )
    _track_from(db, card["id"])
    return card


def _statement_with(db, user, *lines: ParsedStatementLine) -> int:
    parsed = ParsedStatement("nubank", "ANA SOUZA", date(2026, 10, 1), date(2026, 10, 27), list(lines))
    statement, _ = import_statement(db, user.id, parsed)
    return statement.id


def _pix(description: str, cents: int, day: int = 26, nature: StatementNature = StatementNature.OUTFLOW):
    method = PaymentMethod.TRANSFER if nature is StatementNature.CARD_PAYMENT else PaymentMethod.PIX
    return ParsedStatementLine(1, date(2026, 10, day), nature, False, description, description, cents, method)


def _first_line(client, statement_id: int) -> dict:
    return client.get(f"/api/invoice-imports/{statement_id}").json()["lines"][0]


def test_pix_matching_an_invoice_becomes_a_payment_suggestion(client, db, user):
    card = _closed_invoice_card(client, db)
    line = _first_line(client, _statement_with(db, user, _pix("BANCO INTER", 12_345)))
    assert (line["status"], line["skip_reason"]) == ("skipped", "card_payment")
    assert line["payment_suggestion"] == {
        "card_id": card["id"],
        "card_name": "Inter",
        "invoice_month": "2026-10",
        "due_date": "2026-10-30",
    }


def test_pix_of_another_amount_is_not_a_suggestion(client, db, user):
    _closed_invoice_card(client, db)
    line = _first_line(client, _statement_with(db, user, _pix("BANCO INTER", 12_344)))
    assert (line["status"], line["payment_suggestion"]) == ("pending", None)


def test_card_payment_line_without_a_matching_invoice_has_no_suggestion(client, db, user):
    _closed_invoice_card(client, db)
    statement = _statement_with(
        db, user, _pix("Pagamento de fatura", 99_900, nature=StatementNature.CARD_PAYMENT)
    )
    line = _first_line(client, statement)
    assert (line["skip_reason"], line["payment_suggestion"]) == ("card_payment", None)


def test_two_matching_invoices_give_no_single_suggestion(client, db, user):
    _closed_invoice_card(client, db, "Inter")
    _closed_invoice_card(client, db, "Outro")
    line = _first_line(client, _statement_with(db, user, _pix("BANCO", 12_345)))
    assert (line["skip_reason"], line["payment_suggestion"]) == ("card_payment", None)


def _register(client, line_id: int, card_id: int, month: str = "2026-10"):
    return client.post(
        f"/api/invoice-lines/{line_id}/card-payment", json={"card_id": card_id, "invoice_month": month}
    )


def test_register_payment_from_the_statement(client, db, user):
    card = _closed_invoice_card(client, db)
    statement = _statement_with(db, user, _pix("BANCO INTER", 12_345))
    line = _first_line(client, statement)
    response = _register(client, line["id"], card["id"])
    assert response.status_code == 200, response.text
    registered = response.json()["lines"][0]
    assert (registered["payment_suggestion"], registered["skip_reason"]) == (None, "card_payment")
    october = _invoice(client, card["id"], "2026-10")
    assert (october["status"], october["payments"][0]["source"]) == ("paid", "account_statement")
    assert registered["payment_id"] == october["payments"][0]["id"]
    again = _register(client, line["id"], card["id"])
    assert again.status_code == 409
    assert again.json()["detail"] == "Este pagamento já foi registrado. Exclua o pagamento antes."
    assert len(_invoice(client, card["id"], "2026-10")["payments"]) == 1


def test_not_a_payment_returns_the_line_to_the_normal_flow(client, db, user):
    _closed_invoice_card(client, db)
    line = _first_line(client, _statement_with(db, user, _pix("BANCO INTER", 12_345)))
    included = client.post(f"/api/invoice-lines/{line['id']}/include")
    assert included.status_code == 200
    assert (included.json()["lines"][0]["status"], included.json()["lines"][0]["skip_reason"]) == (
        "pending",
        None,
    )


def test_registered_payment_line_cannot_be_included(client, db, user):
    card = _closed_invoice_card(client, db)
    line = _first_line(client, _statement_with(db, user, _pix("BANCO INTER", 12_345)))
    _register(client, line["id"], card["id"])
    refused = client.post(f"/api/invoice-lines/{line['id']}/include")
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Este pagamento já foi registrado. Exclua o pagamento antes."


def test_deleting_a_statement_payment_brings_the_suggestion_back(client, db, user):
    card = _closed_invoice_card(client, db)
    statement = _statement_with(db, user, _pix("BANCO INTER", 12_345))
    line = _first_line(client, statement)
    payment_id = _register(client, line["id"], card["id"]).json()["lines"][0]["payment_id"]
    assert client.delete(f"/api/card-payments/{payment_id}").status_code == 204
    again = _first_line(client, statement)
    assert (again["payment_id"], again["payment_suggestion"]["card_id"]) == (None, card["id"])


def test_line_payment_needs_an_owned_card(client, other_client, db, user, second_user):
    _closed_invoice_card(client, db)
    line = _first_line(client, _statement_with(db, user, _pix("BANCO INTER", 12_345)))
    theirs = create_card(other_client, name="Deles")
    refused = _register(client, line["id"], theirs["id"])
    assert refused.status_code == 422
    assert refused.json()["errors"] == [{"field": "card_id", "message": "Cartão não encontrado."}]
    assert _register(other_client, line["id"], theirs["id"]).status_code == 404


def test_next_invoice_does_not_repeat_a_payment_already_registered(client, db, user, card, transport):
    """Pagou a fatura de agosto por Pix (registrado pelo extrato) e depois importou a fatura seguinte."""
    _track_from(db, card["id"], date(2026, 8, 1))
    statement = _statement_with(
        db, user, _pix("Pagamento de fatura", 10_000, day=7, nature=StatementNature.CARD_PAYMENT)
    )
    line = _first_line(client, statement)
    paid_on = date(2026, 9, 7)
    db.get(InvoiceLine, line["id"]).date = paid_on  # o extrato do teste é de outubro; o Pix foi em 07/09
    db.commit()
    assert _register(client, line["id"], card["id"], "2026-08").status_code == 200
    _upload_with_payment(client, card["id"])  # crédito "PAGAMENTO ON LINE" de R$ 100,00 em 07/09
    august = _invoice(client, card["id"], "2026-08")
    assert [(payment["amount_cents"], payment["source"]) for payment in august["payments"]] == [
        (10_000, "account_statement")
    ]


def test_statement_suggestion_counts_the_grace_from_the_next_business_day(client, db, user):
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
    # Vence sábado 05/12; o banco cobra na segunda 07/12, e a folga de 5 dias vai até 12/12.
    [invoice] = payable_invoices(db, user.id, date(2026, 12, 12))
    assert (invoice.invoice_month, invoice.due_date) == (date(2026, 11, 1), date(2026, 12, 7))


def test_statement_suggestion_keeps_an_invoice_the_bank_charges_after_the_mark(client, db, user):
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
    # Cadastrado no domingo 06/12: o contrato vence no sábado 05/12, mas o banco cobra na segunda 07/12.
    _track_from(db, card["id"], date(2026, 12, 6))
    [invoice] = payable_invoices(db, user.id, date(2026, 12, 7))
    assert (invoice.invoice_month, invoice.due_date, invoice.remaining_cents) == (
        date(2026, 11, 1),
        date(2026, 12, 7),
        31_905,
    )


def test_pix_equal_to_a_manual_payment_is_not_offered_as_a_card_payment(client, db, user):
    card = _closed_invoice_card(client, db, cents=24_690)
    _pay(db, card["id"], date(2026, 10, 1), 12_345, date(2026, 10, 24))  # falta 12_345, o mesmo valor do Pix
    line = _first_line(client, _statement_with(db, user, _pix("MARIA", 12_345)))  # 26/10
    assert (line["skip_reason"], line["manual_payment"], line["payment_suggestion"]) == (
        "duplicate",
        True,
        None,
    )


@pytest.mark.parametrize("method", [PaymentMethod.DEBIT, PaymentMethod.BANK_SLIP, PaymentMethod.TRANSFER])
def test_debit_slip_or_transfer_equal_to_a_manual_payment_is_skipped(client, db, user, method):
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 25))
    line = ParsedStatementLine(
        1, date(2026, 10, 26), StatementNature.OUTFLOW, False, "LOJA", "LOJA", 5_000, method
    )
    assert _first_line(client, _statement_with(db, user, line))["skip_reason"] == "duplicate"


def test_pix_four_days_away_from_the_manual_payment_is_a_normal_line(client, db, user):
    card = _closed_invoice_card(client, db)  # fatura de 12_345
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 22))  # falta 7_345, outro valor
    line = _first_line(client, _statement_with(db, user, _pix("MARIA", 5_000)))  # 26/10, 4 dias depois
    assert (line["status"], line["skip_reason"], line["manual_payment"]) == ("pending", None, False)


def test_one_manual_payment_covers_only_one_statement_line(client, db, user):
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    second = ParsedStatementLine(
        2, date(2026, 10, 26), StatementNature.OUTFLOW, False, "JOAO", "JOAO", 5_000, PaymentMethod.PIX
    )
    statement = _statement_with(db, user, _pix("MARIA", 5_000, day=25), second)
    lines = client.get(f"/api/invoice-imports/{statement}").json()["lines"]
    assert [(line["skip_reason"], line["manual_payment"]) for line in lines] == [
        ("duplicate", True),
        (None, False),
    ]


def test_card_payment_line_equal_to_a_manual_payment_is_already_registered(client, db, user):
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 12_345, date(2026, 10, 25))
    statement = _statement_with(
        db, user, _pix("Pagamento de fatura", 12_345, nature=StatementNature.CARD_PAYMENT)
    )
    line = _first_line(client, statement)
    assert (line["skip_reason"], line["manual_payment"], line["payment_suggestion"]) == (
        "card_payment",
        True,
        None,
    )
    refused = _register(client, line["id"], card["id"])
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Este pagamento já foi registrado à mão."


def test_statement_line_can_pay_the_invoice_open_on_its_date(client, db, user):
    card = _closed_invoice_card(client, db)
    statement = _statement_with(
        db, user, _pix("Pagamento de fatura", 5_000, nature=StatementNature.CARD_PAYMENT)
    )
    line = _first_line(client, statement)  # 26/10: a fatura aberta é a de novembro
    assert _register(client, line["id"], card["id"], "2026-12").json()["errors"] == [
        {"field": "invoice_month", "message": "A data é anterior ao período desta fatura."}
    ]
    assert _register(client, line["id"], card["id"], "2026-11").status_code == 200


NOV_12_PAYMENT = row("12 de nov. 2026", "PAGAMENTO ON LINE", "R$ 500,00", credit=True)
NOV_27_PREPAYMENT = row("27 de nov. 2026", "PAGAMENTO ON LINE", "R$ 400,00", credit=True)


def _inter_owing_november(client, db, **overrides) -> dict:
    """Fecha dia 5 e vence dia 12; a compra de R$ 500,00 de 20/10 está na fatura de novembro, sem pagar."""
    card = create_card(client, name="Inter", closing_day=5, due_day=12, **overrides)
    category = create_category(client, name="Compras do Inter")
    create_transaction(
        client,
        category["id"],
        amount_cents=50_000,
        date="2026-10-20",
        payment_method="credit_card",
        card_id=card["id"],
    )
    _track_from(db, card["id"], date(2026, 10, 1))
    return card


def _import_december(client, card_id: int, *credits: str) -> None:
    response = upload(client, card_id, invoice_pdf(UBER, LOJA, *credits, due="12/12/2026"))
    assert response.status_code == 201, response.text


def _paid(client, card_id: int, month: str) -> list[tuple[int, str, str]]:
    payments = _invoice(client, card_id, month)["payments"]
    return [(payment["amount_cents"], payment["paid_on"], payment["source"]) for payment in payments]


def test_inter_payment_goes_to_the_previous_invoice_while_it_still_owes(client, db):
    card = _inter_owing_november(client, db)
    _import_december(client, card["id"], NOV_12_PAYMENT)
    assert _paid(client, card["id"], "2026-11") == [(50_000, "2026-11-12", "card_invoice")]
    assert _paid(client, card["id"], "2026-12") == []


def test_inter_credit_after_the_previous_is_covered_prepays_the_imported_invoice(client, db):
    card = _inter_owing_november(client, db)
    _import_december(client, card["id"], NOV_12_PAYMENT, NOV_27_PREPAYMENT)
    assert _paid(client, card["id"], "2026-11") == [(50_000, "2026-11-12", "card_invoice")]
    assert _paid(client, card["id"], "2026-12") == [(40_000, "2026-11-27", "card_invoice")]


def test_inter_credit_already_registered_on_either_invoice_is_not_repeated(client, db):
    card = _inter_owing_november(client, db)
    _pay(db, card["id"], date(2026, 12, 1), 40_000, date(2026, 11, 27))  # a antecipação registrada à mão
    _import_december(client, card["id"], NOV_12_PAYMENT, NOV_27_PREPAYMENT)
    assert _paid(client, card["id"], "2026-11") == [(50_000, "2026-11-12", "card_invoice")]
    assert _paid(client, card["id"], "2026-12") == [(40_000, "2026-11-27", "manual")]


def test_card_paid_by_other_never_registers_the_owner_payment(client, db):
    card = _inter_owing_november(client, db, paid_by_other=True)
    _import_december(client, card["id"], NOV_12_PAYMENT, NOV_27_PREPAYMENT)
    assert _paid(client, card["id"], "2026-11") == []
    assert _paid(client, card["id"], "2026-12") == []


def test_inter_credit_matches_the_previous_invoice_payment_marked_on_another_date(client, db):
    """Pagou em 12/11 e marcou como paga em 17/11: o crédito de 12/11 é esse pagamento, não antecipação."""
    card = _inter_owing_november(client, db)
    _pay(db, card["id"], date(2026, 11, 1), 50_000, date(2026, 11, 17))
    _import_december(client, card["id"], NOV_12_PAYMENT, NOV_27_PREPAYMENT)
    assert _paid(client, card["id"], "2026-11") == [(50_000, "2026-11-17", "manual")]
    assert _paid(client, card["id"], "2026-12") == [(40_000, "2026-11-27", "card_invoice")]


def test_inter_credit_until_the_previous_due_date_never_prepays(client, db):
    """Novembro vence em 12/11: um crédito de 10/11 é pagamento de novembro, mesmo com novembro já coberto."""
    card = _inter_owing_november(client, db)
    _pay(db, card["id"], date(2026, 11, 1), 50_000, date(2026, 11, 7))
    extra = row("10 de nov. 2026", "PAGAMENTO ON LINE", "R$ 300,00", credit=True)
    _import_december(client, card["id"], extra)
    assert _paid(client, card["id"], "2026-11") == [
        (50_000, "2026-11-07", "manual"),
        (30_000, "2026-11-10", "card_invoice"),
    ]
    assert _paid(client, card["id"], "2026-12") == []


def test_each_registered_payment_absorbs_one_inter_credit(client, db):
    """Novembro de R$ 1.000,00 pago em duas vezes de R$ 500,00; só a primeira foi marcada à mão."""
    card = _inter_owing_november(client, db)
    category = create_category(client, name="Outras compras do Inter")
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    create_transaction(client, category["id"], amount_cents=50_000, date="2026-10-21", **on_card)
    _pay(db, card["id"], date(2026, 11, 1), 50_000, date(2026, 11, 12))
    _import_december(client, card["id"], NOV_12_PAYMENT, NOV_12_PAYMENT)
    assert _paid(client, card["id"], "2026-11") == [
        (50_000, "2026-11-12", "manual"),
        (50_000, "2026-11-12", "card_invoice"),
    ]


def test_inter_credit_is_not_a_manual_payment_from_before_its_invoice_period(client, db):
    """O crédito de 12/11 está na fatura de dezembro, de 05/11 a 04/12: o pagamento à mão de 30/10 é outro."""
    card = _inter_owing_november(client, db)
    _pay(db, card["id"], date(2026, 11, 1), 50_000, date(2026, 10, 30))
    _import_december(client, card["id"], NOV_12_PAYMENT)
    assert _paid(client, card["id"], "2026-11") == [
        (50_000, "2026-10-30", "manual"),
        (50_000, "2026-11-12", "card_invoice"),
    ]


def test_inter_credit_is_not_a_statement_payment_from_another_date(client, db, user):
    """A data do extrato é a do banco: o pagamento de 18/11 no extrato não é o crédito de 12/11."""
    card = _inter_owing_november(client, db)
    description = "PAGAMENTO FATURA INTER"
    line = ParsedStatementLine(
        1,
        date(2026, 11, 18),
        StatementNature.CARD_PAYMENT,
        False,
        description,
        description,
        50_000,
        PaymentMethod.TRANSFER,
    )
    parsed = ParsedStatement("nubank", "ANA SOUZA", date(2026, 11, 1), date(2026, 11, 30), [line])
    statement, _ = import_statement(db, user.id, parsed)
    assert (
        _register(client, _first_line(client, statement.id)["id"], card["id"], "2026-11").status_code == 200
    )
    _import_december(client, card["id"], NOV_12_PAYMENT)
    assert _paid(client, card["id"], "2026-11") == [
        (50_000, "2026-11-12", "card_invoice"),
        (50_000, "2026-11-18", "account_statement"),
    ]


def test_a_manual_payment_near_one_credit_is_not_taken_by_an_earlier_one(client, db):
    """Pagou em 12/11 e em 16/11 e só marcou o de 16/11, no dia seguinte: o crédito de 16/11 é o marcado."""
    card = _inter_owing_november(client, db)
    _pay(db, card["id"], date(2026, 11, 1), 50_000, date(2026, 11, 17))
    nov_16 = row("16 de nov. 2026", "PAGAMENTO ON LINE", "R$ 500,00", credit=True)
    _import_december(client, card["id"], NOV_12_PAYMENT, nov_16)
    assert _paid(client, card["id"], "2026-11") == [
        (50_000, "2026-11-12", "card_invoice"),
        (50_000, "2026-11-17", "manual"),
    ]
    assert _paid(client, card["id"], "2026-12") == []


CARD_PAYMENT_LINE = StatementNature.CARD_PAYMENT


def _outflow(
    position: int, description: str, cents: int, day: int, nature: StatementNature = StatementNature.OUTFLOW
) -> ParsedStatementLine:
    method = PaymentMethod.TRANSFER if nature is CARD_PAYMENT_LINE else PaymentMethod.PIX
    return ParsedStatementLine(
        position, date(2026, 10, day), nature, False, description, description, cents, method
    )


def _next_statement(db, user, *lines: ParsedStatementLine) -> int:
    """O recorte seguinte do mesmo extrato, de 20/10 a 05/11, que repete os dias 20 a 27."""
    parsed = ParsedStatement("nubank", "ANA SOUZA", date(2026, 10, 20), date(2026, 11, 5), list(lines))
    return import_statement(db, user.id, parsed)[0].id


def _lines_of(client, statement_id: int) -> list[tuple]:
    lines = client.get(f"/api/invoice-imports/{statement_id}").json()["lines"]
    return [
        (line["description"], line["status"], line["skip_reason"], line["manual_payment"]) for line in lines
    ]


def test_a_manual_payment_covers_one_line_across_statements(client, db, user):
    """O Pix da MARIA usou o pagamento à mão; o do JOAO, no recorte seguinte, é uma despesa de verdade."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    first = _statement_with(db, user, _outflow(1, "MARIA", 5_000, 24))
    second = _next_statement(db, user, _outflow(1, "JOAO", 5_000, 26))
    assert _lines_of(client, first) == [("MARIA", "skipped", "duplicate", True)]
    assert _lines_of(client, second) == [("JOAO", "pending", None, False)]


def test_card_payment_line_takes_the_manual_payment_before_a_pix(client, db, user):
    """O "Pagamento de fatura" é o pagamento feito à mão; o Pix do mesmo valor, antes dele, é outra saída."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    statement = _statement_with(
        db,
        user,
        _outflow(1, "PIX AMIGO", 5_000, 24),
        _outflow(2, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE),
    )
    assert _lines_of(client, statement) == [
        ("PIX AMIGO", "pending", None, False),
        ("Pagamento de fatura", "skipped", "card_payment", True),
    ]


def test_the_second_half_of_an_invoice_can_be_registered(client, db, user):
    """Fatura de R$ 600,00 paga em duas vezes de R$ 300,00; só a primeira foi marcada à mão."""
    card = _closed_invoice_card(client, db, cents=60_000)
    _pay(db, card["id"], date(2026, 10, 1), 30_000, date(2026, 10, 24))
    statement = _statement_with(
        db,
        user,
        _outflow(1, "Pagamento de fatura", 30_000, 24, CARD_PAYMENT_LINE),
        _outflow(2, "Pagamento de fatura", 30_000, 26, CARD_PAYMENT_LINE),
    )
    first, second = client.get(f"/api/invoice-imports/{statement}").json()["lines"]
    assert (first["manual_payment"], second["manual_payment"]) == (True, False)
    assert _register(client, second["id"], card["id"]).status_code == 200


def test_a_card_payment_another_statement_brought_is_already_imported(client, db, user):
    """O vínculo fica na linha do primeiro extrato; a cópia não registra o pagamento de novo."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    line = _outflow(1, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE)
    _statement_with(db, user, line)
    copy = _next_statement(db, user, line)
    assert _lines_of(client, copy) == [("Pagamento de fatura", "skipped", "already_imported", False)]


def test_registering_a_covered_line_for_another_card_frees_the_manual_payment(client, db, user):
    """A linha é outro pagamento, de outro cartão: o pagamento à mão do Inter fica para o Pix da MARIA."""
    inter = _closed_invoice_card(client, db)
    other = _closed_invoice_card(client, db, name="Nubank", cents=5_000)
    _pay(db, inter["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    statement = _statement_with(db, user, _outflow(1, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE))
    line = _first_line(client, statement)
    assert line["manual_payment"] is True
    assert _register(client, line["id"], other["id"]).status_code == 200
    later = _next_statement(db, user, _outflow(1, "MARIA", 5_000, 26))
    assert _lines_of(client, later) == [("MARIA", "skipped", "duplicate", True)]


def test_including_a_covered_line_frees_the_manual_payment(client, db, user):
    """ "Importar mesmo assim": o Pix da MARIA é despesa, e o pagamento à mão fica para o Pix do JOAO."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    first = _statement_with(db, user, _outflow(1, "MARIA", 5_000, 24))
    line = _first_line(client, first)
    assert client.post(f"/api/invoice-lines/{line['id']}/include").status_code == 200
    later = _next_statement(db, user, _outflow(1, "JOAO", 5_000, 26))
    assert _lines_of(client, later) == [("JOAO", "skipped", "duplicate", True)]


def test_a_copy_does_not_take_the_manual_payment_of_the_first_line(client, db, user):
    """Marcou como paga depois de ler o 1º extrato: a cópia no 2º não fica com o pagamento à mão."""
    card = _closed_invoice_card(client, db)
    line = _outflow(1, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE)
    first = _statement_with(db, user, line)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    _next_statement(db, user, line)
    refused = _register(client, _first_line(client, first)["id"], card["id"])
    assert (refused.status_code, refused.json()["detail"]) == (409, "Este pagamento já foi registrado à mão.")


def test_a_pix_equal_to_a_statement_payment_is_a_normal_line(client, db, user):
    """O pagamento registrado pelo extrato tem a linha dele; o Pix da MARIA, do mesmo valor, é outro."""
    card = _closed_invoice_card(client, db)
    statement = _statement_with(db, user, _outflow(1, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE))
    assert _register(client, _first_line(client, statement)["id"], card["id"]).status_code == 200
    later = _next_statement(db, user, _outflow(1, "MARIA", 5_000, 26))
    assert _lines_of(client, later) == [("MARIA", "pending", None, False)]


def test_a_cash_withdrawal_equal_to_a_manual_payment_is_a_normal_line(client, db, user):
    """Saque em dinheiro do valor do pagamento à mão não é a parte mandada a quem é dono do cartão."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    cash = ParsedStatementLine(
        1, date(2026, 10, 25), StatementNature.OUTFLOW, False, "SAQUE", "SAQUE", 5_000, PaymentMethod.CASH
    )
    assert _lines_of(client, _statement_with(db, user, cash)) == [("SAQUE", "pending", None, False)]


def test_a_card_payment_line_does_not_register_again_what_a_pix_of_another_statement_holds(client, db, user):
    """O Pix da MARIA, lido antes, ficou com o pagamento à mão; o "Pagamento de fatura" de outro extrato não o
    registra de novo."""
    card = _closed_invoice_card(client, db)
    _pay(db, card["id"], date(2026, 10, 1), 5_000, date(2026, 10, 24))
    _statement_with(db, user, _outflow(1, "MARIA", 5_000, 24))
    later = _next_statement(db, user, _outflow(1, "Pagamento de fatura", 5_000, 25, CARD_PAYMENT_LINE))
    refused = _register(client, _first_line(client, later)["id"], card["id"])
    assert (refused.status_code, refused.json()["detail"]) == (409, "Este pagamento já foi registrado à mão.")


def test_a_card_payment_line_does_not_register_again_what_the_inter_invoice_brought(client, db, user):
    """A fatura do Inter, lida antes, já registrou o "PAGAMENTO" de 12/11; o extrato não registra de novo."""
    card = _inter_owing_november(client, db)
    _import_december(client, card["id"], NOV_12_PAYMENT)
    line = ParsedStatementLine(
        1,
        date(2026, 11, 12),
        StatementNature.CARD_PAYMENT,
        False,
        "PAGAMENTO FATURA INTER",
        "PAGAMENTO FATURA INTER",
        50_000,
        PaymentMethod.TRANSFER,
    )
    parsed = ParsedStatement("nubank", "ANA SOUZA", date(2026, 11, 1), date(2026, 11, 30), [line])
    statement, _ = import_statement(db, user.id, parsed)
    refused = _register(client, _first_line(client, statement.id)["id"], card["id"], "2026-11")
    assert (refused.status_code, refused.json()["detail"]) == (
        409,
        "Este pagamento já veio pela fatura do cartão.",
    )
    assert _paid(client, card["id"], "2026-11") == [(50_000, "2026-11-12", "card_invoice")]


def test_a_card_payment_line_the_inter_invoice_brought_shows_as_already_registered(client, db, user):
    """Sem isso, a linha pede cartão e fatura, recusa toda escolha, e só sobra "Não é pagamento".

    O Nubank também deve R$ 500,00 com vencimento em 12/11: a linha não é sugerida para ele.
    """
    card = _inter_owing_november(client, db)
    nubank = create_card(client, name="Nubank", closing_day=5, due_day=12)
    category = create_category(client, name="Compras do Nubank")
    on_nubank = {"payment_method": "credit_card", "card_id": nubank["id"]}
    create_transaction(client, category["id"], amount_cents=50_000, date="2026-10-20", **on_nubank)
    _track_from(db, nubank["id"], date(2026, 10, 1))
    _import_december(client, card["id"], NOV_12_PAYMENT)
    line = _first_line(client, _november_card_payment_line(db, user, 50_000, 12))
    assert (line["invoice_payment"], line["manual_payment"], line["payment_suggestion"]) == (
        True,
        False,
        None,
    )


def _november_card_payment_line(db, user, cents: int, day: int) -> int:
    description = "PAGAMENTO FATURA"
    line = ParsedStatementLine(
        1,
        date(2026, 11, day),
        StatementNature.CARD_PAYMENT,
        False,
        description,
        description,
        cents,
        PaymentMethod.TRANSFER,
    )
    parsed = ParsedStatement("nubank", "ANA SOUZA", date(2026, 11, 1), date(2026, 11, 30), [line])
    statement, _ = import_statement(db, user.id, parsed)
    return statement.id


def test_the_inter_credit_bars_a_statement_line_two_days_later(client, db, user):
    """O banco pode lançar o débito na conta em outro dia: 14/11 ainda é o "PAGAMENTO" de 12/11."""
    card = _inter_owing_november(client, db)
    _import_december(client, card["id"], NOV_12_PAYMENT)
    statement = _november_card_payment_line(db, user, 50_000, 14)
    refused = _register(client, _first_line(client, statement)["id"], card["id"], "2026-11")
    assert refused.status_code == 409


@pytest.mark.parametrize(
    "case",
    [
        ("outro cartão", True, 50_000, 12),
        ("outro valor", False, 40_000, 12),
        ("4 dias depois", False, 50_000, 16),
    ],
)
def test_the_inter_credit_does_not_bar_another_payment(client, db, user, case):
    """Só barra o mesmo cartão, o mesmo valor e a data a até 3 dias do crédito."""
    _, other_card, cents, day = case
    inter = _inter_owing_november(client, db)
    _import_december(client, inter["id"], NOV_12_PAYMENT)
    card = create_card(client, name="Nubank", closing_day=5, due_day=12) if other_card else inter
    statement = _november_card_payment_line(db, user, cents, day)
    assert _register(client, _first_line(client, statement)["id"], card["id"], "2026-11").status_code == 200
