"""Datas das faturas: conferir no Painel, aprender a regra do cartão e mostrar as compras que mudam de fatura.

Só a fatura aberta e a fechada que ainda vai vencer aceitam datas digitadas; da fechada, o vencimento e o
fechamento que a própria pessoa digitou. Uma regra aprendida vale da fatura aberta em diante (ou da seguinte,
se ela fecharia a aberta antes da hora): as faturas que já fecharam ficam como estão.
"""

from dataclasses import replace
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from financeiro.domain.business_days import next_business_day
from financeiro.domain.calendar import MIN_MONTH, CardCalendar, CardRule
from financeiro.domain.enums import DateField, DateSource
from financeiro.domain.learning import Sample, hit, learn
from financeiro.domain.months import add_months, first_day
from financeiro.errors import AppError, conflict, invalid
from financeiro.models import CardRulePeriod, CreditCard, InvoiceDate, InvoiceImport, Transaction
from financeiro.schemas.cards import InvoiceDatesIn, InvoiceDatesPreview, MovedPurchase
from financeiro.services.invoices.text import FULL_MONTHS

MAX_DISTANCE = timedelta(days=10)  # mais longe que isso é outra fatura, ou erro de digitação
NOTHING = "Informe o fechamento ou o vencimento."
NOT_EDITABLE = "Só dá para conferir as datas da fatura aberta e da fechada que ainda vai vencer."
CLOSING_ONLY_OPEN = (
    "Só dá para mudar o fechamento da fatura aberta, ou o que você digitou na que ainda vai vencer."
)
PRINTED = "Esta data veio da fatura importada. Para mudá-la, desfaça a importação."
TOO_FAR = "A data está a mais de 10 dias da prevista ({:%d/%m/%Y}). Confira a data{}"
EDIT_THE_CARD = "; se o banco mudou o dia do cartão, mude os dias em Cartões → Editar."
OLD_DAYS = ". Os dias novos do cartão valem da fatura de {} em diante; esta fatura segue os dias antigos."
MONTH_NAMES = {number: name.lower() for name, number in FULL_MONTHS.items()}
AFTER_PREVIOUS = "O fechamento precisa vir depois do fechamento da fatura anterior ({:%d/%m/%Y})."
BEFORE_NEXT = "O fechamento precisa vir antes do fechamento da fatura seguinte ({:%d/%m/%Y})."
BEFORE_DUE = "O fechamento precisa vir antes do vencimento ({:%d/%m/%Y})."
DUE_AFTER_CLOSING = "O vencimento precisa vir depois do fechamento ({:%d/%m/%Y})."
CHANGED = "As datas desta fatura acabaram de mudar. Confira e salve de novo."
DUE_PASSED = "Esta data já passou. Confira o vencimento no app do banco."


def can_edit(cal: CardCalendar, invoice_month: date, today: date) -> tuple[bool, bool]:
    """(fechamento, vencimento) que dá para conferir: os da aberta e o vencimento da fechada que vai vencer.

    A data impressa numa fatura importada vale mais que a digitada, e não muda por aqui.
    """
    closing, due = _editable(cal, invoice_month, today)
    return (
        closing and cal.closing_source(invoice_month) is not DateSource.PRINTED,
        due and cal.due_source(invoice_month) is not DateSource.PRINTED,
    )


def _editable(cal: CardCalendar, invoice_month: date, today: date) -> tuple[bool, bool]:
    """A aberta, inteira; a fechada que ainda vai vencer: o vencimento, e o fechamento se foi digitado.

    Um fechamento digitado para hoje ou antes fecha a fatura na hora; até ela vencer, ele ainda se corrige
    (e, para depois de hoje, a fatura volta a ficar aberta).
    """
    open_month = cal.invoice_month_for(today)
    if invoice_month == open_month:
        return True, True
    closed = add_months(open_month, -1)
    due = invoice_month == closed and today <= cal.charge_date(closed)
    return due and cal.closing_source(closed) is DateSource.TYPED, due


def save_typed_dates(session: Session, card: CreditCard, body: InvoiceDatesIn, today: date) -> None:
    _apply(card, body, today)
    try:
        session.commit()
    except IntegrityError:  # dois envios ao mesmo tempo: a restrição única barra o segundo
        session.rollback()
        raise conflict(CHANGED) from None


