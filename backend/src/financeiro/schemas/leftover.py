"""Quanto vai sobrar até a véspera do próximo salário, e o saldo em conta informado pela pessoa."""

import datetime as dt
from typing import Annotated

from pydantic import Field, StrictInt

from financeiro.domain.enums import InvoiceStatus
from financeiro.domain.leftover import LeftoverKind
from financeiro.schemas.common import MAX_AMOUNT_CENTS, InputModel, IsoDate, Month, OutputModel

SignedCents = Annotated[StrictInt, Field(ge=-MAX_AMOUNT_CENTS, le=MAX_AMOUNT_CENTS)]


class AccountBalanceIn(InputModel):
    amount_cents: SignedCents  # negativo no cheque especial; zero vale
    as_of: IsoDate  # vale como o fim do dia


class SalaryOut(OutputModel):
    description: str
    amount_cents: int
    next_date: dt.date  # a ocorrência a confirmar que define o horizonte
    last_date: dt.date | None  # o último salário confirmado até hoje


class BalanceOut(OutputModel):
    amount_cents: int
    as_of: dt.date
    stale: bool  # de antes do último salário confirmado (sem salário, de antes do dia 1º do mês)


class LeftoverItemOut(OutputModel):
    date: dt.date
    kind: LeftoverKind
    name: str  # o nome do cartão na fatura e no pagamento
    amount_cents: int  # com sinal: saída negativa
    balance_after_cents: int | None  # nulo sem saldo informado
    # Só nas faturas:
    card_id: int | None = None
    invoice_month: Month | None = None
    paid_by_other: bool | None = None
    status: InvoiceStatus | None = None
    due_date: dt.date | None = None  # o dia em que o banco cobra (antes de `date`: vencida)
    closing_date: dt.date | None = None
    prepaid_cents: int | None = None  # o que já foi pago na fatura aberta
    # Só nas fixas (para confirmar ali mesmo):
    rule_id: int | None = None
    scheduled_date: dt.date | None = None  # o dia da agenda; antes de `date`: atrasada


class FirstNegativeOut(OutputModel):
    date: dt.date
    kind: LeftoverKind  # `balance`: o saldo de hoje já é negativo
    name: str | None
    balance_cents: int  # o saldo logo depois do item


class PendingFixaOut(OutputModel):
    rule_id: int
    description: str
    date: dt.date
    amount_cents: int  # com sinal: despesa negativa


class LeftoverOut(OutputModel):
    horizon: dt.date
    salary: SalaryOut | None
    balance: BalanceOut | None
    today_cents: int | None  # nulos sem saldo informado
    end_cents: int | None
    first_negative: FirstNegativeOut | None
    items: list[LeftoverItemOut]
    outflow_cents: int  # a soma das saídas até o horizonte
    low: bool
    low_threshold_cents: int
    pending_until_today: list[PendingFixaOut]  # fixas a confirmar dos últimos 60 dias (a janela do saldo usa)
