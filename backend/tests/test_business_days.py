"""Dias úteis bancários: fim de semana e feriado (inclusive os móveis) passam para o dia útil seguinte."""

from datetime import date

import pytest

from financeiro.domain.business_days import easter, is_business_day, next_business_day, previous_business_day


@pytest.mark.parametrize(
    ("year", "sunday"),
    [(2025, date(2025, 4, 20)), (2026, date(2026, 4, 5)), (2027, date(2027, 3, 28))],
)
def test_easter(year, sunday):
    assert easter(year) == sunday


@pytest.mark.parametrize(
    ("day", "expected"),
    [
        (date(2026, 12, 7), date(2026, 12, 7)),  # segunda comum: fica
        (date(2026, 12, 5), date(2026, 12, 7)),  # sábado vai para segunda
        (date(2026, 12, 13), date(2026, 12, 14)),  # domingo
        (date(2026, 12, 25), date(2026, 12, 28)),  # Natal numa sexta
        (date(2026, 11, 2), date(2026, 11, 3)),  # Finados numa segunda
        (date(2026, 11, 20), date(2026, 11, 23)),  # Consciência Negra numa sexta
        (date(2026, 2, 16), date(2026, 2, 18)),  # segunda e terça de Carnaval: quarta
        (date(2026, 4, 3), date(2026, 4, 6)),  # Sexta-feira Santa
        (date(2026, 6, 4), date(2026, 6, 5)),  # Corpus Christi
    ],
)
def test_next_business_day(day, expected):
    assert next_business_day(day) == expected


def test_black_consciousness_day_is_a_holiday_only_since_2024():
    assert is_business_day(date(2023, 11, 20))
    assert not is_business_day(date(2024, 11, 20))


def test_previous_business_day_skips_weekends_and_holidays():
    assert previous_business_day(date(2026, 11, 15)) == date(2026, 11, 13)  # domingo e Proclamação
    assert previous_business_day(date(2026, 10, 12)) == date(2026, 10, 9)  # Aparecida, segunda
    assert previous_business_day(date(2026, 10, 14)) == date(2026, 10, 14)
