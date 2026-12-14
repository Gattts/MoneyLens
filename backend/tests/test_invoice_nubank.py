from datetime import date

import pytest

from financeiro.domain.invoices import ParsedInvoice
from financeiro.errors import AppError
from financeiro.services.invoices.inter import is_inter
from financeiro.services.invoices.nubank import is_nubank_statement
from financeiro.services.invoices.nubank_invoice import is_nubank_invoice, parse_nubank_invoice
from financeiro.services.invoices.pdf import read_pdf_text
from financeiro.services.invoices.picpay import is_picpay_statement
from tests import picpay_samples, statement_samples
from tests.invoice_samples import inter_text, row
from tests.nubank_invoice_samples import (
    IOF,
    LANCHE,
    PADARIA,
    PAGO,
    PERSON,
    SAMPLE,
    SAMPLE_PEOPLE,
    Tx,
    nubank_invoice_pdf,
    nubank_invoice_text,
    payment,
    tx,
)

EXPECTED = [
    (1, date(2027, 2, 5), "Lanche - NuPay", 3000, False, False),
    (2, date(2027, 2, 6), "Servidor Web", 5000, False, False),
    (3, date(2027, 2, 6), 'IOF de "Servidor Web"', 175, False, False),
    (4, date(2027, 2, 7), "Padaria", 1200, False, False),
    (5, date(2027, 2, 13), "Uber - NuPay", 500, False, False),
    (6, date(2027, 2, 20), "Uber - NuPay", 500, True, False),
    (7, date(2027, 2, 20), "Uber - NuPay", 500, False, False),
    (8, date(2027, 2, 10), "Pagamento em 10 FEV", 10000, True, True),
]


def _tuples(invoice: ParsedInvoice) -> list[tuple]:
    return [
        (line.position, line.date, line.description, line.amount_cents, line.is_credit, line.is_payment)
        for line in invoice.lines
    ]


def _message(text: str) -> str:
    with pytest.raises(AppError) as error:
        parse_nubank_invoice(text)
    assert error.value.field == "file"
    return error.value.message


def _number(text: str, fragment: str) -> int:
    return next(number for number, line in enumerate(text.splitlines(), start=1) if fragment in line)


def _one(*items: Tx, **options) -> str:
    return nubank_invoice_text([(PERSON, list(items))], **options)


def test_reads_lines_blocks_and_due_date():
    invoice = parse_nubank_invoice(SAMPLE)
    assert (invoice.bank, invoice.due_date) == ("nubank", date(2027, 3, 12))
    assert [card.final for card in invoice.cards] == [""]
    assert invoice.cards[0].total_cents == 9875
    assert _tuples(invoice) == EXPECTED


def test_simulation_total_and_limits_are_not_read():
    assert "Total a pagar   R$ 140,10" in SAMPLE
    assert "VALOR MÁXIMO PARA TRANSAÇÕES" in SAMPLE
    assert "Pagamentos de boleto no crédito" in SAMPLE
    assert len(parse_nubank_invoice(SAMPLE).lines) == 8


def test_hyphen_minus_is_a_credit():
    invoice = parse_nubank_invoice(_one(LANCHE, tx("08 FEV", "Loja", "5,00", credit=True, minus="-")))
    credit = invoice.lines[1]
    assert (credit.description, credit.amount_cents, credit.is_credit, credit.is_payment) == (
        "Loja",
        500,
        True,
        False,
    )


def test_thousands_separator():
    assert parse_nubank_invoice(_one(tx("08 FEV", "Loja", "1.234,56"))).lines[0].amount_cents == 123456


def test_page_break_keeps_the_lines():
    text = nubank_invoice_text(SAMPLE_PEOPLE, [PAGO], break_after=3)
    assert text.count("DE 03 FEV A 02 MAR") == 2
    assert _tuples(parse_nubank_invoice(text)) == EXPECTED


