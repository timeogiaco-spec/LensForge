# -*- coding: utf-8 -*-
"""
LensForge - pilote ta Lumix S5 / S5D depuis ton PC (Wi-Fi), gere tes presets,
tes LUT et prepare ta carte SD.

Lancement :  python lensforge.py            (vraie camera, dans le navigateur)
             python lensforge.py --demo     (camera simulee, pour essayer)
             python lensforge.py --window   (dans sa propre fenetre, si pywebview est installe)
             LensForge.exe [--demo]          (version application Windows)

Aucune bibliotheque externe obligatoire : Python 3.8+ suffit. pywebview est
optionnel (fenetre dediee) et inclus automatiquement dans le .exe.
"""
import json
import os
import re
import shutil
import socket
import string
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import exif
import media
import miseajour
import sequences
import autres_marques

VERSION = "4.2.0"
APP_DIR = os.path.dirname(os.path.abspath(__file__))
FROZEN = bool(getattr(sys, "frozen", False))          # True dans le .exe (PyInstaller)
RES_DIR = getattr(sys, "_MEIPASS", APP_DIR)            # fichiers fournis (interface, LUT d'origine, demo)
if FROZEN:
    # le .exe ne peut pas ecrire a cote de lui-meme : donnees dans %APPDATA%\LensForge
    _appdata = os.environ.get("APPDATA") or os.path.expanduser("~")
    USER_DIR = os.path.join(_appdata, "LensForge")
    _OLD_USER_DIR = os.path.join(_appdata, "Lumix Studio")   # nom avant la version 3.9
    if not os.path.isdir(USER_DIR) and os.path.isdir(_OLD_USER_DIR):
        import shutil as _sh
        try:   # on copie (l'ancien dossier reste intact, par securite)
            _sh.copytree(_OLD_USER_DIR, USER_DIR)
        except OSError:
            pass
else:
    USER_DIR = APP_DIR
WEB_DIR = os.path.join(RES_DIR, "web")
LUT_DIR = os.path.join(USER_DIR, "luts")
DATA_DIR = os.path.join(USER_DIR, "donnees")
PRESETS_FILE = os.path.join(DATA_DIR, "presets.json")
CONFIG_FILE = os.path.join(DATA_DIR, "config.json")
PREFS_FILE = os.path.join(DATA_DIR, "preferences.json")
DEVICES_FILE = os.path.join(DATA_DIR, "appareils.json")
CHANGELOG_FILE = os.path.join(RES_DIR, "CHANGELOG.md")

UI_PORT = 8765
STREAM_PORT = 49152
# En Wi-Fi, les Lumix envoient le direct en deux tailles seulement (S5, G9, GH5...) :
LIVE_SIZES = {"vga": (640, 360), "qvga": (320, 184)}
LIVE_RCVBUF = 8 * 1024 * 1024     # gros tampon UDP : celui de Windows est tout petit par defaut (images perdues)
DEFAULT_CAMERA_IP = "192.168.54.1"  # IP de la camera quand elle cree son propre Wi-Fi

# Reglages que l'on essaie de lire/ecrire. La camera repond "err_param" pour ceux
# qu'elle ne connait pas : le bouton "Tester la camera" fait le tri.
KNOWN_SETTINGS = [
    "iso", "shtrspeed", "focal", "whitebalance", "wb_ctemp", "exposure",
    "photostyle", "videoquality", "video_quality", "rec_quality", "movie_rec_quality",
    "rec_format", "frame_rate", "vfr", "afmode", "focusmode", "mf_assist", "peaking",
    "zebra", "drive_mode", "quality", "img_aspect", "stabilizer", "silent_mode",
    "ex_tele_conv", "flash", "ae_mode", "metering", "liveviewsize",
]

LABELS = {
    "iso": "ISO", "shtrspeed": "Vitesse d'obturation", "focal": "Ouverture",
    "whitebalance": "Balance des blancs", "wb_ctemp": "Temperature (K)",
    "exposure": "Correction d'exposition", "photostyle": "Style photo",
    "videoquality": "Qualité vidéo", "video_quality": "Qualité vidéo",
    "rec_quality": "Qualité d'enregistrement", "movie_rec_quality": "Qualité d'enregistrement",
    "rec_format": "Format vidéo", "frame_rate": "Cadence", "vfr": "Cadence variable",
    "afmode": "Mode AF", "focusmode": "Mise au point", "mf_assist": "Assistance MF",
    "peaking": "Peaking", "zebra": "Zebra", "drive_mode": "Mode d'entrainement",
    "quality": "Qualité photo", "img_aspect": "Format d'image", "stabilizer": "Stabilisation",
    "silent_mode": "Mode silencieux", "ex_tele_conv": "Teleconvertisseur",
    "flash": "Flash", "ae_mode": "Mode d'exposition", "metering": "Mesure",
    "liveviewsize": "Qualité du direct",
}

os.makedirs(DATA_DIR, exist_ok=True)
if not os.path.isdir(LUT_DIR) or not os.listdir(LUT_DIR):
    os.makedirs(LUT_DIR, exist_ok=True)
    src_luts = os.path.join(RES_DIR, "luts")
    if os.path.realpath(src_luts) != os.path.realpath(LUT_DIR) and os.path.isdir(src_luts):
        for fn in os.listdir(src_luts):     # premier lancement du .exe : LUT d'origine
            shutil.copyfile(os.path.join(src_luts, fn), os.path.join(LUT_DIR, fn))


# --------------------------------------------------------------------------
# Petits utilitaires
# --------------------------------------------------------------------------
def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def local_ip_towards(host):
    """IP du PC sur le reseau qui mene a la camera."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect((host.split(":")[0], 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def jpeg_size(data):
    """(largeur, hauteur) d'un JPEG, en lisant seulement ses en-tetes (rapide)."""
    i, n = 2, len(data)
    while i + 9 < n:
        if data[i] != 0xFF:
            i += 1
            continue
        m = data[i + 1]
        if m in (0xC0, 0xC1, 0xC2):
            return (data[i + 7] << 8) | data[i + 8], (data[i + 5] << 8) | data[i + 6]
        if m in (0xD8, 0x01, 0xFF) or 0xD0 <= m <= 0xD7:
            i += 1 if m == 0xFF else 2
            continue
        i += 2 + ((data[i + 2] << 8) | data[i + 3])
    return None


def parse_xml(text):
    try:
        return ET.fromstring(text)
    except ET.ParseError:
        return None


def xml_result(text):
    root = parse_xml(text)
    if root is None:
        return None
    node = root.find("result")
    return node.text.strip() if node is not None and node.text else None


def safe_name(name, maxlen=40):
    name = re.sub(r"[^A-Za-z0-9_\- ]", "", name or "").strip()
    return name[:maxlen]


# --------------------------------------------------------------------------
# Parametres du logiciel et profils d'appareils
# --------------------------------------------------------------------------
PREF_LIMIT = 64 * 1024
DISCOVERED = {}          # ip -> {"model", "name"} vus lors de la derniere recherche


def load_prefs():
    p = load_json(PREFS_FILE, {})
    return p if isinstance(p, dict) else {}


def save_prefs(changes):
    prefs = load_prefs()
    for k, v in (changes or {}).items():
        if not re.fullmatch(r"[A-Za-z0-9_.\-]{1,40}", str(k)):
            continue
        if v is None:
            prefs.pop(k, None)
        elif isinstance(v, (bool, int, float, str, list, dict)):
            prefs[k] = v
    if len(json.dumps(prefs)) > PREF_LIMIT:
        raise ValueError("préférences trop grosses")
    save_json(PREFS_FILE, prefs)
    apply_prefs(prefs)
    return prefs


UI_LANGS = ("fr", "en", "de", "it", "es", "pt")


