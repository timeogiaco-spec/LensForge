// LensFocus v2 - empilement de mise au point (Web Worker)
//
//  1. Alignement : chaque image est recalee (echelle + rotation + decalage) sur sa voisine,
//     de proche en proche jusqu'a l'image de reference, en multi-echelle, avec un estimateur
//     robuste. Les recalages aberrants sont detectes et corriges.
//  2. Fusion, au choix :
//     - "depth"    : carte de profondeur fractionnaire, regularisee dans les zones sans detail,
//                    puis melange des deux images les plus nettes -> transitions propres
//     - "pyramid"  : fusion par pyramide laplacienne (detail maximal a chaque echelle)
//     - "weighted" : moyenne ponderee par la nettete (tres doux)
"use strict";

const post = (type, data = {}, transfer = []) => self.postMessage(Object.assign({ type }, data), transfer);
let T0 = 0;
function progress(p, text) {
  const el = (performance.now() - T0) / 1000;
  const eta = p > 0.05 && p < 1 ? Math.round(el / p - el) : null;
  post("progress", { p, text: text + (eta !== null ? ` · ~${eta < 60 ? eta + " s" : Math.ceil(eta / 60) + " min"}` : "") });
}

self.onmessage = async (e) => {
  const d = e.data;
  if (d.task) return runTask(d);          // sous-worker : une tache du calcul parallele
  if (d.cmd !== "stack") return;
  T0 = performance.now();
  let pool = null;
  try {
    pool = new Pool(Math.max(1, Math.min(64, d.threads || autoThreads())));
    const r = await stack(d, pool);
    post("done", r, [r.rgba.buffer, r.depth.buffer]);
  } catch (err) {
    const m = err instanceof RangeError || /memory|allocation|crash/i.test(String(err))
      ? "Mémoire insuffisante pour cette taille. Choisis « Haute (4000 px) » ou moins d'images."
      : String((err && err.message) || err);
    post("error", { message: m });
  } finally {
    if (pool) pool.close();
  }
};

function autoThreads() {
  const c = (self.navigator && navigator.hardwareConcurrency) || 4;
  return Math.max(1, c);   // le coordinateur attend pendant le calcul : un sous-worker par coeur
}

// ----- groupe de sous-workers (un par coeur) -----
class Pool {
  constructor(size) {
    this.size = size; this.idle = []; this.queue = []; this.jobs = new Map(); this.seq = 1; this.all = [];
    for (let i = 0; i < size; i++) {
      const w = new Worker(self.location.href);
      w.onmessage = (e) => this.onMsg(w, e.data);
      w.onerror = (e) => { e.preventDefault(); const j = w.job; if (j) { this.jobs.delete(j.id); j.rej(new Error("crash du calcul (mémoire ?)")); } };
      this.all.push(w); this.idle.push(w);
    }
  }
  run(task, data, transfer = [], onTick = null) {
    return new Promise((res, rej) => { this.queue.push({ task, data, transfer, res, rej, onTick }); this.pump(); });
  }
  pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop(), j = this.queue.shift();
      j.id = this.seq++; w.job = j; this.jobs.set(j.id, j);
      w.postMessage(Object.assign({ task: j.task, id: j.id }, j.data), j.transfer);
    }
  }
  onMsg(w, m) {
    const j = this.jobs.get(m.id);
    if (!j) return;
    if (m.tick) { if (j.onTick) j.onTick(m.tick); return; }
    this.jobs.delete(m.id); w.job = null; this.idle.push(w);
    if (m.ok) j.res(m.result); else j.rej(m.mem ? new RangeError(m.error) : new Error(m.error));
    this.pump();
  }
  close() { this.all.forEach((w) => w.terminate()); }
}

async function runTask(d) {
  try {
    const { result, transfer } = await TASKS[d.task](d, () => self.postMessage({ id: d.id, tick: 1 }));
    self.postMessage({ id: d.id, ok: true, result }, transfer || []);
  } catch (err) {
    self.postMessage({ id: d.id, ok: false, error: String((err && err.message) || err), mem: err instanceof RangeError });
  }
}

// decode une image directement a la taille de travail (plus rapide, moins de memoire)
async function decodeAt(blob, W, dim) {
  if (!dim || dim[0] <= W) return createImageBitmap(blob);
  return createImageBitmap(blob, { resizeWidth: W, resizeHeight: Math.round(dim[1] * W / dim[0]), resizeQuality: "high" });
}

