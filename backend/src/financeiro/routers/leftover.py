"""Quanto vai sobrar até a véspera do próximo salário, a partir do saldo em conta informado pela pessoa."""

from fastapi import APIRouter

from financeiro.db import DbSession
from financeiro.deps import Today
from financeiro.errors import invalid
from financeiro.models import AccountBalance
from financeiro.schemas.leftover import AccountBalanceIn, LeftoverOut
from financeiro.security import CurrentUser
from financeiro.services.leftover.balance import MAX_BALANCE_AGE
from financeiro.services.leftover.projection import leftover

router = APIRouter(tags=["quanto vai sobrar"])

FUTURE_BALANCE = "A data não pode ser depois de hoje."
OLD_BALANCE = "Use um saldo dos últimos 60 dias."


@router.get("/leftover")
def get_leftover(session: DbSession, user: CurrentUser, today: Today) -> LeftoverOut:
    """O saldo de hoje e o que ainda sai e entra até a véspera do próximo salário."""
    return leftover(session, user.id, today)


@router.post("/account-balance", status_code=201)
def save_balance(body: AccountBalanceIn, session: DbSession, user: CurrentUser, today: Today) -> LeftoverOut:
    """Informa o saldo em conta de um dia; vale o último informado. Devolve a projeção nova."""
    if body.as_of > today:
        raise invalid("as_of", FUTURE_BALANCE)
    if body.as_of < today - MAX_BALANCE_AGE:
        raise invalid("as_of", OLD_BALANCE)
    session.add(AccountBalance(user_id=user.id, amount_cents=body.amount_cents, as_of=body.as_of))
    session.commit()
    return leftover(session, user.id, today)
