"""Checks a picture uploaded from the admin page and rebuilds it from its essential parts.

No image library here on purpose: decoding untrusted pictures in C code is where image
libraries keep having security holes. The admin page has already redrawn the picture on the
person's own device, so only a plain JPEG or PNG arrives. This walks the file's structure in
plain Python, keeps only the parts needed to draw it, and drops everything else: location and
camera data, comments, embedded thumbnails and anything tacked on after the end.
"""
import re
import struct
import zlib

MAX_SIDE = 4096


class BadPicture(ValueError):
    """The message is shown to the person who uploaded it."""


def clean_picture(data: bytes) -> tuple[bytes, str]:
    """(rebuilt file, extension). Raises BadPicture for anything but a sound JPEG or PNG."""
    try:
        if data.startswith(b"\xff\xd8"):
            return _jpeg(data), ".jpg"
        if data.startswith(PNG_START):
            return _png(data), ".png"
    except (IndexError, struct.error):
        raise BadPicture("That picture is damaged or cut short.") from None
    raise BadPicture("Only JPEG and PNG pictures can be stored.")


def _size(width: int, height: int):
    if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE):
        raise BadPicture(f"That picture is too large (at most {MAX_SIDE} pixels a side).")


# ---- JPEG ----
SOF = {0xC0, 0xC1, 0xC2}  # baseline, extended, progressive: what browsers write and show
KEEP = SOF | {0xC4, 0xDB, 0xDD, 0xDA}  # + Huffman tables, quantization, restart interval, scan
# The next real marker inside scan data (FF00 is a literal FF; FFD0-D7 are restart marks).
SCAN_END = re.compile(rb"\xff+[^\x00\xd0-\xd7\xff]")


def _jpeg(d: bytes) -> bytes:
    out = [b"\xff\xd8"]
    i, sized, scanned = 2, False, False
    while True:
        if d[i] != 0xFF:
            raise BadPicture("That picture is damaged or cut short.")
        while d[i] == 0xFF:
            i += 1
        marker = d[i]
        i += 1
        if marker == 0xD9:
            break
        (length,) = struct.unpack_from(">H", d, i)
        body = d[i : i + length]
        if length < 2 or len(body) != length:
            raise BadPicture("That picture is damaged or cut short.")
        i += length
        if marker in SOF:
            if sized:
                raise BadPicture("That picture is damaged or cut short.")
            height, width = struct.unpack_from(">HH", body, 3)
            _size(width, height)
            sized = True
        # Adobe's APP14 says how the colors are stored; without it some JPEGs show wrong.
        adobe = marker == 0xEE and body[2:7] == b"Adobe" and length == 14
        if marker in KEEP or adobe:
            out += [bytes((0xFF, marker)), body]
        elif 0xC0 <= marker <= 0xCF:
            raise BadPicture("That kind of JPEG isn't supported.")
        if marker == 0xDA:
            end = SCAN_END.search(d, i)
            if not sized or not end:
                raise BadPicture("That picture is damaged or cut short.")
            out.append(d[i : end.start()])
            i, scanned = end.start(), True
    if not scanned:
        raise BadPicture("That picture is damaged or cut short.")
    return b"".join(out) + b"\xff\xd9"


# ---- PNG ----
PNG_START = b"\x89PNG\r\n\x1a\n"
PNG_KEEP = {b"IHDR", b"PLTE", b"tRNS", b"sRGB", b"gAMA", b"IDAT", b"IEND"}


def _png(d: bytes) -> bytes:
    out, i, kinds = [PNG_START], 8, []
    while not kinds or kinds[-1] != b"IEND":
        length, kind = struct.unpack_from(">I4s", d, i)
        body = d[i + 8 : i + 8 + length]
        (crc,) = struct.unpack_from(">I", d, i + 8 + length)
        if len(body) != length or crc != zlib.crc32(kind + body):
            raise BadPicture("That picture is damaged or cut short.")
        if (kind == b"IHDR") != (not kinds):
            raise BadPicture("That picture is damaged or cut short.")
        if kind == b"IHDR":
            _size(*struct.unpack_from(">II", body))
        if kind in PNG_KEEP:
            out.append(d[i : i + 12 + length])
        i += 12 + length
        kinds.append(kind)
    if b"IDAT" not in kinds:
        raise BadPicture("That picture is damaged or cut short.")
    return b"".join(out)
