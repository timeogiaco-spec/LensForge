"""Pilotage expérimental des appareils d'autres marques, en Wi-Fi.

Chaque marque a son propre « langage » de pilotage, publié par la marque ou bien documenté :
- Canon : CCAPI (Camera Control API, officielle, à activer une fois sur l'appareil) ;
- Sony : Camera Remote API (modèles 2013-2017) ;
- OM System / Olympus : protocole HTTP d'OI.Share ;
- Ricoh / Pentax : interface HTTP d'Image Sync (/v1) ;
- GoPro : Open GoPro (HTTP).

Un pilote se branche sur l'objet Camera de LensForge : Camera.cmd(), start_stream()... lui passent la main,
et il dépose les images du direct avec Camera.push_frame(). Le reste du logiciel ne change pas.
"""
import json
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request


class Refused(Exception):
    """L'appareil a répondu, mais il refuse (occupé, mauvais mode...)."""


def _strip_brand(name, *prefixes):
    name = (name or "").strip()
    for p in prefixes:
        if name.lower().startswith(p.lower() + " "):
            return name[len(p) + 1:].strip()
    return name


class Driver:
    brand = ""
    label = ""
    default_host = ""
    default_port = 80
    caps = {"live": True, "photo": True, "video": True, "settings": False, "focus": False}

    def __init__(self, cam):
        self.cam = cam
        self.connected = False
        self.model = ""
        self.name = ""
        self.rec = False
        self.batt = ""
        self.live = False
        self._stop = threading.Event()
        self._thread = None
        self.lock = threading.Lock()

    # --- réseau ---
    def host(self, host=None):
        h = (host or self.cam.host or self.default_host).strip()
        if ":" not in h and self.default_port != 80:
            h += ":%d" % self.default_port
        return h

    def http(self, method, path, body=None, timeout=4.0, host=None, headers=None, ctype="application/json"):
        """-> (code, octets). Une réponse d'erreur HTTP (4xx, 5xx) n'est pas une exception : l'appareil a répondu."""
        url = "http://%s%s" % (self.host(host), path)
        data = None
        if body is not None:
            data = body if isinstance(body, bytes) else (json.dumps(body).encode() if ctype == "application/json" else str(body).encode())
        req = urllib.request.Request(url, data=data, method=method, headers=dict({"User-Agent": "LensForge"}, **(headers or {})))
        if data is not None:
            req.add_header("Content-Type", ctype)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            try:
                return e.code, e.read()
            except OSError:
                return e.code, b""

    @staticmethod
    def as_json(data):
        try:
            return json.loads(data.decode("utf-8", "replace") or "{}")
        except ValueError:
            return {}

    # --- à écrire pour chaque marque ---
    def identify(self, host):
        """Petite question rapide : est-ce bien un appareil de cette marque ? -> {"model", "name"} ou None."""
        return None

    def open(self):
        """Prépare l'appareil au pilotage (après identify)."""

    def capture(self):
        raise Refused("err_unsupported")

    def record(self, on):
        raise Refused("err_unsupported")

    def focus(self, value):
        raise Refused("err_unsupported")

    def ping(self):
        return self.identify(None) is not None

    def live_loop(self):
        """Lit le direct jusqu'à self._stop ; chaque JPEG va dans self.cam.push_frame()."""

    def live_begin(self):
        pass

    def live_end(self):
        pass

    def settings(self):
        """-> [{"id", "label", "value", "choices": [...]}]"""
        return []

    def set_setting(self, sid, value):
        raise Refused("err_unsupported")

    def discover_hosts(self):
        """Adresses où chercher l'appareil (en plus de celle entrée à la main)."""
        return [self.default_host] if self.default_host else []

    # --- commun ---
    def connect(self):
        try:
            info = self.identify(None)
        except (urllib.error.URLError, OSError, ValueError) as e:
            self.connected = False
            return {"connected": False, "details": {"state": {"error": str(e)}}}
        if not info:
            self.connected = False
            return {"connected": False, "details": {"state": {"result": "no_answer"}}}
        self.model, self.name = info.get("model", ""), info.get("name", "")
        try:
            self.open()
        except (urllib.error.URLError, OSError, ValueError, Refused):
            pass
        self.connected = True
        self.cam.state = self.state()
        return {"connected": True, "model": self.model, "driver": self.brand, "details": {}}

    def state(self):
        st = {"rec": "on" if self.rec else "off"}
        if self.batt:
            st["batt"] = self.batt
        return st

    def _run(self, fn):
        try:
            fn()
            return {"ok": True, "result": "ok", "text": ""}
        except Refused as e:
            return {"ok": True, "result": str(e) or "err", "text": ""}
        except (urllib.error.URLError, OSError, ValueError) as e:
            return {"ok": False, "result": None, "text": "", "error": str(e)}

    def cmd(self, mode, type_=None, value=None, value2=None, timeout=4.0):
        """Traduit les commandes Lumix (cam.cgi) utilisées par LensForge."""
        if mode == "camcmd":
            if value == "capture":
                return self._run(self.capture)
            if value in ("video_recstart", "video_recstop"):
                on = value == "video_recstart"

                def go():
                    self.record(on)
                    self.rec = on
                    self.cam.state = self.state()
                return self._run(go)
            return {"ok": True, "result": "ok", "text": ""}       # recmode, playmode : rien à faire
        if mode == "getstate":
            try:
                ok = self.ping()
            except (urllib.error.URLError, OSError, ValueError):
                ok = False
            if ok:
                self.cam.state = self.state()
            return {"ok": ok, "result": "ok" if ok else None, "text": ""}
        if mode == "camctrl" and type_ == "focus":
            return self._run(lambda: self.focus(value))
        if mode in ("startstream", "stopstream", "accctrl"):
            return {"ok": True, "result": "ok", "text": ""}
        return {"ok": True, "result": "err_unsupported", "text": ""}

    def start_live(self):
        if not self.caps["live"]:
            return {"ok": False, "error": "no_wifi_live"}
        if self.live:
            return {"ok": True, "already": True}
        try:
            self.live_begin()
        except Refused as e:
            return {"ok": False, "error": str(e)}
        except (urllib.error.URLError, OSError, ValueError) as e:
            return {"ok": False, "error": str(e)}
        self._stop.clear()
        self.live = True
        self.cam.stream_running = True
        self.cam.frame_size = None

        def run():
            fails = 0
            while not self._stop.is_set():
                try:
                    self.live_loop()
                    fails = 0
                except (urllib.error.URLError, OSError, ValueError, Refused, socket.timeout):
                    fails += 1
                    if fails > 20:
                        break
                    if self._stop.wait(0.5):
                        break
                    try:
                        self.live_begin()
                    except (urllib.error.URLError, OSError, ValueError, Refused):
                        pass
            self.live = False
            self.cam.stream_running = False
        self._thread = threading.Thread(target=run, daemon=True)
        self._thread.start()
        return {"ok": True}

    def stop_live(self):
        self._stop.set()
        was = self.live
        self.live = False
        self.cam.stream_running = False
        if was:
            try:
                self.live_end()
            except (urllib.error.URLError, OSError, ValueError, Refused):
                pass
        return {"ok": True}


