"""A importação da fatura em PDF põe as compras das linhas na fatura em que o banco cobrou: a importada.

A fatura do exemplo vence em 12/10/2026: é a de outubro do cartão do fixture `card` (fecha dia 10, vence dia
17), com período de 10/09 a 09/10. As linhas de 05/09 e 06/09 (UBER e LOJA) ficam antes do período.
"""

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from financeiro.domain.enums import SkipReason
from financeiro.models import InvoiceLine, Transaction
from tests.factories import create_card, create_transaction, create_transactions
from tests.invoice_samples import LOJA, UBER, invoice_pdf, row, upload

UBER_AT_HAND = {"description": "Uber à mão", "amount_cents": 2390, "payment_method": "credit_card"}
FIELDS = ("description", "kind", "amount_cents", "date", "category_id", "payment_method", "card_id", "notes")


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


def _at_hand(client, card_id: int, category_id: int, day: str, **overrides) -> dict:
    return create_transaction(client, category_id, date=day, card_id=card_id, **(UBER_AT_HAND | overrides))


def _move(client, transaction_id: int, month: str | None):
    return client.put(f"/api/transactions/{transaction_id}/invoice", json={"invoice_month": month})


def _undo(client, imported: dict) -> None:
    assert client.delete(f"/api/invoice-imports/{imported['id']}").status_code == 204


def _include(client, line_id: int) -> dict:
    response = client.post(f"/api/invoice-lines/{line_id}/include")
    assert response.status_code == 200, response.text
    return response.json()


def _moved_by_import(client, card, transport) -> tuple[dict, dict]:
    """O Uber à mão de 04/09 (setembro pela data) que a fatura de outubro, confirmada, levou para outubro."""
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90")))
    assert _chosen(client, card["id"])[manual["id"]] == "2026-10"
    return manual, imported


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


def test_changing_the_date_of_a_parcel_moved_by_an_import_brings_the_next_ones_back(client, card, transport):
    first = row("05 de set. 2026", "UBER *TRIP (Parcela 01 de 03)", "R$ 10,00")
    _confirm(client, _upload(client, card["id"], invoice_pdf(first, total="R$ 10,00")))
    listed = client.get("/api/transactions", params={"card_id": card["id"]}).json()
    parcel = next(item for item in listed if item["installment_number"] == 1)

    body = {field: parcel[field] for field in FIELDS} | {"date": "2026-09-06"}
    response = client.put(f"/api/transactions/{parcel['id']}", json=body)
    assert response.status_code == 200, response.text

    assert set(_chosen(client, card["id"]).values()) == {None}


def test_far_parcel_of_another_series_is_not_moved(client, card, transport):
    """R3c: a parcela já lançada só se liga à linha quando a fatura da data dela é vizinha da importada."""
    create_transactions(
        client,
        transport["id"],
        description="LOJA X",
        amount_cents=10_000,
        date="2025-08-05",
        payment_method="credit_card",
        card_id=card["id"],
        installments=10,
    )
    line = row("05 de mar. 2026", "LOJA X (Parcela 08 de 10)", "R$ 10,00")
    imported = _upload(client, card["id"], invoice_pdf(line, total="R$ 10,00"))
    assert [(item["skip_reason"], item["transaction_id"]) for item in imported["lines"]] == [
        (SkipReason.EXISTING_INSTALLMENT.value, None)
    ]

    _confirm(client, imported)
    listed = client.get("/api/transactions", params={"card_id": card["id"]}).json()
    assert {item["invoice_month"] for item in listed if item["installment_number"] >= 8} == {None}
    assert _totals(client, card["id"], "2026-03", "2026-10") == [1_000, 0]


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


# Banca 15 (testador): os caminhos da escolha que a importação grava, desfaz e devolve.


def test_back_by_hand_on_a_purchase_the_import_moved(client, card, transport):
    manual, imported = _moved_by_import(client, card, transport)

    back = _move(client, manual["id"], None)

    assert back.status_code == 200, back.text
    assert [(item["id"], item["invoice_month"]) for item in back.json()] == [(manual["id"], None)]
    _undo(client, imported)
    assert _chosen(client, card["id"])[manual["id"]] is None


def test_choosing_the_date_invoice_on_a_purchase_the_import_moved(client, card, transport):
    manual, _imported = _moved_by_import(client, card, transport)

    back = _move(client, manual["id"], "2026-09")

    assert back.status_code == 200, back.text
    assert _totals(client, card["id"], "2026-09", "2026-10") == [2_390, 0]


