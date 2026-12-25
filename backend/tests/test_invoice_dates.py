"""Datas das faturas: datas conferidas, regras aprendidas e o calendário de cada cartão."""

from datetime import date

from sqlalchemy import select

from financeiro.deps import get_today
from financeiro.domain.calendar import MIN_MONTH, CardRule
from financeiro.domain.enums import DateField, DateSource, DueShift
from financeiro.models import CardRulePeriod, CreditCard, InvoiceDate
from financeiro.services.invoice_dates import relearn, store_period
from tests.conftest import TODAY
from tests.factories import create_card, create_category, create_transaction
from tests.invoice_samples import upload
from tests.nubank_invoice_samples import PAGO, SAMPLE_PEOPLE, nubank_invoice_pdf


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


def put_dates(client, card: dict, **body):
    return client.put(f"/api/cards/{card['id']}/invoice-dates", json=body)


def get_invoice(client, card: dict, month: str) -> dict:
    return client.get(f"/api/cards/{card['id']}/invoice", params={"month": month}).json()


def card_purchase(client, card: dict, category: dict, day: str, cents: int, **extra) -> dict:
    return create_transaction(
        client,
        category["id"],
        date=day,
        amount_cents=cents,
        payment_method="credit_card",
        card_id=card["id"],
        **extra,
    )


def test_typed_dates_replace_the_prediction_of_the_open_invoice(client):
    card = create_card(client, closing_day=10, due_day=17)
    response = put_dates(
        client, card, invoice_month="2026-11", closing_date="2026-11-09", due_date="2026-11-16"
    )
    invoice = response.json()["current_invoice"]
    assert (invoice["closing_date"], invoice["closing_source"]) == ("2026-11-09", "typed")
    assert (invoice["due_date"], invoice["due_source"]) == ("2026-11-16", "typed")


def test_confirming_the_prediction_keeps_the_dates(client):
    card = create_card(client, closing_day=10, due_day=17)
    response = put_dates(
        client, card, invoice_month="2026-11", closing_date="2026-11-10", due_date="2026-11-17"
    )
    invoice = response.json()["current_invoice"]
    assert (invoice["closing_date"], invoice["due_date"], invoice["due_source"]) == (
        "2026-11-10",
        "2026-11-17",
        "typed",
    )
    assert get_invoice(client, card, "2026-12")["due_date"] == "2026-12-17"


def test_the_shown_due_of_a_card_that_charges_the_business_day_before_is_the_charge(app, client):
    card = create_card(client, closing_day=6, due_day=13)
    for today, month, due in (
        (date(2026, 9, 8), "2026-09", "2026-09-11"),  # 13/09 é domingo: o banco mostra e cobra sex. 11/09
        (date(2026, 10, 8), "2026-10", "2026-10-13"),
        (date(2026, 11, 8), "2026-11", "2026-11-13"),
    ):
        app.dependency_overrides[get_today] = lambda today=today: today
        assert put_dates(client, card, invoice_month=month, due_date=due).status_code == 200
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    december = get_invoice(client, card, "2026-12")  # 13/12 é domingo
    assert december["shown_due_date"] == december["due_date"] == "2026-12-11"
    right = {"closing_date": december["closing_date"], "due_date": december["shown_due_date"]}  # "Está certo"
    assert put_dates(client, card, invoice_month="2026-12", **right).status_code == 200
    assert get_invoice(client, card, "2026-12")["due_date"] == "2026-12-11"
    listed = client.get("/api/cards").json()[0]
    assert listed["rule"]["due_shift"] == "previous"
    assert listed["rule_learned"] is True
    assert get_invoice(client, card, "2027-02")["due_date"] == "2027-02-12"  # 13/02 é sábado


def test_a_typed_date_more_than_ten_days_away_is_refused(client):
    card = create_card(client, closing_day=10, due_day=17)
    far = put_dates(client, card, invoice_month="2026-11", due_date="2026-11-28")
    assert far.status_code == 422
    assert far.json()["errors"] == [
        {
            "field": "due_date",
            "message": "A data está a mais de 10 dias da prevista (17/11/2026). "
            "Confira a data; se o banco mudou o dia do cartão, mude os dias em Cartões → Editar.",
        }
    ]
    assert put_dates(client, card, invoice_month="2026-11", due_date="2026-11-27").status_code == 200


def test_the_refusal_for_a_closed_invoice_does_not_send_to_the_card_edit(client):
    card = create_card(client, closing_day=25, due_day=5)  # outubro fechou 25/10 e vence 05/11
    far = put_dates(client, card, invoice_month="2026-10", due_date="2026-11-20")
    assert far.json()["errors"] == [
        {
            "field": "due_date",
            "message": "A data está a mais de 10 dias da prevista (05/11/2026). Confira a data.",
        }
    ]


def test_after_editing_the_days_the_refusal_says_from_when_they_apply(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 15)
    card = create_card(client, closing_day=28, due_day=5)  # dezembro aberta, fecha 28/12
    assert (
        edit_days(client, card, 13, 20).status_code == 200
    )  # o 13/12 já passou: os dias novos valem de janeiro
    refused = put_dates(client, card, invoice_month="2026-12", closing_date="2026-12-13")
    assert refused.json()["errors"] == [
        {
            "field": "closing_date",
            "message": "A data está a mais de 10 dias da prevista (28/12/2026). Confira a data. "
            "Os dias novos do cartão valem da fatura de janeiro de 2027 em diante; "
            "esta fatura segue os dias antigos.",
        }
    ]


