"""LensForge - installateur / desinstallateur graphique (devient LensForge_Setup.exe).

Installe pour l'utilisateur courant, sans droits administrateur :
  %LOCALAPPDATA%\\Programs\\LensForge   (modifiable)
Raccourcis Menu Demarrer / Bureau, inscription dans « Applications installees » de Windows,
lancement au demarrage (option). Le desinstallateur est une copie de ce programme.

Options de test : --payload fichier.zip  --dry-run (aucune modification de Windows)  --uninstall
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fenetre import NO_WINDOW, Progress, UiApp, res_dir  # noqa: E402

APP_NAME = "LensForge"
EXE_NAME = "LensForge.exe"
UNINSTALLER = "Desinstaller LensForge.exe"
PUBLISHER = "Timéo Giacomoni"
UNINSTALL_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\LensForge"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
# nom du logiciel avant la 3.9 : une ancienne installation « Lumix Studio » est remplacee proprement
OLD_APP_NAME = "Lumix Studio"
OLD_EXE_NAME = "LumixStudio.exe"
OLD_UNINSTALL_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\LumixStudio"
DRY = "--dry-run" in sys.argv
SLOW = float(os.environ.get("LUMIX_SETUP_SLOW", "0") or 0) if DRY else 0   # tests : ralentit la copie
IS_WIN = os.name == "nt" and not DRY


def arg_value(name):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return None


def payload_path():
    return arg_value("--payload") or os.path.join(res_dir(), "payload.zip")


def payload_version():
    try:
        with zipfile.ZipFile(payload_path()) as z:
            return json.loads(z.read("version.json").decode("utf-8")).get("version", "?")
    except (OSError, KeyError, ValueError, zipfile.BadZipFile):
        return "?"


def default_dir():
    if DRY:
        return os.path.join(tempfile.gettempdir(), "LensForge-test", APP_NAME)
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "Programs", APP_NAME)


UI_LANGS = ("fr", "en", "de", "it", "es", "pt")


def prefs_path():
    if DRY:
        return os.path.join(tempfile.gettempdir(), "LensForge-test", "donnees", "preferences.json")
    return os.path.join(user_data_dir(), "donnees", "preferences.json")


def read_prefs():
    for p in (prefs_path(), os.path.join(os.environ.get("APPDATA") or "", OLD_APP_NAME, "donnees", "preferences.json")):
        try:
            with open(p, "r", encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return d
        except (OSError, ValueError):
            continue
    return {}


def windows_language():
    if os.name == "nt":
        try:
            import ctypes
            import locale
            code = locale.windows_locale.get(ctypes.windll.kernel32.GetUserDefaultUILanguage(), "")
            if code[:2].lower() in UI_LANGS:
                return code[:2].lower()
        except Exception:  # noqa
            pass
    env = (os.environ.get("LANG") or "")[:2].lower()
    return env if env in UI_LANGS else "en"


def save_language(lang):
    """La langue choisie dans l'installateur devient celle de LensForge."""
    p = prefs_path()
    d = {}
    try:
        with open(p, "r", encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict):
            d = {}
    except (OSError, ValueError):
        d = {}
    d["lang"] = lang
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + ".tmp", "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(p + ".tmp", p)


def user_data_dir():
    return os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), APP_NAME)


# ------------------------------------------------------------------ Windows : registre, raccourcis
def reg_read_install():
    if not IS_WIN:
        p = os.path.join(tempfile.gettempdir(), "LensForge-test", "registre.json")
        try:
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as k:
            loc = winreg.QueryValueEx(k, "InstallLocation")[0]
            ver = winreg.QueryValueEx(k, "DisplayVersion")[0]
            return {"dir": loc, "version": ver}
    except OSError:
        return None


def reg_read_old_install():
    """Ancienne installation « Lumix Studio » (avant la 3.9), ou None."""
    if not IS_WIN:
        return STATE.get("old_test")
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, OLD_UNINSTALL_KEY) as k:
            return {"dir": winreg.QueryValueEx(k, "InstallLocation")[0], "version": winreg.QueryValueEx(k, "DisplayVersion")[0],
                    "old": True, "name": OLD_APP_NAME}
    except OSError:
        return None