def read_mjpeg(resp, push, stop, limit=4 << 20):
    """Flux M-JPEG (multipart) : on découpe simplement entre les marqueurs JPEG de début et de fin."""
    buf = b""
    while not stop.is_set():
        chunk = resp.read1(65536) if hasattr(resp, "read1") else resp.read(16384)
        if not chunk:
            raise OSError("fin du flux")
        buf += chunk
        while True:
            a = buf.find(b"\xff\xd8\xff")
            if a < 0:
                buf = buf[-3:]
                break
            b = buf.find(b"\xff\xd9", a + 3)
            if b < 0:
                buf = buf[a:]
                if len(buf) > limit:
                    buf = b""
                break
            push(buf[a:b + 2])
            buf = buf[b + 2:]


# ---------------------------------------------------------------------------
# Canon : CCAPI
# ---------------------------------------------------------------------------
class Canon(Driver):
    brand = "canon"
    label = "Canon (CCAPI)"
    default_host = ""
    default_port = 8080
    caps = {"live": True, "photo": True, "video": True, "settings": True, "focus": True}
    SETTINGS = [("av", "Ouverture"), ("tv", "Vitesse"), ("iso", "ISO"), ("exposure", "Correction d'exposition"), ("wb", "Balance des blancs")]
    FOCUS = {"tele-normal": "far1", "tele-fast": "far2", "wide-normal": "near1", "wide-fast": "near2"}
    LEVELS = {"full": "4/4", "high": "3/4", "half": "2/4", "quarter": "1/4", "low": "0/4"}

    def _check(self, code, data):
        if code >= 400:
            msg = self.as_json(data).get("message") or ("HTTP %d" % code)
            raise Refused(msg)
        return self.as_json(data)

    def identify(self, host):
        code, data = self.http("GET", "/ccapi", timeout=1.5, host=host)
        if code != 200 or b"ver1" not in data:
            return None
        code, data = self.http("GET", "/ccapi/ver100/deviceinformation", timeout=2, host=host)
        info = self.as_json(data) if code == 200 else {}
        return {"model": _strip_brand(info.get("productname", ""), "Canon"), "name": info.get("productname", "Canon")}

    def ping(self):
        code, data = self.http("GET", "/ccapi/ver100/devicestatus/battery", timeout=2)
        if code == 200:
            lvl = self.as_json(data).get("level", "")
            self.batt = self.LEVELS.get(lvl, "")
        return code < 500 or code == 503

    def capture(self):
        self._check(*self.http("POST", "/ccapi/ver100/shooting/control/shutterbutton", {"af": True}, timeout=8))

    def record(self, on):
        code, data = self.http("POST", "/ccapi/ver100/shooting/control/recbutton", {"action": "start" if on else "stop"})
        if code >= 400 and on:        # certains boîtiers doivent d'abord passer en mode vidéo
            self.http("POST", "/ccapi/ver100/shooting/control/moviemode", {"action": "on"})
            time.sleep(0.6)
            code, data = self.http("POST", "/ccapi/ver100/shooting/control/recbutton", {"action": "start"})
        self._check(code, data)

    def focus(self, value):
        self._check(*self.http("POST", "/ccapi/ver100/shooting/control/drivefocus", {"value": self.FOCUS.get(value, "far1")}))

    def live_begin(self):
        self._check(*self.http("POST", "/ccapi/ver100/shooting/liveview", {"liveviewsize": "medium", "cameradisplay": "on"}))

    def live_end(self):
        self.http("POST", "/ccapi/ver100/shooting/liveview", {"liveviewsize": "off", "cameradisplay": "on"}, timeout=2)

    def live_loop(self):
        while not self._stop.is_set():
            t = time.time()
            code, data = self.http("GET", "/ccapi/ver100/shooting/liveview/flip", timeout=3)
            if code == 200 and data[:2] == b"\xff\xd8":
                self.cam.push_frame(data)
            elif code >= 400:
                raise Refused("HTTP %d" % code)
            wait = 1 / 30 - (time.time() - t)
            if wait > 0:
                time.sleep(wait)

    def settings(self):
        out = []
        for sid, label in self.SETTINGS:
            code, data = self.http("GET", "/ccapi/ver100/shooting/settings/" + sid, timeout=2)
            j = self.as_json(data) if code == 200 else {}
            choices = j.get("ability")
            if isinstance(choices, list) and choices:
                out.append({"id": sid, "label": label, "value": str(j.get("value", "")), "choices": [str(c) for c in choices]})
        return out

    def set_setting(self, sid, value):
        if sid not in dict(self.SETTINGS):
            raise Refused("err_param")
        self._check(*self.http("PUT", "/ccapi/ver100/shooting/settings/" + sid, {"value": value}))


