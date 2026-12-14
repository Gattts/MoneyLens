"""Aprendizado da regra do cartão: regras candidatas competem pelas datas conferidas.

Para cada campo valem as datas das 6 faturas conferidas mais recentes. Primeiro o vencimento escolhe o dia,
o mês (o da fatura ou o seguinte) e o lado do dia útil; depois, com esse vencimento, o fechamento escolhe
entre um dia fixo e "N dias antes do vencimento". No empate vence a regra do cadastro e depois a que acertou
mais recentemente.
"""

from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace
from datetime import date

from financeiro.domain.business_days import next_business_day
from financeiro.domain.calendar import MIN_MONTH, CardCalendar, CardRule
from financeiro.domain.enums import DateField, DueShift, GapFrom
from financeiro.domain.months import add_months

WINDOW = 6  # faturas conferidas que contam, por campo
MAX_GAP = 20  # maior "N dias antes do vencimento"
FUTURE_MONTHS = 12  # o fechamento escolhido vem antes da cobrança também nos 12 meses seguintes


@dataclass(frozen=True)
class Sample:
    invoice_month: date
    field: DateField
    day: date  # a data como o banco mostra


@dataclass(frozen=True)
class Learned:
    rule: CardRule
    hits: int  # faturas conferidas seguidas, da mais recente para trás, que a regra acerta em todos os campos


def calendar_of(rule: CardRule) -> CardCalendar:
    return CardCalendar(periods=((MIN_MONTH, rule),))


def hit(cal: CardCalendar, sample: Sample) -> bool:
    """A previsão do calendário (nunca as datas conhecidas) acerta a amostra; o vencimento, pela cobrança."""
    if sample.field is DateField.DUE:
        return next_business_day(sample.day) == cal.predicted_charge(sample.invoice_month)
    return sample.day == cal.predicted_closing(sample.invoice_month)


def learn(samples: Sequence[Sample], registered: CardRule) -> Learned:
    """A regra que mais acerta as amostras (no máximo uma por fatura e campo)."""
    if not samples:
        return Learned(registered, 0)
    due_part = _best_due(_window(samples, DateField.DUE), registered)
    latest = max(sample.invoice_month for sample in samples)
    months = {sample.invoice_month for sample in samples} | {
        add_months(latest, n) for n in range(1, FUTURE_MONTHS + 1)
    }
    rule = _best_closing(_window(samples, DateField.CLOSING), due_part, registered, months, latest)
    return Learned(rule, _hits(samples, rule))


def _window(samples: Sequence[Sample], field: DateField) -> list[Sample]:
    chosen = sorted((s for s in samples if s.field is field), key=lambda s: s.invoice_month, reverse=True)
    return chosen[:WINDOW]


def _score(cal: CardCalendar, samples: Sequence[Sample]) -> tuple[int, date]:
    """Quantas amostras a regra acerta e a fatura do acerto mais recente."""
    months = [sample.invoice_month for sample in samples if hit(cal, sample)]
    return len(months), max(months, default=MIN_MONTH)


def _due_candidates(registered: CardRule) -> Iterator[CardRule]:
    for day in range(1, 32):
        for offset in (0, 1):
            for shift in (DueShift.NEXT, DueShift.PREVIOUS):
                yield replace(registered, due_day=day, due_offset=offset, due_shift=shift)


def _best_due(samples: Sequence[Sample], registered: CardRule) -> CardRule:
    def order(rule: CardRule) -> tuple[int, bool, date, int, bool, int, int]:
        cal = calendar_of(rule)
        count, recent = _score(cal, samples)
        shows_contract = sum(cal.contract_due(s.invoice_month) == s.day for s in samples)
        distance = abs(rule.due_day - registered.due_day)
        is_next = rule.due_shift is DueShift.NEXT
        return count, rule == registered, recent, shows_contract, is_next, -distance, -rule.due_day

    return max(_due_candidates(registered), key=order)


def _closing_candidates(due_part: CardRule) -> Iterator[CardRule]:
    base = replace(due_part, closing_day=None, closing_gap=None, gap_from=None)
    for day in range(1, 32):
        yield replace(base, closing_day=day)
    for gap_from in (GapFrom.CHARGE, GapFrom.CONTRACT):
        for gap in range(1, MAX_GAP + 1):
            yield replace(base, closing_gap=gap, gap_from=gap_from)


def _fits(rule: CardRule, months: set[date]) -> bool:
    """O fechamento previsto vem antes da cobrança prevista em todos os meses."""
    cal = calendar_of(rule)
    return all(cal.predicted_closing(month) < cal.predicted_charge(month) for month in months)


def _same_closing(rule: CardRule, other: CardRule) -> bool:
    return (rule.closing_day, rule.closing_gap, rule.gap_from) == (
        other.closing_day,
        other.closing_gap,
        other.gap_from,
    )


def _best_closing(
    samples: Sequence[Sample], due_part: CardRule, registered: CardRule, months: set[date], latest: date
) -> CardRule:
    def order(rule: CardRule) -> tuple[int, bool, date, bool, bool, int, int]:
        count, recent = _score(calendar_of(rule), samples)
        fixed = rule.closing_day is not None
        size = rule.closing_day if rule.closing_day is not None else rule.closing_gap or 0
        distance = abs(size - (registered.closing_day or 0)) if fixed else size
        charge_first = rule.gap_from is not GapFrom.CONTRACT
        return count, _same_closing(rule, registered), recent, fixed, charge_first, -distance, -size

    valid = [rule for rule in _closing_candidates(due_part) if _fits(rule, months)]
    if samples and valid:
        return max(valid, key=order)
    kept = replace(
        due_part,
        closing_day=registered.closing_day,
        closing_gap=registered.closing_gap,
        gap_from=registered.gap_from,
    )
    if _fits(kept, months):
        return kept
    return _registered_gap(due_part, registered, latest)


def _registered_gap(due_part: CardRule, registered: CardRule, latest: date) -> CardRule:
    """A distância do cadastro entre o fechamento e o vencimento do contrato, contada do novo contrato."""
    cal = calendar_of(registered)
    gap = (cal.contract_due(latest) - cal.predicted_closing(latest)).days
    gap = min(max(gap, 1), MAX_GAP)
    return replace(due_part, closing_day=None, closing_gap=gap, gap_from=GapFrom.CONTRACT)


def _hits(samples: Sequence[Sample], rule: CardRule) -> int:
    """Faturas conferidas seguidas, da mais recente para trás, em que a regra acerta todas as amostras."""
    cal = calendar_of(rule)
    by_month: dict[date, list[Sample]] = {}
    for sample in samples:
        by_month.setdefault(sample.invoice_month, []).append(sample)
    count = 0
    for month in sorted(by_month, reverse=True):
        if not all(hit(cal, sample) for sample in by_month[month]):
            break
        count += 1
    return count
