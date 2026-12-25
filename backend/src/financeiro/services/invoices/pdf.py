"""Leitura do PDF da fatura em memória. O arquivo e a senha nunca são gravados nem vão para o log."""

import io
from collections.abc import Iterator
from dataclasses import dataclass

from pypdf import PasswordType, PdfReader

from financeiro.errors import AppError, invalid

MAX_PAGES = 30
# As faturas e os extratos reais ficam muito abaixo disto (a maior linha tem uns 170 caracteres, e o texto,
# umas 500 linhas): mais que isso só vem de PDF montado para travar a leitura.
MAX_LINE_CHARS = 1_000
MAX_LINES = 5_000


@dataclass(frozen=True)
class PdfText:
    text: str
    opened_with: str | None  # a senha que abriu o arquivo; None quando ele não tinha senha


def read_pdf_text(data: bytes, *, password: str | None, saved_password: str | None) -> PdfText:
    """Abre o PDF (sem senha, com a digitada ou com a salva, nessa ordem) e extrai o texto em colunas."""
    try:
        reader = PdfReader(io.BytesIO(data))
        opened_with = _unlock(reader, password, saved_password) if reader.is_encrypted else None
        if len(reader.pages) > MAX_PAGES:
            raise invalid("file", f"A fatura tem mais de {MAX_PAGES} páginas.")
        text = "\n".join(_page_texts(reader))
        lines = text.splitlines()
        _check_size(lines, len(lines))
    except AppError:
        raise
    except Exception as error:  # o pypdf lança erros variados (KeyError, TypeError…) em PDFs malformados
        raise invalid("file", "O arquivo não é um PDF válido.") from error
    return PdfText(text, opened_with)


def _page_texts(reader: PdfReader) -> Iterator[str]:
    """Extrai página por página e recusa na primeira que estoura: o resto do PDF nem chega a ser lido.

    A soma das linhas das páginas nunca passa da contagem do texto junto, então a recusa aqui só vem quando a
    do texto junto também viria; a conferência final continua sobre ele.
    """
    lines = 0
    for page in reader.pages:
        text = page.extract_text(extraction_mode="layout")
        page_lines = text.splitlines()
        lines += len(page_lines)
        _check_size(page_lines, lines)
        yield text


def _check_size(lines: list[str], total: int) -> None:
    """Recusa mais de MAX_LINES linhas (`total`, contando as páginas já lidas) ou uma linha longa demais."""
    if total > MAX_LINES:
        raise invalid("file", "O PDF tem linhas demais para uma fatura ou um extrato.")
    if any(len(line) > MAX_LINE_CHARS for line in lines):
        raise invalid("file", "O PDF tem linhas longas demais para uma fatura ou um extrato.")


def _unlock(reader: PdfReader, password: str | None, saved_password: str | None) -> str | None:
    # Alguns PDFs só têm senha de proprietário (trava de impressão) e abrem com a senha vazia.
    if _opens(reader, ""):
        return None
    if password:
        if _opens(reader, password):
            return password
        raise invalid("password", "Senha incorreta.")
    if saved_password:
        if _opens(reader, saved_password):
            return saved_password
        raise invalid("password", "A senha salva não abriu esta fatura. Digite a senha de novo.")
    raise invalid("password", "Esta fatura tem senha.")


def _opens(reader: PdfReader, candidate: str) -> bool:
    return reader.decrypt(candidate) != PasswordType.NOT_DECRYPTED
