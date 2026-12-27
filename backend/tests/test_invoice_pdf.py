import io
import json
import logging
import re
import signal
import subprocess
import sys
import threading
import time
from contextlib import contextmanager

import pytest

from financeiro.errors import AppError
from financeiro.services.invoices import inter, nubank, nubank_invoice, pdf, pdf_child, picpay
from financeiro.services.invoices.pdf import LIMITS, MAX_LINE_CHARS, MAX_LINES, Limits, PdfText, read_pdf_text
from tests.invoice_samples import (
    LOJA,
    UBER,
    inter_pdf,
    inter_text,
    invoice_pdf,
    merge_pdf,
    row,
    upload,
    wide_pdf,
    with_image,
)

MIB = 1024 * 1024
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


def _in_process(monkeypatch) -> None:
    """A leitura roda aqui, na função pura do filho: um leitor falso não atravessa para outro processo."""

    def run_here(
        data: bytes, password: str | None, saved_password: str | None, _limits: Limits
    ) -> dict[str, object]:
        return pdf_child.result(data, password, saved_password)

    monkeypatch.setattr(pdf, "run_child", run_here)


def test_unexpected_parser_errors_become_invalid_file(monkeypatch):
    def broken_reader(*_args, **_kwargs):
        raise KeyError("/Root")  # o pypdf lança erros variados em PDFs malformados

    _in_process(monkeypatch)
    monkeypatch.setattr("financeiro.services.invoices.pdf_child.PdfReader", broken_reader)
    assert _error(inter_pdf(SAMPLE)) == ("file", "O arquivo não é um PDF válido.")


def test_running_out_of_memory_is_not_an_invalid_pdf(monkeypatch):
    def heavy_reader(*_args, **_kwargs):
        raise MemoryError  # o teto de memória do filho, que o "except Exception" diria ser PDF inválido

    _in_process(monkeypatch)
    monkeypatch.setattr("financeiro.services.invoices.pdf_child.PdfReader", heavy_reader)
    assert _error(inter_pdf(SAMPLE)) == ("file", "Não consegui ler este PDF.")


class _Run:
    """`subprocess.run` falso: guarda cada chamada e devolve a resposta dada."""

    def __init__(
        self,
        answer: bytes = b'{"text": "ok", "opened": null}',
        *,
        returncode: int = 0,
        error: Exception | None = None,
        delay: float = 0.0,
    ) -> None:
        self.answer, self.returncode, self.error, self.delay = answer, returncode, error, delay
        self.calls: list[tuple[list[str], dict]] = []

    def __call__(self, command: list[str], **options) -> subprocess.CompletedProcess[bytes]:
        self.calls.append((command, options))
        time.sleep(self.delay)
        if self.error is not None:
            raise self.error
        return subprocess.CompletedProcess(command, self.returncode, stdout=self.answer)


def test_the_child_runs_isolated_with_the_passwords_on_stdin(monkeypatch):
    run = _Run(b'{"text": "ok", "opened": "typed"}')
    monkeypatch.setattr(pdf.subprocess, "run", run)
    assert read_pdf_text(b"%PDF-1.7 bytes", password="4321", saved_password=None) == PdfText("ok", "4321")
    [(command, options)] = run.calls
    assert command == [
        sys.executable,
        "-I",
        "-m",
        "financeiro.services.invoices.pdf_child",
        str(LIMITS.memory_bytes),
        str(LIMITS.cpu_seconds),
    ]
    assert "4321" not in " ".join(command)
    assert options["env"] == {}  # sem o banco e os segredos do servidor
    assert options["stderr"] == subprocess.DEVNULL
    assert options["timeout"] == LIMITS.wall_seconds
    header, data = options["input"].split(b"\n", 1)
    assert json.loads(header) == {"password": "4321", "saved_password": None}
    assert data == b"%PDF-1.7 bytes"


def test_the_production_limits_are_256_mib_2_s_of_cpu_and_30_s():
    """Os números da spec, escritos à mão."""
    assert Limits(memory_bytes=256 * 1024 * 1024, cpu_seconds=2, wall_seconds=30.0) == LIMITS