def remove_old_install(new_dir):
    """Retire l'ancienne installation « Lumix Studio » : fichiers, raccourcis, demarrage, liste des applications.
    Les reglages ne sont pas touches (LensForge les recopie dans son propre dossier)."""
    old = reg_read_old_install()
    if not old or not IS_WIN:
        return False
    import winreg
    subprocess.run(["taskkill", "/IM", OLD_EXE_NAME, "/F"], capture_output=True, creationflags=NO_WINDOW)
    d = os.path.abspath(old.get("dir") or "")
    if d and os.path.isfile(os.path.join(d, OLD_EXE_NAME)) and os.path.normcase(d) != os.path.normcase(os.path.abspath(new_dir)):
        shutil.rmtree(d, ignore_errors=True)
    start = os.path.join(os.environ.get("APPDATA", ""), "Microsoft", "Windows", "Start Menu", "Programs", OLD_APP_NAME + ".lnk")
    desk = powershell("[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')")
    for p in (start, os.path.join(desk, OLD_APP_NAME + ".lnk") if desk else ""):
        if p and os.path.isfile(p):
            try:
                os.remove(p)
            except OSError:
                pass
    try:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.DeleteValue(k, OLD_APP_NAME)
    except OSError:
        pass
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, OLD_UNINSTALL_KEY)
    except OSError:
        pass
    return True


def old_autostart_on():
    if not IS_WIN:
        return False
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            return bool(winreg.QueryValueEx(k, OLD_APP_NAME)[0])
    except OSError:
        return False


def reg_write_install(d, version, size_kb):
    if not IS_WIN:
        p = os.path.join(tempfile.gettempdir(), "LensForge-test", "registre.json")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"dir": d, "version": version}, f)
        return
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as k:
        un = os.path.join(d, UNINSTALLER)
        vals = {
            "DisplayName": APP_NAME, "DisplayVersion": version, "Publisher": PUBLISHER,
            "DisplayIcon": os.path.join(d, EXE_NAME), "InstallLocation": d,
            "UninstallString": '"%s" --uninstall' % un, "QuietUninstallString": '"%s" --uninstall' % un,
            "URLInfoAbout": "https://github.com/", "InstallDate": time.strftime("%Y%m%d"),
        }
        for name, v in vals.items():
            winreg.SetValueEx(k, name, 0, winreg.REG_SZ, v)
        winreg.SetValueEx(k, "EstimatedSize", 0, winreg.REG_DWORD, int(size_kb))
        winreg.SetValueEx(k, "NoModify", 0, winreg.REG_DWORD, 1)
        winreg.SetValueEx(k, "NoRepair", 0, winreg.REG_DWORD, 1)


def reg_delete_install():
    if not IS_WIN:
        try:
            os.remove(os.path.join(tempfile.gettempdir(), "LensForge-test", "registre.json"))
        except OSError:
            pass
        return
    import winreg
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY)
    except OSError:
        pass


def autostart_get():
    if not IS_WIN:
        return bool(STATE.get("autostart_test"))
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            return bool(winreg.QueryValueEx(k, APP_NAME)[0])
    except OSError:
        return False


def autostart_set(on, d=None):
    if not IS_WIN:
        STATE["autostart_test"] = bool(on)
        return
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
        if on:
            winreg.SetValueEx(k, APP_NAME, 0, winreg.REG_SZ, '"%s" --window' % os.path.join(d, EXE_NAME))
        else:
            try:
                winreg.DeleteValue(k, APP_NAME)
            except OSError:
                pass


def powershell(script, env=None):
    if not IS_WIN:
        return ""
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
                       capture_output=True, env=dict(os.environ, **(env or {})), creationflags=NO_WINDOW, timeout=120)
    return r.stdout.decode("utf-8", "replace").strip()


def shortcut_paths():
    start = os.path.join(os.environ.get("APPDATA", ""), "Microsoft", "Windows", "Start Menu", "Programs", APP_NAME + ".lnk")
    desk = powershell("[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')") if IS_WIN else ""
    return start, (os.path.join(desk, APP_NAME + ".lnk") if desk else "")


def desktop_shortcut_exists():
    if not IS_WIN:
        return True
    desk = shortcut_paths()[1]
    old = os.path.join(os.path.dirname(desk), OLD_APP_NAME + ".lnk") if desk else ""
    return bool(desk and (os.path.isfile(desk) or os.path.isfile(old)))


