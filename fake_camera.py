# -*- coding: utf-8 -*-
"""Camera Lumix simulee, utilisee par  python lensforge.py --demo
Elle repond comme une vraie camera (cam.cgi) et envoie un retour video en UDP."""
import math
import os
import socket
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import sys
HERE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
FRAME_FILE = os.path.join(HERE, "web", "demo_live.jpg")
CARD_DIR = os.path.join(HERE, "demo_carte", "DCIM", "100_PANA")

STATE = {
    "iso": "640", "shtrspeed": "1451/256", "focal": "1024/256", "whitebalance": "daylight",
    "exposure": "0", "photostyle": "vlog", "focusmode": "mf", "afmode": "1area", "liveviewsize": "qvga",
}
# Valeurs acceptees (la vraie camera arrondit les 1/3 de stop a sa facon)
ACCEPT = {
    "liveviewsize": {"qvga", "vga"},
    "iso": {"auto", "100", "125", "160", "200", "250", "320", "400", "500", "640", "800", "1000",
            "1250", "1600", "2000", "2500", "3200", "4000", "5000", "6400", "8000", "10000", "12800"},
    "shtrspeed": {"%d/256" % math.ceil(k * 256 / 3) for k in range(-15, 40)},
    "focal": {"%d/256" % math.ceil(k * 256 / 3) for k in range(3, 28)},
    "whitebalance": {"auto", "daylight", "cloudy", "shade", "halogen", "flash", "color_temp"},
    "exposure": {str(i) for i in range(-15, 16)},
    "photostyle": {"standard", "vivid", "natural", "flat", "cinelike_d2", "cinelike_v2", "like709", "vlog"},
    "focusmode": {"afs", "afc", "mf"},
    "afmode": {"face", "tracking", "225area", "zone", "1area", "pinpoint"},
}
CAM = {"rec": "off"}
STREAM = {"target": None, "until": 0}


def reply(result="ok", extra=""):
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<camrply><result>%s</result>%s</camrply>'
            % (result, extra))


