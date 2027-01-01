// Lumix Studio - editeur photo : outils, panneaux, superposition interactive, export
"use strict";

// ================================================================ courbes
const EdCurves = {
  eval(pts, x) {   // interpolation monotone (pas de depassement)
    const p = pts.slice().sort((a, b) => a[0] - b[0]);
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
    const n = p.length, d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    let i = 0;
    while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return Math.min(1, Math.max(0, (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1]));
  },
  texture(c) {
    const out = new Uint8Array(1024);
    for (let i = 0; i < 256; i++) {
      const v = this.eval(c.rgb, i / 255);
      out[i * 4] = this.eval(c.r, v) * 255; out[i * 4 + 1] = this.eval(c.g, v) * 255; out[i * 4 + 2] = this.eval(c.b, v) * 255; out[i * 4 + 3] = 255;
    }
    return out;
  },
  PRESETS: {
    "Linéaire": [[0, 0], [1, 1]], "Contraste doux": [[0, 0], [0.25, 0.21], [0.75, 0.79], [1, 1]], "Contraste fort": [[0, 0], [0.25, 0.16], [0.75, 0.86], [1, 1]],
    "Éclaircir": [[0, 0], [0.5, 0.6], [1, 1]], "Assombrir": [[0, 0], [0.5, 0.4], [1, 1]], "Délavé": [[0, 0.1], [0.3, 0.32], [0.75, 0.78], [1, 0.95]],
    "Film": [[0, 0.06], [0.25, 0.2], [0.7, 0.78], [1, 0.97]],
  },
};

// ================================================================ outils automatiques
const EdAuto = {
  small(maxSide = 512) {   // version reduite de l'image de base
    const e = Editor, k = Math.min(1, maxSide / Math.max(e.baseW, e.baseH));
    const w = Math.max(1, Math.round(e.baseW * k)), h = Math.max(1, Math.round(e.baseH * k));
    const c = new OffscreenCanvas(w, h), x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high";
    x.drawImage(e.base, 0, 0, w, h);
    return { d: x.getImageData(0, 0, w, h).data, w, h };
  },
  adjust() {
    const { d } = this.small(256), lum = [];
    for (let i = 0; i < d.length; i += 4) lum.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
    lum.sort((a, b) => a - b);
    const p = (q) => lum[Math.min(lum.length - 1, Math.floor(lum.length * q))];
    const p1 = p(0.01), p50 = p(0.5), p99 = p(0.995);
    const a = Editor.st.adj;
    a.blacks = -Math.min(1, Math.max(0, p1 / 0.1));
    a.whites = Math.min(1, Math.max(0, (1 - p99) / 0.18));
    a.brightness = Math.max(-0.6, Math.min(0.6, (0.46 - p50) * 1.8));
    a.contrast = p99 - p1 < 0.6 ? 0.15 : 0.05;
    a.vibrance = 0.15;
    if (p50 < 0.3) a.shadows = 0.25;
    if (p99 > 0.98) a.highlights = -0.2;
  },
  wbFrom(pixels) {   // pixels : liste de [r,g,b] 0..255 (sRGB)
    let R = 0, G = 0, B = 0;
    for (const [r, g, b] of pixels) { R += (r / 255) ** 2.2; G += (g / 255) ** 2.2; B += (b / 255) ** 2.2; }
    if (!R || !B || !G) return;
    const w = (B - R) / (0.14 * (B + R));
    const avg = (R * (1 + 0.14 * w) + B * (1 - 0.14 * w)) / 2;
    const t = (1 - avg / G) / 0.07;
    Editor.st.adj.warmth = Math.max(-1, Math.min(1, w));
    Editor.st.adj.tint = Math.max(-1, Math.min(1, -t));
  },
  autoWB() {
    const { d } = this.small(256), px = [];
    for (let i = 0; i < d.length; i += 4) { const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; if (y > 0.2 && y < 0.92) px.push([d[i], d[i + 1], d[i + 2]]); }
    this.wbFrom(px);
  },
  pipette(tx, ty) {
    const e = Editor, x = Math.round(tx * e.baseW), y = Math.round(ty * e.baseH);
    const r = Math.max(2, Math.round(Math.min(e.baseW, e.baseH) / 300));
    const im = e.base.getContext("2d").getImageData(Math.max(0, x - r), Math.max(0, y - r), 2 * r + 1, 2 * r + 1).data, px = [];
    for (let i = 0; i < im.length; i += 4) px.push([im[i], im[i + 1], im[i + 2]]);
    this.wbFrom(px);
  },
  // redressement : on cherche l'angle qui aligne le mieux les contours sur des lignes droites
  // (profils de projection, comme une transformee de Hough limitee a +-15 deg), horizontales et verticales
  straighten() {
    const { d, w, h } = this.small(800), L = new Float32Array(w * h);
    for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2];
    const P = [];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const gx = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
      const gy = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
      const m = gx * gx + gy * gy;
      if (m < 1600) continue;
      // garde seulement les maxima locaux le long du gradient (contours fins)
      const vert = Math.abs(gy) > Math.abs(gx);
      const n1 = vert ? i - w : i - 1, n2 = vert ? i + w : i + 1;
      const g1 = Math.abs(vert ? L[n1 + w] - L[n1 - w] : L[n1 + 1] - L[n1 - 1]), g2 = Math.abs(vert ? L[n2 + w] - L[n2 - w] : L[n2 + 1] - L[n2 - 1]);
      const g0 = Math.abs(vert ? L[i + w] - L[i - w] : L[i + 1] - L[i - 1]);
      if (g0 < g1 || g0 < g2) continue;
      const ang = Math.abs(Math.atan2(vert ? gx : gy, vert ? gy : gx)) * 180 / Math.PI;   // ecart a l'axe
      if (ang > 20 && ang < 160) continue;
      P.push(x, y, vert ? 1 : 0, Math.sqrt(m));
    }
    if (P.length < 4 * 150) return null;
    const D = Math.ceil(Math.hypot(w, h)) * 2 + 4, acc = new Float32Array(D * 2);
    const score = (deg) => {
      const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      acc.fill(0);
      for (let k = 0; k < P.length; k += 4) {
        const x = P[k], y = P[k + 1], hz = P[k + 2];
        const rho = hz ? -x * s + y * c : x * c + y * s;   // distance a une ligne inclinee de deg
        const r = rho * 2 + D / 2, i0 = Math.floor(r), f = r - i0;
        const o = hz ? 0 : D;
        acc[o + i0] += P[k + 3] * (1 - f); acc[o + i0 + 1] += P[k + 3] * f;
      }
      let sc = 0;
      for (let i = 0; i < acc.length; i++) sc += acc[i] * acc[i];
      return sc;
    };
    let best = 0, bs = -1;
    const scan = (from, to, step) => { for (let a = from; a <= to + 1e-9; a += step) { const v = score(a); if (v > bs) { bs = v; best = a; } } };
    scan(-15, 15, 0.5);
    const c0 = best; scan(c0 - 0.5, c0 + 0.5, 0.05);
    // confiance : le meilleur angle doit nettement dominer l'absence de correction
    const s0 = score(0);
    if (bs < s0 * 1.05 && Math.abs(best) > 0.2) return 0;
    let dev = best;
    if (Editor.st.flipH !== Editor.st.flipV) dev = -dev;
    return Math.abs(dev) < 0.1 ? 0 : dev;
  },
  // recadrage auto : trouve le sujet (couleurs rares et contrastees dans l'image, peau, details),
  // garde la tache la plus forte et la centre
  subject() {
    const { d, w, h } = this.small(200), n = w * h, Q = 8;
    const bin = new Int32Array(n), cnt = new Float32Array(Q * Q * Q), sum = new Float32Array(Q * Q * Q * 3);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const k = ((d[j] * Q) >> 8) * Q * Q + ((d[j + 1] * Q) >> 8) * Q + ((d[j + 2] * Q) >> 8);
      bin[i] = k; cnt[k]++; sum[k * 3] += d[j]; sum[k * 3 + 1] += d[j + 1]; sum[k * 3 + 2] += d[j + 2];
    }
    const used = [];
    for (let k = 0; k < cnt.length; k++) if (cnt[k]) used.push(k);
    const opp = (k) => { const r = sum[k * 3] / cnt[k], g = sum[k * 3 + 1] / cnt[k], b = sum[k * 3 + 2] / cnt[k];
      return [0.299 * r + 0.587 * g + 0.114 * b, (r - g) * 1.2, ((r + g) / 2 - b) * 1.2]; };
    const col = new Map(used.map((k) => [k, opp(k)]));
    const salC = new Map();
    for (const k of used) {   // contraste de couleur pondere par la frequence (couleur rare = sujet)
      const a = col.get(k); let s2 = 0;
      for (const j of used) { const c = col.get(j); s2 += cnt[j] * Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]); }
      salC.set(k, s2 / n);
    }
    const sal = new Float32Array(n), tmp = new Float32Array(n), L = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    let mx = 0;
    for (const v of salC.values()) mx = Math.max(mx, v);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, j = i * 4;
      let s0 = salC.get(bin[i]) / (mx || 1);
      s0 = s0 * s0 * s0;   // accentue les couleurs vraiment rares
      const r = d[j], g = d[j + 1], b = d[j + 2], cr = 0.5 * r - 0.419 * g - 0.081 * b, cb = -0.169 * r - 0.331 * g + 0.5 * b;
      if (cr > 8 && cr < 48 && cb < 4 && cb > -42 && r > 70) s0 += 0.35;   // peau
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) s0 += Math.min(0.25, Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - w] - L[i + w]) / 400);
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.5) * 2;
      sal[i] = s0 * (1 - 0.25 * Math.min(1, dx * dx + dy * dy));
    }
    edBoxBlur(sal, w, h, Math.max(1, Math.round(w / 60)), tmp);
    edBoxBlur(sal, w, h, Math.max(1, Math.round(w / 60)), tmp);
    let pk = 0;
    for (let i = 1; i < n; i++) if (sal[i] > sal[pk]) pk = i;
    if (!(sal[pk] > 0)) return null;
    // tache connexe autour du maximum
    // seuil relatif au fond qui entoure le maximum (le sujet doit ressortir de son voisinage)
    const px = pk % w, py = (pk / w) | 0, R = Math.max(6, Math.round(w / 7)), ring = [];
    for (let y = Math.max(0, py - R); y < Math.min(h, py + R); y += 2) for (let x = Math.max(0, px - R); x < Math.min(w, px + R); x += 2) ring.push(sal[y * w + x]);
    ring.sort((a, b) => a - b);
    const bg = ring[Math.floor(ring.length * 0.5)] || 0;
    const thr = Math.max(sal[pk] * 0.2, bg + (sal[pk] - bg) * 0.22), seen = new Uint8Array(n), stack = [pk];
    seen[pk] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0, sw = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0, v = sal[i];
      sx += x * (v - bg); sy += y * (v - bg); sw += v - bg;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const q of [i - 1, i + 1, i - w, i + w]) {
        if (q < 0 || q >= n || seen[q] || sal[q] < thr) continue;
        if ((q === i - 1 && x === 0) || (q === i + 1 && x === w - 1)) continue;
        seen[q] = 1; stack.push(q);
      }
    }
    return { cx: (sx / sw + 0.5) / w, cy: (sy / sw + 0.5) / h, x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h };
  },
  crop() {
    const e = Editor, sub = this.subject();
    if (!sub) return false;
    const g = e.geometry(true);
    const toGeo = (tx, ty) => { const [ox, oy] = e.texToOut(g, tx, ty); return [g.bbox.cx + (ox - 0.5) * g.bbox.w, g.bbox.cy + (oy - 0.5) * g.bbox.h]; };
    const [cx, cy] = toGeo(sub.cx, sub.cy);
    const corners = [toGeo(sub.x0, sub.y0), toGeo(sub.x1, sub.y1)];
    const sw = Math.abs(corners[1][0] - corners[0][0]), sh = Math.abs(corners[1][1] - corners[0][1]);
    const r = e.ratioValue(g.a);
    let h = Math.max(sh * 1.6, (sw * 1.6) / r, g.crop.h * 0.4);
    h = Math.min(h, g.crop.h);
    // cadre centre sur le sujet ; s'il deborde, on le glisse juste ce qu'il faut vers l'interieur
    const at = (t) => ({ cx: cx + (g.crop.cx - cx) * t, cy: cy + (g.crop.cy - cy) * t, w: h * r, h });
    let rect = at(0);
    if (!rectInside(g.quad, rect)) {
      if (!rectInside(g.quad, at(1))) return false;
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (rectInside(g.quad, at(m))) hi = m; else lo = m; }
      rect = at(hi);
    }
    e.st.crop = rect;
    return true;
  },
};

