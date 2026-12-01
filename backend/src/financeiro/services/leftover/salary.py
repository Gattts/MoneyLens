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
    last_date: date | None  # o último até hoje: a data do lançamento, ou a da agenda se não foi confirmado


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
    return Salary(chosen.rule, chosen.date, _last_salary_date(session, user_id, chosen.rule, today))


def _last_salary_date(session: Session, user_id: int, rule: RecurringRule, today: date) -> date | None:
    """A data mais recente até hoje entre as confirmações da regra e as ocorrências dela ainda a confirmar."""
    confirmed = session.scalar(
        select(func.max(Transaction.date)).where(
            Transaction.user_id == user_id,
            Transaction.recurring_rule_id == rule.id,
            Transaction.date <= today,
        )
    )
    late = pending_occurrences(session, add_months(first_day(today), -1), today + ONE_DAY, user_id)
    dates = [occurrence.date for occurrence in late if occurrence.rule.id == rule.id]
    if confirmed is not None:
        dates.append(confirmed)
    return max(dates, default=None)


def horizon_for(salary: Salary | None, today: date) -> date:
    """A véspera do salário; sem salário, o último dia do mês."""
    if salary is None:
        return month_bounds(today)[1] - ONE_DAY
    return salary.next_date - ONE_DAY


def is_stale(as_of: date, salary: Salary | None, today: date) -> bool:
    """Saldo de antes do último salário (sem salário, de antes do dia 1º do mês): o card pede outro."""
    if salary is None:
        return as_of < first_day(today)
    return salary.last_date is not None and as_of < salary.last_date
