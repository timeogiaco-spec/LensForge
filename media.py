# -*- coding: utf-8 -*-
"""LensForge - photos : carte SD de la camera (Wi-Fi / DLNA), dossiers locaux
(camera en USB "stockage", lecteur de carte), miniatures, import."""
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

PHOTO_EXT = {".jpg", ".jpeg"}
RAW_EXT = {".rw2", ".raw"}
VIDEO_EXT = {".mp4", ".mov", ".mts"}
DEFAULT_PHOTOS_DIR = os.path.join(os.path.expanduser("~"), "Pictures", "LensForge")
_OLD_PHOTOS_DIR = os.path.join(os.path.expanduser("~"), "Pictures", "Lumix Studio")   # avant la 3.9
if not os.path.isdir(DEFAULT_PHOTOS_DIR) and os.path.isdir(_OLD_PHOTOS_DIR):
    DEFAULT_PHOTOS_DIR = _OLD_PHOTOS_DIR   # on ne deplace pas les photos deja enregistrees
PHOTOS_DIR = DEFAULT_PHOTOS_DIR      # peut etre change dans Parametres

ALLOWED_ROOTS = set()   # dossiers ouverts par l'utilisateur pendant cette session
EXPORT_DIRS = set()     # dossiers choisis par l'utilisateur pour "Enregistrer sous"
SAVE_PATHS = set()      # fichiers choisis dans la boite "Enregistrer sous" (ecrasement autorise)
WRITTEN = set()         # fichiers ecrits par le logiciel pendant cette session
DIRS_FILE = None        # fichier ou les dossiers choisis sont memorises (defini par lensforge.py)
JOBS = {}


def _local(tag):
    return tag.rsplit("}", 1)[-1]


# --------------------------------------------------------------------------
# Miniatures
# --------------------------------------------------------------------------
def _tiff_thumb(tiff):
    """Miniature JPEG de l'IFD1 d'un bloc EXIF/TIFF."""
    if len(tiff) < 8 or tiff[:2] not in (b"II", b"MM"):
        return None
    e = "<" if tiff[:2] == b"II" else ">"
    try:
        ifd0 = struct.unpack(e + "I", tiff[4:8])[0]
        n0 = struct.unpack(e + "H", tiff[ifd0:ifd0 + 2])[0]
        ifd1 = struct.unpack(e + "I", tiff[ifd0 + 2 + 12 * n0: ifd0 + 6 + 12 * n0])[0]
        if not ifd1:
            return None
        n1 = struct.unpack(e + "H", tiff[ifd1:ifd1 + 2])[0]
        off = ln = None
        for i in range(n1):
            p = ifd1 + 2 + 12 * i
            tag = struct.unpack(e + "H", tiff[p:p + 2])[0]
            val = struct.unpack(e + "I", tiff[p + 8:p + 12])[0]
            if tag == 0x0201:
                off = val
            elif tag == 0x0202:
                ln = val
        if off and ln and tiff[off:off + 2] == b"\xff\xd8":
            return tiff[off:off + ln]
    except (struct.error, IndexError):
        return None
    return None


