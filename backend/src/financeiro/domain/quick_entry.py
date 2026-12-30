"""Leitura de uma frase de lançamento ("gastei 32 no almoço"), sem banco.

As comparações usam a forma dobrada (minúsculas e sem acentos), e a descrição guarda a grafia
original. A categoria e a forma de pagamento que a frase não diz vêm depois, do histórico da pessoa.
"""

import calendar
import datetime as dt
import re
import unicodedata
from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass

from financeiro.domain.enums import Kind, PaymentMethod
from financeiro.domain.merchants import merchant_key
from financeiro.domain.rules import RuleView, find_rule

# Os mesmos limites de schemas/common.py: o domínio não importa de schemas.
MIN_DATE = dt.date(2000, 1, 1)
MAX_DATE = dt.date(2100, 12, 31)
MAX_AMOUNT_CENTS = 100_000_000_000
MIN_INSTALLMENTS = 2
MAX_INSTALLMENTS = 48
MAX_DESCRIPTION = 120
CENTS_PER_REAL = 100
THOUSAND = 1000
DAYS_IN_WEEK = 7
MONTHS_IN_YEAR = 12
LEAP_LOOKBACK_YEARS = 8  # o 29/02 mais recente pode estar até 8 anos atrás (de 2096 a 2104)

EDGE_PUNCTUATION = ".,;:!?"
INCOME_VERBS = frozenset({"recebi", "ganhei", "entrou", "entraram", "caiu", "cairam", "vendi"})
EXPENSE_VERBS = frozenset({"gastei", "gasto", "paguei", "pago", "comprei"})
CONNECTORS = frozenset(
    {"no", "na", "em", "de", "do", "da", "com", "pra", "para", "por", "pelo", "pela", "o", "a", "um", "uma"}
)
# Ligam só no começo de um trecho depois de um pedaço lido, com outra palavra depois (veja o `_trim`).
LEADING_CONNECTORS = frozenset({"pro", "pros", "pras", "ao"})
CARD_WORD = "cartao"
CURRENCY_WORDS = frozenset({"reais", "real", "conto", "contos"})
INSTALLMENT_WORDS = frozenset({"vezes", "parcelas"})
SPREAD_WORDS = frozenset({"parcelado", "parcelada"})
PAST_WORDS = frozenset({"passada", "passado"})
PAYMENT_WORDS: dict[str, PaymentMethod] = {
    "pix": PaymentMethod.PIX,
    "debito": PaymentMethod.DEBIT,
    "dinheiro": PaymentMethod.CASH,
    "especie": PaymentMethod.CASH,
    "boleto": PaymentMethod.BANK_SLIP,
    "transferencia": PaymentMethod.TRANSFER,
    "ted": PaymentMethod.TRANSFER,
    "doc": PaymentMethod.TRANSFER,
    "credito": PaymentMethod.CREDIT_CARD,
    "cartao": PaymentMethod.CREDIT_CARD,
}
RELATIVE_DAYS: dict[str, int] = {"hoje": 0, "ontem": -1, "anteontem": -2, "amanha": 1}
MONTHS: dict[str, int] = {
    "janeiro": 1,
    "fevereiro": 2,
    "marco": 3,
    "abril": 4,
    "maio": 5,
    "junho": 6,
    "julho": 7,
    "agosto": 8,
    "setembro": 9,
    "outubro": 10,
    "novembro": 11,
    "dezembro": 12,
}
WEEKDAYS: dict[str, int] = {
    "segunda": 0,
    "terca": 1,
    "quarta": 2,
    "quinta": 3,
    "sexta": 4,
    "sabado": 5,
    "domingo": 6,
}

THOUSANDS = re.compile(r"([0-9]{1,3}(?:\.[0-9]{3})+)(?:,([0-9]{1,2}))?")
PLAIN = re.compile(r"([0-9]+)(?:,([0-9]{1,2}))?")
DOT_DECIMAL = re.compile(r"([0-9]+)\.([0-9]{2})")
TIMES = re.compile(r"([0-9]{1,2})x")
SMALL_NUMBER = re.compile(r"[0-9]{1,2}")
DAY_MONTH = re.compile(r"([0-9]{1,2})/([0-9]{1,2})(?:/([0-9]{4}))?")
YEAR = re.compile(r"[0-9]{4}")