def test_the_invoice_where_the_new_days_start_gets_the_card_edit_advice(client, db):
    card = create_card(client, closing_day=10, due_day=17)  # hoje 27/10: aberta a de novembro, fecha 10/11
    assert edit_days(client, card, 12, 19).status_code == 200  # 12/11 não passou: os dias novos valem já nela
    assert db.get(CreditCard, card["id"]).new_days_from == date(2026, 11, 1)
    refused = put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-25")
    assert refused.json()["errors"] == [
        {
            "field": "closing_date",
            "message": "A data está a mais de 10 dias da prevista (12/11/2026). "
            "Confira a data; se o banco mudou o dia do cartão, mude os dias em Cartões → Editar.",
        }
    ]


def test_a_past_due_far_from_the_prediction_says_it_already_passed(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 9)
    card = create_card(client, closing_day=1, due_day=14)  # dezembro fechou 01/12 e vence seg. 14/12
    refused = put_dates(client, card, invoice_month="2026-12", due_date="2026-12-01")
    assert refused.json()["errors"] == [
        {"field": "due_date", "message": "Esta data já passou. Confira o vencimento no app do banco."}
    ]


def test_only_the_due_date_of_a_closed_invoice_can_change(client):
    card = create_card(client, closing_day=25, due_day=5)  # outubro fechou em 25/10 e vence em 05/11
    assert put_dates(client, card, invoice_month="2026-10", due_date="2026-11-06").status_code == 200
    assert put_dates(client, card, invoice_month="2026-10", closing_date="2026-10-24").status_code == 422
    assert put_dates(client, card, invoice_month="2026-09", due_date="2026-10-06").status_code == 422


def test_closing_must_come_before_the_due(client):
    card = create_card(client, closing_day=10, due_day=17)
    response = put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-18")
    assert response.status_code == 422
    assert "antes do vencimento (17/11/2026)" in str(response.json())


def test_a_due_before_the_closing_is_refused(client):
    card = create_card(client, closing_day=10, due_day=17)
    response = put_dates(client, card, invoice_month="2026-11", due_date="2026-11-09")
    assert response.status_code == 422
    assert "depois do fechamento (10/11/2026)" in str(response.json())


def test_nothing_to_save_is_refused(client):
    card = create_card(client, closing_day=10, due_day=17)
    response = put_dates(client, card, invoice_month="2026-11")
    assert response.status_code == 422
    assert "Informe o fechamento ou o vencimento." in str(response.json())


def test_closing_typed_before_today_closes_the_invoice_now(client):  # Review Focus 1
    card = create_card(client, closing_day=28, due_day=5)  # aberta a de outubro, fecha 28/10
    category = create_category(client)
    moved = card_purchase(client, card, category, "2026-10-27", 5_000)
    card_purchase(client, card, category, "2026-10-26", 3_000)
    preview = client.post(
        f"/api/cards/{card['id']}/invoice-dates/preview",
        json={"invoice_month": "2026-10", "closing_date": "2026-10-27"},
    ).json()
    assert [item["id"] for item in preview["moved"]] == [moved["id"]]
    current = put_dates(client, card, invoice_month="2026-10", closing_date="2026-10-27").json()
    assert current["current_invoice"]["month"] == "2026-11"
    october = get_invoice(client, card, "2026-10")
    assert (october["status"], october["total_cents"], october["can_edit_due"]) == ("closed", 3_000, True)
    assert october["can_edit_closing"] is True  # o fechamento digitado ainda se corrige até o vencimento
    assert payment_month(client, card, moved["id"]) == "2026-12"


def test_preview_lists_moves_without_saving(client):
    card = create_card(client, closing_day=28, due_day=5)
    category = create_category(client)
    card_purchase(client, card, category, "2026-10-25", 12_000, description="Mercado")
    card_purchase(client, card, category, "2026-10-24", 1_000)
    preview = client.post(
        f"/api/cards/{card['id']}/invoice-dates/preview",
        json={"invoice_month": "2026-10", "closing_date": "2026-10-25"},
    ).json()
    moved = [
        (m["description"], m["date"], m["amount_cents"], m["from_month"], m["to_month"])
        for m in preview["moved"]
    ]
    assert moved == [("Mercado", "2026-10-25", 12_000, "2026-10", "2026-11")]
    assert client.get("/api/cards").json()[0]["current_invoice"]["closing_date"] == "2026-10-28"


def test_a_learned_due_day_moves_the_next_invoices(client):
    card = create_card(client, closing_day=5, due_day=10)  # aberta a de novembro, vence 10/11
    put_dates(client, card, invoice_month="2026-11", due_date="2026-11-12")
    assert get_invoice(client, card, "2026-12")["due_date"] == "2026-12-14"  # 12/12 é sábado


