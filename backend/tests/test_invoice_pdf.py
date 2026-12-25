import signal
import time
from contextlib import contextmanager

import pytest

from financeiro.errors import AppError
from financeiro.services.invoices import inter, nubank, nubank_invoice, picpay
from financeiro.services.invoices.pdf import MAX_LINE_CHARS, MAX_LINES, read_pdf_text
from tests.invoice_samples import inter_pdf, inter_text, row

SAMPLE = inter_text([("1111****2222", [row("23 de ago. 2026", "LOJA X", "R$ 46,00")], "R$ 46,00")])
LOCKED = inter_pdf(SAMPLE, password="4321")


def _error(data: bytes, **passwords: str | None) -> tuple[str | None, str]:
    with pytest.raises(AppError) as error:
        read_pdf_text(
            data, password=passwords.get("password"), saved_password=passwords.get("saved_password")
        )
    return error.value.field, error.value.message


def test_reads_pdf_without_password():
    result = read_pdf_text(inter_pdf(SAMPLE), password=None, saved_password=None)
    assert "LOJA X" in result.text
    assert result.opened_with is None


def test_password_required_when_none_given():
    assert _error(LOCKED) == ("password", "Esta fatura tem senha.")


def test_wrong_password():
    assert _error(LOCKED, password="errada") == ("password", "Senha incorreta.")


def test_typed_password_opens_and_is_reported():
    result = read_pdf_text(LOCKED, password="4321", saved_password=None)
    assert "LOJA X" in result.text
    assert result.opened_with == "4321"


def test_saved_password_is_used_when_none_typed():
    assert read_pdf_text(LOCKED, password=None, saved_password="4321").opened_with == "4321"


def test_failed_saved_password_asks_again():
    assert _error(LOCKED, saved_password="errada") == (
        "password",
        "A senha salva não abriu esta fatura. Digite a senha de novo.",
    )


def test_typed_password_wins_over_saved():
    assert read_pdf_text(LOCKED, password="4321", saved_password="errada").opened_with == "4321"


def test_not_a_pdf():
    assert _error(b"ola, eu nao sou um pdf") == ("file", "O arquivo não é um PDF válido.")


def test_too_many_pages():
    assert _error(inter_pdf(SAMPLE, extra_pages=30)) == ("file", "A fatura tem mais de 30 páginas.")


def test_unexpected_parser_errors_become_invalid_file(monkeypatch):
    def broken_reader(*_args, **_kwargs):
        raise KeyError("/Root")  # o pypdf lança erros variados em PDFs malformados

    monkeypatch.setattr("financeiro.services.invoices.pdf.PdfReader", broken_reader)
    assert _error(inter_pdf(SAMPLE)) == ("file", "O arquivo não é um PDF válido.")


class _FakePage:
    def __init__(self, text: str) -> None:
        self.text = text

    def extract_text(self, **_options) -> str:
        return self.text


class _FakeReader:
    is_encrypted = False

    def __init__(self, text: str) -> None:
        self.pages = [_FakePage(text)]


def _with_text(monkeypatch, text: str) -> None:
    """O leitor de PDF devolve este texto, sem montar um PDF de verdade."""
    monkeypatch.setattr("financeiro.services.invoices.pdf.PdfReader", lambda _data: _FakeReader(text))


def _read(data: bytes = b"%PDF") -> str:
    return read_pdf_text(data, password=None, saved_password=None).text


class _CountingPage:
    """Página falsa que anota quando é extraída: mostra até onde a leitura foi antes de recusar."""

    def __init__(self, number: int, text: str, extracted: list[int]) -> None:
        self.number, self.text, self.extracted = number, text, extracted

    def extract_text(self, **_options) -> str:
        self.extracted.append(self.number)
        return self.text


def _with_pages(monkeypatch, texts: list[str]) -> list[int]:
    """O leitor devolve uma página por texto; a lista devolvida ganha o número de cada página extraída."""
    extracted: list[int] = []
    reader = _FakeReader("")
    reader.pages = [_CountingPage(number, text, extracted) for number, text in enumerate(texts, start=1)]
    monkeypatch.setattr("financeiro.services.invoices.pdf.PdfReader", lambda _data: reader)
    return extracted


def test_a_long_line_stops_the_reading_at_its_page(monkeypatch):
    extracted = _with_pages(monkeypatch, ["X" * (MAX_LINE_CHARS + 1), "ok", "ok"])
    assert _error(b"%PDF") == ("file", "O PDF tem linhas longas demais para uma fatura ou um extrato.")
    assert extracted == [1]


def test_too_many_lines_stop_the_reading_at_the_page_that_passes_the_limit(monkeypatch):
    page = "\n".join(["L"] * 2_600)
    extracted = _with_pages(monkeypatch, [page, page, page])
    assert _error(b"%PDF") == ("file", "O PDF tem linhas demais para uma fatura ou um extrato.")
    assert extracted == [1, 2]