def jpeg_exif_thumb(head):
    if head[:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 4 <= len(head):
        if head[i] != 0xFF:
            return None
        m = head[i + 1]
        if m in (0xDA, 0xD9):
            return None
        seglen = struct.unpack(">H", head[i + 2:i + 4])[0]
        if m == 0xE1 and head[i + 4:i + 10] == b"Exif\x00\x00":
            return _tiff_thumb(head[i + 10:i + 2 + seglen])
        i += 2 + seglen
    return None


def rw2_preview(path):
    """Apercu JPEG integre dans un RAW Panasonic (.RW2, balise JpgFromRaw 0x002E)."""
    try:
        with open(path, "rb") as f:
            head = f.read(8)
            if head[:4] not in (b"IIU\x00", b"II*\x00"):
                return None
            ifd = struct.unpack("<I", head[4:8])[0]
            f.seek(ifd)
            n = struct.unpack("<H", f.read(2))[0]
            for _ in range(n):
                tag, typ, cnt, val = struct.unpack("<HHII", f.read(12))
                if tag == 0x002E and cnt > 1000:
                    f.seek(val)
                    data = f.read(cnt)
                    s = data.find(b"\xff\xd8")
                    return data[s:] if s != -1 else None
    except (OSError, struct.error):
        return None
    return None


def local_thumb(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in PHOTO_EXT:
        with open(path, "rb") as f:
            t = jpeg_exif_thumb(f.read(131072))
        return t
    if ext in RAW_EXT:
        prev = rw2_preview(path)
        if prev:
            return jpeg_exif_thumb(prev[:131072]) or prev
    return None


def local_viewable(path):
    """Octets JPEG affichables par le navigateur (le fichier, ou l'apercu du RAW)."""
    ext = os.path.splitext(path)[1].lower()
    if ext in RAW_EXT:
        return rw2_preview(path)
    if ext in PHOTO_EXT:
        with open(path, "rb") as f:
            return f.read()
    return None


# --------------------------------------------------------------------------
# Dossiers locaux
# --------------------------------------------------------------------------
def is_allowed(path):
    rp = os.path.realpath(path)
    return any(rp == r or rp.startswith(r.rstrip(os.sep) + os.sep) for r in ALLOWED_ROOTS)


def list_local(root, limit=6000):
    if not root or not os.path.isdir(root):
        return {"ok": False, "error": "Dossier introuvable : %s" % root}
    root = os.path.realpath(root)
    ALLOWED_ROOTS.add(root)
    start = root
    for cand in ("DCIM", "dcim"):
        if os.path.isdir(os.path.join(root, cand)):
            start = os.path.join(root, cand)
            break
    groups = {}
    count = 0
    for dirpath, dirnames, filenames in os.walk(start):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for fn in filenames:
            stem, ext = os.path.splitext(fn)
            ext = ext.lower()
            if ext not in PHOTO_EXT | RAW_EXT | VIDEO_EXT:
                continue
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            key = os.path.join(dirpath, stem).lower()
            g = groups.setdefault(key, {"id": p, "name": stem, "mtime": st.st_mtime, "size": 0,
                                        "jpg": None, "raw": None, "video": None})
            g["size"] += st.st_size
            g["mtime"] = min(g["mtime"], st.st_mtime)
            if ext in PHOTO_EXT:
                g["jpg"] = p
                g["id"] = p
            elif ext in RAW_EXT:
                g["raw"] = p
                if not g["jpg"]:
                    g["id"] = p
            else:
                g["video"] = p
                g["id"] = p
            count += 1
            if count >= limit:
                break
        if count >= limit:
            break
    items = []
    for g in groups.values():
        g["src"] = "local"
        g["kind"] = "video" if g["video"] else ("raw" if not g["jpg"] else "photo")
        g["view"] = g["jpg"] or g["raw"]
        items.append(g)
    items.sort(key=lambda x: x["mtime"], reverse=True)
    return {"ok": True, "root": root, "items": items, "truncated": count >= limit}


def load_export_dirs(path):
    """Dossiers deja choisis par l'utilisateur (memorises d'une session a l'autre)."""
    global DIRS_FILE
    DIRS_FILE = path
    try:
        import json
        with open(path, "r", encoding="utf-8") as f:
            for d in json.load(f):
                if isinstance(d, str) and os.path.isdir(d):
                    EXPORT_DIRS.add(os.path.realpath(d))
    except (OSError, ValueError):
        pass


def _remember_dir(d):
    d = os.path.realpath(d)
    if d in EXPORT_DIRS:
        return
    EXPORT_DIRS.add(d)
    if DIRS_FILE:
        try:
            import json
            os.makedirs(os.path.dirname(DIRS_FILE), exist_ok=True)
            with open(DIRS_FILE, "w", encoding="utf-8") as f:
                json.dump(sorted(EXPORT_DIRS)[-50:], f, ensure_ascii=False, indent=1)
        except OSError:
            pass


SAVE_FILTERS = [("jpeg", "JPEG", "*.jpg;*.jpeg"), ("png", "PNG", "*.png"), ("webp", "WebP", "*.webp"),
                ("heif", "HEIF", "*.heic;*.heif"), ("tiff", "TIFF", "*.tif;*.tiff"), ("pdf", "PDF", "*.pdf"),
                ("zip", "Sauvegarde LensForge", "*.zip"), ("mp4", "Vidéo MP4", "*.mp4"), ("webm", "Vidéo WebM", "*.webm")]
EXT_FORMAT = {".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".webp": "webp", ".heic": "heif", ".heif": "heif",
              ".tif": "tiff", ".tiff": "tiff", ".pdf": "pdf", ".zip": "zip", ".mp4": "mp4", ".webm": "webm"}


TR = lambda s: s   # noqa: E731 - traduction des boites Windows, remplacee par lensforge.py (langue choisie)


def pick_save(name, folder=None, fmt="jpeg", formats=None):
    """Boite Windows « Enregistrer sous » (explorateur de fichiers). Renvoie le chemin choisi ou ""."""
    folder = folder if folder and os.path.isdir(folder) else PHOTOS_DIR
    os.makedirs(folder, exist_ok=True)
    flt = [f for f in SAVE_FILTERS if (f[0] in formats if formats else f[0] not in ("zip", "mp4", "webm"))]
    idx = next((i for i, f in enumerate(flt) if f[0] == fmt), 0)
    ext = flt[idx][2].split(";")[0][1:] if flt else ".jpg"
    base = re.sub(r'[<>:"/\\|?*]', "_", os.path.splitext(name or "image")[0]).strip() or "image"
    path = ""
    if os.environ.get("LUMIX_TEST_SAVE"):        # tests automatiques : chemin impose, pas de boite
        path = os.environ["LUMIX_TEST_SAVE"]
    elif os.name == "nt":
        script = (
            "Add-Type -AssemblyName System.Windows.Forms;"
            "[System.Windows.Forms.Application]::EnableVisualStyles();"
            "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true; $o.ShowInTaskbar = $false;"
            "$o.StartPosition = 'CenterScreen'; $o.Size = New-Object System.Drawing.Size(1,1); $o.Show(); $o.Hide();"
            "$d = New-Object System.Windows.Forms.SaveFileDialog;"
            "$d.Title = $env:LS_TITLE; $d.Filter = $env:LS_FILTER; $d.FilterIndex = [int]$env:LS_INDEX;"
            "$d.FileName = $env:LS_NAME; $d.InitialDirectory = $env:LS_DIR; $d.OverwritePrompt = $true; $d.AddExtension = $true;"
            "if ($d.ShowDialog($o) -eq 'OK') { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Out.Write($d.FileName) }")
        env = dict(os.environ, LS_TITLE=TR("Enregistrer sous"), LS_NAME=base + ext, LS_DIR=folder, LS_INDEX=str(idx + 1),
                   LS_FILTER="|".join("%s (%s)|%s" % (TR(lbl), pat.replace(";", ", "), pat) for _, lbl, pat in flt))
        try:
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script],
                               env=env, capture_output=True, timeout=900, creationflags=0x08000000)
            path = r.stdout.decode("utf-8", "replace").strip().lstrip("\ufeff")
        except (OSError, subprocess.SubprocessError):
            path = None
    if path is None or (os.name != "nt" and not path and not os.environ.get("LUMIX_TEST_SAVE")):
        path = _pick_save_tk(base + ext, folder, flt)
    if not path:
        return ""
    path = os.path.realpath(path)
    if os.path.splitext(path)[1].lower() not in EXT_FORMAT:
        path += ext
    SAVE_PATHS.add(path)
    _remember_dir(os.path.dirname(path))
    return path


