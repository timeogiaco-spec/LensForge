# -*- coding: utf-8 -*-
"""Lumix Studio - metadonnees et formats d'export (Python pur, sans bibliotheque externe).

- Reconstruit le bloc EXIF de l'original (appareil, objectif, reglages, date, GPS) en
  mettant a jour : orientation, dimensions, logiciel ("Lumix Studio x.y"), date de modification.
- Insere ce bloc dans un JPEG, un PNG (chunk eXIf) ou un WebP (chunk EXIF).
- Ecrit des PDF (image JPEG) et des TIFF (RGB non compresse).
- HEIF : seulement si Pillow + pillow-heif sont installes (inclus dans le .exe).
"""
import struct
import time
import zlib

TYPE_SIZE = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}
TYPE_FMT = {3: "H", 4: "I", 8: "h", 9: "i", 11: "f", 12: "d"}
DROP_IFD0 = {0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0111, 0x0115, 0x0116, 0x0117, 0x011C,
             0x0201, 0x0202, 0x8769, 0x8825, 0x0112, 0x0131, 0x0132, 0x014A}
DROP_EXIF = {0x927C, 0xA005, 0xA002, 0xA003}   # MakerNote (offsets internes), interop, dimensions


# --------------------------------------------------------------------- lecture
def _read_ifd(t, e, off):
    out = []
    try:
        n = struct.unpack(e + "H", t[off:off + 2])[0]
    except struct.error:
        return out, 0
    for i in range(n):
        p = off + 2 + 12 * i
        if p + 12 > len(t):
            break
        tag, typ, cnt = struct.unpack(e + "HHI", t[p:p + 8])
        size = TYPE_SIZE.get(typ, 0) * cnt
        if not size or size > 1 << 20:
            continue
        raw = t[p + 8:p + 8 + size] if size <= 4 else t[struct.unpack(e + "I", t[p + 8:p + 12])[0]:][:size]
        if len(raw) < size:
            continue
        out.append([tag, typ, cnt, _to_le(raw, typ, cnt, e)])
    nxt_p = off + 2 + 12 * n
    nxt = struct.unpack(e + "I", t[nxt_p:nxt_p + 4])[0] if nxt_p + 4 <= len(t) else 0
    return out, nxt


def _to_le(raw, typ, cnt, e):
    if e == "<" or TYPE_SIZE[typ] == 1:
        return bytes(raw)
    if typ in (5, 10):
        f = "I" if typ == 5 else "i"
        vals = struct.unpack(">" + f * (2 * cnt), raw)
        return struct.pack("<" + f * (2 * cnt), *vals)
    f = TYPE_FMT[typ]
    return struct.pack("<" + f * cnt, *struct.unpack(">" + f * cnt, raw))


def parse(tiff):
    """-> {"ifd0": [...], "exif": [...], "gps": [...]} (valeurs en petit-boutiste)"""
    res = {"ifd0": [], "exif": [], "gps": []}
    if not tiff or len(tiff) < 8 or tiff[:2] not in (b"II", b"MM"):
        return res
    e = "<" if tiff[:2] == b"II" else ">"
    ifd0_off = struct.unpack(e + "I", tiff[4:8])[0]
    ifd0, _ = _read_ifd(tiff, e, ifd0_off)
    res["ifd0"] = ifd0
    for tag, typ, cnt, raw in ifd0:
        if tag in (0x8769, 0x8825) and len(raw) >= 4:
            off = struct.unpack("<I", raw[:4])[0]
            res["exif" if tag == 0x8769 else "gps"], _ = _read_ifd(tiff, e, off)
    return res