// image i recalee sur la reference, seulement les lignes ys..ys+bh (une bande)
async function warpBand(ctx, blob, t, gain, W, H, ys, bh, dim) {
  const bmp = await decodeAt(blob, W, dim);
  const ki = W / bmp.width, m = inv(t), cx = W / 2, cy = H / 2, ux = cx + t.tx, uy = cy + t.ty;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, bh);
  ctx.setTransform(ki * m[0][0], ki * m[1][0], ki * m[0][1], ki * m[1][1],
    cx - (m[0][0] * ux + m[0][1] * uy), cy - (m[1][0] * ux + m[1][1] * uy) - ys);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, W, bh).data;
  if (gain !== 1) for (let j = 0; j < px.length; j += 4) { px[j] *= gain; px[j + 1] *= gain; px[j + 2] *= gain; }
  return px;
}
// carte "cette image n'est pas a sa place ici" (basse resolution) -> une ligne de la bande
function badRows(bad, lw, lh, W, H, ys, bh) {
  if (!bad) return null;
  const xs = new Int32Array(W), rows = new Int32Array(bh);
  for (let x = 0; x < W; x++) xs[x] = Math.min(lw - 1, Math.floor(x * lw / W));
  for (let y = 0; y < bh; y++) rows[y] = Math.min(lh - 1, Math.floor((ys + y) * lh / H)) * lw;
  return (m, q) => m[rows[(q / W) | 0] + xs[q % W]];
}
function bandCanvas(W, bh) {
  const c = new OffscreenCanvas(W, bh), ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

const TASKS = {
  // version reduite en niveaux de gris, pour l'alignement
  async dims({ blob }) {
    const b = await createImageBitmap(blob);
    const r = [b.width, b.height];
    b.close();
    return { result: r };
  },
  async gray({ blob, aw, ah, dim }) {
    const ac = new OffscreenCanvas(aw, ah), actx = ac.getContext("2d", { willReadFrequently: true });
    actx.imageSmoothingQuality = "high";
    const b = await decodeAt(blob, aw, dim);
    actx.drawImage(b, 0, 0, aw, ah); b.close();
    const g = grayInto(actx.getImageData(0, 0, aw, ah).data, new Float32Array(aw * ah));
    let s = 0, c = 0;
    for (let y = Math.round(ah * 0.2); y < ah * 0.8; y += 3) for (let x = Math.round(aw * 0.2); x < aw * 0.8; x += 3) { s += g[y * aw + x]; c++; }
    boxBlur(g, aw, ah, 1, new Float32Array(aw * ah));
    normalize(g);
    return { result: { g, mean: s / c }, transfer: [g.buffer] };
  },
  // image recalee en petit (niveaux de gris + masque des bords vides) : controle de coherence
  async lowWarp({ blob, t, gain, W, H, dim, lw, lh }) {
    const k = lw / W, tl = { a: t.a, b: t.b, tx: t.tx * k, ty: t.ty * k };
    const px = await warpBand(bandCanvas(lw, lh), blob, tl, gain, lw, lh, 0, lh, dim);
    const g = grayInto(px, new Float32Array(lw * lh)), ok = new Uint8Array(lw * lh);
    for (let q = 0; q < ok.length; q++) ok[q] = px[q * 4 + 3] > 250 ? 1 : 0;
    return { result: { g, ok }, transfer: [g.buffer, ok.buffer] };
  },
  // recalage d'une image sur sa voisine
  async pair({ ref, mov, w, h, rot, init }) {
    return { result: estimate(pyramidOf(ref, w, h, 40), pyramidOf(mov, w, h, 40), rot, init) };
  },
  // passe 1 "profondeur" sur une bande : nettete max + profondeur douce
  async depthBand({ blobs, dims, T, gains, W, H, ys, ye, c0, c1, FR, ref, GR, ghost, bad, lw, lh }, tick) {
    const bh = ye - ys, Nb = W * bh, n = blobs.length, ctx = bandCanvas(W, bh);
    const isBad = badRows(bad, lw, lh, W, H, ys, bh);
    const L = new Float32Array(Nb), F = new Float32Array(Nb), tmp = new Float32Array(Nb);
    const M = new Float32Array(Nb), S = new Float32Array(Nb), SI = new Float32Array(Nb);
    // detection du mouvement : on compare des versions tres floues des images (le flou de mise
    // au point y change peu, alors qu'une vague, un nuage ou une personne qui bouge y change beaucoup)
    const MV = ghost ? new Float32Array(Nb) : null, LP = ghost ? new Float32Array(Nb) : null, PREV = ghost ? new Float32Array(Nb) : null;
    const FIRST = ghost === "strong" ? new Float32Array(Nb) : null;
    let prevA = null;
    for (let i = 0; i < n; i++) {
      const px = await warpBand(ctx, blobs[i], T[i], gains[i], W, H, ys, bh, dims[i]);
      focusInto(px, L, F, W, bh, FR, tmp);
      if (ghost) {
        // flou qui ignore les bords vides (apres alignement) : sinon ils passeraient pour du mouvement
        const AW = new Float32Array(Nb);
        for (let q = 0; q < Nb; q++) { const v = px[q * 4 + 3] > 250 ? 1 : 0; AW[q] = v; LP[q] = L[q] * v; }
        boxBlur(LP, W, bh, GR, tmp); boxBlur(LP, W, bh, GR, tmp);
        boxBlur(AW, W, bh, GR, tmp); boxBlur(AW, W, bh, GR, tmp);
        const A = new Uint8Array(Nb);
        for (let q = 0; q < Nb; q++) { A[q] = AW[q] > 0.98 ? 1 : 0; if (AW[q] > 1e-3) LP[q] /= AW[q]; }
        if (prevA) for (let q = 0; q < Nb; q++) {
          if (!A[q] || !prevA[q]) continue;
          const dlt = Math.abs(LP[q] - PREV[q]);
          if (dlt > MV[q]) MV[q] = dlt;
          if (FIRST) { const sp = 0.3 * Math.abs(LP[q] - FIRST[q]); if (sp > MV[q]) MV[q] = sp; }
        }
        else if (FIRST) FIRST.set(LP);
        PREV.set(LP); prevA = A;
      }
      if (isBad && bad[i]) { const m = bad[i]; for (let q = 0; q < Nb; q++) if (F[q] > 0 && isBad(m, q)) F[q] = 0; }
      for (let q = 0; q < Nb; q++) {
        const f = F[q];
        if (f <= 0) continue;
        const m = M[q];
        if (f > m) { let r = m / f; r *= r; r *= r; r *= r; S[q] = S[q] * r + 1; SI[q] = SI[q] * r + i; M[q] = f; }
        else { let r = f / m; r *= r; r *= r; r *= r; S[q] += r; SI[q] += r * i; }
      }
      tick();
    }
    const a = (c0 - ys) * W, b = (c1 - ys) * W;
    const Mc = M.slice(a, b), Dc = new Float32Array(b - a);
    for (let q = a; q < b; q++) Dc[q - a] = S[q] > 0 ? SI[q] / S[q] : ref;
    const MVc = MV ? MV.slice(a, b) : new Float32Array(0);
    return { result: { M: Mc, D: Dc, MV: MVc }, transfer: [Mc.buffer, Dc.buffer, MVc.buffer] };
  },
  // passe 2 "profondeur" : melange des images voisines de la profondeur
  async compositeBand({ blobs, dims, T, gains, W, H, ys, ye, D, tw, bad, lw, lh }, tick) {
    const bh = ye - ys, Nb = W * bh, n = blobs.length, ctx = bandCanvas(W, bh);
    const isBad = badRows(bad, lw, lh, W, H, ys, bh);
    const r = new Float32Array(Nb), g = new Float32Array(Nb), b = new Float32Array(Nb), sw = new Float32Array(Nb);
    // repli (si toutes les images voisines sont ecartees a cet endroit) : melange sans controle
    const r2 = isBad ? new Float32Array(Nb) : null, g2 = isBad ? new Float32Array(Nb) : null, b2 = isBad ? new Float32Array(Nb) : null, sw2 = isBad ? new Float32Array(Nb) : null;
    let lo = Infinity, hi = -Infinity;
    for (let q = 0; q < Nb; q++) { if (D[q] < lo) lo = D[q]; if (D[q] > hi) hi = D[q]; }
    for (let i = 0; i < n; i++) {
      if (i < lo - tw || i > hi + tw) { tick(); continue; }   // image inutile pour cette bande
      const px = await warpBand(ctx, blobs[i], T[i], gains[i], W, H, ys, bh, dims[i]);
      for (let q = 0, j = 0; q < Nb; q++, j += 4) {
        const wgt = 1 - Math.abs(i - D[q]) / tw;
        if (wgt <= 0) continue;
        const a = wgt * (px[j + 3] / 255);
        if (isBad) {
          r2[q] += px[j] * a; g2[q] += px[j + 1] * a; b2[q] += px[j + 2] * a; sw2[q] += a;
          if (bad[i] && isBad(bad[i], q)) continue;
        }
        r[q] += px[j] * a; g[q] += px[j + 1] * a; b[q] += px[j + 2] * a; sw[q] += a;
      }
      tick();
    }
    const out = new Uint8ClampedArray(Nb * 4);
    for (let q = 0, j = 0; q < Nb; q++, j += 4) {
      if (isBad && sw[q] < 1e-3) { const s = sw2[q] || 1; out[j] = r2[q] / s; out[j + 1] = g2[q] / s; out[j + 2] = b2[q] / s; out[j + 3] = 255; continue; }
      const s = sw[q] || 1; out[j] = r[q] / s; out[j + 1] = g[q] / s; out[j + 2] = b[q] / s; out[j + 3] = 255;
    }
    return { result: { rgba: out }, transfer: [out.buffer] };
  },
  // methode "ponderee" complete sur une bande
  async weightedBand({ blobs, dims, T, gains, W, H, ys, ye, c0, c1, FR, bad, lw, lh }, tick) {
    const bh = ye - ys, Nb = W * bh, n = blobs.length, ctx = bandCanvas(W, bh);
    const isBad = badRows(bad, lw, lh, W, H, ys, bh);
    const L = new Float32Array(Nb), F = new Float32Array(Nb), tmp = new Float32Array(Nb);
    const acc = new Float32Array(Nb * 3), sw = new Float32Array(Nb), best = new Float32Array(Nb), idx = new Float32Array(Nb);
    for (let i = 0; i < n; i++) {
      const px = await warpBand(ctx, blobs[i], T[i], gains[i], W, H, ys, bh, dims[i]);
      focusInto(px, L, F, W, bh, FR, tmp);
      for (let q = 0, j = 0; q < Nb; q++, j += 4) {
        let wgt = (F[q] + 1e-3) * (F[q] + 1e-3) * (px[j + 3] / 255);
        if (isBad && bad[i] && isBad(bad[i], q)) wgt *= 1e-6;
        acc[q * 3] += px[j] * wgt; acc[q * 3 + 1] += px[j + 1] * wgt; acc[q * 3 + 2] += px[j + 2] * wgt; sw[q] += wgt;
        if (F[q] > best[q]) { best[q] = F[q]; idx[q] = i; }
      }
      tick();
    }
    const a = (c0 - ys) * W, b = (c1 - ys) * W, out = new Uint8ClampedArray((b - a) * 4);
    for (let q = a, j = 0; q < b; q++, j += 4) { const s = sw[q] || 1; out[j] = acc[q * 3] / s; out[j + 1] = acc[q * 3 + 1] / s; out[j + 2] = acc[q * 3 + 2] / s; out[j + 3] = 255; }
    const Dc = idx.slice(a, b);
    return { result: { rgba: out, D: Dc }, transfer: [out.buffer, Dc.buffer] };
  },
};

// decoupe la hauteur en bandes (une par coeur), avec une marge pour les filtres
function makeBands(H, count, halo) {
  const out = [], step = Math.ceil(H / count);
  for (let c0 = 0; c0 < H; c0 += step) {
    const c1 = Math.min(H, c0 + step);
    out.push({ c0, c1, ys: Math.max(0, c0 - halo), ye: Math.min(H, c1 + halo) });
  }
  return out;
}

async function getBlob(src) {
  if (src instanceof Blob) return src;
  const r = await fetch(src);
  if (!r.ok) throw new Error("Image introuvable (" + r.status + ")");
  return r.blob();
}

// ---------------------------------------------------------------- outils image
function boxBlur(src, w, h, r, tmp) {
  if (r < 1) return src;
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = src[o] * (r + 1);
    for (let x = 1; x <= r; x++) acc += src[o + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / d;
      acc += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) acc += tmp[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      src[y * w + x] = acc / d;
      acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x];
    }
  }
  return src;
}
const gauss = (a, w, h, r, tmp) => { boxBlur(a, w, h, r, tmp); boxBlur(a, w, h, r, tmp); return boxBlur(a, w, h, r, tmp); };

