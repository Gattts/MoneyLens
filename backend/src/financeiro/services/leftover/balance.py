"""Saldo em conta: o último informado e o de hoje, atualizado pelo que veio depois dele."""

from datetime import date, timedelta

from sqlalchemy import and_, case, func, or_, select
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


def new_balance(session: Session, user_id: int, amount_cents: int, as_of: date) -> AccountBalance:
    """O saldo informado agora, já na sessão, com os maiores ids de lançamento e de pagamento da pessoa."""
    last_transaction = select(func.coalesce(func.max(Transaction.id), 0)).where(
        Transaction.user_id == user_id
    )
    last_payment = select(func.coalesce(func.max(CardPayment.id), 0)).where(CardPayment.user_id == user_id)
    balance = AccountBalance(
        user_id=user_id,
        amount_cents=amount_cents,
        as_of=as_of,
        last_transaction_id=int(session.scalar(last_transaction) or 0),
        last_payment_id=int(session.scalar(last_payment) or 0),
    )
    session.add(balance)
    return balance


def balance_today(session: Session, user_id: int, balance: AccountBalance, today: date) -> int:
    """O informado mais o que tem data depois dele e até hoje.

    Receitas somam; despesas fora do cartão (de qualquer grupo, inclusive poupança) e pagamentos de fatura,
    pela data do pagamento, subtraem. Compra no cartão só mexe no saldo pelo pagamento da fatura.

    Do dia do saldo, vale o que já estava registrado quando a pessoa o informou. A saída desse dia registrada
    depois ainda não estava nele (informou de manhã, pagou à tarde) e subtrai. A receita desse dia fica
    dentro: se ela já tivesse caído antes do saldo, somá-la de novo deixaria a conta otimista.
    """
    signed = case(
        (Transaction.kind == Kind.INCOME, Transaction.amount_cents), else_=-Transaction.amount_cents
    )
    moved = session.scalar(
        select(func.coalesce(func.sum(signed), 0)).where(
            Transaction.user_id == user_id,
            Transaction.payment_method != PaymentMethod.CREDIT_CARD,
            or_(
                Transaction.date > balance.as_of,
                and_(
                    Transaction.date == balance.as_of,
                    Transaction.kind == Kind.EXPENSE,
                    Transaction.id > balance.last_transaction_id,
                ),
            ),
            Transaction.date <= today,
        )
    )
    paid = session.scalar(
        select(func.coalesce(func.sum(CardPayment.amount_cents), 0)).where(
            CardPayment.user_id == user_id,
            or_(
                CardPayment.paid_on > balance.as_of,
                and_(CardPayment.paid_on == balance.as_of, CardPayment.id > balance.last_payment_id),
            ),
            CardPayment.paid_on <= today,
        )
    )
    return balance.amount_cents + int(moved or 0) - int(paid or 0)
