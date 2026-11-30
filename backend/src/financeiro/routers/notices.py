"""Avisos do sino: lembretes de vencimento e detecções de cobrança. A leitura também confere os avisos."""

import datetime as dt

from fastapi import APIRouter
from sqlalchemy import update

from financeiro.db import DbSession
from financeiro.deps import Today
from financeiro.domain.enums import NoticeClosing
from financeiro.models import Notice
from financeiro.schemas.common import ItemId
from financeiro.schemas.notices import NoticesOut, NoticesReadIn
from financeiro.security import CurrentUser
from financeiro.services.notices.check import check_notices
from financeiro.services.notices.store import notices_out
from financeiro.services.ownership import get_owned_or_404

router = APIRouter(prefix="/notices", tags=["avisos"])

NOT_FOUND = "Aviso não encontrado."


@router.get("")
def list_notices(session: DbSession, user: CurrentUser, today: Today) -> NoticesOut:
    """Contagem dos não lidos e os avisos abertos e recentes (confere os avisos antes)."""
    check_notices(session, user.id, today)
    session.commit()
    return notices_out(session, user.id)


@router.post("/read")
def read_notices(body: NoticesReadIn, session: DbSession, user: CurrentUser) -> NoticesOut:
    """Marca como lidos os avisos indicados ou, sem `ids`, todos os não lidos."""
    query = (
        update(Notice)
        .where(Notice.user_id == user.id, Notice.read_at.is_(None))
        .values(read_at=dt.datetime.now(dt.UTC))
    )
    if body.ids is not None:
        query = query.where(Notice.id.in_(body.ids))
    session.execute(query)
    session.commit()
    return notices_out(session, user.id)


@router.post("/{item_id}/close")
def close_notice(item_id: ItemId, session: DbSession, user: CurrentUser) -> NoticesOut:
    """Fecha o aviso pela pessoa ("Não é", "Agora não"): a mesma chave não volta."""
    notice = get_owned_or_404(session, Notice, item_id, user.id, NOT_FOUND)
    now = dt.datetime.now(dt.UTC)
    notice.closed_reason = NoticeClosing.DISMISSED
    notice.closed_at = notice.closed_at or now
    notice.read_at = notice.read_at or now
    session.commit()
    return notices_out(session, user.id)