def ui_language(accept=None):
    """Langue de l'interface : choisie dans Parametres (ou a l'installation), sinon celle de Windows,
    sinon l'anglais."""
    lang = load_prefs().get("lang")
    if lang in UI_LANGS:
        return lang
    cands = []
    if os.name == "nt":
        try:
            import ctypes
            import locale
            cands.append(locale.windows_locale.get(ctypes.windll.kernel32.GetUserDefaultUILanguage(), ""))
        except Exception:  # noqa
            pass
    cands += [p.split(";")[0].strip() for p in (accept or "").split(",")]
    for c in cands:
        c = (c or "").lower()[:2]
        if c in UI_LANGS:
            return c
    return "en"


_TR_CACHE = {}


def tr(text):
    """Traduit un texte affiche par Windows (boites « Enregistrer sous »...) dans la langue de l'interface."""
    lang = ui_language()
    if lang == "fr":
        return text
    d = _TR_CACHE.get(lang)
    if d is None:
        try:
            with open(os.path.join(WEB_DIR, "i18n", lang + ".json"), "r", encoding="utf-8") as f:
                d = json.load(f)
        except (OSError, ValueError):
            d = {}
        _TR_CACHE[lang] = d
    return d.get(text, text)


media.TR = tr
media.IMPORTS_FILE = os.path.join(DATA_DIR, "imports.json")


def apply_prefs(prefs):
    """Reglages qui agissent cote serveur."""
    cam = STATE.get("camera") if "STATE" in globals() else None
    if cam is not None:
        q = prefs.get("liveQuality")
        if q in ("auto", "vga", "qvga") and q != cam.live_quality:
            cam.set_live_quality(q)
    d = prefs.get("photosDir")
    media.PHOTOS_DIR = d if isinstance(d, str) and d and os.path.isdir(d) else media.DEFAULT_PHOTOS_DIR
    if media.PHOTOS_DIR != media.DEFAULT_PHOTOS_DIR:
        media.EXPORT_DIRS.add(os.path.realpath(media.PHOTOS_DIR))


def camera_identity(host):
    """Nom et modele de la camera (description DLNA), pour reconnaitre le meme appareil plus tard."""
    ip = host.split(":")[0]
    info = dict(DISCOVERED.get(ip) or {})
    if not info.get("model"):
        urls = ["http://%s:60606/Server0/ddd" % ip]
        if ":" in host:
            urls.insert(0, "http://%s/Server0/ddd" % host)
        for u in urls:
            try:
                with urllib.request.urlopen(u, timeout=1.5) as r:
                    desc = r.read(20000).decode("utf-8", "replace")
            except (urllib.error.URLError, OSError, ValueError):
                continue
            m = re.search(r"<modelName>([^<]+)</modelName>", desc)
            n = re.search(r"<friendlyName>([^<]+)</friendlyName>", desc)
            u2 = re.search(r"<UDN>([^<]+)</UDN>", desc)
            info = {"model": m.group(1) if m else "", "name": n.group(1) if n else "", "udn": u2.group(1) if u2 else ""}
            break
    return info


def list_devices():
    devs = load_json(DEVICES_FILE, [])
    return sorted(devs if isinstance(devs, list) else [], key=lambda d: d.get("last_seen", ""), reverse=True)


def record_connection(host, demo=False, info=None):
    if info is None:
        info = {"model": "DC-S5D", "name": "Caméra de démonstration", "udn": "demo"} if demo else camera_identity(host)
    key = info.get("udn") or info.get("name") or ("ip:" + host.split(":")[0])
    devs = list_devices()
    now = time.strftime("%Y-%m-%dT%H:%M:%S")
    dev = next((d for d in devs if d.get("id") == key), None)
    if dev is None:
        dev = {"id": key, "label": info.get("name") or info.get("model") or "Ma caméra", "first_seen": now,
               "connections": 0, "notes": "", "color": "#e8b931"}
        devs.append(dev)
    dev.update(model=info.get("model") or dev.get("model", ""), camera_name=info.get("name") or dev.get("camera_name", ""),
               host=host, last_seen=now, connections=int(dev.get("connections", 0)) + 1, demo=bool(demo))
    save_json(DEVICES_FILE, devs[-50:])
    return dev


def update_device(body):
    devs = list_devices()
    dev = next((d for d in devs if d.get("id") == body.get("id")), None)
    if dev is None:
        return {"ok": False, "error": "appareil inconnu"}
    act = body.get("action")
    if act == "delete":
        devs.remove(dev)
    else:
        for k, n in (("label", 60), ("notes", 2000), ("color", 9), ("liveLut", 80), ("preset", 40)):
            if k in body and isinstance(body[k], str):
                dev[k] = body[k][:n]
    save_json(DEVICES_FILE, devs)
    return {"ok": True, "devices": list_devices()}