def test_a_learned_rule_never_closes_the_open_invoice_early(db, client):  # Review Focus 3
    card = create_card(client, closing_day=28, due_day=5)  # aberta a de outubro, fecha 28/10
    row = db.get(CreditCard, card["id"])
    for month in (7, 8, 9):
        row.invoice_dates.append(
            _typed(row, date(2026, month, 1), DateField.CLOSING, date(2026, month, 25), applied=False)
        )
    relearn(row, TODAY)
    db.commit()
    assert client.get("/api/cards").json()[0]["current_invoice"]["closing_date"] == "2026-10-28"
    assert get_invoice(client, card, "2026-11")["closing_date"] == "2026-11-25"


CARD = {"name": "Nubank", "limit_cents": 300_000, "closing_day": 10, "due_day": 17}


def test_editing_the_card_days_keeps_closed_invoices(client):
    card = create_card(client, closing_day=10, due_day=17)
    assert (
        client.put(f"/api/cards/{card['id']}", json=CARD | {"closing_day": 8, "due_day": 15}).status_code
        == 200
    )
    october, november = get_invoice(client, card, "2026-10"), get_invoice(client, card, "2026-11")
    assert (october["closing_date"], october["due_date"]) == ("2026-10-10", "2026-10-19")
    assert (november["closing_date"], november["due_date"]) == ("2026-11-08", "2026-11-16")


def test_new_days_that_already_passed_apply_from_the_next_invoice(client):
    card = create_card(client, closing_day=28, due_day=5)  # aberta a de outubro, fecha 28/10
    assert (
        client.put(f"/api/cards/{card['id']}", json=CARD | {"closing_day": 20, "due_day": 5}).status_code
        == 200
    )
    current = client.get("/api/cards").json()[0]["current_invoice"]
    assert (current["month"], current["closing_date"]) == ("2026-10", "2026-10-28")  # não fechou hoje
    assert get_invoice(client, card, "2026-11")["closing_date"] == "2026-11-20"


def test_editing_the_card_twice_in_the_same_invoice_keeps_the_last(client):  # Review Focus 5
    card = create_card(client, closing_day=10, due_day=17)
    put_dates(client, card, invoice_month="2026-11", due_date="2026-11-19")  # aprende o dia 19
    assert (
        client.put(f"/api/cards/{card['id']}", json=CARD | {"closing_day": 8, "due_day": 15}).status_code
        == 200
    )
    assert (
        client.put(f"/api/cards/{card['id']}", json=CARD | {"closing_day": 9, "due_day": 16}).status_code
        == 200
    )
    november = get_invoice(client, card, "2026-11")
    assert (november["closing_date"], november["due_date"], november["due_source"]) == (
        "2026-11-09",
        "2026-11-16",
        "predicted",
    )


def test_the_card_asks_to_check_dates_until_the_rule_hits_three_invoices(app, client):
    card = create_card(client, closing_day=10, due_day=17)

    def at(day: date) -> dict:
        app.dependency_overrides[get_today] = lambda: day
        return client.get("/api/cards").json()[0]

    def confirm(listed: dict) -> None:
        current = listed["current_invoice"]
        response = put_dates(
            client,
            card,
            invoice_month=current["month"],
            closing_date=current["closing_date"],
            due_date=current["due_date"],
        )
        assert response.status_code == 200, response.text

    assert at(date(2026, 10, 27))["check_dates"] is True
    confirm(at(date(2026, 10, 27)))
    assert at(date(2026, 10, 27))["check_dates"] is False  # a aberta foi conferida
    for day in (date(2026, 11, 11), date(2026, 12, 11)):
        assert at(day)["check_dates"] is True
        confirm(at(day))
    assert at(date(2027, 1, 11))["check_dates"] is False  # 3 acertos seguidos
    assert (
        put_dates(client, card, invoice_month="2027-02", due_date="2027-02-18").status_code == 200
    )  # previsto 17/02
    assert at(date(2027, 2, 11))["check_dates"] is True


def test_a_learned_rule_is_shown_on_the_card(client):
    card = create_card(client, closing_day=5, due_day=10)
    listed = put_dates(client, card, invoice_month="2026-11", due_date="2026-11-12").json()
    assert listed["rule"] == {
        "due_day": 12,
        "due_offset": 0,
        "due_shift": "next",
        "closing_day": 5,
        "closing_gap": None,
        "gap_from": None,
    }
    assert (listed["rule_learned"], listed["new_rule_hits"]) == (True, 1)


def test_a_card_without_learned_rule_shows_its_registered_days(client):
    listed = create_card(client, closing_day=25, due_day=5)
    assert listed["rule"]["due_offset"] == 1
    assert (listed["rule_learned"], listed["new_rule_hits"]) == (False, None)


def test_invoice_paid_in_a_month_and_open_on_a_day(client):
    card = create_card(client, closing_day=25, due_day=5)
    paid_in = client.get(f"/api/cards/{card['id']}/invoice", params={"paid_in": "2026-11"})
    assert paid_in.json()["month"] == "2026-10"
    open_on = client.get(f"/api/cards/{card['id']}/invoice-month", params={"day": "2026-10-26"})
    assert open_on.json() == {"month": "2026-11"}


