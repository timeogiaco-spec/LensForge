// LensForge - editeur photo (etat, geometrie, historique, rendu, export)
"use strict";

const ED_SLIDERS = {
  adjust: [["brightness", "Luminosité", -1, 1], ["exposure", "Exposition", -2, 2], ["contrast", "Contraste", -1, 1], ["saturation", "Saturation", -1, 1],
    ["ambiance", "Ambiance", -1, 1], ["highlights", "Hautes lumières", -1, 1], ["shadows", "Ombres", -1, 1], ["warmth", "Chaleur", -1, 1],
    ["vibrance", "Vibrance", -1, 1], ["blacks", "Noirs", -1, 1], ["whites", "Blancs", -1, 1]],
  details: [["structure", "Structure", -1, 1], ["sharpen", "Netteté", 0, 1.5], ["denoise", "Réduction du bruit", 0, 1]],
};

function edDefaultState() {
  const curve = () => [[0, 0], [1, 1]];
  const hsl = {};
  HSL_BANDS.forEach((b) => (hsl[b.k] = { h: 0, s: 0, l: 0 }));
  return {
    rot90: 0, flipH: false, flipV: false, straighten: 0, perspV: 0, perspH: 0,
    crop: null, ratio: "orig", ratioPortrait: null,
    adj: { exposure: 0, brightness: 0, contrast: 0, saturation: 0, ambiance: 0, highlights: 0, shadows: 0, warmth: 0, tint: 0, vibrance: 0, blacks: 0, whites: 0 },
    details: { structure: 0, sharpen: 0, denoise: 0 },
    curves: { rgb: curve(), r: curve(), g: curve(), b: curve() },
    hsl,
    selective: [],
    portrait: { smooth: 0, glow: 0 },
    focus: { mode: "off", x: 0.5, y: 0.5, size: 0.22, feather: 0.25, blur: 0.5, angle: 0, outBright: 0 },
    vignette: { amount: 0, size: 0.6, x: 0.5, y: 0.5 },
    filters: {},
    texts: [],
    frame: { style: "none", size: 0.04, color: "#ffffff" },
    look: null, lookLut: null, lookLutMix: 1,
    dbl: { on: false, mode: 0, opacity: 0.5 },
    maskUsed: false,
  };
}