function edBoxBlur(src, w, h, r, tmp) {
  if (r < 1) return src;
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w; let acc = src[o] * (r + 1);
    for (let x = 1; x <= r; x++) acc += src[o + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = acc / d; acc += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)]; }
  }
  for (let x = 0; x < w; x++) {
    let acc = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) acc += tmp[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) { src[y * w + x] = acc / d; acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x]; }
  }
  return src;
}

// ================================================================ superposition (cadre, points, pinceau, texte)
const ED_FONTS = ["Segoe UI", "Arial", "Arial Black", "Georgia", "Times New Roman", "Impact", "Trebuchet MS", "Verdana", "Courier New",
  "Comic Sans MS", "Segoe Script", "Lucida Handwriting", "Gabriola", "Palatino Linotype", "Consolas"];

const EdOverlay = {
  drag: null, cursor: null, stroke: null, selText: null, selPoint: -1,
  draw(e, g, cropTool) {
    const c = e.ov, x = c.getContext("2d"), W = c.width, H = c.height;
    x.clearRect(0, 0, W, H);
    if (e.comparing) return;
    const id = e.tool && e.tool.id;
    if (!cropTool) { this.drawFrame(x, W, H, e.st.frame); this.drawTexts(x, W, H, e.st.texts, id === "text" ? this.selText : null); }
    const dpr = W / e.dispW;
    if (cropTool) {
      const r = e.st.crop && rectInside(g.quad, e.st.crop) ? e.st.crop : g.crop;
      const p0 = this.geoToPx(g, r.cx - r.w / 2, r.cy - r.h / 2, W, H), p1 = this.geoToPx(g, r.cx + r.w / 2, r.cy + r.h / 2, W, H);
      x.fillStyle = "rgba(0,0,0,.55)";
      x.beginPath(); x.rect(0, 0, W, H); x.rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); x.fill("evenodd");
      x.strokeStyle = "#fff"; x.lineWidth = 1.5 * dpr; x.strokeRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
      x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = dpr;
      for (const f of [1 / 3, 2 / 3]) {
        x.beginPath(); x.moveTo(p0[0] + (p1[0] - p0[0]) * f, p0[1]); x.lineTo(p0[0] + (p1[0] - p0[0]) * f, p1[1]); x.stroke();
        x.beginPath(); x.moveTo(p0[0], p0[1] + (p1[1] - p0[1]) * f); x.lineTo(p1[0], p0[1] + (p1[1] - p0[1]) * f); x.stroke();
      }
      x.fillStyle = "#fff";
      for (const [hx, hy] of this.cropHandles(p0, p1)) x.fillRect(hx - 5 * dpr, hy - 5 * dpr, 10 * dpr, 10 * dpr);
    }
    if (id === "selective") {
      e.st.selective.forEach((p, i) => {
        const [ox, oy] = e.texToOut(g, p.x, p.y), px = ox * W, py = oy * H;
        if (i === this.selPoint) {
          x.strokeStyle = "rgba(255,255,255,.6)"; x.setLineDash([6 * dpr, 6 * dpr]); x.lineWidth = dpr;
          x.beginPath(); x.arc(px, py, p.r * 2 * H / g.cropS[1], 0, 7); x.stroke(); x.setLineDash([]);
        }
        x.fillStyle = i === this.selPoint ? getComputedStyle(document.documentElement).getPropertyValue("--accent") : "rgba(255,255,255,.9)";
        x.strokeStyle = "#000"; x.lineWidth = 2 * dpr;
        x.beginPath(); x.arc(px, py, 11 * dpr, 0, 7); x.fill(); x.stroke();
        x.fillStyle = "#111"; x.font = `bold ${11 * dpr}px Segoe UI`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("L", px, py + dpr);
      });
    }
    if ((id === "focus" && e.st.focus.mode !== "off") || id === "vignette") {
      const f = id === "focus" ? e.st.focus : e.st.vignette;
      const px = f.x * W, py = f.y * H;
      x.strokeStyle = "rgba(255,255,255,.8)"; x.lineWidth = 1.5 * dpr;
      if (id === "focus" && f.mode === "linear") {
        const a = f.angle, L = Math.hypot(W, H);
        for (const off of [-f.size, f.size]) {
          const nx = -Math.sin(a) * off * H, ny = Math.cos(a) * off * H;
          x.beginPath(); x.moveTo(px + nx - Math.cos(a) * L, py + ny - Math.sin(a) * L); x.lineTo(px + nx + Math.cos(a) * L, py + ny + Math.sin(a) * L); x.stroke();
        }
      } else if (id === "focus") {
        x.beginPath(); x.arc(px, py, f.size * H, 0, 7); x.stroke();
        x.setLineDash([5 * dpr, 5 * dpr]); x.beginPath(); x.arc(px, py, (f.size + f.feather) * H, 0, 7); x.stroke(); x.setLineDash([]);
      }
      x.fillStyle = "#fff"; x.beginPath(); x.arc(px, py, 7 * dpr, 0, 7); x.fill();
    }
    if ((id === "brush" || id === "heal") && this.cursor) {
      const rpx = (id === "heal" ? EdTools.healSize : EdTools.brushSize) * dpr;
      x.strokeStyle = "rgba(255,255,255,.9)"; x.lineWidth = dpr;
      x.beginPath(); x.arc(this.cursor[0] * W, this.cursor[1] * H, rpx, 0, 7); x.stroke();
    }
    if (id === "brush" && EdTools.showMask) this.drawMask(e, g, x, W, H);
    if (id === "heal" && this.stroke) {
      x.fillStyle = "rgba(255,40,80,.45)";
      for (const [ox, oy, r] of this.stroke) { x.beginPath(); x.arc(ox * W, oy * H, r * dpr, 0, 7); x.fill(); }
    }
  },
  drawMask(e, g, x, W, H) {
    const step = Math.max(4, Math.round(W / 160)), ch = EdTools.brushChannel;
    for (let py = 0; py < H; py += step) for (let px = 0; px < W; px += step) {
      const [tx, ty] = e.outToTex(g, (px + step / 2) / W, (py + step / 2) / H);
      if (tx < 0 || ty < 0 || tx > 1 || ty > 1) continue;
      const mi = (Math.min(e.maskH - 1, Math.floor(ty * e.maskH)) * e.maskW + Math.min(e.maskW - 1, Math.floor(tx * e.maskW))) * 4 + ch;
      const v = (e.mask.data[mi] - 128) / 127;
      if (Math.abs(v) < 0.04) continue;
      x.fillStyle = v > 0 ? `rgba(255,80,80,${Math.abs(v) * 0.6})` : `rgba(80,140,255,${Math.abs(v) * 0.6})`;
      x.fillRect(px, py, step, step);
    }
  },
  geoToPx(g, gx, gy, W, H) { return [((gx - g.cropC[0]) / g.cropS[0] + 0.5) * W, ((gy - g.cropC[1]) / g.cropS[1] + 0.5) * H]; },
  pxToGeo(g, px, py, W, H) { return [g.cropC[0] + (px / W - 0.5) * g.cropS[0], g.cropC[1] + (py / H - 0.5) * g.cropS[1]]; },
  cropHandles(p0, p1) {
    const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
    return [[p0[0], p0[1]], [mx, p0[1]], [p1[0], p0[1]], [p1[0], my], [p1[0], p1[1]], [mx, p1[1]], [p0[0], p1[1]], [p0[0], my]];
  },

  // ---------- texte et cadres (aussi utilises a l'export, en pleine resolution) ----------
  textBox(x, W, H, t) {
    const size = t.size * H;
    x.font = `${t.italic ? "italic " : ""}${t.bold ? "bold " : ""}${size}px "${t.font}"`;
    const lines = String(t.text || " ").split("\n"), lh = size * 1.18;
    const w = Math.max(...lines.map((l) => x.measureText(l).width)), h = lh * lines.length;
    return { lines, lh, w, h, size };
  },
  drawTexts(x, W, H, texts, sel) {
    for (const t of texts) {
      const b = this.textBox(x, W, H, t);
      x.save();
      x.translate(t.x * W, t.y * H);
      x.rotate((t.angle || 0) * Math.PI / 180);
      x.globalAlpha = t.opacity ?? 1;
      const ax = t.align === "left" ? 0 : t.align === "right" ? -b.w : -b.w / 2;
      if (t.bg) {
        const pad = b.size * 0.3;
        x.fillStyle = t.bgColor || "rgba(0,0,0,.5)";
        x.beginPath(); x.roundRect(ax - pad, -b.h / 2 - pad * 0.6, b.w + 2 * pad, b.h + 1.2 * pad, pad * 0.6); x.fill();
      }
      x.textAlign = t.align || "center"; x.textBaseline = "middle";
      const tx = t.align === "left" ? 0 : t.align === "right" ? 0 : 0;
      b.lines.forEach((l, i) => {
        const y = -b.h / 2 + b.lh * (i + 0.5);
        if (t.shadow) { x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = b.size * 0.25; x.shadowOffsetY = b.size * 0.06; }
        if (t.outline) { x.lineWidth = Math.max(1, b.size * 0.08); x.strokeStyle = t.outlineColor || "#000"; x.lineJoin = "round"; x.strokeText(l, tx, y); }
        x.fillStyle = t.color; x.fillText(l, tx, y);
        x.shadowColor = "transparent";
      });
      if (sel === t.id) { x.strokeStyle = "rgba(255,255,255,.9)"; x.setLineDash([6, 4]); x.lineWidth = Math.max(1, H / 500); x.strokeRect(ax - 8, -b.h / 2 - 6, b.w + 16, b.h + 12); x.setLineDash([]); }
      x.restore();
    }
  },
  drawFrame(x, W, H, f) {
    if (!f || f.style === "none") return;
    const m = Math.min(W, H), s = f.size * m;
    x.save();
    x.fillStyle = f.color;
    if (f.style === "simple" || f.style === "polaroid") {
      const bottom = f.style === "polaroid" ? s * 3.5 : s;
      x.beginPath(); x.rect(0, 0, W, H); x.rect(s, s, W - 2 * s, H - s - bottom); x.fill("evenodd");
    } else if (f.style === "arrondi") {
      x.beginPath(); x.rect(0, 0, W, H); x.roundRect(s, s, W - 2 * s, H - 2 * s, s * 2.5); x.fill("evenodd");
    } else if (f.style === "fin") {
      x.strokeStyle = f.color; x.lineWidth = Math.max(1, s * 0.25); x.strokeRect(s * 1.2, s * 1.2, W - 2.4 * s, H - 2.4 * s);
    } else if (f.style === "double") {
      x.strokeStyle = f.color; x.lineWidth = Math.max(1, s * 0.35); x.strokeRect(s * 0.8, s * 0.8, W - 1.6 * s, H - 1.6 * s);
      x.lineWidth = Math.max(1, s * 0.12); x.strokeRect(s * 1.6, s * 1.6, W - 3.2 * s, H - 3.2 * s);
    } else if (f.style === "film") {
      x.fillStyle = "#0b0b0b";
      x.beginPath(); x.rect(0, 0, W, H); x.rect(s * 0.6, s * 2.2, W - 1.2 * s, H - 4.4 * s); x.fill("evenodd");
      x.fillStyle = f.color;
      const hw = s * 0.9, hh = s * 0.6, gap = s * 1.6;
      for (let px = gap / 2; px < W - hw; px += gap) { x.fillRect(px, s * 0.8, hw, hh); x.fillRect(px, H - s * 0.8 - hh, hw, hh); }
    } else if (f.style === "ombre") {
      const g = x.createLinearGradient(0, 0, 0, s * 3);
      x.shadowColor = "rgba(0,0,0,.7)"; x.shadowBlur = s * 2;
      x.strokeStyle = "rgba(0,0,0,.35)"; x.lineWidth = s * 2; x.strokeRect(-s, -s, W + 2 * s, H + 2 * s);
      void g;
    }
    x.restore();
  },
  hitText(e, ox, oy) {
    const x = e.ov.getContext("2d"), W = e.ov.width, H = e.ov.height;
    for (let i = e.st.texts.length - 1; i >= 0; i--) {
      const t = e.st.texts[i], b = this.textBox(x, W, H, t);
      const dx = ox * W - t.x * W, dy = oy * H - t.y * H, a = -(t.angle || 0) * Math.PI / 180;
      const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
      const ax = t.align === "left" ? 0 : t.align === "right" ? -b.w : -b.w / 2;
      if (rx >= ax - 10 && rx <= ax + b.w + 10 && Math.abs(ry) <= b.h / 2 + 10) return t;
    }
    return null;
  },

  // ---------- interactions ----------
  bind(e) {
    const ov = e.ov;
    const pos = (ev) => { const r = ov.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
    ov.addEventListener("pointerdown", (ev) => {
      if (!e.base || !e.tool) return;
      ov.setPointerCapture(ev.pointerId);
      const [ox, oy] = pos(ev), g = e.lastG, id = e.tool.id;
      if (id === "crop") {
        const W = ov.width, H = ov.height, px = ox * W, py = oy * H;
        const r = e.st.crop && rectInside(g.quad, e.st.crop) ? e.st.crop : g.crop;
        const p0 = this.geoToPx(g, r.cx - r.w / 2, r.cy - r.h / 2, W, H), p1 = this.geoToPx(g, r.cx + r.w / 2, r.cy + r.h / 2, W, H);
        const hs = this.cropHandles(p0, p1), tol = 18 * W / e.dispW;
        const hi = hs.findIndex(([hx, hy]) => Math.abs(hx - px) < tol && Math.abs(hy - py) < tol);
        const inside = px > p0[0] && px < p1[0] && py > p0[1] && py < p1[1];
        if (hi >= 0 || inside) this.drag = { kind: "crop", handle: hi, start: this.pxToGeo(g, px, py, W, H), rect: Object.assign({}, r) };
      } else if (id === "selective") {
        const W = ov.width, H = ov.height;
        const hit = e.st.selective.findIndex((p) => { const [qx, qy] = e.texToOut(g, p.x, p.y); return Math.hypot((qx - ox) * W, (qy - oy) * H) < 16 * W / e.dispW; });
        if (hit >= 0) { this.selPoint = hit; this.drag = { kind: "point", i: hit }; }
        else if (EdTools.addingPoint) {
          const [tx, ty] = e.outToTex(g, ox, oy);
          if (tx >= 0 && ty >= 0 && tx <= 1 && ty <= 1) {
            e.st.selective.push({ x: tx, y: ty, r: 0.12, bright: 0, contrast: 0, sat: 0, struct: 0 });
            this.selPoint = e.st.selective.length - 1;
            EdTools.addingPoint = false;
            e.commit();
          }
        }
        EdTools.open("selective", true);
      } else if (id === "brush") {
        this.drag = { kind: "brush" }; EdTools.paint(ox, oy);
      } else if (id === "heal") {
        this.stroke = []; this.drag = { kind: "heal" }; this.addHeal(e, ox, oy);
      } else if (id === "focus" || id === "vignette") {
        this.drag = { kind: "center", target: id === "focus" ? e.st.focus : e.st.vignette };
        this.drag.target.x = ox; this.drag.target.y = oy;
      } else if (id === "text") {
        const t = this.hitText(e, ox, oy);
        if (t) { this.selText = t.id; this.drag = { kind: "text", t, dx: t.x - ox, dy: t.y - oy }; EdTools.open("text", true); }
      } else if (id === "wb" && EdTools.pipette) {
        const [tx, ty] = e.outToTex(g, ox, oy);
        if (tx >= 0 && ty >= 0 && tx <= 1 && ty <= 1) { EdAuto.pipette(tx, ty); EdTools.pipette = false; e.commit(); EdTools.open("wb", true); }
      }
      e.requestRender();
    });
    ov.addEventListener("pointermove", (ev) => {
      if (!e.base || !e.tool) return;
      const [ox, oy] = pos(ev), g = e.lastG;
      this.cursor = [ox, oy];
      const d = this.drag;
      if (d && d.kind === "crop") this.moveCrop(e, g, d, ox, oy);
      else if (d && d.kind === "point") { const [tx, ty] = e.outToTex(g, ox, oy); Object.assign(e.st.selective[d.i], { x: Math.min(1, Math.max(0, tx)), y: Math.min(1, Math.max(0, ty)) }); }
      else if (d && d.kind === "brush") EdTools.paint(ox, oy);
      else if (d && d.kind === "heal") this.addHeal(e, ox, oy);
      else if (d && d.kind === "center") { d.target.x = ox; d.target.y = oy; }
      else if (d && d.kind === "text") { d.t.x = ox + d.dx; d.t.y = oy + d.dy; }
      if (d || e.tool.id === "brush" || e.tool.id === "heal") e.requestRender();
    });
    const up = () => {
      const d = this.drag;
      this.drag = null;
      if (!d) return;
      if (d.kind === "heal") EdTools.runHeal(this.stroke);
      else if (d.kind === "brush") { e.maskVersion++; e.commit(); }
      else e.commit();
      e.requestRender();
    };
    ov.addEventListener("pointerup", up);
    ov.addEventListener("pointercancel", up);
    ov.addEventListener("pointerleave", () => { this.cursor = null; e.requestRender(); });
  },
  addHeal(e, ox, oy) { this.stroke.push([ox, oy, EdTools.healSize]); },
  moveCrop(e, g, d, ox, oy) {
    const W = e.ov.width, H = e.ov.height;
    const [gx, gy] = this.pxToGeo(g, ox * W, oy * H, W, H);
    const dx = gx - d.start[0], dy = gy - d.start[1], r0 = d.rect;
    let x0 = r0.cx - r0.w / 2, x1 = r0.cx + r0.w / 2, y0 = r0.cy - r0.h / 2, y1 = r0.cy + r0.h / 2;
    const hnd = d.handle;
    if (hnd < 0) { x0 += dx; x1 += dx; y0 += dy; y1 += dy; }
    else {
      if ([0, 6, 7].includes(hnd)) x0 += dx; if ([2, 3, 4].includes(hnd)) x1 += dx;
      if ([0, 1, 2].includes(hnd)) y0 += dy; if ([4, 5, 6].includes(hnd)) y1 += dy;
      const minS = 0.04;
      if (x1 - x0 < minS) { if ([0, 6, 7].includes(hnd)) x0 = x1 - minS; else x1 = x0 + minS; }
      if (y1 - y0 < minS) { if ([0, 1, 2].includes(hnd)) y0 = y1 - minS; else y1 = y0 + minS; }
      if (e.st.ratio !== "free") {   // garde les proportions
        const R = e.ratioValue(g.a);
        let w = x1 - x0, h = y1 - y0;
        if ([1, 5].includes(hnd)) w = h * R; else if ([3, 7].includes(hnd)) h = w / R; else { if (w / h > R) w = h * R; else h = w / R; }
        if ([0, 6, 7].includes(hnd)) x0 = x1 - w; else if ([1, 5].includes(hnd)) { const cx = (x0 + x1) / 2; x0 = cx - w / 2; x1 = cx + w / 2; } else x1 = x0 + w;
        if ([0, 1, 2].includes(hnd)) y0 = y1 - h; else if ([3, 7].includes(hnd)) { const cy = (y0 + y1) / 2; y0 = cy - h / 2; y1 = cy + h / 2; } else y1 = y0 + h;
      }
    }
    const want = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
    // reste dans l'image : on s'arrete au bord (recherche entre l'ancien et le nouveau cadre)
    if (rectInside(g.quad, want)) { e.st.crop = want; return; }
    let lo = 0, hi = 1;
    const mix = (t) => ({ cx: r0.cx + (want.cx - r0.cx) * t, cy: r0.cy + (want.cy - r0.cy) * t, w: r0.w + (want.w - r0.w) * t, h: r0.h + (want.h - r0.h) * t });
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (rectInside(g.quad, mix(m))) lo = m; else hi = m; }
    e.st.crop = mix(lo);
  },
};

