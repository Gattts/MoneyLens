from datetime import date
from itertools import pairwise

import pytest
from sqlalchemy import select

from financeiro.deps import get_today
from financeiro.domain.enums import PaymentSource
from financeiro.domain.invoices import ParsedInvoice
from financeiro.errors import AppError
from financeiro.models import CardPayment, CreditCard, Transaction
from financeiro.services.invoices.reader import parse_document
from tests.factories import create_card, create_category
from tests.invoice_samples import LOJA, UBER, invoice_pdf, upload
from tests.nubank_invoice_samples import PAGO, PERSON, SAMPLE, SAMPLE_PEOPLE, nubank_invoice_pdf, tx

UNKNOWN = (
    "Ainda não sei ler este arquivo. Por enquanto: faturas do Inter e do Nubank e "
    "extratos do Nubank e do PicPay."
)


@pytest.fixture
def nubank(client) -> dict:
    """Fecha dia 3 e vence dia 12, como a fatura sintética (período 03/02 a 02/03, vencimento 12/03/2027)."""
    return create_card(client, name="Nubank", closing_day=3, due_day=12)


def _sample_pdf() -> bytes:
    return nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])


def _rule(client, pattern: str, name: str) -> dict:
    category = create_category(client, name=name)
    rule = {"pattern": pattern, "match_type": "contains", "category_id": category["id"]}
    assert client.post("/api/category-rules", json=rule).status_code == 201
    return category


def _paid(client, card_id: int, month: str) -> list[tuple[int, str, str]]:
    invoice = client.get(f"/api/cards/{card_id}/invoice", params={"month": month}).json()
    return [
        (payment["amount_cents"], payment["paid_on"], payment["source"]) for payment in invoice["payments"]
    ]


def test_upload_classifies_nubank_lines(client, nubank, transport):
    response = upload(client, nubank["id"], _sample_pdf())
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["bank"] == "nubank"
    assert [(line["description"], line["status"], line["skip_reason"]) for line in body["lines"]] == [
        ("Lanche - NuPay", "pending", None),
        ("Servidor Web", "pending", None),
        ('IOF de "Servidor Web"', "pending", None),
        ("Padaria", "pending", None),
        ("Uber - NuPay", "identified", None),
        ("Uber - NuPay", "skipped", "refund"),
        ("Uber - NuPay", "skipped", "refund"),
        ("Pagamento em 10 FEV", "skipped", "payment"),
    ]
    assert body["lines"][4]["date"] == "2027-02-13"
    assert (body["pending_count"], body["pending_cents"], body["total_cents"], body["line_count"]) == (
        4,
        9375,
        9875,
        8,
    )


def test_iof_follows_the_purchase_rule(client, nubank):
    category = _rule(client, "SERVIDOR WEB", "Servidores")
    lines = upload(client, nubank["id"], _sample_pdf()).json()["lines"]
    assert [
        (line["status"], line["category_id"])
        for line in lines
        if line["description"] in ("Servidor Web", 'IOF de "Servidor Web"')
    ] == [("identified", category["id"]), ("identified", category["id"])]


def test_nubank_payment_pays_the_previous_invoice(client, nubank):
    assert upload(client, nubank["id"], _sample_pdf()).status_code == 201
    assert _paid(client, nubank["id"], "2027-02") == [(10000, "2027-02-10", "card_invoice")]
    assert _paid(client, nubank["id"], "2027-03") == []


def test_payment_already_registered_is_not_repeated(client, db, nubank):
    card = db.get(CreditCard, nubank["id"])
    db.add(
        CardPayment(
            user_id=card.user_id,
            card_id=card.id,
            invoice_month=date(2027, 2, 1),
            paid_on=date(2027, 2, 11),
            amount_cents=10000,
            source=PaymentSource.MANUAL,
        )
    )
    db.commit()
    assert upload(client, nubank["id"], _sample_pdf()).status_code == 201
    assert _paid(client, nubank["id"], "2027-02") == [(10000, "2027-02-11", "manual")]


