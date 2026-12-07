"""Faturas sintéticas no formato da fatura do cartão Nubank, para os testes. Nenhum dado aqui é real.

O texto imita o que o pypdf extrai no modo layout: capa com o vencimento, opções de pagamento (com o "Total
a pagar" da simulação de parcelamento), resumo, limites (com "VALOR MÁXIMO PARA TRANSAÇÕES"), transações por
pessoa, o bloco de pagamentos e o texto legal.
"""

from dataclasses import dataclass

from tests.invoice_samples import pdf_from_pages

HOLDER = "ANA SOUZA"  # cabeçalho das páginas
PERSON = "Ana Souza"  # bloco da pessoa nas transações
DATE_COLUMN = 7
DESCRIPTION_COLUMN = 22
AFTER_FINAL_COLUMN = 36
VALUE_COLUMN = 100
SUMMARY_LABEL_COLUMN = 26
HEADER_COLUMN = 60
FOOTER_COLUMN = 90
MINUS = "−"


@dataclass(frozen=True)
class Tx:
    lines: tuple[str, ...]
    cents: int  # com sinal: crédito negativo


def _pad(text: str, column: int) -> str:
    return text + " " * max(2, column - len(text))


def _cents(value: str) -> int:
    return int(value.replace(".", "").replace(",", ""))


def _brl(cents: int) -> str:
    reais, centavos = divmod(abs(cents), 100)
    return f"{reais:,}".replace(",", ".") + f",{centavos:02d}"


def _money(cents: int, minus: str = MINUS) -> str:
    return f"{minus}R$ {_brl(cents)}" if cents < 0 else f"R$ {_brl(cents)}"


def tx(
    date: str,
    description: str,
    value: str,
    *,
    final: str | None = None,
    credit: bool = False,
    minus: str = MINUS,
    extra: tuple[str, ...] = (),
) -> Tx:
    """Uma transação: data, final do cartão (opcional), descrição e valor; `extra` vai nas linhas de baixo."""
    start = _pad(" " * DATE_COLUMN + date, DESCRIPTION_COLUMN)
    if final is not None:
        start = _pad(start + f"•••• {final}", AFTER_FINAL_COLUMN)
    sign = minus if credit else ""
    first = _pad(start + description, VALUE_COLUMN) + f"{sign}R$ {value}"
    below = tuple(" " * AFTER_FINAL_COLUMN + line for line in extra)
    cents = _cents(value)
    return Tx((first, *below, ""), -cents if credit else cents)


def payment(date: str, value: str, *, minus: str = MINUS) -> Tx:
    """Uma linha do bloco de pagamentos; `minus=""` imprime sem sinal."""
    return tx(date, f"Pagamento em {date}", value, credit=True, minus=minus)


def _header(due: str, emission: str) -> list[str]:
    return [
        " " * HEADER_COLUMN + HOLDER,
        _pad(" " * HEADER_COLUMN + f"FATURA {due}", HEADER_COLUMN + 22) + f"EMISSÃO E ENVIO {emission}",
        "",
    ]


def _cover(total: int, due: str, period: str) -> list[str]:
    return [
        "Olá, Ana.",
        "Esta é a sua fatura de março, no valor de",
        _money(total),
        "",
        f"Data de vencimento: {due}",
        f"Período vigente: {period.replace(' A ', ' a ')}",
        "",
        "Limite total do cartão de crédito: R$ 1.000,00",
    ]


def _options() -> list[str]:
    return [
        " Alternativas de pagamento para a sua fatura",
        "",
        " 2. Parcele a sua fatura",
        _pad(" Você dá uma entrada e escolhe o valor", HEADER_COLUMN) + "Parcelar em 3   Parcelar em 6",
        _pad(" para a fatura atual.", HEADER_COLUMN) + "Total a pagar   R$ 140,10   R$ 165,20",
        _pad("", HEADER_COLUMN) + "Valor de entrada   R$ 20,00   R$ 20,00",
    ]


def _summary_line(label: str, value: str) -> str:
    return _pad(_pad("", SUMMARY_LABEL_COLUMN) + label, VALUE_COLUMN) + value


def _summary(previous: int | None, received: int, net: int, total: int | None, period: str) -> list[str]:
    lines = ["RESUMO DA FATURA ATUAL", ""]
    if previous is not None:
        lines += [
            _summary_line("Fatura anterior", _money(previous)),
            _summary_line("Pagamento recebido", _money(-received)),
            "",
        ]
    lines.append(_summary_line(f"Total de compras de todos os cartões, {period}", _money(net)))
    if total is not None:
        lines.append(_summary_line("Total a pagar", _money(total)))
    return [
        *lines,
        "",
        _summary_line("Pagamento mínimo para não ficar em atraso", "R$ 15,00"),
        "",
        "PRÓXIMAS FATURAS",
        "",
        _summary_line("Fechamento da próxima fatura", "03 ABR 2027"),  # o dia seguinte ao fim do período
        "",
        "LIMITES DISPONÍVEIS",
        _summary_line("Limite total", "R$ 1.000,00"),
        "",
        "VALOR MÁXIMO PARA TRANSAÇÕES",
        _summary_line("Saque no crédito", "R$ 50,00"),
        _summary_line("Pix no crédito", "R$ 300,00"),
        _summary_line("Pagamentos de boleto no crédito", "R$ 300,00"),
    ]