def test_line_longer_than_the_limit_is_refused(monkeypatch):
    _with_text(monkeypatch, "X" + " " * (MAX_LINE_CHARS - 1) + "Y")
    assert _error(b"%PDF") == ("file", "O PDF tem linhas longas demais para uma fatura ou um extrato.")


def test_line_at_the_limit_passes(monkeypatch):
    line = "X" + " " * (MAX_LINE_CHARS - 2) + "Y"
    _with_text(monkeypatch, line)
    assert _read() == line


def test_more_lines_than_the_limit_is_refused(monkeypatch):
    _with_text(monkeypatch, "\n".join(["LOJA"] * (MAX_LINES + 1)))
    assert _error(b"%PDF") == ("file", "O PDF tem linhas demais para uma fatura ou um extrato.")


def test_lines_at_the_limit_pass(monkeypatch):
    _with_text(monkeypatch, "\n".join(["LOJA"] * MAX_LINES))
    assert len(_read().splitlines()) == MAX_LINES


TEXT_BUDGET_S = 2.0  # quanto um texto no limite (MAX_LINES linhas de MAX_LINE_CHARS) pode levar em cada regex


def _at_the_limit(start: str, end: str) -> str:
    """Uma linha do tamanho máximo com um bloco de espaços no meio e um fim que não fecha ("R$ 1,0", "Y").

    É o pior caso das regex de coluna: sem casar, elas tentam cada repartição do bloco antes de desistir.
    """
    return start + " " * (MAX_LINE_CHARS - len(start) - len(end)) + end


def _elapsed(read_line, line: str) -> float:
    started = time.perf_counter()
    read_line(line)
    return time.perf_counter() - started


SLOW_LINES = [
    (inter.LINE_RE.match, _at_the_limit("05 de set. 2026  ", "B  C  R$ 1,0")),
    (inter.INSTALLMENT_RE.search, _at_the_limit("X", "Y")),
    (nubank_invoice.LINE_RE.match, _at_the_limit("01 JAN  A", "R$ 1,0")),
    (nubank_invoice.HEADER_RE.match, _at_the_limit("A", "R$ 1,0")),
    (nubank_invoice.INSTALLMENT_RE.search, _at_the_limit("X", "Y")),
    (nubank.ENTRY_RE.match, _at_the_limit("A", "1,0")),
    (picpay.ENTRY_RE.match, _at_the_limit("10:00  A", "R$ 1,0")),
]


@pytest.mark.parametrize(
    ("read_line", "line"),
    SLOW_LINES,
    ids=[
        "inter-linha",
        "inter-parcela",
        "nubank-linha",
        "nubank-cabecalho",
        "nubank-parcela",
        "extrato-nubank",
        "extrato-picpay",
    ],
)
def test_line_regexes_read_a_text_at_the_limit_in_seconds(read_line, line):
    """Cada linha passa uma vez por cada regex: o pior caso de uma linha, vezes MAX_LINES, cabe no prazo."""
    assert len(line) == MAX_LINE_CHARS
    best = min(_elapsed(read_line, line) for _ in range(3))
    assert best * MAX_LINES < TEXT_BUDGET_S


@contextmanager
def _deadline(seconds: float):
    """Interrompe a leitura que passa muito do prazo: um retrocesso que volte reprova, sem travar a suíte."""

    def _expired(_signum, _frame):
        raise TimeoutError(f"a leitura passou de {seconds} s")

    previous = signal.signal(signal.SIGALRM, _expired)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def test_picpay_final_balance_is_found_in_a_text_at_the_limit_in_seconds():
    """Sem valor depois do "Saldo final do período", a busca não recomeça a cada repetição do rótulo."""
    label = "Saldo final do período "
    filler = label * (MAX_LINE_CHARS // len(label))
    text = "\n".join(["PicPay", "1 de outubro de 2026 a 27 de outubro de 2026", *[filler] * (MAX_LINES - 2)])
    started = time.perf_counter()
    with _deadline(5 * TEXT_BUDGET_S), pytest.raises(AppError):
        picpay.parse_picpay(text)
    assert time.perf_counter() - started < TEXT_BUDGET_S


@pytest.mark.parametrize(
    ("text", "error"),
    [
        ("X" * 1_000, None),
        ("X" * 1_001, "O PDF tem linhas longas demais para uma fatura ou um extrato."),
        ("\n".join(["L"] * 5_000), None),
        ("\n".join(["L"] * 5_001), "O PDF tem linhas demais para uma fatura ou um extrato."),
    ],
    ids=["1000-caracteres", "1001-caracteres", "5000-linhas", "5001-linhas"],
)
def test_the_limits_are_1000_characters_and_5000_lines(monkeypatch, text, error):
    """Os números da spec, escritos à mão: mudar a constante sem querer muda o que o app recusa."""
    _with_text(monkeypatch, text)
    if error is None:
        assert _read() == text
    else:
        assert _error(b"%PDF") == ("file", error)