@pytest.mark.parametrize(
    ("emission", "day", "expected"),
    [
        ("28 JAN 2027", "03 DEZ", date(2026, 12, 3)),
        ("28 JAN 2027", "05 JAN", date(2027, 1, 5)),
        ("28 DEZ 2026", "03 DEZ", date(2026, 12, 3)),
        ("02 MAR 2027", "15 MAR", date(2026, 3, 15)),
    ],
)
def test_year_comes_from_the_emission_date(emission, day, expected):
    text = _one(tx(day, "Loja", "1,00"), emission=emission)
    assert parse_nubank_invoice(text).lines[0].date == expected


def test_feb_29_outside_a_leap_year_is_refused():
    text = _one(tx("29 FEV", "Loja", "1,00"))
    assert _message(text) == f"Não entendi a linha {_number(text, '29 FEV')} da fatura."


def test_unknown_month_is_refused():
    text = _one(tx("08 XYZ", "Loja", "1,00"))
    assert _message(text) == f"Não entendi a linha {_number(text, '08 XYZ')} da fatura."


def test_dated_line_without_value_is_refused():
    text = _one(LANCHE, Tx(("       08 FEV              Loja sem valor", ""), 0))
    assert _message(text) == f"Não entendi a linha {_number(text, 'Loja sem valor')} da fatura."


def test_payment_without_minus_is_refused():
    text = nubank_invoice_text([(PERSON, [LANCHE])], [payment("10 FEV", "100,00", minus="")])
    assert _message(text) == f"Não entendi a linha {_number(text, 'Pagamento em 10 FEV')} da fatura."


def test_conversion_line_is_ignored():
    servidor = tx(
        "06 FEV", "Servidor Web", "50,00", final="1234", extra=("USD 9.00", "Conversão: USD 1 =   R$ 5,55")
    )
    lines = parse_nubank_invoice(_one(servidor, IOF)).lines
    assert [(line.description, line.is_payment) for line in lines] == [
        ("Servidor Web", False),
        ('IOF de "Servidor Web"', False),
    ]


def test_lines_before_any_header_are_ordinary():
    text = "\n".join(line for line in SAMPLE.splitlines() if not line.strip().startswith(PERSON))
    lines = parse_nubank_invoice(text).lines
    assert len(lines) == 8
    assert not any(line.is_payment for line in lines[:7])


def test_summary_mismatch_is_refused():
    assert _message(nubank_invoice_text(SAMPLE_PEOPLE, [PAGO], total="99,00")) == (
        "A soma lida na fatura (R$ 98,75) não confere com o resumo (R$ 99,00). Nada foi importado."
    )


def test_payments_block_mismatch_is_refused():
    assert _message(nubank_invoice_text(SAMPLE_PEOPLE, [PAGO], payments_total="90,00")) == (
        "A soma dos pagamentos lidos (R$ 100,00) não confere com o total impresso (R$ 90,00). "
        "Nada foi importado."
    )


def test_summary_without_previous_invoice():
    text = nubank_invoice_text(SAMPLE_PEOPLE, previous=None)
    assert "Fatura anterior" not in text
    assert parse_nubank_invoice(text).cards[0].total_cents == 9875


def test_missing_total_to_pay_is_refused():
    assert _message(nubank_invoice_text(SAMPLE_PEOPLE, [PAGO], show_total=False)) == (
        "Não encontrei o total a pagar no resumo da fatura."
    )


def test_missing_due_date_is_refused():
    assert _message(SAMPLE.replace("Data de vencimento", "Vencimento")) == (
        "Não encontrei a data de vencimento da fatura."
    )


def test_missing_emission_is_refused():
    assert (
        _message(SAMPLE.replace("EMISSÃO E ENVIO", "ENVIO")) == "Não encontrei a data de emissão da fatura."
    )


def test_no_lines_is_refused():
    assert _message(nubank_invoice_text([])) == "Não encontrei lançamentos nesta fatura."


def test_two_people_blocks_are_read():
    invoice = parse_nubank_invoice(nubank_invoice_text([(PERSON, [LANCHE]), ("Bruno Lima", [PADARIA])]))
    assert [line.description for line in invoice.lines] == ["Lanche - NuPay", "Padaria"]
    assert invoice.cards[0].total_cents == 4200


def test_invoice_with_only_a_payment():
    invoice = parse_nubank_invoice(nubank_invoice_text([], [PAGO]))
    assert [(line.description, line.is_payment) for line in invoice.lines] == [("Pagamento em 10 FEV", True)]
    assert invoice.cards[0].total_cents == 0


