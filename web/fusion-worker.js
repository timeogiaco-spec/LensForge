// LensForge - fusion d'expositions (HDR) et assemblage de panorama, dans un fil à part.
//  HDR : méthode de Mertens (contraste, saturation, bonne exposition), mélange par pyramides : naturel, sans halo.
//  Panorama : les photos se recouvrent (balayage horizontal ou vertical) ; décalage trouvé automatiquement,
//  raccords fondus. Pas de correction de perspective : pour un panorama « simple » (trépied ou main stable).
"use strict";

const post = (type, data) => self.postMessage(Object.assign({ type }, data));
const progress = (p, text) => post("progress", { p, text });

async function load(src, maxSize) {
  const blob = await (await fetch(src)).blob();
  let bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = new OffscreenCanvas(w, h), x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high";
  x.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { w, h, px: x.getImageData(0, 0, w, h).data };
}
const gray = (px, n) => { const g = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2]) / 255; return g; };

// ---- pyramides ----
function reduce(src, w, h) {
  const w2 = (w + 1) >> 1, h2 = (h + 1) >> 1, o = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0, c = 0;
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
      const yy = Math.min(h - 1, Math.max(0, 2 * y + dy)), xx = Math.min(w - 1, Math.max(0, 2 * x + dx));
      const k = (dx === -1 || dx === 2 ? 1 : 3) * (dy === -1 || dy === 2 ? 1 : 3);
      s += src[yy * w + xx] * k; c += k;
    }
    o[y * w2 + x] = s / c;
  }
  return o;
}
function expand(src, w2, h2, w, h) {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2)), y0 = Math.floor(fy), y1 = Math.min(h2 - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), x0 = Math.floor(fx), x1 = Math.min(w2 - 1, x0 + 1), tx = fx - x0;
      o[y * w + x] = (src[y0 * w2 + x0] * (1 - tx) + src[y0 * w2 + x1] * tx) * (1 - ty) + (src[y1 * w2 + x0] * (1 - tx) + src[y1 * w2 + x1] * tx) * ty;
    }
  }
  return o;
}
function dimsOf(w, h, levels) { const d = [[w, h]]; for (let l = 0; l < levels; l++) { w = (w + 1) >> 1; h = (h + 1) >> 1; d.push([w, h]); } return d; }
function gaussPyr(a, dims) { const p = [a]; for (let l = 1; l < dims.length; l++) p.push(reduce(p[l - 1], dims[l - 1][0], dims[l - 1][1])); return p; }
function lapPyr(a, dims) {
  const g = gaussPyr(a, dims), out = [];
  for (let l = 0; l < dims.length - 1; l++) {
    const up = expand(g[l + 1], dims[l + 1][0], dims[l + 1][1], dims[l][0], dims[l][1]), d = g[l];
    for (let q = 0; q < d.length; q++) up[q] = d[q] - up[q];
    out.push(up);
  }
  out.push(g[dims.length - 1]);
  return out;
}

// ---- recalage par translation (images d'exposition différente : on compare les contours) ----
function edges(g, w, h) {
  const e = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    e[i] = Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]);
  }
  let m = 0; for (const v of e) m += v; m /= e.length || 1;
  for (let i = 0; i < e.length; i++) e[i] -= m;
  return e;
}
function shrink(g, w, h, k) {
  const w2 = Math.max(8, Math.round(w / k)), h2 = Math.max(8, Math.round(h / k)), o = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0, c = 0;
    const y0 = Math.floor(y * h / h2), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / h2)), x0 = Math.floor(x * w / w2), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / w2));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += g[yy * w + xx]; c++; }
    o[y * w2 + x] = s / c;
  }
  return { g: o, w: w2, h: h2 };
}
// score de ressemblance (corrélation normalisée) de b décalé de (dx, dy) sur a, sur leur partie commune
function ncc(a, b, w, h, dx, dy, minOverlap) {
  const x0 = Math.max(0, dx), x1 = Math.min(w, w + dx), y0 = Math.max(0, dy), y1 = Math.min(h, h + dy);
  if ((x1 - x0) * (y1 - y0) < minOverlap) return -2;
  let sab = 0, saa = 0, sbb = 0, sa = 0, sb = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const va = a[y * w + x], vb = b[(y - dy) * w + (x - dx)];
    sab += va * vb; saa += va * va; sbb += vb * vb; sa += va; sb += vb; n++;
  }
  const cov = sab - sa * sb / n, d = Math.sqrt(Math.max(1e-12, (saa - sa * sa / n) * (sbb - sb * sb / n)));
  return cov / d;
}
// décalage de b par rapport à a : recherche grossière puis affinage (pyramide)
function findShift(ga, gb, w, h, rangeX, rangeY, minFrac) {
  const levels = [16, 8, 4, 2, 1].filter((k) => Math.min(w, h) / k >= 24);
  let best = null;
  for (const k of levels) {
    const A = shrink(ga, w, h, k), B = shrink(gb, w, h, k);
    const ea = edges(A.g, A.w, A.h), eb = edges(B.g, B.w, B.h);
    const minOv = A.w * A.h * minFrac;
    let cx, cy, rx, ry;
    if (!best) { cx = 0; cy = 0; rx = Math.round(rangeX * A.w); ry = Math.round(rangeY * A.h); }
    else { cx = Math.round(best[0] * A.w / w); cy = Math.round(best[1] * A.h / h); rx = 3; ry = 3; }
    let bs = -3, bx = cx, by = cy;
    const step = !best && rx * ry > 4000 ? 2 : 1;
    for (let dy = cy - ry; dy <= cy + ry; dy += step) for (let dx = cx - rx; dx <= cx + rx; dx += step) {
      const s = ncc(ea, eb, A.w, A.h, dx, dy, minOv);
      if (s > bs) { bs = s; bx = dx; by = dy; }
    }
    best = [bx * w / A.w, by * h / A.h, bs];
  }
  return { dx: Math.round(best[0]), dy: Math.round(best[1]), score: best[2] };
}
function shifted(px, w, h, dx, dy) {   // image décalée (bords : pixels répétés)
  const o = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(h - 1, Math.max(0, y - dy));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(w - 1, Math.max(0, x - dx)), i = (y * w + x) * 4, j = (sy * w + sx) * 4;
      o[i] = px[j]; o[i + 1] = px[j + 1]; o[i + 2] = px[j + 2]; o[i + 3] = 255;
    }
  }
  return o;
}