// ================================================================ outils et panneaux
const ED_TOOLS = [
  ["adjust", "Réglages", "☀"], ["details", "Détails", "◈"], ["curves", "Courbes", "〰"], ["wb", "Balance des blancs", "🌡"], ["hsl", "Couleurs", "🎨"],
  ["crop", "Recadrer", "⛶"], ["rotate", "Rotation", "↻"], ["perspective", "Perspective", "⧉"], ["expand", "Agrandir", "⤢"],
  ["selective", "Sélectif", "◎"], ["brush", "Pinceau", "🖌"], ["heal", "Correction", "🩹"],
  ["focus", "Effet de focus", "◉"], ["vignette", "Vignettage", "◐"], ["portrait", "Portrait", "☺"],
  ["text", "Texte", "T"], ["frame", "Cadres", "▢"], ["looks", "Looks", "★"], ["double", "Double exposition", "⧓"],
];

const EdTools = {
  tab: "tools", brushSize: 40, brushChannel: 0, brushAmount: 0.5, showMask: false, healSize: 24, addingPoint: false, pipette: false,

  renderGrid() {
    const g = $("#edGrid");
    const list = this.tab === "tools" ? ED_TOOLS : Object.entries(ED_FILTERS).map(([k, f]) => ["f:" + k, f.label, f.icon]);
    g.innerHTML = list.map(([id, label, icon]) => {
      const on = id.startsWith("f:") ? !!Editor.st.filters[id.slice(2)] : false;
      return `<button class="ed-tile${on ? " on" : ""}" data-id="${id}"><span class="ic">${icon}</span><span>${esc(label)}</span></button>`;
    }).join("");
    $$(".ed-tile", g).forEach((b) => (b.onclick = () => this.open(b.dataset.id)));
  },

  slider(box, label, min, max, step, get, set, opts = {}) {
    const d = document.createElement("div");
    d.className = "slider";
    d.innerHTML = `<div class="top"><span>${esc(label)}</span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}">`;
    const inp = $("input", d), v = $(".v", d);
    const fmt = opts.fmt || ((x) => (Math.abs(max) <= 2 ? Math.round(x * 100) : Math.round(x)));
    const show = () => (v.textContent = (inp.value > 0 && min < 0 ? "+" : "") + fmt(+inp.value));
    inp.value = get(); show();
    inp.oninput = () => { set(+inp.value); show(); Editor.requestRender(); };
    inp.onchange = () => Editor.commit();
    inp.ondblclick = () => { inp.value = opts.def ?? 0; inp.oninput(); Editor.commit(); };
    box.appendChild(d);
    return inp;
  },
  buttons(box, items) {
    const r = document.createElement("div");
    r.className = "row wrap";
    for (const [label, fn, cls] of items) { const b = document.createElement("button"); b.className = "small " + (cls || ""); b.textContent = label; b.onclick = fn; r.appendChild(b); }
    box.appendChild(r);
    return r;
  },
  chips(box, items, current, fn) {
    const r = document.createElement("div");
    r.className = "seg small wrap ed-chips";
    for (const [v, label] of items) { const b = document.createElement("button"); b.textContent = label; if (v === current) b.classList.add("on"); b.onclick = () => fn(v); r.appendChild(b); }
    box.appendChild(r);
  },
  note(box, text) { const p = document.createElement("p"); p.className = "muted small"; p.textContent = text; box.appendChild(p); },

  open(id, keep = false) {
    if (!Editor.base) { toast("Ouvre d'abord une photo."); return; }
    if (!keep) { this.addingPoint = false; this.pipette = false; EdOverlay.selPoint = -1; }
    Editor.tool = { id };
    $("#edGrid").classList.add("hidden");
    $("#edPanel").classList.remove("hidden");
    const body = $("#edPBody");
    body.innerHTML = "";
    const st = Editor.st;
    const label = id.startsWith("f:") ? ED_FILTERS[id.slice(2)].label : (ED_TOOLS.find((t) => t[0] === id) || [0, id])[1];
    $("#edPTitle").textContent = label;
    Editor.ov.style.cursor = ["brush", "heal"].includes(id) ? "none" : ["crop", "selective", "focus", "vignette", "text", "wb"].includes(id) ? "crosshair" : "default";
    if (id.startsWith("f:")) this.filterPanel(body, id.slice(2));
    else (this.panels[id] || (() => this.note(body, "Outil indisponible.")))(body, st);
    Editor.requestRender();
  },
  resetTool(id) {
    const d = edDefaultState(), st = Editor.st;
    const map = { adjust: () => (st.adj = d.adj), details: () => (st.details = d.details), curves: () => { st.curves = d.curves; Editor.curveDirty = true; },
      hsl: () => (st.hsl = d.hsl), crop: () => { st.crop = null; st.ratio = "orig"; st.ratioPortrait = null; },
      rotate: () => { st.straighten = 0; st.rot90 = 0; st.flipH = false; st.flipV = false; st.crop = null; },
      perspective: () => { st.perspV = 0; st.perspH = 0; st.crop = null; }, selective: () => (st.selective = []),
      brush: () => { Editor.resetMask(); st.maskUsed = false; }, focus: () => (st.focus = d.focus), vignette: () => (st.vignette = d.vignette),
      portrait: () => (st.portrait = d.portrait), text: () => (st.texts = []), frame: () => (st.frame = d.frame),
      looks: () => { st.lookLut = null; }, double: () => (st.dbl = d.dbl) };
    if (id.startsWith("f:")) {
      delete st.filters[id.slice(2)];
      Editor.commit(); Editor.closeTool(); EdTools.renderGrid(); Editor.requestRender();
      return;
    }
    if (map[id]) map[id]();
    Editor.commit();
    if (Editor.tool) this.open(Editor.tool.id, true); else this.renderGrid();
    Editor.requestRender();
  },

  filterPanel(body, k) {
    const f = ED_FILTERS[k], st = Editor.st;
    const p = st.filters[k] || (st.filters[k] = Object.assign({ style: 0 }, Object.fromEntries(f.controls.map((c) => [c[0], c[4]]))));
    if (f.seed && p.seed === undefined) p.seed = Math.random();
    if (f.styles) this.chips(body, f.styles.map((s, i) => [i, s]), p.style || 0, (v) => { p.style = v; Editor.commit(); this.open("f:" + k, true); Editor.requestRender(); });
    for (const [key, label, min, max, def] of f.controls) this.slider(body, label, min, max, (max - min) / 100, () => p[key], (v) => (p[key] = v), { def });
    if (f.seed) this.buttons(body, [["🎲 Varier", () => { p.seed = Math.random(); Editor.commit(); Editor.requestRender(); }]]);
    this.note(body, "Les filtres se combinent entre eux et avec les outils. « Réinitialiser » retire ce filtre.");
    Editor.commit();
  },

  // ---------- pinceau ----------
  paint(ox, oy) {
    const e = Editor, g = e.lastG, [tx, ty] = e.outToTex(g, ox, oy);
    const mw = e.maskW, mh = e.maskH, d = e.mask.data, ch = this.brushChannel;
    const rad = (this.brushSize / e.dispH) * g.cropS[1] * g.oh * (mw / e.baseW);   // rayon en pixels de masque
    const cx = tx * mw, cy = ty * mh, target = this.brushAmount === 0 ? 128 : 128 + this.brushAmount * 127;
    const r2 = rad * rad, x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(mw - 1, Math.ceil(cx + rad)), y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(mh - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dd = (x - cx) ** 2 + (y - cy) ** 2;
      if (dd > r2) continue;
      const f = (1 - dd / r2) ** 1.5 * 0.35, i = (y * mw + x) * 4 + ch;
      d[i] += (target - d[i]) * f;
    }
    e.st.maskUsed = true;
    e.gl.setMask(e.mask);
  },

  // ---------- correction (gomme intelligente) ----------
  inpaintWorker: null,
  runHeal(stroke) {
    const e = Editor, g = e.lastG;
    EdOverlay.stroke = null;
    if (!stroke || !stroke.length) return;
    const pxPerOut = (g.cropS[1] * g.oh) / e.dispH;   // pixels de base par pixel ecran (approx.)
    const pts = stroke.map(([ox, oy, r]) => { const [tx, ty] = e.outToTex(g, ox, oy); return [tx * e.baseW, ty * e.baseH, r * pxPerOut]; });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, rmax = 0;
    for (const [x, y, r] of pts) { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); rmax = Math.max(rmax, r); }
    const margin = Math.max(40, rmax * 2, Math.max(x1 - x0, y1 - y0) * 0.9);
    const bx = Math.max(0, Math.floor(x0 - margin)), by = Math.max(0, Math.floor(y0 - margin));
    const bw = Math.min(e.baseW, Math.ceil(x1 + margin)) - bx, bh = Math.min(e.baseH, Math.ceil(y1 + margin)) - by;
    if (bw < 8 || bh < 8) return;
    e.keepOriginal();
    const ctx = e.base.getContext("2d", { willReadFrequently: true });
    const before = ctx.getImageData(bx, by, bw, bh);
    const mask = new Uint8Array(bw * bh);
    // trace : cercles + segments entre les points
    const stamp = (x, y, r) => {
      const r2 = r * r;
      for (let yy = Math.max(0, Math.floor(y - r - by)); yy <= Math.min(bh - 1, Math.ceil(y + r - by)); yy++)
        for (let xx = Math.max(0, Math.floor(x - r - bx)); xx <= Math.min(bw - 1, Math.ceil(x + r - bx)); xx++)
          if ((xx + bx - x) ** 2 + (yy + by - y) ** 2 <= r2) mask[yy * bw + xx] = 1;
    };
    for (let i = 0; i < pts.length; i++) {
      stamp(...pts[i]);
      if (i) { const [ax, ay, ar] = pts[i - 1], [cx, cy] = pts[i], n = Math.ceil(Math.hypot(cx - ax, cy - ay) / Math.max(1, ar / 3)); for (let k = 1; k < n; k++) stamp(ax + (cx - ax) * k / n, ay + (cy - ay) * k / n, ar); }
    }
    e.busy("Correction en cours…");
    if (!this.inpaintWorker) this.inpaintWorker = new Worker("/web/inpaint-worker.js");
    this.inpaintWorker.onmessage = (ev) => {
      e.busy(null);
      if (ev.data.error) { toast("Correction impossible : " + ev.data.error); return; }
      const after = new ImageData(new Uint8ClampedArray(ev.data.rgba), bw, bh);
      const patch = { x: bx, y: by, before, after };
      e.healPatches = e.healPatches.slice(0, e.healCount);
      e.healPatches.push(patch);
      e.healCount++;
      e.putPatch(patch, after);
      e.commit();
      e.requestRender();
    };
    this.inpaintWorker.postMessage({ rgba: before.data, w: bw, h: bh, mask }, [mask.buffer]);
  },

  // ---------- agrandir ----------
  expand(pct, mode) {
    const e = Editor, W = e.baseW, H = e.baseH;
    const m = Math.round(Math.min(W, H) * pct);
    const NW = W + 2 * m, NH = H + 2 * m;
    if (NW > Math.min(e.gl.maxTex, 16384) || NH > Math.min(e.gl.maxTex, 16384)) { toast("Image trop grande pour l'agrandir davantage."); return; }
    e.keepOriginal();
    const old = e.base, oldMask = new ImageData(new Uint8ClampedArray(e.mask.data), e.maskW, e.maskH);
    const c = document.createElement("canvas");
    c.width = NW; c.height = NH;
    const x = c.getContext("2d", { willReadFrequently: true });
    const finish = () => {
      // le masque du pinceau et les points suivent l'agrandissement
      const k = Math.min(1, 1024 / Math.max(NW, NH)), mw = Math.round(NW * k), mh = Math.round(NH * k);
      const mc = new OffscreenCanvas(mw, mh), mx = mc.getContext("2d");
      mx.fillStyle = "rgb(128,128,128)"; mx.fillRect(0, 0, mw, mh);
      const tmp = new OffscreenCanvas(e.maskW, e.maskH); tmp.getContext("2d").putImageData(oldMask, 0, 0);
      mx.drawImage(tmp, m * k, m * k, W * k, H * k);
      const newMask = mx.getImageData(0, 0, mw, mh);
      const patch = { kind: "replace", before: { canvas: old, mask: oldMask }, after: { canvas: c, mask: newMask } };
      e.healPatches = e.healPatches.slice(0, e.healCount);
      e.healPatches.push(patch); e.healCount++;
      e.st.selective.forEach((p) => { p.x = (p.x * W + m) / NW; p.y = (p.y * H + m) / NH; });
      e.st.crop = null;
      e.putPatch(patch, patch.after);
      e.commit(); e.requestRender(); e.busy(null);
    };
    if (mode === "white" || mode === "black") { x.fillStyle = mode === "white" ? "#fff" : "#000"; x.fillRect(0, 0, NW, NH); x.drawImage(old, m, m); finish(); return; }
    // flou : bords prolonges et flous ; intelligent : remplissage a partir du reste de l'image
    x.filter = "blur(" + Math.max(8, m / 3) + "px)";
    x.drawImage(old, 0, 0, NW, NH);
    x.filter = "none";
    x.drawImage(old, m, m);
    if (mode === "blur") { finish(); return; }
    e.busy("Agrandissement intelligent…");
    // on travaille sur une version reduite pour la vitesse, puis on remet a l'echelle
    const k = Math.min(1, 900 / Math.max(NW, NH)), sw = Math.round(NW * k), sh = Math.round(NH * k);
    const sc = new OffscreenCanvas(sw, sh), sx = sc.getContext("2d", { willReadFrequently: true });
    sx.drawImage(c, 0, 0, sw, sh);
    const img = sx.getImageData(0, 0, sw, sh), mask = new Uint8Array(sw * sh), mm = m * k;
    for (let y = 0; y < sh; y++) for (let xx = 0; xx < sw; xx++) {
      if (xx < mm || xx >= sw - mm || y < mm || y >= sh - mm) mask[y * sw + xx] = 1;
    }
    if (!this.inpaintWorker) this.inpaintWorker = new Worker("/web/inpaint-worker.js");
    this.inpaintWorker.onmessage = (ev) => {
      if (ev.data.error) { e.busy(null); toast("Agrandissement impossible : " + ev.data.error); return; }
      sx.putImageData(new ImageData(new Uint8ClampedArray(ev.data.rgba), sw, sh), 0, 0);
      x.imageSmoothingQuality = "high";
      x.drawImage(sc, 0, 0, NW, NH);
      x.drawImage(old, m, m);
      finish();
    };
    this.inpaintWorker.postMessage({ rgba: img.data, w: sw, h: sh, mask, maxSide: 900 }, [mask.buffer]);
  },
};

