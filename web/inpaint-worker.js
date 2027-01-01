// Lumix Studio - remplissage intelligent (gomme / agrandissement)
// Methode : PatchMatch multi-echelle (on cherche, pour chaque morceau du trou, le morceau le plus
// ressemblant ailleurs dans l'image, puis on reconstruit par vote). Le calcul se fait a taille
// reduite si besoin, puis les details sont recopies en pleine resolution.
"use strict";

const R = 3;            // rayon des morceaux (7 x 7 pixels)
let seed = 12345;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

self.onmessage = (e) => {
  try {
    const { rgba, w, h, mask, maxSide = 1000 } = e.data;
    const out = inpaint(new Uint8ClampedArray(rgba), w, h, mask, maxSide);
    self.postMessage({ rgba: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};

function inpaint(rgba, w, h, mask, maxSide) {
  let holes = 0;
  for (let i = 0; i < mask.length; i++) holes += mask[i];
  if (!holes) return rgba;
  const k = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(70000 / holes));
  if (k >= 0.999) {
    const res = solve(toFloat(rgba), w, h, mask);
    return finish(rgba, fromFloat(res.img, w, h), mask, w, h);
  }
  // taille de travail reduite
  const w2 = Math.max(16, Math.round(w * k)), h2 = Math.max(16, Math.round(h * k));
  const small = resize(toFloat(rgba), w, h, w2, h2), m2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) m2[Math.min(h2 - 1, Math.floor(y * h2 / h)) * w2 + Math.min(w2 - 1, Math.floor(x * w2 / w))] = 1;
  const res = solve(small, w2, h2, m2);
  // pleine resolution : on suit les correspondances trouvees et on recopie les vrais pixels
  const up = fromFloat(resize(res.img, w2, h2, w, h), w, h);
  const full = new Uint8ClampedArray(rgba);
  const sx = w2 / w, sy = h2 / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!mask[p]) continue;
    let r = 0, g = 0, b = 0, n = 0;
    const cx = Math.min(w2 - 1, Math.floor(x * sx)), cy = Math.min(h2 - 1, Math.floor(y * sy));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const ux = cx + dx, uy = cy + dy;
      if (ux < 0 || uy < 0 || ux >= w2 || uy >= h2) continue;
      const c = uy * w2 + ux;
      if (res.nnfX[c] < 0) continue;
      const vx = (res.nnfX[c] - ux) / sx, vy = (res.nnfY[c] - uy) / sy;
      const qx = Math.round(x + vx), qy = Math.round(y + vy);
      if (qx < 0 || qy < 0 || qx >= w || qy >= h || mask[qy * w + qx]) continue;
      const q = (qy * w + qx) * 4;
      r += rgba[q]; g += rgba[q + 1]; b += rgba[q + 2]; n++;
    }
    const o = p * 4;
    if (n) { full[o] = r / n; full[o + 1] = g / n; full[o + 2] = b / n; }
    else { full[o] = up[o]; full[o + 1] = up[o + 1]; full[o + 2] = up[o + 2]; }
    full[o + 3] = 255;
  }
  // melange : details recopies + couleurs moyennes de la solution (evite les ecarts de teinte)
  const lowF = boxRGB(full, w, h, Math.max(2, Math.round(2 / k)));
  const lowU = boxRGB(up, w, h, Math.max(2, Math.round(2 / k)));
  for (let p = 0; p < w * h; p++) if (mask[p]) for (let c = 0; c < 3; c++) { const o = p * 4 + c; full[o] = full[o] - lowF[o] + lowU[o]; }
  return finish(rgba, full, mask, w, h);
}

