"""A importação da fatura em PDF põe as compras das linhas na fatura em que o banco cobrou: a importada.

A fatura do exemplo vence em 12/10/2026: é a de outubro do cartão do fixture `card` (fecha dia 10, vence dia
17), com período de 10/09 a 09/10. As linhas de 05/09 e 06/09 (UBER e LOJA) ficam antes do período.
"""

from sqlalchemy import select

from financeiro.domain.enums import SkipReason
from financeiro.models import InvoiceLine
from tests.factories import create_card, create_transaction, create_transactions
from tests.invoice_samples import LOJA, UBER, invoice_pdf, row, upload

UBER_AT_HAND = {"description": "Uber à mão", "amount_cents": 2390, "payment_method": "credit_card"}


def _upload(client, card_id: int, pdf: bytes) -> dict:
    response = upload(client, card_id, pdf)
    assert response.status_code == 201, response.text
    return response.json()


def _confirm(client, imported: dict) -> dict:
    response = client.post(f"/api/invoice-imports/{imported['id']}/confirm")
    assert response.status_code == 200, response.text
    return response.json()


def _invoice(client, card_id: int, month: str) -> dict:
    response = client.get(f"/api/cards/{card_id}/invoice", params={"month": month})
    assert response.status_code == 200, response.text
    return response.json()


def _chosen(client, card_id: int) -> dict[int, str | None]:
    """A fatura escolhida de cada lançamento do cartão."""
    listed = client.get("/api/transactions", params={"card_id": card_id}).json()
    return {item["id"]: item["invoice_month"] for item in listed}


def _totals(client, card_id: int, *months: str) -> list[int]:
    return [_invoice(client, card_id, month)["total_cents"] for month in months]


def _at_hand(client, card_id: int, category_id: int, day: str) -> dict:
    return create_transaction(client, category_id, date=day, card_id=card_id, **UBER_AT_HAND)


def test_imported_line_before_the_period_goes_to_the_imported_invoice(client, card, transport):
    imported = _upload(client, card["id"], invoice_pdf(UBER, LOJA))
    loja = next(line for line in imported["lines"] if line["status"] == "pending")
    identify = {"category_id": transport["id"], "remember": False}
    assert client.put(f"/api/invoice-lines/{loja['id']}", json=identify).status_code == 200

    _confirm(client, imported)

    october = _invoice(client, card["id"], "2026-10")
    assert (len(october["transactions"]), october["total_cents"]) == (2, 7_390)
    assert {item["invoice_month"] for item in october["transactions"]} == {"2026-10"}
    assert _invoice(client, card["id"], "2026-09")["transactions"] == []


def test_imported_line_inside_the_period_keeps_no_choice(client, card, transport):
    inside = row("15 de set. 2026", "UBER *TRIP", "R$ 23,90")

    _confirm(client, _upload(client, card["id"], invoice_pdf(inside, total="R$ 23,90")))

    [purchase] = client.get("/api/transactions", params={"card_id": card["id"]}).json()
    assert (purchase["date"], purchase["invoice_month"]) == ("2026-09-15", None)
    assert _invoice(client, card["id"], "2026-10")["total_cents"] == 2_390


def test_imported_installment_moves_the_next_parcels(client, card, transport):
    first = row("05 de set. 2026", "UBER *TRIP (Parcela 01 de 03)", "R$ 10,00")

    _confirm(client, _upload(client, card["id"], invoice_pdf(first, total="R$ 10,00")))

    listed = client.get("/api/transactions", params={"card_id": card["id"]}).json()
    parcels = sorted(listed, key=lambda item: item["installment_number"])
    assert [(item["date"], item["invoice_month"]) for item in parcels] == [
        ("2026-09-05", "2026-10"),
        ("2026-10-05", "2026-11"),
        ("2026-11-05", "2026-12"),
    ]


def test_existing_parcel_is_moved_on_confirm(client, card, transport):
    """Série à mão de 03/09 em 2x: a linha da 1ª parcela está na fatura de outubro; a 2ª vai para novembro."""
    parcels = create_transactions(
        client,
        transport["id"],
        description="GAMES *LOJA",
        amount_cents=7869,
        date="2026-09-03",
        payment_method="credit_card",
        card_id=card["id"],
        installments=2,
    )
    line = row("03 de set. 2026", "GAMES *LOJA (Parcela 01 de 02)", "R$ 39,35")
    imported = _upload(client, card["id"], invoice_pdf(line, total="R$ 39,35"))
    assert imported["lines"][0]["skip_reason"] == "existing_installment"

    _confirm(client, imported)

    chosen = _chosen(client, card["id"])
    assert [chosen[parcel["id"]] for parcel in parcels] == ["2026-10", "2026-11"]


