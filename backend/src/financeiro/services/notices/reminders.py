"""Lembretes de vencimento: faturas com algo a pagar e fixas de despesa fora do cartão a confirmar."""

from datetime import date, timedelta

from sqlalchemy.orm import Session

from financeiro.domain.cards import effective_due_date, invoice_period, tracked_closed_months
from financeiro.domain.enums import Kind, NoticeKind, PaymentMethod
from financeiro.domain.months import first_day
from financeiro.domain.notices import RECURRING_OVERDUE_DAYS, SOON_DAYS, Moment, reminder_moment
from financeiro.models import CreditCard
from financeiro.schemas.notices import NoticeData
from financeiro.services.card_payments import paid_by_month, sum_purchases
from financeiro.services.notices.store import WantedNotice
from financeiro.services.ownership import owned
from financeiro.services.summary import pending_occurrences

REMINDER_METHODS = frozenset(
    {
        PaymentMethod.BANK_SLIP,
        PaymentMethod.PIX,
        PaymentMethod.DEBIT,
        PaymentMethod.TRANSFER,
        PaymentMethod.CASH,
    }
)
INVOICE_KINDS = {
    Moment.SOON: NoticeKind.INVOICE_DUE_SOON,
    Moment.TODAY: NoticeKind.INVOICE_DUE_TODAY,
    Moment.OVERDUE: NoticeKind.INVOICE_OVERDUE,
}
RECURRING_KINDS = {
    Moment.SOON: NoticeKind.RECURRING_DUE_SOON,
    Moment.TODAY: NoticeKind.RECURRING_DUE_TODAY,
    Moment.OVERDUE: NoticeKind.RECURRING_OVERDUE,
}


def invoice_reminders(session: Session, user_id: int, today: date) -> list[WantedNotice]:
    """Faturas fechadas desde o marco do cartão, com saldo, que vencem em até 2 dias ou já venceram."""
    wanted: list[WantedNotice] = []
    cards = session.scalars(owned(CreditCard, user_id).where(CreditCard.archived.is_(False))).all()
    for card in cards:
        paid = paid_by_month(session, card.id)
        for month in tracked_closed_months(today, card.closing_day, card.due_day, card.payments_since):
            due = effective_due_date(month, card.closing_day, card.due_day)
            moment = reminder_moment(due, today)
            if moment is None:
                continue
            start, end = invoice_period(month, card.closing_day)
            total = sum_purchases(session, card.id, start, end)
            remaining = total - paid.get(month, (0, today))[0]
            if total <= 0 or remaining <= 0:
                continue
            data = NoticeData(
                card_id=card.id,
                card_name=card.name,
                invoice_month=month,
                due_date=due,
                amount_cents=remaining,
            )
            wanted.append(
                WantedNotice(INVOICE_KINDS[moment], f"invoice:{card.id}:{month:%Y-%m}:{moment}", data)
            )
    return wanted


def recurring_reminders(session: Session, user_id: int, today: date) -> list[WantedNotice]:
    """Ocorrências não confirmadas de fixas de despesa fora do cartão; vencidas só até 31 dias."""
    start = today - timedelta(days=RECURRING_OVERDUE_DAYS)
    end = today + timedelta(days=SOON_DAYS + 1)
    wanted: list[WantedNotice] = []
    for occurrence in pending_occurrences(session, start, end, user_id):
        rule = occurrence.rule
        if rule.kind != Kind.EXPENSE or rule.payment_method not in REMINDER_METHODS:
            continue
        moment = reminder_moment(occurrence.date, today)
        if moment is None:
            continue
        month = first_day(occurrence.date)
        data = NoticeData(
            rule_id=rule.id,
            description=rule.description,
            month=month,
            due_date=occurrence.date,
            amount_cents=rule.amount_cents,
        )
        wanted.append(
            WantedNotice(RECURRING_KINDS[moment], f"recurring:{rule.id}:{month:%Y-%m}:{moment}", data)
        )
    return wanted
