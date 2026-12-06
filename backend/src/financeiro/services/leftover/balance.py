"""Saldo em conta: o último informado e o de hoje, atualizado pelo que veio depois dele."""

from datetime import date, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from financeiro.domain.enums import Kind, PaymentMethod
from financeiro.domain.recurrence import occurrence_date
from financeiro.models import AccountBalance, CardPayment, RecurringRule, Transaction
from financeiro.services.ownership import owned

MAX_BALANCE_AGE = timedelta(days=60)  # saldo informado de até 60 dias atrás


def latest_balance(session: Session, user_id: int) -> AccountBalance | None:
    """O último informado vale, qualquer que seja a data dele."""
    query = owned(AccountBalance, user_id).order_by(
        AccountBalance.created_at.desc(), AccountBalance.id.desc()
    )
    return session.scalars(query.limit(1)).first()


def new_balance(
    session: Session, user_id: int, amount_cents: int, as_of: date, today: date
) -> AccountBalance:
    """O saldo informado agora, já na sessão.

    O saldo de hoje guarda os maiores ids de lançamento e de pagamento da pessoa: o dia ainda não acabou, e o
    que vier depois com a data dele é saída nova. O de um dia passado não guarda: aquele dia já tinha acabado.
    """
    balance = AccountBalance(user_id=user_id, amount_cents=amount_cents, as_of=as_of)
    if as_of == today:
        last_transaction = select(func.coalesce(func.max(Transaction.id), 0))
        last_payment = select(func.coalesce(func.max(CardPayment.id), 0))
        balance.last_transaction_id = int(
            session.scalar(last_transaction.where(Transaction.user_id == user_id)) or 0
        )
        balance.last_payment_id = int(session.scalar(last_payment.where(CardPayment.user_id == user_id)) or 0)
    session.add(balance)
    return balance


def balance_today(session: Session, user_id: int, balance: AccountBalance, today: date) -> int:
    """O informado mais o que tem data depois dele e até hoje.

    Receitas somam; despesas fora do cartão (de qualquer grupo, inclusive poupança) e pagamentos de fatura,
    pela data do pagamento, subtraem. Compra no cartão só mexe no saldo pelo pagamento da fatura. No saldo do
    próprio dia, as saídas daquele dia registradas depois dele também subtraem (`_outflows_after_saving`).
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
    after = _outflows_after_saving(session, user_id, balance)
    return balance.amount_cents + int(moved or 0) - int(paid or 0) - after


def _outflows_after_saving(session: Session, user_id: int, balance: AccountBalance) -> int:
    """No saldo do próprio dia: as saídas com a data dele registradas depois de ele ser informado.

    Informou de manhã e pagou à tarde: o pagamento ainda não estava no saldo. A receita desse dia fica dentro
    (se ela já tivesse caído antes do saldo, somá-la de novo deixaria a conta otimista). A confirmação de uma
    fixa marcada até a data do saldo também fica dentro: a janela do saldo a mostrou como já dentro dele.
    """
    if balance.last_transaction_id is None or balance.last_payment_id is None:
        return 0
    expenses = session.execute(
        select(Transaction.amount_cents, Transaction.recurrence_month, RecurringRule.day_of_month)
        .outerjoin(RecurringRule, RecurringRule.id == Transaction.recurring_rule_id)
        .where(
            Transaction.user_id == user_id,
            Transaction.payment_method != PaymentMethod.CREDIT_CARD,
            Transaction.kind == Kind.EXPENSE,
            Transaction.date == balance.as_of,
            Transaction.id > balance.last_transaction_id,
        )
    ).all()
    counted = sum(
        cents
        for cents, month, day in expenses
        if month is None or day is None or occurrence_date(month, day) > balance.as_of
    )
    paid = session.scalar(
        select(func.coalesce(func.sum(CardPayment.amount_cents), 0)).where(
            CardPayment.user_id == user_id,
            CardPayment.paid_on == balance.as_of,
            CardPayment.id > balance.last_payment_id,
        )
    )
    return counted + int(paid or 0)