@dataclass(frozen=True)
class CardRef:
    id: int
    name: str


@dataclass(frozen=True)
class Reading:
    description: str | None
    kind: Kind
    amount_cents: int | None
    installments: int  # 1 sem parcelas
    date: dt.date
    payment_method: PaymentMethod | None  # None: a frase não diz
    card_id: int | None  # só no crédito


@dataclass(frozen=True)
class Past:
    """Um lançamento antigo da pessoa; as listas vêm do mais recente para o mais antigo."""

    key: str  # merchant_key da descrição
    kind: Kind
    category_id: int
    category_active: bool
    payment_method: PaymentMethod
    card_id: int | None


@dataclass(frozen=True)
class Draft:
    """O lançamento que a frase descreve, completado pelo histórico; a forma de pagamento sempre vem."""

    description: str | None
    kind: Kind
    amount_cents: int | None
    installments: int
    date: dt.date
    payment_method: PaymentMethod
    card_id: int | None
    category_id: int | None


@dataclass(frozen=True)
class _Amount:
    cents: int | None  # None: zero ou acima do limite
    marked: bool  # com "R$" antes ou "reais", "real", "conto" ou "contos" depois
    indices: tuple[int, ...]


type _Found = tuple[dt.date, list[int]]
type _Count = tuple[int, list[int]]


