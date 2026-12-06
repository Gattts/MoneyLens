"""A projeção até a véspera do próximo salário: o saldo de hoje mais cada item, em ordem de data."""

from dataclasses import asdict, dataclass
from datetime import date

from sqlalchemy.orm import Session

from financeiro.domain.leftover import Item, Run, is_low, low_threshold_cents, ordered, run, signed_amount
from financeiro.models import AccountBalance
from financeiro.schemas.leftover import (
    BalanceOut,
    FirstNegativeOut,
    LeftoverItemOut,
    LeftoverOut,
    PendingFixaOut,
    SalaryOut,
)
from financeiro.services.leftover.balance import balance_today, latest_balance
from financeiro.services.leftover.items import (
    invoice_items,
    payment_items,
    pending_until_today,
    recurring_items,
    transaction_items,
)
from financeiro.services.leftover.salary import Salary, find_salary, horizon_for, is_stale
from financeiro.services.summary import PendingOccurrence


@dataclass(frozen=True)
class Projection:
    horizon: date
    salary: Salary | None
    balance: AccountBalance | None
    stale: bool
    today_cents: int | None  # nulo sem saldo informado
    items: list[Item]
    run: Run | None  # nulo sem saldo informado
    threshold_cents: int
    low: bool
    pending: list[PendingOccurrence]


def project(session: Session, user_id: int, today: date) -> Projection:
    salary = find_salary(session, user_id, today)
    horizon = horizon_for(salary, today)
    balance = latest_balance(session, user_id)
    as_of = balance.as_of if balance is not None else None
    items = ordered(
        [
            *invoice_items(session, user_id, today, horizon),
            *recurring_items(session, user_id, today, horizon, as_of),
            *transaction_items(session, user_id, today, horizon),
            *payment_items(session, user_id, today, horizon),
        ]
    )
    today_cents = balance_today(session, user_id, balance, today) if balance is not None else None
    result = run(today, today_cents, items) if today_cents is not None else None
    threshold = low_threshold_cents(salary.rule.amount_cents if salary is not None else None)
    return Projection(
        horizon=horizon,
        salary=salary,
        balance=balance,
        stale=balance is not None and is_stale(balance.as_of, salary, today, balance.last_transaction_id),
        today_cents=today_cents,
        items=items,
        run=result,
        threshold_cents=threshold,
        low=result is not None and is_low(result.end_cents, threshold, result.first_negative),
        pending=pending_until_today(session, user_id, today),
    )


def leftover(session: Session, user_id: int, today: date) -> LeftoverOut:
    return leftover_out(project(session, user_id, today))


def leftover_out(projection: Projection) -> LeftoverOut:
    result = projection.run
    after: list[int | None] = list(result.balances) if result is not None else [None] * len(projection.items)
    negative = result.first_negative if result is not None else None
    salary, balance = projection.salary, projection.balance
    return LeftoverOut(
        horizon=projection.horizon,
        salary=None
        if salary is None
        else SalaryOut(
            description=salary.rule.description,
            amount_cents=salary.rule.amount_cents,
            next_date=salary.next_date,
            last_date=salary.last_date,
        ),
        balance=None
        if balance is None
        else BalanceOut(amount_cents=balance.amount_cents, as_of=balance.as_of, stale=projection.stale),
        today_cents=projection.today_cents,
        end_cents=result.end_cents if result is not None else None,
        first_negative=None
        if negative is None
        else FirstNegativeOut(
            date=negative.date, kind=negative.kind, name=negative.name, balance_cents=negative.balance_cents
        ),
        items=[
            _item_out(item, balance_after)
            for item, balance_after in zip(projection.items, after, strict=True)
        ],
        outflow_cents=sum(-item.amount_cents for item in projection.items if item.amount_cents < 0),
        low=projection.low,
        low_threshold_cents=projection.threshold_cents,
        pending_until_today=[
            PendingFixaOut(
                rule_id=occurrence.rule.id,
                description=occurrence.rule.description,
                date=occurrence.date,
                amount_cents=signed_amount(occurrence.rule.kind, occurrence.rule.amount_cents),
            )
            for occurrence in projection.pending
        ],
    )


def _item_out(item: Item, balance_after: int | None) -> LeftoverItemOut:
    invoice = asdict(item.invoice) if item.invoice is not None else {}
    recurring = asdict(item.recurring) if item.recurring is not None else {}
    return LeftoverItemOut(
        date=item.date,
        kind=item.kind,
        name=item.name,
        amount_cents=item.amount_cents,
        balance_after_cents=balance_after,
        **invoice,
        **recurring,
    )