def test_the_saved_password_that_opened_the_file_is_reported(monkeypatch):
    monkeypatch.setattr(pdf.subprocess, "run", _Run(b'{"text": "ok", "opened": "saved"}'))
    assert read_pdf_text(b"%PDF", password=None, saved_password="1234").opened_with == "1234"


@pytest.mark.parametrize(
    "run",
    [
        _Run(b"", returncode=-24),
        _Run(b'{"text": "ok", "opened": null}', returncode=1),
        _Run(b"nao sou json"),
        _Run(b'["uma", "lista"]'),
        _Run(b'{"text": 5, "opened": null}'),
        _Run(b'{"text": "ok", "opened": "outra"}'),
        _Run(b'{"refused": "desconhecido"}'),
        _Run(b'{"refused": "too_heavy"}'),
        _Run(error=subprocess.TimeoutExpired(cmd="pdf_child", timeout=30)),
    ],
    ids=[
        "morreu",
        "saiu-com-erro",
        "nao-json",
        "lista",
        "texto-nao-str",
        "opened-estranho",
        "codigo-desconhecido",
        "memoria",
        "relogio",
    ],
)
def test_child_answers_that_are_not_readings_are_refused(monkeypatch, run):
    monkeypatch.setattr(pdf.subprocess, "run", run)
    assert _error(b"%PDF") == ("file", "Não consegui ler este PDF.")


def test_the_child_refusals_keep_the_messages(monkeypatch):
    monkeypatch.setattr(pdf.subprocess, "run", _Run(b'{"refused": "wrong_password"}'))
    assert _error(b"%PDF", password="0000") == ("password", "Senha incorreta.")


def test_the_reading_logs_only_the_result_and_the_duration(monkeypatch, caplog):
    monkeypatch.setattr(pdf.subprocess, "run", _Run(b'{"text": "SEGREDO DA FATURA", "opened": null}'))
    with caplog.at_level(logging.INFO, logger="financeiro.services.invoices.pdf"):
        read_pdf_text(b"%PDF", password="4321", saved_password=None)
    monkeypatch.setattr(pdf.subprocess, "run", _Run(b'{"refused": "line_too_long"}'))
    with caplog.at_level(logging.INFO, logger="financeiro.services.invoices.pdf"), pytest.raises(AppError):
        read_pdf_text(b"%PDF", password="4321", saved_password=None)
    messages = [record.getMessage() for record in caplog.records if record.name == pdf.__name__]
    assert len(messages) == 2
    assert re.fullmatch(r"Leitura do PDF: ok em \d+\.\d\d s", messages[0])
    assert re.fullmatch(r"Leitura do PDF: line_too_long em \d+\.\d\d s", messages[1])


def test_the_log_never_repeats_what_the_child_said(monkeypatch, caplog):
    """Um código que o servidor não conhece, ou uma resposta pela metade, vai para o log como "unreadable"."""
    answers = [b'{"refused": "SEGREDO DA FATURA"}', b'{"text": "SEGREDO DA FATURA", "opened": "outra"}']
    with caplog.at_level(logging.INFO, logger=pdf.__name__):
        for answer in answers:
            monkeypatch.setattr(pdf.subprocess, "run", _Run(answer))
            assert _error(b"%PDF") == ("file", "Não consegui ler este PDF.")
    assert _outcomes(caplog) == ["unreadable", "unreadable"]
    assert "SEGREDO" not in caplog.text


def test_one_reading_at_a_time(monkeypatch):
    running = peak = 0
    lock = threading.Lock()

    def slow_run(command: list[str], **_options) -> subprocess.CompletedProcess[bytes]:
        nonlocal running, peak
        with lock:
            running += 1
            peak = max(peak, running)
        time.sleep(0.05)
        with lock:
            running -= 1
        return subprocess.CompletedProcess(command, 0, stdout=b'{"text": "ok", "opened": null}')

    monkeypatch.setattr(pdf.subprocess, "run", slow_run)
    # A fila inteira leva ~0,15 s; com 5 s de prazo, uma vez que não volta reprova logo, sem esperar os 30 s.
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=5.0))
    texts: list[str] = []

    def read() -> None:
        texts.append(read_pdf_text(b"%PDF", password=None, saved_password=None).text)

    readers = [threading.Thread(target=read) for _ in range(3)]
    for reader in readers:
        reader.start()
    for reader in readers:
        reader.join()
    assert peak == 1
    assert texts == ["ok"] * 3  # cada leitura teve a vez: nenhuma ficou com o 429


