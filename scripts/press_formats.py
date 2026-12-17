"""In-memory, read-only fallbacks for binary Hangul 5 and text PDFs.

Only called for approved public press-release downloads. Never use a preview
stream as the body of an HWP file, extract embedded objects or perform OCR.
본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
"""
import io
import re
import struct
import zlib

_INPUT_LIMIT = 6_000_000
_EXPANDED_LIMIT = 8_000_000
_TEXT_LIMIT = 500_000
_OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
# Hancom HWP 5.0 file specification, tables 3, 6 and HWPTAG_PARA_TEXT.
_PROTECTED = sum(1 << bit for bit in (1, 2, 4, 8, 10, 13))
_PARA_TEXT = 67


def _paragraph(data):
    # Each extended/inline control uses eight UTF-16 units. Its payload may
    # contain arbitrary binary bytes, so remove controls before decoding.
    if len(data) % 2:
        raise ValueError("Truncated paragraph")
    start = offset = 0
    clean = bytearray()
    while offset < len(data):
        code = struct.unpack_from("<H", data, offset)[0]
        if code >= 32:
            offset += 2
            continue
        clean.extend(data[start:offset])
        if 1 <= code <= 23 and code not in (10, 13):
            if struct.unpack_from("<H", data, offset + 14)[0] != code:
                raise ValueError("Broken paragraph control")
            offset += 16
        else:
            offset += 2
        if code in (9, 11, 30, 31):
            clean.extend(b" \x00")
        elif code in (10, 13):
            clean.extend(b"\n\x00")
        elif code == 24:
            clean.extend(b"-\x00")
        start = offset
    clean.extend(data[start:])
    return clean.decode("utf-16-le").strip()


def _section(data):
    offset = 0
    while offset < len(data):
        record = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        size = record >> 20
        if size == 0xfff:
            size = struct.unpack_from("<I", data, offset)[0]
            offset += 4
        if size > len(data) - offset:
            raise ValueError("Short HWP record")
        if record & 0x3ff == _PARA_TEXT:
            line = _paragraph(data[offset:offset + size])
            if line:
                yield line
        offset += size


def _inflate(data, budget):
    stream = zlib.decompressobj(-15)
    raw = stream.decompress(data, budget + 1)
    if len(raw) > budget or not stream.eof:
        raise ValueError("Invalid or oversized HWP section")
    # Some writers append the gzip CRC32 and uncompressed byte count.
    if stream.unused_data and stream.unused_data != struct.pack("<II", zlib.crc32(raw), len(raw)):
        raise ValueError("Invalid HWP section trailer")
    return raw


def _hwp(data):
    import olefile

    with olefile.OleFileIO(io.BytesIO(data), raise_defects=olefile.DEFECT_INCORRECT) as doc:
        if doc.get_size("FileHeader") != 256:
            return ""
        header = doc.openstream("FileHeader").read()
        version, flags = struct.unpack_from("<II", header, 32)
        if (header[:32].rstrip(b"\0") != b"HWP Document File" or version >> 24 != 5
                or flags & _PROTECTED):
            return ""
        sections = [path for path in doc.listdir() if len(path) == 2 and path[0] == "BodyText"
                    and re.fullmatch(r"Section[0-9]+", path[1])]
        if not 1 <= len(sections) <= 40:
            return ""
        names = [["BodyText", f"Section{i}"] for i in range(len(sections))]
        if sorted(sections) != sorted(names):
            return ""
        remaining = _EXPANDED_LIMIT
        paragraphs = []
        for name in names:
            size = doc.get_size(name)
            if not 0 < size <= len(data):
                return ""
            blob = doc.openstream(name).read()
            if len(blob) != size:
                return ""
            raw = _inflate(blob, remaining) if flags & 1 else blob
            remaining -= len(raw)
            if remaining < 0:
                return ""
            paragraphs.extend(_section(raw))
        return "\n\n".join(paragraphs)


def _pdf(data):
    from pypdf import PdfReader, apply_configuration

    # Apply per-context limits, without changing other collectors' settings.
    with apply_configuration(
        maximum_declared_stream_length=_INPUT_LIMIT,
        array_based_stream_maximum_output_length=_EXPANDED_LIMIT,
        lzw_maximum_output_length=_EXPANDED_LIMIT,
        run_length_maximum_output_length=_EXPANDED_LIMIT,
        zlib_maximum_output_length=_EXPANDED_LIMIT,
        brotli_maximum_output_length=_EXPANDED_LIMIT,
        stream_decoding_work_maximum_length=2 * _EXPANDED_LIMIT,
        stream_parsing_work_maximum_count=250_000,
        page_tree_maximum_entries=512,
        xform_maximum_invocations_per_extraction=256,
        jbig2dec_binary=None,
    ):
        reader = PdfReader(io.BytesIO(data), strict=True, xref_stream_maximum_entries=80_000)
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 80:
            return ""
        remaining = _EXPANDED_LIMIT
        pages = []
        for page in reader.pages:
            contents = page.get_contents()
            if contents is None:
                continue
            remaining -= len(contents.get_data())
            if remaining < 0:
                return ""
            text = page.extract_text().strip()
            if text:
                pages.append(text)
        return "\n\n".join(pages)


def extract_attachment(data: bytes, ext: str) -> str:
    """Return only readable Korean body text. Fail closed on any parser error."""
    if not data or len(data) > _INPUT_LIMIT:
        return ""
    try:
        if ext.lower() == ".hwp" and data.startswith(_OLE):
            text = _hwp(data)
        elif ext.lower() == ".pdf" and data.startswith(b"%PDF-"):
            text = _pdf(data)
        else:
            return ""
    except Exception:
        # Unreadable streams and unsupported document features have no common
        # exception type across the two libraries. Never return a partial body.
        return ""
    if len(text) > _TEXT_LIMIT or "\x00" in text or "\ufffd" in text:
        return ""
    if len(re.findall("[가-힣]", text)) < 30:
        return ""
    return text
