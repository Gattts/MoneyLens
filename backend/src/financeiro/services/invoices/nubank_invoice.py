"""Leitor da fatura do cartão Nubank, a partir do texto extraído do PDF no modo layout.

Os lançamentos começam no título "TRANSAÇÕES DE DD MMM A DD MMM" e vêm em blocos: um por pessoa (o subtotal
impresso arredonda diferente da soma e não é usado) e o bloco "Pagamentos". As linhas não trazem o ano: vale o
que deixa a data mais recente sem passar da data de emissão (nas parcelas, veja `_Transactions._date`). O
resumo da fatura confere a leitura: a soma das linhas fora do bloco de pagamentos (créditos subtraindo)
precisa dar o total a pagar menos a fatura anterior mais o pagamento recebido, e a soma dos pagamentos, o
total do bloco. Se algo não conferir, nada é importado.
"""

import datetime as dt
import re
from contextlib import suppress
from dataclasses import dataclass, field

from financeiro.domain.invoices import CardSection, ParsedInvoice, ParsedLine
from financeiro.domain.months import add_months, clamp_day
from financeiro.errors import AppError, invalid
from financeiro.schemas.common import MAX_DATE, MIN_DATE
from financeiro.services.invoices.text import SHORT_MONTHS, VALUE, brl, cents

BANK = "nubank"
MONEY = rf"(?P<sign>[−-])?R\$ (?P<value>{VALUE})"
TITLE_RE = re.compile(
    r"^\s*TRANSAÇÕES\s+DE (?P<day>\d{2}) (?P<month>[A-Z]{3}) A (?P<end_day>\d{2}) (?P<end_month>[A-Z]{3})\s*$"
)
DATED_RE = re.compile(r"^\s*\d{2} [A-Z]{3}\b")
# a descrição começa e termina num caractere visível e os separadores não devolvem espaços (como no Inter):
# sem isso, uma linha com um bloco de espaços que não casa faz a regex tentar cada repartição dele.
LINE_RE = re.compile(
    rf"^\s*(?P<day>\d{{2}}) (?P<month>[A-Z]{{3}})\s{{2,}}+(?:•••• \d{{4}}\s{{2,}}+)?"
    rf"(?P<desc>\S(?:.*\S)?)\s{{2,}}+{MONEY}\s*$"
)
HEADER_RE = re.compile(rf"^\s*(?P<label>\S(?:.*\S)?)\s{{2,}}+{MONEY}\s*$")
SUMMARY_RE = re.compile(
    rf"^\s*(?P<label>Fatura anterior|Pagamento recebido|Total a pagar)\s{{2,}}{MONEY}\s*$"
)
DUE_RE = re.compile(r"Data de vencimento: (\d{2}) ([A-Z]{3}) (\d{4})")
EMISSION_RE = re.compile(r"EMISSÃO E ENVIO (\d{2}) ([A-Z]{3}) (\d{4})")
IGNORED_STARTS = ("USD ", "Conversão:")
MIN_PARCELS = 2
PARCEL_SLACK_MONTHS = 2  # a parcela k pode ter sido cobrada até 2 meses antes do período (lançada com atraso)
# o (?<!\s) faz a busca começar só no início de um bloco de espaços, e não de novo dentro dele
INSTALLMENT_RE = re.compile(
    r"(?<!\s)(?:\s+-)?\s+Parcela (?P<number>\d{1,2})/(?P<total>\d{1,2})\s*$", re.IGNORECASE
)
PAYMENTS = "Pagamentos"
REFUND_PREFIX = "estorno de "
PAYMENT_PREFIX = "pagamento"
SUMMARY_START, SUMMARY_END = "RESUMO DA FATURA ATUAL", "PRÓXIMAS FATURAS"
NO_DUE_DATE = "Não encontrei a data de vencimento da fatura."
NO_EMISSION = "Não encontrei a data de emissão da fatura."
NO_TOTAL = "Não encontrei o total a pagar no resumo da fatura."


def is_nubank_invoice(text: str) -> bool:
    folded = text.casefold()
    return (
        "nu pagamentos" in folded
        and "resumo da fatura atual" in folded
        and any(TITLE_RE.match(line) for line in text.splitlines())
    )


