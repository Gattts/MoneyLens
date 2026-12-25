import time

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


def _at_the_limit(start: str, end: str) -> str:
    """Uma linha do tamanho máximo com um bloco de espaços no meio: o pior caso das regex de coluna."""
    return start + " " * (MAX_LINE_CHARS - len(start) - len(end)) + end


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
def test_line_regexes_are_fast_at_the_limit(read_line, line):
    assert len(line) == MAX_LINE_CHARS
    started = time.perf_counter()
    read_line(line)
    assert time.perf_counter() - started < 0.2
