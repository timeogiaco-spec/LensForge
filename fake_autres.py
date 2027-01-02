# -*- coding: utf-8 -*-
"""Appareils d'autres marques simulés (mode démo et tests) : ils répondent comme le décrivent
la CCAPI de Canon, la Camera Remote API de Sony, OI.Share (OM System), Image Sync (Ricoh) et Open GoPro."""
import json
import os
import socket
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
FRAME_FILE = os.path.join(HERE, "web", "demo_live.jpg")


def frame():
    try:
        with open(FRAME_FILE, "rb") as f:
            return f.read()
    except OSError:
        return b"\xff\xd8\xff\xd9"


LOG = []          # commandes reçues (pour les tests)
SERVERS = {}


class Base(BaseHTTPRequestHandler):
    brand = ""
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send(self, data, ctype="application/json", code=200):
        if isinstance(data, (dict, list)):
            data = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def note(self, what):
        LOG.append((self.brand, what))
        del LOG[:-200]


class CanonH(Base):
    brand = "canon"
    S = {"av": ["f4.0", ["f2.8", "f4.0", "f5.6", "f8.0"]], "tv": ["1/125", ["1/60", "1/125", "1/250"]],
         "iso": ["400", ["auto", "100", "200", "400", "800"]], "exposure": ["+0.0", ["-1.0", "+0.0", "+1.0"]],
         "wb": ["auto", ["auto", "daylight", "cloudy"]]}
    LV = {"on": False}

    def do_GET(self):
        p = self.path.split("?")[0]
        if p == "/ccapi":
            return self.send({"ver100": [{"path": "/ccapi/ver100/deviceinformation", "get": True}]})
        if p == "/ccapi/ver100/deviceinformation":
            return self.send({"manufacturer": "Canon Inc.", "productname": "Canon EOS R6", "serialnumber": "000"})
        if p == "/ccapi/ver100/devicestatus/battery":
            return self.send({"name": "LP-E6NH", "kind": "battery", "level": "high"})
        if p == "/ccapi/ver100/shooting/liveview/flip":
            if not self.LV["on"]:
                return self.send({"message": "Live view not started"}, code=503)
            return self.send(frame(), "image/jpeg")
        if p.startswith("/ccapi/ver100/shooting/settings/"):
            k = p.rsplit("/", 1)[1]
            if k in self.S:
                return self.send({"value": self.S[k][0], "ability": self.S[k][1]})
        self.send({"message": "Not found"}, code=404)

    def do_POST(self):
        p, b = self.path, json.loads(self.body() or b"{}")
        self.note((p, b))
        if p.endswith("/shooting/liveview"):
            self.LV["on"] = b.get("liveviewsize") != "off"
            return self.send({})
        if p.endswith(("/shutterbutton", "/recbutton", "/moviemode", "/drivefocus")):
            return self.send({})
        self.send({"message": "Not found"}, code=404)

    def do_PUT(self):
        p, b = self.path, json.loads(self.body() or b"{}")
        self.note((p, b))
        k = p.rsplit("/", 1)[1]
        if k in self.S and b.get("value") in self.S[k][1]:
            self.S[k][0] = b["value"]
            return self.send({"value": b["value"]})
        self.send({"message": "Invalid parameter"}, code=400)


class SonyH(Base):
    brand = "sony"
    S = {"IsoSpeedRate": ["400", ["AUTO", "100", "200", "400", "800"]], "FNumber": ["4.0", ["2.8", "4.0", "5.6"]],
         "ShutterSpeed": ["1/125", ["1/60", "1/125", "1/250"]]}

    def do_GET(self):
        if self.path.startswith("/liveview/liveviewstream"):
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.end_headers()
            seq = 0
            try:
                while True:
                    jpg = frame()
                    seq = (seq + 1) & 0xFFFF
                    head = bytes([0xFF, 0x01]) + seq.to_bytes(2, "big") + int(time.time() * 1000 % 2 ** 32).to_bytes(4, "big")
                    ph = bytes([0x24, 0x35, 0x68, 0x79]) + len(jpg).to_bytes(3, "big") + bytes([4]) + bytes(120)
                    self.wfile.write(head + ph + jpg + bytes(4))
                    self.wfile.flush()
                    time.sleep(1 / 25)
            except OSError:
                return
        if self.path.startswith("/scalarwebapi_dd.xml"):
            return self.send(b"<root><device><friendlyName>ILCE-6000</friendlyName><modelName>ILCE-6000</modelName></device></root>", "text/xml")
        self.send(b"", "text/plain", code=404)

    def do_POST(self):
        j = json.loads(self.body() or b"{}")
        m, params = j.get("method", ""), j.get("params", [])
        self.note((m, params))
        host = self.headers.get("Host")
        res = {"getVersions": [["1.0", "1.1"]], "startRecMode": [0], "actTakePicture": [["http://x/pict.jpg"]],
               "startMovieRec": [0], "stopMovieRec": [""], "setShootMode": [0], "stopLiveview": [0],
               "startLiveview": ["http://%s/liveview/liveviewstream" % host]}
        if m in res:
            return self.send({"result": res[m], "id": j.get("id")})
        if m.startswith("getAvailable") and m[12:] in self.S:
            v = self.S[m[12:]]
            return self.send({"result": [v[0], v[1]], "id": j.get("id")})
        if m.startswith("set") and m[3:] in self.S and params and params[0] in self.S[m[3:]][1]:
            self.S[m[3:]][0] = params[0]
            return self.send({"result": [0], "id": j.get("id")})
        self.send({"error": [12, "No Such Method"], "id": j.get("id")})