def test_previous_invoice_partly_paid():
    interest = tx("02 MAR", "Juros de rotativo", "20,00")
    text = nubank_invoice_text([(PERSON, [LANCHE, interest])], [PAGO], previous="300,00", received="100,00")
    assert "R$ 250,00" in text
    assert parse_nubank_invoice(text).cards[0].total_cents == 5000


def test_other_credit_keeps_its_description():
    credit = parse_nubank_invoice(
        _one(LANCHE, tx("21 FEV", "Crédito promocional", "3,00", credit=True))
    ).lines[1]
    assert (credit.description, credit.is_credit, credit.is_payment) == ("Crédito promocional", True, False)


def test_two_payments_in_the_block():
    payments = [payment("10 FEV", "60,00"), payment("15 FEV", "40,00")]
    lines = parse_nubank_invoice(nubank_invoice_text([(PERSON, [LANCHE])], payments)).lines
    assert [(line.amount_cents, line.is_payment) for line in lines[1:]] == [(6000, True), (4000, True)]


def test_reads_synthetic_pdf_end_to_end():
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])
    extracted = read_pdf_text(pdf, password=None, saved_password=None).text
    assert _tuples(parse_nubank_invoice(extracted)) == EXPECTED


def test_detectors_do_not_overlap():
    others = [
        statement_samples.statement_text([]),
        picpay_samples.statement_text([]),
        inter_text([("1111****2222", [row("05 de set. 2026", "LOJA", "R$ 1,00")], "R$ 1,00")]),
        "Nu Pagamentos S.A.\nRESUMO DA FATURA ATUAL\nVALOR MÁXIMO PARA TRANSAÇÕES",
    ]
    assert is_nubank_invoice(SAMPLE)
    assert not any(is_nubank_invoice(text) for text in others)
    assert not (is_nubank_statement(SAMPLE) or is_inter(SAMPLE) or is_picpay_statement(SAMPLE))


@pytest.mark.parametrize(
    ("day", "description", "expected", "bought"),
    [
        ("15 OUT", "Loja Parcelada - Parcela 5/10", ("Loja Parcelada", 5, 10), date(2026, 10, 15)),
        ("15 JAN", "LOJA PARCELA 2/3", ("LOJA", 2, 3), date(2027, 1, 15)),
    ],
)
def test_installment_suffix_is_read(day, description, expected, bought):
    line = parse_nubank_invoice(_one(tx(day, description, "40,00", final="1234"))).lines[0]
    assert (line.description, line.installment_number, line.installment_total) == expected
    assert line.date == bought


@pytest.mark.parametrize(
    "description",
    [
        "Loja - Parcela 2 de 10",
        "Loja - Parcela 11/10",
        "Loja - Parcela 0/10",
        "Loja - Parcela 1/1",
        "Parcelamento de fatura",
        "Loja (parcela 2/10) extra",
    ],
)
def test_unknown_installment_format_is_refused(description):
    text = _one(tx("08 FEV", description, "40,00"))
    assert _message(text) == f"Não entendi a linha {_number(text, description)} da fatura."


def test_installment_beyond_twelve_gets_the_purchase_year():
    line = parse_nubank_invoice(_one(tx("15 JAN", "Loja - Parcela 14/24", "40,00"))).lines[0]
    assert (line.date, line.installment_number) == (date(2026, 1, 15), 14)


def test_installment_dated_in_the_period_is_the_charge_date():
    line = parse_nubank_invoice(_one(tx("20 FEV", "Loja - Parcela 3/10", "40,00"))).lines[0]
    assert line.date == date(2026, 12, 20)


def test_non_payment_inside_the_payments_block_is_refused():
    refund = tx("12 FEV", "Estorno de Loja", "5,00", credit=True)
    text = nubank_invoice_text([(PERSON, [LANCHE])], [PAGO, refund])
    assert _message(text) == f"Não entendi a linha {_number(text, 'Estorno de Loja')} da fatura."


