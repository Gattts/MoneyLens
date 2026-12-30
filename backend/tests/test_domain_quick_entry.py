import dataclasses
import datetime as dt

import pytest

from financeiro.domain import quick_entry
from financeiro.domain.enums import Kind, MatchType, PaymentMethod
from financeiro.domain.quick_entry import CardRef, Past, Reading, complete, read_phrase
from financeiro.domain.rules import RuleView
from financeiro.schemas import common

TODAY = dt.date(2026, 12, 29)  # uma terça
NUBANK, INTER, MERCADO_PAGO = CardRef(1, "Nubank"), CardRef(2, "Inter"), CardRef(3, "Mercado Pago")
CARDS = [NUBANK, INTER]
E, R = Kind.EXPENSE, Kind.INCOME
CREDIT, PIX, DEBIT = PaymentMethod.CREDIT_CARD, PaymentMethod.PIX, PaymentMethod.DEBIT


def day(month: int, number: int, year: int = 2026) -> dt.date:
    return dt.date(year, month, number)


def read(text: str, cards: list[CardRef] = CARDS) -> Reading:
    return read_phrase(text, TODAY, cards)


def test_limits_match_the_api():
    assert (quick_entry.MIN_DATE, quick_entry.MAX_DATE, quick_entry.MAX_AMOUNT_CENTS) == (
        common.MIN_DATE,
        common.MAX_DATE,
        common.MAX_AMOUNT_CENTS,
    )


# A tabela da spec 8.2, só o que vem da frase; pagamento None é "o padrão", que a Task 2 resolve.
@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("gastei 32 no almoço", Reading("Almoço", E, 3200, 1, TODAY, None, None)),
        ("uber 23,90 no pix", Reading("Uber", E, 2390, 1, TODAY, PIX, None)),
        ("R$ 45,50 ifood sexta", Reading("Ifood", E, 4550, 1, day(12, 25), None, None)),
        ("paguei 120 de luz ontem no débito", Reading("Luz", E, 12000, 1, day(12, 28), DEBIT, None)),
        ("tênis 300 em 3x no inter", Reading("Tênis", E, 30000, 3, TODAY, CREDIT, 2)),
        ("3x de 100 no nubank", Reading(None, E, 30000, 3, TODAY, CREDIT, 1)),
        ("mercado 1.234,56 dia 15", Reading("Mercado", E, 123456, 1, day(12, 15), None, None)),
        ("café 8 reais em dinheiro", Reading("Café", E, 800, 1, TODAY, PaymentMethod.CASH, None)),
        ("aluguel 2 mil no boleto", Reading("Aluguel", E, 200000, 1, TODAY, PaymentMethod.BANK_SLIP, None)),
        ("recebi 3.500 de salário", Reading("Salário", R, 350000, 1, TODAY, None, None)),
        ("recebi 200 no nubank", Reading("Nubank", R, 20000, 1, TODAY, None, None)),
        ("gastei 50 no crédito", Reading(None, E, 5000, 1, TODAY, CREDIT, None)),
        ("almoço", Reading("Almoço", E, None, 1, TODAY, None, None)),
        ("jantar 80 dia 31", Reading("Jantar", E, 8000, 1, day(10, 31), None, None)),
        ("presente 60 05/01", Reading("Presente", E, 6000, 1, day(1, 5), None, None)),
        ("gastei 2000000000 no teste", Reading("Teste", E, None, 1, TODAY, None, None)),
    ],
)
def test_reads_the_spec_examples(text, expected):
    assert read(text) == expected


@pytest.mark.parametrize(
    ("text", "cents"),
    [
        ("café 32", 3200),
        ("café 32,5", 3250),
        ("café 32,50", 3250),
        ("café 1.234,56", 123456),
        ("café 1234,56", 123456),
        ("café 32.50", 3250),
        ("café 1.200", 120000),
        ("café R$32", 3200),
        ("café R$ 32", 3200),
        ("café 1,5 mil", 150000),
        ("café 1 real", 100),
        ("café 10 contos", 1000),
        ("café 10 conto", 1000),
        ("café 0", None),
        ("café 0,00", None),
    ],
)
def test_amount_formats(text, cents):
    assert read(text).amount_cents == cents


@pytest.mark.parametrize(
    ("text", "description", "cents"),
    [
        ("2 cafés 15 reais", "2 cafés", 1500),  # com marca de valor, vale o marcado
        ("uber 15 20", "Uber 20", 1500),  # sem marca, o primeiro
    ],
)
def test_with_several_numbers_the_marked_one_wins_then_the_first(text, description, cents):
    assert (read(text).description, read(text).amount_cents) == (description, cents)


