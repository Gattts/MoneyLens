"""Calendário do cartão: regras por período e datas conhecidas no lugar do par fixo de dias."""

from dataclasses import replace
from datetime import date, timedelta

import pytest

from financeiro.domain.calendar import MIN_MONTH, CardCalendar, CardRule, KnownDate
from financeiro.domain.cards import (
    closing_date,
    due_date,
    effective_due_date,
    invoice_month_due_on,
    invoice_month_for,
    invoice_period,
    tracked_closed_months,
)
from financeiro.domain.enums import DateField, DateSource, DueShift, GapFrom, InvoiceStatus
from financeiro.domain.months import add_months, first_day

CLOSING_DAYS = (1, 5, 10, 25, 28, 29, 30, 31)
DUE_DAYS = (1, 5, 10, 12, 17, 28, 30, 31)


@pytest.mark.parametrize("closing_day", CLOSING_DAYS)
@pytest.mark.parametrize("due_day", DUE_DAYS)
def test_calendar_from_days_matches_the_fixed_day_functions(closing_day, due_day):
    cal = CardCalendar.from_days(closing_day, due_day)
    for month in (add_months(date(2026, 1, 1), n) for n in range(24)):
        assert cal.closing(month) == closing_date(month, closing_day)
        assert cal.period(month) == invoice_period(month, closing_day)
        assert cal.contract_due(month) == due_date(month, closing_day, due_day)
        assert cal.charge_date(month) == effective_due_date(month, closing_day, due_day)
        assert cal.payment_month_of(month) == first_day(due_date(month, closing_day, due_day))
        assert cal.due_invoice_month(month) == (month if due_day > closing_day else add_months(month, -1))
        assert cal.closing_source(month) is DateSource.PREDICTED
    day = date(2026, 1, 1)
    since = date(2026, 3, 1)
    while day < date(2027, 12, 31):
        assert cal.invoice_month_for(day) == invoice_month_for(day, closing_day)
        assert cal.invoice_month_due_on(day) == invoice_month_due_on(day, closing_day, due_day)
        assert cal.tracked_closed_months(day, since) == tracked_closed_months(
            day, closing_day, due_day, since
        )
        day += timedelta(days=1)


def test_known_dates_replace_the_prediction_of_their_invoice():
    jan = date(2027, 1, 1)
    known = {(jan, DateField.CLOSING): KnownDate(date(2027, 1, 8), DateSource.TYPED)}
    cal = replace(CardCalendar.from_days(10, 17), known=known)
    assert cal.closing(jan) == date(2027, 1, 8)
    assert cal.closing_source(jan) is DateSource.TYPED
    assert cal.period(date(2027, 2, 1))[0] == date(2027, 1, 8)
    assert cal.invoice_month_for(date(2027, 1, 8)) == date(2027, 2, 1)
    assert cal.invoice_month_for(date(2027, 1, 7)) == jan


def test_a_known_due_on_a_weekend_is_charged_on_the_next_business_day():
    jan = date(2027, 1, 1)
    known = {(jan, DateField.DUE): KnownDate(date(2027, 1, 16), DateSource.TYPED)}
    cal = replace(CardCalendar.from_days(10, 17), known=known)
    assert cal.charge_date(jan) == date(2027, 1, 18)
    assert cal.due_source(jan) is DateSource.TYPED
    assert cal.payment_month_of(jan) == jan


def test_previous_shift_charges_before_the_weekend():
    rule = CardRule(due_day=14, due_offset=0, due_shift=DueShift.PREVIOUS, closing_day=7)
    cal = CardCalendar(periods=((MIN_MONTH, rule),))
    assert cal.charge_date(date(2026, 11, 1)) == date(2026, 11, 13)  # 14/11 é sábado
    assert cal.invoice_month_due_on(date(2026, 11, 13)) == date(2026, 11, 1)


def test_the_shown_due_of_a_card_charged_the_business_day_before_is_the_charge():
    previous = CardRule(due_day=13, due_offset=0, due_shift=DueShift.PREVIOUS, closing_day=6)
    dec = date(2026, 12, 1)
    cal = CardCalendar(periods=((MIN_MONTH, previous),))
    assert cal.shown_due(dec) == date(2026, 12, 11)  # 13/12 é domingo: o banco mostra e cobra sex. 11/12
    holiday = CardCalendar(periods=((MIN_MONTH, replace(previous, due_day=12)),))
    assert holiday.shown_due(date(2026, 10, 1)) == date(2026, 10, 9)  # 12/10 é feriado
    # Vale a regra da fatura, e não a mais recente do cartão.
    later = CardCalendar(
        periods=((MIN_MONTH, previous), (date(2027, 1, 1), replace(previous, due_shift=DueShift.NEXT)))
    )
    assert later.shown_due(dec) == date(2026, 12, 11)
    typed = {(dec, DateField.DUE): KnownDate(date(2026, 12, 12), DateSource.TYPED)}
    assert replace(cal, known=typed).shown_due(dec) == date(2026, 12, 12)