def test_month_and_paid_in_cannot_come_together(client):
    card = create_card(client)
    response = client.get(
        f"/api/cards/{card['id']}/invoice", params={"month": "2026-11", "paid_in": "2026-11"}
    )
    assert response.status_code == 422
    assert "Use month ou paid_in, não os dois." in str(response.json())


def test_no_invoice_due_in_a_month_after_the_rule_changes(db, user, client):  # Review Focus 4
    card = _card(db, user, closing_day=20, due_day=28)
    card.rule_periods.extend(
        [
            _period(card, MIN_MONTH, due_day=28, closing_day=20, learned=False),
            _period(card, date(2027, 2, 1), due_day=3, closing_day=25, learned=True),
        ]
    )
    db.commit()
    response = client.get(f"/api/cards/{card.id}/invoice", params={"paid_in": "2027-02"})
    assert response.status_code == 404
    assert "Nenhuma fatura deste cartão vence neste mês." in str(response.json())


# Revisão final: correções


def test_a_learned_rule_without_hits_is_not_announced(client, db):
    created = create_card(client, closing_day=10, due_day=17)
    card = db.get(CreditCard, created["id"])
    store_period(
        card, date(2026, 11, 1), CardRule(due_day=18, due_offset=0, closing_day=10), learned=True, hits=0
    )
    db.commit()
    listed = client.get("/api/cards").json()[0]
    assert (listed["rule_learned"], listed["new_rule_hits"]) == (True, None)


def test_two_invoices_due_in_the_same_month_both_count(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 1)
    card = create_card(client, closing_day=29, due_day=5)  # outubro vence 05/11
    category = create_category(client, default_bucket="needs")
    card_purchase(client, card, category, "2026-09-30", 7_000)  # fatura de outubro
    card_purchase(client, card, category, "2026-10-30", 5_000)  # fatura de novembro
    paid = client.post(
        f"/api/cards/{card['id']}/payments",
        json={"invoice_month": "2026-10", "paid_on": "2026-11-01", "amount_cents": 7_000},
    )
    assert paid.status_code in (200, 201), paid.text
    body = {"name": "Inter", "limit_cents": 100_000, "closing_day": 21, "due_day": 28}
    assert client.put(f"/api/cards/{card['id']}", json=body).status_code == 200  # novembro vence 28/11
    needs = client.get("/api/summary/month", params={"month": "2026-11"}).json()["needs"]
    assert (needs["realized_cents"], needs["pending_cents"]) == (7_000, 5_000)
    shown = client.get(f"/api/cards/{card['id']}/invoice", params={"paid_in": "2026-11"}).json()
    assert (shown["month"], shown["also_due"]) == ("2026-11", ["2026-10"])
    assert get_invoice(client, card, "2026-10")["also_due"] == ["2026-11"]


def test_editing_the_card_after_a_typed_closing_keeps_the_open_invoice(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 2)
    card = create_card(client, closing_day=10, due_day=17)  # aberta: novembro, fecha 10/11
    category = create_category(client)
    card_purchase(client, card, category, "2026-11-01", 4_000)
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-08").status_code == 200
    body = {"name": "Inter", "limit_cents": 100_000, "closing_day": 1, "due_day": 8}
    assert client.put(f"/api/cards/{card['id']}", json=body).status_code == 200
    # O fechamento novo (dia 1) já passou: vale de dezembro em diante. Novembro continua aberta e fecha no dia
    # que o usuário conferiu (a regra aprendida com ele segue nela), com a compra de 01/11.
    current = client.get("/api/cards").json()[0]["current_invoice"]
    assert (current["month"], current["closing_date"], current["total_cents"]) == (
        "2026-11",
        "2026-11-08",
        4_000,
    )


def test_the_invoice_brings_the_due_as_the_bank_shows_it(app, client):
    """O `due_date` é o dia da cobrança; o banco mostra o vencimento do contrato, que pode cair no sábado."""
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    card = create_card(
        client, closing_day=5, due_day=12
    )  # dezembro vence sáb. 12/12, o banco cobra seg. 14/12
    december = get_invoice(client, card, "2026-12")
    assert (december["due_date"], december["shown_due_date"]) == ("2026-12-14", "2026-12-12")
    assert put_dates(client, card, invoice_month="2026-12", due_date="2026-12-12").status_code == 200
    december = get_invoice(client, card, "2026-12")
    assert (december["shown_due_date"], december["due_source"]) == ("2026-12-12", "typed")
    october = get_invoice(client, card, "2026-10")  # 12/10 é feriado: cobra ter. 13/10
    assert (october["due_date"], october["shown_due_date"]) == ("2026-10-13", "2026-10-12")


def edit_days(client, card: dict, closing_day: int, due_day: int):
    body = {
        "name": card["name"],
        "limit_cents": card["limit_cents"],
        "closing_day": closing_day,
        "due_day": due_day,
    }
    return client.put(f"/api/cards/{card['id']}", json=body)


def test_confirming_the_open_invoice_after_editing_the_days_keeps_the_new_days(client):
    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: outubro fecha 28/10
    assert (
        edit_days(client, card, 20, 5).status_code == 200
    )  # 20/10 já passou: os dias novos valem de novembro
    put_dates(client, card, invoice_month="2026-10", closing_date="2026-10-28", due_date="2026-11-05")
    assert get_invoice(client, card, "2026-11")["closing_date"] == "2026-11-20"
    assert client.get("/api/cards").json()[0]["rule_learned"] is False