def changelog():
    """CHANGELOG.md -> [{version, date, items:[...]}]"""
    out = []
    try:
        with open(CHANGELOG_FILE, "r", encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return out
    cur = None
    for line in text.splitlines():
        m = re.match(r"##\s+\[?([0-9][^\]\s]*)\]?\s*(?:[-—–]\s*(.+))?", line)
        if m:
            cur = {"version": m.group(1), "date": (m.group(2) or "").strip(), "items": []}
            out.append(cur)
        elif cur is not None and re.match(r"\s*[-*]\s+", line):
            cur["items"].append(re.sub(r"^\s*[-*]\s+", "", line).strip())
    return out


BACKUP_FILES = ("presets.json", "preferences.json", "appareils.json", "config.json")


def make_backup():
    import io
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("lumix_studio_sauvegarde.json", json.dumps({"version": VERSION, "date": time.strftime("%Y-%m-%d %H:%M")}))
        for fn in BACKUP_FILES:
            p = os.path.join(DATA_DIR, fn)
            if os.path.isfile(p):
                z.write(p, "donnees/" + fn)
        for fn in os.listdir(LUT_DIR):
            if os.path.splitext(fn)[1].lower() in (".cube", ".vlt", ".json"):
                z.write(os.path.join(LUT_DIR, fn), "luts/" + fn)
    return buf.getvalue()


def restore_backup(data):
    import io
    import zipfile
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return {"ok": False, "error": "ce fichier n'est pas une sauvegarde LensForge"}
    names = z.namelist()
    if "lumix_studio_sauvegarde.json" not in names:
        return {"ok": False, "error": "ce fichier n'est pas une sauvegarde LensForge"}
    n = 0
    for name in names:
        base = os.path.basename(name)
        if name.startswith("donnees/") and base in BACKUP_FILES and base != "config.json":
            dest = os.path.join(DATA_DIR, base)
        elif name.startswith("luts/") and os.path.splitext(base)[1].lower() in (".cube", ".vlt", ".json") and safe_name(os.path.splitext(base)[0]):
            dest = os.path.join(LUT_DIR, base)
        else:
            continue
        data_f = z.read(name)
        if len(data_f) > 20 * 1024 * 1024:
            continue
        with open(dest, "wb") as f:
            f.write(data_f)
        n += 1
    apply_prefs(load_prefs())
    return {"ok": True, "files": n}


# --------------------------------------------------------------------------
# Camera
# --------------------------------------------------------------------------
class Camera:
    def __init__(self, config):
        self.config = config
        self.host = config.get("camera_host", DEFAULT_CAMERA_IP)
        self.device_uuid = config.setdefault("device_uuid", str(uuid.uuid4()).upper())
        self.device_name = config.get("device_name", "LensForge")
        self.connected = False
        self.last_error = ""
        self.lock = threading.Lock()        # une seule requete HTTP a la fois vers la camera
        self.state = {}                     # batterie, REC, carte...
        # retour video
        self.stream_running = False
        self.frame = None
        self.frame_id = 0
        self.frame_time = 0.0
        self.frame_times = []
        self.frame_cond = threading.Condition()
        self._sock = None
        self.frame_size = None              # (largeur, hauteur) des images recues
        self.frame_bytes = []               # (heure, octets) pour le debit
        self.live_quality = "auto"          # auto | vga | qvga (Parametres)
        self.live_level = "vga"             # taille demandee a la camera en ce moment
        self.live_note = ""                 # "wifi_weak" si le mode automatique a baisse la taille
        self._slow_since = None
        self._level_since = 0.0
        self.driver = None                  # appareil d'une autre marque (autres_marques.py), ou None pour une Lumix

    def push_frame(self, frame):
        """Une image JPEG du direct (Lumix ou autre marque) arrive."""
        now = time.time()
        with self.frame_cond:
            self.frame = frame
            self.frame_id += 1
            self.frame_time = now
            self.frame_times = [t for t in self.frame_times if now - t < 2.0] + [now]
            self.frame_bytes = [x for x in self.frame_bytes if now - x[0] < 2.0] + [(now, len(frame))]
            self.frame_cond.notify_all()
        if self.frame_id % 15 == 1:
            self.frame_size = jpeg_size(frame) or self.frame_size

    def camera_fps(self):
        now = time.time()
        recent = [t for t in self.frame_times if now - t < 2.0]
        return round(len(recent) / 2.0, 1)

    def live_info(self):
        now = time.time()
        kb = sum(b for t, b in self.frame_bytes if now - t < 2.0) / 2.0 / 1024
        w, h = self.frame_size or (0, 0)
        return {"w": w, "h": h, "quality": self.live_quality, "level": self.live_level, "note": self.live_note,
                "kbps": round(kb)}

    def apply_live_level(self, level, restart=True):
        """Demande une taille de direct a la camera (vga = 640 x 360, qvga = 320 x 184)."""
        self.live_level = level
        self._level_since = time.time()
        self._slow_since = None
        r = self.set_setting("liveviewsize", level)
        if restart and self.stream_running:     # certaines Lumix ne changent de taille qu'en relancant le flux
            self.cmd("startstream", value=str(STREAM_PORT), timeout=2)
        return r

    def set_live_quality(self, q):
        q = q if q in ("auto", "vga", "qvga") else "auto"
        self.live_quality = q
        self.live_note = ""
        if self.stream_running and not self.driver:
            self.apply_live_level("qvga" if q == "qvga" else "vga")
        return self.live_info()

    def _auto_adapt(self):
        """Mode automatique : 640 x 360 tant que le Wi-Fi suit ; si le direct s'effondre, 320 x 184,
        puis nouvel essai en 640 x 360 un peu plus tard."""
        if self.live_quality != "auto" or not self.stream_running or self.driver:
            return
        now, fps = time.time(), self.camera_fps()
        if self.live_level == "vga":
            if 0 < fps < 10:
                self._slow_since = self._slow_since or now
                if now - self._slow_since > 10:
                    self.apply_live_level("qvga")
                    self.live_note = "wifi_weak"
            else:
                self._slow_since = None
        elif now - self._level_since > 90 and fps >= 20:
            self.apply_live_level("vga")
            self.live_note = ""

    # --- HTTP vers cam.cgi ---
    def url(self, params):
        return "http://%s/cam.cgi?%s" % (self.host, urllib.parse.urlencode(params))

    def cmd(self, mode, type_=None, value=None, value2=None, timeout=4.0):
        if self.driver:
            return self.driver.cmd(mode, type_, value, value2, timeout)
        params = [("mode", mode)]
        if type_:
            params.append(("type", type_))
        if value is not None and value != "":
            params.append(("value", value))
        if value2 is not None and value2 != "":
            params.append(("value2", value2))
        url = self.url(params)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "LensForge/1.0"})
            with self.lock:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    text = r.read().decode("utf-8", "replace")
            if mode == "getstate":
                self._parse_state(text)
            return {"ok": True, "url": url, "text": text, "result": xml_result(text)}
        except (urllib.error.URLError, socket.timeout, OSError) as e:
            self.last_error = str(e)
            return {"ok": False, "url": url, "text": "", "result": None, "error": str(e)}

    def _parse_state(self, text):
        root = parse_xml(text)
        st = root.find("state") if root is not None else None
        if st is not None:
            self.state = {child.tag: (child.text or "").strip() for child in st}

    def connect(self):
        """Demande l'autorisation a la camera (elle peut afficher un message a valider)."""
        if self.driver:
            r = self.driver.connect()
            self.connected = r["connected"]
            return r
        out = {}
        out["accctrl"] = self.cmd("accctrl", "req_acc", self.device_uuid, self.device_name)
        out["recmode"] = self.cmd("camcmd", value="recmode")
        out["state"] = self.cmd("getstate")
        self.connected = bool(out["state"]["ok"] and out["state"]["result"] == "ok")
        return {"connected": self.connected, "details": out}

    def set_with_variants(self, type_, values):
        """Essaie plusieurs ecritures possibles d'une meme valeur (ex : 2389/256, 2390/256)
        puis relit la valeur reellement prise par la camera."""
        last = None
        for v in values[:4]:
            last = self.set_setting(type_, str(v))
            if last["ok"]:
                break
        now = self.get_setting(type_)
        last = last or {"ok": False}
        last["current"] = now["value"] if now["ok"] else None
        return last

    def get_setting(self, type_):
        if self.driver:
            return {"type": type_, "ok": False, "value": None, "result": "err_unsupported", "raw": "", "error": None}
        r = self.cmd("getsetting", type_, timeout=2.5)
        val = None
        if r["ok"]:
            root = parse_xml(r["text"])
            if root is not None:
                sv = root.find("settingvalue")
                if sv is not None:
                    if type_ in sv.attrib:
                        val = sv.attrib[type_]
                    elif sv.attrib:
                        val = list(sv.attrib.values())[0]
                    elif sv.text:
                        val = sv.text.strip()
        return {"type": type_, "ok": r["ok"] and r["result"] == "ok", "value": val,
                "result": r["result"], "raw": r["text"][:400], "error": r.get("error")}

    def set_setting(self, type_, value):
        if self.driver:
            return {"type": type_, "value": value, "ok": False, "result": "err_unsupported", "error": None}
        r = self.cmd("setsetting", type_, value)
        return {"type": type_, "value": value, "ok": r["ok"] and r["result"] == "ok",
                "result": r["result"], "error": r.get("error")}

    def probe(self):
        if self.driver:       # les molettes sont celles des Lumix ; les autres marques ont leur carte « Réglages »
            return {"settings": [], "info": {}, "driver": self.driver.brand}
        results = [self.get_setting(t) for t in KNOWN_SETTINGS]
        for r in results:
            r["label"] = LABELS.get(r["type"], r["type"])
        info = {}
        for t in ("capability", "curmenu"):
            r = self.cmd("getinfo", t, timeout=3)
            info[t] = {"ok": r["ok"] and r["result"] in (None, "ok") and bool(r["text"]),
                       "size": len(r["text"])}
        return {"settings": results, "info": info}

    # --- retour video (la camera envoie des images JPEG en UDP) ---
    def start_stream(self):
        if self.driver:
            return self.driver.start_live()
        if self.stream_running:
            return {"ok": True, "already": True}
        try:
            self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, LIVE_RCVBUF)
            except OSError:
                pass
            self._sock.bind(("0.0.0.0", STREAM_PORT))
            self._sock.settimeout(1.0)
        except OSError as e:
            return {"ok": False, "error": "Port UDP %d indisponible : %s" % (STREAM_PORT, e)}
        self.cmd("camcmd", value="recmode")
        self.frame_size = None
        self.live_note = ""
        self.apply_live_level("qvga" if self.live_quality == "qvga" else "vga", restart=False)
        r = self.cmd("startstream", value=str(STREAM_PORT))
        if not r["ok"]:
            self._sock.close()
            return {"ok": False, "error": r.get("error", "pas de réponse")}
        self.stream_running = True
        threading.Thread(target=self._recv_loop, daemon=True).start()
        threading.Thread(target=self._keepalive_loop, daemon=True).start()
        return {"ok": True, "result": r["result"]}

    def stop_stream(self):
        if self.driver:
            return self.driver.stop_live()
        self.stream_running = False
        self.cmd("stopstream", timeout=2)
        try:
            if self._sock:
                self._sock.close()
        except OSError:
            pass
        return {"ok": True}

    def _recv_loop(self):
        while self.stream_running:
            try:
                data, _addr = self._sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                break
            # [en-tete Panasonic][JPEG] : une image par paquet
            start = data.find(b"\xff\xd8\xff")
            end = data.rfind(b"\xff\xd9")
            if start != -1 and end > start:
                self.push_frame(data[start:end + 2])

    def monitor_loop(self):
        # Hors direct : lit l'etat (batterie, REC) toutes les 4 s quand la camera est connectee.
        while True:
            if self.connected and (not self.stream_running or self.driver):
                r = self.cmd("getstate", timeout=2)
                if not r["ok"]:
                    self.connected = False
            time.sleep(4)

    def _keepalive_loop(self):
        # Sans "getstate" regulier, la camera coupe le flux au bout de quelques secondes.
        # Peu de requetes pendant le direct : chaque requete HTTP ralentit un peu l'envoi des images.
        last_state = 0.0
        while self.stream_running:
            now = time.time()
            if now - last_state >= 4:
                last_state = now
                self.cmd("getstate", timeout=2)
            if now - self.frame_time > 2.5 and self.stream_running:     # flux arrete : on relance vite
                self.cmd("startstream", value=str(STREAM_PORT), timeout=2)
            self._auto_adapt()
            time.sleep(1)