def from_jpeg(data):
    """Bloc TIFF de l'EXIF d'un JPEG (ou None)."""
    if data[:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            return None
        m = data[i + 1]
        if m in (0xDA, 0xD9):
            return None
        ln = struct.unpack(">H", data[i + 2:i + 4])[0]
        if m == 0xE1 and data[i + 4:i + 10] == b"Exif\x00\x00":
            return data[i + 10:i + 2 + ln]
        i += 2 + ln
    return None


# --------------------------------------------------------------------- ecriture
def _ascii(s):
    b = s.encode("utf-8", "replace")[:250] + b"\x00"
    return [2, len(b), b]


def _long(v):
    return [4, 1, struct.pack("<I", v)]


def _short(v):
    return [3, 1, struct.pack("<H", v)]


def build(original_tiff, width, height, software, keep=True, remove_gps=False):
    """Bloc TIFF/EXIF (petit-boutiste) pret a inserer."""
    src = parse(original_tiff) if (keep and original_tiff) else {"ifd0": [], "exif": [], "gps": []}
    now = time.strftime("%Y:%m:%d %H:%M:%S")
    ifd0 = {t: [ty, c, r] for t, ty, c, r in src["ifd0"] if t not in DROP_IFD0}
    ifd0[0x0112] = _short(1)
    ifd0[0x0131] = _ascii(software)
    ifd0[0x0132] = _ascii(now)
    exif = {t: [ty, c, r] for t, ty, c, r in src["exif"] if t not in DROP_EXIF}
    exif[0xA002] = _long(width)
    exif[0xA003] = _long(height)
    if 0x9000 not in exif:
        exif[0x9000] = [7, 4, b"0232"]
    gps = {} if remove_gps else {t: [ty, c, r] for t, ty, c, r in src["gps"]}

    def ifd_size(d):
        return 2 + 12 * len(d) + 4 + sum(len(v[2]) + (len(v[2]) & 1) for v in d.values() if len(v[2]) > 4)

    ifd0[0x8769] = _long(0)
    if gps:
        ifd0[0x8825] = _long(0)
    off0 = 8
    off_exif = off0 + ifd_size(ifd0)
    off_gps = off_exif + ifd_size(exif)
    ifd0[0x8769] = _long(off_exif)
    if gps:
        ifd0[0x8825] = _long(off_gps)

    def write(d, off):
        entries = sorted(d.items())
        head = struct.pack("<H", len(entries))
        data = b""
        data_off = off + 2 + 12 * len(entries) + 4
        for tag, (typ, cnt, raw) in entries:
            if len(raw) <= 4:
                head += struct.pack("<HHI", tag, typ, cnt) + raw.ljust(4, b"\x00")
            else:
                head += struct.pack("<HHII", tag, typ, cnt, data_off + len(data))
                data += raw + (b"\x00" if len(raw) & 1 else b"")
        return head + struct.pack("<I", 0) + data

    out = b"II*\x00" + struct.pack("<I", off0) + write(ifd0, off0) + write(exif, off_exif)
    if gps:
        out += write(gps, off_gps)
    return out


def jpeg_with_exif(jpeg, tiff):
    if not tiff or jpeg[:2] != b"\xff\xd8":
        return jpeg
    payload = b"Exif\x00\x00" + tiff
    if len(payload) + 2 > 65535:
        return jpeg
    # retire un eventuel EXIF existant
    i, body = 2, jpeg
    while i + 4 <= len(jpeg) and jpeg[i] == 0xFF and jpeg[i + 1] not in (0xDA, 0xD9):
        ln = struct.unpack(">H", jpeg[i + 2:i + 4])[0]
        if jpeg[i + 1] == 0xE1 and jpeg[i + 4:i + 10] == b"Exif\x00\x00":
            body = jpeg[:i] + jpeg[i + 2 + ln:]
            break
        i += 2 + ln
    return body[:2] + b"\xff\xe1" + struct.pack(">H", len(payload) + 2) + payload + body[2:]


def _png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def png_with_exif(png, tiff, software):
    if png[:8] != b"\x89PNG\r\n\x1a\n":
        return png
    p = 8
    ln = struct.unpack(">I", png[p:p + 4])[0]
    end_ihdr = p + 12 + ln
    extra = _png_chunk(b"tEXt", b"Software\x00" + software.encode("latin-1", "replace"))
    if tiff:
        extra += _png_chunk(b"eXIf", tiff)
    return png[:end_ihdr] + extra + png[end_ihdr:]


def webp_with_exif(webp, tiff, width, height):
    if not tiff or webp[:4] != b"RIFF" or webp[8:12] != b"WEBP":
        return webp
    chunks, p = [], 12
    while p + 8 <= len(webp):
        kind, size = webp[p:p + 4], struct.unpack("<I", webp[p + 4:p + 8])[0]
        chunks.append((kind, webp[p + 8:p + 8 + size]))
        p += 8 + size + (size & 1)
    flags = 0x08  # EXIF
    has_alpha = any(k == b"ALPH" for k, _ in chunks) or any(k == b"VP8L" and len(d) > 4 and (d[4] & 0x10) for k, d in chunks)
    if has_alpha:
        flags |= 0x10
    body = b""
    vp8x = struct.pack("<I", flags) + (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little")

    def ch(k, d):
        return k + struct.pack("<I", len(d)) + d + (b"\x00" if len(d) & 1 else b"")

    body += ch(b"VP8X", vp8x)
    for k, d in chunks:
        if k not in (b"VP8X", b"EXIF"):
            body += ch(k, d)
    body += ch(b"EXIF", tiff)
    return b"RIFF" + struct.pack("<I", 4 + len(body)) + b"WEBP" + body


def pdf_from_jpeg(jpeg, width, height, title, software):
    """PDF d'une page contenant l'image (300 dpi)."""
    pw, ph = width * 72.0 / 300, height * 72.0 / 300
    now = time.strftime("D:%Y%m%d%H%M%S")
    esc = lambda s: s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    content = ("q %.2f 0 0 %.2f 0 0 cm /Im0 Do Q" % (pw, ph)).encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        ("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>" % (pw, ph)).encode(),
        ("<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n"
         % (width, height, len(jpeg))).encode() + jpeg + b"\nendstream",
        ("<< /Length %d >>\nstream\n" % len(content)).encode() + content + b"\nendstream",
        ("<< /Title (%s) /Producer (%s) /Creator (%s) /CreationDate (%s) >>" % (esc(title), esc(software), esc(software), now)).encode(),
    ]
    out = b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"
    offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for o in offs:
        out += b"%010d 00000 n \n" % o
    out += b"trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return out


def rgba_to_rgb(rgba):
    n = len(rgba) // 4
    rgb = bytearray(n * 3)
    rgb[0::3] = rgba[0::4]
    rgb[1::3] = rgba[1::4]
    rgb[2::3] = rgba[2::4]
    return bytes(rgb)


def tiff_from_rgba(rgba, width, height, software, make=None, model=None):
    """TIFF RVB 8 bits non compresse, avec appareil, logiciel et date."""
    rgb = rgba_to_rgb(rgba)
    asc = lambda t: (str(t).encode("ascii", "replace") + b"\x00")
    texts = [(271, make), (272, model), (305, software), (306, time.strftime("%Y:%m:%d %H:%M:%S"))]
    texts = [(t, asc(v)) for t, v in texts if v]
    n_tags = 12 + len(texts)
    ifd_off = 8
    data_off = ifd_off + 2 + 12 * n_tags + 4
    bps = struct.pack("<HHH", 8, 8, 8)
    res = struct.pack("<II", 300, 1)
    extra = bps + res + res
    o_bps, o_xr, o_yr = data_off, data_off + 6, data_off + 14
    txt_tags = []
    for tag, v in texts:
        if len(v) <= 4:
            txt_tags.append((tag, 2, len(v), v.ljust(4, b"\x00")))
        else:
            txt_tags.append((tag, 2, len(v), data_off + len(extra)))
            extra += v
            if len(extra) & 1:
                extra += b"\x00"
    img_off = data_off + len(extra)
    img_off += img_off & 1
    tags = [
        (256, 4, 1, width), (257, 4, 1, height), (258, 3, 3, o_bps), (259, 3, 1, 1), (262, 3, 1, 2),
        (273, 4, 1, img_off), (277, 3, 1, 3), (278, 4, 1, height), (279, 4, 1, len(rgb)),
        (282, 5, 1, o_xr), (283, 5, 1, o_yr), (296, 3, 1, 2),
    ] + txt_tags
    tags.sort(key=lambda t: t[0])
    head = b"II*\x00" + struct.pack("<I", ifd_off) + struct.pack("<H", n_tags)
    for tag, typ, cnt, val in tags:
        if isinstance(val, bytes):
            head += struct.pack("<HHI", tag, typ, cnt) + val
        elif typ == 3 and cnt == 1:
            head += struct.pack("<HHIHH", tag, typ, cnt, val, 0)
        else:
            head += struct.pack("<HHII", tag, typ, cnt, val)
    head += struct.pack("<I", 0) + extra
    head += b"\x00" * (img_off - len(head))
    return head + rgb


def heif_available():
    try:
        import pillow_heif  # noqa
        from PIL import Image  # noqa
        return True
    except Exception:  # noqa
        return False


def heif_from_rgba(rgba, width, height, quality, tiff):
    import pillow_heif
    from PIL import Image
    pillow_heif.register_heif_opener()
    import io
    im = Image.frombuffer("RGBA", (width, height), rgba, "raw", "RGBA", 0, 1).convert("RGB")
    buf = io.BytesIO()
    kw = {"quality": int(quality)}
    if tiff:
        kw["exif"] = b"Exif\x00\x00" + tiff
    try:
        im.save(buf, format="HEIF", **kw)
    except Exception:  # noqa  (EXIF refuse par la bibliotheque : on enregistre sans)
        buf = io.BytesIO()
        kw.pop("exif", None)
        im.save(buf, format="HEIF", **kw)
    return buf.getvalue()


def jpeg_size(data):
    """(largeur, hauteur) d'un JPEG en lisant l'en-tete SOF."""
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            return None
        m = data[i + 1]
        ln = struct.unpack(">H", data[i + 2:i + 4])[0]
        if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + ln
    return None
