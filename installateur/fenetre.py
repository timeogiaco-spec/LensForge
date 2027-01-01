"""LensForge - petite fenetre HTML pour l'installateur et l'outil de construction.

Une page web locale (127.0.0.1, port au hasard) affichee :
  1. dans une vraie fenetre (pywebview / Edge WebView2) si disponible ;
  2. sinon dans Microsoft Edge en mode application (fenetre sans barre d'adresse) ;
  3. sinon dans le navigateur par defaut.
La page appelle des fonctions Python via POST /api/<nom> (jeton secret exige) et
envoie un signal de vie : si la fenetre est fermee, on_close() est appele.
"""
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NO_WINDOW = 0x08000000 if os.name == "nt" else 0   # CREATE_NO_WINDOW : pas de console qui clignote


def res_dir():
    """Dossier des fichiers de l'interface (dans le .exe : dossier d'extraction PyInstaller)."""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))


class UiApp:
    def __init__(self, page, title, size=(860, 600), files=None):
        self.page, self.title, self.size = page, title, size
        self.files = files or {}          # url -> chemin (icone, css...)
        self.dynamic = {}                 # url -> fonction() -> (octets, type) : contenu calcule a chaque demande
        self.api = {}                     # nom -> fonction(body) -> dict
        self.token = secrets.token_hex(16)
        self.last_ping = None
        self.closed = threading.Event()
        self.on_close = None
        self.httpd = None
        self.edge_proc = None
        self.profile_dir = None

    # ---------------------------------------------------------------- serveur
    def _handler(self):
        app = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, data, ctype):
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _local(self):
                return (self.headers.get("Host") or "").split(":")[0] in ("127.0.0.1", "localhost")

            def do_GET(self):
                if not self._local():
                    return self._send(403, b"", "text/plain")
                path = self.path.split("?")[0]
                if path in ("/", "/index.html"):
                    with open(os.path.join(res_dir(), app.page), "r", encoding="utf-8") as f:
                        html = f.read().replace("__TOKEN__", app.token).replace("__TITLE__", app.title)
                    return self._send(200, html.encode("utf-8"), "text/html; charset=utf-8")
                if path in app.dynamic:
                    data, ctype = app.dynamic[path]()
                    return self._send(200, data, ctype)
                if path in app.files and os.path.isfile(app.files[path]):
                    ext = os.path.splitext(path)[1].lower()
                    ctype = {".png": "image/png", ".css": "text/css; charset=utf-8", ".ico": "image/x-icon", ".js": "text/javascript"}.get(ext, "application/octet-stream")
                    with open(app.files[path], "rb") as f:
                        return self._send(200, f.read(), ctype)
                self._send(404, b"", "text/plain")

            def do_POST(self):
                if not self._local() or self.headers.get("X-Token") != app.token:
                    return self._send(403, b"{}", "application/json")
                n = int(self.headers.get("Content-Length") or 0)
                try:
                    body = json.loads(self.rfile.read(n) or b"{}") if n else {}
                except ValueError:
                    body = {}
                name = self.path.split("?")[0].rsplit("/", 1)[-1]
                if name == "ping":
                    app.last_ping = time.time()
                    return self._send(200, b"{}", "application/json")
                fn = app.api.get(name)
                if not fn:
                    return self._send(404, b"{}", "application/json")
                try:
                    out = fn(body) or {}
                except Exception as e:  # noqa - l'erreur est affichee dans la page
                    out = {"error": str(e)}
                self._send(200, json.dumps(out, ensure_ascii=False).encode("utf-8"), "application/json")

        return H

    def start_server(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), self._handler())
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        return "http://127.0.0.1:%d/" % self.httpd.server_address[1]

    # ---------------------------------------------------------------- fenetre
    def run(self, prefer=("webview", "edge", "browser"), watchdog=True):
        url = self.start_server()
        test = os.environ.get("LUMIX_UI_URLFILE")   # tests automatiques : pas de fenetre, l'adresse est ecrite ici
        if test:
            with open(test, "w") as f:
                f.write(url)
            prefer = ()
        if "webview" in prefer and self._run_webview(url):
            return self._finish()
        if "edge" in prefer and self._run_edge(url):
            pass
        elif "browser" in prefer:
            webbrowser.open(url)
        # attend la fermeture de la fenetre (plus de signal de vie) ou la fin demandee par le programme
        t0 = time.time()
        while not self.closed.is_set():
            time.sleep(0.5)
            if not watchdog:
                continue
            if self.last_ping is None:
                if time.time() - t0 > 120:      # la page ne s'est jamais ouverte
                    break
            elif time.time() - self.last_ping > 6:
                break
        return self._finish()

    def _finish(self):
        if not self.closed.is_set() and self.on_close:
            try:
                self.on_close()
            except Exception:  # noqa
                pass
        self.closed.set()
        try:
            self.httpd.shutdown()
        except Exception:  # noqa
            pass
        if self.edge_proc and self.edge_proc.poll() is None:
            try:
                self.edge_proc.terminate()
            except OSError:
                pass
        if self.profile_dir:
            shutil.rmtree(self.profile_dir, ignore_errors=True)

    def close(self):
        """Ferme la fenetre depuis Python (bouton « Terminer »)."""
        self.closed.set()
        try:
            import webview
            for w in list(webview.windows):
                w.destroy()
        except Exception:  # noqa
            pass

    def _run_webview(self, url):
        try:
            import webview
        except ImportError:
            return False
        try:
            w, h = self.size
            win = webview.create_window(self.title, url, width=w, height=h, resizable=False, background_color="#0e0f11")

            def watchdog():
                # Fenetre restee noire (page pas chargee, par exemple pendant qu'un autre LensForge demarre) :
                # on recharge la page, deux fois au plus.
                t0 = time.time()
                for delay in (5, 12):
                    while time.time() - t0 < delay:
                        time.sleep(0.3)
                        if self.last_ping is not None:
                            return
                    try:
                        win.load_url(url)
                    except Exception:  # noqa
                        return

            webview.start(watchdog, private_mode=True)
            return True
        except Exception:  # noqa - pas de WebView2 : on passe a Edge
            return False

    def _run_edge(self, url):
        exe = find_browser()
        if not exe:
            return False
        self.profile_dir = tempfile.mkdtemp(prefix="lumix_ui_")
        w, h = self.size
        x, y = screen_center(w, h)
        args = [exe, "--app=" + url, "--window-size=%d,%d" % (w, h), "--window-position=%d,%d" % (x, y),
                "--user-data-dir=" + self.profile_dir, "--no-first-run", "--no-default-browser-check",
                "--disable-features=Translate,msEdgeSidebarV2", "--disable-extensions"]
        try:
            self.edge_proc = subprocess.Popen(args, creationflags=NO_WINDOW)
            return True
        except OSError:
            return False