def discover(timeout=2.5):
    """Cherche les cameras Lumix sur le reseau (UPnP/SSDP) + l'IP par defaut."""
    found = {}
    msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n"
           'MAN: "ssdp:discover"\r\nMX: 2\r\nST: %s\r\n\r\n')
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        s.settimeout(0.4)
        for st in ("urn:schemas-upnp-org:device:MediaServer:1", "ssdp:all"):
            s.sendto((msg % st).encode(), ("239.255.255.250", 1900))
        end = time.time() + timeout
        locations = {}
        while time.time() < end:
            try:
                data, addr = s.recvfrom(4096)
            except socket.timeout:
                continue
            except OSError:
                break
            text = data.decode("utf-8", "replace")
            m = re.search(r"(?im)^location:\s*(\S+)", text)
            if m:
                locations[addr[0]] = (m.group(1), text)
        s.close()
        for ip, (loc, text) in locations.items():
            desc = ""
            try:
                with urllib.request.urlopen(loc, timeout=1.5) as r:
                    desc = r.read(20000).decode("utf-8", "replace")
            except (urllib.error.URLError, OSError, ValueError):
                pass
            blob = (text + desc).lower()
            if "panasonic" in blob or "lumix" in blob:
                model = re.search(r"<modelName>([^<]+)</modelName>", desc)
                name = re.search(r"<friendlyName>([^<]+)</friendlyName>", desc)
                found[ip] = {"ip": ip, "model": model.group(1) if model else "",
                             "name": name.group(1) if name else "", "how": "network"}
    except OSError:
        pass
    # Balayage de toutes les adresses du reseau du PC (+ l'IP par defaut de la camera)
    from concurrent.futures import ThreadPoolExecutor

    def is_lumix(ip):
        try:
            with urllib.request.urlopen("http://%s/cam.cgi?mode=getstate" % ip, timeout=0.8) as r:
                return b"camrply" in r.read(2000)
        except (urllib.error.URLError, OSError, ValueError):
            return False

    candidates = {DEFAULT_CAMERA_IP}
    for ip in local_ipv4_addresses():
        prefix = ip.rsplit(".", 1)[0]
        candidates.update("%s.%d" % (prefix, i) for i in range(1, 255))
    candidates -= set(found)
    cand = list(candidates)
    with ThreadPoolExecutor(max_workers=96) as pool:
        results = list(pool.map(is_lumix, cand))
    for ip, ok in zip(cand, results):
        if ok and ip not in found:
            info = camera_identity(ip)     # modele exact (ex. DC-S5D) lu dans la description DLNA de la camera
            found[ip] = {"ip": ip, "model": info.get("model", ""), "name": info.get("name", ""),
                         "how": "camera_wifi" if ip == DEFAULT_CAMERA_IP else "network"}
    return list(found.values())


_PC_IPS = {"t": 0.0, "v": []}


def pc_ips_cached():
    """Adresses du PC, recalculees au plus toutes les 15 s (la recherche peut etre lente sous Windows)."""
    if time.time() - _PC_IPS["t"] > 15:
        _PC_IPS["v"], _PC_IPS["t"] = local_ipv4_addresses(), time.time()
    return _PC_IPS["v"]


def local_ipv4_addresses():
    """Adresses IPv4 privees du PC (Wi-Fi, Ethernet...)."""
    ips = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    for target in ("192.168.54.1", "10.255.255.255", "192.168.1.1"):
        ip = local_ip_towards(target)
        if ip:
            ips.add(ip)
    return sorted(ip for ip in ips
                  if ip.startswith(("192.168.", "10.")) or re.match(r"172\.(1[6-9]|2\d|3[01])\.", ip))


# --------------------------------------------------------------------------
# Presets, LUT, carte SD
# --------------------------------------------------------------------------
def default_presets():
    return [
        {"id": "c1", "name": "C1 - Cinema 4K 25p", "lut": "TEALORNG", "values": {},
         "manual": "MOV 4K/25p/422/10-L, style V-Log, ISO 640, 1/50 s"},
        {"id": "c2", "name": "C2 - Ralenti 4K 50p", "lut": "NATUREL", "values": {},
         "manual": "MOV 4K/50p/420/10-L, style V-Log, ISO 640, 1/100 s"},
        {"id": "c3-1", "name": "C3-1 - Super ralenti 180 i/s", "lut": "NATUREL", "values": {},
         "manual": "FHD/25p/422/10-L + Variable Frame Rate 180, V-Log, 1/360 s"},
        {"id": "c3-2", "name": "C3-2 - Vidéo rapide", "lut": "", "values": {},
         "manual": "MP4 4K/8bit/100M/25p, Cinelike V2, 1/50 s"},
        {"id": "c3-3", "name": "C3-3 - Photo", "lut": "", "values": {},
         "manual": "Mode A, RAW+Fine, style Standard"},
    ]


def list_luts():
    out = []
    for fn in sorted(os.listdir(LUT_DIR)):
        base, ext = os.path.splitext(fn)
        if ext.lower() == ".cube":
            out.append({"name": base,
                        "vlt": os.path.exists(os.path.join(LUT_DIR, base + ".vlt")),
                        "params": os.path.exists(os.path.join(LUT_DIR, base + ".json"))})
    return out


def lut_name_ok(name):
    return bool(re.fullmatch(r"[A-Z0-9]{1,8}", name or ""))


def validate_vlt(text):
    lines = text.replace("\r\n", "\n").split("\n")
    if lines[:3] != ["# panasonic vlt file version 1.0", '# source vlt file ""', "LUT_3D_SIZE 17"]:
        return False
    rows = [l for l in lines[4:] if l.strip()]
    if len(rows) != 4913:
        return False
    for l in rows:
        parts = l.split(" ")
        if len(parts) != 3 or not all(p.isdigit() and 0 <= int(p) <= 4095 for p in parts):
            return False
    return True