def _pick_save_tk(name, folder, flt):
    import tempfile
    import json
    out = os.path.join(tempfile.gettempdir(), "lumix_save_%s.txt" % uuid.uuid4().hex[:8])
    arg = json.dumps({"name": name, "dir": folder, "types": [[lbl, pat.replace(";", " ")] for _, lbl, pat in flt]})
    if getattr(sys, "frozen", False):
        cmd = [sys.executable, "--pick-save", out, arg]
    else:
        cmd = [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lensforge.py"), "--pick-save", out, arg]
    try:
        subprocess.run(cmd, timeout=900, creationflags=0x08000000 if os.name == "nt" else 0)
        with open(out, "r", encoding="utf-8") as f:
            return f.read().strip()
    except (OSError, subprocess.SubprocessError):
        return ""
    finally:
        try:
            os.remove(out)
        except OSError:
            pass


def pick_folder():
    """Ouvre la boite de dialogue Windows 'Choisir un dossier' dans un processus a part
    (fonctionne aussi depuis le .exe)."""
    import tempfile
    out = os.path.join(tempfile.gettempdir(), "lumix_pick_%s.txt" % uuid.uuid4().hex[:8])
    if getattr(sys, "frozen", False):
        cmd = [sys.executable, "--pick-folder", out]
    else:
        cmd = [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lensforge.py"), "--pick-folder", out]
    try:
        flags = 0x08000000 if os.name == "nt" else 0   # CREATE_NO_WINDOW
        subprocess.run(cmd, timeout=600, creationflags=flags)
        with open(out, "r", encoding="utf-8") as f:
            path = f.read().strip()
        if path:
            _remember_dir(path)
        return path
    except (OSError, subprocess.SubprocessError):
        return ""
    finally:
        try:
            os.remove(out)
        except OSError:
            pass


# --------------------------------------------------------------------------
# Carte de la camera en Wi-Fi (serveur DLNA / UPnP integre a la camera)
# --------------------------------------------------------------------------
_CDS_CACHE = {}


def _ssdp_location(ip, timeout=1.5):
    msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\n"
           "ST: urn:schemas-upnp-org:service:ContentDirectory:1\r\n\r\n").encode()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.3)
        s.sendto(msg, ("239.255.255.250", 1900))
        s.sendto(msg, (ip, 1900))
        end = time.time() + timeout
        while time.time() < end:
            try:
                data, addr = s.recvfrom(4096)
            except socket.timeout:
                continue
            if addr[0] == ip:
                m = re.search(rb"(?im)^location:\s*(\S+)", data)
                if m:
                    s.close()
                    return m.group(1).decode()
        s.close()
    except OSError:
        pass
    return None