// bord adouci entre l'original et la zone reconstruite
function finish(orig, filled, mask, w, h) {
  const soft = new Float32Array(w * h), tmp = new Float32Array(w * h);
  for (let i = 0; i < mask.length; i++) soft[i] = mask[i];
  box(soft, w, h, 2, tmp);
  const out = new Uint8ClampedArray(orig);
  for (let p = 0; p < w * h; p++) {
    const a = mask[p] ? 1 : Math.min(1, soft[p] * 1.6);
    if (a <= 0) continue;
    const o = p * 4;
    for (let c = 0; c < 3; c++) out[o + c] = orig[o + c] * (1 - a) + filled[o + c] * a;
    out[o + 3] = 255;
  }
  return out;
}

// ------------------------------------------------------------- coeur multi-echelle
function solve(img0, w0, h0, mask0) {
  const levels = [{ img: img0, w: w0, h: h0, mask: mask0 }];
  while (levels.length < 8) {
    const L = levels[levels.length - 1];
    if (Math.min(L.w, L.h) < 120) break;   // le niveau le plus grossier garde les details fins (bandes etroites)
    levels.push(down(L));
  }
  let prev = null;
  for (let li = levels.length - 1; li >= 0; li--) {
    const L = levels[li], { w, h, mask } = L, n = w * h;
    const J = L.img.slice();
    // zone cible : trou elargi du rayon des morceaux
    const target = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x])
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < h && xx < w) target[yy * w + xx] = 1; }
    // sources valides : morceaux entierement connus
    const sat = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += mask[y * w + x]; sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row; } }
    const valid = new Uint8Array(n), vlist = [];
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
      const s = sat[(y + R + 1) * (w + 1) + x + R + 1] - sat[(y - R) * (w + 1) + x + R + 1] - sat[(y + R + 1) * (w + 1) + x - R] + sat[(y - R) * (w + 1) + x - R];
      if (!s) { valid[y * w + x] = 1; vlist.push(y * w + x); }
    }
    if (!vlist.length) { diffuse(J, w, h, mask); return { img: J, nnfX: new Int32Array(n).fill(-1), nnfY: new Int32Array(n).fill(-1) }; }
    // initialisation du trou
    if (!prev) diffuse(J, w, h, mask);
    else {
      const up = resize(prev.img, prev.w, prev.h, w, h);
      for (let p = 0; p < n; p++) if (mask[p]) { J[p * 3] = up[p * 3]; J[p * 3 + 1] = up[p * 3 + 1]; J[p * 3 + 2] = up[p * 3 + 2]; }
    }
    const nnfX = new Int32Array(n).fill(-1), nnfY = new Int32Array(n).fill(-1), dist = new Float32Array(n);
    const tlist = [];
    for (let p = 0; p < n; p++) if (target[p]) tlist.push(p);
    const randValid = () => vlist[(rnd() * vlist.length) | 0];
    for (const p of tlist) {
      const x = p % w, y = (p / w) | 0;
      let q = -1;
      if (prev) {
        const cx = Math.min(prev.w - 1, x >> 1), cy = Math.min(prev.h - 1, y >> 1), c = cy * prev.w + cx;
        if (prev.nnfX[c] >= 0) {
          const qx = Math.min(w - 1 - R, Math.max(R, prev.nnfX[c] * 2 + (x & 1))), qy = Math.min(h - 1 - R, Math.max(R, prev.nnfY[c] * 2 + (y & 1)));
          if (valid[qy * w + qx]) q = qy * w + qx;
        }
      }
      if (q < 0) q = randValid();
      nnfX[p] = q % w; nnfY[p] = (q / w) | 0;
      dist[p] = pdist(J, w, h, x, y, nnfX[p], nnfY[p], Infinity);
    }
    const em = li === 0 ? 3 : 5;
    for (let it = 0; it < em; it++) {
      const passes = it === 0 ? 4 : 2;
      for (let ps = 0; ps < passes; ps++) patchmatch(J, w, h, tlist, nnfX, nnfY, dist, valid, ps % 2 === 1);
      vote(J, w, h, mask, tlist, nnfX, nnfY, dist);
      for (const p of tlist) dist[p] = pdist(J, w, h, p % w, (p / w) | 0, nnfX[p], nnfY[p], Infinity);
    }
    prev = { img: J, w, h, nnfX, nnfY };
  }
  return prev;
}