function grayInto(rgba, out, gain = 1) {
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = gain * (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
  return out;
}

function normalize(g) {
  let m = 0, v = 0;
  for (let i = 0; i < g.length; i++) m += g[i];
  m /= g.length;
  for (let i = 0; i < g.length; i++) v += (g[i] - m) ** 2;
  const s = Math.sqrt(v / g.length) || 1;
  for (let i = 0; i < g.length; i++) g[i] = (g[i] - m) / s;
  return { g, mean: m };
}

function half(g, w, h) {
  const w2 = w >> 1, h2 = h >> 1, o = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const i = 2 * y * w + 2 * x;
    o[y * w2 + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) * 0.25;
  }
  return { g: o, w: w2, h: h2 };
}

function bil(img, w, x, y) {
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (img[i] * (1 - fx) + img[i + 1] * fx) * (1 - fy) + (img[i + w] * (1 - fx) + img[i + w + 1] * fx) * fy;
}

function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

// ---------------------------------------------------------------- alignement
// Similitude centree : T(x) = M (x - c) + c + t,  M = [[a, -b], [b, a]]
// On cherche T tel que mov(T(x)) ~ ref(x).
function pyramidOf(g, w, h, minSize) {
  const p = [{ g, w, h }];
  while (Math.min(p[p.length - 1].w, p[p.length - 1].h) / 2 >= minSize) {
    const l = p[p.length - 1];
    p.push(half(l.g, l.w, l.h));
  }
  return p;
}