def preview_moves(
    session: Session, card: CreditCard, body: InvoiceDatesIn, today: date
) -> InvoiceDatesPreview:
    """As compras que mudam de fatura e a fatura aberta antes e depois, se as datas forem salvas.

    Nada fica gravado. As compras saem do período da fatura conferida em diante (a fechada também muda); a
    compra numa fatura escolhida (a em que o banco cobrou) fica nela.
    """
    before = card.calendar
    start = before.closing(add_months(first_day(body.invoice_month), -1))
    _apply(card, body, today)
    after = card.calendar
    purchases = session.scalars(
        select(Transaction)
        .where(Transaction.card_id == card.id, Transaction.date >= start, Transaction.invoice_month.is_(None))
        .order_by(Transaction.date, Transaction.id)
    ).all()
    moved = [
        MovedPurchase(
            id=purchase.id,
            description=purchase.description,
            date=purchase.date,
            amount_cents=purchase.amount_cents,
            from_month=before.invoice_month_for(purchase.date),
            to_month=after.invoice_month_for(purchase.date),
        )
        for purchase in purchases
        if before.invoice_month_for(purchase.date) != after.invoice_month_for(purchase.date)
    ]
    session.rollback()
    return InvoiceDatesPreview(
        moved=moved, open_before=before.invoice_month_for(today), open_after=after.invoice_month_for(today)
    )


def _apply(card: CreditCard, body: InvoiceDatesIn, today: date) -> None:
    """Valida, grava as datas digitadas na sessão (sem commit) e reaprende a regra."""
    cal = card.calendar
    month = first_day(body.invoice_month)
    days = _validated(cal, month, body, today, _too_far_advice(cal, month, today, card.new_days_from))
    for field, day in days.items():
        _record(card, month, field, day, source=DateSource.TYPED, today=today, applied=True, cal=cal)
    relearn(card, today)


def _too_far_advice(cal: CardCalendar, month: date, today: date, new_days_from: date | None) -> str:
    """O fim da recusa de uma data longe da prevista (o cadastro só resolve a aberta, com os dias dele)."""
    if new_days_from is not None and month < new_days_from:
        return OLD_DAYS.format(f"{MONTH_NAMES[new_days_from.month]} de {new_days_from.year}")
    if month == cal.invoice_month_for(today):
        return EDIT_THE_CARD
    return "."


def _validated(
    cal: CardCalendar, month: date, body: InvoiceDatesIn, today: date, advice: str
) -> dict[DateField, date]:
    if body.closing_date is None and body.due_date is None:
        raise invalid("invoice_month", NOTHING)
    closing_ok, due_ok = _editable(cal, month, today)
    if not due_ok:
        raise invalid("invoice_month", NOT_EDITABLE)
    days: dict[DateField, date] = {}
    if body.closing_date is not None:
        if not closing_ok:
            raise invalid("closing_date", CLOSING_ONLY_OPEN)
        if cal.closing_source(month) is DateSource.PRINTED:
            raise invalid("closing_date", PRINTED)
        _near("closing_date", body.closing_date, cal.predicted_closing(month), advice)
        days[DateField.CLOSING] = body.closing_date
    if body.due_date is not None:
        if cal.due_source(month) is DateSource.PRINTED:
            raise invalid("due_date", PRINTED)
        if next_business_day(body.due_date) < today:  # antes da distância: o que já passou não tem conserto
            raise invalid("due_date", DUE_PASSED)
        _near("due_date", body.due_date, cal.predicted_charge(month), advice)
        days[DateField.DUE] = body.due_date
    _check_order(cal, month, days)
    return days


def _near(field: str, day: date, predicted: date, advice: str) -> None:
    if abs(day - predicted) > MAX_DISTANCE:
        raise invalid(field, TOO_FAR.format(predicted, advice))


def _in_order(cal: CardCalendar, month: date, days: dict[DateField, date]) -> bool:
    try:
        _check_order(cal, month, days)
    except AppError:
        return False
    return True


def _check_order(cal: CardCalendar, month: date, days: dict[DateField, date]) -> None:
    """Os fechamentos crescem e o vencimento vem depois do fechamento da própria fatura.

    O fechamento digitado fica entre o da fatura anterior e o da seguinte (que, numa troca de dias do cartão,
    já pode seguir os dias novos): senão os períodos se cruzam e uma compra entra em duas faturas.
    """
    closing = days.get(DateField.CLOSING, cal.closing(month))
    due = days.get(DateField.DUE)
    charge = next_business_day(due) if due is not None else cal.charge_date(month)
    if DateField.CLOSING in days:
        previous = cal.closing(add_months(month, -1))
        if closing <= previous:
            raise invalid("closing_date", AFTER_PREVIOUS.format(previous))
        following = cal.closing(add_months(month, 1))
        if closing >= following:
            raise invalid("closing_date", BEFORE_NEXT.format(following))
        if closing >= charge:
            raise invalid("closing_date", BEFORE_DUE.format(charge))
    elif closing >= charge:
        raise invalid("due_date", DUE_AFTER_CLOSING.format(closing))