def _content_directory(host):
    ip = host.split(":")[0]
    if host in _CDS_CACHE:
        return _CDS_CACHE[host]
    candidates = [_ssdp_location(ip), "http://%s:60606/Server0/ddd" % ip]
    if ":" in host:
        candidates.append("http://%s/Server0/ddd" % host)
    for loc in [c for c in candidates if c]:
        try:
            with urllib.request.urlopen(loc, timeout=3) as r:
                desc = r.read(200000)
            root = ET.fromstring(desc)
        except (urllib.error.URLError, OSError, ET.ParseError, ValueError):
            continue
        base = loc
        for el in root.iter():
            if _local(el.tag) == "URLBase" and el.text:
                base = el.text.strip()
        for svc in root.iter():
            if _local(svc.tag) != "service":
                continue
            fields = {_local(c.tag): (c.text or "").strip() for c in svc}
            if "ContentDirectory" in fields.get("serviceType", ""):
                ctrl = urllib.parse.urljoin(base, fields.get("controlURL", ""))
                _CDS_CACHE[host] = (ctrl, fields["serviceType"])
                return _CDS_CACHE[host]
    return None


def _browse(ctrl, stype, object_id, start, count):
    body = ('<?xml version="1.0" encoding="utf-8"?>'
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
            '<u:Browse xmlns:u="%s"><ObjectID>%s</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag>'
            '<Filter>*</Filter><StartingIndex>%d</StartingIndex><RequestedCount>%d</RequestedCount>'
            '<SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>'
            % (stype, escape(object_id), start, count)).encode("utf-8")
    req = urllib.request.Request(ctrl, data=body, headers={
        "Content-Type": 'text/xml; charset="utf-8"',
        "SOAPACTION": '"%s#Browse"' % stype,
        "User-Agent": "LensForge/1.0"})
    with urllib.request.urlopen(req, timeout=15) as r:
        root = ET.fromstring(r.read())
    result, total = "", 0
    for el in root.iter():
        n = _local(el.tag)
        if n == "Result":
            result = el.text or ""
        elif n == "TotalMatches":
            total = int(el.text or 0)
    return result, total


