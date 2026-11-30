"""Detecções nas despesas dos últimos meses: duplicada, assinatura que subiu e cobrança nova que se repete.

"Mesmo estabelecimento" é a mesma `merchant_key` da descrição.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from itertools import pairwise

from financeiro.domain.enums import Bucket, PaymentMethod
from financeiro.domain.merchants import merchant_key
from financeiro.domain.months import add_months, first_day

WINDOW_MONTHS = 3  # o mês de hoje e os dois anteriores
DUPLICATE_DAYS = 0  # só no mesmo dia: corridas de mesmo valor em dias seguidos são rotina
SIMILAR_PERCENT = 10
INCREASE_PERCENT = 5
INCREASE_MIN_CENTS = 100


@dataclass(frozen=True)
class Charge:
    id: int
    date: date
    description: str
    amount_cents: int
    category_id: int
    bucket: Bucket | None
    payment_method: PaymentMethod
    card_id: int | None
    card_name: str | None
    recurring_rule_id: int | None
    installment_group: str | None

    @property
    def merchant(self) -> str:
        return merchant_key(self.description)


@dataclass(frozen=True)
class PriceIncrease:
    previous: Charge
    current: Charge


def find_duplicates(charges: Iterable[Charge]) -> list[tuple[Charge, Charge]]:
    """Pares do mesmo estabelecimento e valor no mesmo dia; parcelas da mesma compra não contam."""
    groups: dict[tuple[str, int], list[Charge]] = defaultdict(list)
    for charge in charges:
        groups[(charge.merchant, charge.amount_cents)].append(charge)
    pairs: list[tuple[Charge, Charge]] = []
    for group in groups.values():
        ordered = sorted(group, key=lambda charge: (charge.date, charge.id))
        for old, new in pairwise(ordered):
            group_id = old.installment_group
            same_purchase = group_id is not None and group_id == new.installment_group
            if (new.date - old.date).days <= DUPLICATE_DAYS and not same_purchase:
                pairs.append((old, new))
    return pairs


def find_price_increases(charges: Iterable[Charge], month: date) -> list[PriceIncrease]:
    """Uma cobrança em cada um dos 3 meses, estável nos 2 anteriores e ao menos 5% e R$ 1 mais cara agora."""
    increases: list[PriceIncrease] = []
    for first, previous, current in _one_per_month(charges, month).values():
        rise = current.amount_cents - previous.amount_cents
        if (
            _similar(first.amount_cents, previous.amount_cents)
            and rise >= INCREASE_MIN_CENTS
            and rise * 100 >= INCREASE_PERCENT * previous.amount_cents
        ):
            increases.append(PriceIncrease(previous, current))
    return increases


def find_new_recurring(
    charges: Iterable[Charge], month: date, rule_merchants: set[str]
) -> list[tuple[Charge, Charge, Charge]]:
    """Uma cobrança parecida em cada um de 3 meses seguidos, nenhuma de fixa e sem fixa com o mesmo nome.

    Os 3 meses terminam neste mês ou, se a cobrança deste mês ainda não veio, no anterior: o aviso não some na
    virada do mês só porque a cobrança nova ainda não entrou.
    """
    charges = list(charges)
    this_month = {charge.merchant for charge in charges if first_day(charge.date) == month}
    current = _one_per_month(charges, month)
    previous = _one_per_month(charges, add_months(month, -1))
    found: list[tuple[Charge, Charge, Charge]] = []
    for merchant in dict.fromkeys([*current, *previous]):
        trio = current.get(merchant) if merchant in this_month else previous.get(merchant)
        if trio is None:
            continue
        amounts = [charge.amount_cents for charge in trio]
        if (
            merchant not in rule_merchants
            and all(charge.recurring_rule_id is None for charge in trio)
            and _similar(min(amounts), max(amounts))
        ):
            found.append(trio)
    return found


def _one_per_month(charges: Iterable[Charge], month: date) -> dict[str, tuple[Charge, Charge, Charge]]:
    """Estabelecimentos com exatamente uma cobrança (fora de parcelas) em cada um dos 3 meses até `month`."""
    months = [add_months(month, -2), add_months(month, -1), month]
    found: dict[str, dict[date, list[Charge]]] = defaultdict(lambda: defaultdict(list))
    for charge in charges:
        if charge.installment_group is None and first_day(charge.date) in months:
            found[charge.merchant][first_day(charge.date)].append(charge)
    return {
        merchant: (by_month[months[0]][0], by_month[months[1]][0], by_month[months[2]][0])
        for merchant, by_month in found.items()
        if all(len(by_month[each]) == 1 for each in months)
    }


def _similar(a: int, b: int) -> bool:
    """A até 10% um do outro (sobre o menor)."""
    return abs(a - b) * 100 <= SIMILAR_PERCENT * min(a, b)