def parse_nubank_invoice(text: str) -> ParsedInvoice:
    due = _full_date(DUE_RE, text, NO_DUE_DATE)
    emission = _full_date(EMISSION_RE, text, NO_EMISSION)
    if not MIN_DATE <= emission <= MAX_DATE:  # o ano de cada linha sai da emissão
        raise invalid("file", "A fatura traz uma data de emissão fora de 2000 a 2100.")
    reader: _Transactions | None = None
    closing: dt.date | None = None
    for number, line in enumerate(text.splitlines(), start=1):
        if title := TITLE_RE.match(line):
            if reader is None:
                start, closing = _period(number, title, emission)
                reader = _Transactions(emission, start)
        elif reader is not None:
            reader.feed(number, line)
    if reader is None or not reader.lines:
        raise invalid("file", "Não encontrei lançamentos nesta fatura.")
    total = _check(text, reader)
    return ParsedInvoice(
        bank=BANK,
        due_date=due,
        cards=[CardSection(final="", total_cents=total, lines=reader.lines)],
        closing_date=closing,
    )


def _full_date(pattern: re.Pattern[str], text: str, message: str) -> dt.date:
    match = pattern.search(text)
    try:
        if match is None:
            raise ValueError
        day, month, year = match.groups()
        return dt.date(int(year), SHORT_MONTHS[month], int(day))
    except (KeyError, ValueError) as error:
        raise invalid("file", message) from error


def _period(number: int, title: re.Match[str], emission: dt.date) -> tuple[dt.date, dt.date]:
    """O primeiro dia do período e o fechamento, pelo título "TRANSAÇÕES DE DD MMM A DD MMM".

    O fechamento é o dia seguinte ao fim do período, como o "Dia do fechamento" do app do Nubank. O fim pode
    passar da emissão: aí ele é do ano do início.
    """
    try:
        start = _dated(int(title["day"]), SHORT_MONTHS[title["month"]], emission)
        end = _dated(int(title["end_day"]), SHORT_MONTHS[title["end_month"]], emission)
        if end < start:
            end = end.replace(year=end.year + 1)
        closing = end + dt.timedelta(days=1)
    except (KeyError, ValueError, OverflowError) as error:
        raise _not_understood(number) from error
    return start, closing


def _shift(day: dt.date, months: int) -> dt.date:
    return clamp_day(add_months(day, months), day.day)


