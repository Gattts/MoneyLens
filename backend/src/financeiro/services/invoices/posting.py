"""Transforma linhas da fatura em lançamentos (com as parcelas futuras) e desfaz uma importação."""

from collections.abc import Iterable
from datetime import date
from typing import Any, cast
from uuid import uuid4

from sqlalchemy import CursorResult, delete, func, or_, select, update
from sqlalchemy.orm import Session

from financeiro.domain.banks import bank_name
from financeiro.domain.enums import ImportSource, Kind, LineStatus, PaymentMethod, SkipReason
from financeiro.domain.installments import installment_dates
from financeiro.domain.invoices import kind_of
from financeiro.errors import conflict
from financeiro.models import Category, CreditCard, InvoiceImport, InvoiceLine, Transaction
from financeiro.services.invoice_choice import place_series
from financeiro.services.invoice_dates import forget_printed_dates, relearn
from financeiro.services.invoices.installments import is_linked, series_parcels
from financeiro.services.limits import check_limits

DESCRIPTION_LIMIT = 120
ALREADY_HANDLED = "Esta linha já foi importada ou está fora da importação."


def changed_rows(result: object) -> int:
    return cast(CursorResult[Any], result).rowcount


def post_line(session: Session, invoice: InvoiceImport, line: InvoiceLine) -> None:
    """Cria o lançamento da linha identificada; numa parcela k de N, cria as parcelas k até N."""
    # A troca identified -> imported é condicional: dois pedidos simultâneos não lançam a mesma linha 2 vezes.
    claimed = session.execute(
        update(InvoiceLine)
        .where(InvoiceLine.id == line.id, InvoiceLine.status == LineStatus.IDENTIFIED)
        .values(status=LineStatus.IMPORTED)
    )
    if changed_rows(claimed) == 0:
        raise conflict(ALREADY_HANDLED)
    common = _transaction_fields(invoice, line, session.get_one(Category, line.category_id))
    number, total = line.installment_number, line.installment_total
    if number is not None and total is not None and invoice.card_id is not None:
        existing = series_parcels(session, invoice.card_id, line)
        if number in existing and is_linked(session, existing[number].id):
            # Outra linha já é esta parcela (compra igual nesta fatura): esta é outra, com série própria.
            existing = {}
        if number in existing:
            # Outra fatura (ou um lançamento à mão) já criou esta parcela: a linha só aponta para ela.
            _mark_existing(session, line, existing[number])
            return
        group = uuid4().hex
        dates = installment_dates(line.date, total)
        created = [
            Transaction(
                **common,
                date=dates[index - 1],
                installment_group=group,
                installment_number=index,
                installment_total=total,
            )
            for index in range(number, total + 1)
            if index not in existing  # parcelas futuras que outra fatura já criou não são duplicadas
        ]
        line.created_installment_group = group
    else:
        created = [Transaction(**common, date=line.date)]
    session.add_all(created)
    session.flush()
    line.transaction_id = created[0].id


def _transaction_fields(invoice: InvoiceImport, line: InvoiceLine, category: Category) -> dict[str, Any]:
    """Campos comuns do lançamento: compra no cartão (fatura) ou entrada/saída da conta (extrato)."""
    fields: dict[str, Any] = {
        "user_id": invoice.user_id,
        "description": line.description[:DESCRIPTION_LIMIT],
        "amount_cents": line.amount_cents,
        "category_id": category.id,
    }
    if invoice.source is ImportSource.ACCOUNT_STATEMENT:
        kind = kind_of(line.is_credit)
        period = f"{invoice.period_start:%d/%m/%Y} a {invoice.period_end:%d/%m/%Y}"
        return fields | {
            "kind": kind,
            "bucket": category.default_bucket if kind is Kind.EXPENSE else None,
            "payment_method": line.payment_method or PaymentMethod.TRANSFER,
            "card_id": None,
            "notes": f"Importado do extrato {bank_name(invoice.bank)} ({period})",
        }
    return fields | {
        "kind": Kind.EXPENSE,
        "bucket": category.default_bucket,
        "payment_method": PaymentMethod.CREDIT_CARD,
        "card_id": invoice.card_id,
        "notes": f"Importado da fatura {bank_name(invoice.bank)} (venc. {invoice.due_date:%d/%m/%Y})",
    }


def _mark_existing(session: Session, line: InvoiceLine, parcel: Transaction) -> None:
    parcel.amount_cents = line.amount_cents  # corrige o centavo que a divisão do app arredondou
    line.status, line.skip_reason = LineStatus.SKIPPED, SkipReason.EXISTING_INSTALLMENT
    line.transaction_id = parcel.id  # post_line só chega aqui com a parcela livre
    session.flush()


