"""Faturas sintéticas no formato do Inter, para os testes. Nenhum dado aqui é real.

Uso no E2E: `python -m tests.invoice_samples <saída.pdf> <senha>` grava uma fatura com senha.
"""

import io
import re
import sys
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    IndirectObject,
    NameObject,
    NumberObject,
)

DESCRIPTION_COLUMN = 19
BENEFICIARY_COLUMN = 80
VALUE_COLUMN = 105
LINES_PER_PAGE = 45
PAGE_WIDTH, PAGE_HEIGHT = 446, 632
SEGMENT = re.compile(r"\S+(?: \S+)*")  # trechos separados por 2 ou mais espaços
MINUS_CODE = 127


def _pad(text: str, column: int) -> str:
    return text + " " * max(2, column - len(text))


def row(date_text: str, description: str, value: str, *, credit: bool = False) -> str:
    """Uma linha de lançamento como o Inter imprime: data, descrição, beneficiário e valor."""
    text = _pad(_pad(f" {date_text}", DESCRIPTION_COLUMN) + description, BENEFICIARY_COLUMN) + "-"
    return _pad(text, VALUE_COLUMN) + (f"+ {value}" if credit else value)


def inter_text(sections: list[tuple[str, list[str], str]], *, due: str = "12/10/2026") -> str:
    """Texto de uma fatura; cada seção é (número "1111****2222", linhas de `row`, total "R$ 1,00")."""
    lines = [
        "Resumo da fatura",
        _pad("         Total da sua fatura", 60) + "Data de Vencimento",
        _pad("         R$ 0,00", 60) + due,
        "",
        "Despesas da fatura",
    ]
    for number, rows, total in sections:
        lines += ["", f" CARTÃO {number}", "", " Data          Movimentação          Beneficiário     Valor"]
        lines += rows
        lines += [_pad(f" Total CARTÃO {number}", VALUE_COLUMN) + total]
    lines += [
        "",
        "Próxima fatura",
        _pad(" GAMES *LOJA (Parcela 02 de 02)", 60) + "R$ 39,34",
        "",
        "Fale com a gente: www.bancointer.com.br · Banco Inter",
    ]
    return "\n".join(lines)


def _pdf_string(text: str) -> bytes:
    raw = text.replace("\u2212", chr(MINUS_CODE)).encode("cp1252")
    return b"(" + raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)") + b")"


def _draw(lines: list[str], height: int = PAGE_HEIGHT) -> bytes:
    ops = []
    for index, line in enumerate(lines):
        for segment in SEGMENT.finditer(line):
            x = 15 + segment.start() * 3.6
            y = height - 32 - index * 12
            ops.append(b"BT /F1 7 Tf %.1f %d Td %s Tj ET" % (x, y, _pdf_string(segment.group())))
    return b"\n".join(ops)


def inter_pdf(text: str, *, password: str | None = None, extra_pages: int = 0) -> bytes:
    """PDF com o texto desenhado em colunas, lido de volta pelo pypdf no modo layout."""
    lines = text.splitlines()
    pages = [lines[start : start + LINES_PER_PAGE] for start in range(0, max(len(lines), 1), LINES_PER_PAGE)]
    return pdf_from_pages(pages, password=password, extra_pages=extra_pages)


def _font(writer: PdfWriter) -> IndirectObject:
    return writer._add_object(
        DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
                NameObject("/Encoding"): DictionaryObject(
                    {
                        NameObject("/Type"): NameObject("/Encoding"),
                        NameObject("/BaseEncoding"): NameObject("/WinAnsiEncoding"),
                        # O cp1252 não tem o sinal de menos (U+2212) que o PicPay usa: vai no código 127.
                        NameObject("/Differences"): ArrayObject(
                            [NumberObject(MINUS_CODE), NameObject("/minus")]
                        ),
                    }
                ),
            }
        )
    )


def _add_page(writer: PdfWriter, font: IndirectObject, content: bytes, height: int) -> None:
    page = writer.add_blank_page(width=PAGE_WIDTH, height=height)
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
    )
    stream = DecodedStreamObject()
    stream.set_data(content)
    page[NameObject("/Contents")] = writer._add_object(stream)


