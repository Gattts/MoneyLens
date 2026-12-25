"""Grava uma fatura lida e decide a situação de cada linha: fora, identificada ou em standby."""

from collections.abc import Callable
from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from financeiro.domain.banks import bank_name
from financeiro.domain.enums import Kind, LineStatus, PaymentSource, SkipReason
from financeiro.domain.invoices import ParsedInvoice, ParsedLine, credit_reasons
from financeiro.domain.merchants import merchant_key
from financeiro.domain.months import add_months, months_between
from financeiro.domain.rules import RuleView, find_rule
from financeiro.errors import invalid
from financeiro.models import (
    CardPayment,
    Category,
    CategoryRule,
    CreditCard,
    InvoiceImport,
    InvoiceLine,
    Transaction,
)
from financeiro.schemas.common import MAX_DATE, MIN_DATE
from financeiro.services.card_payments import invoice_purchases, invoice_total, paid_by_month
from financeiro.services.invoice_choice import MAX_MOVE
from financeiro.services.invoice_dates import record_printed_dates
from financeiro.services.invoices.installments import DATE_TOLERANCE, is_linked, series_parcels

TEXT_LIMIT = 200


def find_import(session: Session, card_id: int, due_date: date) -> InvoiceImport | None:
    query = select(InvoiceImport).where(InvoiceImport.card_id == card_id, InvoiceImport.due_date == due_date)
    return session.scalar(query)


def load_rules(session: Session, user_id: int) -> list[RuleView]:
    """Regras cujas categorias estão ativas (uma categoria arquivada não recebe compras novas)."""
    rows = session.execute(
        select(
            CategoryRule.id,
            CategoryRule.pattern,
            CategoryRule.match_type,
            CategoryRule.category_id,
            CategoryRule.kind,
        )
        .join(Category, Category.id == CategoryRule.category_id)
        .where(CategoryRule.user_id == user_id, Category.archived.is_(False))
    ).all()
    return [RuleView(*row) for row in rows]


def import_invoice(
    session: Session, card: CreditCard, parsed: ParsedInvoice, today: date
) -> tuple[InvoiceImport, bool]:
    """Grava a fatura e as linhas; a mesma fatura (cartão + vencimento) devolve a já gravada, com False.

    As datas impressas (vencimento e, se o PDF mostra, fechamento) ensinam a regra do cartão; numa fatura que
    já fechou, ela fica como estava (veja `record_printed_dates`).

    O cartão que já recebeu faturas de outro banco recusa: o PDF foi mandado para o cartão errado, e os
    pagamentos lidos nele seriam registrados no outro cartão já na leitura.
    """
    if not MIN_DATE <= parsed.due_date <= MAX_DATE:  # só um PDF montado traz um vencimento assim
        raise invalid("file", "A fatura traz um vencimento fora de 2000 a 2100.")
    # Idem para as linhas, de todos os cartões, e antes das contas com a data (a tolerância das duplicadas
    # estoura em 31/12/9999). No Nubank, a emissão de janeiro de 2000 leva a compra de dezembro para 1999.
    if any(not MIN_DATE <= line.date <= MAX_DATE for line in parsed.lines):
        raise invalid("file", "A fatura traz um lançamento com data fora de 2000 a 2100.")
    other = session.scalar(
        select(InvoiceImport.bank)
        .where(InvoiceImport.card_id == card.id, InvoiceImport.bank != parsed.bank)
        .limit(1)
    )
    if other is not None:
        raise invalid(
            "card_id",
            f"Este cartão já recebeu faturas do {bank_name(other)}, e este PDF é uma fatura do "
            f"{bank_name(parsed.bank)}. Escolha o cartão certo.",
        )
    existing = find_import(session, card.id, parsed.due_date)
    if existing is not None:
        return existing, False
    invoice = InvoiceImport(
        user_id=card.user_id,
        card_id=card.id,
        bank=parsed.bank,
        due_date=parsed.due_date,
        total_cents=sum(section.total_cents for section in parsed.cards),
    )
    try:
        session.add(invoice)
        session.flush()
        rules, reasons = load_rules(session, card.user_id), credit_reasons(parsed.lines)
        claimed: set[int] = set()  # parcelas já ligadas a uma linha desta leitura
        imported = card.calendar.printed_invoice_month(parsed.due_date)
        lines = [
            _line(
                session,
                invoice,
                card,
                line,
                imported=imported,
                reason=reasons.get(line.position),
                rules=rules,
                claimed=claimed,
            )
            for line in parsed.lines
        ]
        session.add_all(lines)
        session.flush()
        session.add_all(_payments_from_credits(session, card, imported, lines))
        record_printed_dates(
            card, invoice, imported, closing=parsed.closing_date, due=parsed.due_date, today=today
        )
        session.commit()
    except IntegrityError:
        # Dois envios quase simultâneos da mesma fatura: a restrição única barra o segundo,
        # que recebe a importação do primeiro.
        session.rollback()
        existing = find_import(session, card.id, parsed.due_date)
        if existing is None:
            raise
        return existing, False
    return invoice, True


