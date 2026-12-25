"""Uso do limite e faturas de um cartão, calculados a partir dos lançamentos e dos pagamentos registrados."""

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from financeiro.domain.calendar import CardCalendar
from financeiro.domain.months import add_months
from financeiro.models import CreditCard, Transaction
from financeiro.schemas.cards import (
    CardOut,
    CardPaymentOut,
    CardRuleOut,
    InvoiceNeighbor,
    InvoiceOut,
    InvoiceSummary,
)
from financeiro.schemas.transactions import TransactionOut
from financeiro.services.card_payments import (
    invoice_purchases,
    invoice_total,
    paid_by_month,
    payments_of,
    total_from,
)
from financeiro.services.invoice_dates import can_edit, check_dates, rule_of

type Paid = dict[date, tuple[int, date]]


def card_out(session: Session, card: CreditCard, today: date) -> CardOut:
    cal = card.calendar
    paid = paid_by_month(session, card.id)
    used = _used(session, card, cal, today, paid)
    current_month = cal.invoice_month_for(today)
    rule, learned, hits = rule_of(card, today)
    return CardOut(
        id=card.id,
        name=card.name,
        limit_cents=card.limit_cents,
        closing_day=card.closing_day,
        due_day=card.due_day,
        archived=card.archived,
        paid_by_other=card.paid_by_other,
        has_invoice_password=card.invoice_password_encrypted is not None,
        used_cents=used,
        available_cents=card.limit_cents - used,
        current_invoice=_summary(session, card, cal, current_month, today=today, paid=paid),
        check_dates=check_dates(card, today),
        rule=CardRuleOut.model_validate(rule),
        rule_learned=learned,
        new_rule_hits=hits,
    )


def invoice_detail(session: Session, card: CreditCard, invoice_month: date, today: date) -> InvoiceOut:
    cal = card.calendar
    start, end = cal.period(invoice_month)
    purchases = session.scalars(
        select(Transaction)
        .where(invoice_purchases(card.id, cal, invoice_month, invoice_month))
        .order_by(Transaction.date, Transaction.id)
    ).all()
    summary = _summary(session, card, cal, invoice_month, today=today, paid=paid_by_month(session, card.id))
    return InvoiceOut(
        **summary.model_dump(),
        card_id=card.id,
        also_due=[
            month
            for month in cal.due_invoice_months(cal.payment_month_of(invoice_month))
            if month != invoice_month
        ],
        neighbors=[
            InvoiceNeighbor(month=month, shown_due_date=cal.shown_due(month))
            for month in (add_months(invoice_month, -1), add_months(invoice_month, 1))
        ],
        period_start=start,
        period_end=end - timedelta(days=1),
        transactions=[TransactionOut.model_validate(purchase) for purchase in purchases],
        payments=[
            CardPaymentOut.model_validate(payment) for payment in payments_of(session, card.id, invoice_month)
        ],
    )


def _summary(
    session: Session, card: CreditCard, cal: CardCalendar, invoice_month: date, *, today: date, paid: Paid
) -> InvoiceSummary:
    total = invoice_total(session, card.id, cal, invoice_month)
    paid_cents, paid_on = paid.get(invoice_month, (0, None))
    can_edit_closing, can_edit_due = can_edit(cal, invoice_month, today)
    return InvoiceSummary(
        month=invoice_month,
        closing_date=cal.closing(invoice_month),
        closing_source=cal.closing_source(invoice_month),
        due_date=cal.charge_date(invoice_month),
        shown_due_date=cal.shown_due(invoice_month),
        due_source=cal.due_source(invoice_month),
        can_edit_closing=can_edit_closing,
        can_edit_due=can_edit_due,
        total_cents=total,
        status=cal.status(
            invoice_month,
            today,
            total_cents=total,
            paid_cents=paid_cents,
            tracked_since=card.payments_since,
        ),
        paid_cents=paid_cents,
        remaining_cents=max(0, total - paid_cents),
        paid_on=paid_on,
    )


def _used(session: Session, card: CreditCard, cal: CardCalendar, today: date, paid: Paid) -> int:
    """Fatura aberta e parcelas futuras, mais o que falta pagar das faturas fechadas desde o marco.

    O que já foi antecipado na fatura aberta libera o limite, até o total dela.
    """
    open_month = cal.invoice_month_for(today)
    used = total_from(session, card.id, cal, open_month)
    open_total = invoice_total(session, card.id, cal, open_month)
    used -= min(paid.get(open_month, (0, None))[0], open_total)
    for month in cal.tracked_closed_months(today, card.payments_since):
        used += max(0, invoice_total(session, card.id, cal, month) - paid.get(month, (0, None))[0])
    return used