@pytest.mark.parametrize(
    "case",
    [
        ("15 OUT", (5, 10), date(2027, 2, 15)),  # data da compra
        ("15 JAN", (14, 24), date(2027, 2, 15)),  # data da compra, mais de 12 meses antes
        ("20 FEV", (3, 10), date(2027, 2, 20)),  # data da cobrança, dentro do período
    ],
)
def test_installment_creates_future_parcels(client, db, nubank, case):
    day, (number, total), first = case
    _rule(client, "LOJA PARCELADA", "Compras parceladas")
    line = tx(day, f"Loja Parcelada - Parcela {number}/{total}", "40,00", final="1234")
    body = upload(client, nubank["id"], nubank_invoice_pdf([(PERSON, [line])])).json()
    assert (body["lines"][0]["status"], body["lines"][0]["installment_number"]) == ("identified", number)
    assert client.post(f"/api/invoice-imports/{body['id']}/confirm").status_code == 200
    created = db.scalars(
        select(Transaction)
        .where(Transaction.card_id == nubank["id"])
        .order_by(Transaction.installment_number)
    ).all()
    assert [(item.installment_number, item.amount_cents) for item in created] == [
        (index, 4000) for index in range(number, total + 1)
    ]
    assert created[0].date == first
    assert all(earlier.date < later.date for earlier, later in pairwise(created))


def test_same_nubank_invoice_returns_existing_and_undo(client, nubank, transport):
    first = upload(client, nubank["id"], _sample_pdf()).json()
    second = upload(client, nubank["id"], _sample_pdf())
    assert second.status_code == 200
    assert (second.json()["id"], second.json()["already_imported"]) == (first["id"], True)
    assert client.delete(f"/api/invoice-imports/{first['id']}").status_code == 204
    assert _paid(client, nubank["id"], "2027-02") == []


def test_nubank_invoice_as_statement_is_refused(client, nubank):
    response = upload(client, nubank["id"], _sample_pdf(), source="account_statement")
    assert response.status_code == 422
    assert response.json()["errors"] == [
        {
            "field": "file",
            "message": "Este arquivo é uma fatura de cartão. Escolha Fatura do cartão e o cartão.",
        }
    ]


def test_parse_document_dispatches_the_nubank_invoice():
    parsed = parse_document(SAMPLE)
    assert isinstance(parsed, ParsedInvoice)
    assert parsed.bank == "nubank"
    with pytest.raises(AppError) as unknown:
        parse_document("Fatura do Banco Qualquer")
    assert unknown.value.message == UNKNOWN


def test_invoice_of_another_bank_is_refused(client, db):
    inter = create_card(client, name="Inter", closing_day=5, due_day=12)
    assert upload(client, inter["id"], invoice_pdf(UBER, LOJA)).status_code == 201
    response = upload(client, inter["id"], _sample_pdf())
    assert response.status_code == 422
    assert response.json()["errors"] == [
        {
            "field": "card_id",
            "message": "Este cartão já recebeu faturas do Inter, e este PDF é uma fatura do Nubank. "
            "Escolha o cartão certo.",
        }
    ]
    assert db.scalars(select(CardPayment)).all() == []


def test_two_equal_installment_purchases_create_both_series(client, db, nubank):
    _rule(client, "LOJA", "Compras parceladas")
    lines = [
        tx("05 FEV", "Loja Aurora - Parcela 1/10", "150,00"),
        tx("07 FEV", "Loja Boreal - Parcela 1/10", "150,00"),
    ]
    body = upload(client, nubank["id"], nubank_invoice_pdf([(PERSON, lines)])).json()
    assert [line["status"] for line in body["lines"]] == ["identified", "identified"]
    assert client.post(f"/api/invoice-imports/{body['id']}/confirm").status_code == 200
    created = db.scalars(select(Transaction).where(Transaction.card_id == nubank["id"])).all()
    assert sorted((item.description, item.installment_number) for item in created) == [
        (name, number) for name in ("Loja Aurora", "Loja Boreal") for number in range(1, 11)
    ]


def _dates(client, card_id: int, month: str) -> dict:
    return client.get(f"/api/cards/{card_id}/invoice", params={"month": month}).json()


def test_importing_teaches_the_printed_dates(app, client, nubank):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)  # março fechou em 03/03 e vence em 12/03
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 04 MAR", emission="05 MAR 2027")
    assert upload(client, nubank["id"], pdf).status_code == 201  # fechamento impresso 05/03
    march = _dates(client, nubank["id"], "2027-03")
    assert (march["closing_date"], march["closing_source"]) == ("2027-03-03", "predicted")  # fechada fica
    assert (march["due_date"], march["due_source"]) == ("2027-03-12", "printed")
    assert _dates(client, nubank["id"], "2027-04")["closing_date"] == "2027-04-05"  # aprendeu o dia 5