// ---------------------------------------------------------------- filtres (effets combinables)
const ED_FILTERS = {
  film: { label: "Film", icon: "🎞", controls: [["strength", "Force", 0, 1, 0.7], ["grain", "Grain", 0, 1, 0.35], ["fade", "Délavé", 0, 1, 0.25]],
    styles: ["Chaud", "Froid", "Délavé", "Vert"],
    apply(p, fx, add) {
      const G = [[[.45, .47, .55], [.6, .53, .42]], [[.42, .5, .57], [.52, .53, .56]], [[.5, .48, .5], [.56, .54, .5]], [[.42, .53, .47], [.55, .57, .45]]][p.style || 0];
      fx.gradeS = G[0]; fx.gradeH = G[1]; fx.gradeMix += 0.6 * p.strength;
      fx.grain = Math.max(fx.grain, p.grain); fx.fade += p.fade * p.strength * (p.style === 2 ? 1.6 : 1); add.contrast += 0.08 * p.strength;
    } },
  glamour: { label: "Flou lumineux", icon: "✨", controls: [["glow", "Flou lumineux", 0, 1, 0.55], ["sat", "Saturation", -1, 1, 0], ["warmth", "Chaleur", -1, 1, 0]],
    apply(p, fx, add) { fx.glow += p.glow; add.saturation += p.sat * 0.6; add.warmth += p.warmth * 0.6; } },
  halo: { label: "Halo", icon: "🔆", controls: [["bloom", "Halo des lumières", 0, 1, 0.35]],
    apply(p, fx) { fx.bloom += p.bloom; } },
  chroma: { label: "Aberration chromatique", icon: "🌈", controls: [["amount", "Décalage", 0, 1, 0.5]],
    apply(p, fx) { fx.chroma += p.amount; } },
  motion: { label: "Flou directionnel", icon: "💨", controls: [["amount", "Flou", 0, 1, 0.4], ["angle", "Direction (°)", -90, 90, 0]],
    apply(p, fx) { fx.motion += p.amount; fx.motionAngle = p.angle * Math.PI / 180; } },
  retrolux: { label: "Rétrolux", icon: "📼", controls: [["strength", "Force", 0, 1, 0.7], ["leak", "Fuites de lumière", 0, 1, 0.6], ["scratch", "Rayures", 0, 1, 0.4]],
    seed: true,
    apply(p, fx, add) {
      fx.leak += p.leak * p.strength; fx.scratch += p.scratch; fx.fade += 0.12 * p.strength;
      fx.gradeS = [.44, .48, .52]; fx.gradeH = [.6, .52, .44]; fx.gradeMix += 0.5 * p.strength;
      add.saturation -= 0.1 * p.strength; add.contrast += 0.12 * p.strength; fx.seed = p.seed || 0.37;
    } },
  vintage: { label: "Vintage", icon: "🕰", controls: [["strength", "Force", 0, 1, 0.7], ["vig", "Vignettage", 0, 1, 0.4], ["grain", "Grain", 0, 1, 0.2]],
    styles: ["Sépia", "Jaune", "Rose", "Bleuté"],
    apply(p, fx, add) {
      const G = [[[.5, .45, .38], [.62, .55, .44]], [[.47, .46, .4], [.62, .58, .4]], [[.5, .44, .47], [.62, .52, .52]], [[.42, .48, .56], [.55, .55, .55]]][p.style || 0];
      fx.gradeS = G[0]; fx.gradeH = G[1]; fx.gradeMix += 0.8 * p.strength; fx.fade += 0.18 * p.strength;
      add.saturation -= 0.3 * p.strength; add.vig -= p.vig * 0.7; fx.grain = Math.max(fx.grain, p.grain);
    } },
  bw: { label: "Noir et blanc", icon: "⚫", controls: [["contrast", "Contraste", 0, 1, 0.35], ["brightness", "Luminosité", -1, 1, 0], ["grain", "Grain", 0, 1, 0.1]],
    styles: ["Neutre", "Filtre rouge", "Filtre orange", "Filtre jaune", "Filtre vert", "Filtre bleu"],
    apply(p, fx, add) { fx.bw = true; fx.bwFilter = p.style || 0; fx.bwContrast = Math.max(fx.bwContrast, p.contrast); add.brightness += p.brightness * 0.6; fx.grain = Math.max(fx.grain, p.grain); } },
  hdr: { label: "Rendu HDR", icon: "🏔", controls: [["strength", "Force", 0, 1, 0.5], ["sat", "Saturation", -1, 1, 0.2], ["bright", "Luminosité", -1, 1, 0]],
    apply(p, fx, add) { fx.hdr += p.strength * 0.7; add.saturation += p.sat * 0.5; add.brightness += p.bright * 0.5; add.shadows += 0.35 * p.strength; add.highlights -= 0.3 * p.strength; } },
  drama: { label: "Drama", icon: "🎭", controls: [["strength", "Force", 0, 1, 0.55], ["sat", "Saturation", -1, 1, -0.2]],
    styles: ["Couleur", "Sombre", "Noir et blanc"],
    apply(p, fx, add) { fx.drama += p.strength * 0.7; add.saturation += p.sat * 0.5; if (p.style === 1) { add.brightness -= 0.25 * p.strength; add.vig -= 0.3; } if (p.style === 2) { fx.bw = true; fx.bwContrast = Math.max(fx.bwContrast, 0.3); } } },
  noir: { label: "Noir", icon: "🕵", controls: [["strength", "Force", 0, 1, 0.7], ["glow", "Lueur", 0, 1, 0.3], ["grain", "Grain", 0, 1, 0.45]],
    apply(p, fx, add) { fx.bw = true; fx.bwContrast = Math.max(fx.bwContrast, 0.65 * p.strength); fx.glow += p.glow * 0.6; fx.grain = Math.max(fx.grain, p.grain); add.vig -= 0.55 * p.strength; add.contrast += 0.2 * p.strength; } },
  grunge: { label: "Grunge", icon: "🧱", controls: [["strength", "Force", 0, 1, 0.6], ["sat", "Saturation", -1, 1, -0.2]],
    seed: true,
    apply(p, fx, add) { fx.grunge += p.strength * 0.8; fx.gradeS = [.48, .47, .42]; fx.gradeH = [.6, .55, .42]; fx.gradeMix += 0.4 * p.strength; add.contrast += 0.2 * p.strength; add.saturation += p.sat * 0.5; fx.seed = p.seed || 0.61; } },
};