// ---- HDR (fusion d'expositions) ----
async function hdr(o) {
  const n = o.sources.length;
  if (n < 2) throw new Error("Il faut au moins 2 photos.");
  let ref = null, refG = null, W = 0, H = 0, dims = null, acc = null, wacc = null;
  const sat = o.saturation ?? 1, cw = o.contrastW ?? 1, ew = o.exposureW ?? 1;
  for (let i = 0; i < n; i++) {
    progress(0.05 + 0.85 * i / n, `Photo ${i + 1}/${n}`);
    const im = await load(o.sources[i], o.maxSize || 3000);
    if (!ref) { ref = im; W = im.w; H = im.h; refG = gray(im.px, W * H); }
    else if (im.w !== W || im.h !== H) throw new Error("Les photos n'ont pas toutes la même taille.");
    let px = im.px;
    if (i > 0 && o.align !== false) {
      const s = findShift(refG, gray(px, W * H), W, H, 0.06, 0.06, 0.6);
      if (s.dx || s.dy) px = shifted(px, W, H, s.dx, s.dy);
    }
    const N = W * H, g = gray(px, N), wt = new Float32Array(N), R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);
    for (let q = 0, j = 0; q < N; q++, j += 4) {
      const r = px[j] / 255, gg = px[j + 1] / 255, b = px[j + 2] / 255;
      R[q] = r; G[q] = gg; B[q] = b;
      const x = q % W, y = (q / W) | 0;
      const lap = x > 0 && x < W - 1 && y > 0 && y < H - 1 ? Math.abs(4 * g[q] - g[q - 1] - g[q + 1] - g[q - W] - g[q + W]) : 0;
      const m = (r + gg + b) / 3, sd = Math.sqrt(((r - m) ** 2 + (gg - m) ** 2 + (b - m) ** 2) / 3);
      const ex = Math.exp(-((r - 0.5) ** 2 + (gg - 0.5) ** 2 + (b - 0.5) ** 2) / (2 * 0.2 * 0.2));
      wt[q] = Math.pow(lap + 1e-3, cw) * Math.pow(sd + 1e-3, sat) * Math.pow(ex + 1e-6, ew) + 1e-12;
    }
    if (!dims) { const lv = Math.max(3, Math.floor(Math.log2(Math.min(W, H))) - 3); dims = dimsOf(W, H, lv); }
    const gw = gaussPyr(wt, dims), lr = lapPyr(R, dims), lg = lapPyr(G, dims), lb = lapPyr(B, dims);
    if (!acc) { acc = [lr, lg, lb].map((p) => p.map((lv) => new Float32Array(lv.length))); wacc = gw.map((lv) => new Float32Array(lv.length)); }
    for (let l = 0; l < dims.length; l++) {
      const wl = gw[l], wa = wacc[l];
      for (let c = 0; c < 3; c++) { const src = [lr, lg, lb][c][l], dst = acc[c][l]; for (let q = 0; q < wl.length; q++) dst[q] += wl[q] * src[q]; }
      for (let q = 0; q < wl.length; q++) wa[q] += wl[q];
    }
  }
  progress(0.92, "Assemblage…");
  const out = new Uint8ClampedArray(W * H * 4);
  for (let c = 0; c < 3; c++) {
    const L = dims.length - 1;
    let cur = acc[c][L].map((v, q) => v / wacc[L][q]);
    for (let l = L - 1; l >= 0; l--) {
      const up = expand(cur, dims[l + 1][0], dims[l + 1][1], dims[l][0], dims[l][1]), a = acc[c][l], wa = wacc[l];
      for (let q = 0; q < up.length; q++) up[q] += a[q] / wa[q];
      cur = up;
    }
    for (let q = 0; q < W * H; q++) out[q * 4 + c] = cur[q] * 255;
  }
  for (let q = 0; q < W * H; q++) out[q * 4 + 3] = 255;
  return { rgba: out, width: W, height: H };
}