def test_editing_the_date_of_a_purchase_the_import_moved(client, card, transport):
    manual, imported = _moved_by_import(client, card, transport)
    body = {field: manual[field] for field in FIELDS}

    edited = client.put(f"/api/transactions/{manual['id']}", json=body | {"date": "2026-09-03"})

    assert edited.status_code == 200, edited.text
    assert edited.json()["invoice_month"] is None
    _undo(client, imported)
    assert _chosen(client, card["id"])[manual["id"]] is None


def test_import_that_agrees_with_the_manual_choice_keeps_it_on_undo(client, card, transport):
    """A pessoa já tinha posto o Uber em outubro: a importação grava o mesmo valor, sem marca.

    Desfazer a importação mantém a escolha da pessoa.
    """
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    assert _move(client, manual["id"], "2026-10").status_code == 200
    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))
    assert imported["lines"][0]["skip_reason"] == "duplicate"

    _confirm(client, imported)
    _undo(client, imported)

    assert _chosen(client, card["id"])[manual["id"]] == "2026-10"


def test_import_returns_a_manual_choice_to_the_date_invoice(client, card, transport):
    """A compra de 15/09 é de outubro pela data; a pessoa a pôs em novembro; o banco cobrou em outubro."""
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-15")
    assert _move(client, manual["id"], "2026-11").status_code == 200
    line = row("15 de set. 2026", "UBER *TRIP", "R$ 23,90")
    imported = _upload(client, card["id"], invoice_pdf(line, total="R$ 23,90"))
    assert imported["lines"][0]["skip_reason"] == "duplicate"

    _confirm(client, imported)

    assert _chosen(client, card["id"])[manual["id"]] is None
    assert _totals(client, card["id"], "2026-10", "2026-11") == [2_390, 0]
    _undo(client, imported)  # (decisão da spec) a escolha à mão substituída não volta
    assert _chosen(client, card["id"])[manual["id"]] is None


def test_including_the_line_keeps_a_choice_the_person_took_over(client, card, transport):
    manual, imported = _moved_by_import(client, card, transport)
    assert _move(client, manual["id"], "2026-10").status_code == 200  # a escolha passa a ser da pessoa

    _include(client, imported["lines"][0]["id"])

    assert _chosen(client, card["id"])[manual["id"]] == "2026-10"
    assert _totals(client, card["id"], "2026-09", "2026-10") == [0, 4_780]


def test_including_a_duplicate_brings_back_the_whole_manual_series(client, card, transport):
    parcels = create_transactions(
        client,
        transport["id"],
        **(UBER_AT_HAND | {"amount_cents": 7_170}),
        date="2026-09-04",
        card_id=card["id"],
        installments=3,
    )
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90")))
    assert imported["lines"][0]["skip_reason"] == "duplicate"
    chosen = _chosen(client, card["id"])
    assert [chosen[parcel["id"]] for parcel in parcels] == ["2026-10", "2026-11", "2026-12"]

    _include(client, imported["lines"][0]["id"])

    chosen = _chosen(client, card["id"])
    assert [chosen[parcel["id"]] for parcel in parcels] == [None, None, None]


def test_including_both_duplicates_brings_the_manual_back(client, card, transport):
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, UBER, total="R$ 47,80")))

    for line in imported["lines"]:
        _include(client, line["id"])

    assert _chosen(client, card["id"])[manual["id"]] is None
    assert _totals(client, card["id"], "2026-09", "2026-10") == [2_390, 4_780]


def test_duplicate_line_of_another_import_does_not_hold_the_manual(client, db, card, transport):
    """A fatura de setembro (a da data do Uber, vizinha de outubro) também lê a linha e aponta o Uber."""
    manual, imported = _moved_by_import(client, card, transport)
    other = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90", due="12/09/2026"))
    line = db.get(InvoiceLine, other["lines"][0]["id"])
    assert (line.skip_reason, line.duplicate_of_id) == (SkipReason.DUPLICATE, manual["id"])

    _include(client, imported["lines"][0]["id"])

    assert _chosen(client, card["id"])[manual["id"]] is None


def test_including_one_duplicate_releases_only_its_purchase(client, card, transport):
    uber = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    loja = _at_hand(
        client, card["id"], transport["id"], "2026-09-06", description="Loja à mão", amount_cents=5_000
    )
    imported = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, LOJA)))
    assert [line["skip_reason"] for line in imported["lines"]] == ["duplicate", "duplicate"]
    uber_line = next(line for line in imported["lines"] if line["amount_cents"] == 2_390)

    _include(client, uber_line["id"])

    chosen = _chosen(client, card["id"])
    assert (chosen[uber["id"]], chosen[loja["id"]]) == (None, "2026-10")


def test_duplicate_points_to_the_closest_purchase_after_the_line(client, db, card, transport):
    _at_hand(client, card["id"], transport["id"], "2026-09-03")  # 2 dias antes, menor id
    closest = _at_hand(client, card["id"], transport["id"], "2026-09-06")  # 1 dia depois

    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))

    line = db.get(InvoiceLine, imported["lines"][0]["id"])
    assert (line.skip_reason, line.duplicate_of_id) == (SkipReason.DUPLICATE, closest["id"])