def list_drives():
    drives = []
    if os.name == "nt":
        import ctypes
        kinds = {2: "amovible", 3: "disque", 4: "réseau", 5: "CD"}
        for letter in string.ascii_uppercase:
            root = "%s:\\" % letter
            if os.path.exists(root):
                t = ctypes.windll.kernel32.GetDriveTypeW(root)
                label = ctypes.create_unicode_buffer(256)
                ctypes.windll.kernel32.GetVolumeInformationW(root, label, 256, None, None, None, None, 0)
                drives.append({"path": root, "kind": kinds.get(t, "autre"), "label": label.value,
                               "removable": t == 2})
    else:
        for base in ("/media", "/mnt", "/Volumes"):
            if os.path.isdir(base):
                for d in os.listdir(base):
                    p = os.path.join(base, d)
                    if os.path.isdir(p):
                        drives.append({"path": p, "kind": "amovible", "label": d, "removable": True})
    return drives


def copy_to_card(dest, names):
    if not dest or not os.path.isdir(dest):
        return {"ok": False, "error": "Dossier introuvable : %s" % dest}
    if len(names) > 4:
        return {"ok": False, "error": "La S5D garde 4 LUT maximum."}
    copied = []
    for n in names:
        src = os.path.join(LUT_DIR, n + ".vlt")
        if not lut_name_ok(n) or not os.path.exists(src):
            return {"ok": False, "error": "LUT invalide ou sans fichier .vlt : %s" % n}
        shutil.copyfile(src, os.path.join(dest, n + ".vlt"))
        copied.append(n + ".vlt")
    return {"ok": True, "copied": copied, "dest": dest}


# --------------------------------------------------------------------------
# Serveur web local (interface dans le navigateur)
# --------------------------------------------------------------------------
STATE = {}


def sync_driver(cam, brand=None):
    """Branche le pilote de la marque choisie (Paramètres → Mon appareil photo), ou revient au pilotage Lumix.
    Chaque marque garde sa propre adresse (config « hosts »)."""
    if brand is None:
        brand = (load_prefs().get("camera") or {}).get("brand") or "panasonic"
    cls = autres_marques.DRIVERS.get(brand)
    cur = cam.driver.brand if cam.driver else "panasonic"
    key = brand if cls else "panasonic"
    if key == cur:
        return
    cfg = STATE.get("config", {})
    hosts = cfg.setdefault("hosts", {})
    hosts[cur] = cam.host
    if cam.stream_running:
        cam.stop_stream()
    cam.connected = False
    cam.state = {}
    cam.frame = None
    cam.driver = cls(cam) if cls else None
    if STATE.get("demo"):
        if cls:
            import fake_autres
            cam.host = "127.0.0.1:%d" % fake_autres.start(brand)
        else:
            cam.host = STATE.get("lumix_demo_host", cam.host)
        return
    cam.host = hosts.get(key) or (cls.default_host if cls else DEFAULT_CAMERA_IP) or cam.host
    cfg["camera_host"] = cam.host
    save_json(CONFIG_FILE, cfg)


def driver_info(cam):
    d = cam.driver
    return {"brand": d.brand, "label": d.label, "caps": d.caps, "model": d.model} if d else None