const ED_LOOKS = {
  "Portrait": { adj: { brightness: 0.1, shadows: 0.2, warmth: 0.12, vibrance: 0.1 }, portrait: { smooth: 0.45, glow: 0.3 } },
  "Doux": { adj: { contrast: -0.15, highlights: -0.2, shadows: 0.25, saturation: -0.1 }, filters: { glamour: { glow: 0.25, sat: 0, warmth: 0.1 } } },
  "Pop": { adj: { contrast: 0.3, saturation: 0.3, vibrance: 0.25, ambiance: 0.3 } },
  "Accentué": { adj: { contrast: 0.2, ambiance: 0.4 }, details: { structure: 0.45, sharpen: 0.5 } },
  "Matin": { adj: { brightness: 0.2, warmth: 0.3, contrast: -0.05, highlights: -0.2 }, filters: { glamour: { glow: 0.2, sat: 0, warmth: 0.2 } } },
  "Ciné": { adj: { contrast: 0.25, saturation: -0.15, highlights: -0.3, shadows: 0.1 }, filters: { film: { strength: 0.6, grain: 0.15, fade: 0.1, style: 1 } }, vignette: { amount: -0.3 } },
  "Nuit": { adj: { exposure: -0.2, warmth: -0.35, contrast: 0.2, saturation: -0.2 }, vignette: { amount: -0.4 } },
  "Paysage": { adj: { ambiance: 0.45, vibrance: 0.3, highlights: -0.25, shadows: 0.2 }, details: { structure: 0.3 } },
  "Rétro": { filters: { vintage: { strength: 0.7, vig: 0.4, grain: 0.25, style: 0 } } },
};

// ---------------------------------------------------------------- outils de geometrie
function homography(src, dst) {   // 4 points -> matrice 3x3 (ligne par ligne)
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const M = A.map((r, i) => [...r, b[i]]), n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const h = M.map((r, i) => r[n] / r[i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}
const applyH = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
function insideConvex(poly, x, y) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(c) < 1e-12) continue;
    const s = Math.sign(c);
    if (!sign) sign = s; else if (s !== sign) return false;
  }
  return true;
}
const rectInside = (poly, r) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([sx, sy]) => insideConvex(poly, r.cx + sx * r.w / 2, r.cy + sy * r.h / 2));