def test_two_parcels_of_one_series_in_the_same_invoice(client, card, transport):
    """O banco cobrou a 1ª (atrasada) e a 2ª na fatura de outubro; a 3ª fica para novembro."""
    first = row("05 de set. 2026", "UBER *TRIP (Parcela 01 de 03)", "R$ 10,00")
    second = row("05 de set. 2026", "UBER *TRIP (Parcela 02 de 03)", "R$ 10,00")

    _confirm(client, _upload(client, card["id"], invoice_pdf(first, second, total="R$ 20,00")))

    assert _totals(client, card["id"], "2026-09", "2026-10", "2026-11", "2026-12") == [0, 2_000, 1_000, 0]


def test_confirming_the_next_invoice_keeps_the_purchases_of_the_previous_one(client, card, transport):
    october = _confirm(client, _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90")))
    [from_october] = [line["transaction_id"] for line in october["lines"]]
    later = row("08 de out. 2026", "UBER *TRIP", "R$ 15,00")

    _confirm(client, _upload(client, card["id"], invoice_pdf(later, total="R$ 15,00", due="12/11/2026")))

    assert _chosen(client, card["id"])[from_october] == "2026-10"


def test_model_refuses_import_mark_without_invoice_month(client, db, card, transport):
    """O banco dos testes nasce dos modelos: o CHECK do modelo recusa a marca da importação sem a fatura."""
    manual = _at_hand(client, card["id"], transport["id"], "2026-09-04")
    imported = _upload(client, card["id"], invoice_pdf(UBER, total="R$ 23,90"))
    db.get(Transaction, manual["id"]).invoice_import_id = imported["id"]
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_credit_when_the_previous_invoice_only_had_the_duplicate_to_move(client, card, transport):
    """O crédito de 25/09 (depois do vencimento de setembro, 17/09) e setembro só com o Uber que a linha leva.

    Decisão (banca 15): a anterior sem compras no app recebe o crédito, mesmo quando as compras saíram
    dela; na dúvida, a fatura que já passou. Custo: a importada fica pessimista pelo valor do crédito.
    """
    _at_hand(client, card["id"], transport["id"], "2026-09-04")

    imported = _upload(client, card["id"], invoice_pdf(UBER, ADVANCE, total="R$ 23,90"))

    assert imported["lines"][0]["skip_reason"] == "duplicate"
    assert _from_pdf(client, card["id"]) == [(2_000, "2026-09")]
    _confirm(client, imported)
    assert _totals(client, card["id"], "2026-09", "2026-10") == [0, 2_390]
    assert [paid["amount_cents"] for paid in _invoice(client, card["id"], "2026-10")["payments"]] == []


def test_credit_when_the_only_purchase_of_the_previous_invoice_was_moved_by_hand(client, card, transport):
    """A pessoa moveu para outubro a única compra de setembro e a fatura de outubro traz um crédito de 20/09.

    Decisão (banca 15): a anterior sem compras no app recebe o crédito, mesmo quando as compras saíram
    dela; na dúvida, a fatura que já passou. Custo: a importada fica pessimista pelo valor do crédito.
    """
    moved = _at_hand(
        client, card["id"], transport["id"], "2026-09-06", description="Loja à mão", amount_cents=5_000
    )
    assert _move(client, moved["id"], "2026-10").status_code == 200
    credit = row("20 de set. 2026", "PAGAMENTO ON LINE", "R$ 30,00", credit=True)

    _upload(client, card["id"], invoice_pdf(credit, total="R$ 0,00"))

    assert _from_pdf(client, card["id"]) == [(3_000, "2026-09")]
    october = _invoice(client, card["id"], "2026-10")
    assert (october["total_cents"], october["paid_cents"]) == (5_000, 0)


def test_parcel_two_invoices_away_is_not_moved(client, card, transport):
    """R3c no limite: a 8ª parcela de 05/08 está na fatura de agosto, duas antes da importada (outubro)."""
    create_transactions(
        client,
        transport["id"],
        description="LOJA X",
        amount_cents=10_000,
        date="2026-01-05",
        payment_method="credit_card",
        card_id=card["id"],
        installments=10,
    )
    line = row("05 de ago. 2026", "LOJA X (Parcela 08 de 10)", "R$ 10,00")
    imported = _upload(client, card["id"], invoice_pdf(line, total="R$ 10,00"))
    assert [(item["skip_reason"], item["transaction_id"]) for item in imported["lines"]] == [
        (SkipReason.EXISTING_INSTALLMENT.value, None)
    ]