def _purchase(day: int, month: int, back: int, emission: dt.date) -> dt.date:
    """A data da compra cuja parcela `back` meses depois é a mais recente sem passar da emissão."""
    for year in range(emission.year, emission.year - back // 12 - 2, -1):
        with suppress(ValueError):  # 29/02 fora de ano bissexto: tenta o ano anterior
            bought = dt.date(year, month, day)
            if _shift(bought, back) <= emission:
                return bought
    raise ValueError


def _dated(day: int, month: int, emission: dt.date) -> dt.date:
    """O ano que deixa a data mais recente sem passar da emissão."""
    year = emission.year if (month, day) <= (emission.month, emission.day) else emission.year - 1
    return dt.date(year, month, day)


def _signed(match: re.Match[str]) -> int:
    amount = cents(match["value"])
    return -amount if match["sign"] else amount


@dataclass
class _Transactions:
    emission: dt.date
    period_start: dt.date
    lines: list[ParsedLine] = field(default_factory=list)
    in_payments: bool = False
    payments_total: int = 0  # soma dos cabeçalhos "Pagamentos" impressos
    parcels: dict[tuple[str, str, int, int], int] = field(default_factory=dict)  # compra parcelada -> k lido

    def feed(self, number: int, line: str) -> None:
        stripped = line.strip()
        if not stripped or stripped.startswith(IGNORED_STARTS):
            return
        if DATED_RE.match(line):
            self.lines.append(self._parsed(number, line))
        elif header := HEADER_RE.match(line):
            self.in_payments = header["label"] == PAYMENTS
            if self.in_payments:
                self.payments_total += abs(_signed(header))

    def _parsed(self, number: int, line: str) -> ParsedLine:
        match = LINE_RE.match(line)
        try:
            if match is None:
                raise ValueError
            is_credit = match["sign"] is not None
            amount = cents(match["value"])
            description, installment = _installment(match["desc"].strip())
            if self.in_payments and not (is_credit and description.casefold().startswith(PAYMENT_PREFIX)):
                raise ValueError  # no bloco de pagamentos só cabe "Pagamento…" com sinal de menos
            if installment is not None:
                self._claim(f"{match['day']} {match['month']}", description, amount, installment)
            date = self._date(int(match["day"]), SHORT_MONTHS[match["month"]], installment)
        except (KeyError, ValueError) as error:
            raise _not_understood(number) from error
        if is_credit and not self.in_payments and description.casefold().startswith(REFUND_PREFIX):
            description = description[len(REFUND_PREFIX) :].strip()
        return ParsedLine(
            position=len(self.lines) + 1,
            date=date,
            description=description,
            amount_cents=amount,
            is_credit=is_credit,
            installment_number=installment[0] if installment else None,
            installment_total=installment[1] if installment else None,
            is_payment=self.in_payments,
        )

    def _claim(self, printed: str, description: str, amount: int, installment: tuple[int, int]) -> None:
        """A mesma compra (data impressa, nome, valor e N) com outra parcela nesta fatura é ValueError.

        É a antecipação de parcelas, que ainda não sabemos ler: cada parcela viraria uma compra diferente.
        """
        key = (printed, description.casefold(), amount, installment[1])
        if self.parcels.setdefault(key, installment[0]) != installment[0]:
            raise ValueError

    def _date(self, day: int, month: int, installment: tuple[int, int] | None) -> dt.date:
        """A data da compra. Da parcela 2 em diante, uma data dentro do período é a da cobrança desta parcela
        (volta k − 1 meses); fora dele, é a da compra (o ano vem da parcela k, que não passa da emissão).

        Recusa (ValueError) o que não fecha com esta fatura: a data que pode ser lida dos dois jeitos (num
        período mais longo que um mês, na troca de vencimento) e a compra cuja parcela k foi cobrada mais de
        dois meses antes do período.
        """
        charged = _dated(day, month, self.emission)
        if installment is None or installment[0] == 1:
            return charged
        back = installment[0] - 1
        if charged >= self.period_start:
            if _shift(charged, back) <= self.emission:
                raise ValueError  # também pode ser a data da compra, com a parcela k neste período
            return _shift(charged, -back)
        bought = _purchase(day, month, back, self.emission)
        if _shift(bought, back) < add_months(self.period_start, -PARCEL_SLACK_MONTHS):
            raise ValueError  # a parcela k desta compra é de outra fatura
        return bought


def _installment(description: str) -> tuple[str, tuple[int, int] | None]:
    """Tira "Parcela k/N" do fim; sem ele, "parcela" em qualquer outro formato é desconhecido (ValueError).

    Um palpite errado lançaria a compra parcelada como à vista, sem as parcelas futuras e sem aviso.
    """
    found = INSTALLMENT_RE.search(description)
    if found is None:
        if "parcela" in description.casefold():
            raise ValueError
        return description, None
    number, total = int(found["number"]), int(found["total"])
    if not 1 <= number <= total or total < MIN_PARCELS:
        raise ValueError
    return description[: found.start()].strip(), (number, total)


def _not_understood(number: int) -> AppError:
    return invalid("file", f"Não entendi a linha {number} da fatura.")


def _summary(text: str) -> dict[str, int]:
    """Os valores do resumo, lidos só entre "RESUMO DA FATURA ATUAL" e "PRÓXIMAS FATURAS"."""
    _, start, after = text.partition(SUMMARY_START)
    section = after.partition(SUMMARY_END)[0] if start else ""
    return {
        match["label"]: _signed(match) for line in section.splitlines() if (match := SUMMARY_RE.match(line))
    }


def _check(text: str, reader: _Transactions) -> int:
    """Confere a leitura com o resumo e com o bloco de pagamentos; devolve a soma das linhas novas."""
    summary = _summary(text)
    if "Total a pagar" not in summary:
        raise invalid("file", NO_TOTAL)
    expected = (
        summary["Total a pagar"]
        - summary.get("Fatura anterior", 0)
        + abs(summary.get("Pagamento recebido", 0))
    )
    read = sum(
        -line.amount_cents if line.is_credit else line.amount_cents
        for line in reader.lines
        if not line.is_payment
    )
    if read != expected:
        raise invalid(
            "file",
            f"A soma lida na fatura ({brl(read)}) não confere com o resumo ({brl(expected)}). "
            "Nada foi importado.",
        )
    paid = sum(line.amount_cents for line in reader.lines if line.is_payment)
    if paid != reader.payments_total:
        raise invalid(
            "file",
            f"A soma dos pagamentos lidos ({brl(paid)}) não confere com o total impresso "
            f"({brl(reader.payments_total)}). Nada foi importado.",
        )
    return read
