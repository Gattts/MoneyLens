"""O histórico da previsão: despesas e fixas ainda não confirmadas, pelo mês de pagamento."""

import datetime as dt
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_
from sqlalchemy.orm import Session

from financeiro.domain.enums import Bucket, Kind
from financeiro.domain.months import month_bounds
from financeiro.models import Transaction
from financeiro.services.ownership import owned
from financeiro.services.summary import pending_paid_in


@dataclass(frozen=True)
class Expense:
    date: dt.date
    month: dt.date  # mês de pagamento: no cartão, o mês em que a fatura vence
    category_id: int
    amount_cents: int
    scheduled: bool  # fixa ou parcela: já se sabe que vem
    savings: bool = False  # investimento (grupo Poupança): só entra a fixa ou a parcela


def load_history(session: Session, user_id: int, until: date) -> list[Expense]:
    """Despesas do usuário com mês de pagamento anterior a `until` (o primeiro dia de um mês).

    A compra movida para uma fatura anterior à da data pode ser paga antes de `until` com data depois dele.
    O investimento avulso fica de fora: a previsão só conta o planejado (fixa ou parcela).
    """
    query = owned(Transaction, user_id).where(
        Transaction.kind == Kind.EXPENSE, or_(Transaction.date < until, Transaction.invoice_month < until)
    )
    expenses = []
    for tx in session.scalars(query).all():
        month = tx.payment_month
        if month < until:
            scheduled = tx.recurring_rule_id is not None or tx.installment_total is not None
            savings = tx.bucket is Bucket.SAVINGS
            if savings and not scheduled:
                continue
            expenses.append(Expense(tx.date, month, tx.category_id, tx.amount_cents, scheduled, savings))
    return expenses


def spending_history(session: Session, user_id: int, until: date) -> list[Expense]:
    """O histórico sem investimento nenhum: o que o modelo aprende e prevê."""
    return [expense for expense in load_history(session, user_id, until) if not expense.savings]


def pending_fixed(
    session: Session, user_id: int, month: date, after: date, *, savings: bool
) -> dict[int, int]:
    """Fixas de despesa ainda não confirmadas pagas no mês, com data depois de `after`, por categoria.

    `savings` escolhe as de investimento (grupo Poupança) ou as de gasto.
    """
    start, end = month_bounds(month)
    totals: dict[int, int] = defaultdict(int)
    for occurrence in pending_paid_in(session, user_id, start, end).get(start, []):
        rule = occurrence.rule
        if (
            rule.kind is Kind.EXPENSE
            and (rule.bucket is Bucket.SAVINGS) == savings
            and occurrence.date > after
        ):
            totals[rule.category_id] += rule.amount_cents
    return dict(totals)