// ---------- panneaux des outils ----------
EdTools.panels = {
  adjust(b, st) {
    EdTools.buttons(b, [["✨ Auto", () => { EdAuto.adjust(); Editor.commit(); EdTools.open("adjust", true); Editor.requestRender(); }, "primary"]]);
    for (const [k, l, mn, mx] of ED_SLIDERS.adjust) EdTools.slider(b, l, mn, mx, (mx - mn) / 200, () => st.adj[k], (v) => (st.adj[k] = v));
    EdTools.note(b, "Double-clic sur un curseur : remise à zéro. L'ISO ne se change pas après la prise de vue : « Exposition » donne le même effet sur la luminosité.");
  },
  details(b, st) {
    for (const [k, l, mn, mx] of ED_SLIDERS.details) EdTools.slider(b, l, mn, mx, (mx - mn) / 200, () => st.details[k], (v) => (st.details[k] = v));
    EdTools.note(b, "Structure : renforce (ou adoucit) les détails et textures. Netteté : précision des contours.");
  },
  curves(b, st) {
    let ch = EdTools.curveCh || "rgb";
    EdTools.chips(b, [["rgb", "RVB"], ["r", "Rouge"], ["g", "Vert"], ["b", "Bleu"]], ch, (v) => { EdTools.curveCh = v; EdTools.open("curves", true); });
    const cv = document.createElement("canvas");
    cv.width = 520; cv.height = 520; cv.className = "ed-curve";
    b.appendChild(cv);
    const hist = new Float32Array(64);
    { const { d } = EdAuto.small(200); for (let i = 0; i < d.length; i += 4) hist[Math.min(63, (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) >> 2)]++; }
    const hmax = Math.max(...hist);
    const pts = () => st.curves[ch];
    const draw = () => {
      const x = cv.getContext("2d"), S = cv.width;
      x.clearRect(0, 0, S, S);
      x.fillStyle = "rgba(255,255,255,.06)";
      for (let i = 0; i < 64; i++) { const h = Math.sqrt(hist[i] / hmax) * S * 0.9; x.fillRect(i * S / 64, S - h, S / 64, h); }
      x.strokeStyle = "rgba(255,255,255,.12)"; x.lineWidth = 1;
      for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(i * S / 4, 0); x.lineTo(i * S / 4, S); x.moveTo(0, i * S / 4); x.lineTo(S, i * S / 4); x.stroke(); }
      x.strokeStyle = { rgb: "#fff", r: "#ff5a5a", g: "#4fd16b", b: "#4f8bff" }[ch]; x.lineWidth = 3;
      x.beginPath();
      for (let i = 0; i <= 128; i++) { const v = EdCurves.eval(pts(), i / 128); i ? x.lineTo(i / 128 * S, S - v * S) : x.moveTo(0, S - v * S); }
      x.stroke();
      x.fillStyle = "#fff";
      for (const [px, py] of pts()) { x.beginPath(); x.arc(px * S, S - py * S, 9, 0, 7); x.fill(); }
    };
    let dragI = -1;
    const at = (ev) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (ev.clientY - r.top) / r.height))]; };
    cv.onpointerdown = (ev) => {
      cv.setPointerCapture(ev.pointerId);
      const [x, y] = at(ev), P = pts();
      dragI = P.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 0.05);
      if (dragI < 0) { P.push([x, y]); P.sort((a, c) => a[0] - c[0]); dragI = P.findIndex((p) => p[0] === x && p[1] === y); }
      Editor.curveDirty = true; draw(); Editor.requestRender();
    };
    cv.onpointermove = (ev) => {
      if (dragI < 0) return;
      const P = pts(); let [x, y] = at(ev);
      const lo = dragI > 0 ? P[dragI - 1][0] + 0.01 : 0, hi = dragI < P.length - 1 ? P[dragI + 1][0] - 0.01 : 1;
      if (dragI === 0) x = Math.min(x, hi); else if (dragI === P.length - 1) x = Math.max(x, lo); else x = Math.min(hi, Math.max(lo, x));
      P[dragI] = [x, y]; Editor.curveDirty = true; draw(); Editor.requestRender();
    };
    cv.onpointerup = () => { if (dragI >= 0) Editor.commit(); dragI = -1; };
    cv.ondblclick = (ev) => {
      const [x, y] = at(ev), P = pts(), i = P.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 0.05);
      if (i > 0 && i < P.length - 1) { P.splice(i, 1); Editor.curveDirty = true; Editor.commit(); draw(); Editor.requestRender(); }
    };
    draw();
    const sel = document.createElement("select");
    sel.innerHTML = '<option value="">Courbes prédéfinies…</option>' + Object.keys(EdCurves.PRESETS).map((k) => `<option>${esc(k)}</option>`).join("");
    sel.onchange = () => { if (!sel.value) return; st.curves[ch] = EdCurves.PRESETS[sel.value].map((p) => p.slice()); Editor.curveDirty = true; Editor.commit(); draw(); Editor.requestRender(); };
    b.appendChild(sel);
    EdTools.note(b, "Clic : ajouter un point. Glisser : déplacer. Double-clic sur un point : le retirer.");
  },
  wb(b, st) {
    EdTools.buttons(b, [["✨ Auto", () => { EdAuto.autoWB(); Editor.commit(); EdTools.open("wb", true); Editor.requestRender(); }, "primary"],
      [EdTools.pipette ? "Clique sur un gris ou un blanc…" : "💧 Pipette", () => { EdTools.pipette = true; EdTools.open("wb", true); }]]);
    EdTools.slider(b, "Température", -1, 1, 0.01, () => st.adj.warmth, (v) => (st.adj.warmth = v));
    EdTools.slider(b, "Teinte (vert ↔ magenta)", -1, 1, 0.01, () => st.adj.tint, (v) => (st.adj.tint = v));
    EdTools.note(b, "Pipette : clique sur une zone qui devrait être grise ou blanche (mur, papier, nuage).");
  },
  hsl(b, st) {
    const band = EdTools.hslBand || "red";
    EdTools.chips(b, HSL_BANDS.map((x) => [x.k, x.label]), band, (v) => { EdTools.hslBand = v; EdTools.open("hsl", true); });
    $$(".ed-chips button", b).forEach((btn, i) => (btn.style.boxShadow = `inset 0 -3px 0 ${HSL_BANDS[i].c}`));
    const v = st.hsl[band];
    EdTools.slider(b, "Teinte", -1, 1, 0.01, () => v.h, (x) => (v.h = x));
    EdTools.slider(b, "Saturation", -1, 1, 0.01, () => v.s, (x) => (v.s = x));
    EdTools.slider(b, "Luminosité", -1, 1, 0.01, () => v.l, (x) => (v.l = x));
    EdTools.note(b, "Change une seule couleur : par exemple rendre le ciel plus bleu ou les feuilles moins jaunes.");
  },
  crop(b, st) {
    const R = [["free", "Libre"], ["orig", "Original"], ["square", "Carré"], ["din", "DIN (A4)"], ["3:2", "3:2"], ["4:3", "4:3"], ["5:4", "5:4"], ["16:9", "16:9"]];
    EdTools.chips(b, R, st.ratio, (v) => { st.ratio = v; st.crop = null; Editor.commit(); EdTools.open("crop", true); Editor.requestRender(); });
    EdTools.buttons(b, [
      ["⇄ Portrait / paysage", () => { const g = Editor.geometry(); st.ratioPortrait = !(st.ratioPortrait ?? (g.a < 1)); st.crop = null; Editor.commit(); Editor.requestRender(); }],
      ["🎯 Recadrage auto", () => { if (EdAuto.crop()) { Editor.commit(); Editor.requestRender(); toast("Sujet centré."); } else toast("Pas de sujet net détecté."); }, "primary"],
      ["Tout", () => { st.crop = null; Editor.commit(); Editor.requestRender(); }]]);
    EdTools.note(b, "Glisse le cadre ou ses poignées. « Recadrage auto » centre le sujet le plus visible (contraste, détails, peau).");
  },
  rotate(b, st) {
    EdTools.buttons(b, [["↺ 90°", () => { st.rot90 = (st.rot90 + 3) % 4; st.crop = null; Editor.commit(); Editor.requestRender(); }],
      ["↻ 90°", () => { st.rot90 = (st.rot90 + 1) % 4; st.crop = null; Editor.commit(); Editor.requestRender(); }],
      ["⇋ Miroir", () => { st.flipH = !st.flipH; Editor.commit(); Editor.requestRender(); }],
      ["⇵ Retourner", () => { st.flipV = !st.flipV; Editor.commit(); Editor.requestRender(); }]]);
    EdTools.buttons(b, [["📐 Redresser automatiquement", () => {
      const dev = EdAuto.straighten();
      if (dev === null) { toast("Pas assez de lignes droites pour redresser."); return; }
      st.straighten = -dev; st.crop = null; Editor.commit(); EdTools.open("rotate", true); Editor.requestRender();
      toast(dev ? `Redressée de ${(-dev).toFixed(2)}°` : "La photo est déjà droite.");
    }, "primary"]]);
    EdTools.slider(b, "Redresser", -45, 45, 0.05, () => st.straighten, (v) => { st.straighten = v; st.crop = null; }, { fmt: (x) => x.toFixed(1) + "°" });
    EdTools.note(b, "Le recadrage s'ajuste tout seul pour éviter les coins vides.");
  },
  perspective(b, st) {
    EdTools.slider(b, "Verticale", -1, 1, 0.01, () => st.perspV, (v) => { st.perspV = v; st.crop = null; });
    EdTools.slider(b, "Horizontale", -1, 1, 0.01, () => st.perspH, (v) => { st.perspH = v; st.crop = null; });
    EdTools.slider(b, "Rotation", -45, 45, 0.05, () => st.straighten, (v) => { st.straighten = v; st.crop = null; }, { fmt: (x) => x.toFixed(1) + "°" });
    EdTools.note(b, "Redresse les bâtiments qui « tombent » en arrière ou une façade prise de biais.");
  },
  expand(b) {
    let pct = 0.15, mode = "smart";
    EdTools.slider(b, "Ajouter autour", 0.02, 0.3, 0.01, () => pct, (v) => (pct = v), { fmt: (x) => Math.round(x * 100) + " %" });
    const sel = document.createElement("select");
    sel.innerHTML = '<option value="smart">Remplissage intelligent</option><option value="blur">Bords flous</option><option value="white">Blanc</option><option value="black">Noir</option>';
    sel.onchange = () => (mode = sel.value);
    b.appendChild(sel);
    EdTools.buttons(b, [["Agrandir l'image", () => EdTools.expand(pct, mode), "primary"]]);
    EdTools.note(b, "Remplissage intelligent : prolonge le décor à partir du reste de la photo (idéal pour un ciel, une mer, un mur).");
  },
  selective(b, st) {
    EdTools.buttons(b, [[EdTools.addingPoint ? "Clique sur la photo…" : "+ Ajouter un point", () => { EdTools.addingPoint = true; EdTools.open("selective", true); }, "primary"]]);
    const i = EdOverlay.selPoint, p = st.selective[i];
    if (!p) { EdTools.note(b, "Un point modifie seulement la zone autour de lui (couleurs proches comprises dans le rayon). Ajoute un point puis règle-le."); return; }
    EdTools.slider(b, "Rayon", 0.02, 0.5, 0.005, () => p.r, (v) => (p.r = v));
    EdTools.slider(b, "Luminosité", -1, 1, 0.01, () => p.bright, (v) => (p.bright = v));
    EdTools.slider(b, "Contraste", -1, 1, 0.01, () => p.contrast, (v) => (p.contrast = v));
    EdTools.slider(b, "Saturation", -1, 1, 0.01, () => p.sat, (v) => (p.sat = v));
    EdTools.slider(b, "Structure", -1, 1, 0.01, () => p.struct, (v) => (p.struct = v));
    EdTools.buttons(b, [["Supprimer ce point", () => { st.selective.splice(i, 1); EdOverlay.selPoint = -1; Editor.commit(); EdTools.open("selective", true); }, "danger"]]);
  },
  brush(b) {
    EdTools.chips(b, [[0, "Exposition"], [1, "Saturation"], [2, "Chaleur"], [3, "Structure"]], EdTools.brushChannel, (v) => { EdTools.brushChannel = v; EdTools.open("brush", true); });
    EdTools.slider(b, "Effet (− / +, 0 = gomme)", -1, 1, 0.05, () => EdTools.brushAmount, (v) => (EdTools.brushAmount = v), { fmt: (x) => Math.round(x * 100) });
    EdTools.slider(b, "Taille du pinceau", 5, 200, 1, () => EdTools.brushSize, (v) => (EdTools.brushSize = v), { fmt: (x) => Math.round(x) + " px" });
    const lbl = document.createElement("label");
    lbl.className = "switch";
    lbl.innerHTML = `<input type="checkbox" ${EdTools.showMask ? "checked" : ""}><span></span>Afficher les zones peintes`;
    $("input", lbl).onchange = (ev) => { EdTools.showMask = ev.target.checked; Editor.requestRender(); };
    b.appendChild(lbl);
    EdTools.note(b, "Peins sur la photo pour éclaircir, assombrir, saturer, réchauffer ou accentuer une zone. Effet à 0 = effacer le pinceau.");
  },
  heal(b) {
    EdTools.slider(b, "Taille", 4, 120, 1, () => EdTools.healSize, (v) => (EdTools.healSize = v), { fmt: (x) => Math.round(x) + " px" });
    EdTools.note(b, "Peins sur l'objet ou la personne à effacer : au relâchement, la zone est reconstruite avec le décor autour (remplissage intelligent, sans Internet). Marche très bien sur les fonds réguliers (ciel, herbe, mur, sable, fond uni). Annule avec ↶ si le résultat ne te plaît pas.");
  },
  focus(b, st) {
    const f = st.focus;
    EdTools.chips(b, [["off", "Désactivé"], ["radial", "Circulaire"], ["linear", "Linéaire"]], f.mode, (v) => { f.mode = v; Editor.commit(); EdTools.open("focus", true); Editor.requestRender(); });
    if (f.mode === "off") { EdTools.note(b, "Floute l'arrière-plan comme un objectif lumineux, en gardant net le sujet."); return; }
    EdTools.slider(b, "Flou", 0, 1, 0.01, () => f.blur, (v) => (f.blur = v));
    EdTools.slider(b, "Zone nette", 0.02, 0.8, 0.005, () => f.size, (v) => (f.size = v));
    EdTools.slider(b, "Transition", 0.01, 0.8, 0.005, () => f.feather, (v) => (f.feather = v));
    if (f.mode === "linear") EdTools.slider(b, "Angle", -90, 90, 1, () => f.angle * 180 / Math.PI, (v) => (f.angle = v * Math.PI / 180), { fmt: (x) => Math.round(x) + "°" });
    EdTools.slider(b, "Luminosité extérieure", -1, 1, 0.01, () => f.outBright, (v) => (f.outBright = v));
    EdTools.note(b, "Glisse sur la photo pour placer la zone nette.");
  },
  vignette(b, st) {
    const v = st.vignette;
    EdTools.slider(b, "Force (sombre ↔ clair)", -1, 1, 0.01, () => v.amount, (x) => (v.amount = x));
    EdTools.slider(b, "Taille du centre", 0, 1.5, 0.01, () => v.size, (x) => (v.size = x));
    EdTools.note(b, "Glisse sur la photo pour déplacer le centre.");
  },
  portrait(b, st) {
    EdTools.slider(b, "Lissage de la peau", 0, 1, 0.01, () => st.portrait.smooth, (v) => (st.portrait.smooth = v));
    EdTools.slider(b, "Éclat du visage", 0, 1, 0.01, () => st.portrait.glow, (v) => (st.portrait.glow = v));
    EdTools.note(b, "Agit sur les tons chair détectés automatiquement. Pour un endroit précis, utilise le Pinceau ou un point Sélectif.");
  },
  text(b, st) {
    EdTools.buttons(b, [["+ Ajouter un texte", () => {
      const t = { id: Date.now(), text: "Mon texte", font: "Segoe UI", size: 0.08, color: "#ffffff", x: 0.5, y: 0.5, align: "center", bold: true, italic: false, shadow: true, outline: false, outlineColor: "#000000", bg: false, bgColor: "rgba(0,0,0,0.5)", opacity: 1, angle: 0 };
      st.texts.push(t); EdOverlay.selText = t.id; Editor.commit(); EdTools.open("text", true);
    }, "primary"]]);
    const t = st.texts.find((x) => x.id === EdOverlay.selText) || st.texts[st.texts.length - 1];
    if (!t) { EdTools.note(b, "Ajoute un texte, puis glisse-le sur la photo pour le placer."); return; }
    EdOverlay.selText = t.id;
    const ta = document.createElement("textarea");
    ta.value = t.text; ta.rows = 2;
    ta.oninput = () => { t.text = ta.value; Editor.requestRender(); };
    ta.onchange = () => Editor.commit();
    b.appendChild(ta);
    const font = document.createElement("select");
    font.innerHTML = ED_FONTS.map((f) => `<option style="font-family:'${f}'" ${f === t.font ? "selected" : ""}>${f}</option>`).join("");
    font.onchange = () => { t.font = font.value; Editor.commit(); Editor.requestRender(); };
    b.appendChild(font);
    const row = document.createElement("div");
    row.className = "row wrap";
    row.innerHTML = `<input type="color" value="${t.color}" title="Couleur"><button class="small ${t.bold ? "on" : ""}" data-k="bold"><b>G</b></button><button class="small ${t.italic ? "on" : ""}" data-k="italic"><i>I</i></button>
      <button class="small ${t.outline ? "on" : ""}" data-k="outline">Contour</button><button class="small ${t.shadow ? "on" : ""}" data-k="shadow">Ombre</button><button class="small ${t.bg ? "on" : ""}" data-k="bg">Fond</button>`;
    $("input", row).oninput = (ev) => { t.color = ev.target.value; Editor.requestRender(); };
    $("input", row).onchange = () => Editor.commit();
    $$("button", row).forEach((btn) => (btn.onclick = () => { t[btn.dataset.k] = !t[btn.dataset.k]; Editor.commit(); EdTools.open("text", true); Editor.requestRender(); }));
    b.appendChild(row);
    EdTools.chips(b, [["left", "Gauche"], ["center", "Centre"], ["right", "Droite"]], t.align, (v) => { t.align = v; Editor.commit(); EdTools.open("text", true); Editor.requestRender(); });
    EdTools.slider(b, "Taille", 0.02, 0.3, 0.002, () => t.size, (v) => (t.size = v));
    EdTools.slider(b, "Opacité", 0.1, 1, 0.01, () => t.opacity, (v) => (t.opacity = v));
    EdTools.slider(b, "Rotation", -45, 45, 1, () => t.angle, (v) => (t.angle = v), { fmt: (x) => Math.round(x) + "°" });
    EdTools.buttons(b, [["Supprimer ce texte", () => { st.texts = st.texts.filter((x) => x !== t); EdOverlay.selText = null; Editor.commit(); EdTools.open("text", true); Editor.requestRender(); }, "danger"]]);
    if (st.texts.length > 1) EdTools.chips(b, st.texts.map((x, i) => [x.id, (i + 1) + ". " + String(x.text).slice(0, 12)]), t.id, (v) => { EdOverlay.selText = v; EdTools.open("text", true); Editor.requestRender(); });
  },
  frame(b, st) {
    const f = st.frame;
    EdTools.chips(b, [["none", "Aucun"], ["simple", "Simple"], ["polaroid", "Polaroid"], ["arrondi", "Arrondi"], ["fin", "Filet"], ["double", "Double"], ["film", "Pellicule"], ["ombre", "Ombre"]], f.style,
      (v) => { f.style = v; Editor.commit(); EdTools.open("frame", true); Editor.requestRender(); });
    EdTools.slider(b, "Épaisseur", 0.005, 0.15, 0.001, () => f.size, (v) => (f.size = v));
    const c = document.createElement("input");
    c.type = "color"; c.value = f.color;
    c.oninput = () => { f.color = c.value; Editor.requestRender(); };
    c.onchange = () => Editor.commit();
    b.appendChild(c);
  },
  looks(b, st) {
    const grid = document.createElement("div");
    grid.className = "ed-looks";
    for (const name of Object.keys(ED_LOOKS)) {
      const btn = document.createElement("button");
      btn.textContent = name;
      btn.onclick = () => {
        const L = ED_LOOKS[name], d = edDefaultState();
        st.adj = Object.assign(d.adj, L.adj || {}); st.details = Object.assign(d.details, L.details || {});
        st.portrait = Object.assign(d.portrait, L.portrait || {}); st.vignette = Object.assign(d.vignette, L.vignette || {});
        st.filters = JSON.parse(JSON.stringify(L.filters || {}));
        Editor.commit(); Editor.requestRender(); EdTools.renderGrid();
      };
      grid.appendChild(btn);
    }
    b.appendChild(grid);
    const lab = document.createElement("label");
    lab.className = "btn small mt";
    lab.innerHTML = 'Importer une LUT (.cube)…<input type="file" accept=".cube" hidden>';
    $("input", lab).onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try { Editor.lut = LutMath.parseCube(await f.text()); Editor.gl.setLut(Editor.lut); st.lookLut = f.name; Editor.commit(); EdTools.open("looks", true); Editor.requestRender(); }
      catch (err) { toast("LUT invalide : " + err.message); }
    };
    b.appendChild(lab);
    if (st.lookLut && Editor.lut) {
      EdTools.note(b, "LUT : " + st.lookLut);
      EdTools.slider(b, "Intensité de la LUT", 0, 1, 0.01, () => st.lookLutMix, (v) => (st.lookLutMix = v));
    }
    EdTools.note(b, "Un look règle plusieurs outils d'un coup ; tu peux ensuite tout ajuster. Les LUT faites pour des photos normales (pas pour le V-Log) donnent le meilleur résultat ici.");
  },
  double(b, st) {
    const lab = document.createElement("label");
    lab.className = "btn small";
    lab.innerHTML = 'Choisir la deuxième image…<input type="file" accept="image/*" hidden>';
    $("input", lab).onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      Editor.dblImage = await createImageBitmap(f);
      Editor.gl.setTex2(Editor.dblImage);
      st.dbl.on = true; Editor.commit(); EdTools.open("double", true); Editor.requestRender();
    };
    b.appendChild(lab);
    if (!Editor.dblImage) { EdTools.note(b, "Superpose une deuxième photo (silhouette + paysage, par exemple)."); return; }
    EdTools.chips(b, [[0, "Écran"], [1, "Multiplier"], [2, "Éclaircir"], [3, "Incrustation"]], st.dbl.mode, (v) => { st.dbl.mode = v; Editor.commit(); EdTools.open("double", true); Editor.requestRender(); });
    EdTools.slider(b, "Opacité", 0, 1, 0.01, () => st.dbl.opacity, (v) => (st.dbl.opacity = v));
  },
};

