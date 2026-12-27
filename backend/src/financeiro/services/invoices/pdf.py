"""Leitura do PDF da fatura num processo à parte (`pdf_child`), com teto de memória, de CPU e de relógio.

Um PDF montado para travar o pypdf esgota só o processo filho: o servidor recusa o arquivo e continua no ar. O
arquivo e a senha vão pelo stdin do filho; nunca são gravados nem vão para a linha de comando ou para o log.
"""

import json
import logging
import subprocess
import sys
import threading
import time
from dataclasses import dataclass

from financeiro.errors import AppError, invalid
from financeiro.services.invoices.pdf_child import MAX_LINE_CHARS, MAX_LINES, MAX_PAGES

__all__ = ["LIMITS", "MAX_LINES", "MAX_LINE_CHARS", "MAX_PAGES", "Limits", "PdfText", "read_pdf_text"]

logger = logging.getLogger(__name__)

CHILD = "financeiro.services.invoices.pdf_child"
UNREADABLE = "Não consegui ler este PDF."
BUSY = "Outra leitura de PDF está em andamento. Tente de novo em instantes."
# O código que o filho devolve → o campo e a mensagem de sempre. Código fora daqui (falta de memória, filho
# morto, resposta estranha) vira UNREADABLE.
MESSAGES: dict[str, tuple[str, str]] = {
    "too_many_pages": ("file", f"A fatura tem mais de {MAX_PAGES} páginas."),
    "too_many_lines": ("file", "O PDF tem linhas demais para uma fatura ou um extrato."),
    "line_too_long": ("file", "O PDF tem linhas longas demais para uma fatura ou um extrato."),
    "invalid_pdf": ("file", "O arquivo não é um PDF válido."),
    "needs_password": ("password", "Esta fatura tem senha."),
    "wrong_password": ("password", "Senha incorreta."),
    "saved_password_failed": ("password", "A senha salva não abriu esta fatura. Digite a senha de novo."),
}
KNOWN_OUTCOMES = {*MESSAGES, "too_heavy"}
OPENED = ("typed", "saved", None)


@dataclass(frozen=True)
class Limits:
    """Os tetos de uma leitura.

    As faturas reais somam ~1 MB e 0,03 s; abrir o filho custa ~0,08 s de CPU e 62 MB de memória virtual.
    """

    memory_bytes: int = 256 * 1024 * 1024
    cpu_seconds: int = 2
    # O relógio é mais folgado que a CPU: o Render free tem só uma fração de CPU.
    wall_seconds: float = 30.0


LIMITS = Limits()
# Uma leitura por vez: dois filhos no teto, mais o servidor, passariam dos 512 MB do Render free.
_slot = threading.BoundedSemaphore(1)
# Quem espera a vez segura uma thread do servidor e o upload na memória: a fila é curta, e quem passa dela
# recebe 429 na hora, em vez de esperar o relógio.
MAX_WAITING = 2
_admission = threading.BoundedSemaphore(1 + MAX_WAITING)


@dataclass(frozen=True)
class PdfText:
    text: str
    opened_with: str | None  # a senha que abriu o arquivo; None quando ele não tinha senha


def read_pdf_text(data: bytes, *, password: str | None, saved_password: str | None) -> PdfText:
    """Abre o PDF (sem senha, com a digitada ou com a salva, nessa ordem) e extrai o texto em colunas."""
    answer = run_child(data, password, saved_password, LIMITS)
    text, opened = answer.get("text"), answer.get("opened")
    if isinstance(text, str) and opened in OPENED:
        opened_with = password if opened == "typed" else saved_password if opened == "saved" else None
        return PdfText(text, opened_with)
    field, message = MESSAGES.get(str(answer.get("refused")), ("file", UNREADABLE))
    raise invalid(field, message)


def run_child(
    data: bytes, password: str | None, saved_password: str | None, limits: Limits
) -> dict[str, object]:
    """Lê o PDF no processo filho, esperando a vez até o teto do relógio; devolve a resposta dele."""
    if not _admission.acquire(blocking=False):
        raise AppError(BUSY, 429)
    try:
        if not _slot.acquire(timeout=limits.wall_seconds):
            raise AppError(BUSY, 429)
        started = time.perf_counter()
        try:
            answer = _ask_child(data, password, saved_password, limits)
        finally:
            _slot.release()
    finally:
        _admission.release()
    logger.info("Leitura do PDF: %s em %.2f s", _outcome(answer), time.perf_counter() - started)
    return answer


def _ask_child(
    data: bytes, password: str | None, saved_password: str | None, limits: Limits
) -> dict[str, object]:
    header = json.dumps({"password": password, "saved_password": saved_password}).encode()
    command = [sys.executable, "-I", "-m", CHILD, str(limits.memory_bytes), str(limits.cpu_seconds)]
    try:
        done = subprocess.run(  # noqa: S603 (o comando é fixo; o PDF e as senhas vão pelo stdin)
            command,
            input=header + b"\n" + data,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,  # os avisos do pypdf podem citar trechos do PDF
            env={},  # o filho não herda o banco nem os segredos do servidor
            timeout=limits.wall_seconds,
            check=False,
        )
        answer = json.loads(done.stdout) if done.returncode == 0 else None
    except (subprocess.TimeoutExpired, ValueError):  # ValueError: JSON ou UTF-8 inválidos
        answer = None
    return answer if isinstance(answer, dict) else {"refused": "unreadable"}


def _outcome(answer: dict[str, object]) -> str:
    """O que vai para o log: "ok", um código conhecido ou "unreadable", nunca algo do texto."""
    if isinstance(answer.get("text"), str) and answer.get("opened") in OPENED:
        return "ok"
    refused = answer.get("refused")
    return refused if isinstance(refused, str) and refused in KNOWN_OUTCOMES else "unreadable"
