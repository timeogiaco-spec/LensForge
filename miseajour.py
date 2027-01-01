# -*- coding: utf-8 -*-
"""LensForge - recherche et installation des mises a jour.

Le depot GitHub est public : la derniere version se lit sans compte, par l'API des releases.
Quand une version plus recente existe, l'interface propose « Mettre a jour » : l'installateur
est telecharge dans le dossier temporaire, lance en mode automatique (--auto), puis LensForge se ferme ;
l'installateur remplace les fichiers et rouvre LensForge.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

REPO = "timeogiaco-spec/LensForge"
API_LATEST = "https://api.github.com/repos/%s/releases/latest" % REPO
RELEASES_URL = "https://github.com/%s/releases/latest" % REPO
ASSET_NAME = "LensForge_Setup.exe"
# adresses autorisees pour le telechargement (GitHub redirige vers son stockage de fichiers)
ALLOWED_HOSTS = ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com",
                 "github-releases.githubusercontent.com")
CHECK_EVERY = 6 * 3600


def vtuple(v):
    """'4.0.1' -> (4, 0, 1) ; 'v3.10' -> (3, 10, 0)."""
    nums = [int(x) for x in re.findall(r"\d+", str(v or ""))[:3]]
    return tuple(nums + [0] * (3 - len(nums)))


def host_ok(url):
    try:
        h = urllib.parse.urlparse(url).hostname or ""
    except ValueError:
        return False
    return urllib.parse.urlparse(url).scheme == "https" and any(h == a or h.endswith("." + a) for a in ALLOWED_HOSTS)


class Updater:
    def __init__(self, current, frozen):
        self.current = current
        self.frozen = frozen
        self.lock = threading.Lock()
        self.info = {"current": current, "latest": None, "available": False, "checked": None, "error": "",
                     "notes": "", "url": RELEASES_URL, "size": 0, "can_install": False}
        self.asset_url = None
        self.dl = {"status": "idle", "pct": 0.0, "done": 0, "total": 0, "error": ""}

    # ---------------------------------------------------------------- recherche
    def check(self):
        out = dict(self.info, checked=time.time(), error="")
        fake = os.environ.get("LENSFORGE_FAKE_UPDATE")      # essais : simule une version plus recente
        if fake:
            out.update(latest=fake, available=vtuple(fake) > vtuple(self.current), size=0, can_install=False,
                       notes="## Nouveautés\n- **Essai** de la fenêtre de mise à jour.\n- Deuxième ligne.", url=RELEASES_URL)
            with self.lock:
                self.info = out
            return out
        try:
            req = urllib.request.Request(API_LATEST, headers={"User-Agent": "LensForge/" + self.current,
                                                              "Accept": "application/vnd.github+json"})
            with urllib.request.urlopen(req, timeout=8) as r:
                data = json.loads(r.read(3_000_000).decode("utf-8"))
            ver = str(data.get("tag_name") or "").lstrip("vV")
            asset = next((a for a in data.get("assets") or [] if a.get("name") == ASSET_NAME), None)
            self.asset_url = asset.get("browser_download_url") if asset else None
            out.update(latest=ver, available=bool(ver) and vtuple(ver) > vtuple(self.current),
                       notes=str(data.get("body") or "")[:8000], url=data.get("html_url") or RELEASES_URL,
                       size=int(asset.get("size") or 0) if asset else 0,
                       can_install=bool(self.asset_url) and self.frozen and os.name == "nt",
                       published=data.get("published_at") or "")
        except urllib.error.HTTPError as e:
            out["error"] = "no_release" if e.code == 404 else "http_%d" % e.code
        except (urllib.error.URLError, OSError, ValueError) as e:
            out["error"] = "offline"
            out["detail"] = str(e)[:200]
        with self.lock:
            self.info = out
        return out

    def loop(self, enabled):
        """Tache de fond : une recherche peu apres le lancement, puis toutes les 6 heures."""
        time.sleep(4)
        while True:
            if enabled():
                self.check()
            time.sleep(CHECK_EVERY)

    def status(self):
        with self.lock:
            return dict(self.info)

    # ---------------------------------------------------------------- installation
    def install(self, on_ready_to_quit):
        """Telecharge l'installateur puis le lance. on_ready_to_quit() ferme LensForge."""
        if not self.info.get("available") or not self.asset_url:
            return {"ok": False, "error": "no_update"}
        if not self.info.get("can_install"):
            return {"ok": False, "manual": True, "url": self.info.get("url") or RELEASES_URL}
        if self.dl["status"] == "running":
            return {"ok": True, "already": True}
        self.dl = {"status": "running", "pct": 0.0, "done": 0, "total": self.info.get("size") or 0, "error": ""}
        threading.Thread(target=self._download_and_run, args=(on_ready_to_quit,), daemon=True).start()
        return {"ok": True}

    def _download_and_run(self, on_ready_to_quit):
        ver = re.sub(r"[^0-9.]", "", self.info.get("latest") or "") or "nouvelle"
        dest = os.path.join(tempfile.gettempdir(), "LensForge_Setup_%s.exe" % ver)
        part = dest + ".part"
        try:
            req = urllib.request.Request(self.asset_url, headers={"User-Agent": "LensForge/" + self.current})
            with urllib.request.urlopen(req, timeout=30) as r:
                if not host_ok(r.geturl()):
                    raise RuntimeError("adresse de téléchargement inattendue")
                total = int(r.headers.get("Content-Length") or self.dl["total"] or 0)
                self.dl["total"] = total
                done = 0
                with open(part, "wb") as f:
                    while True:
                        buf = r.read(1 << 18)
                        if not buf:
                            break
                        f.write(buf)
                        done += len(buf)
                        self.dl.update(done=done, pct=(100.0 * done / total) if total else 0.0)
            expected = self.info.get("size") or 0
            if expected and os.path.getsize(part) != expected:
                raise RuntimeError("fichier incomplet (%d / %d octets)" % (os.path.getsize(part), expected))
            with open(part, "rb") as f:
                if f.read(2) != b"MZ":
                    raise RuntimeError("le fichier téléchargé n'est pas un programme Windows")
            os.replace(part, dest)
            self.dl.update(status="starting", pct=100.0)
            flags = 0x00000008 | 0x00000200   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
            # dossier courant = %TEMP% : sinon l'installateur herite du dossier de LensForge et ne peut pas le remplacer
            subprocess.Popen([dest, "--auto"], close_fds=True, creationflags=flags, cwd=os.path.dirname(dest))
            self.dl["status"] = "done"
            threading.Timer(1.2, on_ready_to_quit).start()
        except Exception as e:  # noqa - erreur affichee dans l'interface
            try:
                os.remove(part)
            except OSError:
                pass
            self.dl.update(status="error", error=str(e) or e.__class__.__name__)

    def progress(self):
        return dict(self.dl)


def open_release_page(url):
    """Ouvre la page d'une version dans le navigateur (seulement les pages GitHub du logiciel)."""
    import webbrowser
    if not str(url).startswith("https://github.com/%s/" % REPO):
        url = RELEASES_URL
    webbrowser.open(url)
    return {"ok": True}


if __name__ == "__main__":   # essai : python miseajour.py
    u = Updater(sys.argv[1] if len(sys.argv) > 1 else "0.0.0", False)
    print(json.dumps(u.check(), indent=1, ensure_ascii=False)[:1500])