def test_the_shown_due_of_a_card_charged_the_business_day_after_is_the_contract():
    cal = CardCalendar.from_days(6, 13)
    assert cal.shown_due(date(2026, 12, 1)) == date(2026, 12, 13)  # domingo: o banco cobra seg. 14/12
    typed = {(date(2026, 12, 1), DateField.DUE): KnownDate(date(2026, 12, 15), DateSource.TYPED)}
    assert replace(cal, known=typed).shown_due(date(2026, 12, 1)) == date(2026, 12, 15)  # o banco adiou
    printed = {(date(2026, 12, 1), DateField.DUE): KnownDate(date(2026, 12, 16), DateSource.PRINTED)}
    assert replace(cal, known=printed).shown_due(date(2026, 12, 1)) == date(
        2026, 12, 16
    )  # o da fatura importada


def test_gap_rule_closes_n_days_before_the_charge_or_the_contract():
    charge = CardRule(due_day=12, due_offset=0, closing_gap=7, gap_from=GapFrom.CHARGE)
    contract = replace(charge, gap_from=GapFrom.CONTRACT)
    dec = date(2026, 12, 1)  # 12/12 é sábado: cobra em 14/12
    assert CardCalendar(periods=((MIN_MONTH, charge),)).closing(dec) == date(2026, 12, 7)
    assert CardCalendar(periods=((MIN_MONTH, contract),)).closing(dec) == date(2026, 12, 5)


def test_rule_periods_apply_from_their_month():
    new = CardRule(due_day=13, due_offset=0, closing_day=6)
    cal = CardCalendar(periods=((MIN_MONTH, CardRule.registered(10, 17)), (date(2027, 1, 1), new)))
    assert cal.closing(date(2026, 12, 1)) == date(2026, 12, 10)
    assert cal.period(date(2027, 1, 1)) == (date(2026, 12, 10), date(2027, 1, 6))
    assert cal.charge_date(date(2027, 1, 1)) == date(2027, 1, 13)


def test_a_month_can_have_no_invoice_due_after_an_offset_change():
    new = CardRule(due_day=3, due_offset=1, closing_day=25)
    cal = CardCalendar(periods=((MIN_MONTH, CardRule.registered(20, 28)), (date(2027, 2, 1), new)))
    assert cal.payment_month_of(date(2027, 1, 1)) == date(2027, 1, 1)
    assert cal.payment_month_of(date(2027, 2, 1)) == date(2027, 3, 1)
    assert cal.due_invoice_month(date(2027, 2, 1)) is None
    assert cal.due_invoice_month(date(2027, 3, 1)) == date(2027, 2, 1)


def test_status_follows_a_known_closing():
    jan = date(2027, 1, 1)
    known = {(jan, DateField.CLOSING): KnownDate(date(2027, 1, 5), DateSource.TYPED)}
    cal = replace(CardCalendar.from_days(10, 17), known=known)
    status = cal.status(jan, date(2027, 1, 6), total_cents=100, paid_cents=0, tracked_since=date(2026, 1, 1))
    assert status is InvoiceStatus.CLOSED


def test_known_closing_in_the_next_month_keeps_the_first_days_in_its_invoice():
    october = date(2026, 10, 1)
    known = {(october, DateField.CLOSING): KnownDate(date(2026, 11, 2), DateSource.TYPED)}
    cal = replace(CardCalendar.from_days(28, 5), known=known)  # o banco fechou outubro em 02/11
    assert cal.invoice_month_for(date(2026, 11, 1)) == october
    assert cal.invoice_month_for(date(2026, 11, 2)) == date(2026, 11, 1)
    assert cal.period(date(2026, 11, 1)) == (date(2026, 11, 2), date(2026, 11, 28))


def test_an_invoice_due_on_saturday_is_not_overdue_on_sunday():
    cal = CardCalendar.from_days(5, 12)  # dezembro/2026: vence sáb. 12/12, o banco cobra seg. 14/12
    status = cal.status(
        date(2026, 12, 1), date(2026, 12, 13), total_cents=100, paid_cents=0, tracked_since=date(2026, 1, 1)
    )
    assert status is InvoiceStatus.CLOSED


def test_a_tie_between_two_printed_dues_goes_to_the_earlier_invoice():
    cal = CardCalendar.from_days(10, 17)  # cobra 17/11/2026 (ter) e 17/12/2026 (qui): o meio é 02/12
    assert cal.printed_invoice_month(date(2026, 12, 2)) == date(2026, 11, 1)
    assert cal.printed_invoice_month(date(2026, 12, 3)) == date(2026, 12, 1)


def test_invoice_of_prefers_the_chosen_invoice():
    cal = CardCalendar.from_days(10, 17)
    assert cal.invoice_of(date(2026, 10, 5)) == date(2026, 10, 1)
    assert cal.invoice_of(date(2026, 10, 5), date(2026, 11, 1)) == date(2026, 11, 1)


def test_choice_for_forgets_the_date_invoice():
    cal = CardCalendar.from_days(10, 17)
    day = date(2026, 10, 5)
    assert cal.choice_for(day, date(2026, 10, 1)) is None
    assert cal.choice_for(day, date(2026, 11, 1)) == date(2026, 11, 1)
    assert cal.choice_for(day, None) is None
