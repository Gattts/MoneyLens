"""Aprendizado da regra do cartão: regras candidatas competem pelas datas conferidas."""

from datetime import date

from financeiro.domain.calendar import CardCalendar, CardRule
from financeiro.domain.enums import DateField, DueShift, GapFrom
from financeiro.domain.learning import Learned, Sample, hit, learn


def due(month: date, day: date) -> Sample:
    return Sample(month, DateField.DUE, day)


def closing(month: date, day: date) -> Sample:
    return Sample(month, DateField.CLOSING, day)


def test_without_samples_the_registered_rule_stays():
    registered = CardRule.registered(10, 17)
    assert learn([], registered) == Learned(registered, 0)


def test_one_due_sample_on_another_day_moves_the_due_day():
    learned = learn([due(date(2026, 11, 1), date(2026, 11, 12))], CardRule.registered(5, 10))
    assert learned.rule == CardRule(due_day=12, due_offset=0, due_shift=DueShift.NEXT, closing_day=5)
    assert learned.hits == 1


def test_a_holiday_shift_keeps_the_registered_rule():
    registered = CardRule.registered(5, 12)
    for shown in (date(2026, 10, 12), date(2026, 10, 13)):  # 12/10 é feriado: o banco cobra em 13/10
        assert learn([due(date(2026, 10, 1), shown)], registered).rule == registered


def test_a_tie_keeps_the_registered_rule():
    samples = [due(date(2026, 9, 1), date(2026, 9, 10)), due(date(2026, 10, 1), date(2026, 10, 14))]
    assert learn(samples, CardRule.registered(5, 10)).rule == CardRule.registered(5, 10)


def test_the_most_recent_hit_breaks_a_tie_between_new_rules():
    samples = [due(date(2026, 9, 1), date(2026, 9, 15)), due(date(2026, 10, 1), date(2026, 10, 16))]
    assert learn(samples, CardRule.registered(5, 10)).rule.due_day == 16


def test_learning_looks_at_the_last_six_invoices():
    days = {1: 20, 2: 20, 3: 20, 4: 20, 5: 25, 6: 25, 7: 25}  # julho/2026: 25 é sábado, cobra em 27
    samples = [due(date(2026, m, 1), date(2026, m, d)) for m, d in days.items()]
    assert learn(samples, CardRule.registered(5, 10)).rule.due_day == 25  # com 7 faturas seria 20


def test_closing_seven_days_before_the_charge_is_learned():
    samples = [
        due(date(2026, 9, 1), date(2026, 9, 12)),
        closing(date(2026, 9, 1), date(2026, 9, 7)),
        due(date(2026, 10, 1), date(2026, 10, 12)),
        closing(date(2026, 10, 1), date(2026, 10, 6)),
        due(date(2026, 11, 1), date(2026, 11, 12)),
        closing(date(2026, 11, 1), date(2026, 11, 5)),
    ]
    learned = learn(samples, CardRule.registered(5, 12))
    assert learned.rule == CardRule(due_day=12, due_offset=0, closing_gap=7, gap_from=GapFrom.CHARGE)
    assert learned.hits == 3


def test_without_closing_samples_the_registered_gap_is_kept_when_the_day_no_longer_fits():
    samples = [due(date(2026, 12, 1), date(2026, 12, 8)), due(date(2027, 1, 1), date(2027, 1, 8))]
    learned = learn(samples, CardRule.registered(10, 17))
    assert learned.rule == CardRule(due_day=8, due_offset=0, closing_gap=7, gap_from=GapFrom.CONTRACT)


def test_hit_compares_the_charge_date_of_the_prediction():
    cal = CardCalendar.from_days(10, 17)
    assert hit(cal, due(date(2027, 1, 1), date(2027, 1, 17)))  # domingo: cobra em 18/01
    assert hit(cal, due(date(2027, 1, 1), date(2027, 1, 18)))
    assert not hit(cal, closing(date(2027, 1, 1), date(2027, 1, 9)))
