"""Aprendizado da regra do cartão: regras candidatas competem pelas datas conferidas."""

from datetime import date

from financeiro.domain.calendar import MIN_MONTH, CardCalendar, CardRule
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


def test_a_due_moving_into_the_next_month_is_learned():
    learned = learn([due(date(2026, 10, 1), date(2026, 11, 3))], CardRule.registered(25, 28))
    assert (learned.rule.due_day, learned.rule.due_offset) == (3, 1)
    cal = CardCalendar(periods=((MIN_MONTH, learned.rule),))
    assert cal.payment_month_of(date(2026, 10, 1)) == date(2026, 11, 1)


def test_a_bank_that_charges_on_the_previous_business_day_is_learned():
    samples = [due(date(2027, 2, 1), date(2027, 2, 5)), due(date(2027, 3, 1), date(2027, 3, 8))]  # Carnaval
    learned = learn(samples, CardRule.registered(1, 8))
    assert (learned.rule.due_day, learned.rule.due_shift, learned.hits) == (8, DueShift.PREVIOUS, 2)


def test_a_due_shown_on_monday_after_a_weekend_learns_the_shown_day():
    learned = learn([due(date(2026, 12, 1), date(2026, 12, 14))], CardRule.registered(5, 10))
    assert learned.rule.due_day == 14  # 12 e 13 (fim de semana) também cobrariam 14/12


def test_one_typed_closing_learns_a_fixed_day():
    learned = learn([closing(date(2026, 11, 1), date(2026, 11, 6))], CardRule.registered(5, 12))
    assert (learned.rule.closing_day, learned.rule.closing_gap) == (6, None)


def test_a_closing_counted_from_the_contract_is_learned():
    samples = [
        closing(date(2027, 1, 1), date(2027, 1, 27)),  # vence 03/02 (qua)
        closing(date(2027, 2, 1), date(2027, 2, 24)),  # vence 03/03 (qua)
        closing(
            date(2027, 3, 1), date(2027, 3, 27)
        ),  # vence sáb. 03/04 (cobra 05/04): 7 dias antes do contrato
    ]
    learned = learn(samples, CardRule.registered(25, 3))
    assert (learned.rule.closing_gap, learned.rule.gap_from, learned.hits) == (7, GapFrom.CONTRACT, 3)


def test_the_most_recent_typed_closing_breaks_a_tie():
    samples = [closing(date(2026, 10, 1), date(2026, 10, 6)), closing(date(2026, 11, 1), date(2026, 11, 7))]
    assert learn(samples, CardRule.registered(5, 12)).rule.closing_day == 7


def test_hits_count_only_the_latest_consecutive_invoices():
    samples = [
        due(date(2026, 8, 1), date(2026, 8, 12)),
        due(date(2026, 9, 1), date(2026, 9, 14)),  # 12/09 é sábado
        due(date(2026, 10, 1), date(2026, 10, 13)),  # 12/10 é feriado
        due(date(2026, 11, 1), date(2026, 11, 10)),  # a mais recente erra
    ]
    learned = learn(samples, CardRule.registered(5, 10))
    assert (learned.rule.due_day, learned.hits) == (12, 0)


def test_learning_uses_exactly_six_invoices():
    # As seis mais recentes (mar..ago): 25 em mar, jul e ago; 20 em abr, mai e jun. Empate: 25 acertou por
    # último.
    # Com cinco (abr..ago), 20 ganharia por 3 a 2; com sete (fev..ago), 20 ganharia por 4 a 3.
    days = {1: 20, 2: 20, 3: 25, 4: 20, 5: 20, 6: 20, 7: 25, 8: 25}
    samples = [due(date(2027, m, 1), date(2027, m, d)) for m, d in days.items()]
    assert learn(samples, CardRule.registered(5, 10)).rule.due_day == 25


def test_a_gap_that_fits_both_ways_counts_from_the_charge():
    samples = [  # vencimentos (dia 3) em dias úteis: contar da cobrança ou do contrato dá o mesmo
        closing(date(2027, 1, 1), date(2027, 1, 27)),  # vence qua. 03/02
        closing(date(2027, 2, 1), date(2027, 2, 24)),  # vence qua. 03/03
        closing(date(2027, 5, 1), date(2027, 5, 27)),  # vence qui. 03/06
    ]
    learned = learn(samples, CardRule.registered(25, 3))
    assert (learned.rule.closing_gap, learned.rule.gap_from, learned.hits) == (7, GapFrom.CHARGE, 3)


def test_a_ten_day_gap_before_the_charge_is_learned():
    samples = [
        closing(date(2026, 11, 1), date(2026, 11, 7)),  # vence ter. 17/11
        closing(date(2026, 12, 1), date(2026, 12, 7)),  # vence qui. 17/12
        closing(
            date(2027, 1, 1), date(2027, 1, 8)
        ),  # vence dom. 17/01, cobra 18/01: 10 dias antes da cobrança
    ]
    learned = learn(samples, CardRule.registered(5, 17))
    assert (learned.rule.closing_gap, learned.rule.gap_from, learned.hits) == (10, GapFrom.CHARGE, 3)
