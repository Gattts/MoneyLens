"""Dias úteis bancários.

Não são dias úteis: sábado, domingo, feriados nacionais e os dias sem expediente bancário de data móvel
(segunda e terça de Carnaval, Sexta-feira Santa e Corpus Christi). Uma conta que vence num deles pode ser
paga no próximo dia útil sem atraso.
"""

from datetime import date, timedelta
from functools import cache

FIXED_HOLIDAYS = ((1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (12, 25))
SATURDAY = 5  # date.weekday(): segunda é 0
BLACK_CONSCIOUSNESS_SINCE = 2024  # 20/11 é feriado nacional desde a Lei 14.759/2023
# Dias a partir do domingo de Páscoa: Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi.
EASTER_OFFSETS = (-48, -47, -2, 60)


def easter(year: int) -> date:
    """Domingo de Páscoa no calendário gregoriano (algoritmo de Meeus/Jones/Butcher)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    weekday = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * weekday) // 451
    month, day = divmod(h + weekday - 7 * m + 114, 31)
    return date(year, month, day + 1)


@cache
def bank_holidays(year: int) -> frozenset[date]:
    fixed = {date(year, month, day) for month, day in FIXED_HOLIDAYS}
    if year >= BLACK_CONSCIOUSNESS_SINCE:
        fixed.add(date(year, 11, 20))
    sunday = easter(year)
    movable = {sunday + timedelta(days=offset) for offset in EASTER_OFFSETS}
    return frozenset(fixed | movable)


def is_business_day(day: date) -> bool:
    return day.weekday() < SATURDAY and day not in bank_holidays(day.year)


def next_business_day(day: date) -> date:
    """O próprio dia, se for útil; senão, o primeiro dia útil depois dele."""
    while not is_business_day(day):
        day += timedelta(days=1)
    return day


def previous_business_day(day: date) -> date:
    """O próprio dia, se for útil; senão, o último dia útil antes dele."""
    while not is_business_day(day):
        day -= timedelta(days=1)
    return day
