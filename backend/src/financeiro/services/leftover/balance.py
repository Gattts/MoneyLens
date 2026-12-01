"""Saldo em conta: o último informado e o de hoje, atualizado pelo que veio depois dele."""

from datetime import date, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from financeiro.domain.enums import Kind, PaymentMethod
from financeiro.models import AccountBalance, CardPayment, Transaction
from financeiro.services.ownership import owned

MAX_BALANCE_AGE = timedelta(days=60)  # saldo informado de até 60 dias atrás


def latest_balance(session: Session, user_id: int) -> AccountBalance | None:
    """O último informado vale, qualquer que seja a data dele."""
    query = owned(AccountBalance, user_id).order_by(
        AccountBalance.created_at.desc(), AccountBalance.id.desc()
    )
    return session.scalars(query.limit(1)).first()


def balance_today(session: Session, user_id: int, balance: AccountBalance, today: date) -> int:
    """O informado mais o que tem data depois dele e até hoje (a data do saldo vale como fim do dia).

    Receitas somam; despesas fora do cartão (de qualquer grupo, inclusive poupança) e pagamentos de fatura,
    pela data do pagamento, subtraem. Compra no cartão só mexe no saldo pelo pagamento da fatura.
    """
    signed = case(
        (Transaction.kind == Kind.INCOME, Transaction.amount_cents), else_=-Transaction.amount_cents
    )
    moved = session.scalar(
        select(func.coalesce(func.sum(signed), 0)).where(
            Transaction.user_id == user_id,
            Transaction.payment_method != PaymentMethod.CREDIT_CARD,
            Transaction.date > balance.as_of,
            Transaction.date <= today,
        )
    )
    paid = session.scalar(
        select(func.coalesce(func.sum(CardPayment.amount_cents), 0)).where(
            CardPayment.user_id == user_id,
            CardPayment.paid_on > balance.as_of,
            CardPayment.paid_on <= today,
        )
    )
    return balance.amount_cents + int(moved or 0) - int(paid or 0)
