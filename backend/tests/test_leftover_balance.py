"""Saldo de hoje (o informado mais o que veio depois dele), o salário e o horizonte da conta."""

from datetime import date

import pytest

from financeiro.models import AccountBalance, RecurringRule
from financeiro.services.leftover.balance import balance_today, latest_balance, new_balance
from financeiro.services.leftover.salary import Salary, find_salary, horizon_for, is_stale
from tests.factories import create_card, create_category, create_income_category, create_transaction
from tests.leftover_samples import NOV_30, at, pix_fixa
from tests.leftover_samples import income_fixa as _income

NOV_28 = date(2026, 11, 28)


def _balance(db, user, cents: int, as_of: date, today: date = NOV_30) -> AccountBalance:
    balance = new_balance(db, user.id, cents, as_of, today)
    db.commit()
    return balance


def test_latest_informed_balance_wins_even_with_an_older_date(db, user):
    _balance(db, user, 50_000, date(2026, 11, 25))
    _balance(db, user, 40_000, date(2026, 11, 20))
    latest = latest_balance(db, user.id)
    assert latest is not None
    assert (latest.amount_cents, latest.as_of) == (40_000, date(2026, 11, 20))


def test_balance_today_counts_only_what_comes_after_the_balance_date(app, client, db, user):
    at(app, NOV_30)
    category = create_category(client)
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-11-28")  # já dentro do saldo
    create_transaction(client, category["id"], amount_cents=2_000, date="2026-11-29")
    assert balance_today(db, user.id, _balance(db, user, 100_000, NOV_28), NOV_30) == 98_000


@pytest.mark.parametrize("method", ["pix", "debit", "bank_slip", "transfer", "cash"])
def test_non_card_expenses_subtract(app, client, db, user, method):
    at(app, NOV_30)
    category = create_category(client)
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-11-29", payment_method=method)
    assert balance_today(db, user.id, _balance(db, user, 100_000, NOV_28), NOV_30) == 99_000


def test_income_adds_and_savings_bucket_subtracts(app, client, db, user):
    at(app, NOV_30)
    income = create_income_category(client)
    savings = create_category(client, name="Reserva", default_bucket="savings")
    create_transaction(client, income["id"], kind="income", amount_cents=5_000, date="2026-11-29")
    create_transaction(client, savings["id"], amount_cents=2_000, date="2026-11-29", bucket="savings")
    assert balance_today(db, user.id, _balance(db, user, 100_000, NOV_28), NOV_30) == 103_000


def test_card_purchase_only_moves_the_balance_through_its_payment(app, client, db, user):
    at(app, NOV_30)
    card = create_card(client)  # fecha dia 10: a compra de 29/11 cai na fatura aberta de dezembro
    category = create_category(client)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}
    create_transaction(client, category["id"], amount_cents=30_000, date="2026-11-29", **on_card)
    balance = _balance(db, user, 100_000, NOV_28)
    assert balance_today(db, user.id, balance, NOV_30) == 100_000
    for paid_on, cents in (("2026-11-27", 7_000), ("2026-11-29", 10_000)):  # o de 27/11 já está no saldo
        body = {"invoice_month": "2026-12", "paid_on": paid_on, "amount_cents": cents}
        assert client.post(f"/api/cards/{card['id']}/payments", json=body).status_code == 201
    assert balance_today(db, user.id, balance, NOV_30) == 90_000


def test_same_day_outflows_recorded_after_the_balance_leave_it(app, client, db, user):
    """Saldo de 30/11 informado de manhã; à tarde, um Pix, um pagamento de fatura e uma receita, de 30/11.

    As saídas registradas depois do saldo ainda não estavam nele. A receita fica dentro: se ela já tivesse
    caído antes do saldo, contá-la de novo deixaria a conta otimista.
    """
    at(app, NOV_30)
    card = create_card(client)  # fecha dia 10: a fatura aberta é a de dezembro
    category = create_category(client)
    income = create_income_category(client)
    payments = f"/api/cards/{card['id']}/payments"
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-11-30")  # antes do saldo
    before = {"invoice_month": "2026-12", "paid_on": "2026-11-30", "amount_cents": 7_000}
    assert client.post(payments, json=before).status_code == 201
    balance = _balance(db, user, 100_000, NOV_30)
    create_transaction(client, category["id"], amount_cents=2_000, date="2026-11-30")
    create_transaction(client, income["id"], kind="income", amount_cents=50_000, date="2026-11-30")
    after = {"invoice_month": "2026-12", "paid_on": "2026-11-30", "amount_cents": 30_000}
    assert client.post(payments, json=after).status_code == 201
    assert balance_today(db, user.id, balance, NOV_30) == 100_000 - 2_000 - 30_000


