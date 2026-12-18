"""Mês de pagamento: compra no cartão conta no mês em que a fatura vence; o resto, no mês da data."""

from datetime import date

import pytest

from financeiro.domain.calendar import CardCalendar
from financeiro.domain.cash import payment_month, split_paid
from financeiro.domain.enums import Kind, PaymentMethod
from financeiro.models import RecurringRule, Transaction
from tests.factories import create_card, create_category, create_recurring, create_transaction

CARD = PaymentMethod.CREDIT_CARD
EXPENSE = Kind.EXPENSE


@pytest.mark.parametrize(
    ("cycle", "day", "expected"),
    [
        (
            CardCalendar.from_days(6, 12),
            date(2026, 11, 5),
            date(2026, 11, 1),
        ),  # antes do fechamento: fatura de novembro
        (
            CardCalendar.from_days(6, 12),
            date(2026, 11, 6),
            date(2026, 12, 1),
        ),  # no dia do fechamento: a seguinte
        (
            CardCalendar.from_days(29, 5),
            date(2026, 11, 28),
            date(2026, 12, 1),
        ),  # vence no mês seguinte ao fechamento
        (
            CardCalendar.from_days(29, 5),
            date(2026, 11, 30),
            date(2027, 1, 1),
        ),  # fatura de dezembro, paga em janeiro
        (
            CardCalendar.from_days(10, 10),
            date(2026, 11, 9),
            date(2026, 12, 1),
        ),  # vence no mesmo dia do fechamento
        (
            CardCalendar.from_days(31, 5),
            date(2026, 2, 27),
            date(2026, 3, 1),
        ),  # em fevereiro, o dia 31 vira 28
        (
            CardCalendar.from_days(31, 5),
            date(2026, 2, 28),
            date(2026, 4, 1),
        ),  # e a compra do dia 28 já é do fechamento
        (CardCalendar.from_days(31, 5), date(2026, 3, 1), date(2026, 4, 1)),
    ],
)
def test_card_purchase_counts_in_the_month_its_invoice_is_due(cycle, day, expected):
    assert payment_month(day, EXPENSE, CARD, cycle) == expected


@pytest.mark.parametrize(
    "method",
    [method for method in PaymentMethod if method is not PaymentMethod.CREDIT_CARD],
)
def test_other_methods_count_in_the_month_of_the_date(method):
    assert payment_month(date(2026, 11, 30), EXPENSE, method, CardCalendar.from_days(29, 5)) == date(
        2026, 11, 1
    )


def test_income_never_changes_month_even_on_the_card():
    assert payment_month(date(2026, 11, 30), Kind.INCOME, CARD, CardCalendar.from_days(29, 5)) == date(
        2026, 11, 1
    )


def test_card_without_cycle_falls_back_to_the_date():
    assert payment_month(date(2026, 11, 30), EXPENSE, CARD, None) == date(2026, 11, 1)


@pytest.mark.parametrize(
    ("month", "cycle", "expected"),
    [
        (date(2026, 11, 1), CardCalendar.from_days(6, 12), date(2026, 11, 1)),
        (date(2026, 11, 1), CardCalendar.from_days(29, 5), date(2026, 10, 1)),
        (date(2027, 1, 1), CardCalendar.from_days(29, 5), date(2026, 12, 1)),
    ],
)
def test_invoice_due_in_a_month(month, cycle, expected):
    assert cycle.due_invoice_month(month) == expected


@pytest.mark.parametrize(
    ("amounts", "paid", "total", "expected"),
    [
        ([100, 200], 300, 300, [(100, 0), (200, 0)]),
        ([100, 200], 0, 300, [(0, 100), (0, 200)]),
        ([100], 500, 100, [(100, 0)]),  # pagou mais que o total: tudo realizado
        ([], 50, 0, []),
        ([100], 0, 0, [(100, 0)]),  # fatura sem total conta como paga
    ],
)
def test_split_paid(amounts, paid, total, expected):
    assert split_paid(amounts, paid, total) == expected


def test_partial_payment_is_proportional_without_losing_cents():
    split = split_paid([101, 202], 150, 303)
    assert [realized + pending for realized, pending in split] == [101, 202]
    assert sum(realized for realized, _ in split) == 150


def test_transaction_and_recurring_rule_know_their_payment_month(client, db):
    card = create_card(client, closing_day=29, due_day=5)
    market = create_category(client)
    on_card = create_transaction(
        client, market["id"], date="2026-10-30", payment_method="credit_card", card_id=card["id"]
    )
    on_pix = create_transaction(client, market["id"], date="2026-10-30")
    rule = create_recurring(client, market["id"], payment_method="credit_card", card_id=card["id"])

    assert db.get(Transaction, on_card["id"]).payment_month == date(2026, 12, 1)
    assert db.get(Transaction, on_pix["id"]).payment_month == date(2026, 10, 1)
    assert db.get(RecurringRule, rule["id"]).payment_month_on(date(2026, 11, 10)) == date(2026, 12, 1)


def test_payment_month_follows_a_changed_card_before_any_reload(client, db):
    """Editar o cartão (ou trocar Pix por cartão) muda o card_id depois de a relação já estar carregada."""
    first = create_card(client, name="Fecha 20", closing_day=20, due_day=28)
    second = create_card(client, name="Fecha 26", closing_day=26, due_day=25)
    market = create_category(client)
    purchase = create_transaction(
        client, market["id"], date="2026-10-27", payment_method="credit_card", card_id=first["id"]
    )
    rule = create_recurring(client, market["id"], payment_method="credit_card", card_id=first["id"])
    transaction = db.get(Transaction, purchase["id"])
    recurring = db.get(RecurringRule, rule["id"])
    assert transaction.payment_month == date(2026, 11, 1)
    transaction.card_id = recurring.card_id = second["id"]
    assert transaction.payment_month == date(2026, 12, 1)
    assert recurring.payment_month_on(date(2026, 10, 27)) == date(2026, 12, 1)


def test_payment_month_follows_the_chosen_invoice():
    cal = CardCalendar.from_days(10, 17)
    day, november = date(2026, 10, 5), date(2026, 11, 1)
    assert payment_month(day, EXPENSE, CARD, cal) == date(2026, 10, 1)
    assert payment_month(day, EXPENSE, CARD, cal, chosen=november) == november
    assert payment_month(day, Kind.INCOME, CARD, cal, chosen=november) == date(2026, 10, 1)
    assert payment_month(day, EXPENSE, PaymentMethod.PIX, None, chosen=november) == date(2026, 10, 1)


def test_transaction_payment_month_follows_its_chosen_invoice(client, db):
    card = create_card(client, closing_day=10, due_day=17)
    market = create_category(client)
    purchase = create_transaction(
        client, market["id"], date="2026-10-05", payment_method="credit_card", card_id=card["id"]
    )
    transaction = db.get(Transaction, purchase["id"])
    assert transaction.payment_month == date(2026, 10, 1)
    transaction.invoice_month = date(2026, 11, 1)
    assert transaction.payment_month == date(2026, 11, 1)
