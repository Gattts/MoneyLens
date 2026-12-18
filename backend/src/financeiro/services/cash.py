"""Lançamentos pelo mês de pagamento, a parte paga das faturas que vencem no mês e as compras para depois."""

from collections import defaultdict
from datetime import date

from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import Session

from financeiro.domain.enums import InvoiceStatus, Kind, PaymentMethod
from financeiro.domain.months import add_months, month_bounds
from financeiro.models import CreditCard, Transaction
from financeiro.schemas.summary import DeferredOut
from financeiro.services.card_payments import invoice_total, paid_by_month
from financeiro.services.ownership import owned

# Uma compra feita até dois meses antes ainda pode ser paga no mês (fecha no fim do mês e vence no outro).
LOOKBACK_MONTHS = 2
PAID_STATUSES = {InvoiceStatus.PAID, InvoiceStatus.PAID_BEFORE_TRACKING}


def paid_window(start: date, end: date) -> ColumnElement[bool]:
    """Lançamentos que podem ser pagos em [start, end): pela data, os feitos até dois meses antes.

    A compra numa fatura escolhida (a em que o banco cobrou) entra pela fatura, que pode vencer longe da data.
    """
    since = add_months(start, -LOOKBACK_MONTHS)
    return or_(
        and_(Transaction.date >= since, Transaction.date < end),
        and_(Transaction.invoice_month >= since, Transaction.invoice_month < end),
    )


def transactions_paid_in(session: Session, user_id: int, start: date, end: date) -> list[Transaction]:
    """Lançamentos cujo mês de pagamento cai em [start, end)."""
    query = owned(Transaction, user_id).where(paid_window(start, end))
    return [t for t in session.scalars(query).all() if start <= t.payment_month < end]


def due_invoice_paid(session: Session, user_id: int, month: date, today: date) -> dict[int, tuple[int, int]]:
    """Por cartão, (pago, total) das faturas que vencem em `month`.

    Paga, ou paga antes do registro, conta inteira. Depois de uma troca de regra, um cartão pode ficar sem
    fatura vencendo no mês (fica de fora) ou com duas (as duas somam).
    """
    paid: dict[int, tuple[int, int]] = {}
    for card in session.scalars(owned(CreditCard, user_id)).all():
        months = card.calendar.due_invoice_months(month)
        if not months:
            continue
        by_month = paid_by_month(session, card.id)
        sums = [_invoice_paid(session, card, invoice, today, by_month) for invoice in months]
        paid[card.id] = (sum(done for done, _ in sums), sum(total for _, total in sums))
    return paid


def _invoice_paid(
    session: Session,
    card: CreditCard,
    invoice: date,
    today: date,
    by_month: dict[date, tuple[int, date]],
) -> tuple[int, int]:
    cal = card.calendar
    total = invoice_total(session, card.id, cal, invoice)
    paid_cents = by_month[invoice][0] if invoice in by_month else 0
    status = cal.status(
        invoice, today, total_cents=total, paid_cents=paid_cents, tracked_since=card.payments_since
    )
    return (total, total) if status in PAID_STATUSES else (paid_cents, total)


def deferred_purchases(session: Session, user_id: int, month: date) -> list[DeferredOut]:
    """Compras no cartão feitas no mês que só são pagas num mês seguinte, somadas por cartão e mês."""
    start, end = month_bounds(month)
    query = owned(Transaction, user_id).where(
        Transaction.date >= start,
        Transaction.date < end,
        Transaction.kind == Kind.EXPENSE,
        Transaction.payment_method == PaymentMethod.CREDIT_CARD,
    )
    totals: dict[tuple[int, date], int] = defaultdict(int)
    names: dict[int, str] = {}
    for purchase in session.scalars(query).all():
        if purchase.card is None or purchase.payment_month < end:
            continue
        totals[(purchase.card.id, purchase.payment_month)] += purchase.amount_cents
        names[purchase.card.id] = purchase.card.name
    return [
        DeferredOut(card_id=card_id, card_name=names[card_id], payment_month=paid_in, total_cents=total)
        for (card_id, paid_in), total in sorted(
            totals.items(), key=lambda item: (item[0][1], names[item[0][0]].casefold())
        )
    ]
