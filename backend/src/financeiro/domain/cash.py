"""Mês de pagamento: o mês em que o dinheiro sai da conta.

Compra no cartão conta no mês em que a fatura dela vence pelo vencimento do contrato (a regra do cartão),
mesmo quando o banco só cobra no dia útil seguinte, já no outro mês; receitas e o que não é cartão, no mês da
data. A fatura da compra é a da data, ou a escolhida (`chosen`) quando o banco a cobrou em outra.
"""

from datetime import date

from financeiro.domain.calendar import CardCalendar
from financeiro.domain.enums import Kind, PaymentMethod
from financeiro.domain.months import first_day


def payment_month(
    day: date, kind: Kind, method: PaymentMethod, calendar: CardCalendar | None, chosen: date | None = None
) -> date:
    if kind is not Kind.EXPENSE or method is not PaymentMethod.CREDIT_CARD or calendar is None:
        return first_day(day)
    return calendar.payment_month_of(calendar.invoice_of(day, chosen))


def payment_date(
    day: date, kind: Kind, method: PaymentMethod, calendar: CardCalendar | None, chosen: date | None = None
) -> date | None:
    """O vencimento da fatura que paga a compra no cartão, como o banco mostra. Fora do cartão, nenhum."""
    if kind is not Kind.EXPENSE or method is not PaymentMethod.CREDIT_CARD or calendar is None:
        return None
    return calendar.shown_due(calendar.invoice_of(day, chosen))


def split_paid(amounts: list[int], paid_cents: int, total_cents: int) -> list[tuple[int, int]]:
    """(realizado, previsto) de cada compra de uma fatura, pela parte já paga dela.

    A divisão é proporcional e não perde centavo: o resto do arredondamento fica no previsto.
    Fatura sem total ou paga por inteiro (ou a mais) conta tudo como realizado.
    """
    if total_cents <= 0 or paid_cents >= total_cents:
        return [(amount, 0) for amount in amounts]
    remaining = max(0, paid_cents)
    split = []
    for amount in amounts:
        realized = min(amount, remaining, amount * max(0, paid_cents) // total_cents)
        remaining -= realized
        split.append((realized, amount - realized))
    # Os arredondamentos para baixo deixam alguns centavos pagos sem dono: vão para as primeiras compras.
    for index, (realized, pending) in enumerate(split):
        if remaining == 0:
            break
        extra = min(pending, remaining)
        split[index] = (realized + extra, pending - extra)
        remaining -= extra
    return split