def test_parcel_launched_before_confirm_is_moved(client, card, transport):
    """A série lançada à mão entre a leitura e a confirmação: a linha passa a apontar para a parcela."""
    line = row("03 de set. 2026", "GAMES *LOJA (Parcela 01 de 02)", "R$ 39,35")
    imported = _upload(client, card["id"], invoice_pdf(line, total="R$ 39,35"))
    identify = {"category_id": transport["id"], "remember": False}
    client.put(f"/api/invoice-lines/{imported['lines'][0]['id']}", json=identify)
    parcels = create_transactions(
        client,
        transport["id"],
        description="GAMES *LOJA",
        amount_cents=7870,
        date="2026-09-03",
        payment_method="credit_card",
        card_id=card["id"],
        installments=2,
    )

    confirmed = _confirm(client, imported)

    assert confirmed["lines"][0]["skip_reason"] == "existing_installment"
    chosen = _chosen(client, card["id"])
    assert [chosen[parcel["id"]] for parcel in parcels] == ["2026-10", "2026-11"]


def test_manual_duplicate_moves_on_confirm_and_back_on_undo(client, card, transport):
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))
    assert imported["lines"][0]["skip_reason"] == "duplicate"

    _confirm(client, imported)

    assert _chosen(client, card["id"])[manual["id"]] == "2026-10"
    assert _totals(client, card["id"], "2026-09", "2026-10") == [0, 2_390]

    # A fatura de novembro (vence em 12/11) põe nela uma compra de 08/10, que pela data seria de outubro.
    later = row("08 de out. 2026", "UBER *TRIP", "R$ 15,00")
    november = _upload(client, card["id"], invoice_pdf(later, total="R$ 15,00", due="12/11/2026"))
    [from_november] = [line["transaction_id"] for line in _confirm(client, november)["lines"]]

    assert client.delete(f"/api/invoice-imports/{imported['id']}").status_code == 204

    chosen = _chosen(client, card["id"])
    assert (chosen[manual["id"]], chosen[from_november]) == (None, "2026-11")
    assert _totals(client, card["id"], "2026-09", "2026-10") == [2_390, 0]


def test_duplicate_points_to_the_closest_manual_purchase(client, db, card, transport):
    """A de 07/09 tem o menor id; a de 04/09 está mais perto da linha de 05/09. No empate, vale o menor id."""
    later = _at_hand(client, card["id"], transport["id"], "2026-09-07")
    closest = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))
    tie = row("01 de out. 2026", "UBER *TRIP", "R$ 23,90")  # 3 dias de 28/09 e de 04/10
    first_of_tie = _at_hand(client, card["id"], transport["id"], "2026-09-28")
    _at_hand(client, card["id"], transport["id"], "2026-10-04")
    tied = _upload(client, card["id"], invoice_pdf(tie, total="R$ 23,90", due="12/11/2026"))

    pointed = {
        line.import_id: line.duplicate_of_id
        for line in db.scalars(select(InvoiceLine).where(InvoiceLine.skip_reason == SkipReason.DUPLICATE))
    }

    assert pointed == {imported["id"]: closest["id"], tied["id"]: first_of_tie["id"]}
    _confirm(client, imported)
    chosen = _chosen(client, card["id"])
    assert (chosen[closest["id"]], chosen[later["id"]]) == ("2026-10", None)


def test_including_a_duplicate_after_confirm_brings_the_manual_back(client, card, transport):
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90")))

    included = client.post(f"/api/invoice-lines/{imported['lines'][0]['id']}/include")

    assert included.status_code == 200, included.text
    created = included.json()["lines"][0]["transaction_id"]
    chosen = _chosen(client, card["id"])
    assert (chosen[manual["id"]], chosen[created]) == (None, "2026-10")
    assert _totals(client, card["id"], "2026-09", "2026-10") == [2_390, 2_390]


def test_including_one_of_two_duplicates_keeps_the_choice(client, card, transport):
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, UBER, total="R$ 47,80")))
    assert [line["skip_reason"] for line in imported["lines"]] == ["duplicate", "duplicate"]

    client.post(f"/api/invoice-lines/{imported['lines'][0]['id']}/include")

    assert _chosen(client, card["id"])[manual["id"]] == "2026-10"
    assert _invoice(client, card["id"], "2026-10")["total_cents"] == 4_780


def test_duplicate_moved_to_another_card_before_confirm_stays(client, card, transport):
    """A compra à mão que mudou de cartão entre a leitura e a confirmação não é mais desta fatura."""
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))
    other = create_card(client, name="Outro")
    fields = ("description", "kind", "amount_cents", "date", "category_id", "payment_method", "notes")
    body = {field: manual[field] for field in fields} | {"card_id": other["id"]}
    assert client.put(f"/api/transactions/{manual['id']}", json=body).status_code == 200

    _confirm(client, imported)

    assert _chosen(client, other["id"])[manual["id"]] is None