class _CountingSlot:
    """A vez de verdade, contando quem já chegou a pedi-la: o teste sabe quando a fila está formada."""

    def __init__(self) -> None:
        self.inner = threading.BoundedSemaphore(1)
        self.asked = 0
        self.lock = threading.Lock()

    def acquire(self, timeout: float) -> bool:
        with self.lock:
            self.asked += 1
        return self.inner.acquire(timeout=timeout)

    def release(self) -> None:
        self.inner.release()


def _wait_until(condition, seconds: float = 5.0) -> None:
    deadline = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < deadline, "a fila não se formou"
        time.sleep(0.01)


def test_a_full_queue_answers_429_at_once(monkeypatch):
    """Uma leitura em andamento e duas na fila: a quarta recebe 429 na hora, sem segurar uma thread."""
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=5.0))
    slot = _CountingSlot()
    monkeypatch.setattr(pdf, "_slot", slot)
    release = threading.Event()

    def blocked_run(command: list[str], **_options) -> subprocess.CompletedProcess[bytes]:
        release.wait(10)
        return subprocess.CompletedProcess(command, 0, stdout=b'{"text": "ok", "opened": null}')

    monkeypatch.setattr(pdf.subprocess, "run", blocked_run)
    texts: list[str] = []

    def read() -> None:
        texts.append(read_pdf_text(b"%PDF", password=None, saved_password=None).text)

    readers = [threading.Thread(target=read) for _ in range(3)]  # uma lendo e duas na fila
    try:
        for reader in readers:
            reader.start()
        _wait_until(lambda: slot.asked == len(readers))
        started = time.perf_counter()
        with pytest.raises(AppError) as error:
            read_pdf_text(b"%PDF", password=None, saved_password=None)
        waited = time.perf_counter() - started
    finally:
        release.set()
        for reader in readers:
            reader.join()
    assert (error.value.status_code, error.value.message) == (429, pdf.BUSY)
    assert waited < 1
    assert slot.asked == len(readers)  # a quarta nem entrou na fila
    assert texts == ["ok"] * len(readers)  # quem entrou na fila continua sendo atendido


def test_the_queue_has_one_reading_and_two_waiting():
    assert pdf.MAX_WAITING == 2


def test_the_queue_does_not_leak_when_the_reading_fails(monkeypatch):
    """Filho morto e filho que nem abre, várias vezes: a fila volta ao tamanho de antes."""
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=5.0))
    for outcome in [_Run(returncode=-24), _Run(error=OSError("sem memória para abrir o filho"))] * 3:
        monkeypatch.setattr(pdf.subprocess, "run", outcome)
        with pytest.raises((AppError, OSError)) as error:
            read_pdf_text(b"%PDF", password=None, saved_password=None)
        assert getattr(error.value, "status_code", None) != 429

    def slow(command: list[str], **_options) -> subprocess.CompletedProcess[bytes]:
        time.sleep(0.1)
        return subprocess.CompletedProcess(command, 0, stdout=b'{"text": "ok", "opened": null}')

    monkeypatch.setattr(pdf.subprocess, "run", slow)
    texts: list[str] = []

    def read() -> None:
        texts.append(read_pdf_text(b"%PDF", password=None, saved_password=None).text)

    readers = [threading.Thread(target=read) for _ in range(3)]
    for reader in readers:
        reader.start()
    for reader in readers:
        reader.join()
    assert texts == ["ok"] * 3


def test_a_reading_that_waits_past_the_clock_answers_429(monkeypatch):
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=0.05))
    run = _Run()
    monkeypatch.setattr(pdf.subprocess, "run", run)
    assert pdf._slot.acquire(timeout=1)
    try:
        with _deadline(5), pytest.raises(AppError) as error:
            read_pdf_text(b"%PDF", password=None, saved_password=None)
    finally:
        pdf._slot.release()
    assert (error.value.status_code, error.value.message) == (
        429,
        "Outra leitura de PDF está em andamento. Tente de novo em instantes.",
    )
    assert run.calls == []


