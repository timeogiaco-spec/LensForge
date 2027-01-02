"""LensForge - outil de construction graphique.

Fabrique, sans fenetre de commandes :
  dist/LensForge_Setup.exe      l'installateur (a double-cliquer ou a publier sur GitHub)
  dist/LensForge_portable.zip   la version sans installation

Lance-le par un double-clic sur « Construire.pyw » (ou build_exe.bat).
Sur GitHub (Actions) :  python installateur/construire.py --ci
"""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BUILD = os.path.join(ROOT, "build")
DIST = os.path.join(ROOT, "dist")
sys.path.insert(0, HERE)
from fenetre import NO_WINDOW, Progress, UiApp  # noqa: E402

CI = "--ci" in sys.argv
PROG = Progress()
STATE = {"cancel": False, "proc": None, "python": None, "warnings": []}
PREFERRED = ["3.12", "3.13", "3.11", "3.10", "3.14"]


def app_version():
    with open(os.path.join(ROOT, "lensforge.py"), "r", encoding="utf-8") as f:
        m = re.search(r'^VERSION = "([^"]+)"', f.read(), re.M)
    return m.group(1) if m else "?"


def log(line):
    PROG.add_log(line)
    if CI:
        print(line, flush=True)


# ------------------------------------------------------------------ choix de Python
def find_pythons():
    """Versions de Python installees (lanceur « py » de Windows), la meilleure en premier."""
    found = {}
    if os.name == "nt" and shutil.which("py"):
        try:
            out = subprocess.run(["py", "-0p"], capture_output=True, text=True, creationflags=NO_WINDOW, timeout=20).stdout
            for line in out.splitlines():
                m = re.search(r"-V:(\d+\.\d+)\S*\s+\*?\s*(\S.*\.exe)", line) or re.search(r"-(\d+\.\d+)(?:-\d+)?\s+\*?\s*(\S.*\.exe)", line)
                if m and os.path.isfile(m.group(2).strip()):
                    found.setdefault(m.group(1), m.group(2).strip())
        except (OSError, subprocess.SubprocessError):
            pass
    if os.name == "nt":   # installations classiques, si le lanceur « py » ne les liste pas
        import glob
        for base in (os.environ.get("LOCALAPPDATA", "") + r"\Programs\Python", os.environ.get("ProgramFiles", "") + "", r"C:"):
            for exe in glob.glob(os.path.join(base, "Python3*", "python.exe")):
                m = re.search(r"Python3(\d+)", exe)
                if m:
                    found.setdefault("3." + m.group(1), exe)
    exe = sys.executable
    if exe.lower().endswith("pythonw.exe"):
        exe = exe[:-5] + ".exe"
    found.setdefault("%d.%d" % sys.version_info[:2], exe)
    order = sorted(found, key=lambda v: (PREFERRED.index(v) if v in PREFERRED else 99, [-int(x) for x in v.split(".")]))
    return [{"version": v, "path": found[v], "recommended": v in PREFERRED[:3]} for v in order]


# ------------------------------------------------------------------ execution d'une commande avec progression
def run(cmd, p0, p1, parse=None, cwd=ROOT, optional=False):
    """Lance une commande sans fenetre ; parse(line) -> fraction 0..1 de l'etape (ou None)."""
    log("> " + " ".join('"%s"' % c if " " in c else c for c in cmd))
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1", PIP_DISABLE_PIP_VERSION_CHECK="1")
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env,
                            creationflags=NO_WINDOW, bufsize=1, text=True, encoding="utf-8", errors="replace")
    STATE["proc"] = proc
    frac = 0.0
    for line in proc.stdout:
        line = line.rstrip()
        if not line:
            continue
        log(line)
        if parse:
            f = parse(line)
            if f is not None:
                frac = max(frac, min(1.0, f))
        else:
            frac = min(0.95, frac + 0.01)
        PROG.set(p0 + (p1 - p0) * frac, detail=line[-110:])
        if STATE["cancel"]:
            proc.kill()
    proc.wait()
    STATE["proc"] = None
    if STATE["cancel"]:
        raise InterruptedError()
    if proc.returncode != 0:
        if optional:
            return False
        raise RuntimeError("la commande a échoué (code %d). Ouvre « Détails » pour voir pourquoi." % proc.returncode)
    PROG.set(p1)
    return True


def pip_parser():
    st = {"n": 0}

    def parse(line):
        if line.startswith("Collecting") or line.startswith("Requirement already satisfied"):
            st["n"] += 1
            return min(0.7, st["n"] / 30)
        if "Installing collected packages" in line:
            return 0.8
        if line.startswith("Successfully installed"):
            return 1.0
        return None
    return parse