class Handler(BaseHTTPRequestHandler):
    server_version = "LensForge/1.0"

    def log_message(self, fmt, *args):
        pass  # console silencieuse

    # --- reponses ---
    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_bytes(self, data, ctype, cache=False):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "max-age=3600" if cache else "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_file(self, path, ctype):
        try:
            with open(path, "rb") as f:
                body = f.read()
        except OSError:
            return self.send_json({"error": "introuvable"}, 404)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 20 * 1024 * 1024:
            return {}
        raw = self.rfile.read(n) if n else b""
        try:
            return json.loads(raw.decode("utf-8") or "{}")
        except ValueError:
            return {}

    def _local_only(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def handle_export(self):
        """Corps binaire : [u32 taille JSON][JSON][u32 taille EXIF][EXIF d'origine][image]."""
        n = int(self.headers.get("Content-Length") or 0)
        if not 8 < n < 600 * 1024 * 1024:
            return {"ok": False, "error": "taille"}
        body = self.rfile.read(n)
        try:
            jl = struct.unpack("<I", body[:4])[0]
            opt = json.loads(body[4:4 + jl].decode("utf-8"))
            p = 4 + jl
            el = struct.unpack("<I", body[p:p + 4])[0]
            orig_exif = body[p + 4:p + 4 + el] or None
            img = body[p + 4 + el:]
        except (struct.error, ValueError):
            return {"ok": False, "error": "requête invalide"}
        fmt = opt.get("format", "jpeg")
        w, h = int(opt.get("width", 0)), int(opt.get("height", 0))
        sw = "LensForge " + VERSION
        keep = opt.get("meta", "keep") != "none"
        tiff = exif.build(orig_exif, w, h, sw, keep=keep, remove_gps=opt.get("meta") == "nogps") if keep else None
        try:
            if fmt == "jpeg":
                data, ext = exif.jpeg_with_exif(img, tiff), ".jpg"
            elif fmt == "png":
                data, ext = exif.png_with_exif(img, tiff, sw), ".png"
            elif fmt == "webp":
                data, ext = exif.webp_with_exif(img, tiff, w, h), ".webp"
            elif fmt == "pdf":
                data, ext = exif.pdf_from_jpeg(img, w, h, opt.get("name", "photo"), sw), ".pdf"
            elif fmt == "tiff":
                if len(img) != w * h * 4:
                    return {"ok": False, "error": "image incomplète"}
                mk = {}
                if keep:
                    for tag, typ, cnt, raw in exif.parse(orig_exif).get("ifd0", []):
                        if tag in (0x010F, 0x0110) and typ == 2:
                            mk[tag] = raw[:cnt].split(b"\x00")[0].decode("latin-1").strip()
                data, ext = exif.tiff_from_rgba(img, w, h, sw, mk.get(0x010F), mk.get(0x0110)), ".tif"
            elif fmt == "heif":
                if not exif.heif_available():
                    return {"ok": False, "error": "HEIF indisponible sur ce PC (module pillow-heif absent)."}
                data, ext = exif.heif_from_rgba(img, w, h, opt.get("quality", 90), tiff), ".heic"
            else:
                return {"ok": False, "error": "format inconnu"}
        except Exception as e:  # noqa
            return {"ok": False, "error": "conversion impossible : %s" % e}
        try:
            path = media.save_bytes(opt.get("dest"), opt.get("name"), ext, data, exact=opt.get("path"))
        except PermissionError as e:
            return {"ok": False, "error": str(e)}
        except OSError as e:
            return {"ok": False, "error": "écriture impossible : %s" % e}
        return {"ok": True, "path": path, "size": len(data), "folder": os.path.dirname(path)}

    def stream_live(self, cam):
        """Pousse chaque image des qu'elle arrive : [4 octets taille][JPEG], en continu."""
        try:   # envoi immediat de chaque image (sans attendre d'en avoir plusieurs)
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 1 << 20)
        except OSError:
            pass
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        last = -1
        try:
            while True:
                with cam.frame_cond:
                    if cam.frame_id == last:
                        cam.frame_cond.wait(timeout=2.0)
                    frame, fid = cam.frame, cam.frame_id
                if frame is None or fid == last:
                    if not cam.stream_running:
                        self.wfile.write((0).to_bytes(4, "big"))  # signal "pas d'image"
                        self.wfile.flush()
                    continue
                last = fid
                self.wfile.write(len(frame).to_bytes(4, "big") + frame)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            return

    # --- GET ---
    def do_GET(self):
        if not self._local_only():
            return self.send_json({"error": "accès local uniquement"}, 403)
        path = urllib.parse.urlparse(self.path).path
        cam = STATE["camera"]
        types = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png",
                 ".svg": "image/svg+xml"}
        if path == "/":
            return self.send_file(os.path.join(WEB_DIR, "index.html"), types[".html"])
        if path == "/web/lang.js":
            lang = ui_language(self.headers.get("Accept-Language"))
            data = "{}"
            if lang != "fr":
                try:
                    with open(os.path.join(WEB_DIR, "i18n", lang + ".json"), "r", encoding="utf-8") as f:
                        data = f.read()
                except OSError:
                    lang, data = "fr", "{}"
            js = "window.I18N_LANG=%s;window.I18N_DICT=%s;" % (json.dumps(lang), data)
            out = js.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)
            return
        if path.startswith("/web/"):
            fn = os.path.basename(path)
            return self.send_file(os.path.join(WEB_DIR, fn), types.get(os.path.splitext(fn)[1], "application/octet-stream"))
        if path.startswith("/luts/"):
            fn = os.path.basename(path)
            if os.path.splitext(fn)[1].lower() in (".cube", ".vlt", ".json"):
                return self.send_file(os.path.join(LUT_DIR, fn), "text/plain; charset=utf-8")
            return self.send_json({"error": "type refusé"}, 400)
        if path == "/api/status":
            STATE["ui_seen"] = time.time()
            return self.send_json({"host": cam.host, "connected": cam.connected, "demo": STATE["demo"], "version": VERSION,
                                   "streaming": cam.stream_running, "frame_id": cam.frame_id,
                                   "last_error": cam.last_error, "pc_ip": local_ip_towards(cam.host), "device": STATE.get("device"),
                                   "pc_ips": pc_ips_cached(), "camera_fps": cam.camera_fps(), "live": cam.live_info(),
                                   "state": cam.state, "driver": driver_info(cam)})
        if path == "/api/live":
            return self.stream_live(cam)
        if path == "/api/seq":
            return self.send_json(STATE["seq"].status())
        if path == "/api/drv/settings":
            if not cam.driver or not cam.connected:
                return self.send_json({"settings": []})
            try:
                return self.send_json({"settings": cam.driver.settings()})
            except (urllib.error.URLError, OSError, ValueError, autres_marques.Refused) as e:
                return self.send_json({"settings": [], "error": str(e)})
        if path == "/api/update":
            up = STATE["updater"]
            return self.send_json(dict(up.status(), download=up.progress(),
                                       enabled=load_prefs().get("checkUpdates", True) is not False))
        if path == "/api/frame":
            if not cam.frame:
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Frame-Id", str(cam.frame_id))
            self.send_header("Content-Length", str(len(cam.frame)))
            self.end_headers()
            self.wfile.write(cam.frame)
            return
        if path == "/api/luts":
            return self.send_json(list_luts())
        if path == "/api/presets":
            return self.send_json(load_json(PRESETS_FILE, default_presets()))
        if path == "/api/drives":
            return self.send_json(list_drives())
        if path == "/api/labels":
            return self.send_json(LABELS)
        if path == "/api/prefs":
            return self.send_json({"prefs": load_prefs(), "photosDir": media.PHOTOS_DIR, "defaultPhotosDir": media.DEFAULT_PHOTOS_DIR,
                                   "cpu": os.cpu_count() or 4, "version": VERSION, "frozen": FROZEN, "dataDir": USER_DIR})
        if path == "/api/devices":
            return self.send_json(list_devices())
        if path == "/api/changelog":
            return self.send_json(changelog())
        if path == "/api/backup":
            data = make_backup()
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", 'attachment; filename="LensForge_sauvegarde_%s.zip"' % time.strftime("%Y-%m-%d"))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
        if path in ("/api/media/local/thumb", "/api/media/local/file"):
            p = q.get("p", "")
            if not media.is_allowed(p) or not os.path.isfile(p):
                return self.send_json({"error": "fichier non autorisé"}, 403)
            data = media.local_thumb(p) if path.endswith("thumb") else None
            if data is None:
                data = media.local_viewable(p)
            if data is None:
                return self.send_json({"error": "aperçu indisponible"}, 404)
            return self.send_bytes(data, "image/jpeg", cache=True)
        if path == "/api/media/cam":
            u = q.get("u", "")
            if not media.camera_url_ok(cam, u):
                return self.send_json({"error": "adresse refusée"}, 403)
            try:
                data, ctype = media.fetch_camera(u)
            except (urllib.error.URLError, OSError) as e:
                return self.send_json({"error": str(e)}, 502)
            return self.send_bytes(data, ctype, cache=True)
        if path == "/api/export/formats":
            return self.send_json({"heif": exif.heif_available(), "software": "LensForge " + VERSION})
        if path == "/api/job":
            job = media.JOBS.get(q.get("id", ""))
            return self.send_json(job or {"error": "inconnu"})
        return self.send_json({"error": "introuvable"}, 404)

    # --- POST ---
    def do_POST(self):
        if not self._local_only():
            return self.send_json({"error": "accès local uniquement"}, 403)
        if self.headers.get("X-Lumix-Studio") != "1":
            return self.send_json({"error": "requête refusée"}, 403)
        path = urllib.parse.urlparse(self.path).path
        cam = STATE["camera"]
        cfg = STATE["config"]
        if path == "/api/save-image":
            q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 < n < 400 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "taille"}, 400)
            data = self.rfile.read(n)
            if data[:2] != b"\xff\xd8" and data[:4] != b"\x89PNG":
                return self.send_json({"ok": False, "error": "format"}, 400)
            sz = exif.jpeg_size(data) if data[:2] == b"\xff\xd8" else None
            if sz:   # signe le fichier : "LensForge" comme logiciel
                data = exif.jpeg_with_exif(data, exif.build(None, sz[0], sz[1], "LensForge " + VERSION))
            return self.send_json({"ok": True, "path": media.save_image(q.get("folder"), q.get("name"), data)})
        if path == "/api/export":
            return self.send_json(self.handle_export())
        if path == "/api/save-video":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            n = int(self.headers.get("Content-Length") or 0)
            fmt = (q.get("format") or ["webm"])[0]
            if fmt not in ("mp4", "webm") or not 0 < n < 4 * 1024 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "requête invalide"}, 400)
            data = self.rfile.read(n)
            try:
                p = media.save_bytes(None, None, "." + fmt, data, exact=(q.get("path") or [""])[0])
            except PermissionError as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError as e:
                return self.send_json({"ok": False, "error": "écriture impossible : %s" % e})
            return self.send_json({"ok": True, "path": p, "size": len(data)})
        if path == "/api/restore":
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 < n < 200 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "taille"}, 400)
            return self.send_json(restore_backup(self.rfile.read(n)))
        body = self.read_body()

        if path == "/api/media/local/list":
            return self.send_json(media.list_local(body.get("path", "")))
        if path == "/api/media/camera/list":
            return self.send_json(media.list_camera(cam))
        if path == "/api/media/new-on-card":
            r = media.new_on_card(body.get("path", ""))
            return self.send_json({"ok": r.get("ok"), "count": len(r.get("files", [])), "dcim": r.get("dcim"), "error": r.get("error")})
        if path == "/api/media/import-new":
            return self.send_json(media.import_new(body.get("path", "")))
        if path == "/api/media/import":
            items = body.get("items") or []
            if not items:
                return self.send_json({"ok": False, "error": "rien a importer"}, 400)
            return self.send_json(media.start_import(cam, items))
        if path == "/api/pick-folder":
            return self.send_json({"path": media.pick_folder()})
        if path == "/api/pick-save":
            p = media.pick_save(body.get("name"), body.get("folder"), body.get("format") or "jpeg", body.get("formats"))
            return self.send_json({"path": p, "format": media.EXT_FORMAT.get(os.path.splitext(p)[1].lower(), "") if p else "",
                                   "folder": os.path.dirname(p) if p else ""})
        if path == "/api/autostart":
            if "on" in body:
                return self.send_json(set_autostart(bool(body["on"])))
            return self.send_json(get_autostart())
        if path == "/api/open-folder":
            return self.send_json({"ok": media.open_folder(body.get("path"))})

        if path == "/api/discover":
            if cam.driver:
                found = autres_marques.discover(cam.driver, [cam.host])
                for c in found:
                    c["how"] = "demo" if STATE["demo"] else c["how"]
                return self.send_json(found)
            if STATE["demo"]:
                found = [{"ip": cam.host, "model": "DC-S5D", "name": "Caméra de démonstration", "how": "demo"}]
            else:
                found = discover()
            for c in found:
                if c.get("model"):
                    DISCOVERED[c["ip"].split(":")[0]] = {"model": c.get("model", ""), "name": c.get("name", "")}
            return self.send_json(found)
        if path == "/api/host":
            host = (body.get("host") or "").strip()
            if not re.fullmatch(r"[A-Za-z0-9.\-]+(:\d{1,5})?", host):
                return self.send_json({"ok": False, "error": "Adresse invalide"}, 400)
            cam.host = host
            cam.connected = False
            cfg["camera_host"] = host
            cfg.setdefault("hosts", {})[cam.driver.brand if cam.driver else "panasonic"] = host
            if not STATE["demo"]:
                save_json(CONFIG_FILE, cfg)
            return self.send_json({"ok": True, "host": host})
        if path == "/api/connect":
            r = cam.connect()
            if r.get("connected"):
                try:
                    info = None
                    if cam.driver:
                        d = cam.driver
                        info = {"model": d.model, "name": d.name, "udn": "%s:%s" % (d.brand, d.model or cam.host)}
                    r["device"] = record_connection(cam.host, STATE["demo"], info)
                    STATE["device"] = r["device"]["id"]
                except (OSError, ValueError):
                    pass
            return self.send_json(r)
        if path == "/api/prefs":
            try:
                changes = body.get("set") or {}
                prefs = save_prefs(changes)
                if "camera" in changes:
                    sync_driver(cam, (changes.get("camera") or {}).get("brand") or "panasonic")
                if "deviceName" in changes:
                    cam.device_name = safe_name(str(changes["deviceName"] or ""), 20) or "LensForge"
                return self.send_json({"ok": True})
            except (OSError, ValueError) as e:
                return self.send_json({"ok": False, "error": str(e)})
        if path == "/api/devices":
            return self.send_json(update_device(body))
        if path == "/api/pick-photos-dir":
            p = media.pick_folder()
            if p:
                save_prefs({"photosDir": p})
            return self.send_json({"path": p, "photosDir": media.PHOTOS_DIR})
        if path == "/api/backup-save":
            p = media.pick_save("LensForge_sauvegarde_" + time.strftime("%Y-%m-%d"), None, "zip", ["zip"])
            if not p:
                return self.send_json({"ok": False, "cancelled": True})
            data = make_backup()
            try:
                media.save_bytes(None, None, ".zip", data, exact=p)
            except OSError as e:
                return self.send_json({"ok": False, "error": str(e)})
            return self.send_json({"ok": True, "path": p, "size": len(data)})
        if path == "/api/data-folder":
            return self.send_json({"ok": media.open_path(USER_DIR)})
        if path == "/api/cmd":
            mode = (body.get("mode") or "").strip()
            if not re.fullmatch(r"[a-z_]{2,20}", mode):
                return self.send_json({"ok": False, "error": "mode invalide"}, 400)
            r = cam.cmd(mode, body.get("type") or None, body.get("value"), body.get("value2"))
            if mode == "camcmd" and str(body.get("value", "")).startswith("video_rec") and not cam.driver:
                cam.cmd("getstate", timeout=2)      # bouton REC à jour tout de suite
            return self.send_json(r)
        if path == "/api/probe":
            return self.send_json(cam.probe())
        if path == "/api/setting":
            type_ = body.get("type", "")
            if not re.fullmatch(r"[a-z0-9_]{2,30}", type_):
                return self.send_json({"ok": False, "error": "type invalide"}, 400)
            values = body.get("values") or [body.get("value", "")]
            return self.send_json(cam.set_with_variants(type_, [str(v) for v in values]))
        if path == "/api/settings/read":
            types = [t for t in (body.get("types") or []) if re.fullmatch(r"[a-z0-9_]{2,30}", t)]
            out = {}
            for t in types[:30]:
                r = cam.get_setting(t)
                if r["ok"]:
                    out[t] = r["value"]
            return self.send_json(out)
        if path == "/api/drv/setting":
            if not cam.driver:
                return self.send_json({"ok": False, "error": "err_unsupported"})
            sid, val = str(body.get("id", ""))[:40], str(body.get("value", ""))[:60]
            return self.send_json(cam.driver._run(lambda: cam.driver.set_setting(sid, val)))
        if path == "/api/stream/start":
            return self.send_json(cam.start_stream())
        if path == "/api/stream/stop":
            return self.send_json(cam.stop_stream())
        if path == "/api/seq/focus":
            return self.send_json(STATE["seq"].start_focus(body.get("count", 10), body.get("step", "normal"),
                                                           body.get("direction", "far"), body.get("delay", 1.5)))
        if path == "/api/seq/interval":
            return self.send_json(STATE["seq"].start_interval(body.get("every", 5), body.get("count", 0)))
        if path == "/api/seq/stop":
            return self.send_json(STATE["seq"].stop())
        if path == "/api/update/check":
            return self.send_json(STATE["updater"].check())
        if path == "/api/update/install":
            return self.send_json(STATE["updater"].install(quit_app))
        if path == "/api/open-url":
            return self.send_json(miseajour.open_release_page(str(body.get("url") or "")))
        if path == "/api/quit":           # une version plus recente de LensForge demande la place
            threading.Timer(0.3, quit_app).start()
            return self.send_json({"ok": True})
        if path == "/api/show":           # LensForge relance alors qu'il est deja ouvert : on montre la fenetre
            return self.send_json({"ok": show_window()})
        if path == "/api/live/quality":
            q = str(body.get("quality") or "auto")
            save_prefs({"liveQuality": q})
            return self.send_json(cam.set_live_quality(q))

        # presets
        if path == "/api/presets/save":
            presets = body.get("presets")
            if not isinstance(presets, list):
                return self.send_json({"ok": False, "error": "format"}, 400)
            save_json(PRESETS_FILE, presets)
            return self.send_json({"ok": True})
        if path == "/api/presets/capture":
            types = body.get("types") or KNOWN_SETTINGS
            values = {}
            for t in types:
                r = cam.get_setting(t)
                if r["ok"] and r["value"] is not None:
                    values[t] = r["value"]
            return self.send_json({"ok": bool(values), "values": values})
        if path == "/api/presets/apply":
            values = body.get("values") or {}
            cam.cmd("camcmd", value="recmode")
            results = [cam.set_setting(t, str(v)) for t, v in values.items()]
            return self.send_json({"ok": all(r["ok"] for r in results), "results": results})

        # LUT
        if path == "/api/luts/save":
            name = (body.get("name") or "").upper()
            if not lut_name_ok(name):
                return self.send_json({"ok": False, "error": "Nom : 1 à 8 lettres/chiffres, sans accent"}, 400)
            cube, vlt = body.get("cube") or "", body.get("vlt") or ""
            if not cube.startswith("TITLE") or not validate_vlt(vlt):
                return self.send_json({"ok": False, "error": "Contenu de LUT invalide"}, 400)
            with open(os.path.join(LUT_DIR, name + ".cube"), "w", encoding="utf-8", newline="\n") as f:
                f.write(cube)
            with open(os.path.join(LUT_DIR, name + ".vlt"), "w", encoding="ascii", newline="") as f:
                f.write(vlt.replace("\r\n", "\n").replace("\n", "\r\n"))
            if isinstance(body.get("params"), dict):
                save_json(os.path.join(LUT_DIR, name + ".json"), body["params"])
            return self.send_json({"ok": True, "name": name})
        if path == "/api/luts/delete":
            name = (body.get("name") or "").upper()
            if not lut_name_ok(name):
                return self.send_json({"ok": False}, 400)
            for ext in (".cube", ".vlt", ".json"):
                p = os.path.join(LUT_DIR, name + ext)
                if os.path.exists(p):
                    os.remove(p)
            return self.send_json({"ok": True})

        # carte SD
        if path == "/api/sdcard/copy":
            return self.send_json(copy_to_card(body.get("dest"), body.get("luts") or []))

        return self.send_json({"error": "introuvable"}, 404)


RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


OLD_RUN_NAME = "Lumix Studio"   # nom de la valeur avant la 3.9


def get_autostart():
    """Lancement au demarrage de Windows (cle Run de l'utilisateur, pas besoin d'etre administrateur)."""
    if os.name != "nt" or not FROZEN:
        return {"available": False, "on": False}
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            v, _ = winreg.QueryValueEx(k, "LensForge")
            return {"available": True, "on": bool(v)}
    except OSError:
        pass
    try:   # reglage fait avec Lumix Studio (avant la 3.9) : on le reprend sous le nouveau nom
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.QueryValueEx(k, OLD_RUN_NAME)
        return set_autostart(True)
    except OSError:
        return {"available": True, "on": False}


def set_autostart(on):
    if os.name != "nt" or not FROZEN:
        return {"available": False, "on": False}
    import winreg
    try:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            try:
                winreg.DeleteValue(k, OLD_RUN_NAME)
            except OSError:
                pass
            if on:
                winreg.SetValueEx(k, "LensForge", 0, winreg.REG_SZ, '"%s" --window' % sys.executable)
            else:
                try:
                    winreg.DeleteValue(k, "LensForge")
                except OSError:
                    pass
    except OSError as e:
        return {"available": True, "on": not on, "error": str(e)}
    return get_autostart()