def fold(word: str) -> str:
    """Minúsculas e sem acentos: a forma de comparar."""
    decomposed = unicodedata.normalize("NFKD", word.casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def _split(text: str) -> list[str]:
    """As palavras, sem a pontuação das pontas: "almoço." vira "almoço", e a vírgula de "32,50" fica."""
    return [word for word in (part.strip(EDGE_PUNCTUATION) for part in text.split()) if word]


def _name_words(card: CardRef) -> list[str]:
    return [fold(word) for word in _split(card.name)]


class _Phrase:
    """As palavras da frase, a forma dobrada de cada uma e quais já viraram um pedaço lido."""

    def __init__(self, text: str) -> None:
        self.raw = _split(text)
        self.folded = [fold(word) for word in self.raw]
        self.used = [False] * len(self.raw)

    def word(self, index: int) -> str:
        """A forma dobrada de uma palavra ainda livre; "" fora da frase ou já usada."""
        if 0 <= index < len(self.raw) and not self.used[index]:
            return self.folded[index]
        return ""

    def take(self, indices: Iterable[int]) -> None:
        for index in indices:
            self.used[index] = True


def read_phrase(text: str, today: dt.date, cards: Sequence[CardRef]) -> Reading:
    """Lê a frase na ordem tipo, dia, parcelas, valor e pagamento; `cards` traz só os cartões ativos."""
    phrase = _Phrase(text)
    kind = _read_kind(phrase, _card_name_indices(phrase, cards))
    date = _read_date(phrase, today)
    installments, each = (1, None) if kind is Kind.INCOME else _read_installments(phrase)
    amount_cents = each.cents if each is not None else _read_amount(phrase)
    method, card_id = _read_payment(phrase, kind, cards)
    if installments > 1 and method is None:
        method = PaymentMethod.CREDIT_CARD  # "em 3x", quase sempre, é cartão
    if method is PaymentMethod.CREDIT_CARD and card_id is None and len(cards) == 1:
        card_id = cards[0].id
    return Reading(_description(phrase), kind, amount_cents, installments, date, method, card_id)


def _card_name_indices(phrase: _Phrase, cards: Sequence[CardRef]) -> set[int]:
    """As palavras que formam o nome inteiro de um cartão: o "pago" de "Mercado Pago" não sai como verbo."""
    indices: set[int] = set()
    for card in cards:
        name = _name_words(card)
        for start in range(len(phrase.folded) - len(name) + 1):
            if name and phrase.folded[start : start + len(name)] == name:
                indices.update(range(start, start + len(name)))
    return indices


def _read_kind(phrase: _Phrase, card_words: set[int]) -> Kind:
    """Receita com "recebi", "ganhei", "entrou", "caiu", "vendi"...; os verbos de lançamento saem da frase."""
    verbs = [
        index
        for index, word in enumerate(phrase.folded)
        if (word in INCOME_VERBS or word in EXPENSE_VERBS) and index not in card_words
    ]
    phrase.take(verbs)
    return Kind.INCOME if any(phrase.folded[index] in INCOME_VERBS for index in verbs) else Kind.EXPENSE


def _read_date(phrase: _Phrase, today: dt.date) -> dt.date:
    """A primeira forma de dia que dá uma data existente dentro dos limites do app; sem nenhuma, hoje."""
    for index in range(len(phrase.raw)):
        for form in (
            _relative_day,
            _last_week_or_month,
            _weekday,
            _day_number,
            _day_of_month,
            _in_month,
            _day_month,
        ):
            found = form(phrase, index, today)
            if found is not None and MIN_DATE <= found[0] <= MAX_DATE:
                phrase.take(found[1])
                return found[0]
    return today


def _relative_day(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    offset = RELATIVE_DAYS.get(phrase.word(index))
    return None if offset is None else (today + dt.timedelta(days=offset), [index])


def _last_week_or_month(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "semana passada" é 7 dias atrás; "mês passado", o mesmo dia no mês anterior (ou o último dia dele)."""
    span = phrase.word(index)
    if span not in {"semana", "mes"} or phrase.word(index + 1) not in PAST_WORDS:
        return None
    if span == "semana":
        return today - dt.timedelta(days=DAYS_IN_WEEK), [index, index + 1]
    year, month = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, MONTHS_IN_YEAR)
    return _clamped(year, month, today.day), [index, index + 1]


def _weekday(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "sexta", "sexta-feira" ou "sexta feira": o dia mais recente até hoje, que pode ser hoje.

    Com "passada" ou "passado", nunca é hoje: "terça passada" dito numa terça é a da semana anterior.
    """
    name, _, suffix = phrase.word(index).partition("-")
    if name not in WEEKDAYS or suffix not in {"", "feira"}:
        return None
    indices = [index]
    if not suffix and phrase.word(index + 1) == "feira":
        indices.append(index + 1)
    past = phrase.word(indices[-1] + 1) in PAST_WORDS
    if past:
        indices.append(indices[-1] + 1)
    back = (today.weekday() - WEEKDAYS[name]) % DAYS_IN_WEEK
    if past and back == 0:
        back = DAYS_IN_WEEK
    return today - dt.timedelta(days=back), indices


def _day_number(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "dia 15" (o dia 15 mais recente até hoje), "dia 15 de dezembro" e "dia 15/12"."""
    if phrase.word(index) != "dia":
        return None
    named = _day_of_month(phrase, index + 1, today)
    if named is not None:
        return named[0], [index, *named[1]]
    following = phrase.word(index + 1)
    if SMALL_NUMBER.fullmatch(following):
        found = _recent_day(today, int(following))
        return None if found is None else (found, [index, index + 1])
    day_month = _day_month(phrase, index + 1, today)
    return None if day_month is None else (day_month[0], [index, *day_month[1]])


def _recent_day(today: dt.date, number: int) -> dt.date | None:
    """O dia N mais recente até hoje, pulando os meses que não têm esse dia."""
    year, month = today.year, today.month
    for _ in range(MONTHS_IN_YEAR):
        found = _safe_date(year, month, number)
        if found is not None and found <= today:
            return found
        year, month = (year, month - 1) if month > 1 else (year - 1, MONTHS_IN_YEAR)
    return None


def _day_of_month(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "5 de novembro": a data mais recente até hoje com esse dia e mês; com "de 2025" depois, nesse ano."""
    number, month = phrase.word(index), MONTHS.get(phrase.word(index + 2))
    if not SMALL_NUMBER.fullmatch(number) or phrase.word(index + 1) != "de" or month is None:
        return None
    indices = [index, index + 1, index + 2]
    year = _year_after(phrase, index + 3)
    if year is not None:
        found = _safe_date(year, month, int(number))
        return None if found is None else (found, [*indices, index + 3, index + 4])
    found = _recent_date(today, month, int(number))
    return None if found is None else (found, indices)


def _in_month(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "em novembro": o mesmo dia de hoje (ou o último do mês) no novembro mais recente até hoje.

    Com "de 2025" depois, no novembro desse ano. O mês sozinho ("aluguel de novembro") não é dia: fica
    no texto.
    """
    month = MONTHS.get(phrase.word(index + 1))
    if phrase.word(index) != "em" or month is None:
        return None
    indices = [index, index + 1]
    year = _year_after(phrase, index + 2)
    if year is None:
        year = today.year if month <= today.month else today.year - 1
    else:
        indices += [index + 2, index + 3]
    return _clamped(year, month, today.day), indices


def _year_after(phrase: _Phrase, index: int) -> int | None:
    """O ano de "de 2025", a partir de `index`. "0000" não é ano: fica no texto."""
    following = phrase.word(index + 1)
    if phrase.word(index) != "de" or not YEAR.fullmatch(following) or int(following) < dt.MINYEAR:
        return None
    return int(following)


def _day_month(phrase: _Phrase, index: int, today: dt.date) -> _Found | None:
    """ "15/12" é a data mais recente até hoje com esse dia e mês; "15/12/2026" vale como está."""
    match = DAY_MONTH.fullmatch(phrase.word(index))
    if match is None:
        return None
    day, month = int(match[1]), int(match[2])
    if match[3] is not None:
        found = _safe_date(int(match[3]), month, day)
        return None if found is None else (found, [index])
    found = _recent_date(today, month, day)
    return None if found is None else (found, [index])


def _recent_date(today: dt.date, month: int, day: int) -> dt.date | None:
    """A data mais recente até hoje com esse dia e mês; o 29/02 pode estar anos atrás."""
    for year in range(today.year, today.year - LEAP_LOOKBACK_YEARS - 1, -1):
        found = _safe_date(year, month, day)
        if found is not None and found <= today:
            return found
    return None


def _clamped(year: int, month: int, day: int) -> dt.date:
    """O dia no mês; sem esse dia no mês (31 em abril), o último dele."""
    return dt.date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _safe_date(year: int, month: int, day: int) -> dt.date | None:
    try:
        return dt.date(year, month, day)
    except ValueError:
        return None


def _read_installments(phrase: _Phrase) -> tuple[int, _Amount | None]:
    """As parcelas, de 2 a 48, e o total quando a frase diz o valor de cada uma ("3x de 100")."""
    for index in range(len(phrase.raw)):
        found = _installments_at(phrase, index)
        if found is not None and MIN_INSTALLMENTS <= found[0] <= MAX_INSTALLMENTS:
            count, indices = found
            phrase.take(indices)
            return count, _each_installment(phrase, indices[-1] + 1, count)
    return 1, None


def _installments_at(phrase: _Phrase, index: int) -> _Count | None:
    """ "em 3x", "em 3 parcelas" e "parcelado em 3", além das formas de `_count_at`."""
    word = phrase.word(index)
    if word in SPREAD_WORDS:
        after = index + 2 if phrase.word(index + 1) == "em" else index + 1
        bare = phrase.word(after)
        found = _count_at(phrase, after) or ((int(bare), [after]) if SMALL_NUMBER.fullmatch(bare) else None)
        return None if found is None else (found[0], [*range(index, after), *found[1]])
    if word == "em":
        found = _count_at(phrase, index + 1)
        return None if found is None else (found[0], [index, *found[1]])
    return _count_at(phrase, index)


def _count_at(phrase: _Phrase, index: int) -> _Count | None:
    """ "3x", "3 vezes" e "3 parcelas"."""
    word = phrase.word(index)
    times = TIMES.fullmatch(word)
    if times:
        return int(times[1]), [index]
    if SMALL_NUMBER.fullmatch(word) and phrase.word(index + 1) in INSTALLMENT_WORDS:
        return int(word), [index, index + 1]
    return None


def _each_installment(phrase: _Phrase, index: int, count: int) -> _Amount | None:
    """ "de 100" logo depois das parcelas é o valor de cada uma, e o total é ele vezes as parcelas."""
    if phrase.word(index) != "de":
        return None
    each = _amount_at(phrase, index + 1)
    if each is None:
        return None
    phrase.take([index, *each.indices])
    total = None if each.cents is None else _bounded(each.cents * count)
    return _Amount(total, marked=True, indices=(index, *each.indices))


def _read_amount(phrase: _Phrase) -> int | None:
    """O primeiro valor marcado ("R$ 32", "32 reais"); sem marca, o primeiro número."""
    found = [amount for index in range(len(phrase.raw)) if (amount := _amount_at(phrase, index))]
    chosen = next((amount for amount in found if amount.marked), found[0] if found else None)
    if chosen is None:
        return None
    phrase.take(chosen.indices)  # zero ou acima do limite: o número sai do texto do mesmo jeito
    return chosen.cents


def _amount_at(phrase: _Phrase, index: int) -> _Amount | None:
    """Um valor que começa nesta palavra: "32", "R$ 32", "R$32", "2 mil", "8 reais"."""
    word = phrase.word(index)
    marked = word.startswith("r$")
    indices = [index]
    number = word[2:] if marked else word
    if marked and not number:  # "R$" separado do número
        number = phrase.word(index + 1)
        indices.append(index + 1)
    cents = _cents(number)
    if cents is None:
        return None
    if phrase.word(indices[-1] + 1) == "mil":
        cents *= THOUSAND
        indices.append(indices[-1] + 1)
    if phrase.word(indices[-1] + 1) in CURRENCY_WORDS:
        marked = True
        indices.append(indices[-1] + 1)
    return _Amount(_bounded(cents), marked, tuple(indices))


def _cents(number: str) -> int | None:
    """ "1.234,56", "1234,56", "32,5" (que é 32,50), "32.50" e "1.200" (que é mil e duzentos)."""
    for pattern in (THOUSANDS, PLAIN, DOT_DECIMAL):
        match = pattern.fullmatch(number)
        if match:
            fraction = (match[2] or "").ljust(2, "0")
            return int(match[1].replace(".", "")) * CENTS_PER_REAL + int(fraction)
    return None


def _bounded(cents: int) -> int | None:
    return cents if 0 < cents <= MAX_AMOUNT_CENTS else None


def _read_payment(
    phrase: _Phrase, kind: Kind, cards: Sequence[CardRef]
) -> tuple[PaymentMethod | None, int | None]:
    """A forma escrita e, no crédito ou sem forma, um cartão pelo nome. Na receita, nunca o crédito."""
    method = _read_payment_word(phrase, kind)
    if kind is Kind.INCOME or method not in {None, PaymentMethod.CREDIT_CARD}:
        return method, None
    card_id = _read_card(phrase, cards)
    if card_id is None:
        return method, None
    return PaymentMethod.CREDIT_CARD, card_id


def _read_payment_word(phrase: _Phrase, kind: Kind) -> PaymentMethod | None:
    """A primeira forma escrita; as palavras da mesma forma saem juntas ("cartão de crédito").

    Na receita, "crédito" e "cartão" ficam no texto.
    """
    method: PaymentMethod | None = None
    for index in range(len(phrase.raw)):
        found = PAYMENT_WORDS.get(phrase.word(index))
        if found is None or (kind is Kind.INCOME and found is PaymentMethod.CREDIT_CARD):
            continue
        method = method or found
        if found is method:
            phrase.take([index])
    return method


def _read_card(phrase: _Phrase, cards: Sequence[CardRef]) -> int | None:
    """O nome inteiro de um cartão, em palavras seguidas e em qualquer lugar da frase.

    Senão, a primeira palavra do nome logo depois de "cartão", quando só um cartão começa com ela. Depois de
    "no" ou "na", ela é um lugar: "compras no mercado" não vai no crédito do cartão "Mercado Pago" sem a
    pessoa ver (o cartão trocado em silêncio da spec 4); sem cartão, vale a forma padrão do histórico.
    """
    names = sorted(((card, _name_words(card)) for card in cards), key=lambda pair: -len(pair[1]))
    for start in range(len(phrase.raw)):
        for card, name in names:
            if name and all(phrase.word(start + offset) == part for offset, part in enumerate(name)):
                phrase.take(range(start, start + len(name)))
                return card.id
    for index in range(1, len(phrase.raw)):
        starting = [card for card, name in names if name[:1] == [phrase.word(index)]]
        if phrase.folded[index - 1] == CARD_WORD and len(starting) == 1:
            phrase.take([index])
            return starting[0].id
    return None


def _description(phrase: _Phrase) -> str | None:
    """O que sobra, trecho por trecho entre os pedaços lidos, sem as palavras de ligação nas pontas.

    A primeira letra vai para maiúscula e o resto fica como foi escrito.
    """
    stretches: list[list[int]] = [[]]
    for index, used in enumerate(phrase.used):
        if used:
            stretches.append([])
        else:
            stretches[-1].append(index)
    text = " ".join(phrase.raw[index] for stretch in stretches for index in _trim(phrase, stretch))
    if not text:
        return None
    return (text[0].upper() + text[1:])[:MAX_DESCRIPTION].rstrip()


def _trim(phrase: _Phrase, stretch: list[int]) -> list[int]:
    start, end = 0, len(stretch)
    # "pro", "pros", "pras" e "ao" só saem como a primeira palavra de um trecho que vem depois de um pedaço
    # lido e tem outra palavra depois: sai o de "50 pro encanador"; ficam os de "pro labore 3000", "de pro
    # labore" e "Macbook pro".
    if end > 1 and stretch[0] > 0 and phrase.folded[stretch[0]] in LEADING_CONNECTORS:
        start = 1
    while start < end and phrase.folded[stretch[start]] in CONNECTORS:
        start += 1
    while end > start and phrase.folded[stretch[end - 1]] in CONNECTORS:
        end -= 1
    return stretch[start:end]


def complete(
    reading: Reading,
    history: Sequence[Past],
    recent: Sequence[Past],
    rules: Sequence[RuleView],
    active_card_ids: Collection[int],
) -> Draft:
    """Completa a categoria e, quando a frase não diz, a forma de pagamento.

    `history` são os lançamentos mais recentes da pessoa, e `recent`, os do tipo lido. Os dois vêm do mais
    recente para o mais antigo, só até hoje. A forma de pagamento dita na frase fica como veio, inclusive o
    crédito sem cartão, que o "Entendi assim" pergunta.
    """
    key = merchant_key(reading.description) if reading.description else None
    same = [past for past in history if past.key == key and past.kind is reading.kind] if key else []
    method, card_id = reading.payment_method, reading.card_id
    if method is None:
        method, card_id = _default_payment(reading.kind, same[:1], recent, active_card_ids)
    return Draft(
        reading.description,
        reading.kind,
        reading.amount_cents,
        reading.installments,
        reading.date,
        method,
        card_id,
        _category(key, reading.kind, same, rules),
    )


def _category(key: str | None, kind: Kind, same: Sequence[Past], rules: Sequence[RuleView]) -> int | None:
    """A do lançamento mais recente com a mesma descrição, pulando as arquivadas; senão, a regra."""
    if key is None:
        return None
    for past in same:
        if past.category_active:
            return past.category_id
    rule = find_rule(key, rules, kind)
    return None if rule is None else rule.category_id


def _default_payment(
    kind: Kind, last_same: Sequence[Past], recent: Sequence[Past], active_card_ids: Collection[int]
) -> tuple[PaymentMethod, int | None]:
    """A dupla do último lançamento com a mesma descrição; senão, a mais usada; senão, Pix.

    Uma dupla vale quando não é crédito ou quando o cartão está ativo; na receita, nunca é crédito.
    """

    def valid(past: Past) -> bool:
        if past.payment_method is not PaymentMethod.CREDIT_CARD:
            return True
        return kind is Kind.EXPENSE and past.card_id in active_card_ids

    for past in last_same:
        if valid(past):
            return past.payment_method, past.card_id
    counts = Counter(
        (past.payment_method, past.card_id) for past in recent if past.kind is kind and valid(past)
    )
    if not counts:
        return PaymentMethod.PIX, None
    return max(counts, key=counts.__getitem__)  # no empate, o max fica com a primeira: a mais recente
