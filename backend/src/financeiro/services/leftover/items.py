"""Os itens até o horizonte: faturas a pagar, fixas a confirmar e lançamentos e pagamentos com data futura."""

from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from financeiro.domain.cards import (
    closing_date,
    effective_due_date,
    invoice_month_for,
    invoice_period,
    invoice_status,
)
from financeiro.domain.enums import InvoiceStatus, PaymentMethod
from financeiro.domain.leftover import InvoiceInfo, Item, LeftoverKind, RecurringInfo, signed_amount
from financeiro.domain.months import add_months
from financeiro.models import CardPayment, CreditCard, Transaction
from financeiro.services.card_payments import paid_by_month
from financeiro.services.leftover.balance import MAX_BALANCE_AGE
from financeiro.services.ownership import owned
from financeiro.services.summary import PendingOccurrence, pending_occurrences

ONE_DAY = timedelta(days=1)
# A busca das faturas começa dois meses antes da do marco: nenhuma anterior vence depois dele.
MONTHS_BEFORE_THE_MARK = 2


def invoice_items(session: Session, user_id: int, today: date, horizon: date) -> list[Item]:
    """Faturas de todos os cartões (arquivados também) desde o marco, com algo a pagar, até o horizonte.

    A aberta com antecipação entra mesmo sem nada a pagar ("já antecipado"). A vencida entra hoje.
    """
    items: list[Item] = []
    for card in session.scalars(owned(CreditCard, user_id)).all():
        items += _card_invoices(session, card, today, horizon)
    return items


def _tracked_months(card: CreditCard, horizon: date) -> list[date]:
    """As faturas que vencem do marco do cartão até o horizonte (as pagas antes do registro ficam fora)."""
    months: list[date] = []
    month = add_months(invoice_month_for(card.payments_since, card.closing_day), -MONTHS_BEFORE_THE_MARK)
    while (due := effective_due_date(month, card.closing_day, card.due_day)) <= horizon:
        if due >= card.payments_since:
            months.append(month)
        month = add_months(month, 1)
    return months


def _card_invoices(session: Session, card: CreditCard, today: date, horizon: date) -> list[Item]:
    months = _tracked_months(card, horizon)
    if not months:
        return []
    start = invoice_period(months[0], card.closing_day)[0]
    end = invoice_period(months[-1], card.closing_day)[1]
    purchases: dict[date, int] = defaultdict(int)
    rows = session.execute(
        select(Transaction.date, Transaction.amount_cents).where(
            Transaction.card_id == card.id, Transaction.date >= start, Transaction.date < end
        )
    )
    for day, cents in rows:
        purchases[invoice_month_for(day, card.closing_day)] += cents
    pending_fixas: dict[date, int] = defaultdict(int)  # fixas no cartão a confirmar, pela fatura em que caem
    for occurrence in pending_occurrences(session, start, end, card.user_id):
        if occurrence.rule.card_id == card.id:
            pending_fixas[invoice_month_for(occurrence.date, card.closing_day)] += (
                occurrence.rule.amount_cents
            )
    paid = paid_by_month(session, card.id)
    items: list[Item] = []
    for month in months:
        paid_cents = paid.get(month, (0, None))[0]
        status = invoice_status(
            month,
            card.closing_day,
            card.due_day,
            today,
            total_cents=purchases[month],
            paid_cents=paid_cents,
            tracked_since=card.payments_since,
        )
        bank = effective_due_date(month, card.closing_day, card.due_day)
        # Fatura fechada que os pagamentos cobrem: a fixa que segue a confirmar entrou como compra comum (ou
        # nem veio), e somá-la traria de volta uma fatura paga. Sem nenhum pagamento, só depois de o banco
        # cobrar: a fatura de um cartão só de assinaturas fecha "paga" (nada lançado) e ainda vai ser cobrada.
        settled = status is InvoiceStatus.PAID and (paid_cents > 0 or bank < today)
        value = purchases[month] + (0 if settled else pending_fixas[month]) - paid_cents
        prepaid = paid_cents if status is InvoiceStatus.OPEN else 0
        if value <= 0 and prepaid <= 0:
            continue
        info = InvoiceInfo(
            card_id=card.id,
            invoice_month=month,
            paid_by_other=card.paid_by_other,
            status=status,
            due_date=bank,
            closing_date=closing_date(month, card.closing_day),
            prepaid_cents=prepaid,
        )
        items.append(Item(max(bank, today), LeftoverKind.INVOICE, card.name, -max(0, value), info))
    return items


def recurring_items(
    session: Session, user_id: int, today: date, horizon: date, as_of: date | None
) -> list[Item]:
    """Fixas fora do cartão a confirmar, de depois do saldo (sem saldo, de hoje) até o horizonte.

    As atrasadas entram hoje.
    """
    start = as_of + ONE_DAY if as_of is not None else today
    return [
        Item(
            max(occurrence.date, today),
            LeftoverKind.RECURRING,
            occurrence.rule.description,
            signed_amount(occurrence.rule.kind, occurrence.rule.amount_cents),
            recurring=RecurringInfo(occurrence.rule.id, occurrence.date),
        )
        for occurrence in pending_occurrences(session, start, horizon + ONE_DAY, user_id)
        if occurrence.rule.payment_method is not PaymentMethod.CREDIT_CARD
    ]


def transaction_items(session: Session, user_id: int, today: date, horizon: date) -> list[Item]:
    """Lançamentos fora do cartão de depois de hoje até o horizonte (os do cartão entram pela fatura)."""
    query = owned(Transaction, user_id).where(
        Transaction.date > today,
        Transaction.date <= horizon,
        Transaction.payment_method != PaymentMethod.CREDIT_CARD,
    )
    return [
        Item(
            item.date, LeftoverKind.TRANSACTION, item.description, signed_amount(item.kind, item.amount_cents)
        )
        for item in session.scalars(query).all()
    ]


def payment_items(session: Session, user_id: int, today: date, horizon: date) -> list[Item]:
    """Pagamentos de fatura com data futura, de antes da regra que passou a recusá-los: saem na data deles."""
    rows = session.execute(
        select(CardPayment.paid_on, CardPayment.amount_cents, CreditCard.name)
        .join(CreditCard, CreditCard.id == CardPayment.card_id)
        .where(CardPayment.user_id == user_id, CardPayment.paid_on > today, CardPayment.paid_on <= horizon)
    )
    return [Item(paid_on, LeftoverKind.PAYMENT, name, -cents) for paid_on, cents, name in rows]


def pending_until_today(session: Session, user_id: int, today: date) -> list[PendingOccurrence]:
    """Fixas fora do cartão a confirmar dos últimos 60 dias até hoje (a janela do saldo as mostra)."""
    occurrences = pending_occurrences(session, today - MAX_BALANCE_AGE, today + ONE_DAY, user_id)
    return sorted(
        (item for item in occurrences if item.rule.payment_method is not PaymentMethod.CREDIT_CARD),
        key=lambda item: (item.date, item.rule.description),
    )
