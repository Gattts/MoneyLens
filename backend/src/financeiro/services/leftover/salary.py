"""O salário: a maior fixa de receita ainda a confirmar, que define até quando vai a conta do que sobra."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from financeiro.domain.enums import Kind
from financeiro.domain.months import add_months, first_day, month_bounds
from financeiro.models import RecurringRule, Transaction
from financeiro.services.summary import pending_occurrences

ONE_DAY = timedelta(days=1)


@dataclass(frozen=True)
class Salary:
    rule: RecurringRule
    next_date: date  # a ocorrência a confirmar que define o horizonte
    last_date: date | None  # o último confirmado até hoje, pela data do lançamento
    last_transaction_id: int | None = None  # o maior id entre as confirmações: diz se veio depois do saldo


def find_salary(session: Session, user_id: int, today: date) -> Salary | None:
    """A fixa de receita de maior valor com ocorrência a confirmar de amanhã até o fim do mês seguinte.

    No empate, vale a que acontece antes, depois a de menor id. Confirmar o salário antes do dia leva a conta
    para o ciclo seguinte.
    """
    window = pending_occurrences(session, today + ONE_DAY, add_months(first_day(today), 2), user_id)
    incomes = [occurrence for occurrence in window if occurrence.rule.kind is Kind.INCOME]
    if not incomes:
        return None
    chosen = min(
        incomes, key=lambda occurrence: (-occurrence.rule.amount_cents, occurrence.date, occurrence.rule.id)
    )
    last_date, last_id = _last_salary(session, user_id, chosen.rule, today)
    return Salary(chosen.rule, chosen.date, last_date, last_id)


def _last_salary(
    session: Session, user_id: int, rule: RecurringRule, today: date
) -> tuple[date | None, int | None]:
    """A data do último salário confirmado até hoje (a do lançamento) e o maior id entre as confirmações.

    O que ainda não foi confirmado não conta, nem com a data da agenda vencida: pedir outro saldo antes de o
    salário cair faria ele sumir da conta, porque a ocorrência atrasada passaria a contar como já recebida.
    """
    last_date, last_id = session.execute(
        select(func.max(Transaction.date), func.max(Transaction.id)).where(
            Transaction.user_id == user_id,
            Transaction.recurring_rule_id == rule.id,
            Transaction.date <= today,
        )
    ).one()
    return last_date, last_id


def horizon_for(salary: Salary | None, today: date) -> date:
    """A véspera do salário; sem salário, o último dia do mês."""
    if salary is None:
        return month_bounds(today)[1] - ONE_DAY
    return salary.next_date - ONE_DAY


def is_stale(as_of: date, salary: Salary | None, today: date, recorded_until: int | None = None) -> bool:
    """Saldo de antes do último salário confirmado (sem salário, do mês passado): o card pede outro.

    Também o saldo informado antes de um salário ser confirmado (`recorded_until`, o maior id de lançamento
    quando o saldo do próprio dia foi salvo): o salário que caiu à tarde ficaria dentro do saldo da manhã.
    """
    if salary is None:
        return as_of < first_day(today)
    if salary.last_date is not None and as_of < salary.last_date:
        return True
    last_id = salary.last_transaction_id
    return recorded_until is not None and last_id is not None and last_id > recorded_until