def test_confirming_the_due_of_the_closed_invoice_after_editing_the_days_keeps_the_new_days(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 10, 6)
    card = create_card(client, closing_day=5, due_day=12)  # outubro fechou 05/10 e vence 12/10
    assert edit_days(client, card, 8, 15).status_code == 200  # de novembro em diante
    assert put_dates(client, card, invoice_month="2026-10", due_date="2026-10-12").status_code == 200
    november = get_invoice(client, card, "2026-11")
    assert (november["closing_date"], november["due_date"]) == ("2026-11-08", "2026-11-16")  # 15/11 é domingo
    assert client.get("/api/cards").json()[0]["rule_learned"] is False


def test_importing_an_invoice_from_before_the_edit_keeps_the_new_days(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    nubank = create_card(client, name="Nubank", closing_day=3, due_day=12)
    assert edit_days(client, nubank, 1, 10).status_code == 200  # de abril em diante
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 02 MAR", emission="05 MAR 2027")
    assert upload(client, nubank["id"], pdf).status_code == 201
    assert get_invoice(client, nubank, "2027-04")["closing_date"] == "2027-04-01"


def test_the_start_of_the_new_days_survives_a_rule_learned_in_the_same_invoice(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    nubank = create_card(client, name="Nubank", closing_day=3, due_day=12)
    assert edit_days(client, nubank, 1, 10).status_code == 200  # de abril em diante
    assert put_dates(client, nubank, invoice_month="2027-04", closing_date="2027-04-02").status_code == 200
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 02 MAR", emission="05 MAR 2027")
    assert upload(client, nubank["id"], pdf).status_code == 201  # março, de antes dos dias novos: não ensina
    may = get_invoice(client, nubank, "2027-05")
    assert (may["closing_date"], may["shown_due_date"]) == ("2027-05-02", "2027-05-10")


def test_editing_the_days_to_the_learned_rule_keeps_what_was_confirmed(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 1, 2)
    card = create_card(client, closing_day=5, due_day=12)  # janeiro aberta, fecha 05/01
    put_dates(client, card, invoice_month="2027-01", closing_date="2027-01-08", due_date="2027-01-15")
    assert client.get("/api/cards").json()[0]["rule_learned"] is True
    assert edit_days(client, card, 8, 15).status_code == 200  # o cadastro passa a dizer o que o app aprendeu
    listed = client.get("/api/cards").json()[0]
    assert (listed["current_invoice"]["closing_source"], listed["current_invoice"]["due_source"]) == (
        "typed",
        "typed",
    )
    assert (listed["check_dates"], listed["rule_learned"], listed["new_rule_hits"]) == (False, False, None)


def test_after_editing_the_days_to_the_learned_rule_the_closed_invoice_still_teaches(client, db):
    card = create_card(client, closing_day=25, due_day=5)  # hoje 27/10: outubro fechou 25/10 e vence 05/11
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-27", due_date="2026-12-08")
    assert client.get("/api/cards").json()[0]["rule_learned"] is True
    assert edit_days(client, card, 27, 8).status_code == 200  # o cadastro passa a dizer o que o app aprendeu
    assert put_dates(client, card, invoice_month="2026-10", due_date="2026-11-06").status_code == 200
    october_due = db.scalars(
        select(InvoiceDate).where(
            InvoiceDate.card_id == card["id"],
            InvoiceDate.invoice_month == date(2026, 10, 1),
            InvoiceDate.field == DateField.DUE,
        )
    ).one()
    assert october_due.teaches is True


def test_editing_the_days_to_the_rule_of_the_open_invoice_drops_a_later_learned_rule(client, db):
    card = create_card(client, closing_day=10, due_day=17)  # hoje 27/10: aberta a de novembro
    row = db.get(CreditCard, card["id"])
    row.rule_periods.extend(
        [
            _period(row, MIN_MONTH, due_day=17, closing_day=10, learned=False),
            _period(row, date(2026, 11, 1), due_day=19, closing_day=12, learned=True),
            _period(row, date(2026, 12, 1), due_day=21, closing_day=14, learned=True),
        ]
    )
    db.commit()
    assert get_invoice(client, card, "2026-12")["closing_date"] == "2026-12-14"
    assert edit_days(client, card, 12, 19).status_code == 200  # os dias que a aberta já segue
    assert get_invoice(client, card, "2026-12")["closing_date"] == "2026-12-12"


def preview(client, card: dict, **body) -> dict:
    response = client.post(f"/api/cards/{card['id']}/invoice-dates/preview", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_preview_says_when_the_open_invoice_closes_now(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    card = create_card(client, closing_day=27, due_day=5)  # novembro aberta, fecha 27/11
    closing_now = preview(client, card, invoice_month="2026-11", closing_date="2026-11-17")
    assert (closing_now["moved"], closing_now["open_before"], closing_now["open_after"]) == (
        [],
        "2026-11",
        "2026-12",
    )
    later = preview(client, card, invoice_month="2026-11", closing_date="2026-11-25")
    assert (later["open_before"], later["open_after"]) == ("2026-11", "2026-11")


def test_a_typed_due_already_charged_is_refused(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 9)
    card = create_card(client, closing_day=1, due_day=14)  # dezembro fechou 01/12 e vence seg. 14/12
    refused = put_dates(client, card, invoice_month="2026-12", due_date="2026-12-07")
    assert refused.status_code == 422
    assert refused.json()["errors"] == [
        {"field": "due_date", "message": "Esta data já passou. Confira o vencimento no app do banco."}
    ]
    assert put_dates(client, card, invoice_month="2026-12", due_date="2026-12-09").status_code == 200


def test_a_weekend_due_charged_today_can_still_be_confirmed(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 14)
    card = create_card(client, closing_day=1, due_day=12)  # dezembro vence sáb. 12/12; cobra hoje, seg. 14/12
    assert put_dates(client, card, invoice_month="2026-12", due_date="2026-12-12").status_code == 200


BEFORE_NEXT_NOV_2 = "O fechamento precisa vir antes do fechamento da fatura seguinte (02/11/2026)."


def test_a_typed_closing_after_the_next_invoice_closing_is_refused(client):
    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: outubro fecha 28/10
    assert (
        edit_days(client, card, 2, 9).status_code == 200
    )  # os dias novos valem de novembro, que fecha 02/11
    for day in ("2026-11-03", "2026-11-02"):  # uma compra de 02/11 entraria em outubro e em dezembro
        refused = put_dates(client, card, invoice_month="2026-10", closing_date=day)
        assert refused.status_code == 422
        assert refused.json()["errors"] == [{"field": "closing_date", "message": BEFORE_NEXT_NOV_2}]
    assert put_dates(client, card, invoice_month="2026-10", closing_date="2026-11-01").status_code == 200


def test_correcting_a_typed_closing_after_the_next_invoice_closing_is_refused(client):
    card = create_card(client, closing_day=28, due_day=5)
    assert put_dates(client, card, invoice_month="2026-10", closing_date="2026-10-27").status_code == 200
    assert (
        edit_days(client, card, 2, 9).status_code == 200
    )  # com outubro fechada, os dias novos valem de novembro
    refused = put_dates(client, card, invoice_month="2026-10", closing_date="2026-11-03")
    assert refused.status_code == 422
    assert refused.json()["errors"] == [{"field": "closing_date", "message": BEFORE_NEXT_NOV_2}]


def test_a_typed_closing_that_closed_the_invoice_can_be_corrected_until_it_is_due(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    card = create_card(client, closing_day=27, due_day=5)  # novembro aberta, fecha 27/11 e vence 05/12
    category = create_category(client)
    purchase = card_purchase(client, card, category, "2026-11-20", 4_000)
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-17").status_code == 200
    assert client.get("/api/cards").json()[0]["current_invoice"]["month"] == "2026-12"  # fechou na hora
    assert get_invoice(client, card, "2026-11")["can_edit_closing"] is True  # o digitado ainda se corrige
    reopened = preview(client, card, invoice_month="2026-11", closing_date="2026-11-27")
    assert (reopened["open_before"], reopened["open_after"]) == ("2026-12", "2026-11")
    assert [moved["id"] for moved in reopened["moved"]] == [purchase["id"]]
    listed = put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-27").json()
    assert (listed["current_invoice"]["month"], listed["current_invoice"]["total_cents"]) == (
        "2026-11",
        4_000,
    )
    assert listed["rule_learned"] is False
    [back] = get_invoice(client, card, "2026-11")["transactions"]
    assert (back["id"], back["payment_month"]) == (purchase["id"], "2026-12")


def test_the_typed_closing_of_the_closed_invoice_is_corrected_up_to_the_charge_day(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    card = create_card(
        client, closing_day=27, due_day=5
    )  # novembro vence sáb. 05/12, o banco cobra seg. 07/12
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-17").status_code == 200
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 7)
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-18").status_code == 200
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 8)
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-19").status_code == 422


def test_a_closing_typed_for_tomorrow_does_not_ask_to_close_the_invoice_now(client):
    card = create_card(client, closing_day=30, due_day=7)  # hoje 27/10: outubro fecha 30/10
    tomorrow = preview(client, card, invoice_month="2026-10", closing_date="2026-10-28")
    assert (tomorrow["open_before"], tomorrow["open_after"]) == ("2026-10", "2026-10")


def test_correcting_the_typed_closing_of_the_closed_invoice_earlier_lists_the_purchases(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 20)
    card = create_card(client, closing_day=27, due_day=5)
    category = create_category(client)
    card_purchase(client, card, category, "2026-11-17", 1_000)
    later = card_purchase(client, card, category, "2026-11-18", 2_000)
    assert put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-19").status_code == 200
    earlier = preview(client, card, invoice_month="2026-11", closing_date="2026-11-18")
    assert [(moved["id"], moved["to_month"]) for moved in earlier["moved"]] == [(later["id"], "2026-12")]


def test_a_closing_typed_before_today_moves_the_purchases_after_it(client):
    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: outubro aberta, fecha 28/10
    category = create_category(client)
    purchase = card_purchase(client, card, category, "2026-10-26", 3_000)
    moved = preview(client, card, invoice_month="2026-10", closing_date="2026-10-25")["moved"]
    assert [(item["id"], item["to_month"]) for item in moved] == [(purchase["id"], "2026-11")]


def test_the_predicted_closing_of_the_closed_invoice_stays_put(app, client):
    app.dependency_overrides[get_today] = lambda: date(2026, 12, 9)
    card = create_card(client, closing_day=1, due_day=14)  # dezembro fechou no dia previsto
    assert get_invoice(client, card, "2026-12")["can_edit_closing"] is False


def test_closing_typed_today_keeps_the_moved_purchase_in_the_limit(client):
    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: aberta outubro, fecha 28/10
    category = create_category(client)
    for day, cents in (("2026-10-27", 5_000), ("2026-10-26", 3_000)):
        create_transaction(
            client,
            category["id"],
            date=day,
            amount_cents=cents,
            payment_method="credit_card",
            card_id=card["id"],
        )
    listed = put_dates(client, card, invoice_month="2026-10", closing_date="2026-10-27").json()
    assert listed["used_cents"] == 8_000  # outubro fechada (3.000) + a aberta de novembro (5.000)


def test_the_closed_invoice_accepts_its_due_until_the_charge_day(app, client):
    card = create_card(client, closing_day=25, due_day=5)  # outubro vence qui. 05/11
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 5)
    assert get_invoice(client, card, "2026-10")["can_edit_due"] is True
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 6)
    assert get_invoice(client, card, "2026-10")["can_edit_due"] is False
    assert put_dates(client, card, invoice_month="2026-10", due_date="2026-11-06").status_code == 422


def test_a_printed_due_cannot_be_typed_over(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    nubank = create_card(client, name="Nubank", closing_day=3, due_day=12)
    assert upload(client, nubank["id"], nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])).status_code == 201
    assert get_invoice(client, nubank, "2027-03")["can_edit_due"] is False
    refused = put_dates(client, nubank, invoice_month="2027-03", due_date="2027-03-15")
    assert refused.status_code == 422
    assert "Esta data veio da fatura importada" in refused.text


def test_editing_only_the_name_keeps_the_learned_rule(client):
    card = create_card(client, closing_day=5, due_day=10)
    put_dates(client, card, invoice_month="2026-11", due_date="2026-11-12")
    body = {"name": "Outro nome", "limit_cents": 300_000, "closing_day": 5, "due_day": 10}
    assert client.put(f"/api/cards/{card['id']}", json=body).json()["rule"]["due_day"] == 12


def test_a_printed_due_teaches_over_a_typed_one(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 6)
    nubank = create_card(client, name="Nubank", closing_day=3, due_day=12)
    assert put_dates(client, nubank, invoice_month="2027-03", due_date="2027-03-15").status_code == 200
    assert (
        upload(client, nubank["id"], nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])).status_code == 201
    )  # vence 12/03
    assert (
        get_invoice(client, nubank, "2027-04")["due_date"] == "2027-04-12"
    )  # a impressa ensina, não a digitada (15)