function pdist(J, w, h, px, py, qx, qy, cut) {
  let d = 0, n = 0;
  for (let dy = -R; dy <= R; dy++) {
    const ay = py + dy;
    if (ay < 0 || ay >= h) continue;
    const by = qy + dy;
    for (let dx = -R; dx <= R; dx++) {
      const ax = px + dx;
      if (ax < 0 || ax >= w) continue;
      const a = (ay * w + ax) * 3, b = (by * w + qx + dx) * 3;
      const r = J[a] - J[b], g = J[a + 1] - J[b + 1], bl = J[a + 2] - J[b + 2];
      d += r * r + g * g + bl * bl; n++;
    }
    if (d > cut * 49) break;
  }
  return n ? d / n : Infinity;
}

function patchmatch(J, w, h, tlist, nnfX, nnfY, dist, valid, reverse) {
  const n = tlist.length, step = reverse ? -1 : 1, start = reverse ? n - 1 : 0, M = Math.max(w, h);
  for (let k = start; k >= 0 && k < n; k += step) {
    const p = tlist[k], x = p % w, y = (p / w) | 0;
    let bx = nnfX[p], by = nnfY[p], bd = dist[p];
    const tryQ = (qx, qy) => {
      if (qx < R || qy < R || qx >= w - R || qy >= h - R || !valid[qy * w + qx] || (qx === bx && qy === by)) return;
      const d = pdist(J, w, h, x, y, qx, qy, bd);
      if (d < bd) { bd = d; bx = qx; by = qy; }
    };
    // propagation depuis les voisins deja traites
    const nx = x - step, ny = y - step;
    if (nx >= 0 && nx < w) { const nb = y * w + nx; if (nnfX[nb] >= 0) tryQ(nnfX[nb] + step, nnfY[nb]); }
    if (ny >= 0 && ny < h) { const nb = ny * w + x; if (nnfX[nb] >= 0) tryQ(nnfX[nb], nnfY[nb] + step); }
    // recherche aleatoire autour de la meilleure correspondance
    for (let r = M; r >= 1; r >>= 1) tryQ(bx + Math.round((rnd() * 2 - 1) * r), by + Math.round((rnd() * 2 - 1) * r));
    nnfX[p] = bx; nnfY[p] = by; dist[p] = bd;
  }
}

function vote(J, w, h, mask, tlist, nnfX, nnfY, dist) {
  const n = w * h, acc = new Float32Array(n * 3), ws = new Float32Array(n);
  const ds = tlist.map((p) => dist[p]).filter(isFinite).sort((a, b) => a - b);
  const s2 = Math.max(1e-3, ds[Math.floor(ds.length * 0.75)] || 1);
  for (const c of tlist) {
    const cx = c % w, cy = (c / w) | 0, qx = nnfX[c], qy = nnfY[c];
    const wt = Math.exp(-dist[c] / (2 * s2));
    for (let dy = -R; dy <= R; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const px = cx + dx;
        if (px < 0 || px >= w) continue;
        const p = py * w + px;
        if (!mask[p]) continue;
        const s = ((qy + dy) * w + qx + dx) * 3;
        acc[p * 3] += J[s] * wt; acc[p * 3 + 1] += J[s + 1] * wt; acc[p * 3 + 2] += J[s + 2] * wt; ws[p] += wt;
      }
    }
  }
  for (let p = 0; p < n; p++) if (mask[p] && ws[p] > 0) { J[p * 3] = acc[p * 3] / ws[p]; J[p * 3 + 1] = acc[p * 3 + 1] / ws[p]; J[p * 3 + 2] = acc[p * 3 + 2] / ws[p]; }
}

