"""Conferência dos avisos: junta o que vale hoje e sincroniza com a tabela."""

import datetime as dt
from datetime import date

from sqlalchemy.orm import Session

from financeiro.services.notices.charges import charge_notices
from financeiro.services.notices.leftover import leftover_notices
from financeiro.services.notices.reminders import invoice_reminders, recurring_reminders
from financeiro.services.notices.store import WantedNotice, sync_notices


def wanted_notices(session: Session, user_id: int, today: date) -> list[WantedNotice]:
    """Os avisos que valem hoje, de todos os produtores."""
    return [
        *invoice_reminders(session, user_id, today),
        *recurring_reminders(session, user_id, today),
        *charge_notices(session, user_id, today),
        *leftover_notices(session, user_id, today),
    ]


def check_notices(session: Session, user_id: int, today: date) -> None:
    # `wanted_notices` é procurado no módulo na hora da chamada: os testes podem trocá-lo.
    sync_notices(session, user_id, wanted_notices(session, user_id, today), dt.datetime.now(dt.UTC), today)