// ---- panorama ----
async function pano(o) {
  const n = o.sources.length;
  if (n < 2) throw new Error("Il faut au moins 2 photos.");
  const ims = [];
  for (let i = 0; i < n; i++) { progress(0.03 + 0.3 * i / n, `Chargement ${i + 1}/${n}`); ims.push(await load(o.sources[i], o.maxSize || 2400)); }
  const W = ims[0].w, H = ims[0].h;
  if (ims.some((im) => im.w !== W || im.h !== H)) throw new Error("Les photos n'ont pas toutes la même taille.");
  const dir = o.direction || "h";
  const pos = [[0, 0]];
  let weak = 0;
  for (let i = 1; i < n; i++) {
    progress(0.35 + 0.35 * i / n, `Raccord ${i}/${n - 1}`);
    const s = findShift(gray(ims[i - 1].px, W * H), gray(ims[i].px, W * H), W, H, dir === "v" ? 0.15 : 0.92, dir === "v" ? 0.92 : 0.15, 0.08);
    if (s.score < 0.25) weak++;
    pos.push([pos[i - 1][0] + s.dx, pos[i - 1][1] + s.dy]);
  }
  const minX = Math.min(...pos.map((p) => p[0])), minY = Math.min(...pos.map((p) => p[1]));
  const maxX = Math.max(...pos.map((p) => p[0])) + W, maxY = Math.max(...pos.map((p) => p[1])) + H;
  const OW = maxX - minX, OH = maxY - minY;
  if (OW * OH > 120e6) throw new Error("Panorama trop grand : réduis la taille de travail.");
  const acc = new Float32Array(OW * OH * 3), wsum = new Float32Array(OW * OH);
  for (let i = 0; i < n; i++) {
    progress(0.72 + 0.22 * i / n, `Fusion ${i + 1}/${n}`);
    const ox = pos[i][0] - minX, oy = pos[i][1] - minY, px = ims[i].px;
    for (let y = 0; y < H; y++) {
      const wy = Math.min(y + 1, H - y) / (H / 2);
      for (let x = 0; x < W; x++) {
        const wx = Math.min(x + 1, W - x) / (W / 2), wgt = Math.pow(Math.min(wx, wy), 1.5) + 1e-6;
        const q = (oy + y) * OW + ox + x, j = (y * W + x) * 4;
        acc[q * 3] += px[j] * wgt; acc[q * 3 + 1] += px[j + 1] * wgt; acc[q * 3 + 2] += px[j + 2] * wgt; wsum[q] += wgt;
      }
    }
    ims[i].px = null;
  }
  // recadrage automatique : la plus grande bande pleine (sans coins vides)
  let cx0 = 0, cy0 = 0, cx1 = OW, cy1 = OH;
  if (o.crop !== false) {
    if (dir === "h") { cy0 = Math.max(...pos.map((p) => p[1])) - minY; cy1 = Math.min(...pos.map((p) => p[1])) - minY + H; }
    else { cx0 = Math.max(...pos.map((p) => p[0])) - minX; cx1 = Math.min(...pos.map((p) => p[0])) - minX + W; }
    if (cy1 - cy0 < H * 0.5 || cx1 - cx0 < W * 0.5) { cx0 = 0; cy0 = 0; cx1 = OW; cy1 = OH; }
  }
  const w = cx1 - cx0, h = cy1 - cy0, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y + cy0) * OW + x + cx0, s = wsum[q], j = (y * w + x) * 4;
    if (s > 0) { out[j] = acc[q * 3] / s; out[j + 1] = acc[q * 3 + 1] / s; out[j + 2] = acc[q * 3 + 2] / s; }
    out[j + 3] = 255;
  }
  return { rgba: out, width: w, height: h, weak };
}

self.onmessage = async (e) => {
  const d = e.data || {};
  try {
    const t0 = performance.now();
    const r = d.mode === "pano" ? await pano(d) : await hdr(d);
    progress(1, "Terminé");
    self.postMessage({ type: "done", rgba: r.rgba, width: r.width, height: r.height, weak: r.weak || 0, ms: performance.now() - t0 }, [r.rgba.buffer]);
  } catch (err) {
    post("error", { message: (err && err.message) || String(err) });
  }
};
