import datetime as dt
from typing import Annotated

from pydantic import Field, StrictInt, StringConstraints

from financeiro.domain.enums import Bucket, Kind, PaymentMethod
from financeiro.schemas.common import (
    AmountCents,
    Description,
    EntityId,
    InputModel,
    IsoDate,
    Month,
    Notes,
    OutputModel,
)

MAX_INSTALLMENTS = 48
MAX_PHRASE = 200


class TransactionIn(InputModel):
    description: Description
    kind: Kind
    amount_cents: AmountCents
    date: IsoDate
    category_id: EntityId
    bucket: Bucket | None = None
    payment_method: PaymentMethod
    card_id: EntityId | None = None
    goal_id: EntityId | None = None
    notes: Notes = ""


class TransactionCreate(TransactionIn):
    """Na criação, `amount_cents` é o valor total da compra; com parcelas, ele é dividido."""

    installments: Annotated[StrictInt, Field(ge=1, le=MAX_INSTALLMENTS)] = 1


class TransactionParseIn(InputModel):
    """Uma frase como "gastei 32 no almoço" e a data de hoje no aparelho, referência de "ontem" e "dia 15"."""

    text: Annotated[str, StringConstraints(min_length=1, max_length=MAX_PHRASE)]
    today: IsoDate


class TransactionDraftOut(OutputModel):
    """O lançamento que a frase descreve, completado pelo histórico da pessoa; nada foi gravado."""

    description: str | None
    kind: Kind
    amount_cents: int | None
    installments: int
    date: dt.date
    payment_method: PaymentMethod
    card_id: int | None
    category_id: int | None


class InvoiceChoiceIn(InputModel):
    """A fatura em que o banco cobrou a compra; `null` a devolve à fatura da data."""

    invoice_month: Month | None


class TransactionOut(OutputModel):
    id: int
    description: str
    kind: Kind
    amount_cents: int
    date: dt.date
    category_id: int
    bucket: Bucket | None
    payment_method: PaymentMethod
    card_id: int | None
    goal_id: int | None
    notes: str
    installment_group: str | None
    installment_number: int | None
    installment_total: int | None
    recurring_rule_id: int | None
    recurrence_month: Month | None
    payment_month: Month  # no cartão, o mês em que a fatura vence
    payment_date: dt.date | None  # no cartão, o vencimento dessa fatura como o banco mostra
    invoice_month: Month | None  # a fatura escolhida, quando o banco cobrou noutra que não a da data