def test_a_learned_rule_that_would_close_the_open_invoice_today_starts_next(db, client):

    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: aberta outubro, fecha 28/10
    row = db.get(CreditCard, card["id"])
    for month in (7, 8, 9):  # o banco fecha dia 27: a regra nova fecharia outubro hoje
        row.invoice_dates.append(
            InvoiceDate(
                user_id=row.user_id,
                card_id=row.id,
                invoice_month=date(2026, month, 1),
                field=DateField.CLOSING,
                source=DateSource.TYPED,
                day=date(2026, month, 27),
                applied=False,
                hit=False,
                teaches=True,
                recorded_on=TODAY,
            )
        )
    relearn(row, TODAY)
    db.commit()
    assert client.get("/api/cards").json()[0]["current_invoice"]["closing_date"] == "2026-10-28"
    assert get_invoice(client, card, "2026-11")["closing_date"] == "2026-11-27"


def test_editing_the_days_drops_a_rule_that_started_later(db, client):

    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10
    row = db.get(CreditCard, card["id"])
    for month in (7, 8, 9):  # regra aprendida "fecha dia 25" fica para novembro (outubro já teria fechado)
        row.invoice_dates.append(
            InvoiceDate(
                user_id=row.user_id,
                card_id=row.id,
                invoice_month=date(2026, month, 1),
                field=DateField.CLOSING,
                source=DateSource.TYPED,
                day=date(2026, month, 25),
                applied=False,
                hit=False,
                teaches=True,
                recorded_on=TODAY,
            )
        )
    relearn(row, TODAY)
    db.commit()
    body = {"name": "Nubank", "limit_cents": 300_000, "closing_day": 29, "due_day": 5}
    assert client.put(f"/api/cards/{card['id']}", json=body).status_code == 200  # vale de outubro em diante
    assert get_invoice(client, card, "2026-11")["closing_date"] == "2026-11-29"