def test_a_fixa_the_balance_already_counted_stays_inside_when_confirmed_after_it(app, client, db, user):
    """Saldo de 30/11 de manhã. A Internet do dia 30, a confirmar, contava como dentro dele (a janela diz).

    Confirmada à tarde, continua dentro. O Aluguel do dia 10, pago hoje, não estava no saldo e sai.
    """
    at(app, NOV_30)
    internet = pix_fixa(client, "Internet", 10_000, 30, "2026-11")
    rent = pix_fixa(client, "Aluguel", 45_000, 10, "2026-12")
    balance = _balance(db, user, 100_000, NOV_30)
    for rule, month in ((internet, "2026-11"), (rent, "2026-12")):
        assert client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": month}).status_code == 201
    assert balance_today(db, user.id, balance, NOV_30) == 100_000 - 45_000


def test_a_balance_of_a_past_day_already_has_that_whole_day(app, client, db, user):
    """Informado em 30/11 com o fim do dia 28/11: o Pix de 28/11 lançado depois já estava nele."""
    at(app, NOV_30)
    category = create_category(client)
    balance = _balance(db, user, 100_000, NOV_28)
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-11-28")
    assert balance_today(db, user.id, balance, NOV_30) == 100_000


def test_future_dated_transaction_is_left_out_of_today(app, client, db, user):
    at(app, NOV_30)
    category = create_category(client)
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-12-03")
    assert balance_today(db, user.id, _balance(db, user, 100_000, NOV_28), NOV_30) == 100_000


def test_salary_is_the_largest_income_fixa_with_an_unconfirmed_occurrence(app, client, db, user):
    at(app, NOV_30)
    _income(client, "Salário", 200_000, 25)
    _income(client, "Freela", 50_000, 10)
    salary = find_salary(db, user.id, NOV_30)
    assert salary is not None
    assert (salary.rule.description, salary.next_date, salary.last_date) == (
        "Salário",
        date(2026, 12, 25),
        None,
    )
    assert horizon_for(salary, NOV_30) == date(2026, 12, 24)


def test_salary_tie_goes_to_the_earliest_then_the_lowest_id(app, client, db, user):
    at(app, NOV_30)
    _income(client, "Empresa A", 200_000, 25)
    _income(client, "Empresa B", 200_000, 5)
    salary = find_salary(db, user.id, NOV_30)
    assert salary is not None
    assert (salary.rule.description, salary.next_date) == ("Empresa B", date(2026, 12, 5))
    _income(client, "Empresa C", 300_000, 8)
    _income(client, "Empresa D", 300_000, 8)
    salary = find_salary(db, user.id, NOV_30)
    assert salary is not None
    assert salary.rule.description == "Empresa C"


def test_salary_confirmed_early_moves_to_the_next_cycle(app, client, db, user):
    dec_23 = date(2026, 12, 23)
    at(app, dec_23)
    rule = _income(client, "Salário", 200_000, 25)
    confirmed = client.post(
        f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-12", "date": "2026-12-23"}
    )
    assert confirmed.status_code == 201, confirmed.text
    salary = find_salary(db, user.id, dec_23)
    assert salary is not None
    assert (salary.next_date, salary.last_date) == (date(2027, 1, 25), dec_23)
    assert horizon_for(salary, dec_23) == date(2027, 1, 24)


def test_late_salary_last_date_is_the_last_confirmation(app, client, db, user):
    """Novembro atrasou: até ser confirmado, o último salário é o de outubro."""
    at(app, NOV_30)
    rule = _income(client, "Salário", 200_000, 25, start="2026-10")
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-10"}).status_code == 201
    salary = find_salary(db, user.id, NOV_30)
    assert salary is not None
    assert (salary.next_date, salary.last_date) == (date(2026, 12, 25), date(2026, 10, 25))
    confirm = {"month": "2026-11", "date": "2026-11-27"}
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json=confirm).status_code == 201
    salary = find_salary(db, user.id, NOV_30)
    assert salary is not None
    assert salary.last_date == date(2026, 11, 27)


def test_without_income_fixa_the_horizon_is_the_end_of_the_month(db, user):
    assert find_salary(db, user.id, NOV_30) is None
    assert horizon_for(None, NOV_30) == NOV_30
    assert horizon_for(None, date(2026, 11, 3)) == NOV_30


@pytest.mark.parametrize(("as_of", "stale"), [(date(2026, 11, 24), True), (date(2026, 11, 25), False)])
def test_balance_before_the_last_salary_is_stale(as_of, stale):
    salary = Salary(RecurringRule(description="Salário"), date(2026, 12, 25), date(2026, 11, 25))
    assert is_stale(as_of, salary, NOV_30) is stale


@pytest.mark.parametrize(("as_of", "stale"), [(date(2026, 10, 31), True), (date(2026, 11, 1), False)])
def test_without_salary_a_balance_from_last_month_is_stale(as_of, stale):
    assert is_stale(as_of, None, NOV_30) is stale
