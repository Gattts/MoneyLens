import datetime as dt

from financeiro.domain.enums import InvoiceStatus, PaymentSource
from financeiro.schemas.common import (
    AmountCents,
    DayOfMonth,
    Flag,
    InputModel,
    IsoDate,
    LimitCents,
    Month,
    Name,
    OutputModel,
)
from financeiro.schemas.transactions import TransactionOut


class CardIn(InputModel):
    name: Name
    limit_cents: LimitCents
    closing_day: DayOfMonth
    due_day: DayOfMonth
    archived: Flag = False
    paid_by_other: Flag = False  # a fatura é de outra pessoa; quem usa o app manda a parte dele


class CardPaymentIn(InputModel):
    invoice_month: Month
    paid_on: IsoDate
    amount_cents: AmountCents


class InvoiceSummary(OutputModel):
    month: Month
    closing_date: dt.date
    due_date: dt.date
    total_cents: int
    status: InvoiceStatus
    paid_cents: int
    remaining_cents: int
    paid_on: dt.date | None  # último pagamento


class CardPaymentOut(OutputModel):
    id: int
    paid_on: dt.date
    amount_cents: int
    source: PaymentSource


class CardOut(OutputModel):
    id: int
    name: str
    limit_cents: int
    closing_day: int
    due_day: int
    archived: bool
    paid_by_other: bool
    has_invoice_password: bool
    used_cents: int
    available_cents: int
    current_invoice: InvoiceSummary


class InvoiceOut(InvoiceSummary):
    card_id: int
    period_start: dt.date
    period_end: dt.date
    transactions: list[TransactionOut]
    payments: list[CardPaymentOut]
