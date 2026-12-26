"""Leitura do PDF num processo à parte, com teto de memória e de CPU; o servidor também corta pelo relógio.

Roda como `python -I -m financeiro.services.invoices.pdf_child <memória em bytes> <segundos de CPU>`. Lê do
stdin uma linha JSON com as senhas e, depois dela, os bytes do PDF; responde no stdout um JSON com o texto
(`{"text", "opened"}`) ou com o código da recusa (`{"refused"}`). Só importa a biblioteca padrão e o pypdf:
nada do servidor (banco, segredos, FastAPI) entra aqui. O arquivo e a senha nunca são gravados nem vão para o
log.
"""

import contextlib
import ctypes
import io
import json
import logging
import resource
import sys
from collections.abc import Iterator

from pypdf import PasswordType, PdfReader

MAX_PAGES = 30
# As faturas e os extratos reais ficam muito abaixo disto (a maior linha tem uns 170 caracteres, e o texto,
# umas 500 linhas): mais que isso só vem de PDF montado para travar a leitura.
MAX_LINE_CHARS = 1_000
MAX_LINES = 5_000
# O que volta ao servidor tem teto: um PDF pequeno, dentro das travas de linha, ainda infla no JSON
# (12 bytes por caractere astral) e faria o servidor juntar dezenas de MB. Cabe qualquer texto ASCII
# que as travas aceitam e fica muito acima de uma fatura real, que tem menos de 100 mil caracteres.
MAX_ANSWER_BYTES = 8 * 1024 * 1024


class RefusedError(Exception):
    """A leitura parou por um motivo conhecido; o servidor troca o código pela mensagem."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def result(data: bytes, password: str | None, saved_password: str | None) -> dict[str, object]:
    """Abre o PDF (sem senha, com a digitada ou com a salva, nessa ordem) e extrai o texto em colunas."""
    try:
        reader = PdfReader(io.BytesIO(data))
        opened = _unlock(reader, password, saved_password) if reader.is_encrypted else None
        if len(reader.pages) > MAX_PAGES:
            raise RefusedError("too_many_pages")
        text = "\n".join(_page_texts(reader))
        lines = text.splitlines()
        _check_size(lines, len(lines))
    except RefusedError as refusal:
        return {"refused": refusal.code}
    except MemoryError:  # o teto de memória; vem antes do Exception, que diria "PDF inválido"
        return {"refused": "too_heavy"}
    except Exception:  # o pypdf lança erros variados (KeyError, TypeError…) em PDFs malformados
        return {"refused": "invalid_pdf"}
    return {"text": text, "opened": opened}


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
        raise RefusedError("too_many_lines")
    if any(len(line) > MAX_LINE_CHARS for line in lines):
        raise RefusedError("line_too_long")


def _unlock(reader: PdfReader, password: str | None, saved_password: str | None) -> str | None:
    """Diz qual senha abriu o arquivo ("typed" ou "saved"), ou None quando ele abre sem senha."""
    # Alguns PDFs só têm senha de proprietário (trava de impressão) e abrem com a senha vazia.
    if _opens(reader, ""):
        return None
    if password:
        if _opens(reader, password):
            return "typed"
        raise RefusedError("wrong_password")
    if saved_password:
        if _opens(reader, saved_password):
            return "saved"
        raise RefusedError("saved_password_failed")
    raise RefusedError("needs_password")


def _opens(reader: PdfReader, candidate: str) -> bool:
    return reader.decrypt(candidate) != PasswordType.NOT_DECRYPTED


def _limit(memory_bytes: int, cpu_seconds: int) -> None:
    """Os tetos valem para o processo inteiro: passou da memória, a alocação falha; da CPU, ele morre."""
    # O SIGXCPU do teto de CPU termina com core dump, e o core levaria ao disco o PDF e as senhas
    # (a salva, já decifrada).
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    _, hard = resource.getrlimit(resource.RLIMIT_AS)
    if hard != resource.RLIM_INFINITY:
        memory_bytes = min(memory_bytes, hard)
    resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds + 1))


def _no_core_dump() -> None:
    """Trava completa do core: o processo deixa de ser "dumpable", e o kernel nem chama o coletor de cores.

    O RLIMIT_CORE do `_limit` já basta para o systemd-coredump; isto cobre um host cujo coletor ignore o
    limite. Fora do Linux não há prctl, e fica só o limite.
    """
    pr_set_dumpable = 4
    with contextlib.suppress(OSError, AttributeError):
        ctypes.CDLL(None).prctl(pr_set_dumpable, 0, 0, 0, 0)


def _encoded(answer: dict[str, object]) -> bytes:
    encoded = json.dumps(answer).encode()
    return json.dumps({"refused": "too_heavy"}).encode() if len(encoded) > MAX_ANSWER_BYTES else encoded


def main(argv: list[str]) -> int:
    _limit(int(argv[0]), int(argv[1]))  # antes de ler qualquer byte do PDF
    _no_core_dump()
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    stdin = sys.stdin.buffer
    passwords = json.loads(stdin.readline())
    answer = result(stdin.read(), passwords.get("password"), passwords.get("saved_password"))
    sys.stdout.buffer.write(_encoded(answer))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
