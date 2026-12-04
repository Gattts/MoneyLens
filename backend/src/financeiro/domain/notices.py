"""Momento de um lembrete de vencimento: faltando 1 ou 2 dias, no dia ou depois."""

from datetime import date
from enum import StrEnum

from financeiro.domain.enums import NoticeKind

SOON_DAYS = 2
RECURRING_OVERDUE_DAYS = 31  # o lembrete de fixa vencida vale até 31 dias
# Situações, não tarefas: quando deixam de valer ou a pessoa as fecha, saem do sino (nunca ficam "Resolvido").
SITUATION_KINDS = frozenset({NoticeKind.LEFTOVER_SHORT, NoticeKind.LEFTOVER_LOW})


class Moment(StrEnum):
    SOON = "soon"
    TODAY = "today"
    OVERDUE = "overdue"


def reminder_moment(due: date, today: date) -> Moment | None:
    """Mais de `SOON_DAYS` dias antes do vencimento ainda não lembra."""
    days = (due - today).days
    if days > SOON_DAYS:
        return None
    if days > 0:
        return Moment.SOON
    return Moment.TODAY if days == 0 else Moment.OVERDUE
