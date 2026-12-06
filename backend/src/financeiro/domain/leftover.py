"""Quanto vai sobrar: a ordem dos itens até o salário, o saldo corrido, o primeiro negativo e o "pouco"."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from enum import StrEnum

from financeiro.domain.enums import InvoiceStatus, Kind

LOW_SHARE = 10  # "pouco" é terminar abaixo de salário // LOW_SHARE (10%, arredondado para baixo)
NO_SALARY_LOW_CENTS = 10_000  # sem salário, abaixo de R$ 100,00


class LeftoverKind(StrEnum):
    """O que é cada item da projeção. `balance` só aparece no primeiro negativo: o saldo de hoje."""

    BALANCE = "balance"
    INVOICE = "invoice"
    RECURRING = "recurring"
    TRANSACTION = "transaction"
    PAYMENT = "payment"


@dataclass(frozen=True)
class InvoiceInfo:
    card_id: int
    invoice_month: date
    paid_by_other: bool
    status: InvoiceStatus
    due_date: date  # o dia em que o banco cobra
    closing_date: date
    prepaid_cents: int  # o que já foi pago na fatura aberta (0 nas outras)


@dataclass(frozen=True)
class RecurringInfo:
    rule_id: int
    scheduled_date: date  # o dia da agenda; antes de `date` quando a fixa está atrasada


@dataclass(frozen=True)
class Item:
    date: date
    kind: LeftoverKind
    name: str  # o nome do cartão na fatura e no pagamento
    amount_cents: int  # com sinal: saída negativa
    invoice: InvoiceInfo | None = None
    recurring: RecurringInfo | None = None


@dataclass(frozen=True)
class Negative:
    date: date
    kind: LeftoverKind
    name: str | None
    balance_cents: int  # o saldo logo depois do item
    item: Item | None  # nulo quando o saldo de hoje já é negativo


@dataclass(frozen=True)
class Run:
    balances: list[int]  # o saldo logo depois de cada item, na ordem dos itens
    end_cents: int
    first_negative: Negative | None


def signed_amount(kind: Kind, amount_cents: int) -> int:
    return amount_cents if kind is Kind.INCOME else -amount_cents


def ordered(items: Iterable[Item]) -> list[Item]:
    """Por data; no mesmo dia, as saídas (e os zeros) antes das entradas, o pior caso; depois pelo nome."""
    return sorted(items, key=lambda item: (item.date, item.amount_cents > 0, item.name.casefold()))


def run(today: date, today_cents: int, items: Sequence[Item]) -> Run:
    """O saldo corrido a partir do saldo de hoje; `items` já vem em ordem."""
    balance = today_cents
    first = Negative(today, LeftoverKind.BALANCE, None, today_cents, None) if today_cents < 0 else None
    balances: list[int] = []
    for item in items:
        balance += item.amount_cents
        balances.append(balance)
        if first is None and balance < 0:
            first = Negative(item.date, item.kind, item.name, balance, item)
    return Run(balances, balance, first)


def low_threshold_cents(salary_cents: int | None) -> int:
    return NO_SALARY_LOW_CENTS if salary_cents is None else salary_cents // LOW_SHARE


def is_low(end_cents: int, threshold_cents: int, first_negative: Negative | None) -> bool:
    """Sobra pouco: o fim fica abaixo do limite (igual não é pouco) e nenhum dia fica negativo."""
    return first_negative is None and end_cents < threshold_cents