# ---------------------------------------------------------------------------
# Sony : Camera Remote API (JSON-RPC)
# ---------------------------------------------------------------------------
class Sony(Driver):
    brand = "sony"
    label = "Sony (Camera Remote API)"
    default_host = "192.168.122.1:8080"
    default_port = 8080
    caps = {"live": True, "photo": True, "video": True, "settings": True, "focus": False}
    SETTINGS = [("FNumber", "Ouverture"), ("ShutterSpeed", "Vitesse"), ("IsoSpeedRate", "ISO")]
    _id = 0

    def rpc(self, method, params=None, version="1.0", timeout=4.0, host=None):
        Sony._id += 1
        code, data = self.http("POST", "/sony/camera", {"method": method, "params": params or [], "id": Sony._id, "version": version},
                               timeout=timeout, host=host)
        j = self.as_json(data)
        if "error" in j:
            err = j["error"]
            raise Refused(str(err[1] if isinstance(err, list) and len(err) > 1 else err))
        if code >= 400:
            raise Refused("HTTP %d" % code)
        return j.get("result", [])

    def identify(self, host):
        Sony._id += 1
        code, data = self.http("POST", "/sony/camera", {"method": "getVersions", "params": [], "id": Sony._id, "version": "1.0"},
                               timeout=1.5, host=host)
        j = self.as_json(data)
        if not isinstance(j, dict) or not ("result" in j or "error" in j):
            return None                      # pas une réponse JSON-RPC de Sony
        h = self.host(host)
        ip = h.split(":")[0]
        for u in ("http://%s:61000/scalarwebapi_dd.xml" % ip, "http://%s:64321/DmsRmtDesc.xml" % ip, "http://%s/scalarwebapi_dd.xml" % h):
            try:
                with urllib.request.urlopen(u, timeout=1.2) as r:
                    desc = r.read(20000).decode("utf-8", "replace")
            except (urllib.error.URLError, OSError, ValueError):
                continue
            m = re.search(r"<modelName>([^<]+)</modelName>", desc) or re.search(r"<friendlyName>([^<]+)</friendlyName>", desc)
            if m:
                return {"model": m.group(1).strip(), "name": "Sony " + m.group(1).strip()}
        return {"model": "", "name": "Sony"}

    def ping(self):
        try:
            self.rpc("getVersions", timeout=2)
        except Refused:
            pass
        return True

    def open(self):
        try:
            self.rpc("startRecMode", timeout=6)     # exigé par les α7, α6000, NEX...
            time.sleep(0.5)
        except Refused:
            pass

    def capture(self):
        try:
            self.rpc("actTakePicture", timeout=12)
        except Refused as e:
            if "40403" in str(e) or "Long" in str(e):
                self.rpc("awaitTakePicture", timeout=30)
            else:
                raise

    def record(self, on):
        if on:
            try:
                self.rpc("setShootMode", ["movie"])
                time.sleep(0.4)
            except Refused:
                pass
            self.rpc("startMovieRec")
        else:
            self.rpc("stopMovieRec", timeout=10)
            try:
                self.rpc("setShootMode", ["still"])
            except Refused:
                pass

    def live_begin(self):
        res = self.rpc("startLiveview")
        if not res or not isinstance(res[0], str):
            raise Refused("no_liveview")
        self._lv_url = res[0]

    def live_end(self):
        try:
            self.rpc("stopLiveview", timeout=2)
        except Refused:
            pass

    def live_loop(self):
        with urllib.request.urlopen(self._lv_url, timeout=5) as r:
            while not self._stop.is_set():
                head = self._read(r, 8)              # en-tête commun : 0xFF, type, numéro, heure
                if head[0] != 0xFF:
                    raise OSError("flux Sony désynchronisé")
                ph = self._read(r, 128)              # en-tête de données : code 24 35 68 79, taille (3 octets), bourrage
                size = int.from_bytes(ph[4:7], "big")
                pad = ph[7]
                data = self._read(r, size)
                if pad:
                    self._read(r, pad)
                if head[1] == 0x01 and data[:2] == b"\xff\xd8":
                    self.cam.push_frame(data)

    @staticmethod
    def _read(r, n):
        out = b""
        while len(out) < n:
            chunk = r.read(n - len(out))
            if not chunk:
                raise OSError("fin du flux")
            out += chunk
        return out

    def settings(self):
        out = []
        for sid, label in self.SETTINGS:
            try:
                res = self.rpc("getAvailable" + sid, timeout=2.5)
            except (Refused, urllib.error.URLError, OSError, ValueError):
                continue
            if len(res) >= 2 and isinstance(res[1], list) and res[1]:
                out.append({"id": sid, "label": label, "value": str(res[0]), "choices": [str(c) for c in res[1]]})
        return out

    def set_setting(self, sid, value):
        if sid not in dict(self.SETTINGS):
            raise Refused("err_param")
        self.rpc("set" + sid, [value])