def make_shortcuts(d, desktop, startmenu):
    if not IS_WIN:
        return
    start, desk = shortcut_paths()
    targets = [p for p, on in ((start, startmenu), (desk, desktop)) if on and p]
    for p in targets:
        powershell("$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LS_LNK); $s.TargetPath = $env:LS_EXE;"
                   "$s.WorkingDirectory = $env:LS_DIR; $s.IconLocation = $env:LS_EXE + ',0'; $s.Description = 'LensForge'; $s.Save()",
                   {"LS_LNK": p, "LS_EXE": os.path.join(d, EXE_NAME), "LS_DIR": d})


def remove_shortcuts():
    if not IS_WIN:
        return
    for p in shortcut_paths():
        if p and os.path.isfile(p):
            try:
                os.remove(p)
            except OSError:
                pass


def app_running(d, exe_name=EXE_NAME):
    """LensForge est-il ouvert (depuis ce dossier) ?"""
    if not IS_WIN or not d:
        return False
    exe = os.path.join(d, exe_name)
    if not os.path.isfile(exe):
        return False
    try:   # un .exe en cours d'execution ne peut pas etre ouvert en ecriture (Windows refuse le partage)
        with open(exe, "r+b"):
            pass
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def ask_app_to_quit():
    """Demande poliment a LensForge (4.0 et plus) de se fermer : il enregistre tout avant de quitter."""
    if DRY:
        return
    import urllib.request
    for port in range(8765, 8769):
        try:
            req = urllib.request.Request("http://127.0.0.1:%d/api/quit" % port, data=b"{}", method="POST",
                                         headers={"X-Lumix-Studio": "1", "Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=1).read()
        except Exception:  # noqa - pas de LensForge sur ce port
            pass


def ensure_closed(dirs):
    """LensForge (ou l'ancien Lumix Studio) est ouvert : on le ferme, d'abord poliment, puis de force."""
    running = lambda: any(app_running(d, e) for d, e in dirs if d)   # noqa: E731
    if not running():
        return True
    PROG.set(1, "Fermeture de LensForge…")
    ask_app_to_quit()
    for _ in range(25):
        time.sleep(0.4)
        if not running():
            return True
    close_app()
    for _ in range(10):
        time.sleep(0.3)
        if not running():
            return True
    return False


def close_app():
    if IS_WIN:
        for name in (EXE_NAME, OLD_EXE_NAME):
            subprocess.run(["taskkill", "/IM", name, "/F"], capture_output=True, creationflags=NO_WINDOW)
        time.sleep(1.0)


def free_space_mb(d):
    p = d
    while p and not os.path.exists(p):
        p = os.path.dirname(p)
    try:
        return shutil.disk_usage(p or "/").free / 1048576
    except OSError:
        return None


# ------------------------------------------------------------------ installation
STATE = {"cancel": False, "dir": None,
         "old_test": {"dir": "/tmp/ancien", "version": "3.8.1", "old": True, "name": "Lumix Studio"} if os.environ.get("LUMIX_SETUP_OLD") else None}
PROG = Progress()


def payload_info():
    try:
        with zipfile.ZipFile(payload_path()) as z:
            total = sum(i.file_size for i in z.infolist())
            return {"files": len(z.infolist()), "size_mb": round(total / 1048576, 1)}
    except (OSError, zipfile.BadZipFile):
        return {"files": 0, "size_mb": 0, "missing": True}


def replace_in_place(staging, d):
    """Remplace le contenu de d par celui de staging sans renommer d (possible meme si d est « utilise »)."""
    busy = []
    for root, dirs, files in os.walk(staging):
        rel = os.path.relpath(root, staging)
        dst_root = d if rel == "." else os.path.join(d, rel)
        os.makedirs(dst_root, exist_ok=True)
        for f in files:
            src, dst = os.path.join(root, f), os.path.join(dst_root, f)
            for attempt in range(6):
                try:
                    os.replace(src, dst)
                    break
                except OSError:
                    if attempt == 5:
                        busy.append(dst)
                    else:
                        time.sleep(0.5)
    shutil.rmtree(staging, ignore_errors=True)
    if busy:
        raise RuntimeError("LensForge est ouvert et n'a pas pu être fermé. Ferme-le puis clique sur « Réessayer ».")


def do_install(opts):
    d = os.path.abspath(opts.get("dir") or default_dir())
    STATE["dir"] = d
    PROG.start()
    staging = d + ".installation"
    old = d + ".ancien"
    created_parent = not os.path.exists(os.path.dirname(d))
    try:
        PROG.set(1, "Préparation…")
        oldi = reg_read_old_install()
        if not ensure_closed([(d, EXE_NAME), ((oldi or {}).get("dir"), OLD_EXE_NAME)]):
            raise RuntimeError("LensForge est ouvert et n'a pas pu être fermé. Ferme-le puis clique sur « Réessayer ».")
        need = payload_info()["size_mb"] * 1.1 + 20
        free = free_space_mb(d)
        if free is not None and free < need:
            raise RuntimeError("Pas assez de place sur le disque (il faut environ %d Mo)." % need)
        shutil.rmtree(staging, ignore_errors=True)
        os.makedirs(staging, exist_ok=True)

        # 1. copie des fichiers (par octets, pour une barre de progression juste)
        with zipfile.ZipFile(payload_path()) as z:
            infos = z.infolist()
            total = sum(i.file_size for i in infos) or 1
            done = 0
            for n, info in enumerate(infos):
                if STATE["cancel"]:
                    raise InterruptedError()
                target = os.path.join(staging, info.filename)
                if not os.path.abspath(target).startswith(os.path.abspath(staging)):
                    continue   # chemin suspect dans l'archive
                if info.is_dir():
                    os.makedirs(target, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with z.open(info) as src, open(target, "wb") as dst:
                    while True:
                        if STATE["cancel"]:
                            raise InterruptedError()
                        buf = src.read(1 << 20)
                        if not buf:
                            break
                        dst.write(buf)
                        done += len(buf)
                        if SLOW:
                            time.sleep(SLOW)
                        PROG.set(3 + 82 * done / total, "Copie des fichiers…", "%d / %d · %s" % (n + 1, len(infos), info.filename.split("/")[-1]))

        # 2. desinstallateur (copie de ce programme)
        PROG.set(86, "Création du désinstallateur…", "")
        if getattr(sys, "frozen", False):
            copy_chunked(sys.executable, os.path.join(staging, UNINSTALLER), 86, 93)
        PROG.set(93)
        if STATE["cancel"]:
            raise InterruptedError()

        # 3. remplacement de l'ancienne version (rapide : simple renommage)
        PROG.set(94, "Mise en place…")
        in_place = False
        if os.path.exists(d):
            shutil.rmtree(old, ignore_errors=True)
            for attempt in range(6):
                try:
                    os.rename(d, old)
                    break
                except OSError:
                    if attempt == 5:
                        in_place = True   # dossier tenu ouvert (explorateur, processus...) : on remplace fichier par fichier
                    else:
                        time.sleep(0.5)
        if in_place:
            replace_in_place(staging, d)
        else:
            os.rename(staging, d)
        shutil.rmtree(old, ignore_errors=True)

        # 4. raccourcis, inscription dans Windows, demarrage
        PROG.set(96, "Création des raccourcis…")
        make_shortcuts(d, opts.get("desktop", True), opts.get("startmenu", True))
        PROG.set(98, "Inscription dans Windows…")
        size_kb = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(d) for f in fs) // 1024
        reg_write_install(d, payload_version(), size_kb)
        autostart_set(bool(opts.get("autostart")), d)
        try:
            save_language(STATE.get("lang") or "fr")
        except OSError:
            pass
        if reg_read_old_install():
            PROG.set(99, "Retrait de l'ancienne version Lumix Studio…")
            remove_old_install(d)
        PROG.set(100, "Installation terminée", "")
        with PROG.lock:
            PROG.status = "done"
            PROG.result = {"dir": d, "exe": os.path.join(d, EXE_NAME), "autostart": autostart_get()}
    except InterruptedError:
        shutil.rmtree(staging, ignore_errors=True)
        if created_parent:
            shutil.rmtree(os.path.dirname(d), ignore_errors=True)
        with PROG.lock:
            PROG.status, PROG.step = "cancelled", "Installation annulée"
    except Exception as e:  # noqa
        shutil.rmtree(staging, ignore_errors=True)
        if os.path.exists(old) and not os.path.exists(d):
            try:
                os.rename(old, d)   # remet l'ancienne version
            except OSError:
                pass
        with PROG.lock:
            PROG.status, PROG.error = "error", str(e) or e.__class__.__name__


def copy_chunked(src, dst, p0, p1):
    total = os.path.getsize(src) or 1
    done = 0
    with open(src, "rb") as a, open(dst, "wb") as b:
        while True:
            buf = a.read(1 << 20)
            if not buf:
                break
            b.write(buf)
            done += len(buf)
            PROG.set(p0 + (p1 - p0) * done / total)


# ------------------------------------------------------------------ desinstallation
def do_uninstall(opts):
    d = os.path.abspath(opts.get("dir") or (reg_read_install() or {}).get("dir") or default_dir())
    PROG.start()
    try:
        PROG.set(2, "Préparation…")
        if app_running(d):
            raise RuntimeError("LensForge est ouvert. Ferme-le puis clique sur « Réessayer ».")
        PROG.set(5, "Suppression des raccourcis…")
        remove_shortcuts()
        autostart_set(False)
        files = [os.path.join(r, f) for r, _, fs in os.walk(d) for f in fs] if os.path.isdir(d) else []
        me = os.path.realpath(sys.executable)
        for i, f in enumerate(files):
            if os.path.realpath(f) == me:
                continue
            try:
                os.remove(f)
            except OSError:
                pass
            PROG.set(8 + 80 * (i + 1) / max(1, len(files)), "Suppression des fichiers…", os.path.basename(f))
        shutil.rmtree(d, ignore_errors=True)
        if opts.get("userdata"):
            PROG.set(90, "Suppression de tes réglages…")
            shutil.rmtree(user_data_dir(), ignore_errors=True)
            if IS_WIN:   # copie laissee par l'ancien nom « Lumix Studio »
                shutil.rmtree(os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), OLD_APP_NAME), ignore_errors=True)
        PROG.set(96, "Retrait de la liste des applications…")
        reg_delete_install()
        PROG.set(100, "Désinstallation terminée")
        with PROG.lock:
            PROG.status = "done"
    except Exception as e:  # noqa
        with PROG.lock:
            PROG.status, PROG.error = "error", str(e)