def confirm_import(session: Session, invoice: InvoiceImport, *, today: date) -> None:
    claimed = session.execute(
        update(InvoiceImport)
        .where(InvoiceImport.id == invoice.id, InvoiceImport.confirmed_at.is_(None))
        .values(confirmed_at=func.now())
    )
    if changed_rows(claimed) == 0:
        raise conflict("Esta fatura já foi confirmada.")
    session.refresh(invoice)
    identified = session.scalars(
        select(InvoiceLine)
        .where(InvoiceLine.import_id == invoice.id, InvoiceLine.status == LineStatus.IDENTIFIED)
        .order_by(InvoiceLine.position)
    ).all()
    for line in identified:
        post_line(session, invoice, line)
    # Parcelas reconhecidas na leitura: o valor da fatura vale (corrige o centavo do arredondamento).
    known_parcels = session.execute(
        select(InvoiceLine.amount_cents, Transaction)
        .join(Transaction, Transaction.id == InvoiceLine.transaction_id)
        .where(
            InvoiceLine.import_id == invoice.id,
            InvoiceLine.skip_reason == SkipReason.EXISTING_INSTALLMENT,
        )
    ).all()
    for amount, parcel in known_parcels:
        parcel.amount_cents = amount
    place_charged(session, invoice, _charged(session, invoice))
    check_limits(session, invoice.user_id, today)
    session.commit()


def place_charged(session: Session, invoice: InvoiceImport, purchases: Iterable[Transaction]) -> None:
    """As compras (e as parcelas seguintes) vão para a fatura importada: o banco cobrou nela.

    Em ordem de parcela: a linha de uma parcela posterior da mesma série vale mais que o deslocamento que a
    linha da anterior deu a ela.
    """
    if invoice.card_id is None or invoice.due_date is None:
        return  # extrato de conta: não tem fatura
    cal = session.get_one(CreditCard, invoice.card_id).calendar
    month = cal.printed_invoice_month(invoice.due_date)
    for purchase in sorted(purchases, key=lambda purchase: (purchase.installment_number or 0, purchase.id)):
        if purchase.card_id == invoice.card_id:  # a compra à mão pode ter mudado de cartão depois da leitura
            place_series(session, purchase, month, cal, import_id=invoice.id)


def _charged(session: Session, invoice: InvoiceImport) -> list[Transaction]:
    """As compras das linhas da importação: as lançadas, as parcelas existentes e os possíveis duplicados."""
    mine = InvoiceLine.import_id == invoice.id
    by_line = select(InvoiceLine.transaction_id).where(
        mine,
        InvoiceLine.transaction_id.is_not(None),
        or_(
            InvoiceLine.status == LineStatus.IMPORTED,
            InvoiceLine.skip_reason == SkipReason.EXISTING_INSTALLMENT,
        ),
    )
    duplicated = select(InvoiceLine.duplicate_of_id).where(
        mine, InvoiceLine.skip_reason == SkipReason.DUPLICATE, InvoiceLine.duplicate_of_id.is_not(None)
    )
    query = select(Transaction).where(or_(Transaction.id.in_(by_line), Transaction.id.in_(duplicated)))
    return list(session.scalars(query).all())


def undo_import(session: Session, invoice: InvoiceImport, *, today: date) -> None:
    """Descarta a leitura; se confirmada, apaga o que ela lançou, menos o que outra fatura usa.

    As compras que ela pôs em outra fatura voltam para a da data (uma escolha à mão que ela trocou não volta).
    """
    session.execute(
        update(Transaction)
        .where(Transaction.invoice_import_id == invoice.id)
        .values(invoice_month=None, invoice_import_id=None)
    )
    if invoice.confirmed_at is not None:
        mine = InvoiceLine.import_id == invoice.id
        created_ids = select(InvoiceLine.transaction_id).where(
            mine, InvoiceLine.status == LineStatus.IMPORTED, InvoiceLine.transaction_id.is_not(None)
        )
        created_groups = select(InvoiceLine.created_installment_group).where(
            mine, InvoiceLine.created_installment_group.is_not(None)
        )
        used_by_others = select(InvoiceLine.transaction_id).where(
            InvoiceLine.import_id != invoice.id, InvoiceLine.transaction_id.is_not(None)
        )
        session.execute(
            delete(Transaction).where(
                or_(Transaction.id.in_(created_ids), Transaction.installment_group.in_(created_groups)),
                Transaction.id.not_in(used_by_others),
            )
        )
    user_id = invoice.user_id
    card = session.get(CreditCard, invoice.card_id) if invoice.card_id is not None else None
    if card is not None:
        forget_printed_dates(card, invoice)
        session.flush()  # as datas saem antes da importação: a cascata do banco não fica no caminho
    session.delete(invoice)
    if card is not None:
        relearn(card, today)
    check_limits(session, user_id, today)
    session.commit()