def pyinstaller_parser():
    marks = [("Initializing module dependency graph", 0.05), ("Analyzing", 0.08), ("Processing module hooks", 0.3),
             ("Performing binary vs. data reclassification", 0.5), ("Looking for ctypes DLLs", 0.55),
             ("Looking for dynamic libraries", 0.6), ("Warnings written", 0.66), ("Building PYZ", 0.7),
             ("Building PKG", 0.8), ("Building EXE", 0.86), ("Building COLLECT", 0.92), ("Build complete", 1.0),
             ("completed successfully", 1.0)]
    st = {"base": 0.0, "lines": 0}

    def parse(line):
        for key, v in marks:
            if key in line:
                st["base"] = max(st["base"], v)
                st["lines"] = 0
                return st["base"]
        st["lines"] += 1   # avance doucement entre deux reperes
        return st["base"] + min(0.07, st["lines"] * 0.0015)
    return parse


def add_data(src, dest):
    return ["--add-data", "%s%s%s" % (src, os.pathsep, dest)]


# ------------------------------------------------------------------ construction
def build(opts):
    PROG.start()
    STATE["warnings"] = []
    t0 = time.time()
    try:
        version = app_version()
        PROG.set(1, "Recherche de Python…")
        py = opts.get("python") or (sys.executable if CI else find_pythons()[0]["path"])
        log("Python : " + py)
        os.makedirs(BUILD, exist_ok=True)
        os.makedirs(DIST, exist_ok=True)

        # 1. environnement isole (pas besoin d'etre administrateur, ne touche pas a ton Python)
        if CI:
            vpy = py
        else:
            venv = os.path.join(BUILD, "venv")
            vpy = os.path.join(venv, "Scripts", "python.exe") if os.name == "nt" else os.path.join(venv, "bin", "python")
            marker = os.path.join(venv, "lumix.json")
            ok = False
            try:
                with open(marker, "r", encoding="utf-8") as f:
                    ok = json.load(f).get("python") == py and os.path.isfile(vpy)
            except (OSError, ValueError):
                pass
            if not ok:
                PROG.set(2, "Préparation de l'environnement de construction…")
                shutil.rmtree(venv, ignore_errors=True)
                run([py, "-m", "venv", venv], 2, 8)
                with open(marker, "w", encoding="utf-8") as f:
                    json.dump({"python": py}, f)
            else:
                log("Environnement déjà prêt : " + venv)
        PROG.set(8, "Installation des outils (PyInstaller, pywebview, Pillow)…")
        run([vpy, "-m", "pip", "install", "--upgrade", "pip", "pyinstaller", "pywebview", "pillow"], 8, 24, pip_parser())
        PROG.set(24, "Module HEIF (facultatif)…")
        heif = run([vpy, "-m", "pip", "install", "--upgrade", "pillow-heif"], 24, 28, pip_parser(), optional=True)
        if not heif:
            STATE["warnings"].append("pillow-heif n'a pas pu s'installer pour ce Python : l'export HEIF sera désactivé (tous les autres formats marchent).")

        # 2. le logiciel (dossier, demarrage rapide)
        PROG.set(28, "Construction de LensForge…")
        app_dist, app_work = os.path.join(BUILD, "app_dist"), os.path.join(BUILD, "app_work")
        shutil.rmtree(app_dist, ignore_errors=True)
        cmd = [vpy, "-m", "PyInstaller", "--noconfirm", "--clean", "--windowed", "--onedir", "--name", "LensForge",
               "--icon", os.path.join(ROOT, "assets", "icon.ico"),
               *add_data(os.path.join(ROOT, "web"), "web"), *add_data(os.path.join(ROOT, "luts"), "luts"),
               *add_data(os.path.join(ROOT, "demo_carte"), "demo_carte"),
               *add_data(os.path.join(ROOT, "CHANGELOG.md"), "."),
               "--hidden-import", "fake_camera", "--hidden-import", "fake_autres", "--distpath", app_dist, "--workpath", app_work, "--specpath", BUILD,
               os.path.join(ROOT, "lensforge.py")]
        if heif:
            cmd[-1:-1] = ["--collect-all", "pillow_heif"]
        run(cmd, 28, 70, pyinstaller_parser())
        app_dir = os.path.join(app_dist, "LensForge")
        if not os.path.isfile(os.path.join(app_dir, "LensForge.exe" if os.name == "nt" else "LensForge")):
            raise RuntimeError("LensForge.exe n'a pas été créé.")

        # 3. archive a installer
        PROG.set(70, "Préparation de l'installateur…")
        payload = os.path.join(BUILD, "payload.zip")
        files = [os.path.join(r, f) for r, _, fs in os.walk(app_dir) for f in fs]
        with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            z.writestr("version.json", json.dumps({"version": version, "built": time.strftime("%Y-%m-%d %H:%M")}))
            for i, f in enumerate(files):
                if STATE["cancel"]:
                    raise InterruptedError()
                z.write(f, os.path.relpath(f, app_dir).replace(os.sep, "/"))
                PROG.set(70 + 6 * (i + 1) / len(files), detail=os.path.relpath(f, app_dir))

        # 4. l'installateur (un seul fichier)
        PROG.set(76, "Construction de l'installateur…")
        cmd = [vpy, "-m", "PyInstaller", "--noconfirm", "--clean", "--windowed", "--onefile", "--name", "LensForge_Setup",
               "--icon", os.path.join(ROOT, "assets", "icon.ico"),
               *add_data(payload, "."), *add_data(os.path.join(HERE, "setup.html"), "."), *add_data(os.path.join(HERE, "ui.css"), "."),
               *add_data(os.path.join(ROOT, "assets", "icon.png"), "."),
               *add_data(os.path.join(ROOT, "web", "i18n"), "i18n"), *add_data(os.path.join(ROOT, "web", "i18n.js"), "."),
               "--hidden-import", "webview", "--distpath", DIST, "--workpath", os.path.join(BUILD, "setup_work"), "--specpath", BUILD,
               os.path.join(HERE, "setup_lensforge.py")]
        run(cmd, 76, 97, pyinstaller_parser())

        # 5. version portable
        PROG.set(97, "Version portable…")
        portable = os.path.join(DIST, "LensForge_portable.zip")
        with zipfile.ZipFile(portable, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for f in files:
                z.write(f, os.path.join("LensForge", os.path.relpath(f, app_dir)).replace(os.sep, "/"))
        setup = os.path.join(DIST, "LensForge_Setup.exe" if os.name == "nt" else "LensForge_Setup")
        PROG.set(100, "Terminé", "")
        with PROG.lock:
            PROG.status = "done"
            PROG.result = {"setup": setup, "setup_mb": round(os.path.getsize(setup) / 1048576, 1) if os.path.isfile(setup) else 0,
                           "portable": portable, "dist": DIST, "seconds": round(time.time() - t0), "version": version,
                           "warnings": STATE["warnings"]}
        log("Terminé en %d s : %s" % (time.time() - t0, setup))
    except InterruptedError:
        with PROG.lock:
            PROG.status, PROG.step = "cancelled", "Construction annulée"
    except Exception as e:  # noqa
        log("ERREUR : %s" % e)
        with PROG.lock:
            PROG.status, PROG.error = "error", str(e)


# ------------------------------------------------------------------ interface
def main():
    if CI:
        build({"python": sys.executable})
        sys.exit(0 if PROG.status == "done" else 1)
    ui = UiApp("construire.html", "Construire LensForge", size=(860, 620),
               files={"/icon.png": os.path.join(ROOT, "assets", "icon.png"), "/ui.css": os.path.join(HERE, "ui.css")})

    def start(body):
        if PROG.status == "running":
            return {"ok": False}
        PROG.reset()
        STATE["cancel"] = False
        threading.Thread(target=build, args=(body,), daemon=True).start()
        return {"ok": True}

    def cancel(_):
        STATE["cancel"] = True
        p = STATE.get("proc")
        if p and p.poll() is None:
            p.kill()
        return {"ok": True}

    def open_path(body):
        p = body.get("path") or DIST
        if os.name == "nt" and os.path.exists(p):
            if body.get("run"):
                subprocess.Popen([p], cwd=os.path.dirname(p), close_fds=True, creationflags=0x00000008)
                threading.Timer(0.8, ui.close).start()
            else:
                os.startfile(p if os.path.isdir(p) else os.path.dirname(p))  # noqa
        return {"ok": True}

    ui.api.update({
        "info": lambda b: {"version": app_version(), "pythons": find_pythons(), "root": ROOT,
                           "existing": os.path.isfile(os.path.join(DIST, "LensForge_Setup.exe"))},
        "start": start,
        "progress": lambda b: PROG.snapshot(int(b.get("log") or 0)),
        "cancel": cancel,
        "open": open_path,
        "quit": lambda b: threading.Timer(0.3, ui.close).start() or {"ok": True},
    })
    ui.on_close = lambda: cancel(None)
    ui.run(prefer=("edge", "webview", "browser"))


if __name__ == "__main__":
    main()