ADVANCE = row("25 de set. 2026", "PAGAMENTO ON LINE", "R$ 20,00", credit=True)


def _from_pdf(client, card_id: int) -> list[tuple[int, str]]:
    """Os pagamentos lidos na fatura em PDF, com a fatura que cada um pagou (setembro ou outubro)."""
    return [
        (paid["amount_cents"], month)
        for month in ("2026-09", "2026-10")
        for paid in _invoice(client, card_id, month)["payments"]
        if paid["source"] == "card_invoice"
    ]


def _september_paid(client, card_id: int, category_id: int, *, paid_cents: int) -> None:
    """Setembro (vence em 17/09) tem uma compra de R$ 100 em 01/09, paga à mão em 15/09."""
    on_card = {"payment_method": "credit_card", "card_id": card_id}
    create_transaction(client, category_id, amount_cents=10_000, date="2026-09-01", **on_card)
    payment = {"invoice_month": "2026-09", "paid_on": "2026-09-15", "amount_cents": paid_cents}
    assert client.post(f"/api/cards/{card_id}/payments", json=payment).status_code == 201


def test_credit_read_with_a_duplicate_to_move_advances_the_imported_invoice(client, card, transport):
    """O Uber à mão de 04/09 é de setembro pela data, mas a linha o leva para outubro: setembro não deve."""
    _september_paid(client, card["id"], transport["id"], paid_cents=10_000)
    _at_hand(client, card["id"], transport["id"], "2026-09-04")

    imported = _upload(client, card["id"], invoice_pdf(UBER, ADVANCE, total="R$ 23,90"))

    assert imported["lines"][0]["skip_reason"] == "duplicate"
    assert _from_pdf(client, card["id"]) == [(2_000, "2026-10")]


def test_credit_read_with_an_existing_parcel_to_move_advances_the_imported_invoice(client, card, transport):
    """A 1ª parcela da série à mão de 03/09 é de setembro pela data, mas a linha a leva para outubro."""
    _september_paid(client, card["id"], transport["id"], paid_cents=10_000)
    create_transactions(
        client,
        transport["id"],
        description="GAMES *LOJA",
        amount_cents=7870,
        date="2026-09-03",
        payment_method="credit_card",
        card_id=card["id"],
        installments=2,
    )
    line = row("03 de set. 2026", "GAMES *LOJA (Parcela 01 de 02)", "R$ 39,35")

    imported = _upload(client, card["id"], invoice_pdf(line, ADVANCE, total="R$ 39,35"))

    assert imported["lines"][0]["skip_reason"] == "existing_installment"
    assert _from_pdf(client, card["id"]) == [(2_000, "2026-10")]


def test_credit_read_with_a_duplicate_already_in_the_imported_invoice_pays_the_debt(client, card, transport):
    """Setembro ainda deve R$ 10; o possível duplicado de 06/10 já é de outubro e não muda essa dívida."""
    _september_paid(client, card["id"], transport["id"], paid_cents=9_000)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    create_transaction(client, transport["id"], amount_cents=5_000, date="2026-10-06", **on_card)
    loja = row("06 de out. 2026", "LOJA NOVA", "R$ 50,00")

    imported = _upload(client, card["id"], invoice_pdf(loja, ADVANCE, total="R$ 50,00"))

    assert imported["lines"][0]["skip_reason"] == "duplicate"
    assert _from_pdf(client, card["id"]) == [(2_000, "2026-09")]


def test_inter_parcel_with_the_original_date_does_not_move_a_far_purchase(client, db, card, transport):
    """O Inter imprime na parcela 8 de 10 a data da compra original (05/03): o café de 04/03 parece repeti-la.

    A fatura da data do café (março) está longe da importada (outubro): a linha não guarda o café nem o move.
    """
    cafe = create_transaction(
        client,
        transport["id"],
        description="Café",
        amount_cents=1_000,
        date="2026-03-04",
        payment_method="credit_card",
        card_id=card["id"],
    )
    parcel = row("05 de mar. 2026", "LOJA X (Parcela 08 de 10)", "R$ 10,00")
    imported = _upload(client, card["id"], invoice_pdf(parcel, total="R$ 10,00"))

    line = db.scalars(select(InvoiceLine).where(InvoiceLine.import_id == imported["id"])).one()
    assert (line.skip_reason, line.duplicate_of_id) == (SkipReason.DUPLICATE, None)

    _confirm(client, imported)

    assert _chosen(client, card["id"])[cafe["id"]] is None
    assert _totals(client, card["id"], "2026-03", "2026-10") == [1_000, 0]