def test_editing_the_days_stops_older_dates_from_teaching(client):
    card = create_card(client, closing_day=25, due_day=5)  # hoje 27/10: outubro fechou, vence 05/11
    assert put_dates(client, card, invoice_month="2026-10", due_date="2026-11-06").status_code == 200
    body = {"name": "Nubank", "limit_cents": 300_000, "closing_day": 25, "due_day": 8}
    assert client.put(f"/api/cards/{card['id']}", json=body).status_code == 200
    listed = put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-25").json()
    assert listed["rule_learned"] is False
    assert get_invoice(client, card, "2026-11")["due_date"] == "2026-12-08"


def test_the_new_rule_is_announced_only_while_it_starts_at_the_open_invoice(app, client):
    card = create_card(client, closing_day=28, due_day=5)  # hoje 27/10: aberta outubro, vence qui. 05/11
    assert (
        put_dates(client, card, invoice_month="2026-10", due_date="2026-11-06").json()["new_rule_hits"] == 1
    )
    app.dependency_overrides[get_today] = lambda: date(2026, 11, 10)  # aberta novembro: o anúncio sai
    assert client.get("/api/cards").json()[0]["new_rule_hits"] is None
    listed = put_dates(
        client, card, invoice_month="2026-11", due_date="2026-12-06"
    ).json()  # a mesma regra acerta
    assert listed["new_rule_hits"] is None  # nada de anunciar de novo uma regra que não mudou