def _body(people: list[tuple[str, list[Tx]]], payments: list[Tx], payments_total: int) -> list[list[str]]:
    """Os pedaços das transações, na ordem: um por `Tx` (o cabeçalho de bloco gruda no seguinte)."""
    pieces: list[list[str]] = []
    pending: list[str] = []
    for name, items in people:
        subtotal = sum(item.cents for item in items) - 1  # o Nubank arredonda diferente da soma das linhas
        pending += [_pad(" " * 6 + name, VALUE_COLUMN) + _money(subtotal, "-"), ""]
        for item in items:
            pieces.append([*pending, *item.lines])
            pending = []
    if payments:
        pending += [_pad(" " * 6 + "Pagamentos", VALUE_COLUMN) + _money(-payments_total, "-"), ""]
        for item in payments:
            pieces.append([*pending, *item.lines])
            pending = []
    if pending:
        pieces.append(pending)
    return pieces


def nubank_invoice_pages(
    people: list[tuple[str, list[Tx]]],
    payments: list[Tx] | None = None,
    *,
    due: str = "12 MAR 2027",
    emission: str = "02 MAR 2027",
    period: str = "03 FEV A 02 MAR",
    previous: str | None = "100,00",
    received: str | None = None,
    total: str | None = None,
    show_total: bool = True,
    payments_total: str | None = None,
    break_after: int | None = None,
) -> list[str]:
    """Texto de cada página. O resumo vem das linhas quando não informado (informar permite erros).

    `previous=None` omite "Fatura anterior" e "Pagamento recebido"; `break_after=n` quebra a página depois da
    n-ésima transação (pessoas e depois pagamentos), repetindo o cabeçalho e o título das transações.
    """
    payments = payments or []
    paid = sum(-item.cents for item in payments)
    net = sum(item.cents for _, items in people for item in items)
    previous_cents = _cents(previous) if previous is not None else None
    received_cents = _cents(received) if received is not None else paid
    computed = (previous_cents or 0) - (received_cents if previous is not None else 0) + net
    total_cents = _cents(total) if total is not None else computed
    printed_payments = _cents(payments_total) if payments_total is not None else paid
    pieces = _body(people, payments, printed_payments)
    cut = len(pieces) if break_after is None else break_after
    chunks = [chunk for chunk in (pieces[:cut], pieces[cut:]) if chunk] or [[]]
    title = [_pad("TRANSAÇÕES", 25) + f"DE {period}", ""]
    legal = [
        "",
        "  Em cumprimento à regulação do Banco Central, as suas operações de crédito vão ao SCR.",
        "Nu Pagamentos S.A.",
    ]
    bodies = [
        _cover(total_cents, due, period),
        _header(due, emission) + _options(),
        _header(due, emission)
        + _summary(previous_cents, received_cents, net, total_cents if show_total else None, period),
    ]
    for index, chunk in enumerate(chunks):
        lines = [line for piece in chunk for line in piece]
        bodies.append(_header(due, emission) + title + lines + (legal if index == len(chunks) - 1 else []))
    count = len(bodies)
    return [
        "\n".join([*body, "", " " * FOOTER_COLUMN + f"{number} de {count}"])
        for number, body in enumerate(bodies, start=1)
    ]


def nubank_invoice_text(
    people: list[tuple[str, list[Tx]]], payments: list[Tx] | None = None, **options
) -> str:
    """O texto como `read_pdf_text` devolve: as páginas unidas por quebra de linha."""
    return "\n".join(nubank_invoice_pages(people, payments, **options))


def nubank_invoice_pdf(
    people: list[tuple[str, list[Tx]]], payments: list[Tx] | None = None, **options
) -> bytes:
    return pdf_from_pages([page.splitlines() for page in nubank_invoice_pages(people, payments, **options)])


LANCHE = tx("05 FEV", "Lanche - NuPay", "30,00")
SERVIDOR = tx(
    "06 FEV", "Servidor Web", "50,00", final="1234", extra=("USD 9.00", "Conversão: USD 1 = R$ 5,55")
)
IOF = tx("06 FEV", 'IOF de "Servidor Web"', "1,75")
PADARIA = tx("07 FEV", "Padaria", "12,00", final="5678")
UBER_ANTES = tx("13 FEV", "Uber - NuPay", "5,00")
ESTORNO = tx("20 FEV", "Estorno de Uber - NuPay", "5,00", credit=True)
UBER = tx("20 FEV", "Uber - NuPay", "5,00")
PAGO = payment("10 FEV", "100,00")
SAMPLE_PEOPLE = [(PERSON, [LANCHE, SERVIDOR, IOF, PADARIA, UBER_ANTES, ESTORNO, UBER])]
SAMPLE = nubank_invoice_text(SAMPLE_PEOPLE, [PAGO])
