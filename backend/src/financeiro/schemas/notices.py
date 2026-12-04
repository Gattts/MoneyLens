"""Avisos do sino: lembretes de vencimento e detecções de cobrança."""

import datetime as dt
from typing import Annotated

from pydantic import Field

from financeiro.domain.enums import Bucket, NoticeKind, PaymentMethod
from financeiro.domain.leftover import LeftoverKind
from financeiro.schemas.common import EntityId, InputModel, Month, OutputModel

MAX_READ_IDS = 100


class NoticeData(OutputModel):
    """O que o texto e as ações do aviso precisam. Cada tipo preenche só os seus campos."""

    card_id: int | None = None
    card_name: str | None = None
    invoice_month: Month | None = None
    rule_id: int | None = None
    month: Month | None = None
    previous_month: Month | None = None
    months: list[Month] | None = None
    due_date: dt.date | None = None
    dates: list[dt.date] | None = None
    description: str | None = None
    amount_cents: int | None = None
    previous_cents: int | None = None
    transaction_ids: list[int] | None = None
    category_id: int | None = None
    bucket: Bucket | None = None
    day_of_month: int | None = None
    payment_method: PaymentMethod | None = None
    start_month: Month | None = None
    # Avisos de sobra: o ciclo, o primeiro dia negativo, o saldo logo depois dele e o item que o causou.
    horizon: dt.date | None = None
    negative_on: dt.date | None = None
    balance_cents: int | None = None
    item_kind: LeftoverKind | None = None
    paid_by_other: bool | None = None
    overdue: bool | None = None  # a fatura venceu sem pagamento registrado


class NoticeOut(OutputModel):
    id: int
    kind: NoticeKind
    data: NoticeData
    created_at: dt.datetime
    read_at: dt.datetime | None
    closed_at: dt.datetime | None  # fechado: deixou de valer ou a pessoa fechou


class NoticesOut(OutputModel):
    unread: int  # abertos e não lidos
    items: list[NoticeOut]  # os abertos primeiro, depois os fechados, cada grupo do mais novo


class NoticesReadIn(InputModel):
    ids: Annotated[list[EntityId], Field(max_length=MAX_READ_IDS)] | None = None  # sem ids: todos