def test_undoing_the_import_forgets_its_dates(app, client, nubank):  # Review Focus 2
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    typed = client.put(
        f"/api/cards/{nubank['id']}/invoice-dates",
        json={"invoice_month": "2027-03", "due_date": "2027-03-15"},
    )
    assert typed.status_code == 200, typed.text
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 04 MAR", emission="05 MAR 2027")
    imported = upload(client, nubank["id"], pdf).json()
    march = _dates(client, nubank["id"], "2027-03")
    assert (march["due_date"], march["due_source"]) == ("2027-03-12", "printed")
    assert client.delete(f"/api/invoice-imports/{imported['id']}").status_code == 204
    march = _dates(client, nubank["id"], "2027-03")
    assert (march["due_date"], march["due_source"]) == ("2027-03-15", "typed")
    assert _dates(client, nubank["id"], "2027-04")["closing_date"] == "2027-04-03"


def test_a_printed_due_a_little_early_belongs_to_its_own_invoice(app, client, nubank):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], due="11 MAR 2027")  # o cadastro diz dia 12
    assert upload(client, nubank["id"], pdf).status_code == 201
    march = _dates(client, nubank["id"], "2027-03")
    assert (march["due_date"], march["due_source"]) == ("2027-03-11", "printed")
    assert _dates(client, nubank["id"], "2027-04")["due_date"].startswith("2027-04")  # não empurra um mês


def test_a_printed_due_far_from_the_prediction_does_not_teach(app, client, nubank):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], due="25 MAR 2027")  # 13 dias depois do previsto
    assert upload(client, nubank["id"], pdf).status_code == 201
    assert _dates(client, nubank["id"], "2027-04")["due_date"] == "2027-04-12"
    assert client.get("/api/cards").json()[0]["rule_learned"] is False


def test_an_import_never_takes_the_dates_of_another(app, client, nubank):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    first = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])
    assert upload(client, nubank["id"], first).status_code == 201
    second = upload(client, nubank["id"], nubank_invoice_pdf(SAMPLE_PEOPLE, due="13 MAR 2027")).json()
    assert client.delete(f"/api/invoice-imports/{second['id']}").status_code == 204
    march = _dates(client, nubank["id"], "2027-03")
    assert (march["due_date"], march["due_source"]) == ("2027-03-12", "printed")


def test_undoing_the_only_import_announces_no_rule(app, client, nubank):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 04 MAR", emission="05 MAR 2027")
    imported = upload(client, nubank["id"], pdf).json()
    assert client.delete(f"/api/invoice-imports/{imported['id']}").status_code == 204
    listed = client.get("/api/cards").json()[0]
    assert (listed["rule_learned"], listed["new_rule_hits"]) == (False, None)


def test_nubank_emission_outside_2000_2100_is_refused(client, nubank):
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="01 DEZ A 31 DEZ", emission="31 DEZ 9999")
    response = upload(client, nubank["id"], pdf)
    assert response.status_code == 422, response.text
    assert response.json()["errors"] == [
        {"field": "file", "message": "A fatura traz uma data de emissão fora de 2000 a 2100."}
    ]


def test_nubank_line_dated_before_2000_is_refused(client, nubank):
    # a emissão de janeiro de 2000 passa na checagem dela, mas a compra de 21/12 seria de 1999
    pdf = nubank_invoice_pdf(
        [(PERSON, [tx("21 DEZ", "Loja", "30,00")])],
        previous=None,
        due="12 JAN 2000",
        emission="02 JAN 2000",
        period="20 DEZ A 01 JAN",
    )
    response = upload(client, nubank["id"], pdf)
    assert response.status_code == 422, response.text
    assert response.json()["errors"] == [
        {"field": "file", "message": "A fatura traz um lançamento com data fora de 2000 a 2100."}
    ]
    assert client.get("/api/invoice-imports").json()["imports"] == []


def test_nubank_emission_before_2000_is_refused(client, nubank):
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="01 DEZ A 31 DEZ", emission="31 DEZ 1999")
    response = upload(client, nubank["id"], pdf)
    assert response.status_code == 422, response.text
    assert response.json()["errors"] == [
        {"field": "file", "message": "A fatura traz uma data de emissão fora de 2000 a 2100."}
    ]


def test_nubank_expected_total_is_the_printed_total(client, nubank, transport):
    """O total do Nubank já desconta o estorno: o par compra e estorno não muda o esperado."""
    body = upload(client, nubank["id"], _sample_pdf()).json()
    assert [line["skip_reason"] for line in body["lines"]].count("refund") == 2
    assert client.post(f"/api/invoice-imports/{body['id']}/confirm").status_code == 200
    detail = client.get(f"/api/invoice-imports/{body['id']}").json()
    assert detail["expected_cents"] == detail["total_cents"] == 9_875