def test_confirming_only_the_due_of_the_open_invoice_hides_the_reminder(client):
    card = create_card(client, closing_day=28, due_day=5)
    assert client.get("/api/cards").json()[0]["check_dates"] is True
    assert (
        put_dates(client, card, invoice_month="2026-10", due_date="2026-11-05").json()["check_dates"] is False
    )


def test_a_typed_closing_on_the_charge_day_is_refused(client):
    card = create_card(client, closing_day=5, due_day=12)  # hoje 27/10: aberta novembro, cobra qui. 12/11
    response = put_dates(client, card, invoice_month="2026-11", closing_date="2026-11-12")
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "closing_date"


def test_a_typed_due_on_the_closing_day_is_refused(client):
    card = create_card(client, closing_day=5, due_day=12)
    response = put_dates(client, card, invoice_month="2026-11", due_date="2026-11-05")
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "due_date"


def test_a_printed_due_imported_on_the_charge_day_still_counts(app, client):
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 11)  # dia da cobrança da fatura de março
    nubank = create_card(client, name="Nubank", closing_day=3, due_day=11)
    assert (
        upload(client, nubank["id"], nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO])).status_code == 201
    )  # vence 12/03
    march = get_invoice(client, nubank, "2027-03")
    assert (march["due_date"], march["due_source"]) == ("2027-03-12", "printed")


def test_editing_the_days_brings_the_reminder_back(db, client):

    card = create_card(client, closing_day=28, due_day=5)
    row = db.get(CreditCard, card["id"])
    for month in (7, 8, 9):  # três faturas conferidas que a regra acertou
        row.invoice_dates.append(
            InvoiceDate(
                user_id=row.user_id,
                card_id=row.id,
                invoice_month=date(2026, month, 1),
                field=DateField.CLOSING,
                source=DateSource.TYPED,
                day=date(2026, month, 28),
                applied=True,
                hit=True,
                teaches=True,
                recorded_on=TODAY,
            )
        )
    db.commit()
    assert client.get("/api/cards").json()[0]["check_dates"] is False
    body = {"name": card["name"], "limit_cents": card["limit_cents"], "closing_day": 27, "due_day": 5}
    assert client.put(f"/api/cards/{card['id']}", json=body).status_code == 200
    assert client.get("/api/cards").json()[0]["check_dates"] is True  # o aprendizado recomeçou


def test_printed_dates_out_of_order_are_kept_without_applying_or_teaching(app, client, db):
    """O período impresso acaba depois do vencimento (fechamento 31/03, vencimento 12/03).

    Não dá para saber qual das duas datas está errada, então nenhuma vale para a fatura nem ensina a regra.
    """
    app.dependency_overrides[get_today] = lambda: date(2027, 3, 1)  # março ainda não fechou
    card = create_card(client, name="Nubank", closing_day=3, due_day=12)
    pdf = nubank_invoice_pdf(SAMPLE_PEOPLE, [PAGO], period="03 FEV A 30 MAR", emission="02 MAR 2027")
    response = upload(client, card["id"], pdf)
    assert response.status_code == 201, response.text
    printed = db.scalars(select(InvoiceDate).where(InvoiceDate.import_id == response.json()["id"])).all()
    assert sorted((date.field, date.applied, date.teaches) for date in printed) == [
        (DateField.CLOSING, False, False),
        (DateField.DUE, False, False),
    ]
    march = client.get(f"/api/cards/{card['id']}/invoice", params={"month": "2027-03"}).json()
    assert (march["closing_date"], march["due_date"]) == ("2027-03-03", "2027-03-12")


def test_date_written_as_digits_is_refused(client):
    card = create_card(client)
    typed = client.put(
        f"/api/cards/{card['id']}/invoice-dates", json={"invoice_month": "2026-11", "due_date": "1795132800"}
    )
    month = client.get(f"/api/cards/{card['id']}/invoice-month", params={"day": "1795132800"})
    for response in (typed, month):
        assert response.status_code == 422, response.text
        assert response.json()["errors"][0]["message"] == "Data inválida. Use o formato AAAA-MM-DD."