class FakeHandler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, data, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        # Serveur DLNA de la carte : ContentDirectory Browse
        n = int(self.headers.get("Content-Length") or 0)
        req = self.rfile.read(n).decode("utf-8", "replace")
        oid = (req.split("<ObjectID>")[1].split("</ObjectID>")[0]) if "<ObjectID>" in req else "0"
        host = "127.0.0.1:%d" % self.server.server_address[1]
        if oid == "0":
            didl = '<container id="100_PANA" parentID="0"><dc:title>100_PANA</dc:title></container>'
            total = 1
        else:
            files = sorted(f for f in os.listdir(CARD_DIR) if f.upper().endswith(".JPG")) if os.path.isdir(CARD_DIR) else []
            didl = ""
            for f in files:
                size = os.path.getsize(os.path.join(CARD_DIR, f))
                didl += ('<item id="%s" parentID="100_PANA"><dc:title>%s</dc:title><dc:date>2026-11-28T10:%02d:00</dc:date>'
                         '<upnp:class>object.item.imageItem.photo</upnp:class>'
                         '<res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="240x160">http://%s/thumb/%s</res>'
                         '<res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG" size="%d" resolution="2400x1600">http://%s/DCIM/100_PANA/%s</res>'
                         '</item>') % (f, f[:-4], files.index(f), host, f, size, host, f)
            total = len(files)
        didl = ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" '
                'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">%s</DIDL-Lite>') % didl
        from xml.sax.saxutils import escape
        body = ('<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
                '<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>%s</Result>'
                '<NumberReturned>%d</NumberReturned><TotalMatches>%d</TotalMatches><UpdateID>1</UpdateID>'
                '</u:BrowseResponse></s:Body></s:Envelope>') % (escape(didl), total, total)
        self._send(body.encode(), "text/xml")

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/Server0/ddd":
            desc = ('<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device>'
                    '<friendlyName>DC-S5D (simulee)</friendlyName><manufacturer>Panasonic</manufacturer><modelName>DC-S5D</modelName>'
                    '<serviceList><service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType>'
                    '<controlURL>/Server0/CDS_control</controlURL></service></serviceList></device></root>')
            return self._send(desc.encode(), "text/xml")
        if u.path.startswith("/DCIM/100_PANA/") or u.path.startswith("/thumb/"):
            fn = os.path.basename(u.path)
            p = os.path.join(CARD_DIR, fn)
            if os.path.isfile(p):
                data = open(p, "rb").read()
                if u.path.startswith("/thumb/"):
                    import media
                    data = media.jpeg_exif_thumb(data[:131072]) or data
                return self._send(data, "image/jpeg")
        q = dict(urllib.parse.parse_qsl(u.query))
        mode, typ, val = q.get("mode"), q.get("type"), q.get("value")
        if u.path != "/cam.cgi":
            body = reply("err_non_support")
        elif mode == "getstate":
            body = reply("ok", "<state><batt>2/3</batt><cammode>rec</cammode><remaincapacity>187</remaincapacity>"
                               "<sdcardstatus>write_enable</sdcardstatus><rec>%s</rec></state>" % CAM["rec"])
            if STREAM["target"]:
                STREAM["until"] = time.time() + 8
        elif mode == "camcmd":
            if val == "video_recstart":
                CAM["rec"] = "on"
            elif val == "video_recstop":
                CAM["rec"] = "off"
            elif val == "capture":
                CAM["shots"] = CAM.get("shots", 0) + 1
            body = reply("ok")
        elif mode == "camctrl" and typ == "focus":
            CAM["focus"] = max(0, min(1000, CAM.get("focus", 500) + {"tele-fast": 40, "tele-normal": 10, "wide-normal": -10, "wide-fast": -40}.get(val, 0)))
            body = "ok,%d,1000" % CAM["focus"]
        elif mode == "accctrl":
            body = reply("ok")
        elif mode == "getsetting":
            body = reply("ok", '<settingvalue %s="%s"></settingvalue>' % (typ, STATE[typ])) if typ in STATE else reply("err_param")
        elif mode == "setsetting":
            if typ in ACCEPT and val in ACCEPT[typ]:
                STATE[typ] = val
                body = reply("ok")
            else:
                body = reply("err_param")
        elif mode == "getinfo":
            body = reply("ok", "<info><model>DC-S5D (simulee)</model><type>%s</type></info>" % typ)
        elif mode == "startstream":
            STREAM["target"] = (self.client_address[0], int(val or 49152))
            STREAM["until"] = time.time() + 8
            body = reply("ok")
        elif mode == "stopstream":
            STREAM["target"] = None
            body = reply("ok")
        else:
            body = reply("err_non_support")
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/xml")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def _frames():
    """Images du direct simule, en 640 x 360 (vga) et 320 x 184 (qvga), avec un repere qui bouge
    (pour voir a l'oeil si le direct est fluide)."""
    import io
    from PIL import Image, ImageDraw
    base = Image.open(FRAME_FILE).convert("RGB")
    out = {}
    for level, size in (("vga", (640, 360)), ("qvga", (320, 184))):
        img0 = base.resize(size, Image.LANCZOS)
        seq = []
        for k in range(30):
            img = img0.copy()
            d = ImageDraw.Draw(img)
            x = int((size[0] - 12) * (0.5 - 0.5 * math.cos(2 * math.pi * k / 30)))
            d.rectangle((x, size[1] - 8, x + 12, size[1] - 2), fill=(230, 230, 230))
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=80)
            seq.append(buf.getvalue())
        out[level] = seq
    return out


def _stream_loop():
    try:
        frames = _frames()
    except Exception:  # noqa - sans Pillow : image fixe
        with open(FRAME_FILE, "rb") as f:
            frames = {"vga": [f.read()], "qvga": [f.read()]}
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    header = b"\x00" * 32  # la vraie camera ajoute un en-tete avant l'image
    nxt, k = time.time(), 0
    while True:
        t = STREAM["target"]
        if t and time.time() < STREAM["until"]:
            seq = frames.get(STATE.get("liveviewsize"), frames["vga"])
            try:
                s.sendto(header + seq[k % len(seq)], t)
            except OSError:
                pass
            k += 1
        nxt += 1 / 30
        time.sleep(max(0, nxt - time.time()))


def start(port=0):
    httpd = ThreadingHTTPServer(("127.0.0.1", port), FakeHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    threading.Thread(target=_stream_loop, daemon=True).start()
    return httpd.server_address[1]
