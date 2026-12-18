"""A fatura escolhida de uma compra no cartão: a em que o banco cobrou, quando não é a da data.

O pedido diz a fatura, não a direção: repetir dá o mesmo resultado. Numa série de parcelas, a parcela k vai
para a fatura F e cada parcela j > k para F + (j − k), porque o banco cobra uma parcela por fatura.
"""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from financeiro.domain.calendar import CardCalendar
from financeiro.domain.months import add_months, months_between
from financeiro.errors import invalid
from financeiro.models import Transaction

MAX_MOVE = 1  # só a fatura anterior ou a seguinte à da data
ONLY_CARD = "Só compras no cartão têm fatura."
TOO_FAR = "A compra só pode ir para a fatura anterior ou para a seguinte à da data dela."


def choose_invoice(session: Session, transaction: Transaction, target: date | None) -> list[Transaction]:
    """A pessoa põe a compra (e as parcelas seguintes) na fatura `target`; sem ela, voltam para a da data.

    Devolve as parcelas alteradas, sem commit. A escolha passa a ser da pessoa: sai a marca da importação.
    """
    if transaction.card is None:
        raise invalid("invoice_month", ONLY_CARD)
    cal = transaction.card.calendar
    by_date = cal.invoice_month_for(transaction.date)
    if target is not None and abs(months_between(by_date, target)) > MAX_MOVE:
        raise invalid("invoice_month", TOO_FAR)
    return place_series(session, transaction, target or by_date, cal)


def place_series(
    session: Session, transaction: Transaction, month: date, cal: CardCalendar
) -> list[Transaction]:
    """A compra vai para a fatura `month` do calendário do cartão, e cada parcela seguinte uma fatura adiante.

    Grava só o que difere da fatura da data de cada parcela.
    """
    first = transaction.installment_number or 1
    series = _series_from(session, transaction)
    for parcel in series:
        target = add_months(month, (parcel.installment_number or 1) - first)
        parcel.invoice_month = cal.choice_for(parcel.date, target)
        parcel.invoice_import_id = None
    return series


def _series_from(session: Session, transaction: Transaction) -> list[Transaction]:
    """A compra e, numa série de parcelas, as seguintes, em ordem."""
    if transaction.installment_group is None or transaction.installment_number is None:
        return [transaction]
    query = (
        select(Transaction)
        .where(
            Transaction.user_id == transaction.user_id,
            Transaction.installment_group == transaction.installment_group,
            Transaction.installment_number >= transaction.installment_number,
        )
        .order_by(Transaction.installment_number)
    )
    return list(session.scalars(query).all())