# ---------------------------------------------------------------------------
# OM System / Olympus : OI.Share
# ---------------------------------------------------------------------------
class OMSystem(Driver):
    brand = "om"
    label = "OM System / Olympus (OI.Share)"
    default_host = "192.168.0.10"
    caps = {"live": True, "photo": True, "video": False, "settings": False, "focus": False}
    HEAD = {"User-Agent": "OI.Share v2"}
    LV_PORT = 49153

    def get(self, cgi, timeout=4.0, host=None, **params):
        q = ("?" + urllib.parse.urlencode(params)) if params else ""
        code, data = self.http("GET", "/%s.cgi%s" % (cgi, q), timeout=timeout, host=host, headers=self.HEAD)
        if code >= 400:
            raise Refused("HTTP %d" % code)
        return data.decode("utf-8", "replace")

    def identify(self, host):
        try:
            text = self.get("get_caminfo", timeout=1.5, host=host)
        except Refused:
            return None
        m = re.search(r"<model>([^<]+)</model>", text)
        if not m:
            return None
        return {"model": m.group(1).strip(), "name": "OM / Olympus " + m.group(1).strip()}

    def ping(self):
        self.get("get_connectmode", timeout=2)
        return True

    def open(self):
        self.get("switch_cammode", mode="rec")

    def capture(self):
        if self.live:
            self.get("exec_takemotion", com="starttake", timeout=8)
            return
        # sans direct, le mode « rec » demande un direct ouvert : on en ouvre un le temps de la photo
        self.get("switch_cammode", mode="rec", lvqty="0640x0480")
        self.get("exec_takemisc", com="startliveview", port=str(self.LV_PORT))
        try:
            time.sleep(0.6)
            self.get("exec_takemotion", com="starttake", timeout=8)
        finally:
            self.get("exec_takemisc", com="stopliveview")

    def live_begin(self):
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._sock.bind(("0.0.0.0", self.LV_PORT))
        self._sock.settimeout(1.0)
        self.get("switch_cammode", mode="rec", lvqty="0640x0480")
        self.get("exec_takemisc", com="startliveview", port=str(self.LV_PORT))

    def live_end(self):
        try:
            self.get("exec_takemisc", com="stopliveview", timeout=2)
        finally:
            try:
                self._sock.close()
            except OSError:
                pass

    def live_loop(self):
        frame, ok, prev = b"", False, None
        last_rx = time.time()
        while not self._stop.is_set():
            try:
                pkt = self._sock.recv(65536)
            except socket.timeout:
                if time.time() - last_rx > 4:
                    raise OSError("plus d'images")
                continue
            last_rx = time.time()
            payload, marker, seq = rtp_payload(pkt)
            if payload is None:
                continue
            if prev is not None and (prev + 1) % 65536 != seq:
                ok = False                          # paquet perdu : l'image en cours est abandonnée
            prev = seq
            if ok:
                frame += payload
            if marker:
                a = frame.find(b"\xff\xd8")
                b = frame.rfind(b"\xff\xd9")
                if ok and a >= 0 and b > a:
                    self.cam.push_frame(frame[a:b + 2])
                frame, ok = b"", True