@pytest.mark.parametrize(
    ("text", "date", "description"),
    [
        ("almoço 30 dia 29", TODAY, "Almoço"),
        ("almoço 30 dia 30", day(11, 30), "Almoço"),
        ("almoço 30 terça", TODAY, "Almoço"),
        ("almoço 30 terça passada", day(12, 22), "Almoço"),  # decisão 2
        ("almoço 30 segunda-feira", day(12, 28), "Almoço"),
        ("almoço 30 sabado", day(12, 26), "Almoço"),
        ("almoço 30 domingo passado", day(12, 27), "Almoço"),
        ("almoço 30 amanhã", day(12, 30), "Almoço"),
        ("almoço 30 anteontem", day(12, 27), "Almoço"),
        ("almoço 30 29/12", TODAY, "Almoço"),
        ("almoço 30 30/12", day(12, 30, 2025), "Almoço"),
        ("almoço 30 29/02", day(2, 29, 2024), "Almoço"),
        ("almoço 30 05/01/2027", day(1, 5, 2027), "Almoço"),
        ("almoço 30 01/01/1999", TODAY, "Almoço 01/01/1999"),  # fora dos limites do app: fica no texto
        ("almoço 30 31/04", TODAY, "Almoço 31/04"),  # dia que não existe: fica no texto
        ("almoço 30 sexta feira", day(12, 25), "Almoço"),
        ("almoço 30 dia 15/12", day(12, 15), "Almoço"),
        ("almoço 30 dia 31/04", TODAY, "Almoço dia 31/04"),
        ("almoço 30 dia 40", TODAY, "Almoço dia 40"),  # dia que nenhum mês tem: fica no texto
    ],
)
def test_dates(text, date, description):
    assert (read(text).date, read(text).description) == (date, description)


@pytest.mark.parametrize(
    ("text", "installments", "method", "description"),
    [
        ("tv 900 3 vezes", 3, CREDIT, "Tv"),  # parcela sem forma vira crédito; com dois cartões, sem cartão
        ("tv 900 em 3 parcelas", 3, CREDIT, "Tv"),
        ("tv 900 parcelado em 3", 3, CREDIT, "Tv"),
        ("tv 900 em 3x no pix", 3, PIX, "Tv"),
        ("tv 900 em 3x no débito", 3, DEBIT, "Tv"),  # o card mostra o conflito (Task 4)
        ("tv 900 em 1x", 1, None, "Tv 1x"),
        ("tv 900 em 50x", 1, None, "Tv 50x"),
        ("vendi a bike 900 em 3x", 1, None, "Bike 3x"),  # na receita, a parcela fica no texto
    ],
)
def test_installments(text, installments, method, description):
    reading = read(text)
    assert (reading.installments, reading.payment_method, reading.card_id, reading.description) == (
        installments,
        method,
        None,
        description,
    )


def test_de_after_the_installments_without_a_number_keeps_the_total():
    reading = read("tv 900 em 3x de presente")
    assert (reading.amount_cents, reading.installments) == (90000, 3)


def test_credit_with_a_single_active_card_takes_it():
    assert read("tv 900 em 3x", [NUBANK]).card_id == 1
    assert read("gastei 50 no crédito", [NUBANK]).card_id == 1


@pytest.mark.parametrize(
    ("text", "method", "card", "description"),
    [
        ("mercado 50", None, None, "Mercado"),  # Review Focus 2
        ("mercado 50 no mercado pago", CREDIT, 3, "Mercado"),
        # "no mercado" é o lugar: a primeira palavra do nome só chama o cartão depois de "cartão"
        ("compras no mercado 50", None, None, "Compras no mercado"),
        ("gastei 50 no mercado", None, None, "Mercado"),
        ("uber 20 no cartão mercado", CREDIT, 3, "Uber"),
        ("tv 900 no cartão de crédito", CREDIT, None, "Tv"),  # dois cartões: o card pergunta qual
    ],
)
def test_card_names(text, method, card, description):
    reading = read(text, [MERCADO_PAGO, NUBANK])
    assert (reading.payment_method, reading.card_id, reading.description) == (method, card, description)


def test_a_place_named_like_the_start_of_a_card_is_not_the_card():
    cards = [CardRef(6, "Banco do Brasil"), NUBANK]
    reading = read("paguei 30 no banco", cards)
    assert (reading.payment_method, reading.card_id, reading.description) == (None, None, "Banco")
    assert read("paguei 30 no banco do brasil", cards).card_id == 6


def test_a_first_word_shared_by_two_cards_is_not_a_card():
    cards = [CardRef(4, "Itaú Black"), CardRef(5, "Itaú Click")]
    reading = read("uber 20 no cartão itau", cards)
    assert (reading.payment_method, reading.card_id, reading.description) == (CREDIT, None, "Uber itau")
    assert read("uber 20 no itau black", cards).card_id == 4