def test_an_upload_while_another_reading_runs_answers_429_with_the_message(client, card, monkeypatch):
    """Pela rota, quem não ganha a vez leva 429 com a mensagem e sem campo: o formulário a mostra assim."""
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=0.05))
    holding, done = threading.Event(), threading.Event()

    def hold() -> None:
        # Outra thread segura a vez até o envio voltar, ou por 5 s: se a espera perder o prazo, o envio
        # segue depois disso e o teste reprova, sem travar a suíte (o alarme não alcança a thread da rota).
        with pdf._slot:
            holding.set()
            done.wait(5)

    holder = threading.Thread(target=hold)
    holder.start()
    try:
        assert holding.wait(1)
        response = upload(client, card["id"], inter_pdf(SAMPLE))
    finally:
        done.set()
        holder.join()
    assert response.status_code == 429, response.text
    assert response.json()["detail"] == pdf.BUSY
    assert "errors" not in response.json()


def test_a_password_with_quotes_and_a_line_break_reaches_the_child():
    password = 'se"n\nha'
    locked = inter_pdf(SAMPLE, password=password)
    assert read_pdf_text(locked, password=password, saved_password=None).opened_with == password


@pytest.mark.parametrize("password", ["sênha-ção", "ñandú €"], ids=["acentos", "euro"])
def test_a_password_with_accents_reaches_the_child(password):
    """A senha vai num JSON de uma linha: o que não é ASCII chega igual, digitada ou salva."""
    locked = inter_pdf(SAMPLE, password=password)
    assert read_pdf_text(locked, password=password, saved_password=None).opened_with == password
    assert read_pdf_text(locked, password=None, saved_password=password).opened_with == password


def test_the_slot_is_released_when_the_child_cannot_start(monkeypatch):
    """Se nem dá para abrir o filho (falta de memória no fork), a vez volta: a próxima não leva 429."""
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=1.0))
    monkeypatch.setattr(pdf.subprocess, "run", _Run(error=OSError(12, "Cannot allocate memory")))
    with pytest.raises((OSError, AppError)):
        read_pdf_text(b"%PDF", password=None, saved_password=None)
    monkeypatch.setattr(pdf.subprocess, "run", _Run())
    assert read_pdf_text(b"%PDF", password=None, saved_password=None).text == "ok"


def test_a_child_that_cannot_find_its_module_is_unreadable(monkeypatch, caplog):
    """O filho que não acha o pacote (instalação quebrada) morre ao abrir: 422 e "unreadable" no log."""
    monkeypatch.setattr(pdf, "CHILD", "financeiro.services.invoices.sem_este_modulo")
    with caplog.at_level(logging.INFO, logger=pdf.__name__):
        assert _error(inter_pdf(SAMPLE)) == ("file", "Não consegui ler este PDF.")
    assert _outcomes(caplog) == ["unreadable"]


SERVER_PACKAGES = {
    "fastapi",
    "starlette",
    "sqlalchemy",
    "pydantic",
    "pydantic_settings",
    "psycopg",
    "uvicorn",
    "numpy",
    "onnxruntime",
}


def test_the_child_imports_nothing_from_the_server():
    """O filho só carrega a biblioteca padrão e o pypdf: nada do banco, dos segredos nem do FastAPI."""
    probe = "import json, sys, financeiro.services.invoices.pdf_child; print(json.dumps(sorted(sys.modules)))"
    done = subprocess.run(  # noqa: S603 (o comando é fixo)
        [sys.executable, "-I", "-c", probe], capture_output=True, env={}, check=True, timeout=30
    )
    modules = set(json.loads(done.stdout))
    assert {name for name in modules if name.split(".")[0] == "financeiro"} == {
        "financeiro",
        "financeiro.services",
        "financeiro.services.invoices",
        "financeiro.services.invoices.pdf_child",
    }
    assert not {name.split(".")[0] for name in modules} & SERVER_PACKAGES


def test_the_child_reads_under_a_lower_inherited_memory_limit(monkeypatch, tmp_path):
    """Num contêiner com teto duro de memória menor que o nosso, o filho fica com o que herdou."""
    python = tmp_path / "python"  # o mesmo Python, aberto por um sh que baixa o teto duro para 200 MiB
    python.write_text(f'#!/bin/sh\nulimit -v {200 * 1024}\nexec "{sys.executable}" "$@"\n')
    python.chmod(0o755)
    monkeypatch.setattr(pdf.sys, "executable", str(python))
    assert "LOJA X" in read_pdf_text(inter_pdf(SAMPLE), password=None, saved_password=None).text