def wide_pdf(jumps: int, *, pages: int = 1, step: int = 1_000) -> bytes:
    """O PDF "largo" do hacker (H-I-1): no modo layout, cada salto para a direita vira uma fila de espaços.

    O pypdf monta esse texto com um custo que cresce com o quadrado do tamanho dele.
    """
    writer = PdfWriter()
    font = _font(writer)
    content = b"BT /F1 7 Tf 15 600 Td (a) Tj" + b" %d 0 Td (a) Tj" % step * jumps + b" ET"
    for _ in range(pages):
        _add_page(writer, font, content, PAGE_HEIGHT)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def merge_pdf(groups: int, *, pages: int = 1) -> bytes:
    """O PDF "merge" do hacker (H-I-1 da rodada 17): letras enormes em diagonal, cada uma num bloco próprio.

    No modo layout, o pypdf junta os blocos que se sobrepõem, com um custo que cresce com o número deles.
    """
    writer = PdfWriter()
    font = _font(writer)
    content = b"".join(b"BT /F1 100000 Tf %d %d Td (a) Tj ET " % (i, 50_000 - i) for i in range(groups))
    for _ in range(pages):
        _add_page(writer, font, content, PAGE_HEIGHT)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def with_image(pdf: bytes, size: int) -> bytes:
    """O mesmo PDF com uma imagem de uns `size` bytes, sem compressão, desenhada na primeira página.

    É como uma fatura com logotipo ou foto: pesa no arquivo, mas a leitura do texto não decodifica a imagem.
    """
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf)))
    side = int((size / 3) ** 0.5)
    image = DecodedStreamObject()
    image.set_data(bytes(side * side * 3))
    image.update(
        {
            NameObject("/Type"): NameObject("/XObject"),
            NameObject("/Subtype"): NameObject("/Image"),
            NameObject("/Width"): NumberObject(side),
            NameObject("/Height"): NumberObject(side),
            NameObject("/ColorSpace"): NameObject("/DeviceRGB"),
            NameObject("/BitsPerComponent"): NumberObject(8),
        }
    )
    page = writer.pages[0]
    page["/Resources"][NameObject("/XObject")] = DictionaryObject(
        {NameObject("/Im1"): writer._add_object(image)}
    )
    contents = page.get_contents()
    contents.set_data(contents.get_data() + b"\nq 100 0 0 100 400 700 cm /Im1 Do Q\n")
    page.replace_contents(contents)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def pdf_from_pages(pages: list[list[str]], *, password: str | None = None, extra_pages: int = 0) -> bytes:
    """Uma página de PDF por lista de linhas (a página cresce se as linhas não couberem)."""
    writer = PdfWriter()
    font = _font(writer)
    for lines in pages:
        height = max(PAGE_HEIGHT, 52 + len(lines) * 12)
        _add_page(writer, font, _draw(lines, height), height)
    for _ in range(extra_pages):
        writer.add_blank_page(width=PAGE_WIDTH, height=PAGE_HEIGHT)
    if password is not None:
        writer.encrypt(user_password=password, algorithm="AES-256")
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


UBER = row("05 de set. 2026", "UBER *TRIP", "R$ 23,90")
LOJA = row("06 de set. 2026", "LOJA NOVA", "R$ 50,00")
PAYMENT = row("07 de set. 2026", "PAGAMENTO ON LINE", "R$ 100,00", credit=True)


def invoice_pdf(
    *rows: str, total: str = "R$ 73,90", due: str = "12/10/2026", password: str | None = None
) -> bytes:
    """Fatura de um cartão só, já em PDF."""
    return inter_pdf(inter_text([("1111****2222", list(rows), total)], due=due), password=password)


def upload(client, card_id: int, pdf: bytes, **form: str):
    return client.post(
        "/api/invoice-imports",
        data={"card_id": str(card_id), **form},
        files={"file": ("fatura.pdf", pdf, "application/pdf")},
    )


E2E_INVOICE = inter_text(
    [
        (
            "1111****2222",
            [
                row("05 de set. 2026", "UBER *TRIP", "R$ 23,90"),
                row("06 de set. 2026", "LOJA DESCONHECIDA", "R$ 50,00"),
            ],
            "R$ 73,90",
        )
    ]
)

if __name__ == "__main__":
    output, password = Path(sys.argv[1]), sys.argv[2]
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(inter_pdf(E2E_INVOICE, password=password))