def find_browser():
    if os.name != "nt":
        for name in ("google-chrome", "chromium", "microsoft-edge"):
            p = shutil.which(name)
            if p:
                return p
        return None
    cands = []
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        if base:
            cands.append(os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"))
            cands.append(os.path.join(base, "Google", "Chrome", "Application", "chrome.exe"))
    for c in cands:
        if os.path.isfile(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def screen_center(w, h):
    try:
        if os.name == "nt":
            import ctypes
            u = ctypes.windll.user32
            return max(0, (u.GetSystemMetrics(0) - w) // 2), max(0, (u.GetSystemMetrics(1) - h) // 2)
    except Exception:  # noqa
        pass
    return 200, 120


class Progress:
    """Etat de progression partage avec la page (pourcentage, etape, temps restant estime)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        with getattr(self, "lock", threading.Lock()):
            self.pct, self.step, self.detail, self.status = 0.0, "", "", "idle"
            self.error, self.log, self.t0, self.result = "", [], None, {}

    def start(self):
        with self.lock:
            self.t0, self.status, self.pct, self.error = time.time(), "running", 0.0, ""

    def set(self, pct=None, step=None, detail=None):
        with self.lock:
            if pct is not None:
                self.pct = max(self.pct, min(100.0, pct))
            if step is not None:
                self.step = step
            if detail is not None:
                self.detail = detail

    def add_log(self, line):
        with self.lock:
            self.log.append(line.rstrip())
            if len(self.log) > 400:
                del self.log[:100]

    def snapshot(self, log_lines=0):
        with self.lock:
            el = time.time() - self.t0 if self.t0 else 0
            eta = None
            if self.status == "running" and self.pct > 2 and el > 1:
                eta = max(0, el * (100 - self.pct) / self.pct)
            return {"pct": round(self.pct, 1), "step": self.step, "detail": self.detail, "status": self.status,
                    "error": self.error, "elapsed": round(el, 1), "eta": None if eta is None else round(eta),
                    "log": self.log[-log_lines:] if log_lines else [], "result": self.result}
