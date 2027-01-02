"""Séquences de prises de vue pilotées en Wi-Fi (Lumix) :
- série LensFocus : une photo, la mise au point avance d'un cran, une photo... (empilement de mise au point) ;
- intervallomètre : une photo toutes les X secondes (time-lapse).
Tout tourne dans un fil à part ; l'interface lit l'avancement avec /api/seq.
"""
import threading
import time

FOCUS_STEP = {"fin": ("tele-normal", 1), "normal": ("tele-normal", 3), "large": ("tele-fast", 2)}


class Sequencer:
    def __init__(self, cam):
        self.cam = cam
        self.lock = threading.Lock()
        self.state = {"kind": None, "running": False, "done": 0, "total": 0, "msg": "", "error": "", "next_in": 0}
        self._stop = threading.Event()

    def status(self):
        with self.lock:
            return dict(self.state)

    def _set(self, **kw):
        with self.lock:
            self.state.update(kw)

    def stop(self):
        self._stop.set()
        return {"ok": True}

    def _start(self, kind, total, target):
        with self.lock:
            if self.state["running"]:
                return {"ok": False, "error": "Une séquence est déjà en cours."}
            self.state = {"kind": kind, "running": True, "done": 0, "total": total, "msg": "", "args": [], "error": "", "next_in": 0,
                          "started": time.time()}
        self._stop.clear()
        threading.Thread(target=target, daemon=True).start()
        return {"ok": True}

    def _capture(self):
        r = self.cam.cmd("camcmd", value="capture", timeout=6)
        if not r["ok"]:
            raise RuntimeError(r.get("error") or "pas de réponse")
        if r.get("result") and r["result"] != "ok":
            raise RuntimeError("La caméra a refusé ({0}).|" + str(r["result"]))

    def _wait(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if self._stop.is_set():
                return False
            self._set(next_in=round(end - time.time(), 1))
            time.sleep(0.1)
        return True

    # ---- série pour LensFocus ----
    def start_focus(self, count, step="normal", direction="far", delay=1.5):
        count = max(2, min(200, int(count)))
        cmd, reps = FOCUS_STEP.get(step, FOCUS_STEP["normal"])
        if direction == "near":
            cmd = cmd.replace("tele", "wide")
        delay = max(0.5, min(10.0, float(delay)))

        def run():
            try:
                self.cam.cmd("camcmd", value="recmode")
                for i in range(count):
                    if self._stop.is_set():
                        break
                    self._set(msg="Photo {0} / {1}…", args=[i + 1, count])
                    self._capture()
                    self._set(done=i + 1)
                    if not self._wait(delay):
                        break
                    if i < count - 1:
                        self._set(msg="Mise au point…", args=[])
                        for _ in range(reps):
                            self.cam.cmd("camctrl", "focus", cmd, timeout=3)
                            time.sleep(0.12)
                        if not self._wait(0.35):
                            break
                self._set(args=[], msg="Série terminée." if not self._stop.is_set() else "Série arrêtée.")
            except Exception as e:  # noqa
                self._set(error=str(e), msg="", args=[])
            finally:
                self._set(running=False, next_in=0)
        return self._start("focus", count, run)

    # ---- intervallomètre ----
    def start_interval(self, every, count=0):
        every = max(1.0, min(3600.0, float(every)))
        count = max(0, min(100000, int(count)))   # 0 = jusqu'à l'arrêt

        def run():
            try:
                self.cam.cmd("camcmd", value="recmode")
                i = 0
                while not self._stop.is_set() and (count == 0 or i < count):
                    t0 = time.time()
                    self._set(msg="Photo {0}…", args=[i + 1])
                    self._capture()
                    i += 1
                    self._set(done=i)
                    if count and i >= count:
                        break
                    if not self._wait(max(0.0, every - (time.time() - t0))):
                        break
                self._set(args=[], msg="Intervallomètre terminé." if not self._stop.is_set() else "Intervallomètre arrêté.")
            except Exception as e:  # noqa
                self._set(error=str(e), msg="", args=[])
            finally:
                self._set(running=False, next_in=0)
        return self._start("interval", count, run)