def rtp_payload(pkt):
    """Paquet RTP -> (données, marqueur de fin d'image, numéro)."""
    if len(pkt) < 12 or pkt[0] >> 6 != 2:
        return None, False, 0
    csrc = pkt[0] & 15
    marker = bool(pkt[1] & 0x80)
    seq = (pkt[2] << 8) | pkt[3]
    if pkt[0] & 0x20:                  # bourrage
        pkt = pkt[:-pkt[-1]]
    start = 12 + 4 * csrc
    if pkt[0] & 0x10:                  # extension (infos de l'appareil dans la première partie)
        ext_len = (pkt[start + 2] << 8) | pkt[start + 3]
        start += 4 + 4 * ext_len
    return pkt[start:], marker, seq


# ---------------------------------------------------------------------------
# Ricoh / Pentax : Image Sync (/v1)
# ---------------------------------------------------------------------------
class Ricoh(Driver):
    brand = "ricoh"
    label = "Ricoh / Pentax (Image Sync)"
    default_host = "192.168.0.1"
    caps = {"live": True, "photo": True, "video": False, "settings": False, "focus": False}

    def identify(self, host):
        code, data = self.http("GET", "/v1/props", timeout=1.5, host=host)
        j = self.as_json(data) if code == 200 else {}
        if not j.get("model"):
            return None
        b = j.get("battery")
        if isinstance(b, int):
            self.batt = "%d/100" % max(0, min(100, b))
        return {"model": _strip_brand(j["model"], "RICOH", "PENTAX"), "name": j["model"]}

    def ping(self):
        return self.identify(None) is not None

    def capture(self):
        code, data = self.http("POST", "/v1/camera/shoot", "af=camera", timeout=10, ctype="application/x-www-form-urlencoded")
        j = self.as_json(data)
        if code >= 400 or (j.get("errCode") not in (None, 200)):
            raise Refused(j.get("errMsg") or ("HTTP %d" % code))

    def live_loop(self):
        req = urllib.request.Request("http://%s/v1/liveview" % self.host(), headers={"User-Agent": "LensForge"})
        with urllib.request.urlopen(req, timeout=5) as r:
            read_mjpeg(r, self.cam.push_frame, self._stop)