def _parse_didl(text):
    containers, items = [], []
    if not text:
        return containers, items
    root = ET.fromstring(text)
    for el in root:
        n = _local(el.tag)
        if n == "container":
            containers.append(el.attrib.get("id"))
        elif n == "item":
            info = {"title": "", "date": "", "res": []}
            for c in el:
                cn = _local(c.tag)
                if cn == "title":
                    info["title"] = c.text or ""
                elif cn == "date":
                    info["date"] = c.text or ""
                elif cn == "res" and c.text:
                    info["res"].append({"url": c.text.strip(), "pi": c.attrib.get("protocolInfo", ""),
                                        "size": int(c.attrib.get("size", "0") or 0),
                                        "resolution": c.attrib.get("resolution", "")})
            items.append(info)
    return containers, items


def _pixels(res):
    m = re.match(r"(\d+)x(\d+)", res.get("resolution") or "")
    return int(m.group(1)) * int(m.group(2)) if m else 0


def list_camera(cam):
    ip = cam.host.split(":")[0]
    cam.cmd("camcmd", value="playmode")
    time.sleep(0.6)
    cds = _content_directory(cam.host)
    if not cds:
        return {"ok": False, "error": "La caméra ne partage pas sa carte en Wi-Fi (service DLNA introuvable)."}
    ctrl, stype = cds
    out, queue, seen = [], [("0", 0)], set()
    try:
        while queue and len(out) < 4000:
            oid, depth = queue.pop(0)
            if oid in seen or depth > 4:
                continue
            seen.add(oid)
            start = 0
            while True:
                result, total = _browse(ctrl, stype, oid, start, 100)
                conts, items = _parse_didl(result)
                queue.extend((c, depth + 1) for c in conts if c)
                for it in items:
                    res = it["res"]
                    if not res:
                        continue
                    kind = "video" if any("video/" in r["pi"] for r in res) else "photo"
                    if any("raw" in r["pi"].lower() or r["url"].lower().endswith(".rw2") for r in res) and \
                            not any("image/jpeg" in r["pi"] for r in res):
                        kind = "raw"
                    jpegs = [r for r in res if "image/jpeg" in r["pi"]]
                    thumb = next((r for r in jpegs if "JPEG_TN" in r["pi"]), None) or \
                        (min(jpegs, key=lambda r: _pixels(r) or r["size"] or 1e12) if jpegs else None)
                    big = max(res, key=lambda r: (r["size"], _pixels(r)))
                    view = max(jpegs, key=lambda r: (_pixels(r), r["size"])) if jpegs else None
                    out.append({"src": "cam", "id": big["url"], "name": it["title"], "date": it["date"],
                                "kind": kind, "thumb": thumb["url"] if thumb else None,
                                "view": view["url"] if view else None, "file": big["url"],
                                "size": big["size"], "all": [r["url"] for r in res]})
                start += len(items) + len(conts)
                if not (items or conts) or start >= total:
                    break
    except (urllib.error.URLError, OSError, ET.ParseError) as e:
        if not out:
            return {"ok": False, "error": "Lecture de la carte impossible : %s" % e}
    out.sort(key=lambda x: x["date"], reverse=True)
    return {"ok": True, "items": out}