def _leaving(session: Session, card: CreditCard, month: date, lines: list[InvoiceLine]) -> int:
    """Quanto a confirmação tira da fatura `month`: as compras que as linhas repetem (possível duplicado) ou
    reconhecem (parcela existente) vão para a fatura importada (veja `posting.place_charged`)."""
    moving = [line.duplicate_of_id for line in lines if line.skip_reason is SkipReason.DUPLICATE]
    moving += [line.transaction_id for line in lines if line.skip_reason is SkipReason.EXISTING_INSTALLMENT]
    query = select(func.coalesce(func.sum(Transaction.amount_cents), 0)).where(
        invoice_purchases(card.id, card.calendar, month, month), Transaction.id.in_(moving)
    )
    return int(session.scalar(query) or 0)


def _payments_from_credits(
    session: Session, card: CreditCard, imported: date, lines: list[InvoiceLine]
) -> list[CardPayment]:
    """Os créditos "PAGAMENTO" da fatura `imported` viram pagamentos (desfazer a importação os apaga).

    - Cartão de outra pessoa: o "PAGAMENTO" é da dona do cartão ao banco e nunca vira pagamento da pessoa.
    - Pagamento já registrado na fatura anterior ou nesta não é registrado de novo (veja `_unregistered`).
    - Em ordem de data, o crédito vai para a fatura anterior quando tem data até o vencimento dela (quem paga
      antes disso paga a fatura que vence), quando ela ainda deve algo (contando o que esta importação já
      registrou) ou quando ela não tem compras no app; senão, antecipa esta fatura. Na dúvida, fica na fatura
      que já passou: uma antecipação falsa diminuiria a próxima, e a sobra ficaria otimista.
    - As compras da anterior que esta importação vai levar para a fatura importada já não contam nela.
    """
    if card.paid_by_other:
        return []
    cal = card.calendar
    previous = add_months(imported, -1)
    previous_due = cal.charge_date(previous)
    purchases = invoice_total(session, card.id, cal, previous) - _leaving(session, card, previous, lines)
    owed = purchases - paid_by_month(session, card.id).get(previous, (0, None))[0]
    credits = sorted(
        (line for line in lines if line.skip_reason is SkipReason.PAYMENT),
        key=lambda line: (line.date, line.position),
    )
    payments = []
    for line in _unregistered(session, card, imported, credits):
        if line.date <= previous_due or purchases == 0 or owed > 0:
            month, owed = previous, owed - line.amount_cents
        else:
            month = imported
        payments.append(
            CardPayment(
                user_id=card.user_id,
                card_id=card.id,
                invoice_month=month,
                paid_on=line.date,
                amount_cents=line.amount_cents,
                source=PaymentSource.CARD_INVOICE,
                line_id=line.id,
            )
        )
    return payments


def _unregistered(
    session: Session, card: CreditCard, imported: date, credits: list[InvoiceLine]
) -> list[InvoiceLine]:
    """Os créditos que não são um pagamento já registrado na fatura anterior ou nesta, na mesma ordem.

    Cada registro cobre um crédito só, em duas rodadas:
    - o registro do mesmo valor com data a até 3 dias do crédito (do extrato, à mão ou de outra fatura);
    - o registro à mão do mesmo valor com data no período desta fatura, onde o crédito aparece. A data
      digitada pode não ser a do banco: quem pagou em 12/11 pode marcar como paga em 17/11, a data que o
      formulário sugere.
    """
    months = (add_months(imported, -1), imported)
    query = (
        select(CardPayment)
        .where(CardPayment.card_id == card.id, CardPayment.invoice_month.in_(months))
        .order_by(CardPayment.paid_on, CardPayment.id)
    )
    registered = list(session.scalars(query))
    start, end = card.calendar.period(imported)

    def near(payment: CardPayment, line: InvoiceLine) -> bool:
        return abs(payment.paid_on - line.date) <= DATE_TOLERANCE

    def marked_by_hand(payment: CardPayment, _line: InvoiceLine) -> bool:
        return payment.source == PaymentSource.MANUAL and start <= payment.paid_on < end

    unmatched = credits
    for matches in (near, marked_by_hand):
        unmatched = [line for line in unmatched if not _claim(registered, line, matches)]
    return unmatched