// ---------------------------------------------------------------- editeur
const Editor = {
  gl: null, st: edDefaultState(), base: null, baseW: 0, baseH: 0, name: "photo", exifTiff: null, fileSize: 0,
  tool: null, history: [], hpos: -1, healPatches: [], healCount: 0,
  mask: null, maskW: 0, maskH: 0, maskVersion: 0, maskSnaps: [],
  lut: null, comparing: false, renderQueued: false, pendingCommit: null,

  init() {
    try { this.gl = new EditorGL($("#edCanvasGL")); } catch (e) { console.error(e); this.gl = { ok: false }; }
    this.ov = $("#edOverlay");
    new ResizeObserver(() => this.requestRender()).observe($("#edStage"));
  },

  // ---------- ouverture ----------
  async openUrl(url, name) {
    try { await this.open(await (await fetch(url)).blob(), name); } catch (e) { toast("Image illisible : " + e.message); }
  },
  async open(blob, name) {
    showPage("retouch");
    if (!this.gl.ok) { toast("WebGL2 indisponible : utilise Chrome ou Edge à jour."); return; }
    this.busy("Ouverture…");
    try {
      const buf = await blob.arrayBuffer();
      this.exifTiff = Exif.segment(buf);
      this.fileSize = blob.size;
      const bmp = await createImageBitmap(blob);   // applique l'orientation EXIF
      let w = bmp.width, h = bmp.height;
      const lim = Math.min(this.gl.maxTex, 16384);
      const k = Math.min(1, lim / Math.max(w, h));
      w = Math.round(w * k); h = Math.round(h * k);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(bmp, 0, 0, w, h);
      bmp.close();
      this.base = c; this.baseW = w; this.baseH = h;
      this.savedPath = null; this.savedFmt = null;
      this.orig = null;   // copie de l'original (pour « Avant »), faite a la premiere correction
      this.name = (name || "photo").replace(/\.[^.]+$/, "");
      this.gl.setBase(c);
      this.st = edDefaultState();
      this.resetMask();
      this.healPatches = []; this.healCount = 0;
      this.history = []; this.hpos = -1;
      this.commit(true);
      $("#edEmpty").classList.add("hidden");
      $("#edTitle").textContent = `${this.name} · ${w} × ${h}`;
      this.closeTool();
      this.renderInfo();
      this.requestRender();
    } finally { this.busy(null); }
  },
  busy(text) { $("#edBusy").classList.toggle("hidden", !text); if (text) $("#edBusy").textContent = text; },

  // ---------- masque du pinceau (r exposition, g saturation, b chaleur, a structure) ----------
  resetMask() {
    const k = Math.min(1, 1024 / Math.max(this.baseW, this.baseH));
    this.maskW = Math.max(1, Math.round(this.baseW * k)); this.maskH = Math.max(1, Math.round(this.baseH * k));
    this.mask = new ImageData(this.maskW, this.maskH);
    this.mask.data.fill(128);
    this.maskVersion++;
    this.gl.setMask(this.mask);
  },

  // ---------- historique ----------
  commit(initial = false) {
    const entry = { s: JSON.stringify(this.st), heal: this.healCount, mask: this.maskVersion };
    if (!initial && this.history[this.hpos] && this.history[this.hpos].s === entry.s && this.history[this.hpos].heal === entry.heal && this.history[this.hpos].mask === entry.mask) return;
    if (this.maskSnaps[this.maskVersion] === undefined) this.maskSnaps[this.maskVersion] = new Uint8ClampedArray(this.mask.data);
    this.history = this.history.slice(0, this.hpos + 1);
    this.history.push(entry);
    if (this.history.length > 80) this.history.shift();
    this.hpos = this.history.length - 1;
    this.updateUndo();
    this.renderMods();
  },
  commitSoon() { clearTimeout(this.pendingCommit); this.pendingCommit = setTimeout(() => this.commit(), 450); },
  restore(i) {
    const e = this.history[i];
    if (!e) return;
    // retouches de correction (gomme) : on rejoue ou on annule les patchs
    while (this.healCount > e.heal) { const p = this.healPatches[--this.healCount]; this.putPatch(p, p.before); }
    while (this.healCount < e.heal) { const p = this.healPatches[this.healCount++]; this.putPatch(p, p.after); }
    if (e.mask !== this.maskVersion && this.maskSnaps[e.mask]) {
      if (this.maskSnaps[e.mask].length === this.mask.data.length) { this.mask.data.set(this.maskSnaps[e.mask]); this.gl.setMask(this.mask); }
      this.maskVersion = e.mask;
    }
    this.st = JSON.parse(e.s);
    this.hpos = i;
    this.updateUndo();
    this.renderMods();
    if (this.tool) EdTools.open(this.tool.id, true);
    this.requestRender();
  },
  undo() { if (this.hpos > 0) this.restore(this.hpos - 1); },
  redo() { if (this.hpos < this.history.length - 1) this.restore(this.hpos + 1); },
  updateUndo() { $("#edUndo").disabled = this.hpos <= 0; $("#edRedo").disabled = this.hpos >= this.history.length - 1; },
  keepOriginal() {
    if (this.orig) return;
    const o = document.createElement("canvas");
    o.width = this.baseW; o.height = this.baseH;
    o.getContext("2d").drawImage(this.base, 0, 0);
    this.orig = o;
  },
  setComparing(on) {
    if (on === this.comparing) return;
    this.comparing = on;
    if (this.orig && this.healCount) {   // corrections et agrandissement sont dans l'image : on montre la vraie photo d'origine
      if (on) { this._cur = [this.base, this.baseW, this.baseH]; this.base = this.orig; this.baseW = this.orig.width; this.baseH = this.orig.height; this.gl.setBase(this.orig); }
      else if (this._cur) { [this.base, this.baseW, this.baseH] = this._cur; this._cur = null; this.gl.setBase(this.base); }
    }
    this.requestRender();
  },
  putPatch(p, data) {
    if (p.kind === "replace") {   // agrandissement : toute l'image change
      this.base = data.canvas; this.baseW = data.canvas.width; this.baseH = data.canvas.height;
      this.gl.setBase(this.base);
      if (data.mask) { this.maskW = data.mask.width; this.maskH = data.mask.height; this.mask = new ImageData(new Uint8ClampedArray(data.mask.data), data.mask.width, data.mask.height); this.gl.setMask(this.mask); }
      $("#edTitle").textContent = `${this.name} · ${this.baseW} × ${this.baseH}`;
      return;
    }
    this.base.getContext("2d").putImageData(data, p.x, p.y);
    this.gl.setBase(this.base);
  },

  // ---------- geometrie ----------
  geometry(forCropTool = false) {
    const st = this.st, odd = st.rot90 % 2 === 1;
    const ow = odd ? this.baseH : this.baseW, oh = odd ? this.baseW : this.baseH, a = ow / oh;
    const kv = 0.35 * st.perspV, kh = 0.35 * st.perspH;
    const src = [[-a / 2, -0.5], [a / 2, -0.5], [a / 2, 0.5], [-a / 2, 0.5]];
    const dst = [[-a / 2 * (1 + kv), -0.5 * (1 + kh)], [a / 2 * (1 + kv), -0.5 * (1 - kh)], [a / 2 * (1 - kv), 0.5 * (1 - kh)], [-a / 2 * (1 - kv), 0.5 * (1 + kh)]];
    const hinv = homography(dst, src), hf = homography(src, dst);
    const th = st.straighten * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
    const quad = dst.map(([x, y]) => [c * x - s * y, s * x + c * y]);
    const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
    const bbox = { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const crop = st.crop && rectInside(quad, st.crop) ? st.crop : this.autoRect(quad, this.ratioValue(a), st.crop);
    const view = forCropTool ? bbox : crop;
    // matrice pour GLSL (colonnes)
    const H = hinv;
    const hinvCol = new Float32Array([H[0], H[3], H[6], H[1], H[4], H[7], H[2], H[5], H[8]]);
    return { a, ow, oh, quad, bbox, crop, cropC: [view.cx, view.cy], cropS: [view.w, view.h], rot: th, hinv: hinvCol, H: hinv, Hf: hf, showOutside: forCropTool };
  },
  ratioValue(a) {
    const st = this.st;
    const R = { orig: a, square: 1, din: Math.SQRT2, "3:2": 1.5, "4:3": 4 / 3, "5:4": 1.25, "16:9": 16 / 9, free: null }[st.ratio];
    if (R === null || R === undefined) return st.crop ? st.crop.w / st.crop.h : a;
    if (st.ratio === "orig") return a;
    const portrait = st.ratioPortrait ?? (a < 1);
    return portrait ? 1 / Math.max(R, 1 / R) : Math.max(R, 1 / R);
  },
  autoRect(quad, r, prev) {
    const centers = [];
    if (prev) centers.push([prev.cx, prev.cy]);
    centers.push([quad.reduce((s, p) => s + p[0], 0) / 4, quad.reduce((s, p) => s + p[1], 0) / 4], [0, 0]);
    let best = null;
    for (const [cx, cy] of centers) {
      let lo = 0, hi = 4;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (rectInside(quad, { cx, cy, w: m * r, h: m })) lo = m; else hi = m; }
      if (!best || lo > best.h) best = { cx, cy, w: lo * r, h: lo };
    }
    return best;
  },
  // sortie (0..1) -> texture (0..1)
  outToTex(g, ox, oy) {
    let px = g.cropC[0] + (ox - 0.5) * g.cropS[0], py = g.cropC[1] + (oy - 0.5) * g.cropS[1];
    const c = Math.cos(g.rot), s = Math.sin(g.rot);
    [px, py] = [c * px + s * py, -s * px + c * py];
    [px, py] = applyH(g.H, px, py);
    let q = [px / g.a + 0.5, py + 0.5];
    if (this.st.flipH) q[0] = 1 - q[0];
    if (this.st.flipV) q[1] = 1 - q[1];
    const r = this.st.rot90;
    if (r === 1) q = [q[1], 1 - q[0]]; else if (r === 2) q = [1 - q[0], 1 - q[1]]; else if (r === 3) q = [1 - q[1], q[0]];
    return q;
  },
  texToOut(g, tx, ty) {
    let q = [tx, ty];
    const r = this.st.rot90;
    if (r === 1) q = [1 - q[1], q[0]]; else if (r === 2) q = [1 - q[0], 1 - q[1]]; else if (r === 3) q = [q[1], 1 - q[0]];
    if (this.st.flipV) q[1] = 1 - q[1];
    if (this.st.flipH) q[0] = 1 - q[0];
    let [px, py] = applyH(g.Hf, (q[0] - 0.5) * g.a, q[1] - 0.5);
    const c = Math.cos(g.rot), s = Math.sin(g.rot);
    [px, py] = [c * px - s * py, s * px + c * py];
    return [(px - g.cropC[0]) / g.cropS[0] + 0.5, (py - g.cropC[1]) / g.cropS[1] + 0.5];
  },
  fullSize(g) {
    let W = Math.round(g.crop.w * g.oh), H = Math.round(g.crop.h * g.oh);
    const lim = Math.min(this.gl.maxTex, 16384), k = Math.min(1, lim / Math.max(W, H), Math.sqrt(80e6 / (W * H)));
    return [Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k))];
  },

  // ---------- etat effectif (filtres combines) ----------
  effective(st = this.st) {
    const s = JSON.parse(JSON.stringify(st));
    const fx = { grain: 0, fade: 0, glow: 0, bloom: 0, chroma: 0, motion: 0, motionAngle: 0, hdr: 0, drama: 0, leak: 0, scratch: 0, grunge: 0,
      bw: false, bwFilter: 0, bwContrast: 0, gradeS: [0.5, 0.5, 0.5], gradeH: [0.5, 0.5, 0.5], gradeMix: 0,
      dblOn: st.dbl.on && !!this.dblImage, dblMode: st.dbl.mode, dblOpacity: st.dbl.opacity, seed: 0.37 };
    const add = { contrast: 0, saturation: 0, warmth: 0, brightness: 0, shadows: 0, highlights: 0, vig: 0 };
    for (const [k, p] of Object.entries(st.filters)) if (ED_FILTERS[k]) ED_FILTERS[k].apply(p, fx, add);
    fx.gradeMix = Math.min(1, fx.gradeMix);
    for (const k of ["contrast", "saturation", "warmth", "brightness", "shadows", "highlights"]) s.adj[k] = Math.max(-1.5, Math.min(1.5, s.adj[k] + add[k]));
    s.vignette.amount = Math.max(-1, Math.min(1, s.vignette.amount + add.vig));
    s.fx = fx;
    s.maskOn = st.maskUsed;
    s.curvesActive = Object.values(st.curves).some((c) => c.length !== 2 || c[0][0] !== 0 || c[0][1] !== 0 || c[1][0] !== 1 || c[1][1] !== 1);
    s.lookLut = st.lookLut && this.lut ? 1 : 0;
    s.selective = st.selective.map((p) => Object.assign({}, p, { r: p.r }));
    return s;
  },

  // ---------- rendu ----------
  requestRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => { this.renderQueued = false; this.render(); });
  },
  render() {
    if (!this.base || !this.gl.ok || currentPage !== "retouch") return;
    const cropTool = this.tool && this.tool.id === "crop";
    const g = this.geometry(cropTool);
    const stage = $("#edStage");
    const aw = stage.clientWidth - 24, ah = stage.clientHeight - 24;
    const ar = g.cropS[0] / g.cropS[1];
    let dw = Math.min(aw, ah * ar), dh = dw / ar;
    if (dw < 10 || dh < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const fullH = g.cropS[1] * g.oh;
    const k = Math.min(1, (dh * dpr) / fullH);
    const rw = Math.max(1, Math.round(g.cropS[0] * g.oh * k)), rh = Math.max(1, Math.round(fullH * k));
    if (this.curveDirty) { this.gl.setCurve(EdCurves.texture(this.st.curves)); this.curveDirty = false; }
    const eff = this.comparing ? Object.assign(this.effective(edDefaultState()), { maskOn: false }) : this.effective();
    let gg = g;
    if (this.comparing) {   // "avant" : l'original, sans recadrage ni redressement
      const saved = this.st;
      this.st = Object.assign(edDefaultState(), { rot90: saved.rot90, flipH: saved.flipH, flipV: saved.flipV });
      gg = this.geometry(true);
      this.st = saved;
    }
    if (this.comparing) { const ar2 = gg.cropS[0] / gg.cropS[1]; dw = Math.min(aw, ah * ar2); dh = dw / ar2; }
    this.gl.render(gg, this.comparing ? Object.assign(eff, { rot90: this.st.rot90, flipH: this.st.flipH, flipV: this.st.flipV }) : eff,
      this.comparing ? Math.round(dw * dpr) : rw, this.comparing ? Math.round(dh * dpr) : rh);
    for (const c of [this.gl.canvas, this.ov]) { c.style.width = dw + "px"; c.style.height = dh + "px"; }
    this.ov.width = Math.round(dw * dpr); this.ov.height = Math.round(dh * dpr);
    this.lastG = gg; this.dispW = dw; this.dispH = dh;
    EdOverlay.draw(this, gg, cropTool);
  },

  // ---------- liste des modifications ----------
  modified() {
    const d = edDefaultState(), st = this.st, out = [];
    const diff = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    if (diff(st.adj, d.adj)) out.push(["adjust", "Réglages"]);
    if (diff(st.details, d.details)) out.push(["details", "Détails"]);
    if (diff(st.curves, d.curves)) out.push(["curves", "Courbes"]);
    if (diff(st.hsl, d.hsl)) out.push(["hsl", "Couleurs"]);
    if (st.crop || st.ratio !== "orig") out.push(["crop", "Recadrage"]);
    if (st.straighten || st.rot90 || st.flipH || st.flipV) out.push(["rotate", "Rotation"]);
    if (st.perspV || st.perspH) out.push(["perspective", "Perspective"]);
    if (st.selective.length) out.push(["selective", "Sélectif"]);
    if (st.maskUsed) out.push(["brush", "Pinceau"]);
    if (this.healCount) out.push(["heal", `Correction (${this.healCount})`]);
    if (st.focus.mode !== "off") out.push(["focus", "Effet de focus"]);
    if (st.vignette.amount) out.push(["vignette", "Vignettage"]);
    if (st.portrait.smooth || st.portrait.glow) out.push(["portrait", "Portrait"]);
    if (st.texts.length) out.push(["text", "Texte"]);
    if (st.frame.style !== "none") out.push(["frame", "Cadre"]);
    if (st.lookLut) out.push(["looks", "LUT"]);
    if (st.dbl.on) out.push(["double", "Double exposition"]);
    for (const k of Object.keys(st.filters)) out.push(["f:" + k, ED_FILTERS[k].label]);
    return out;
  },
  renderMods() {
    const box = $("#edMods");
    const mods = this.modified();
    box.innerHTML = mods.length ? '<div class="lbl">Modifications</div>' : "";
    for (const [id, label] of mods) {
      const c = document.createElement("span");
      c.className = "vchip";
      c.innerHTML = `${esc(label)}${id === "heal" ? "" : '<button title="Retirer">×</button>'}`;
      c.onclick = (e) => { if (e.target.tagName !== "BUTTON") EdTools.open(id.startsWith("f:") ? id : id); };
      const b = $("button", c);
      if (b) b.onclick = (e) => { e.stopPropagation(); EdTools.resetTool(id); };
      box.appendChild(c);
    }
  },

  // ---------- outil actif ----------
  closeTool() {
    this.tool = null;
    $("#edPanel").classList.add("hidden");
    $("#edGrid").classList.remove("hidden");
    this.ov.style.cursor = "default";
    this.requestRender();
  },

  // ---------- infos ----------
  renderInfo() {
    const box = $("#edInfo");
    if (!this.base) { box.innerHTML = '<div class="muted small">Ouvre une photo.</div>'; return; }
    const sum = Exif.summary(this.exifTiff);
    const rows = [["Fichier", this.name], ["Dimensions", `${this.baseW} × ${this.baseH} px (${(this.baseW * this.baseH / 1e6).toFixed(1)} Mpx)`]];
    if (this.fileSize) rows.push(["Taille", I18N.t("{0} Mo", (this.fileSize / 1048576).toFixed(1))]);
    rows.push(...sum.rows);
    box.innerHTML = `<table class="tbl">${rows.map(([k, v]) => `<tr><td class="muted">${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>` +
      (sum.gps ? `<button class="small mt" id="edMap">Voir sur la carte</button>` : "") +
      (!sum.rows.length ? '<div class="muted small mt">Pas d\'informations d\'appareil dans ce fichier.</div>' : "") +
      '<div class="muted small mt">À l\'export, ces infos sont conservées et « LensForge » est indiqué comme logiciel. Tu peux retirer la position GPS ou toutes les infos dans Exporter.</div>';
    const m = $("#edMap");
    if (m) m.onclick = () => window.open(`https://www.openstreetmap.org/?mlat=${sum.gps.lat}&mlon=${sum.gps.lon}#map=15/${sum.gps.lat}/${sum.gps.lon}`, "_blank");
  },

  // ---------- export ----------
  async renderFull() {
    const g = this.geometry(false);
    const [W, H] = this.fullSize(g);
    if (this.curveDirty) { this.gl.setCurve(EdCurves.texture(this.st.curves)); this.curveDirty = false; }
    this.gl.render(g, this.effective(), W, H, true);
    const px = this.gl.readPixels(W, H);
    const c = new OffscreenCanvas(W, H), ctx = c.getContext("2d");
    ctx.putImageData(new ImageData(px, W, H), 0, 0);
    EdOverlay.drawFrame(ctx, W, H, this.st.frame);
    EdOverlay.drawTexts(ctx, W, H, this.st.texts, null);
    this.requestRender();
    return { canvas: c, ctx, W, H };
  },
  async export(opt) {
    if (!this.base) { toast("Ouvre d'abord une photo."); return null; }
    this.busy("Calcul en pleine résolution…");
    try {
      let { canvas, ctx, W, H } = await this.renderFull();
      if (opt.scale && opt.scale < 1) {
        const w2 = Math.max(1, Math.round(W * opt.scale)), h2 = Math.max(1, Math.round(H * opt.scale));
        const c2 = new OffscreenCanvas(w2, h2), x2 = c2.getContext("2d");
        x2.imageSmoothingQuality = "high";
        x2.drawImage(canvas, 0, 0, w2, h2);
        canvas = c2; ctx = x2; W = w2; H = h2;
      }
      const img = await encodeCanvas(canvas, ctx, W, H, opt.format, opt.quality);
      if (opt.clipboard) {
        const png = opt.format === "png" ? img : await canvas.convertToBlob({ type: "image/png" });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        return { ok: true, clipboard: true };
      }
      if (opt.share) {
        const file = new File([img], `${opt.name}.${SAVE_EXT[opt.format] || "jpg"}`, { type: img.type });
        await navigator.share({ files: [file], title: opt.name });
        return { ok: true, shared: true };
      }
      this.busy("Enregistrement…");
      return await postExport(img, { format: opt.format, name: opt.name, dest: opt.dest, path: opt.path, quality: opt.quality, meta: opt.meta, width: W, height: H }, this.exifTiff);
    } finally { this.busy(null); }
  },
};
// compatibilite : la galerie et LensFocus ouvrent les photos ici
const Retouch = Editor;

// ---- enregistrement commun (éditeur et LensFocus) ----
const SAVE_EXT = { jpeg: "jpg", png: "png", webp: "webp", heif: "heic", tiff: "tif", pdf: "pdf" };
async function encodeCanvas(canvas, ctx, W, H, format, quality = 92) {
  const q = quality / 100;
  if (format === "jpeg" || format === "pdf") return canvas.convertToBlob({ type: "image/jpeg", quality: q });
  if (format === "png") return canvas.convertToBlob({ type: "image/png" });
  if (format === "webp") return canvas.convertToBlob({ type: "image/webp", quality: q });
  return new Blob([(ctx || canvas.getContext("2d")).getImageData(0, 0, W, H).data]);   // TIFF / HEIF : pixels bruts
}
async function postExport(img, meta, exifTiff) {
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const ex = exifTiff || new Uint8Array(0);
  const head = new Uint8Array(8 + json.length + ex.length);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, json.length, true); head.set(json, 4);
  dv.setUint32(4 + json.length, ex.length, true); head.set(ex, 8 + json.length);
  const resp = await fetch("/api/export", { method: "POST", headers: { "X-Lumix-Studio": "1", "Content-Type": "application/octet-stream" }, body: new Blob([head, img]) });
  return resp.json();
}
// boîte Windows « Enregistrer sous » ; renvoie { path, format, folder } ou null si annulé
async function askSavePath(name, folder, format, formats) {
  toast("Choisis où enregistrer (la fenêtre peut s'ouvrir derrière).");
  const r = await api("/api/pick-save", { name, folder: folder || null, format, formats: formats || null });
  return r.path ? r : null;
}

async function saveImage(blob, folder, name) {
  const resp = await fetch(`/api/save-image?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}`,
    { method: "POST", headers: { "Content-Type": blob.type || "image/jpeg", "X-Lumix-Studio": "1" }, body: blob });
  return resp.json();
}
