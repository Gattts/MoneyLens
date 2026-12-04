"""Guarda dos avisos: sincroniza a tabela com os avisos que valem hoje e monta a lista do sino."""

import datetime as dt
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session

from financeiro.domain.charges import WINDOW_MONTHS
from financeiro.domain.enums import NoticeClosing, NoticeKind
from financeiro.domain.months import add_months, first_day
from financeiro.domain.notices import RECURRING_OVERDUE_DAYS, SITUATION_KINDS
from financeiro.models import Notice
from financeiro.schemas.notices import NoticeData, NoticeOut, NoticesOut
from financeiro.services.ownership import owned

RECENT_NOTICES = 30


@dataclass(frozen=True)
class WantedNotice:
    """Um aviso que vale hoje; a chave diz se é o mesmo de uma conferência anterior."""

    kind: NoticeKind
    key: str
    data: NoticeData


def insert_notice(session: Session, values: dict[str, Any]) -> bool:
    """Grava o aviso; se outra conferência acabou de gravar a mesma chave (duas abas), não faz nada."""
    dialect = postgresql if session.get_bind().dialect.name == "postgresql" else sqlite
    statement = (
        dialect.insert(Notice)
        .values(**values)
        .on_conflict_do_nothing(index_elements=["user_id", "key"])
        .returning(Notice.id)
    )
    # RETURNING em vez de rowcount: no Postgres, o rowcount de um INSERT pela sessão não diz se inseriu.
    return session.execute(statement).first() is not None


def has_expired(kind: NoticeKind, data: NoticeData, today: date) -> bool:
    """O aviso deixou de valer pelo tempo (o momento passou ou saiu da janela), e não porque foi resolvido."""
    month = first_day(today)
    due, dates, months = data.due_date, data.dates or [], data.months or []
    if kind in SITUATION_KINDS:  # situação, não tarefa: quando deixa de valer, sai do sino
        expired = True
    elif kind in (NoticeKind.INVOICE_DUE_SOON, NoticeKind.RECURRING_DUE_SOON):
        expired = due is not None and today >= due
    elif kind in (NoticeKind.INVOICE_DUE_TODAY, NoticeKind.RECURRING_DUE_TODAY):
        expired = due is not None and today > due
    elif kind == NoticeKind.RECURRING_OVERDUE:
        expired = due is not None and (today - due).days > RECURRING_OVERDUE_DAYS
    elif kind == NoticeKind.DUPLICATE_CHARGE:
        expired = bool(dates) and min(dates) < add_months(month, 1 - WINDOW_MONTHS)
    elif kind == NoticeKind.PRICE_INCREASE:
        expired = data.month is not None and data.month != month
    elif kind == NoticeKind.NEW_RECURRING:
        expired = bool(months) and max(months) < add_months(month, -1)
    else:
        expired = False  # fatura vencida: fica aberta até pagar
    return expired


def sync_notices(
    session: Session, user_id: int, wanted: Iterable[WantedNotice], now: dt.datetime, today: date
) -> None:
    """Cria o que falta, fecha o que deixou de valer e reabre o que voltou a valer.

    Fecha como expirado o que passou pelo tempo (some do sino) e como resolvido o resto ("Resolvido" no
    sino). O aviso fechado pela pessoa fica fechado.
    """
    desired = {notice.key: notice for notice in wanted}
    existing = {
        notice.key: notice
        for notice in session.scalars(
            owned(Notice, user_id).where(or_(Notice.closed_at.is_(None), Notice.key.in_(desired)))
        )
    }
    for key, notice in desired.items():
        data = notice.data.model_dump(mode="json", exclude_none=True)
        current = existing.get(key)
        if current is None:
            insert_notice(session, {"user_id": user_id, "kind": notice.kind, "key": key, "data": data})
        elif current.closed_at is not None:
            if current.closed_reason != NoticeClosing.DISMISSED:
                current.closed_at, current.closed_reason, current.read_at = None, None, None
                current.data = data
        elif current.data != data:
            current.data = data
    for key, current in existing.items():
        if current.closed_at is None and key not in desired:
            expired = has_expired(current.kind, NoticeData.model_validate(current.data), today)
            current.closed_at = now
            current.closed_reason = NoticeClosing.EXPIRED if expired else NoticeClosing.RESOLVED
    session.flush()


def notices_out(session: Session, user_id: int) -> NoticesOut:
    """O que expirou não aparece: o sino mostra só o momento atual de cada lembrete.

    Os avisos de sobra fechados também não aparecem, nem os que a pessoa fechou: são situações, não tarefas.
    """
    visible = owned(Notice, user_id).where(
        or_(
            Notice.closed_reason.is_(None),
            and_(Notice.closed_reason != NoticeClosing.EXPIRED, Notice.kind.not_in(SITUATION_KINDS)),
        )
    )
    unread = session.scalar(
        select(func.count()).select_from(
            visible.where(Notice.closed_at.is_(None), Notice.read_at.is_(None)).subquery()
        )
    )
    closed_last = case((Notice.closed_at.is_(None), 0), else_=1)
    rows = session.scalars(
        visible.order_by(closed_last, Notice.created_at.desc(), Notice.id.desc()).limit(RECENT_NOTICES)
    ).all()
    items = [
        NoticeOut(
            id=row.id,
            kind=row.kind,
            data=NoticeData.model_validate(row.data),
            created_at=row.created_at,
            read_at=row.read_at,
            closed_at=row.closed_at,
        )
        for row in rows
    ]
    return NoticesOut(unread=unread or 0, items=items)
