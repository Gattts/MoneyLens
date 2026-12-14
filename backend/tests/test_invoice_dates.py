"""Datas das faturas: datas conferidas, regras aprendidas e o calendário de cada cartão."""

from datetime import date

from financeiro.domain.calendar import MIN_MONTH
from financeiro.domain.enums import DateField, DateSource, DueShift
from financeiro.models import CardRulePeriod, CreditCard, InvoiceDate
from tests.conftest import TODAY
from tests.factories import create_card, create_category, create_transaction


def _card(db, user, closing_day: int = 10, due_day: int = 17) -> CreditCard:
    card = CreditCard(
        user_id=user.id, name="Inter", limit_cents=100_000, closing_day=closing_day, due_day=due_day
    )
    db.add(card)
    db.flush()
    return card


def _period(
    card: CreditCard, start: date, *, due_day: int, closing_day: int, learned: bool
) -> CardRulePeriod:
    return CardRulePeriod(
        user_id=card.user_id,
        card_id=card.id,
        from_month=start,
        due_day=due_day,
        due_offset=0 if due_day > closing_day else 1,
        due_shift=DueShift.NEXT,
        closing_day=closing_day,
        learned=learned,
        hits=1 if learned else 0,
    )


def _typed(card: CreditCard, month: date, field: DateField, day: date, *, applied: bool) -> InvoiceDate:
    return InvoiceDate(
        user_id=card.user_id,
        card_id=card.id,
        invoice_month=month,
        field=field,
        source=DateSource.TYPED,
        day=day,
        applied=applied,
        hit=False,
        teaches=True,
        recorded_on=TODAY,
    )


def test_card_calendar_uses_rule_periods_and_applied_dates(db, user):
    card = _card(db, user)
    december = date(2026, 12, 1)
    card.rule_periods.extend(
        [
            _period(card, MIN_MONTH, due_day=17, closing_day=10, learned=False),
            _period(card, date(2027, 1, 1), due_day=13, closing_day=6, learned=True),
        ]
    )
    card.invoice_dates.extend(
        [
            _typed(card, december, DateField.CLOSING, date(2026, 12, 9), applied=True),
            _typed(card, december, DateField.DUE, date(2026, 12, 20), applied=False),
        ]
    )
    db.commit()
    db.expire_all()
    cal = db.get(CreditCard, card.id).calendar
    assert cal.closing(december) == date(2026, 12, 9)
    assert cal.charge_date(december) == date(2026, 12, 17)  # a não aplicada não vale
    assert cal.closing(date(2027, 1, 1)) == date(2027, 1, 6)


def payment_month(client, card: dict, transaction_id: int) -> str:
    listed = client.get("/api/transactions", params={"card_id": card["id"]}).json()
    return next(item["payment_month"] for item in listed if item["id"] == transaction_id)


def test_a_typed_closing_moves_purchases_and_their_payment_month(client, db):
    card = create_card(client, closing_day=10, due_day=17)  # hoje 27/10: aberta a de novembro, fecha 10/11
    category = create_category(client)
    purchase = create_transaction(
        client,
        category["id"],
        date="2026-10-26",
        amount_cents=5_000,
        payment_method="credit_card",
        card_id=card["id"],
    )
    row = db.get(CreditCard, card["id"])
    row.invoice_dates.append(
        _typed(row, date(2026, 11, 1), DateField.CLOSING, date(2026, 10, 26), applied=True)
    )
    db.commit()
    assert client.get("/api/cards").json()[0]["current_invoice"]["month"] == "2026-12"
    assert payment_month(client, card, purchase["id"]) == "2026-12"


def test_summary_survives_a_month_without_an_invoice_due(client, db, user):
    card = _card(db, user, closing_day=20, due_day=28)
    card.rule_periods.extend(
        [
            _period(card, MIN_MONTH, due_day=28, closing_day=20, learned=False),
            _period(card, date(2027, 2, 1), due_day=3, closing_day=25, learned=True),
        ]
    )
    db.commit()
    assert client.get("/api/summary/month", params={"month": "2027-02"}).status_code == 200