// ================================================================ export
const EdExport = {
  formats: null,
  async build() {
    if (!this.formats) { try { this.formats = await api("/api/export/formats"); } catch (e) { this.formats = { heif: false }; } }
    const box = $("#edExport");
    const saved = store.get("edExport", { format: store.get("exportFormat", "jpeg"), quality: store.get("exportQuality", 92), size: 1, meta: store.get("exportMeta", "keep") });
    box.innerHTML = `
      <div class="ex-hero"><div class="ex-thumb" id="exThumb"></div><div><b id="exDims"></b><div class="muted small" id="exInfo"></div></div></div>
      <label class="lbl">Format</label>
      <div class="ex-fmts" id="exFmt">
        ${[["jpeg", "JPEG", "Léger, s'ouvre partout"], ["png", "PNG", "Sans perte"], ["webp", "WebP", "Très léger, web"], ["heif", "HEIF", "Qualité max, iPhone"], ["tiff", "TIFF", "Impression, pro"], ["pdf", "PDF", "À imprimer, envoyer"]]
          .map(([v, l, d]) => `<button data-v="${v}" class="${saved.format === v ? "on" : ""}${v === "heif" && !this.formats.heif ? " off" : ""}"><b>${l}</b><span>${d}</span></button>`).join("")}
      </div>
      <div class="slider" id="exQ"><div class="top"><span>Qualité</span><span class="v"></span></div><input type="range" min="50" max="100" value="${saved.quality}"></div>
      <label class="lbl">Taille</label>
      <select id="exSize"><option value="1">Pleine résolution</option><option value="0.75">75 %</option><option value="0.5">50 %</option><option value="0.25">25 % (partage rapide)</option></select>
      <label class="lbl">Infos de la photo (appareil, date, GPS)</label>
      <select id="exMeta"><option value="keep">Conserver tout</option><option value="nogps">Conserver sans la position GPS</option><option value="none">Tout retirer</option></select>
      <label class="lbl">Nom du fichier</label>
      <input id="exName">
      <div class="ex-save mt"><button id="exSave" class="primary" title="Ctrl+S">💾 Enregistrer</button><button id="exSaveAs" title="Ctrl+Maj+S">Enregistrer sous…</button></div>
      <div class="muted small" id="exDest"></div>
      <div class="row wrap mt"><button id="exClip" class="small">📋 Copier l'image</button><button id="exShare" class="small">↗ Partager</button><button id="exOpen" class="small">📂 Ouvrir le dossier</button></div>
      <div id="exMsg" class="msg"></div>
      <p class="muted small">Le fichier indique « Lumix Studio » comme logiciel et garde l'appareil, l'objectif, les réglages et la date de l'original.</p>`;
    let fmt = saved.format;
    $("#exSize").value = String(saved.size);
    $("#exMeta").value = saved.meta;
    $("#exName").value = Editor.name + "_edit";
    const q = $("#exQ input"), qv = $("#exQ .v");
    const g = Editor.geometry(false), [FW, FH] = Editor.fullSize(g);
    const th = $("#exThumb");
    th.style.aspectRatio = `${FW} / ${FH}`;
    try { const c = document.createElement("canvas"); c.width = 160; c.height = Math.round(160 * FH / FW); c.getContext("2d").drawImage(Editor.gl.canvas, 0, 0, c.width, c.height); th.appendChild(c); } catch (e) { /* apercu facultatif */ }
    const sync = () => {
      qv.textContent = q.value;
      const k = +$("#exSize").value, w = Math.round(FW * k), h = Math.round(FH * k);
      $("#exDims").textContent = `${w} × ${h} px`;
      const est = { jpeg: 0.22 + q.value / 100 * 0.6, webp: 0.15 + q.value / 100 * 0.45, heif: 0.12 + q.value / 100 * 0.35, png: 2.2, tiff: 3, pdf: 0.22 + q.value / 100 * 0.6 }[fmt] * w * h / 1048576 * (fmt === "jpeg" || fmt === "pdf" || fmt === "webp" || fmt === "heif" ? 0.35 : 1);
      $("#exInfo").textContent = `${(w * h / 1e6).toFixed(1)} Mpx · environ ${est < 1 ? est.toFixed(1) : Math.round(est)} Mo · ${{ keep: "infos conservées", nogps: "sans GPS", none: "sans infos" }[$("#exMeta").value]}`;
      $("#exQ").style.display = ["jpeg", "webp", "heif", "pdf"].includes(fmt) ? "" : "none";
      $("#exShare").style.display = navigator.canShare ? "" : "none";
      store.set("edExport", { format: fmt, quality: +q.value, size: +$("#exSize").value, meta: $("#exMeta").value });
    };
    q.oninput = sync; $("#exSize").onchange = sync; $("#exMeta").onchange = sync;
    $$("#exFmt button").forEach((btn) => (btn.onclick = () => {
      if (btn.dataset.v === "heif" && !this.formats.heif) { toast("HEIF : disponible dans la version .exe (ou installe le module pillow-heif : py -m pip install pillow-heif)."); return; }
      fmt = btn.dataset.v; $$("#exFmt button").forEach((x) => x.classList.toggle("on", x === btn)); sync();
    }));
    sync();
    const opts = () => ({ format: fmt, quality: +q.value, scale: +$("#exSize").value, meta: $("#exMeta").value, name: $("#exName").value.trim() || Editor.name });
    const setFmt = (v) => { fmt = v; $$("#exFmt button").forEach((x) => x.classList.toggle("on", x.dataset.v === v)); sync(); };
    const showDest = () => {
      const d = store.get("edDir", "");
      $("#exDest").textContent = Editor.savedPath ? "Enregistré : " + Editor.savedPath + " (« Enregistrer » met ce fichier à jour)"
        : d ? "« Enregistrer » range la photo dans : " + d : "Premier enregistrement : tu choisiras le dossier et le nom du fichier.";
    };
    const done = (r) => {
      const m = $("#exMsg");
      if (!r) return;
      msg(m, r.ok ? `Enregistré : ${r.path} (${(r.size / 1048576).toFixed(1)} Mo)` : "Erreur : " + r.error, r.ok);
      if (r.ok) { this.lastPath = r.path; Editor.savedPath = r.path; Editor.savedFmt = fmt; }
      showDest();
      return r;
    };
    this.saveAs = async () => {
      const p = await askSavePath($("#exName").value.trim() || Editor.name, store.get("edDir", "") || null, fmt, this.formats.heif ? null : ["jpeg", "png", "webp", "tiff", "pdf"]);
      if (!p) return;
      store.set("edDir", p.folder);
      if (p.format && p.format !== fmt) setFmt(p.format);
      $("#exName").value = p.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
      msg($("#exMsg"), "Préparation…");
      return done(await Editor.export(Object.assign(opts(), { path: p.path })));
    };
    this.save = async () => {
      if (store.get("alwaysAsk", false)) return this.saveAs();
      if (Editor.savedPath && Editor.savedFmt === fmt) { msg($("#exMsg"), "Préparation…"); return done(await Editor.export(Object.assign(opts(), { path: Editor.savedPath }))); }
      const d = store.get("edDir", "");
      if (!d) return this.saveAs();
      msg($("#exMsg"), "Préparation…");
      const r = await Editor.export(Object.assign(opts(), { dest: d }));
      if (r && !r.ok && /autoris/.test(r.error || "")) { store.set("edDir", ""); return this.saveAs(); }
      return done(r);
    };
    $("#exSave").onclick = () => this.save();
    $("#exSaveAs").onclick = () => this.saveAs();
    showDest();
    $("#exClip").onclick = async () => { try { await Editor.export(Object.assign(opts(), { clipboard: true, format: "png" })); toast("Image copiée : colle-la où tu veux (Ctrl+V)."); } catch (e) { toast("Copie impossible : " + e.message); } };
    $("#exShare").onclick = async () => { try { await Editor.export(Object.assign(opts(), { share: true, format: fmt === "png" || fmt === "webp" ? fmt : "jpeg" })); } catch (e) { if (e.name !== "AbortError") toast("Partage impossible : " + e.message); } };
    $("#exOpen").onclick = async () => { const r = await api("/api/open-folder", { path: this.lastPath || store.get("edDir", "") || null }); if (!r.ok) toast("Dossier : " + (store.get("edDir", "") || "Images\\Lumix Studio")); };
  },
};