# ---------------------------------------------------------------------------
# GoPro : Open GoPro (HTTP)
# ---------------------------------------------------------------------------
class GoPro(Driver):
    brand = "gopro"
    label = "GoPro (Open GoPro)"
    default_host = "10.5.5.9:8080"
    default_port = 8080
    caps = {"live": False, "photo": True, "video": True, "settings": False, "focus": False}

    def get(self, path, timeout=4.0, host=None):
        code, data = self.http("GET", path, timeout=timeout, host=host)
        if code >= 400:
            raise Refused(self.as_json(data).get("error") or ("HTTP %d" % code))
        return self.as_json(data)

    def identify(self, host):
        for path in ("/gopro/camera/info", "/gp/gpControl/info"):
            try:
                j = self.get(path, timeout=1.5, host=host)
            except Refused:
                continue
            info = j.get("info", j)
            name = info.get("model_name") or info.get("ap_ssid")
            if name:
                return {"model": _strip_brand(name, "GoPro"), "name": "GoPro " + _strip_brand(name, "GoPro")}
        return None

    def ping(self):
        st = self.get("/gopro/camera/state", timeout=2).get("status", {})
        b = st.get("70")
        if isinstance(b, int):
            self.batt = "%d/100" % b
        if "10" in st:
            self.rec = bool(st["10"])
        return True

    def capture(self):
        self.get("/gopro/camera/presets/set_group?id=1001")
        time.sleep(0.5)
        self.get("/gopro/camera/shutter/start", timeout=8)

    def record(self, on):
        if on:
            self.get("/gopro/camera/presets/set_group?id=1000")
            time.sleep(0.5)
            self.get("/gopro/camera/shutter/start")
        else:
            self.get("/gopro/camera/shutter/stop")


DRIVERS = {d.brand: d for d in (Canon, Sony, OMSystem, Ricoh, GoPro)}

SSDP_ST = {"sony": "urn:schemas-sony-com:service:ScalarWebAPI:1",
           "canon": "urn:schemas-canon-com:service:ICPO-CameraControlAPIService:1"}


def ssdp_hosts(st, timeout=2.0):
    msg = ('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: %s\r\n\r\n' % st).encode()
    out = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        s.settimeout(0.3)
        s.sendto(msg, ("239.255.255.250", 1900))
        end = time.time() + timeout
        while time.time() < end:
            try:
                _data, addr = s.recvfrom(4096)
                out.add(addr[0])
            except socket.timeout:
                continue
        s.close()
    except OSError:
        pass
    return out


def discover(driver, extra_hosts=()):
    """Cherche l'appareil : adresse habituelle de la marque, adresse entrée, et annonce réseau (Sony, Canon)."""
    hosts = list(dict.fromkeys([h for h in [*extra_hosts, *driver.discover_hosts()] if h]))
    if driver.brand in SSDP_ST:
        for ip in ssdp_hosts(SSDP_ST[driver.brand]):
            if ip not in [h.split(":")[0] for h in hosts]:
                hosts.append(ip)
    found = []
    for h in hosts:
        try:
            info = driver.identify(h)
        except (urllib.error.URLError, OSError, ValueError, Refused):
            info = None
        if info:
            found.append({"ip": h, "model": info.get("model", ""), "name": info.get("name", ""), "how": "network", "brand": driver.brand})
    return found