def i18n_file(rel):
    """Fichiers de traduction : dans l'installateur (.exe) ou dans web/ (code source)."""
    p = os.path.join(res_dir(), rel)
    if os.path.exists(p):
        return p
    return os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", rel)


def relaunch_from_temp_if_needed():
    """Le desinstallateur est dans le dossier a supprimer : il se copie dans %TEMP% et se relance."""
    if not (getattr(sys, "frozen", False) and "--uninstall" in sys.argv and "--from-temp" not in sys.argv):
        return False
    tmp = os.path.join(tempfile.gettempdir(), "LensForge_desinstaller_%d.exe" % os.getpid())
    try:
        shutil.copy2(sys.executable, tmp)
        subprocess.Popen([tmp, "--uninstall", "--from-temp", "--target", os.path.dirname(sys.executable)], close_fds=True,
                         cwd=tempfile.gettempdir())
        return True
    except OSError:
        return False


def cleanup_temp_copy():
    if getattr(sys, "frozen", False) and "--from-temp" in sys.argv and os.name == "nt":
        me = sys.executable
        subprocess.Popen('cmd /c ping -n 4 127.0.0.1 >nul & del /f /q "%s"' % me, creationflags=NO_WINDOW | 0x00000008, close_fds=True)


# ------------------------------------------------------------------ interface
def main():
    # Le dossier courant herite (ex. lance par « Mettre a jour » depuis LensForge) peut etre le dossier
    # d'installation : Windows refuse alors de le renommer ou de le supprimer. On en sort tout de suite.
    for opt in ("--payload", "--target"):   # chemins relatifs : rendus absolus avant de changer de dossier
        if opt in sys.argv and sys.argv.index(opt) + 1 < len(sys.argv):
            i = sys.argv.index(opt) + 1
            sys.argv[i] = os.path.abspath(sys.argv[i])
    try:
        os.chdir(tempfile.gettempdir())
    except OSError:
        pass
    if relaunch_from_temp_if_needed():
        return
    uninstall = "--uninstall" in sys.argv
    auto = "--auto" in sys.argv and not uninstall      # lance par LensForge (« Mettre a jour ») : aucune question
    existing = reg_read_install()
    target = arg_value("--target") or (existing or {}).get("dir")
    if not existing and not uninstall:
        existing = reg_read_old_install()   # mise a jour depuis « Lumix Studio » : installe dans le nouveau dossier
    title = "Désinstaller LensForge" if uninstall else "Installation de LensForge"
    icon = os.path.join(res_dir(), "icon.png")
    if not os.path.isfile(icon):   # lance depuis le code source
        icon = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "icon.png")
    ui = UiApp("setup.html", title, size=(840, 640), files={"/icon.png": icon, "/ui.css": os.path.join(res_dir(), "ui.css"),
                                                           "/i18n.js": i18n_file("i18n.js")})
    lang = read_prefs().get("lang")
    STATE["lang"] = lang if lang in UI_LANGS else windows_language()

    def lang_js():
        data = "{}"
        if STATE["lang"] != "fr":
            try:
                with open(i18n_file(os.path.join("i18n", STATE["lang"] + ".json")), "r", encoding="utf-8") as f:
                    data = f.read()
            except OSError:
                pass
        return ("window.I18N_LANG=%s;window.I18N_DICT=%s;" % (json.dumps(STATE["lang"]), data)).encode("utf-8"), \
            "text/javascript; charset=utf-8"
    ui.dynamic["/lang.js"] = lang_js

    def set_lang(body):
        if body.get("lang") in UI_LANGS:
            STATE["lang"] = body["lang"]
        return {"lang": STATE["lang"]}

    def info(_):
        d = target or default_dir()
        return {"mode": "uninstall" if uninstall else "install", "version": payload_version(), "existing": existing,
                "dir": d, "payload": payload_info(), "free_mb": free_space_mb(d), "dry": DRY,
                "running": (app_running(d) or app_running((existing or {}).get("dir"), OLD_EXE_NAME)) if existing else False,
                "userdata": user_data_dir(), "autostart_was_on": autostart_get() or old_autostart_on(),
                "auto": auto, "desktop_had": desktop_shortcut_exists(), "lang": STATE.get("lang")}

    def start(body):
        if PROG.status == "running":
            return {"ok": False}
        PROG.reset()
        STATE["cancel"] = False
        fn = do_uninstall if uninstall else do_install
        threading.Thread(target=fn, args=(body,), daemon=True).start()
        return {"ok": True}

    def pick_dir(body):
        if not IS_WIN:
            return {"dir": ""}
        out = powershell("Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog;"
                         "$d.Description = 'Dossier d''installation de LensForge'; $d.SelectedPath = $env:LS_DIR;"
                         "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true;"
                         "if ($d.ShowDialog($o) -eq 'OK') { [Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Out.Write($d.SelectedPath) }",
                         {"LS_DIR": os.path.dirname(body.get("dir") or default_dir())})
        if not out:
            return {"dir": ""}
        return {"dir": out if os.path.basename(out).lower() == APP_NAME.lower() else os.path.join(out, APP_NAME)}

    def launch(body):
        exe = (PROG.result or {}).get("exe") or os.path.join(target or default_dir(), EXE_NAME)
        if IS_WIN and os.path.isfile(exe):
            subprocess.Popen([exe, "--window"], cwd=os.path.dirname(exe), close_fds=True, creationflags=0x00000008 | 0x00000200)
        threading.Timer(0.6, ui.close).start()
        return {"ok": True}

    ui.api.update({
        "info": info,
        "set_lang": set_lang,
        "start": start,
        "progress": lambda b: PROG.snapshot(),
        "cancel": lambda b: STATE.update(cancel=True) or {"ok": True},
        "pick_dir": pick_dir,
        "close_app": lambda b: close_app() or {"ok": True, "running": app_running(target or default_dir()) or app_running((existing or {}).get("dir"), OLD_EXE_NAME)},
        "autostart": lambda b: (autostart_set(bool(b.get("on")), (PROG.result or {}).get("dir") or target or default_dir()) or {"on": autostart_get()}),
        "launch": launch,
        "quit": lambda b: threading.Timer(0.3, ui.close).start() or {"ok": True},
    })
    ui.on_close = lambda: STATE.update(cancel=True)
    ui.run()
    # si la fenetre est fermee pendant l'installation : on attend la fin propre de l'annulation
    for _ in range(40):
        if PROG.status != "running":
            break
        time.sleep(0.25)
    cleanup_temp_copy()


if __name__ == "__main__":
    main()
