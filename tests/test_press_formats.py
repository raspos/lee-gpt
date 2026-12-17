"""Binary and text PDF fallback checks. No downloads required."""
import io
from pathlib import Path
import struct
import sys
import zlib

import olefile
import pypdf
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import press_formats as formats  # noqa: E402


SENTENCE = "이 자료는 대한민국 정부 부처에서 발표한 정책 후속조치에 관한 보도자료입니다."
HEADER = struct.pack("<32sII216x", b"HWP Document File", 0x05010100, 0)


def record(blob, tag=67):
    if len(blob) < 0xfff:
        return struct.pack("<I", tag | (len(blob) << 20)) + blob
    return struct.pack("<II", tag | (0xfff << 20), len(blob)) + blob


def compressed(data):
    encoder = zlib.compressobj(wbits=-15)
    return encoder.compress(data) + encoder.flush() + struct.pack("<II", zlib.crc32(data), len(data))


def fake_hwp(monkeypatch, streams, flags=0, header=HEADER):
    parts = {"FileHeader": header[:36] + struct.pack("<I", flags) + header[40:],
             "PrvText": (SENTENCE * 3).encode("utf-16-le"), **streams}

    class OLE:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def listdir(self):
            return [k.split("/") for k in parts]

        def get_size(self, name):
            return len(self.openstream(name).getvalue())

        def openstream(self, name):
            return io.BytesIO(parts[name if isinstance(name, str) else "/".join(name)])

    monkeypatch.setattr(olefile, "OleFileIO", lambda *args, **kwargs: OLE())
    return formats.extract_attachment(formats._OLE + bytes(12_000), ".hwp")


@pytest.mark.parametrize("compressed_file", [True, False])
def test_binary_hwp_sections_controls_and_long_records(monkeypatch, compressed_file):
    # A control may carry undecodable bytes, task text must survive them.
    control = struct.pack("<H12sH", 2, b"dces\x00\xd8", 2)
    tab = struct.pack("<H12sH", 9, b"", 9)
    encode = compressed if compressed_file else bytes
    first = record(b"metadata", 66) + record(control + "제목".encode("utf-16-le") + tab +
                                             (SENTENCE + "\r").encode("utf-16-le"))
    last = "둘째 단락" + SENTENCE * 70
    actual = fake_hwp(monkeypatch, {"BodyText/Section1": encode(record(last.encode("utf-16-le"))),
                                   "BodyText/Section0": encode(first)}, int(compressed_file))
    assert actual == "제목 " + SENTENCE + "\n\n" + last


@pytest.mark.parametrize("flag", [2, 4, 16, 256, 1024, 8192])
def test_no_protected_stream(monkeypatch, flag):
    assert not fake_hwp(monkeypatch, {"BodyText/Section0": record(SENTENCE.encode("utf-16-le"))}, flag)


def test_bad_body_does_not_leak_preview_or_earlier_sections(monkeypatch):
    valid = record(SENTENCE.encode("utf-16-le"))
    assert not fake_hwp(monkeypatch, {})
    assert not fake_hwp(monkeypatch, {"BodyText/Section1": valid})
    assert not fake_hwp(monkeypatch, {"BodyText/Section0": valid}, header=bytes(256))
    for bad in (valid[:-1], valid + b"x", valid + record(b"\x02\x00"), valid + record(b"\x01")):
        assert not fake_hwp(monkeypatch, {"BodyText/Section0": valid, "BodyText/Section1": bad})
    zipped = compressed(valid)
    for stream in (zipped[:-1], zipped[:-11], zipped + b"not a trailer"):
        assert not fake_hwp(monkeypatch, {"BodyText/Section0": stream}, 1)
    monkeypatch.setattr(formats, "_EXPANDED_LIMIT", len(valid))
    assert not fake_hwp(monkeypatch, {"BodyText/Section0": zipped, "BodyText/Section1": zipped}, 1)


def pdf_body(encrypted=False, blank=False):
    writer = pypdf.PdfWriter()
    page = writer.add_blank_page(width=400, height=500)
    if not blank:
        # A tiny embedded Unicode map, no external font or network access.
        cmap = DecodedStreamObject()
        cmap.set_data(b"1 beginbfchar\n<41> <AC00>\nendbfchar\n")
        font = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/ToUnicode"): writer._add_object(cmap),
        })
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({NameObject("/F"): writer._add_object(font)})
        })
        contents = DecodedStreamObject()
        contents.set_data(b"BT /F 12 Tf 10 20 Td (" + b"A" * 50 + b") Tj ET")
        page[NameObject("/Contents")] = writer._add_object(contents)
    if encrypted:
        writer.encrypt("test-only")
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def test_pdf_unicode_text_and_isolated_resource_limits():
    initial = pypdf.get_configuration()
    assert formats.extract_attachment(pdf_body(), ".PDF") == "가" * 50
    assert not formats.extract_attachment(pdf_body(encrypted=True), ".pdf")
    assert not formats.extract_attachment(pdf_body(blank=True), ".pdf")
    assert pypdf.get_configuration() == initial


@pytest.mark.parametrize("data,ext", [
    (formats._OLE, ".hwp"), (b"%PDF-1.4", ".pdf"),
    (formats._OLE, ".pdf"), (b"%PDF-1.4", ".hwp"), (b"%PDF-1.4", ".zip"),
    (b"not a release", ".pdf"), (b"%PDF-" + b"x" * 6_000_000, ".pdf"),
])
def test_skip_unreadable_or_mislabelled(data, ext):
    assert not formats.extract_attachment(data, ext)