// remplissage initial "en pelures d'oignon" depuis les bords du trou
function diffuse(J, w, h, mask) {
  const known = new Uint8Array(w * h);
  let todo = 0;
  for (let i = 0; i < known.length; i++) { known[i] = mask[i] ? 0 : 1; todo += mask[i]; }
  let guard = 0;
  while (todo > 0 && guard++ < 4000) {
    const add = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (known[p]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!known[q]) continue;
        r += J[q * 3]; g += J[q * 3 + 1]; b += J[q * 3 + 2]; n++;
      }
      if (n) add.push([p, r / n, g / n, b / n]);
    }
    if (!add.length) break;
    for (const [p, r, g, b] of add) { J[p * 3] = r; J[p * 3 + 1] = g; J[p * 3 + 2] = b; known[p] = 1; todo--; }
  }
}

// ------------------------------------------------------------- outils
function down(L) {
  const w2 = (L.w + 1) >> 1, h2 = (L.h + 1) >> 1, img = new Float32Array(w2 * h2 * 3), mask = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let r = 0, g = 0, b = 0, n = 0, hole = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const xx = Math.min(L.w - 1, 2 * x + dx), yy = Math.min(L.h - 1, 2 * y + dy), p = yy * L.w + xx;
      if (L.mask[p]) { hole = 1; continue; }
      r += L.img[p * 3]; g += L.img[p * 3 + 1]; b += L.img[p * 3 + 2]; n++;
    }
    const q = y * w2 + x;
    mask[q] = hole;
    if (n) { img[q * 3] = r / n; img[q * 3 + 1] = g / n; img[q * 3 + 2] = b / n; }
  }
  return { img, w: w2, h: h2, mask };
}
function toFloat(rgba) { const n = rgba.length / 4, f = new Float32Array(n * 3); for (let i = 0; i < n; i++) { f[i * 3] = rgba[i * 4]; f[i * 3 + 1] = rgba[i * 4 + 1]; f[i * 3 + 2] = rgba[i * 4 + 2]; } return f; }
function fromFloat(f, w, h) { const o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { o[i * 4] = f[i * 3]; o[i * 4 + 1] = f[i * 3 + 1]; o[i * 4 + 2] = f[i * 3 + 2]; o[i * 4 + 3] = 255; } return o; }
function resize(f, w, h, w2, h2) {   // bilineaire, RGB flottant
  const o = new Float32Array(w2 * h2 * 3);
  for (let y = 0; y < h2; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / h2 - 0.5)), y0 = Math.min(h - 2, fy | 0), ty = fy - y0;
    for (let x = 0; x < w2; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / w2 - 0.5)), x0 = Math.min(w - 2, fx | 0), tx = fx - x0;
      const a = (y0 * w + x0) * 3, b = a + 3, c = a + w * 3, d = c + 3, q = (y * w2 + x) * 3;
      for (let k = 0; k < 3; k++) o[q + k] = (f[a + k] * (1 - tx) + f[b + k] * tx) * (1 - ty) + (f[c + k] * (1 - tx) + f[d + k] * tx) * ty;
    }
  }
  return o;
}
function box(src, w, h, r, tmp) {
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) { const o = y * w; let acc = src[o] * (r + 1); for (let x = 1; x <= r; x++) acc += src[o + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = acc / d; acc += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)]; } }
  for (let x = 0; x < w; x++) { let acc = tmp[x] * (r + 1); for (let y = 1; y <= r; y++) acc += tmp[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) { src[y * w + x] = acc / d; acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x]; } }
  return src;
}
function boxRGB(rgba, w, h, r) {
  const n = w * h, out = new Float32Array(n * 4), ch = new Float32Array(n), tmp = new Float32Array(n);
  for (let c = 0; c < 3; c++) { for (let i = 0; i < n; i++) ch[i] = rgba[i * 4 + c]; box(ch, w, h, r, tmp); for (let i = 0; i < n; i++) out[i * 4 + c] = ch[i]; }
  return out;
}
