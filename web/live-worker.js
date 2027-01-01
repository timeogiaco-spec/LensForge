// LensForge - réception du direct dans un fil à part.
// La lecture du flux et le décodage JPEG ne passent jamais par l'interface : un clic, une page qui
// se met à jour ou un calcul ne font plus sauter d'images.
"use strict";

let on = false, ctrl = null, latest = null, decoding = false;
let recv = 0, decoded = 0, skipped = 0, statT = performance.now();

self.onmessage = (e) => {
  const c = e.data && e.data.cmd;
  if (c === "start") start();
  else if (c === "stop") { on = false; latest = null; if (ctrl) ctrl.abort(); }
};

async function start() {
  if (on) return;
  on = true;
  while (on) {
    ctrl = new AbortController();
    try {
      const resp = await fetch("/api/live", { signal: ctrl.signal, cache: "no-store" });
      const reader = resp.body.getReader();
      let buf = new Uint8Array(1 << 20), len = 0;
      while (on) {
        const { value, done } = await reader.read();
        if (done) break;
        if (len + value.length > buf.length) {          // tampon qui grandit, sans recopie à chaque paquet
          const nb = new Uint8Array(Math.max(buf.length * 2, len + value.length));
          nb.set(buf.subarray(0, len));
          buf = nb;
        }
        buf.set(value, len);
        len += value.length;
        let off = 0;
        while (len - off >= 4) {                        // [4 octets : taille][JPEG]
          const n = (buf[off] << 24 | buf[off + 1] << 16 | buf[off + 2] << 8 | buf[off + 3]) >>> 0;
          if (len - off - 4 < n) break;
          if (n) {
            if (latest) skipped++;                      // une image plus récente arrive : on saute l'ancienne
            latest = buf.slice(off + 4, off + 4 + n);
            recv++;
          }
          off += 4 + n;
        }
        if (off) { buf.copyWithin(0, off, len); len -= off; }
        decode();
        stats();
      }
    } catch (err) { /* arrêt demandé ou coupure : on relance */ }
    if (on) await new Promise((r) => setTimeout(r, 400));
  }
}

async function decode() {
  if (decoding || !latest) return;
  decoding = true;
  const data = latest;
  latest = null;
  try {
    const bmp = await createImageBitmap(new Blob([data], { type: "image/jpeg" }));
    decoded++;
    self.postMessage({ bmp }, [bmp]);
  } catch (err) { /* image abîmée : on passe à la suivante */ }
  decoding = false;
  if (latest) decode();
}

function stats() {
  const now = performance.now();
  if (now - statT < 1000) return;
  const dt = (now - statT) / 1000;
  self.postMessage({ stats: { recv: recv / dt, decoded: decoded / dt, skipped: skipped / dt } });
  recv = decoded = skipped = 0;
  statT = now;
}