def _claim(
    registered: list[CardPayment], line: InvoiceLine, matches: Callable[[CardPayment, InvoiceLine], bool]
) -> bool:
    """Tira de `registered` o primeiro pagamento do valor do crédito que `matches` aceita."""
    payment = next((p for p in registered if p.amount_cents == line.amount_cents and matches(p, line)), None)
    if payment is None:
        return False
    registered.remove(payment)
    return True


def _line(
    session: Session,
    invoice: InvoiceImport,
    card: CreditCard,
    line: ParsedLine,
    *,
    imported: date,
    reason: SkipReason | None,
    rules: list[RuleView],
    claimed: set[int],
) -> InvoiceLine:
    """A linha lida, com a situação dela.

    O possível duplicado só guarda a compra à mão (que a confirmação leva para a fatura `imported`) quando a
    fatura da data dela é vizinha da importada: mais longe, a semelhança é por acaso (o Inter imprime nas
    parcelas a data da compra original), e a compra fica onde está.
    """
    card_id = card.id
    key = merchant_key(line.description)[:TEXT_LIMIT]
    fields = {
        "import_id": invoice.id,
        "position": line.position,
        "date": line.date,
        "description": line.description[:TEXT_LIMIT],
        "merchant_key": key,
        "amount_cents": line.amount_cents,
        "is_credit": line.is_credit,
        "installment_number": line.installment_number,
        "installment_total": line.installment_total,
    }
    if reason is not None:
        return InvoiceLine(**fields, status=LineStatus.SKIPPED, skip_reason=reason)
    existing = _existing_parcel(session, card_id, line, claimed)
    if existing is not None:
        # A linha aponta para a parcela existente: o "desfazer" de outra fatura não a apaga por baixo dela.
        # A parcela longe da fatura importada é de outra série parecida com esta: não se liga nem se move.
        near = bool(existing) and _near_imported(card, existing, imported, session)
        return InvoiceLine(
            **fields,
            status=LineStatus.SKIPPED,
            skip_reason=SkipReason.EXISTING_INSTALLMENT,
            transaction_id=existing if near else None,
        )
    duplicate = possible_duplicate(session, card_id, line)
    if duplicate is not None:
        return InvoiceLine(
            **fields,
            status=LineStatus.SKIPPED,
            skip_reason=SkipReason.DUPLICATE,
            duplicate_of_id=duplicate if _near_imported(card, duplicate, imported, session) else None,
        )
    rule = find_rule(key, rules, Kind.EXPENSE)  # compra no cartão é sempre despesa
    if rule is None:
        return InvoiceLine(**fields, status=LineStatus.PENDING)
    return InvoiceLine(**fields, status=LineStatus.IDENTIFIED, category_id=rule.category_id, rule_id=rule.id)


def _near_imported(card: CreditCard, transaction_id: int, imported: date, session: Session) -> bool:
    """A fatura da data do lançamento está a até `MAX_MOVE` da importada: a confirmação pode levá-lo."""
    by_date = card.calendar.invoice_month_for(session.get_one(Transaction, transaction_id).date)
    return abs(months_between(by_date, imported)) <= MAX_MOVE


def _existing_parcel(session: Session, card_id: int, line: ParsedLine, claimed: set[int]) -> int | None:
    """Id da parcela k já lançada (0 se existe, mas já ligada a outra linha); None se não existe."""
    if line.installment_number is None:
        return None
    parcel = series_parcels(session, card_id, line).get(line.installment_number)
    if parcel is None:
        return None
    if parcel.id in claimed or is_linked(session, parcel.id):
        return 0
    claimed.add(parcel.id)
    return parcel.id


def possible_duplicate(session: Session, card_id: int, line: ParsedLine) -> int | None:
    """A compra feita à mão no cartão que a linha parece repetir: mesmo valor e data próxima.

    A de data mais perto e, no empate, a de menor id. Os lançamentos vindos de faturas não contam.
    """
    imported = select(InvoiceLine.transaction_id).where(InvoiceLine.transaction_id.is_not(None))
    created_groups = select(InvoiceLine.created_installment_group).where(
        InvoiceLine.created_installment_group.is_not(None)
    )
    query = select(Transaction.id, Transaction.date).where(
        Transaction.card_id == card_id,
        Transaction.amount_cents == line.amount_cents,
        Transaction.date.between(line.date - DATE_TOLERANCE, line.date + DATE_TOLERANCE),
        Transaction.id.not_in(imported),
        or_(Transaction.installment_group.is_(None), Transaction.installment_group.not_in(created_groups)),
    )
    candidates: list[tuple[int, date]] = [(row.id, row.date) for row in session.execute(query)]
    if not candidates:
        return None
    return min(candidates, key=lambda candidate: (abs(candidate[1] - line.date), candidate[0]))[0]