// ================================================================ branchements de la page
(function setupEditor() {
  Editor.init();
  EdOverlay.bind(Editor);
  EdTools.renderGrid();
  $("#edOpen").onchange = (e) => { const f = e.target.files[0]; if (f) Editor.open(f, f.name); e.target.value = ""; };
  $("#edUndo").onclick = () => Editor.undo();
  $("#edRedo").onclick = () => Editor.redo();
  const cmp = $("#edBefore");
  const on = () => Editor.setComparing(true), off = () => Editor.setComparing(false);
  cmp.addEventListener("pointerdown", on); cmp.addEventListener("pointerup", off); cmp.addEventListener("pointerleave", off);
  $("#edBack").onclick = () => { Editor.closeTool(); EdTools.renderGrid(); };
  $("#edPReset").onclick = () => Editor.tool && EdTools.resetTool(Editor.tool.id);
  $$("#edTabs button").forEach((b) => (b.onclick = () => {
    $$("#edTabs button").forEach((x) => x.classList.toggle("on", x === b));
    const t = b.dataset.t;
    if (Editor.tool) Editor.closeTool();
    EdTools.tab = t === "filters" ? "filters" : "tools";
    $("#edInfo").classList.toggle("hidden", t !== "info");
    $("#edExport").classList.toggle("hidden", t !== "export");
    const toolsView = t === "tools" || t === "filters";
    $("#edGrid").classList.toggle("hidden", !toolsView || !!Editor.tool);
    $("#edPanel").classList.toggle("hidden", !toolsView || !Editor.tool);
    if (toolsView) EdTools.renderGrid();
    if (t === "info") Editor.renderInfo();
    if (t === "export") { requestAnimationFrame(() => requestAnimationFrame(() => EdExport.build())); }
  }));
  const stage = $("#edStage");
  stage.addEventListener("dragover", (e) => { e.preventDefault(); stage.classList.add("drop"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("drop"));
  stage.addEventListener("drop", (e) => {
    e.preventDefault(); stage.classList.remove("drop");
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
    if (f) Editor.open(f, f.name);
  });
  $("#edExportBtn").onclick = () => $("#edTabs button[data-t=export]").click();
  document.addEventListener("keydown", (e) => {
    if (currentPage !== "retouch" || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? Editor.redo() : Editor.undo(); }
    if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); Editor.redo(); }
    if (e.code === "Space" && Editor.base) { e.preventDefault(); Editor.setComparing(true); }
    if (e.ctrlKey && e.key.toLowerCase() === "s" && Editor.base) {
      e.preventDefault();
      const go = () => (e.shiftKey ? EdExport.saveAs() : EdExport.save());
      if (EdExport.save) go(); else { $("#edTabs button[data-t=export]").click(); setTimeout(go, 300); }
    }
  });
  document.addEventListener("keyup", (e) => { if (e.code === "Space" && Editor.comparing) Editor.setComparing(false); });
  const origShow = showPage;
  showPage = function (name) { origShow(name); if (name === "retouch") Editor.requestRender(); };
})();
