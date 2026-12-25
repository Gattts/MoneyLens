import datetime as dt

from financeiro.domain.enums import DateSource, DueShift, GapFrom, InvoiceStatus, PaymentSource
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


class InvoiceDatesIn(InputModel):
    """Datas da fatura como o app do banco mostra; a que não vier fica como está."""

    invoice_month: Month
    closing_date: IsoDate | None = None
    due_date: IsoDate | None = None


class MovedPurchase(OutputModel):
    id: int
    description: str
    date: dt.date
    amount_cents: int
    from_month: Month
    to_month: Month


class InvoiceDatesPreview(OutputModel):
    moved: list[MovedPurchase]
    open_before: Month  # a fatura aberta hoje; se `open_after` for outra, a conferida fecha agora ou reabre
    open_after: Month


class InvoiceSummary(OutputModel):
    month: Month
    closing_date: dt.date
    closing_source: DateSource
    due_date: dt.date  # o dia em que o banco cobra
    shown_due_date: (
        dt.date
    )  # como o banco mostra: pode cair num fim de semana (a cobrança, se ele cobra antes)
    due_source: DateSource
    can_edit_closing: bool
    can_edit_due: bool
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


class CardRuleOut(OutputModel):
    """Como o cartão fecha e vence (veja `domain.calendar.CardRule`)."""

    due_day: int
    due_offset: int
    due_shift: DueShift
    closing_day: int | None
    closing_gap: int | None
    gap_from: GapFrom | None


class InvoiceMonthOut(OutputModel):
    month: Month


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
    check_dates: bool  # lembrar de conferir as datas da fatura aberta no app do banco
    rule: CardRuleOut  # a regra em vigor: a aprendida ou a do cadastro
    rule_learned: bool  # a regra em vigor foi aprendida e é diferente do cadastro
    new_rule_hits: int | None  # acertos da regra recém-aprendida (que começa na fatura aberta ou depois)


class InvoiceNeighbor(OutputModel):
    """A fatura anterior ou a seguinte, para os textos de mover compra: "outubro (vence em 17/10)"."""

    month: Month
    shown_due_date: dt.date


class InvoiceOut(InvoiceSummary):
    card_id: int
    also_due: list[Month]  # outras faturas que vencem no mesmo mês (só depois de uma troca de regra)
    neighbors: list[InvoiceNeighbor]  # a anterior e a seguinte, nessa ordem
    period_start: dt.date
    period_end: dt.date
    transactions: list[TransactionOut]
    payments: list[CardPaymentOut]