def pick_save_dialog(out_path, arg):
    """Lance par media._pick_save_tk() : boite « Enregistrer sous » (si PowerShell n'est pas disponible)."""
    path = ""
    try:
        o = json.loads(arg)
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        path = filedialog.asksaveasfilename(title=tr("Enregistrer sous"), initialdir=o.get("dir"), initialfile=o.get("name"),
                                            filetypes=[tuple(t) for t in o.get("types", [])] or None) or ""
        root.destroy()
    except Exception:  # noqa
        path = ""
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(path)


def pick_folder_dialog(out_path):
    """Lance par media.pick_folder() dans un processus a part : boite 'Choisir un dossier'."""
    path = ""
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        path = filedialog.askdirectory(title=tr("Choisis la carte SD ou le dossier de photos")) or ""
        root.destroy()
    except Exception:  # noqa - pas de tkinter : on renvoie vide
        path = ""
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(path)


def quit_app():
    """Ferme proprement LensForge (fenetre, direct, serveur)."""
    cam = STATE.get("camera")
    try:
        if cam is not None and cam.stream_running:
            cam.stop_stream()
    except Exception:  # noqa
        pass
    w = STATE.get("window")
    if w is not None:
        try:
            w.destroy()
            return
        except Exception:  # noqa
            pass
    os._exit(0)


def show_window():
    w = STATE.get("window")
    if w is None:
        return False
    for fn in ("restore", "show"):
        try:
            getattr(w, fn)()
        except Exception:  # noqa
            pass
    try:
        w.on_top = True
        time.sleep(0.2)
        w.on_top = False
    except Exception:  # noqa
        pass
    return True


def other_instance():
    """Un autre LensForge deja ouvert sur ce PC ? -> (port, version) ou None."""
    for p in range(UI_PORT, UI_PORT + 4):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/api/status" % p, timeout=0.6) as r:
                data = json.loads(r.read(200000).decode("utf-8"))
            if isinstance(data, dict) and "version" in data:
                return p, str(data.get("version") or "0")
        except (urllib.error.URLError, OSError, ValueError):
            continue
    return None


def post_local(port, path):
    try:
        req = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path), data=b"{}", method="POST",
                                     headers={"X-Lumix-Studio": "1", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=2) as r:
            return json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, ValueError):
        return None


def single_instance():
    """True si ce lancement doit continuer. Meme version ou plus recente deja ouverte : on la montre et on
    s'arrete ; version plus ancienne : on lui demande de se fermer (apres une mise a jour)."""
    other = other_instance()
    if not other:
        return True
    port, ver = other
    if miseajour.vtuple(ver) >= miseajour.vtuple(VERSION):
        post_local(port, "/api/show")
        return False
    post_local(port, "/api/quit")
    for _ in range(30):
        time.sleep(0.2)
        if not other_instance():
            break
    return True


def run_window(url, httpd, cam):
    """Ouvre l'interface dans sa propre fenetre (pywebview / Edge WebView2). False si indisponible."""
    try:
        import webview  # pywebview
    except ImportError:
        return False
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    window = webview.create_window("LensForge", url, width=1440, height=920, min_size=(980, 640),
                                   background_color="#0e0f11")
    STATE["window"] = window

    def watchdog():
        # Fenetre restee noire (page pas chargee) : on recharge l'interface, deux fois au plus.
        t0 = time.time()
        for delay in (7, 15):
            while time.time() - t0 < delay:
                time.sleep(0.5)
                if STATE.get("ui_seen"):
                    return
            try:
                window.load_url(url)
            except Exception:  # noqa
                return

    try:
        webview.start(watchdog, private_mode=False, storage_path=os.path.join(USER_DIR, "fenetre"))
    except TypeError:          # anciennes versions de pywebview
        webview.start(watchdog)
    if cam.stream_running:
        cam.stop_stream()
    httpd.shutdown()
    return True


def main():
    if "--pick-save" in sys.argv:
        i = sys.argv.index("--pick-save")
        if i + 2 < len(sys.argv):
            pick_save_dialog(sys.argv[i + 1], sys.argv[i + 2])
        return
    if "--pick-folder" in sys.argv:
        i = sys.argv.index("--pick-folder")
        if i + 1 < len(sys.argv):
            pick_folder_dialog(sys.argv[i + 1])
        return
    demo = "--demo" in sys.argv
    if not demo and "--new-instance" not in sys.argv and not single_instance():
        return
    media.load_export_dirs(os.path.join(USER_DIR, "dossiers.json"))
    apply_prefs(load_prefs())
    config = load_json(CONFIG_FILE, {})
    if demo:
        import fake_camera
        port = fake_camera.start()
        config = dict(config, camera_host="127.0.0.1:%d" % port)
    cam = Camera(config)
    lq = load_prefs().get("liveQuality")
    cam.live_quality = lq if lq in ("auto", "vga", "qvga") else "auto"
    dn = load_prefs().get("deviceName")
    if isinstance(dn, str) and safe_name(dn, 20):
        cam.device_name = safe_name(dn, 20)
    if not demo:
        save_json(CONFIG_FILE, config)
    STATE.update(camera=cam, config=config, demo=demo, updater=miseajour.Updater(VERSION, FROZEN), seq=sequences.Sequencer(cam),
                 lumix_demo_host=cam.host)
    sync_driver(cam)
    threading.Thread(target=cam.monitor_loop, daemon=True).start()
    threading.Thread(target=STATE["updater"].loop, args=(lambda: load_prefs().get("checkUpdates", True) is not False,),
                     daemon=True).start()

    port = UI_PORT
    for p in range(UI_PORT, UI_PORT + 20):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
            port = p
            break
        except OSError:
            continue
    else:
        print("Impossible d'ouvrir un port local.")
        return
    url = "http://127.0.0.1:%d/" % port
    if (FROZEN or "--window" in sys.argv) and "--browser" not in sys.argv:
        if run_window(url, httpd, cam):
            return
    print("=" * 60)
    print(" LensForge est lancé%s" % (" (MODE DÉMO, caméra simulée)" if demo else ""))
    print(" Ouvre : %s" % url)
    print(" Pour quitter : ferme cette fenêtre (ou Ctrl+C)")
    print("=" * 60)
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        cam.stop_stream() if cam.stream_running else None


if __name__ == "__main__":
    main()