def _record(
    card: CreditCard,
    month: date,
    field: DateField,
    day: date,
    *,
    source: DateSource,
    today: date,
    applied: bool,
    cal: CardCalendar,
    import_id: int | None = None,
    teaches: bool = True,
) -> None:
    """Grava (ou troca) a data da fatura pela coleção do cartão, para o calendário já enxergar a mudança."""
    right = hit(cal, Sample(month, field, day))  # antes de gravar: a previsão acertava esta data?
    row = next(
        (
            row
            for row in card.invoice_dates
            if (row.invoice_month, row.field, row.source) == (month, field, source)
        ),
        None,
    )
    if row is None:
        row = InvoiceDate(user_id=card.user_id, invoice_month=month, field=field, source=source)
        card.invoice_dates.append(row)
    row.day, row.applied, row.hit = day, applied, right
    row.teaches = teaches and (card.new_days_from is None or month >= card.new_days_from)
    row.recorded_on, row.import_id = today, import_id


def samples_of(card: CreditCard) -> list[Sample]:
    """As datas que ensinam, uma por fatura e campo: a impressa antes da digitada."""
    best: dict[tuple[date, DateField], InvoiceDate] = {}
    for row in card.invoice_dates:
        if not row.teaches:
            continue
        key = (row.invoice_month, row.field)
        if key not in best or row.source is DateSource.PRINTED:
            best[key] = row
    return [Sample(row.invoice_month, row.field, row.day) for row in best.values()]


def relearn(card: CreditCard, today: date) -> None:
    """Escolhe a regra pelas datas que ensinam; uma regra nova vale da fatura aberta em diante."""
    registered = CardRule.registered(card.closing_day, card.due_day)
    learned = learn(samples_of(card), registered)
    cal = card.calendar
    if learned.rule == cal.periods[-1][1]:
        return
    start = first_rule_month(cal, learned.rule, today)
    store_period(card, start, learned.rule, learned=learned.rule != registered, hits=learned.hits)


def first_rule_month(cal: CardCalendar, rule: CardRule, today: date) -> date:
    """A fatura aberta, ou a seguinte se a regra fecharia a aberta hoje ou antes (ou antes da anterior)."""
    start = cal.invoice_month_for(today)
    periods = (*(period for period in cal.periods if period[0] < start), (start, rule))
    closing = replace(cal, periods=periods).closing(start)
    if closing <= today or closing <= cal.closing(add_months(start, -1)):
        return add_months(start, 1)
    return start


def store_period(card: CreditCard, start: date, rule: CardRule, *, learned: bool, hits: int) -> None:
    """Grava a regra a partir de `start` e apaga as que começavam depois.

    O primeiro período de um cartão guarda antes a regra do cadastro, que segue valendo para as faturas
    anteriores.
    """
    if not card.rule_periods:
        registered = CardRule.registered(card.closing_day, card.due_day)
        card.rule_periods.append(_period(card, MIN_MONTH, registered, learned=False, hits=0))
    for period in [period for period in card.rule_periods if period.from_month > start]:
        card.rule_periods.remove(period)
    existing = next((period for period in card.rule_periods if period.from_month == start), None)
    if existing is None:
        card.rule_periods.append(_period(card, start, rule, learned=learned, hits=hits))
        return
    existing.due_day, existing.due_offset, existing.due_shift = rule.due_day, rule.due_offset, rule.due_shift
    existing.closing_day, existing.closing_gap = rule.closing_day, rule.closing_gap
    existing.gap_from, existing.learned, existing.hits = rule.gap_from, learned, hits


def _period(card: CreditCard, start: date, rule: CardRule, *, learned: bool, hits: int) -> CardRulePeriod:
    return CardRulePeriod(
        user_id=card.user_id,
        from_month=start,
        due_day=rule.due_day,
        due_offset=rule.due_offset,
        due_shift=rule.due_shift,
        closing_day=rule.closing_day,
        closing_gap=rule.closing_gap,
        gap_from=rule.gap_from,
        learned=learned,
        hits=hits,
    )


CHECKED_INVOICES = 3  # o lembrete some quando a regra acerta as 3 faturas conferidas mais recentes


