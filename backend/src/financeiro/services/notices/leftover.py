"""Avisos de sobra: "Vai faltar dinheiro" e "Vai sobrar pouco", um de cada por ciclo de salário."""

from datetime import date

from sqlalchemy.orm import Session

from financeiro.domain.enums import InvoiceStatus, NoticeKind
from financeiro.domain.leftover import LeftoverKind, Negative
from financeiro.schemas.notices import NoticeData
from financeiro.services.leftover.projection import project
from financeiro.services.notices.store import WantedNotice

CARD_ITEMS = frozenset({LeftoverKind.INVOICE, LeftoverKind.PAYMENT})  # o nome do item é o do cartão


def leftover_notices(session: Session, user_id: int, today: date) -> list[WantedNotice]:
    """Só com saldo informado. A chave leva o horizonte: no ciclo seguinte, o aviso é outro."""
    projection = project(session, user_id, today)
    result = projection.run
    if result is None:
        return []
    cycle = f"leftover:{projection.horizon:%Y-%m-%d}"
    if result.first_negative is not None:
        data = _short_data(projection.horizon, result.first_negative)
        return [WantedNotice(NoticeKind.LEFTOVER_SHORT, f"{cycle}:short", data)]
    if projection.low:
        data = NoticeData(horizon=projection.horizon, amount_cents=result.end_cents)
        return [WantedNotice(NoticeKind.LEFTOVER_LOW, f"{cycle}:low", data)]
    return []


def _short_data(horizon: date, negative: Negative) -> NoticeData:
    """O primeiro dia negativo, o saldo logo depois dele e o item que o causou (se não é o próprio saldo)."""
    item = negative.item
    invoice = item.invoice if item is not None else None
    on_card = item is not None and item.kind in CARD_ITEMS
    return NoticeData(
        horizon=horizon,
        negative_on=negative.date,
        balance_cents=negative.balance_cents,
        item_kind=negative.kind,
        card_id=invoice.card_id if invoice is not None else None,
        card_name=item.name if item is not None and on_card else None,
        invoice_month=invoice.invoice_month if invoice is not None else None,
        paid_by_other=invoice.paid_by_other if invoice is not None else None,
        due_date=invoice.due_date if invoice is not None else None,
        overdue=invoice.status is InvoiceStatus.OVERDUE if invoice is not None else None,
        description=item.name if item is not None and not on_card else None,
    )