def test_the_longest_card_name_wins():
    # "Itaú", o mais antigo, vem antes na lista e é o começo de "Itaú Black": o nome inteiro vai no Black.
    cards = [CardRef(4, "Itaú"), CardRef(7, "Itaú Black")]
    reading = read("uber 20 no itau black", cards)
    assert (reading.payment_method, reading.card_id, reading.description) == (CREDIT, 7, "Uber")
    assert read("uber 20 no itau", cards).card_id == 4


def test_income_never_goes_on_credit():
    reading = read("recebi 200 no crédito")
    assert (reading.kind, reading.payment_method, reading.description) == (R, None, "Crédito")


def test_only_numbers():
    assert read("32") == Reading(None, E, 3200, 1, TODAY, None, None)
    assert read("15/12") == Reading(None, E, None, 1, day(12, 15), None, None)


def test_ignores_case_and_accents_and_keeps_the_spelling():
    assert read("PAGUEI 50 NO DÉBITO") == Reading(None, E, 5000, 1, TODAY, DEBIT, None)
    assert (read("cafe 8 no debito").description, read("cafe 8 no debito").payment_method) == ("Cafe", DEBIT)
    assert read("Café 8").description == "Café"


@pytest.mark.parametrize(
    ("text", "date", "description"),
    [
        ("almoço 30 semana passada", day(12, 22), "Almoço"),
        ("almoço 30 na semana passada", day(12, 22), "Almoço"),
        ("uber 20 mês passado", day(11, 29), "Uber"),
        ("uber 20 no mes passado", day(11, 29), "Uber"),
        ("almoço 30 dia 5 de novembro", day(11, 5), "Almoço"),
        ("almoço 30 5 de novembro", day(11, 5), "Almoço"),
        ("almoço 30 dia 30 de dezembro", day(12, 30, 2025), "Almoço"),  # o mais recente até hoje
        ("almoço 30 5 de Março", day(3, 5), "Almoço"),
        ("almoço 30 5 de novembro de 2025", day(11, 5, 2025), "Almoço"),
        ("almoço 30 29 de fevereiro", day(2, 29, 2024), "Almoço"),
        ("almoço 30 em novembro", day(11, 29), "Almoço"),  # o mesmo dia de hoje, no mês dito
        ("almoço 30 em dezembro", TODAY, "Almoço"),
        ("almoço 30 em fevereiro", day(2, 28), "Almoço"),  # fevereiro não tem 29 em 2026
        ("almoço 30 em novembro de 2025", day(11, 29, 2025), "Almoço"),
        ("aluguel de novembro 1500", TODAY, "Aluguel de novembro"),  # o mês sem "em" nem dia fica no texto
        ("almoço 30 31 de novembro", TODAY, "Almoço 31 de novembro"),  # dia que não existe: fica no texto
        ("semana de provas 200", TODAY, "Semana de provas"),  # "semana" sem "passada" não é dia
    ],
)
def test_month_names_and_the_last_week_or_month(text, date, description):
    assert (read(text).date, read(text).description) == (date, description)


@pytest.mark.parametrize(
    ("today", "text", "date"),
    [
        (
            dt.date(2026, 3, 31),
            "uber 20 mês passado",
            dt.date(2026, 2, 28),
        ),  # sem 31 em fevereiro, o último dia
        (dt.date(2026, 1, 15), "uber 20 mês passado", dt.date(2025, 12, 15)),
        (dt.date(2026, 3, 31), "uber 20 em fevereiro", dt.date(2026, 2, 28)),
        (dt.date(2026, 3, 31), "uber 20 em abril", dt.date(2025, 4, 30)),  # abril deste ano ainda não chegou
    ],
)
def test_the_last_month_and_a_named_month_keep_the_day_when_it_exists(today, text, date):
    assert read_phrase(text, today, CARDS).date == date


@pytest.mark.parametrize("text", ["almoço 30 em novembro de 0000", "almoço 30 5 de novembro de 0000"])
def test_year_0000_is_not_a_year(text):
    found = read(text)
    assert (found.date.month, found.amount_cents) == (11, 3000)


@pytest.mark.parametrize(
    ("text", "description"),
    [
        ("paguei 50 em dinheiro pro encanador", "Encanador"),
        ("100 pras crianças", "Crianças"),
        ("uber 25 ao aeroporto", "Uber aeroporto"),
        ("presente pros meninos 80", "Presente pros meninos"),  # no meio, fica
        ("macbook pro 12000", "Macbook pro"),  # sem palavra depois, não é ligação
        ("comprei um macbook pro 12000", "Macbook pro"),
        ("notebook 3000 pro", "Notebook pro"),  # sozinho no trecho, depois do valor: fica
        ("pro labore 3000", "Pro labore"),  # no começo da frase, fica
        ("recebi 3000 de pro labore", "Pro labore"),  # depois de outra ligação, fica
        ("ao vivo 50", "Ao vivo"),
        ("paguei pro encanador 50", "Encanador"),  # logo depois do verbo, sai
    ],
)
def test_pro_pros_pras_and_ao_connect_only_with_a_word_after(text, description):
    assert read(text).description == description