function estimate(prRef, prMov, rotation, init) {
  let a = init ? init.a : 1, b = init ? init.b : 0, tx = init ? init.tx : 0, ty = init ? init.ty : 0;
  const L = prRef.length;
  const f0 = 2 ** (L - 1);
  tx /= f0; ty /= f0;
  let lastRes = Infinity;
  for (let l = L - 1; l >= 0; l--) {
    const I = prRef[l].g, J = prMov[l].g, W = prRef[l].w, H = prRef[l].h, cx = W / 2, cy = H / 2;
    const Jx = new Float32Array(W * H), Jy = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      Jx[i] = (J[i + 1] - J[i - 1]) * 0.5; Jy[i] = (J[i + W] - J[i - W]) * 0.5;
    }
    const m = Math.max(2, Math.round(Math.min(W, H) * 0.03));
    const step = W * H > 900000 ? 2 : 1;
    const np = rotation ? 4 : 3;
    const iters = l === 0 ? 12 : 20;
    for (let it = 0; it < iters; it++) {
      const A = Array.from({ length: np }, () => new Float64Array(np)), B = new Float64Array(np);
      let sr = 0, cnt = 0;
      const g = new Float64Array(np);
      for (let y = m; y < H - m; y += step) for (let x = m; x < W - m; x += step) {
        const X = x - cx, Y = y - cy;
        const u = a * X - b * Y + cx + tx, v = b * X + a * Y + cy + ty;
        if (u < 1 || v < 1 || u >= W - 2 || v >= H - 2) continue;
        const jx = bil(Jx, W, u, v), jy = bil(Jy, W, u, v);
        const r = bil(J, W, u, v) - I[y * W + x];
        const ar = Math.abs(r), wgt = ar < 0.8 ? 1 : 0.8 / ar;   // Huber : limite l'effet des zones floues/differentes
        if (rotation) { g[0] = jx * X + jy * Y; g[1] = -jx * Y + jy * X; g[2] = jx; g[3] = jy; }
        else { g[0] = jx * X + jy * Y; g[1] = jx; g[2] = jy; }
        for (let p = 0; p < np; p++) { B[p] += wgt * g[p] * r; for (let q = p; q < np; q++) A[p][q] += wgt * g[p] * g[q]; }
        sr += wgt * r * r; cnt++;
      }
      for (let p = 0; p < np; p++) for (let q = 0; q < p; q++) A[p][q] = A[q][p];
      const d = solve(A.map((r) => [...r]), [...B].map((v) => -v));
      if (!d || !cnt) break;
      if (rotation) { a += d[0]; b += d[1]; tx += d[2]; ty += d[3]; } else { a += d[0]; tx += d[1]; ty += d[2]; }
      lastRes = sr / cnt;
      const dt = Math.abs(rotation ? d[2] : d[1]) + Math.abs(rotation ? d[3] : d[2]);
      if (Math.abs(d[0]) < 2e-6 && dt < 0.003) break;
    }
    if (l > 0) { tx *= 2; ty *= 2; }
  }
  const s = Math.hypot(a, b), w0 = prRef[0].w, h0 = prRef[0].h;
  const ok = s > 0.85 && s < 1.18 && Math.abs(Math.atan2(b, a)) < 0.05 && Math.abs(tx) < w0 * 0.15 && Math.abs(ty) < h0 * 0.15;
  return { a, b, tx, ty, res: lastRes, ok };
}

const compose = (r, j) => ({   // T_i = r o T_j
  a: r.a * j.a - r.b * j.b, b: r.a * j.b + r.b * j.a,
  tx: r.a * j.tx - r.b * j.ty + r.tx, ty: r.b * j.tx + r.a * j.ty + r.ty,
});
const inv = (t) => { const d = t.a * t.a + t.b * t.b; return [[t.a / d, t.b / d], [-t.b / d, t.a / d]]; };

// ---------------------------------------------------------------- pyramide laplacienne
const K5 = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
function reduce(src, w, h) {
  const w2 = (w + 1) >> 1, h2 = (h + 1) >> 1, tmp = new Float32Array(w2 * h), out = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w2; x++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) { const xx = Math.min(w - 1, Math.max(0, 2 * x + k)); s += K5[k + 2] * src[y * w + xx]; }
    tmp[y * w2 + x] = s;
  }
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) { const yy = Math.min(h - 1, Math.max(0, 2 * y + k)); s += K5[k + 2] * tmp[yy * w2 + x]; }
    out[y * w2 + x] = s;
  }
  return out;
}
function expand(src, w2, h2, w, h) {
  // interpolation bilineaire (aux demi-pixels) : suffit et reste rapide
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2)), y0 = Math.min(h2 - 2, fy | 0), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), x0 = Math.min(w2 - 2, fx | 0), tx = fx - x0;
      const i = y0 * w2 + x0;
      out[y * w + x] = (src[i] * (1 - tx) + src[i + 1] * tx) * (1 - ty) + (src[i + w2] * (1 - tx) + src[i + w2 + 1] * tx) * ty;
    }
  }
  return out;
}
function laplacianPyramid(ch, w, h, levels) {
  const out = [];
  let cur = ch, cw = w, chh = h;
  for (let l = 0; l < levels; l++) {
    const nw = (cw + 1) >> 1, nh = (chh + 1) >> 1;
    const red = reduce(cur, cw, chh), up = expand(red, nw, nh, cw, chh);
    for (let i = 0; i < up.length; i++) up[i] = cur[i] - up[i];
    out.push({ d: up, w: cw, h: chh });
    cur = red; cw = nw; chh = nh;
  }
  out.push({ d: cur, w: cw, h: chh });   // residu basse frequence
  return out;
}