def test_prepaid_installments_of_one_purchase_are_refused():
    text = _one(*[tx("20 FEV", f"Loja - Parcela {number}/10", "40,00") for number in range(5, 11)])
    assert _message(text) == f"Não entendi a linha {_number(text, 'Loja - Parcela 6/10')} da fatura."


@pytest.mark.parametrize(
    ("first", "second"),
    [
        (("20 FEV", "Loja A - Parcela 2/10", "40,00"), ("20 FEV", "Loja B - Parcela 3/10", "40,00")),
        (("20 FEV", "Loja - Parcela 2/10", "40,00"), ("20 FEV", "Loja - Parcela 3/10", "55,00")),
        (("20 FEV", "Loja - Parcela 2/10", "40,00"), ("20 FEV", "Loja - Parcela 3/12", "40,00")),
        (("20 FEV", "Loja - Parcela 2/10", "40,00"), ("21 FEV", "Loja - Parcela 3/10", "40,00")),
    ],
)
def test_installments_of_different_purchases_are_read(first, second):
    lines = parse_nubank_invoice(_one(tx(*first), tx(*second))).lines
    assert [line.installment_number for line in lines] == [2, 3]


@pytest.mark.parametrize(
    ("day", "description"),
    [
        ("02 FEV", "Loja - Parcela 3/10"),
        ("15 OUT", "LOJA PARCELA 2/3"),
        ("15 JAN", "Loja - Parcela 15/24"),
        ("30 OUT", "Loja - Parcela 2/10"),
    ],
)
def test_installment_far_from_this_invoice_is_refused(day, description):
    text = _one(tx(day, description, "40,00"))
    assert _message(text) == f"Não entendi a linha {_number(text, description)} da fatura."


def test_installment_charged_two_months_before_the_period_is_read():
    line = parse_nubank_invoice(_one(tx("01 NOV", "Loja - Parcela 2/10", "40,00"))).lines[0]
    assert (line.date, line.installment_number) == (date(2026, 11, 1), 2)


@pytest.mark.parametrize("day", ["10 JAN", "15 JAN"])  # 15 JAN: a parcela 2 cairia no dia da emissão
def test_parcel_with_two_readings_in_a_long_period_is_refused(day):
    text = _one(
        tx(day, "Loja - Parcela 2/5", "40,00"),
        due="25 FEV 2027",
        emission="15 FEV 2027",
        period="03 JAN A 15 FEV",
    )
    assert _message(text) == f"Não entendi a linha {_number(text, 'Loja - Parcela 2/5')} da fatura."


def test_line_on_the_emission_day_keeps_the_emission_year():
    text = nubank_invoice_text([(PERSON, [tx("02 MAR", "Loja", "1,00")])], [payment("02 MAR", "100,00")])
    assert [line.date for line in parse_nubank_invoice(text).lines] == [date(2027, 3, 2), date(2027, 3, 2)]


def test_installment_charged_on_the_first_day_of_the_period():
    line = parse_nubank_invoice(_one(tx("03 FEV", "Loja - Parcela 3/10", "40,00"))).lines[0]
    assert line.date == date(2026, 12, 3)


def test_installment_whose_charge_falls_on_the_emission_day():
    line = parse_nubank_invoice(_one(tx("02 JAN", "Loja - Parcela 3/10", "40,00"))).lines[0]
    assert line.date == date(2027, 1, 2)


def test_all_twelve_months():
    months = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"]
    items = [tx(f"10 {month}", f"Loja {month}", "1,00") for month in months]
    text = _one(*items, due="30 DEZ 2027", emission="20 DEZ 2027", period="21 NOV A 20 DEZ")
    dates = [line.date for line in parse_nubank_invoice(text).lines]
    assert dates == [date(2027, month, 10) for month in range(1, 13)]


def test_nubank_invoice_brings_its_closing_date():
    assert parse_nubank_invoice(SAMPLE).closing_date == date(2027, 3, 3)  # período 03 FEV A 02 MAR


def test_a_period_ending_after_the_emission_keeps_its_year():
    text = _one(LANCHE, period="03 FEV A 04 MAR", emission="02 MAR 2027")
    assert parse_nubank_invoice(text).closing_date == date(2027, 3, 5)