def register_new_days(card: CreditCard, closing_day: int, due_day: int, today: date) -> None:
    """Dias novos no cadastro: valem da fatura aberta em diante, e o aprendizado recomeça.

    Se o fechamento novo já passou (ou viria antes do da fatura anterior), valem da fatura seguinte: a edição
    nunca fecha a aberta sem a prévia de "Conferir datas". As datas digitadas da aberta em diante saem, e as
    outras deixam de ensinar, como toda data que vier depois para uma fatura de antes dos dias novos. Dias que
    só repetem a regra em vigor (a que o app aprendeu) não recomeçam nada.
    """
    if (card.closing_day, card.due_day) == (closing_day, due_day):
        return
    rule = CardRule.registered(closing_day, due_day)
    if rule == card.calendar.periods[-1][1]:
        card.closing_day, card.due_day = closing_day, due_day
        return
    open_month = card.calendar.invoice_month_for(today)
    for row in list(card.invoice_dates):
        if row.source is DateSource.TYPED and row.invoice_month >= open_month:
            card.invoice_dates.remove(row)
        else:
            row.teaches = False
    # O início sai do calendário já sem as datas digitadas que saíram: um fechamento digitado não decide mais.
    start = first_rule_month(card.calendar, rule, today)
    store_period(card, start, rule, learned=False, hits=0)
    card.new_days_from = start
    card.closing_day, card.due_day = closing_day, due_day


def check_dates(card: CreditCard, today: date) -> bool:
    """A fatura aberta só tem datas previstas, e a regra ainda não acertou as 3 últimas faturas conferidas."""
    cal = card.calendar
    month = cal.invoice_month_for(today)
    if (
        cal.closing_source(month) is not DateSource.PREDICTED
        or cal.due_source(month) is not DateSource.PREDICTED
    ):
        return False
    right: dict[date, bool] = {}
    for row in card.invoice_dates:
        if row.teaches:
            right[row.invoice_month] = right.get(row.invoice_month, True) and row.hit
    recent = sorted(right, reverse=True)[:CHECKED_INVOICES]
    return not (len(recent) == CHECKED_INVOICES and all(right[month] for month in recent))


def rule_of(card: CreditCard, today: date) -> tuple[CardRule, bool, int | None]:
    """A regra em vigor, se ela foi aprendida (e difere do cadastro) e os acertos de uma recém-aprendida.

    Os acertos só aparecem enquanto a regra aprendida começa na fatura aberta ou depois.
    """
    registered = CardRule.registered(card.closing_day, card.due_day)
    if not card.rule_periods:
        return registered, False, None
    last = max(card.rule_periods, key=lambda period: period.from_month)
    learned = last.learned and last.rule != registered  # o cadastro pode já dizer a regra aprendida
    new = learned and last.hits > 0 and last.from_month >= card.calendar.invoice_month_for(today)
    return last.rule, learned, last.hits if new else None


def record_printed_dates(
    card: CreditCard, invoice: InvoiceImport, month: date, *, closing: date | None, due: date, today: date
) -> None:
    """As datas impressas numa fatura importada: valem para ela se chegaram a tempo, e ensinam se estão perto.

    O fechamento vale se a fatura ainda não fechou; o vencimento, se ela ainda não venceu. Assim uma fatura
    que já fechou fica como estava, e a regra aprendida vale da aberta em diante. Uma data a mais de 10 dias
    da prevista não ensina (como a digitada, que seria recusada), e a data impressa de outra importação da
    mesma fatura fica como está.
    """
    cal = card.calendar
    predicted = {DateField.CLOSING: cal.closing(month), DateField.DUE: cal.charge_date(month)}
    dates = {DateField.CLOSING: closing, DateField.DUE: due}
    # Fora de ordem (o fechamento impresso depois do vencimento, ou cruzando a fatura vizinha), não dá para
    # saber qual das duas está errada: as duas ficam gravadas sem valer nem ensinar.
    ordered = _in_order(cal, month, {field: day for field, day in dates.items() if day is not None})
    for field, day in dates.items():
        if day is None or _printed_by_another(card, month, field, invoice):
            continue
        applied = ordered and (
            today < predicted[field] if field is DateField.CLOSING else today <= predicted[field]
        )
        _record(
            card,
            month,
            field,
            day,
            source=DateSource.PRINTED,
            today=today,
            applied=applied,
            cal=cal,
            import_id=invoice.id,
            teaches=ordered and abs(day - predicted[field]) <= MAX_DISTANCE,
        )
    relearn(card, today)


def _printed_by_another(card: CreditCard, month: date, field: DateField, invoice: InvoiceImport) -> bool:
    return any(
        (row.invoice_month, row.field, row.source) == (month, field, DateSource.PRINTED)
        and row.import_id != invoice.id
        for row in card.invoice_dates
    )


def forget_printed_dates(card: CreditCard, invoice: InvoiceImport) -> None:
    """Desfazer a importação apaga as datas que ela trouxe; a fatura volta para a digitada ou a prevista."""
    for row in [row for row in card.invoice_dates if row.import_id == invoice.id]:
        card.invoice_dates.remove(row)
