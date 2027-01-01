// Lumix Studio - lecture des infos d'une photo (EXIF : appareil, reglages, date, GPS)
"use strict";

const Exif = (() => {
  function segment(buf) {   // -> Uint8Array du bloc TIFF de l'EXIF, ou null
    const b = new Uint8Array(buf);
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xda || m === 0xd9) return null;
      const len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) return b.slice(i + 10, i + 2 + len);
      i += 2 + len;
    }
    return null;
  }

  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  function readIfd(dv, le, off, out) {
    const n = dv.getUint16(off, le);
    for (let k = 0; k < n; k++) {
      const p = off + 2 + 12 * k;
      if (p + 12 > dv.byteLength) break;
      const tag = dv.getUint16(p, le), type = dv.getUint16(p + 2, le), cnt = dv.getUint32(p + 4, le);
      const size = (SIZE[type] || 0) * cnt;
      if (!size) continue;
      const vo = size <= 4 ? p + 8 : dv.getUint32(p + 8, le);
      if (vo + size > dv.byteLength) continue;
      let v;
      if (type === 2) { v = ""; for (let j = 0; j < cnt; j++) { const c = dv.getUint8(vo + j); if (!c) break; v += String.fromCharCode(c); } v = v.trim(); }
      else if (type === 3) v = cnt === 1 ? dv.getUint16(vo, le) : Array.from({ length: cnt }, (_, j) => dv.getUint16(vo + 2 * j, le));
      else if (type === 4 || type === 9) v = cnt === 1 ? dv.getUint32(vo, le) : Array.from({ length: cnt }, (_, j) => dv.getUint32(vo + 4 * j, le));
      else if (type === 5 || type === 10) {
        const r = (j) => { const a = type === 5 ? dv.getUint32(vo + 8 * j, le) : dv.getInt32(vo + 8 * j, le), d = type === 5 ? dv.getUint32(vo + 8 * j + 4, le) : dv.getInt32(vo + 8 * j + 4, le); return d ? a / d : 0; };
        v = cnt === 1 ? r(0) : Array.from({ length: cnt }, (_, j) => r(j));
      } else continue;
      out[tag] = v;
    }
  }

  function parse(tiff) {
    const res = { ifd0: {}, exif: {}, gps: {} };
    if (!tiff || tiff.length < 8) return res;
    const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const le = tiff[0] === 0x49;
    try {
      readIfd(dv, le, dv.getUint32(4, le), res.ifd0);
      if (res.ifd0[0x8769]) readIfd(dv, le, res.ifd0[0x8769], res.exif);
      if (res.ifd0[0x8825]) readIfd(dv, le, res.ifd0[0x8825], res.gps);
    } catch (e) { /* EXIF incomplet : on garde ce qu'on a lu */ }
    return res;
  }

  function summary(tiff) {
    const t = parse(tiff), i = t.ifd0, e = t.exif, g = t.gps, out = [];
    const cam = [i[0x010f], i[0x0110]].filter(Boolean).join(" ").replace(/^(\w+) \1 /i, "$1 ");
    if (cam) out.push(["Appareil", cam]);
    if (e[0xa434]) out.push(["Objectif", e[0xa434]]);
    if (e[0x9003] || i[0x0132]) out.push(["Prise le", String(e[0x9003] || i[0x0132]).replace(/^(\d+):(\d+):(\d+)/, "$3/$2/$1")]);
    const expo = [], num = (x) => (Array.isArray(x) ? x[0] : x);
    for (const k of [0x829a, 0x829d, 0x920a]) if (e[k] !== undefined) e[k] = num(e[k]);
    if (e[0x829a]) expo.push(e[0x829a] >= 1 ? e[0x829a] + " s" : "1/" + Math.round(1 / e[0x829a]) + " s");
    if (e[0x829d]) expo.push("f/" + (+e[0x829d]).toFixed(1));
    if (e[0x8827]) expo.push("ISO " + (Array.isArray(e[0x8827]) ? e[0x8827][0] : e[0x8827]));
    if (e[0x920a]) expo.push(Math.round(e[0x920a]) + " mm");
    if (expo.length) out.push(["Réglages", expo.join(" · ")]);
    if (i[0x0131]) out.push(["Logiciel", i[0x0131]]);
    let gpsPos = null;
    if (Array.isArray(g[2]) && Array.isArray(g[4])) {
      const dms = (a) => a[0] + a[1] / 60 + a[2] / 3600;
      const lat = dms(g[2]) * (g[1] === "S" ? -1 : 1), lon = dms(g[4]) * (g[3] === "W" ? -1 : 1);
      gpsPos = { lat, lon };
      out.push(["Position GPS", `${lat.toFixed(5)}, ${lon.toFixed(5)}`]);
      if (typeof g[6] === "number") out.push(["Altitude", Math.round(g[6]) + " m"]);
    }
    return { rows: out, gps: gpsPos };
  }
  return { segment, parse, summary };
})();