class _Resource:
    """`resource` falso: guarda os tetos que o filho pede, sem limitar o processo dos testes."""

    RLIMIT_AS, RLIMIT_CPU, RLIMIT_CORE, RLIM_INFINITY = "as", "cpu", "core", -1

    def __init__(self) -> None:
        self.limits: dict[str, tuple[int, int]] = {}

    def getrlimit(self, which: str) -> tuple[int, int]:
        return self.limits.get(which, (self.RLIM_INFINITY, self.RLIM_INFINITY))

    def setrlimit(self, which: str, limits: tuple[int, int]) -> None:
        self.limits[which] = limits


def test_the_child_killed_by_the_cpu_limit_leaves_no_core_dump(monkeypatch):
    """O SIGXCPU termina o filho com core dump: com o systemd-coredump, o PDF e as senhas vão para o disco."""
    fake = _Resource()
    monkeypatch.setattr(pdf_child, "resource", fake)
    pdf_child._limit(LIMITS.memory_bytes, LIMITS.cpu_seconds)
    assert fake.limits["as"] == (LIMITS.memory_bytes, LIMITS.memory_bytes)
    assert fake.limits["cpu"] == (LIMITS.cpu_seconds, LIMITS.cpu_seconds + 1)
    assert fake.limits.get("core") == (0, 0)


def _child_answer(monkeypatch, answer: dict, calls: list[str] | None = None) -> bytes:
    """Roda o `main` do filho no processo dos testes, com o `result` falso e sem os tetos (`_limit` falso)."""
    calls = [] if calls is None else calls
    monkeypatch.setattr(pdf_child, "_limit", lambda memory, cpu: calls.append("limit"))
    monkeypatch.setattr(pdf_child, "_no_core_dump", lambda: calls.append("no_core_dump"))
    monkeypatch.setattr(pdf_child, "result", lambda data, password, saved_password: answer)
    monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(b'{"password": null}\n%PDF')))
    stdout = io.TextIOWrapper(io.BytesIO())
    monkeypatch.setattr(sys, "stdout", stdout)
    assert pdf_child.main(["0", "0"]) == 0
    return stdout.buffer.getvalue()


def test_the_child_locks_core_dumps_before_reading(monkeypatch):
    calls: list[str] = []
    _child_answer(monkeypatch, {"text": "ok", "opened": None}, calls)
    assert calls == ["limit", "no_core_dump"]


@pytest.mark.skipif(sys.platform != "linux", reason="o prctl é do Linux")
def test_the_child_is_not_dumpable():
    """Fora do alcance de qualquer coletor de core, mesmo um que ignore o limite (PR_GET_DUMPABLE = 3)."""
    probe = (
        "import ctypes; from financeiro.services.invoices import pdf_child; pdf_child._no_core_dump(); "
        "print(ctypes.CDLL(None).prctl(3, 0, 0, 0, 0))"
    )
    done = subprocess.run(  # noqa: S603 (comando fixo)
        [sys.executable, "-I", "-c", probe], capture_output=True, env={}, check=False, timeout=30
    )
    assert done.stdout.strip() == b"0", done.stderr.decode()[-300:]


def test_an_answer_past_the_ceiling_is_too_heavy(monkeypatch):
    """Um texto que passa nas travas de linha mas infla no JSON (12 bytes por emoji) não volta ao servidor."""
    monkeypatch.setattr(pdf_child, "MAX_ANSWER_BYTES", 2_000)
    heavy = {"text": "\U0001f600" * 200, "opened": None}  # 200 caracteres, 2.400 bytes no JSON
    assert json.loads(_child_answer(monkeypatch, heavy)) == {"refused": "too_heavy"}


def test_a_normal_answer_passes_the_ceiling(monkeypatch):
    answer = {"text": SAMPLE, "opened": "saved"}
    assert json.loads(_child_answer(monkeypatch, answer)) == answer