// ---------------------------------------------------------------- empilement
async function stack(o, pool) {
  const n = o.sources.length;
  if (n < 2) throw new Error("Il faut au moins 2 images.");
  progress(0, "Chargement des images…");
  const blobs = [];
  for (let i = 0; i < n; i++) { blobs.push(await getBlob(o.sources[i])); progress(0.04 * (i + 1) / n, `Chargement ${i + 1}/${n}`); }
  const dims = await Promise.all(blobs.map((blob) => pool.run("dims", { blob })));
  const [W0, H0] = dims[0];
  if (dims.some(([w, h]) => Math.abs(w / h - W0 / H0) > 0.01)) throw new Error("Les images n'ont pas toutes le même format (paysage/portrait ou recadrage).");
  const k = o.maxSize ? Math.min(1, o.maxSize / Math.max(W0, H0)) : 1;
  const W = Math.round(W0 * k), H = Math.round(H0 * k), N = W * H;
  post("info", { srcW: W0, srcH: H0, W, H });
  let ctxFull = null;   // toile pleine taille, seulement pour la methode pyramide
  const cx = W / 2, cy = H / 2;
  const ref = o.refMode === "first" ? 0 : o.refMode === "last" ? n - 1 : Math.floor(n / 2);

  // ---------- 1. alignement (en parallele) ----------
  const T = Array.from({ length: n }, () => ({ a: 1, b: 0, tx: 0, ty: 0 }));
  const gains = new Array(n).fill(1);
  const report = { fixed: 0, maxScale: 0, maxRot: 0, threads: pool.size };
  if (o.align !== "none" || o.equalize) {
    const AR = o.precision === "high" ? 2000 : 1200;
    const ka = Math.min(1, AR / Math.max(W0, H0));
    const aw = Math.round(W0 * ka), ah = Math.round(H0 * ka);
    let done = 0;
    const grays = await Promise.all(blobs.map((blob, i) => pool.run("gray", { blob, aw, ah, dim: dims[i] }).then((r) => {
      progress(0.04 + 0.08 * (++done) / n, `Analyse ${done}/${n}`);
      return r;
    })));
    if (o.equalize) for (let i = 0; i < n; i++) gains[i] = Math.min(1.4, Math.max(0.7, grays[ref].mean / grays[i].mean));
    if (o.align !== "none") {
      const rot = o.align === "full";
      const order = [];
      for (let d = 1; d < n; d++) { if (ref + d < n) order.push([ref + d, ref + d - 1]); if (ref - d >= 0) order.push([ref - d, ref - d + 1]); }
      const pairJob = (i, j, init) => pool.run("pair", { ref: grays[j].g, mov: grays[i].g, w: aw, h: ah, rot, init });
      const pair = new Array(n);
      done = 0;
      await Promise.all(order.map(([i, j]) => pairJob(i, j, null).then((r) => {
        pair[i] = r;
        progress(0.12 + 0.2 * (++done) / (n - 1), `Alignement ${done}/${n - 1}`);
      })));
      // controle : l'echelle varie regulierement d'une image a l'autre en bracketing.
      // pas d'echelle exprime dans le sens "on s'eloigne de la reference" (log), pour comparer les deux cotes
      const stepOf = (i, j, p) => (i > j ? 1 : -1) * Math.log(Math.hypot(p.a, p.b));
      const steps = order.filter(([i]) => pair[i].ok).map(([i, j]) => stepOf(i, j, pair[i])).sort((x, y) => x - y);
      const med = steps.length ? steps[steps.length >> 1] : 0;
      const mad = steps.length ? steps.map((v) => Math.abs(v - med)).sort((x, y) => x - y)[steps.length >> 1] : 0;
      // deplacement d'une image a l'autre : un saut isole bien plus grand que les autres est un recalage rate
      const shifts = order.filter(([i]) => pair[i].ok).map(([i]) => Math.hypot(pair[i].tx, pair[i].ty)).sort((x, y) => x - y);
      const shMed = shifts.length ? shifts[shifts.length >> 1] : 0;
      const shMad = shifts.length ? shifts.map((v) => Math.abs(v - shMed)).sort((x, y) => x - y)[shifts.length >> 1] : 0;
      const jump = (p) => Math.hypot(p.tx, p.ty) > Math.max(0.01 * aw, shMed + 8 * shMad + 0.004 * aw);
      const retries = order.filter(([i, j]) => !pair[i].ok || Math.abs(stepOf(i, j, pair[i]) - med) > Math.max(0.003, 4 * mad) || jump(pair[i]));
      await Promise.all(retries.map(([i, j]) => {
        const sGuess = Math.exp((i > j ? 1 : -1) * med), p = pair[i];
        return pairJob(i, j, { a: sGuess, b: 0, tx: 0, ty: 0 }).then((retry) => {
          const good = (x) => x.ok && !jump(x);
          pair[i] = good(retry) && (!good(p) || retry.res < p.res) ? retry : good(p) ? p : retry.ok && (!p.ok || retry.res < p.res) ? retry : (p.ok ? p : { a: sGuess, b: 0, tx: 0, ty: 0 });
          report.fixed++;
        });
      }));
      for (const [i, j] of order) T[i] = compose(pair[i], T[j]);
      const f = W / aw;
      for (const t of T) {
        t.tx *= f; t.ty *= f;
        report.maxScale = Math.max(report.maxScale, Math.abs(Math.hypot(t.a, t.b) - 1));
        report.maxRot = Math.max(report.maxRot, Math.abs(Math.atan2(t.b, t.a)) * 180 / Math.PI);
        report.maxShift = Math.max(report.maxShift || 0, Math.hypot(t.tx, t.ty) / W);
      }
    }
  }
  const Tplain = T.map((t) => ({ a: t.a, b: t.b, tx: t.tx, ty: t.ty }));

  // ---------- 1b. controle de coherence ----------
  // Chaque image recalee est comparee (en petit et floue : la mise au point y change peu) a la mediane
  // de toutes les autres. La ou une image seule ne ressemble pas aux autres (recalage rate, image bougee,
  // vague), elle est ecartee : elle ne peut plus coller un morceau de mer dans le sable.
  // La ou beaucoup d'images different (vraie scene en mouvement), c'est la protection anti-fantomes qui decide.
  let bad = null, lw = 0, lh = 0;
  if (o.method !== "pyramid" && n >= 3) {
    lw = Math.min(360, W); lh = Math.max(8, Math.round(H * lw / W));
    const NL = lw * lh, tmpL = new Float32Array(NL);
    const lows = await Promise.all(blobs.map((blob, i) => pool.run("lowWarp", { blob, t: Tplain[i], gain: gains[i], W, H, dim: dims[i], lw, lh })));
    for (const l of lows) gauss(l.g, lw, lh, 2, tmpL);
    bad = lows.map(() => new Uint8Array(NL));
    const vals = new Float32Array(n), who = new Int32Array(n);
    for (let q = 0; q < NL; q++) {
      let c = 0;
      for (let i = 0; i < n; i++) if (lows[i].ok[q]) { vals[c] = lows[i].g[q]; who[c++] = i; }
      if (c < 3) continue;
      const sorted = Array.from(vals.subarray(0, c)).sort((x, y) => x - y), m = sorted[c >> 1];
      const dev = sorted.map((v) => Math.abs(v - m)).sort((x, y) => x - y), mad = dev[c >> 1];
      const thr = Math.max(14, 4 * mad);
      let k = 0;
      for (let j = 0; j < c; j++) if (Math.abs(vals[j] - m) > thr) k++;
      if (k === 0 || k > 0.35 * c) continue;                       // rien d'anormal, ou vrai mouvement
      for (let j = 0; j < c; j++) if (Math.abs(vals[j] - m) > thr) bad[who[j]][q] = 1;
    }
    report.excluded = 0;
    for (let i = 0; i < n; i++) {
      const bm = bad[i], f = new Float32Array(NL);
      for (let q = 0; q < NL; q++) f[q] = bm[q];
      boxBlur(f, lw, lh, 2, tmpL);                                  // elargit un peu (bords nets des taches)
      let cnt = 0;
      for (let q = 0; q < NL; q++) { bm[q] = f[q] > 0.05 ? 1 : 0; cnt += bm[q]; }
      if (i !== ref && cnt > 0.3 * NL) { bm.fill(1); report.excluded++; }   // image entierement decalee
      if (i === ref) bm.fill(0);                                    // la reference fait foi
    }
  }
  const warped = (i) => warpBand(ctxFull || (ctxFull = bandCanvas(W, H)), blobs[i], T[i], gains[i], W, H, 0, H, dims[i]);

  const A0 = 0.32;   // part de la progression deja faite
  const out = new Uint8ClampedArray(N * 4);
  let depthMap = null;   // Float32 (indice fractionnaire) pour la visualisation
  const smoothR = Math.max(1, Math.round(W / 2000));

  if (o.method === "pyramid") {
    // ---------- 2b. pyramide laplacienne ----------
    const levels = Math.max(3, Math.floor(Math.log2(Math.min(W, H) / 24)));
    let best = null, res = null, top = null;
    const L = new Float32Array(N);
    for (let i = 0; i < n; i++) {
      const px = await warped(i);
      grayInto(px, L);
      const lp = laplacianPyramid(L, W, H, levels);
      // energie locale du detail a chaque niveau
      const energy = lp.slice(0, levels).map((lv) => {
        const e = new Float32Array(lv.d.length);
        for (let q = 0; q < e.length; q++) e[q] = lv.d[q] * lv.d[q];
        boxBlur(e, lv.w, lv.h, 2, new Float32Array(e.length));
        return e;
      });
      // pixels vides (bords apres alignement) : jamais choisis
      for (let q = 0; q < N; q++) if (px[q * 4 + 3] < 250) energy[0][q] = -1;
      const masks = energy.map((e, l) => {
        if (!best) return null;
        const m = new Uint8Array(e.length), bl = best[l];
        for (let q = 0; q < e.length; q++) if (e[q] > bl[q]) { m[q] = 1; bl[q] = e[q]; }
        return m;
      });
      if (!best) best = energy;
      const chans = [];
      for (let c = 0; c < 3; c++) {
        const ch = new Float32Array(N);
        for (let q = 0; q < N; q++) ch[q] = px[q * 4 + c];
        chans.push(laplacianPyramid(ch, W, H, levels));
      }
      if (!res) { res = chans.map((cp) => cp.slice(0, levels).map((lv) => lv.d)); top = chans.map((cp) => cp[levels].d.slice()); }
      else {
        for (let c = 0; c < 3; c++) {
          for (let l = 0; l < levels; l++) {
            const m = masks[l], r = res[c][l], d = chans[c][l].d;
            for (let q = 0; q < m.length; q++) if (m[q]) r[q] = d[q];
          }
          const tp = top[c], d = chans[c][levels].d;
          for (let q = 0; q < tp.length; q++) tp[q] += d[q];
        }
      }
      progress(A0 + 0.6 * (i + 1) / n, `Fusion pyramidale ${i + 1}/${n}`);
    }
    // reconstruction
    const dims2 = [];
    { let w = W, h = H; for (let l = 0; l < levels; l++) { dims2.push([w, h]); w = (w + 1) >> 1; h = (h + 1) >> 1; } dims2.push([w, h]); }
    for (let c = 0; c < 3; c++) {
      let cur = top[c].map((v) => v / n);
      for (let l = levels - 1; l >= 0; l--) {
        const [w, h] = dims2[l], [w2, h2] = dims2[l + 1];
        const up = expand(cur, w2, h2, w, h), r = res[c][l];
        for (let q = 0; q < up.length; q++) up[q] += r[q];
        cur = up;
      }
      for (let q = 0; q < N; q++) out[q * 4 + c] = cur[q];
    }
    for (let q = 0; q < N; q++) out[q * 4 + 3] = 255;
    // carte "quelle image" a partir du niveau fin, pour la visualisation : approximative
    depthMap = null;
  } else {
    // ---------- 2a/2c. profondeur ou ponderee : calcul par bandes, en parallele ----------
    const base = { blobs, dims, T: Tplain, gains, W, H };
    const isW = o.method === "weighted";
    const FR = isW ? smoothR * 3 : smoothR;
    const ghost = !isW && o.ghost !== "off" ? (o.ghost || "auto") : null;
    const GR = Math.max(3, Math.round(W / 150));   // rayon du flou de comparaison (x2 passes)
    const bands = makeBands(H, pool.size, Math.max(3 * FR + 4, ghost ? 2 * GR + 4 : 0));
    const total = bands.length * n;
    let ticks = 0;
    const tickA = () => progress(A0 + (isW ? 0.6 : 0.33) * (++ticks) / total, isW ? "Fusion" : "Netteté");
    const res1 = await Promise.all(bands.map((bd) =>
      pool.run(isW ? "weightedBand" : "depthBand", Object.assign({}, base, bd, { FR, ref, GR, ghost, bad, lw, lh }), [], tickA)));
    const D = new Float32Array(N);
    bands.forEach((bd, k) => D.set(res1[k].D, bd.c0 * W));
    if (isW) {
      bands.forEach((bd, k) => out.set(res1[k].rgba, bd.c0 * W * 4));
      depthMap = D;
    } else {
      const C = new Float32Array(N);
      bands.forEach((bd, k) => C.set(res1[k].M, bd.c0 * W));
      const MV = ghost ? new Float32Array(N) : null;
      if (ghost) bands.forEach((bd, k) => MV.set(res1[k].MV, bd.c0 * W));
      res1.length = 0;
      // confiance : forte la ou il y a du detail, faible dans les fonds unis / flous
      const sample = [];
      for (let q = 0; q < N; q += 61) sample.push(C[q]);
      sample.sort((x, y) => x - y);
      const thr = (sample[Math.floor(sample.length * (o.thrPct ?? 0.5))] || 1) * Math.pow(2, (o.threshold - 5) / 1.5);
      for (let q = 0; q < N; q++) { const c = C[q] / (C[q] + thr); C[q] = c * c; }
      // lissage guide par la confiance (multi-echelle) : les zones sans detail prennent
      // la profondeur de leur voisinage net -> pas de taches ni de bruit dans le flou
      progress(A0 + 0.34, "Carte de profondeur…");
      const num = new Float32Array(N), den = new Float32Array(N), tmp = new Float32Array(N);
      const radii = [Math.round(W / (o.bigDiv ?? 40) * (0.5 + o.smooth / 5)), Math.round(W / 200 * (0.5 + o.smooth / 5)), Math.max(1, Math.round(W / 1000 * (0.5 + o.smooth / 5)))];
      for (const r of radii) {
        for (let q = 0; q < N; q++) { num[q] = D[q] * C[q] + 1e-4 * ref; den[q] = C[q] + 1e-4; }
        boxBlur(num, W, H, r, tmp); boxBlur(den, W, H, r, tmp);
        boxBlur(num, W, H, r, tmp); boxBlur(den, W, H, r, tmp);
        const keep = r === radii[radii.length - 1] ? 0.6 : 1;   // dernier passage : garde la finesse
        for (let q = 0; q < N; q++) {
          const sm = num[q] / den[q], c = Math.min(1, C[q] * keep * 1.5);
          D[q] = sm + (D[q] - sm) * c;
        }
      }
      // zones en mouvement (mer, nuages, personnes, ou images qui ne se superposent pas) :
      // une seule image (la reference) au lieu d'un patchwork de plusieurs instants
      if (ghost) {
        const [t0, t1] = ghost === "strong" ? [3.5, 9] : [6, 14];
        // coeurs de mouvement fort (personne, ecume) : toujours une seule image chacun
        const core = new Float32Array(N);
        for (let q = 0; q < N; q++) core[q] = MV[q] > 24 ? 1 : 0;
        for (let q = 0; q < N; q++) { const v = (MV[q] - t0) / (t1 - t0); MV[q] = v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v); }
        const gr = Math.max(2, Math.round(W / 120));
        boxBlur(MV, W, H, gr, tmp); boxBlur(MV, W, H, gr, tmp);   // elargit et adoucit le masque
        boxBlur(core, W, H, gr, tmp);
        // image a utiliser : une seule par zone en mouvement (personne, vague...), celle qui est
        // la plus nette en moyenne sur cette zone -> un seul instant, sans raccord a l'interieur
        const mk = new Uint8Array(N);
        let moving = 0;
        for (let q = 0; q < N; q++) { MV[q] = Math.min(1, MV[q] * 2.5); if (MV[q] > 0.5) { mk[q] = core[q] > 0.05 ? 2 : 1; moving++; } }
        const lab = new Int32Array(N).fill(-1), vals = [], sizes = [], kinds = [], stackQ = new Int32Array(N);
        for (let q0 = 0; q0 < N; q0++) {
          if (!mk[q0] || lab[q0] >= 0) continue;
          const id = vals.length, cl = mk[q0];
          kinds.push(cl);
          let sp = 0, sw = 0, sd = 0;
          stackQ[sp++] = q0; lab[q0] = id;
          while (sp) {
            const q = stackQ[--sp], x = q % W;
            sd += D[q] * (C[q] + 1e-3); sw += C[q] + 1e-3;
            if (x > 0 && mk[q - 1] === cl && lab[q - 1] < 0) { lab[q - 1] = id; stackQ[sp++] = q - 1; }
            if (x < W - 1 && mk[q + 1] === cl && lab[q + 1] < 0) { lab[q + 1] = id; stackQ[sp++] = q + 1; }
            if (q >= W && mk[q - W] === cl && lab[q - W] < 0) { lab[q - W] = id; stackQ[sp++] = q - W; }
            if (q + W < N && mk[q + W] === cl && lab[q + W] < 0) { lab[q + W] = id; stackQ[sp++] = q + W; }
          }
          vals.push(Math.round(sd / sw));
          sizes.push(0);
        }
        for (let q = 0; q < N; q++) if (lab[q] >= 0) sizes[lab[q]]++;
        // grande zone (mer entiere, sable qui bouge par parallaxe...) : une image par secteur, d'apres la
        // profondeur a grande echelle, pour que le premier plan reste net ; petite zone : une seule image
        let Dm = null;
        const big = sizes.map((z, k) => z > N * (kinds[k] === 2 ? 0.15 : 0.03));
        if (big.some(Boolean)) {
          const Rm = Math.max(4, Math.round(W / 30));
          Dm = new Float32Array(N);
          for (let q = 0; q < N; q++) { num[q] = D[q] * C[q] + 1e-4 * ref; den[q] = C[q] + 1e-4; }
          boxBlur(num, W, H, Rm, tmp); boxBlur(den, W, H, Rm, tmp); boxBlur(num, W, H, Rm, tmp); boxBlur(den, W, H, Rm, tmp);
          for (let q = 0; q < N; q++) Dm[q] = Math.round(num[q] / den[q]);
          boxBlur(Dm, W, H, Math.max(2, Math.round(W / 400)), tmp);
        }
        // bordure adoucie : la valeur de la zone voisine s'etend dans le fondu
        const valAt = (q) => (big[lab[q]] ? Dm[q] : vals[lab[q]]);
        for (let q = 0; q < N; q++) { const in_ = lab[q] >= 0; num[q] = in_ ? valAt(q) : 0; den[q] = in_ ? 1 : 0; }
        boxBlur(num, W, H, gr, tmp); boxBlur(den, W, H, gr, tmp);
        for (let q = 0; q < N; q++) {
          const m = MV[q];
          if (m <= 0) continue;
          const v = lab[q] >= 0 ? valAt(q) : den[q] > 1e-3 ? num[q] / den[q] : D[q];
          D[q] = D[q] * (1 - m) + v * m;
        }
        report.motion = moving / N;
      }
      depthMap = D;
      // passe 2 : composition par bandes (sans marge : chaque pixel ne depend que de lui-meme)
      ticks = 0;
      const tickB = () => progress(A0 + 0.38 + 0.25 * (++ticks) / total, "Composition");
      const res2 = await Promise.all(bands.map((bd) => pool.run("compositeBand",
        Object.assign({}, base, { ys: bd.c0, ye: bd.c1, D: D.subarray(bd.c0 * W, bd.c1 * W).slice(), tw: o.transition, bad, lw, lh }), [], tickB)));
      bands.forEach((bd, k) => out.set(res2[k].rgba, bd.c0 * W * 4));
    }
  }

  // ---------- 3. accentuation finale ----------
  if (o.sharpen > 0) {
    progress(0.96, "Accentuation…");
    const ch = new Float32Array(N), bl = new Float32Array(N), tmp = new Float32Array(N);
    for (let c = 0; c < 3; c++) {
      for (let q = 0; q < N; q++) ch[q] = bl[q] = out[q * 4 + c];
      boxBlur(bl, W, H, 1, tmp);
      for (let q = 0; q < N; q++) out[q * 4 + c] = ch[q] + o.sharpen * (ch[q] - bl[q]);
    }
  }

  // ---------- 4. recadrage ----------
  let x0 = 0, y0 = 0, x1 = W, y1 = H;
  if (o.crop && o.align !== "none") {
    for (const t of T) {
      const m = inv(t), P = (u, v) => [m[0][0] * (u - cx - t.tx) + m[0][1] * (v - cy - t.ty) + cx, m[1][0] * (u - cx - t.tx) + m[1][1] * (v - cy - t.ty) + cy];
      const tl = P(0, 0), tr = P(W, 0), bl = P(0, H), br = P(W, H);
      x0 = Math.max(x0, tl[0], bl[0]); x1 = Math.min(x1, tr[0], br[0]);
      y0 = Math.max(y0, tl[1], tr[1]); y1 = Math.min(y1, bl[1], br[1]);
    }
    x0 = Math.ceil(x0) + 2; y0 = Math.ceil(y0) + 2; x1 = Math.floor(x1) - 2; y1 = Math.floor(y1) - 2;
    if (x1 - x0 < W * 0.5 || y1 - y0 < H * 0.5) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
  }
  const cw = x1 - x0, chh = y1 - y0;
  let rgba = out;
  if (cw !== W || chh !== H) {
    rgba = new Uint8ClampedArray(cw * chh * 4);
    for (let y = 0; y < chh; y++) rgba.set(out.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + cw) * 4), y * cw * 4);
  }

  // ---------- carte de profondeur (proche = chaud, loin = froid) ----------
  const ds = Math.min(1, 900 / Math.max(cw, chh)), dw = Math.max(1, Math.round(cw * ds)), dh = Math.max(1, Math.round(chh * ds));
  const depth = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const j = (y * dw + x) * 4;
    if (!depthMap) { depth[j + 3] = 255; continue; }
    const q = Math.floor(y / ds + y0) * W + Math.floor(x / ds + x0);
    const t = n > 1 ? depthMap[q] / (n - 1) : 0;
    depth[j] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 1)));
    depth[j + 1] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 2)));
    depth[j + 2] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 3)));
    depth[j + 3] = 255;
  }
  progress(1, "Terminé");
  return { rgba, width: cw, height: chh, depth, dw, dh, hasDepth: !!depthMap, transforms: T, report, srcW: W0, srcH: H0 };
}

// nettete locale : energie du laplacien, lissee
function focusInto(px, L, F, W, H, R, tmp) {
  grayInto(px, L);
  F.fill(0);
  for (let y = 1; y < H - 1; y++) {
    const o = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = o + x;
      if (px[i * 4 + 3] < 250) continue;          // bords vides apres alignement
      const lap = 4 * L[i] - L[i - 1] - L[i + 1] - L[i - W] - L[i + W];
      F[i] = lap * lap;
    }
  }
  gauss(F, W, H, R, tmp);
  return F;
}
