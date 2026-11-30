"""Avisos das detecções de cobrança, sobre as despesas do mês de hoje e dos dois anteriores."""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from financeiro.domain.charges import (
    WINDOW_MONTHS,
    Charge,
    find_duplicates,
    find_new_recurring,
    find_price_increases,
)
from financeiro.domain.enums import Kind, NoticeKind
from financeiro.domain.merchants import merchant_key
from financeiro.domain.months import add_months, first_day
from financeiro.models import RecurringRule, Transaction
from financeiro.schemas.notices import NoticeData
from financeiro.services.notices.store import WantedNotice
from financeiro.services.ownership import owned


def charge_notices(session: Session, user_id: int, today: date) -> list[WantedNotice]:
    month = first_day(today)
    # Um mês a mais para a cobrança nova que se repete, que pode terminar no mês passado.
    charges = _charges(session, user_id, add_months(month, -WINDOW_MONTHS), add_months(month, 1))
    window_start = add_months(month, 1 - WINDOW_MONTHS)
    recent = [charge for charge in charges if charge.date >= window_start]
    rules = select(RecurringRule.description).where(RecurringRule.user_id == user_id)
    rule_merchants = {merchant_key(description) for description in session.scalars(rules)}
    wanted: list[WantedNotice] = []
    for old, new in find_duplicates(recent):
        data = NoticeData(
            transaction_ids=[old.id, new.id],
            description=new.description,
            amount_cents=new.amount_cents,
            dates=[old.date, new.date],
            card_name=new.card_name,
        )
        wanted.append(WantedNotice(NoticeKind.DUPLICATE_CHARGE, f"duplicate:{old.id}:{new.id}", data))
    for increase in find_price_increases(recent, month):
        current = increase.current
        data = NoticeData(
            description=current.description,
            previous_cents=increase.previous.amount_cents,
            amount_cents=current.amount_cents,
            previous_month=add_months(month, -1),
            month=month,
            transaction_ids=[current.id],
        )
        key = f"price:{current.merchant}:{month:%Y-%m}"
        wanted.append(WantedNotice(NoticeKind.PRICE_INCREASE, key, data))
    for trio in find_new_recurring(charges, month, rule_merchants):
        last = trio[-1]
        data = NoticeData(
            description=last.description,
            amount_cents=last.amount_cents,
            months=[first_day(charge.date) for charge in trio],
            category_id=last.category_id,
            bucket=last.bucket,
            day_of_month=last.date.day,
            payment_method=last.payment_method,
            card_id=last.card_id,
            start_month=add_months(month, 1),
        )
        wanted.append(WantedNotice(NoticeKind.NEW_RECURRING, f"recurring-new:{last.merchant}", data))
    return wanted


def _charges(session: Session, user_id: int, start: date, end: date) -> list[Charge]:
    transactions = session.scalars(
        owned(Transaction, user_id).where(
            Transaction.kind == Kind.EXPENSE, Transaction.date >= start, Transaction.date < end
        )
    ).unique()
    return [
        Charge(
            id=transaction.id,
            date=transaction.date,
            description=transaction.description,
            amount_cents=transaction.amount_cents,
            category_id=transaction.category_id,
            bucket=transaction.bucket,
            payment_method=transaction.payment_method,
            card_id=transaction.card_id,
            card_name=transaction.card.name if transaction.card else None,
            recurring_rule_id=transaction.recurring_rule_id,
            installment_group=transaction.installment_group,
        )
        for transaction in transactions
    ]