def test_the_ceiling_fits_any_ascii_text_the_line_limits_accept():
    assert pdf_child.MAX_ANSWER_BYTES == 8 * MIB
    assert pdf_child.MAX_ANSWER_BYTES > MAX_LINES * (MAX_LINE_CHARS + 2) + 64  # o "\n" escapado tem 2 bytes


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
    _in_process(monkeypatch)
    monkeypatch.setattr("financeiro.services.invoices.pdf_child.PdfReader", lambda _data: _FakeReader(text))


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
    _in_process(monkeypatch)
    monkeypatch.setattr("financeiro.services.invoices.pdf_child.PdfReader", lambda _data: reader)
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


def _outcomes(caplog) -> list[str]:
    return [record.getMessage().split()[3] for record in caplog.records if record.name == pdf.__name__]


def test_a_pdf_past_the_cpu_limit_is_refused_in_seconds(caplog):
    """Sem teto, o pypdf leva ~10 s neste PDF até a recusa por linha longa; os 2 s de CPU o cortam antes."""
    started = time.perf_counter()
    with caplog.at_level(logging.INFO, logger=pdf.__name__):
        assert _error(wide_pdf(5_000, step=10_000)) == ("file", "Não consegui ler este PDF.")
    assert time.perf_counter() - started < 8
    assert _outcomes(caplog) == ["unreadable"]


def test_a_pdf_past_the_memory_limit_is_refused_and_a_real_invoice_fits(monkeypatch, caplog):
    """A fatura precisa de ~62 MiB (o próprio Python com o pypdf); este PDF, de ~118 MiB.

    O teto de 90 MiB deixa ~28 MiB de folga para cada lado: outro Python (o do runner do GitHub, por exemplo)
    pode abrir o filho com alguns MiB a mais ou a menos.
    """
    monkeypatch.setattr(pdf, "LIMITS", Limits(memory_bytes=90 * MIB, cpu_seconds=30))
    with caplog.at_level(logging.INFO, logger=pdf.__name__):
        assert _error(wide_pdf(5_000, step=10_000)) == ("file", "Não consegui ler este PDF.")
        assert read_pdf_text(inter_pdf(SAMPLE), password=None, saved_password=None).text
    assert _outcomes(caplog) == ["too_heavy", "ok"]


def test_a_reading_past_the_wall_clock_is_refused(monkeypatch):
    monkeypatch.setattr(pdf, "LIMITS", Limits(wall_seconds=0.01))  # só abrir o filho já leva ~0,08 s
    assert _error(inter_pdf(SAMPLE)) == ("file", "Não consegui ler este PDF.")


def test_the_hackers_merge_pdf_is_refused_in_seconds(caplog):
    """Sem teto, o pypdf levava ~7 s e ~112 MB do servidor neste PDF; os 2 s de CPU do filho o cortam."""
    started = time.perf_counter()
    with caplog.at_level(logging.INFO, logger=pdf.__name__):
        assert _error(merge_pdf(20_000)) == ("file", "Não consegui ler este PDF.")
    assert time.perf_counter() - started < 8
    assert _outcomes(caplog) == ["unreadable"]


def test_the_hackers_30_page_wide_pdf_stops_at_the_first_page():
    started = time.perf_counter()
    assert _error(wide_pdf(800, pages=30, step=10_000)) == (
        "file",
        "O PDF tem linhas longas demais para uma fatura ou um extrato.",
    )
    assert time.perf_counter() - started < 5


def test_a_pdf_close_to_the_upload_limit_is_read_with_the_production_limits(client, card):
    """Uma fatura pode trazer imagens: perto dos 5 MB da API, ela ainda cabe nos tetos do filho."""
    data = with_image(invoice_pdf(UBER, LOJA), 4_800_000)
    assert 4_500_000 < len(data) < 5 * MIB
    response = upload(client, card["id"], data)
    assert response.status_code == 201, response.text
    assert [line["description"] for line in response.json()["lines"]] == ["UBER *TRIP", "LOJA NOVA"]


def test_a_pdf_that_exhausts_the_reader_gets_422_and_the_server_keeps_answering(client, card):
    response = upload(client, card["id"], wide_pdf(5_000, step=10_000))
    assert response.status_code == 422, response.text
    assert response.json()["errors"] == [{"field": "file", "message": "Não consegui ler este PDF."}]
    assert client.get("/api/health").status_code == 200