class OMH(Base):
    brand = "om"
    LV = {"port": 0, "ip": "", "on": False}

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        self.note((u.path, q))
        if self.headers.get("User-Agent") != "OI.Share v2":
            return self.send(b"", "text/plain", code=400)
        if u.path == "/get_caminfo.cgi":
            return self.send(b'<?xml version="1.0"?><caminfo><model>E-M10MarkIII</model></caminfo>', "text/xml")
        if u.path == "/get_connectmode.cgi":
            return self.send(b'<?xml version="1.0"?><connectmode>private</connectmode>', "text/xml")
        if u.path == "/exec_takemisc.cgi" and q.get("com") == "startliveview":
            self.LV.update(port=int(q.get("port", 0)), ip=self.client_address[0], on=True)
            threading.Thread(target=self.send_rtp, daemon=True).start()
            return self.send(b'<?xml version="1.0"?><funcinfo></funcinfo>', "text/xml")
        if u.path == "/exec_takemisc.cgi" and q.get("com") == "stopliveview":
            self.LV["on"] = False
        if u.path == "/exec_takemotion.cgi" and not self.LV["on"]:
            return self.send(b"", "text/plain", code=520)          # pas de direct : la vraie caméra refuse aussi
        self.send(b"", "www/unknown")

    def send_rtp(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        seq = 0
        while self.LV["on"]:
            jpg = frame()
            parts = [jpg[i:i + 1400] for i in range(0, len(jpg), 1400)]
            for i, part in enumerate(parts):
                first, last = i == 0, i == len(parts) - 1
                b0 = 0x80 | (0x10 if first else 0)
                b1 = 0x60 | (0x80 if last else 0)
                hdr = bytes([b0, b1]) + seq.to_bytes(2, "big") + bytes(8)
                ext = (b"\x00\x01" + (2).to_bytes(2, "big") + bytes(8)) if first else b""
                try:
                    s.sendto(hdr + ext + part, (self.LV["ip"], self.LV["port"]))
                except OSError:
                    break
                seq = (seq + 1) & 0xFFFF
            time.sleep(1 / 20)
        s.close()


class RicohH(Base):
    brand = "ricoh"

    def do_GET(self):
        if self.path == "/v1/props":
            return self.send({"errCode": 200, "errMsg": "OK", "model": "RICOH GR III", "battery": 80})
        if self.path == "/v1/liveview":
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
            self.end_headers()
            try:
                while True:
                    jpg = frame()
                    self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(jpg) + jpg + b"\r\n")
                    self.wfile.flush()
                    time.sleep(1 / 25)
            except OSError:
                return
        self.send({"errCode": 404, "errMsg": "Not Found"}, code=404)

    def do_POST(self):
        b = self.body()
        self.note((self.path, b.decode()))
        if self.path == "/v1/camera/shoot":
            return self.send({"errCode": 200, "errMsg": "OK", "captured": True})
        self.send({"errCode": 404, "errMsg": "Not Found"}, code=404)


class GoProH(Base):
    brand = "gopro"
    ST = {"enc": 0}

    def do_GET(self):
        p = self.path
        self.note(p)
        if p == "/gopro/camera/info":
            return self.send({"info": {"model_number": 62, "model_name": "HERO12 Black", "firmware_version": "H23.01"}})
        if p == "/gopro/camera/state":
            return self.send({"status": {"70": 77, "10": self.ST["enc"]}, "settings": {}})
        if p.startswith("/gopro/camera/presets/set_group"):
            return self.send({})
        if p == "/gopro/camera/shutter/start":
            self.ST["enc"] = 1
            return self.send({})
        if p == "/gopro/camera/shutter/stop":
            self.ST["enc"] = 0
            return self.send({})
        self.send({"error": "not found"}, code=404)


HANDLERS = {"canon": CanonH, "sony": SonyH, "om": OMH, "ricoh": RicohH, "gopro": GoProH}


def start(brand):
    """Démarre (une fois) l'appareil simulé de la marque -> port."""
    if brand in SERVERS:
        return SERVERS[brand]
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), HANDLERS[brand])
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    SERVERS[brand] = httpd.server_address[1]
    return SERVERS[brand]