def test_dictation_punctuation_stays_out():  # Review Focus 1
    assert read("Gastei R$ 32,00 no almoço.") == Reading("Almoço", E, 3200, 1, TODAY, None, None)
    assert read("Uber, 23,90, no Pix!") == Reading("Uber", E, 2390, 1, TODAY, PIX, None)


def test_connectors_between_kept_words_stay():
    assert read("conta de luz 120 no débito").description == "Conta de luz"


def test_a_connector_left_before_the_value_goes_away():
    assert read("almoço de 32 reais").description == "Almoço"


def test_description_is_cut_at_120():
    description = read("a" * 130 + " 10").description
    assert description is not None
    assert len(description) == 120


# O complemento pelo histórico e pelas regras (spec 8.2: categoria e forma de pagamento padrão).
ACTIVE = {1, 2}
RULES = [RuleView(1, "ALMOCO", MatchType.CONTAINS, 20, E)]


def past(
    *,
    key: str = "ALMOCO",
    kind: Kind = E,
    category: int = 10,
    active: bool = True,
    method: PaymentMethod = CREDIT,
    card: int | None = 1,
) -> Past:
    return Past(key, kind, category, active, method, card)


def reading(**changes) -> Reading:
    return dataclasses.replace(Reading("Almoço", E, 3200, 1, TODAY, None, None), **changes)


def test_history_category_comes_before_the_rule():
    assert complete(reading(), [past(category=10)], [], RULES, ACTIVE).category_id == 10


def test_archived_category_in_history_is_skipped():
    history = [past(category=10, active=False), past(category=11)]
    assert complete(reading(), history, [], [], ACTIVE).category_id == 11


def test_rule_when_history_has_nothing():
    assert complete(reading(), [past(key="OUTRO")], [], RULES, ACTIVE).category_id == 20


def test_history_of_the_other_kind_does_not_count():
    assert complete(reading(), [past(kind=R)], [], [], ACTIVE).category_id is None


def test_no_description_no_category():
    assert complete(reading(description=None), [past()], [], RULES, ACTIVE).category_id is None


def test_payment_of_the_last_same_description():
    draft = complete(reading(), [past(method=PIX, card=None), past()], [], [], ACTIVE)
    assert (draft.payment_method, draft.card_id) == (PIX, None)


def test_last_same_description_with_an_archived_card_falls_to_the_most_used_pair():
    recent = [past(key="X", method=PIX, card=None)] * 2 + [past(key="Y")]
    draft = complete(reading(), [past(card=9)], recent, [], ACTIVE)
    assert (draft.payment_method, draft.card_id) == (PIX, None)


def test_most_used_pair_counts_method_and_card_together():
    recent = [past(card=1), past(card=2), past(card=2), past(method=PIX, card=None)]
    draft = complete(reading(description=None), [], recent, [], ACTIVE)
    assert (draft.payment_method, draft.card_id) == (CREDIT, 2)


def test_most_used_pair_skips_archived_cards():
    recent = [past(card=9)] * 3 + [past(method=DEBIT, card=None)]
    assert complete(reading(description=None), [], recent, [], ACTIVE).payment_method == DEBIT


def test_a_tie_goes_to_the_most_recent_pair():
    recent = [past(method=PIX, card=None), past(method=DEBIT, card=None)]
    assert complete(reading(description=None), [], recent, [], ACTIVE).payment_method == PIX


def test_income_never_defaults_to_credit():
    draft = complete(reading(kind=R), [past(kind=R)], [past(kind=R)] * 3, [], ACTIVE)
    assert (draft.payment_method, draft.card_id) == (PIX, None)


def test_without_anything_it_is_pix():
    draft = complete(reading(), [], [], [], ACTIVE)
    assert (draft.payment_method, draft.card_id, draft.category_id) == (PIX, None, None)


def test_the_phrase_payment_wins_over_history():
    assert complete(reading(payment_method=DEBIT), [past()], [past()], [], ACTIVE).payment_method == DEBIT


def test_credit_without_card_stays_without_card():
    draft = complete(reading(payment_method=CREDIT), [past()], [past()], [], ACTIVE)
    assert (draft.payment_method, draft.card_id) == (CREDIT, None)


def test_draft_keeps_what_the_phrase_said():
    phrase = Reading("Tênis", E, 30000, 3, dt.date(2026, 12, 20), CREDIT, 2)
    assert complete(phrase, [], [], [], ACTIVE) == quick_entry.Draft(
        "Tênis", E, 30000, 3, dt.date(2026, 12, 20), CREDIT, 2, None
    )