def camera_url_ok(cam, url):
    try:
        u = urllib.parse.urlparse(url)
    except ValueError:
        return False
    return u.scheme == "http" and u.hostname == cam.host.split(":")[0]


def fetch_camera(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "LensForge/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), r.headers.get("Content-Type", "application/octet-stream")


# --------------------------------------------------------------------------
# Import vers le PC (en tache de fond) et enregistrement
# --------------------------------------------------------------------------
def _unique(path):
    if not os.path.exists(path):
        return path
    base, ext = os.path.splitext(path)
    i = 2
    while os.path.exists("%s_%d%s" % (base, i, ext)):
        i += 1
    return "%s_%d%s" % (base, i, ext)


def start_import(cam, items):
    job = {"id": uuid.uuid4().hex[:10], "done": 0, "total": len(items), "errors": [], "finished": False,
           "dest": os.path.join(PHOTOS_DIR, "Import " + time.strftime("%Y-%m-%d"))}
    JOBS[job["id"]] = job

    def run():
        os.makedirs(job["dest"], exist_ok=True)
        for it in items:
            try:
                if it.get("src") == "local":
                    for p in [it.get("jpg"), it.get("raw"), it.get("video")]:
                        if p and is_allowed(p) and os.path.isfile(p):
                            shutil.copy2(p, _unique(os.path.join(job["dest"], os.path.basename(p))))
                else:
                    url = it.get("file", "")
                    if not camera_url_ok(cam, url):
                        raise ValueError("adresse refusée")
                    data, _ = fetch_camera(url, timeout=120)
                    name = os.path.basename(urllib.parse.urlparse(url).path) or (it.get("name", "photo") + ".jpg")
                    name = re.sub(r"[^\w.\-]", "_", name)
                    with open(_unique(os.path.join(job["dest"], name)), "wb") as f:
                        f.write(data)
            except (OSError, ValueError, urllib.error.URLError) as e:
                job["errors"].append("%s : %s" % (it.get("name", "?"), e))
            job["done"] += 1
        job["finished"] = True

    threading.Thread(target=run, daemon=True).start()
    return job


# ---- import automatique : seulement les fichiers jamais importés de cette carte ----
MEDIA_EXT = {".jpg", ".jpeg", ".rw2", ".raw", ".arw", ".cr2", ".cr3", ".nef", ".raf", ".orf", ".dng", ".heic", ".heif",
             ".mp4", ".mov", ".mts"}
IMPORTS_FILE = None     # registre des fichiers deja importes (defini par lensforge.py)


def _imports():
    try:
        with open(IMPORTS_FILE, "r", encoding="utf-8") as f:
            return set(json.load(f))
    except (OSError, ValueError, TypeError):
        return set()


def new_on_card(root, limit=20000):
    """Fichiers photo/vidéo de la carte (dossier DCIM) jamais importés."""
    if not root or not os.path.isdir(root):
        return {"ok": False, "error": "Dossier introuvable : %s" % root}
    root = os.path.realpath(root)
    start = next((os.path.join(root, c) for c in ("DCIM", "dcim") if os.path.isdir(os.path.join(root, c))), None)
    if not start:
        return {"ok": True, "files": [], "dcim": False}
    ALLOWED_ROOTS.add(root)
    seen, out = _imports(), []
    for dirpath, _dirs, files in os.walk(start):
        for fn in files:
            if os.path.splitext(fn)[1].lower() not in MEDIA_EXT:
                continue
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            key = "%s|%d|%d" % (fn.lower(), st.st_size, int(st.st_mtime))
            if key not in seen:
                out.append({"path": p, "key": key, "size": st.st_size})
            if len(out) >= limit:
                break
    return {"ok": True, "files": out, "dcim": True}


def import_new(root):
    r = new_on_card(root)
    if not r.get("ok") or not r["files"]:
        return dict(r, job=None)
    files = r["files"]
    job = start_import(None, [{"src": "local", "jpg": f["path"], "name": os.path.basename(f["path"])} for f in files])

    def remember():
        while not job["finished"]:
            time.sleep(0.5)
        bad = {e.split(" : ")[0] for e in job["errors"]}
        keys = _imports() | {f["key"] for f in files if os.path.basename(f["path"]) not in bad}
        try:
            with open(IMPORTS_FILE, "w", encoding="utf-8") as fh:
                json.dump(sorted(keys)[-200000:], fh)
        except (OSError, TypeError):
            pass
    threading.Thread(target=remember, daemon=True).start()
    return {"ok": True, "job": job, "count": len(files)}


def export_dir(dest):
    """Dossier d'export : Images\\LensForge\\<dossier>, ou un dossier choisi par l'utilisateur."""
    if dest and os.path.realpath(dest) in EXPORT_DIRS:
        return os.path.realpath(dest)
    folder = re.sub(r"[^\w \-]", "", dest or "Retouches").strip() or "Retouches"
    return os.path.join(PHOTOS_DIR, folder)


def save_bytes(dest, name, ext, data, exact=None):
    """exact : chemin precis (choisi dans « Enregistrer sous », ou deja ecrit par le logiciel) -> ecrase."""
    if exact:
        exact = os.path.realpath(exact)
        if exact not in SAVE_PATHS and exact not in WRITTEN:
            raise PermissionError("emplacement non autorisé")
        if os.path.splitext(exact)[1].lower() != ext and EXT_FORMAT.get(os.path.splitext(exact)[1].lower()) != EXT_FORMAT.get(ext):
            exact = os.path.splitext(exact)[0] + ext
        os.makedirs(os.path.dirname(exact), exist_ok=True)
        tmp = exact + ".tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, exact)
        WRITTEN.add(exact)
        return exact
    name = re.sub(r"[^\w.\- ]", "_", os.path.splitext(name or "image")[0]).strip() or "image"
    d = export_dir(dest)
    os.makedirs(d, exist_ok=True)
    path = _unique(os.path.join(d, name + ext))
    with open(path, "wb") as f:
        f.write(data)
    WRITTEN.add(os.path.realpath(path))
    return path


def save_image(folder, name, data):
    folder = re.sub(r"[^\w \-]", "", folder or "Retouches").strip() or "Retouches"
    name = re.sub(r"[^\w.\-]", "_", name or "image.jpg")
    if os.path.splitext(name)[1].lower() not in (".jpg", ".jpeg", ".png"):
        name += ".jpg"
    d = os.path.join(PHOTOS_DIR, folder)
    os.makedirs(d, exist_ok=True)
    path = _unique(os.path.join(d, name))
    with open(path, "wb") as f:
        f.write(data)
    return path


def open_folder(path):
    path = os.path.realpath(path or PHOTOS_DIR)
    if os.path.isfile(path):
        path = os.path.dirname(path)
    if not path.startswith(os.path.realpath(PHOTOS_DIR)) and path not in EXPORT_DIRS:
        return False
    os.makedirs(path, exist_ok=True)
    if os.name == "nt":
        os.startfile(path)  # noqa
        return True
    return False


def open_path(path):
    """Ouvre un dossier du logiciel lui-meme (donnees) dans l'explorateur."""
    if os.name == "nt" and os.path.isdir(path):
        os.startfile(path)  # noqa
        return True
    return False
