"""Pagamentos das faturas: registrar, excluir e quanto já foi pago em cada fatura."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from financeiro.domain.calendar import CardCalendar
from financeiro.domain.enums import ImportSource, PaymentMethod, PaymentSource, SkipReason
from financeiro.domain.months import add_months
from financeiro.errors import conflict, invalid
from financeiro.models import CardPayment, CreditCard, InvoiceImport, InvoiceLine, Transaction
from financeiro.schemas.cards import CardPaymentIn
from financeiro.services.invoices.installments import DATE_TOLERANCE
from financeiro.services.ownership import get_owned, owned

NOT_OPEN = "Esta fatura ainda não abriu."
FUTURE_PAYMENT = "A data do pagamento não pode ser depois de hoje."
BEFORE_PERIOD = "A data é anterior ao período desta fatura."
FROM_INVOICE = "Desfaça a importação da fatura para tirar este pagamento."
PAYMENT_EXISTS = "Este pagamento já foi registrado. Exclua o pagamento antes."
NOT_A_PAYMENT = "Esta linha não é um pagamento de fatura."
CARD_NOT_FOUND = "Cartão não encontrado."
MANUAL_EXISTS = "Este pagamento já foi registrado à mão."
INVOICE_EXISTS = "Este pagamento já veio pela fatura do cartão."
# Saídas comuns do extrato que podem ser o pagamento de fatura feito à mão (a parte mandada à dona do cartão).
STATEMENT_METHODS = frozenset(
    {PaymentMethod.PIX, PaymentMethod.TRANSFER, PaymentMethod.DEBIT, PaymentMethod.BANK_SLIP}
)
# Pagamento que aparece no extrato até 5 dias depois do vencimento ainda é sugerido para a fatura.
SUGGESTION_GRACE = timedelta(days=5)


@dataclass(frozen=True)
class PayableInvoice:
    card_id: int
    card_name: str
    invoice_month: date
    due_date: date
    remaining_cents: int


def invoice_purchases(card_id: int, cal: CardCalendar, first: date, last: date | None) -> ColumnElement[bool]:
    """Compras do cartão nas faturas de `first` a `last` (sem `last`, também nas seguintes).

    A fatura escolhida (a em que o banco cobrou) vale mais que a data; sem ela, a fatura vem da data.
    """
    by_date = [Transaction.invoice_month.is_(None), Transaction.date >= cal.period(first)[0]]
    chosen = [Transaction.invoice_month >= first]
    if last is not None:
        by_date.append(Transaction.date < cal.period(last)[1])
        chosen.append(Transaction.invoice_month <= last)
    return and_(Transaction.card_id == card_id, or_(and_(*by_date), and_(*chosen)))


def invoice_total(session: Session, card_id: int, cal: CardCalendar, month: date) -> int:
    """O total das compras da fatura `month`."""
    return _total(session, invoice_purchases(card_id, cal, month, month))


def total_from(session: Session, card_id: int, cal: CardCalendar, month: date) -> int:
    """O total das compras da fatura `month` e das seguintes (com as parcelas futuras)."""
    return _total(session, invoice_purchases(card_id, cal, month, None))


def _total(session: Session, purchases: ColumnElement[bool]) -> int:
    query = select(func.coalesce(func.sum(Transaction.amount_cents), 0)).where(purchases)
    return int(session.scalar(query) or 0)


def payable_invoices(session: Session, user_id: int, day: date) -> list[PayableInvoice]:
    """Faturas que um pagamento feito em `day` pode quitar: fechadas, com saldo e perto do vencimento."""
    payable: list[PayableInvoice] = []
    for card in session.scalars(owned(CreditCard, user_id)).all():
        paid = paid_by_month(session, card.id)
        cal = card.calendar
        month = add_months(cal.invoice_month_for(day), -1)  # a última que fechou até `day`
        while (due := cal.charge_date(month)) + SUGGESTION_GRACE >= day:
            remaining = invoice_total(session, card.id, cal, month) - paid.get(month, (0, day))[0]
            if due >= card.payments_since and remaining > 0:
                payable.append(PayableInvoice(card.id, card.name, month, due, remaining))
            month = add_months(month, -1)
    return payable


def register_line_payment(
    session: Session, line: InvoiceLine, *, user_id: int, card_id: int, invoice_month: date
) -> CardPayment:
    """Confirma a linha do extrato como pagamento da fatura escolhida (data e valor da linha)."""
    statement = session.get_one(InvoiceImport, line.import_id)
    if (
        statement.source is not ImportSource.ACCOUNT_STATEMENT
        or line.skip_reason is not SkipReason.CARD_PAYMENT
    ):
        raise conflict(NOT_A_PAYMENT)
    card = get_owned(session, CreditCard, card_id, user_id)
    if card is None:
        raise invalid("card_id", CARD_NOT_FOUND)
    # Serve a fatura que estava aberta na data da linha (antecipação) ou uma que já fechou.
    if line.date < card.calendar.period(invoice_month)[0]:
        raise invalid("invoice_month", BEFORE_PERIOD)
    if line_payment(session, line.id) is not None:
        raise conflict(PAYMENT_EXISTS)
    near = manual_payments_near(
        session,
        user_id,
        line.amount_cents,
        line.date,
        line_id=line.id,
        card_id=card.id,
        invoice_month=invoice_month,
    )
    if near:
        raise conflict(MANUAL_EXISTS)
    if invoice_credit_near(session, user_id, line.amount_cents, line.date, card_id=card.id):
        raise conflict(INVOICE_EXISTS)
    # Registrada como pagamento de outra fatura, a linha deixa de repetir o pagamento à mão, que fica livre.
    line.manual_payment_id = None
    payment = CardPayment(
        user_id=user_id,
        card_id=card.id,
        invoice_month=invoice_month,
        paid_on=line.date,
        amount_cents=line.amount_cents,
        source=PaymentSource.ACCOUNT_STATEMENT,
        line_id=line.id,
    )
    try:
        session.add(payment)
        session.commit()
    except IntegrityError as error:  # dois cliques quase juntos: a unicidade de line_id barra o segundo
        session.rollback()
        raise conflict(PAYMENT_EXISTS) from error
    return payment


def invoice_credit_near(
    session: Session, user_id: int, amount_cents: int, day: date, *, card_id: int | None = None
) -> bool:
    """O crédito "PAGAMENTO" da fatura já registrou um pagamento do mesmo valor, em data próxima.

    Num cartão qualquer da pessoa, ou no cartão `card_id`.
    """
    query = select(CardPayment.id).where(
        CardPayment.user_id == user_id,
        CardPayment.source == PaymentSource.CARD_INVOICE,
        CardPayment.amount_cents == amount_cents,
        CardPayment.paid_on.between(day - DATE_TOLERANCE, day + DATE_TOLERANCE),
    )
    if card_id is not None:
        query = query.where(CardPayment.card_id == card_id)
    return session.scalar(query.limit(1)) is not None


def line_payment(session: Session, line_id: int) -> CardPayment | None:
    return session.scalar(select(CardPayment).where(CardPayment.line_id == line_id))


def manual_payments_near(
    session: Session,
    user_id: int,
    amount_cents: int,
    day: date,
    *,
    line_id: int | None = None,
    card_id: int | None = None,
    invoice_month: date | None = None,
) -> list[int]:
    """Pagamentos de fatura feitos à mão com o mesmo valor e data a até `DATE_TOLERANCE` de `day`.

    Na leitura de um extrato (sem `line_id`), fica de fora o que alguma linha já repete. Ao registrar a linha
    `line_id`, fica de fora só o que outra linha de pagamento de fatura repete (a outra metade de uma fatura
    paga em duas vezes): o pagamento que um Pix de outro extrato segura continua barrando, porque o Pix pode
    ser a despesa, e o pagamento contaria duas vezes.
    """
    covered = select(InvoiceLine.manual_payment_id).where(InvoiceLine.manual_payment_id.is_not(None))
    if line_id is not None:
        covered = covered.where(InvoiceLine.id != line_id, InvoiceLine.skip_reason == SkipReason.CARD_PAYMENT)
    query = select(CardPayment.id).where(
        CardPayment.user_id == user_id,
        CardPayment.source == PaymentSource.MANUAL,
        CardPayment.amount_cents == amount_cents,
        CardPayment.paid_on.between(day - DATE_TOLERANCE, day + DATE_TOLERANCE),
        CardPayment.id.not_in(covered),
    )
    if card_id is not None:
        query = query.where(CardPayment.card_id == card_id)
    if invoice_month is not None:
        query = query.where(CardPayment.invoice_month == invoice_month)
    return list(session.scalars(query.order_by(CardPayment.paid_on, CardPayment.id)).all())


def claim_manual_payment(
    session: Session, user_id: int, amount_cents: int, day: date, claimed: set[int]
) -> int | None:
    """O primeiro pagamento à mão próximo que nenhuma linha de extrato repete ainda, para uma linha nova.

    Cada pagamento cobre uma linha só: os de linhas já gravadas ficam de fora, e `claimed` guarda os usados
    nesta leitura (e recebe o escolhido).
    """
    free = (
        payment_id
        for payment_id in manual_payments_near(session, user_id, amount_cents, day)
        if payment_id not in claimed
    )
    match = next(free, None)
    if match is not None:
        claimed.add(match)
    return match


def record_manual_payment(
    session: Session, card: CreditCard, body: CardPaymentIn, today: date
) -> CardPayment:
    """Pagamento à mão de uma fatura fechada ou da aberta (antecipação), com data até hoje."""
    start = card.calendar.period(body.invoice_month)[0]
    if today < start:
        raise invalid("invoice_month", NOT_OPEN)
    if body.paid_on > today:
        raise invalid("paid_on", FUTURE_PAYMENT)
    if body.paid_on < start:
        raise invalid("paid_on", BEFORE_PERIOD)
    payment = CardPayment(
        user_id=card.user_id,
        card_id=card.id,
        invoice_month=body.invoice_month,
        paid_on=body.paid_on,
        amount_cents=body.amount_cents,
        source=PaymentSource.MANUAL,
    )
    session.add(payment)
    session.commit()
    return payment


def delete_payment(session: Session, payment: CardPayment) -> None:
    """O pagamento vindo da fatura seguinte só sai desfazendo aquela importação."""
    if payment.source is PaymentSource.CARD_INVOICE:
        raise conflict(FROM_INVOICE)
    session.delete(payment)
    session.commit()


def paid_by_month(session: Session, card_id: int) -> dict[date, tuple[int, date]]:
    """Por mês de fatura: total pago e data do último pagamento."""
    rows = session.execute(
        select(CardPayment.invoice_month, func.sum(CardPayment.amount_cents), func.max(CardPayment.paid_on))
        .where(CardPayment.card_id == card_id)
        .group_by(CardPayment.invoice_month)
    ).all()
    return {month: (int(total), last) for month, total, last in rows}


def payments_of(session: Session, card_id: int, invoice_month: date) -> list[CardPayment]:
    query = (
        select(CardPayment)
        .where(CardPayment.card_id == card_id, CardPayment.invoice_month == invoice_month)
        .order_by(CardPayment.paid_on, CardPayment.id)
    )
    return list(session.scalars(query).all())
