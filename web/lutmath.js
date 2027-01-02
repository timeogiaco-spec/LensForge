// LensForge - calcul des LUT (V-Log/V-Gamut -> Rec.709) et rendu WebGL.
"use strict";

const LutMath = (() => {
  // V-Log (Panasonic V-Log/V-Gamut reference manual)
  const CUT2 = 0.181, B = 0.00873, C = 0.241514, D = 0.598206;
  const vlogToLin = (x) => (x < CUT2 ? (x - 0.125) / 5.6 : Math.pow(10, (x - D) / C) - B);
  // V-Gamut -> Rec.709 (D65)
  const M = [
    [1.8065758837249335, -0.6956972740836971, -0.1108786096412367],
    [-0.17009034310239982, 1.3059552160953636, -0.13586487299296376],
    [-0.025205784016640316, -0.15446832936057373, 1.179674113377214],
  ];
  const LUMA = [0.2126, 0.7152, 0.0722];
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function makeTone(k, greyOut) {
    const c = Math.log(1 / greyOut - 1) / k;
    const f = (s) => 1 / (1 + Math.exp(-k * (s - c)));
    const lo = f(-8), hi = f(8);
    return (lin) => clamp01((f(Math.log2(Math.max(lin, 1e-6) / 0.18)) - lo) / (hi - lo));
  }

  // ---- profils d'entrée (courbe log -> linéaire, puis gamut -> Rec.709) ----
  const M2020 = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
  const MSG3C = [[1.6269474, -0.5401385, -0.0868089], [-0.1785155, 1.4179409, -0.2394254], [-0.0444361, -0.1959199, 1.2403560]];
  const flog = (a, b, c, d, e, f, cut) => (x) => (x >= cut ? (Math.pow(10, (x - d) / c) - b) / a : (x - f) / e);
  const PROFILES = {
    vlog: { name: "Panasonic V-Log (V-Gamut)", lin: vlogToLin, m: M },
    slog3: { name: "Sony S-Log3 (S-Gamut3.Cine)", m: MSG3C,
      lin: (x) => (x >= 171.2102946929 / 1023 ? Math.pow(10, (x * 1023 - 420) / 261.5) * 0.19 - 0.01 : (x * 1023 - 95) * 0.01125 / (171.2102946929 - 95)) },
    clog3: { name: "Canon Canon Log 3 (Cinema Gamut)", m: M2020,
      lin: (x) => (x < 0.097465473 ? -(Math.pow(10, (0.12783901 - x) / 0.36726845) - 1) / 14.98325 : x <= 0.15277891 ? (x - 0.12512219) / 1.9754798 : (Math.pow(10, (x - 0.12240537) / 0.36726845) - 1) / 14.98325) },
    nlog: { name: "Nikon N-Log (Rec.2020)", m: M2020,
      lin: (x) => (x < 452 / 1023 ? Math.pow(x * 1023 / 650, 3) - 0.0075 : Math.exp((x * 1023 - 619) / 150)) },
    flog2: { name: "Fujifilm F-Log2 (F-Gamut)", m: M2020, lin: flog(5.555556, 0.064829, 0.245281, 0.384316, 8.799461, 0.092864, 0.100686685370811) },
    flog: { name: "Fujifilm F-Log (F-Gamut)", m: M2020, lin: flog(0.555556, 0.009468, 0.344676, 0.790453, 8.735631, 0.092864, 0.100537775223865) },
    rec709: { name: "Image normale (Rec.709, photos, vidéo standard)", display: true },
  };

  const DEFAULTS = { input: "vlog", exposure: 0, contrast: 1, saturation: 1, vibrance: 0, temperature: 0, tint: 0,
                     shadowsTeal: 0, highlightsWarm: 0, fade: 0, whites: 1, blacks: 0, highlights: 0, shadows: 0, pivot: 0.45,
                     // roues : teinte (°), force, luminosité pour ombres (lift), tons moyens (gamma), hautes lumières (gain)
                     liftH: 200, liftS: 0, liftL: 0, gammaH: 40, gammaS: 0, gammaL: 0, gainH: 40, gainS: 0, gainL: 0,
                     // virage partiel
                     splitSH: 200, splitSS: 0, splitHH: 40, splitHS: 0, splitBal: 0,
                     // mélangeur de canaux (sortie <- entrée)
                     mixRR: 1, mixRG: 0, mixRB: 0, mixGR: 0, mixGG: 1, mixGB: 0, mixBR: 0, mixBG: 0, mixBB: 1,
                     // couleurs par teinte : décalage de teinte (°), saturation, luminosité
                     hsl: null, curves: null, strength: 1 };
  const HSL_BANDS = [["red", "Rouges", 0], ["orange", "Oranges", 30], ["yellow", "Jaunes", 60], ["green", "Verts", 120],
                     ["aqua", "Turquoises", 180], ["blue", "Bleus", 225], ["purple", "Violets", 275], ["magenta", "Magentas", 315]];

  const TEMPLATES = {
    "Neutre": {},
    "Teal & Orange": { contrast: 1.1, saturation: 1.12, shadowsTeal: 1, highlightsWarm: 1 },
    "Film chaud": { temperature: 0.45, saturation: 0.85, contrast: 0.9, fade: 0.045, whites: 0.97 },
    "Moody froid": { temperature: -0.45, saturation: 0.72, contrast: 1.15, whites: 0.93, exposure: -0.2 },
    "Pastel lumineux": { exposure: 0.35, contrast: 0.85, saturation: 0.8, fade: 0.06, highlightsWarm: 0.4 },
    "Noir et blanc": { saturation: 0, contrast: 1.2 },
    "Blockbuster": { contrast: 1.2, saturation: 1.05, liftH: 190, liftS: 0.5, gainH: 35, gainS: 0.35, highlights: -0.3, vibrance: 0.2 },
    "Vintage doux": { contrast: 0.88, fade: 0.07, splitSH: 160, splitSS: 0.35, splitHH: 45, splitHS: 0.4, saturation: 0.8, whites: 0.95 },
    "Nuit bleue": { exposure: -0.3, temperature: -0.6, contrast: 1.1, gainH: 210, gainS: 0.3, saturation: 0.75 },
    "Nature vive": { vibrance: 0.45, contrast: 1.05, hsl: { green: [8, 0.2, 0], aqua: [0, 0.2, 0], blue: [0, 0.15, -0.05] } },
  };

  const hue2rgb = (h) => {   // teinte (°) -> couleur pure, centrée sur 0 (moyenne nulle)
    const k = (n) => { const t = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(t, 4 - t, 1)); };
    const c = [k(5), k(3), k(1)], m = (c[0] + c[1] + c[2]) / 3;
    return c.map((v) => v - m);
  };
  function rgb2hsl(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (d < 1e-6) return [0, 0, l];
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hsl2rgb(h, s, l) {
    if (s <= 0) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const t = (x) => { x = ((x % 1) + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    return [t(h / 360 + 1 / 3), t(h / 360), t(h / 360 - 1 / 3)];
  }
  // courbe (points [[x,y],...] entre 0 et 1) -> table de 1024 valeurs, interpolation monotone
  function curveTable(pts) {
    if (!pts || pts.length < 2) return null;
    const P = pts.slice().sort((a, b) => a[0] - b[0]);
    if (P.length === 2 && P[0][0] === 0 && P[0][1] === 0 && P[1][0] === 1 && P[1][1] === 1) return null;
    const n = P.length, dx = [], dy = [], m = [];
    for (let i = 0; i < n - 1; i++) { dx.push(Math.max(1e-6, P[i + 1][0] - P[i][0])); dy.push((P[i + 1][1] - P[i][1]) / dx[i]); }
    m.push(dy[0]);
    for (let i = 1; i < n - 1; i++) m.push(dy[i - 1] * dy[i] <= 0 ? 0 : (dy[i - 1] + dy[i]) / 2);
    m.push(dy[n - 2]);
    for (let i = 0; i < n - 1; i++) {
      if (dy[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / dy[i], b = m[i + 1] / dy[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * dy[i]; m[i + 1] = t * b * dy[i]; }
    }
    const T = new Float32Array(1024);
    for (let k = 0; k < 1024; k++) {
      const x = k / 1023;
      let i = 0;
      if (x <= P[0][0]) { T[k] = P[0][1]; continue; }
      if (x >= P[n - 1][0]) { T[k] = P[n - 1][1]; continue; }
      while (i < n - 2 && x > P[i + 1][0]) i++;
      const h = dx[i], t = (x - P[i][0]) / h, t2 = t * t, t3 = t2 * t;
      T[k] = clamp01((2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * P[i + 1][1] + (t3 - t2) * h * m[i + 1]);
    }
    return T;
  }
  const lookup = (T, v) => (T ? T[Math.round(clamp01(v) * 1023)] : v);

  function transform(p) {
    p = Object.assign({}, DEFAULTS, p);
    const prof = PROFILES[p.input] || PROFILES.vlog;
    const tone = makeTone(0.55 * p.contrast, p.pivot || 0.45);
    const expo = Math.pow(2, p.exposure);
    const wb = [1 + 0.1 * p.temperature, 1 - 0.05 * p.tint, 1 - 0.1 * p.temperature];
    const lift = hue2rgb(p.liftH).map((v) => v * p.liftS * 0.12 + p.liftL * 0.1);
    const gam = hue2rgb(p.gammaH).map((v) => 1 + v * p.gammaS * 0.5 + p.gammaL * 0.5);
    const gain = hue2rgb(p.gainH).map((v) => 1 + v * p.gainS * 0.35 + p.gainL * 0.35);
    const spS = hue2rgb(p.splitSH).map((v) => v * p.splitSS * 0.15), spH = hue2rgb(p.splitHH).map((v) => v * p.splitHS * 0.15);
    const mix = [[p.mixRR, p.mixRG, p.mixRB], [p.mixGR, p.mixGG, p.mixGB], [p.mixBR, p.mixBG, p.mixBB]];
    const mixOn = mix.some((r, i) => r.some((v, j) => Math.abs(v - (i === j ? 1 : 0)) > 1e-4));
    const hsl = p.hsl && Object.keys(p.hsl).length ? HSL_BANDS.map(([id, , c]) => [c, p.hsl[id] || [0, 0, 0]]).filter(([, v]) => v.some((x) => x)) : [];
    const cv = p.curves || {};
    const TM = curveTable(cv.master), TR = curveTable(cv.r), TG = curveTable(cv.g), TB = curveTable(cv.b);
    const toLin = (v) => Math.pow(clamp01(v), 2.4), toDisp = (v) => Math.pow(clamp01(v), 1 / 2.4);
    return (r, g, b) => {
      let c;
      if (prof.display) {   // image déjà « normale » : réglages directement, sans conversion log
        c = [r, g, b].map((v, i) => toDisp(toLin(v) * expo * wb[i]));
        const pv = p.pivot || 0.45;
        c = c.map((v) => clamp01(pv + (v - pv) * p.contrast));
      } else {
        const lr = prof.lin(r), lg = prof.lin(g), lb = prof.lin(b), m = prof.m;
        c = [0, 1, 2].map((i) => {
          const v = m[i][0] * lr + m[i][1] * lg + m[i][2] * lb;
          const soft = Math.max(v, 0) + 0.02 * Math.min(v, 0);
          return tone(Math.max(soft, 0) * expo * wb[i]);
        });
      }
      let l = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
      // ombres / hautes lumières (récupération), point noir
      if (p.highlights || p.shadows || p.blacks) {
        const nl = clamp01(l + p.shadows * 0.25 * Math.pow(1 - l, 3) * l * 4 + p.highlights * 0.25 * Math.pow(l, 3) * (1 - l) * 4 - p.blacks * 0.1 * (1 - l) * (1 - l));
        const k = l > 1e-4 ? nl / l : 1;
        c = c.map((v) => v * k); l = nl;
      }
      if (mixOn) c = mix.map((row) => row[0] * c[0] + row[1] * c[1] + row[2] * c[2]);
      l = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
      c = c.map((v) => l + (v - l) * p.saturation);
      if (p.vibrance) {
        const mx = Math.max(...c), mn = Math.min(...c), sat = mx - mn;
        const k = 1 + p.vibrance * (1 - Math.min(1, sat * 2));
        c = c.map((v) => l + (v - l) * k);
      }
      if (hsl.length) {
        let [h, s, ll] = rgb2hsl(clamp01(c[0]), clamp01(c[1]), clamp01(c[2]));
        let dh = 0, ds = 0, dl = 0, wt = 0;
        for (const [ctr, v] of hsl) {
          let d = Math.abs(h - ctr); d = Math.min(d, 360 - d);
          const w = Math.max(0, 1 - d / 38);
          if (w > 0) { dh += v[0] * w; ds += v[1] * w; dl += v[2] * w; wt += w; }
        }
        if (wt > 0) {
          const amt = Math.min(1, s * 3);   // les gris ne bougent pas
          h = (h + dh * amt + 360) % 360; s = clamp01(s * (1 + ds * amt)); ll = clamp01(ll + dl * 0.25 * amt * s);
          c = hsl2rgb(h, s, ll);
        }
      }
      // roues lift / gamma / gain
      c = c.map((v, i) => {
        let x = clamp01(v);
        x = x + lift[i] * (1 - x);
        x = Math.pow(clamp01(x), 1 / Math.max(0.2, gam[i]));
        return x * gain[i];
      });
      l = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
      // virage partiel (ombres / hautes lumières teintées)
      if (p.splitSS || p.splitHS) {
        const bal = p.splitBal * 0.3, ws = 1 - smooth(0, 0.6 + bal, l), wh = smooth(0.4 + bal, 1, l);
        c = c.map((v, i) => v + spS[i] * ws + spH[i] * wh);
      }
      const sh = (1 - smooth(0, 0.55, l)) * p.shadowsTeal, hi = smooth(0.35, 1, l) * p.highlightsWarm;
      c[0] += sh * -0.035 + hi * 0.04;
      c[1] += sh * 0.012 + hi * 0.008;
      c[2] += sh * 0.04 + hi * -0.04;
      if (TM) c = c.map((v) => lookup(TM, v));
      if (TR) c[0] = lookup(TR, c[0]);
      if (TG) c[1] = lookup(TG, c[1]);
      if (TB) c[2] = lookup(TB, c[2]);
      return c.map((v) => clamp01(p.fade + v * (p.whites - p.fade)));
    };
  }

  // Grille n^3, rouge qui varie le plus vite (ordre .cube et .vlt)
  function generate(params, n) {
    const p = Object.assign({}, DEFAULTS, params), amt = p.strength == null ? 1 : +p.strength;
    const look = transform(p), base = amt < 1 ? transform({ input: p.input }) : null;
    const fn = base ? (r, g, b) => { const a = look(r, g, b), z = base(r, g, b); return a.map((v, i) => z[i] + (v - z[i]) * amt); } : look;
    const out = new Float32Array(n * n * n * 3);
    let k = 0;
    for (let bi = 0; bi < n; bi++)
      for (let gi = 0; gi < n; gi++)
        for (let ri = 0; ri < n; ri++) {
          const c = fn(ri / (n - 1), gi / (n - 1), bi / (n - 1));
          out[k++] = c[0]; out[k++] = c[1]; out[k++] = c[2];
        }
    return { n, data: out };
  }

  function sample(lut, r, g, b) {
    const n = lut.n, d = lut.data, s = n - 1;
    const fr = clamp01(r) * s, fg = clamp01(g) * s, fb = clamp01(b) * s;
    const r0 = Math.min(Math.floor(fr), s - 1), g0 = Math.min(Math.floor(fg), s - 1), b0 = Math.min(Math.floor(fb), s - 1);
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    const out = [0, 0, 0];
    for (let db = 0; db < 2; db++) for (let dg = 0; dg < 2; dg++) for (let dr = 0; dr < 2; dr++) {
      const w = (dr ? tr : 1 - tr) * (dg ? tg : 1 - tg) * (db ? tb : 1 - tb);
      const idx = (((b0 + db) * n + (g0 + dg)) * n + (r0 + dr)) * 3;
      out[0] += w * d[idx]; out[1] += w * d[idx + 1]; out[2] += w * d[idx + 2];
    }
    return out;
  }

  function resample(lut, n) {
    if (lut.n === n) return lut;
    const out = new Float32Array(n * n * n * 3);
    let k = 0;
    for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
      const c = sample(lut, ri / (n - 1), gi / (n - 1), bi / (n - 1));
      out[k++] = c[0]; out[k++] = c[1]; out[k++] = c[2];
    }
    return { n, data: out };
  }

  function toCube(name, lut) {
    const lines = [`TITLE "${name}"`, "# LensForge - sortie Rec.709",
                   `LUT_3D_SIZE ${lut.n}`, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"];
    const d = lut.data;
    for (let i = 0; i < d.length; i += 3)
      lines.push(`${clamp01(d[i]).toFixed(6)} ${clamp01(d[i + 1]).toFixed(6)} ${clamp01(d[i + 2]).toFixed(6)}`);
    return lines.join("\n") + "\n";
  }

  // Format Panasonic VARICAM 3DLUT v1.0 : 17 points, entiers 0-4095
  function toVlt(lut) {
    const l17 = resample(lut, 17);
    const lines = ["# panasonic vlt file version 1.0", '# source vlt file ""', "LUT_3D_SIZE 17", ""];
    const d = l17.data;
    for (let i = 0; i < d.length; i += 3)
      lines.push([0, 1, 2].map((j) => Math.round(clamp01(d[i + j]) * 4095)).join(" "));
    return lines.join("\r\n") + "\r\n";
  }

  function parseCube(text) {
    let n = 0, title = "";
    let dmin = [0, 0, 0], dmax = [1, 1, 1];
    const vals = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const parts = line.split(/\s+/);
      const key = parts[0].toUpperCase();
      if (key === "TITLE") title = line.slice(5).trim().replace(/^"|"$/g, "");
      else if (key === "LUT_3D_SIZE") n = parseInt(parts[1], 10);
      else if (key === "LUT_1D_SIZE") throw new Error("LUT 1D non prise en charge (il faut une LUT 3D).");
      else if (key === "DOMAIN_MIN") dmin = parts.slice(1, 4).map(Number);
      else if (key === "DOMAIN_MAX") dmax = parts.slice(1, 4).map(Number);
      else if (/^[-+0-9.eE]/.test(parts[0]) && parts.length >= 3) vals.push(+parts[0], +parts[1], +parts[2]);
    }
    if (!n || vals.length !== n * n * n * 3) throw new Error("Fichier .cube invalide ou incomplet.");
    if (dmin.some((v) => v !== 0) || dmax.some((v) => v !== 1)) throw new Error("DOMAIN autre que 0-1 non pris en charge.");
    return { n, data: new Float32Array(vals), title };
  }

  return { DEFAULTS, TEMPLATES, PROFILES, HSL_BANDS, curveTable, generate, resample, toCube, toVlt, parseCube, sample };
})();

// ---------------------------------------------------------------------------
// Rendu WebGL2 : image + LUT 3D + comparaison avant/apres + zebra
// ---------------------------------------------------------------------------
class LutView {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true });
    this.ok = !!gl;
    if (!gl) return;
    this.gl = gl;
    this.split = 0; this.zebra = false; this.zebraLevel = 0.95; this.useLut = false;
    this.peak = 0; this.peakThr = 0.12; this.peakCol = [1, 0.2, 0.2]; this.falseCol = false; this.mono = false; this.guide = 0; this.safe = false;
    const vs = `#version 300 es
      in vec2 p; out vec2 uv;
      void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
    const fs = `#version 300 es
      precision highp float; precision highp sampler3D;
      in vec2 uv; out vec4 o;
      uniform sampler2D img; uniform sampler3D lut;
      uniform bool useLut, zebra, falseCol, mono; uniform float split, zlevel, n, peak, peakThr; uniform vec2 res;
      uniform vec3 peakCol; uniform float guide; uniform bool safe;
      vec3 grade(vec3 c, float x) { return (useLut && x >= split) ? texture(lut, c*((n-1.)/n) + 0.5/n).rgb : c; }
      vec3 at(vec2 t) { return grade(texture(img, vec2(t.x, 1. - t.y)).rgb, t.x); }
      float Y(vec3 c) { return dot(c, vec3(.2126,.7152,.0722)); }
      // fausses couleurs (exposition) : violet = bouché, bleu = sombre, vert = gris moyen, rose = peau, jaune/rouge = brûlé
      vec3 fc(float l) {
        if (l < .025) return vec3(.55,.2,.75);
        if (l < .10) return vec3(.15,.35,.95);
        if (l > .38 && l < .45) return vec3(.2,.8,.3);
        if (l > .52 && l < .58) return vec3(.95,.55,.65);
        if (l > .97) return vec3(.95,.15,.15);
        if (l > .90) return vec3(.98,.85,.2);
        return vec3(l * .8);
      }
      void main(){
        vec3 c = at(uv);
        float l = Y(c);
        if (mono) c = vec3(l);
        if (falseCol) c = fc(l);
        if (peak > 0.) {
          vec2 px = 1. / res;
          float gx = Y(at(uv + vec2(px.x, 0.))) - Y(at(uv - vec2(px.x, 0.)));
          float gy = Y(at(uv + vec2(0., px.y))) - Y(at(uv - vec2(0., px.y)));
          float g = length(vec2(gx, gy));
          if (g > peakThr) c = mix(c, peakCol, clamp((g - peakThr) * 12. * peak, 0., 1.));
        }
        if (zebra && l > zlevel && mod(gl_FragCoord.x + gl_FragCoord.y, 10.) < 5.) c = mix(c, vec3(0.), .55);
        if (useLut && split > 0. && abs(uv.x - split) < 1.5/res.x) c = vec3(1.);
        // guides de cadrage : zone hors format assombrie, avec un filet
        vec2 hw = vec2(.5);
        if (guide > 0.) {
          float ar = res.x / res.y;
          hw = guide > ar ? vec2(.5, .5 * ar / guide) : vec2(.5 * guide / ar, .5);
          vec2 d = abs(uv - .5);
          if (d.x > hw.x || d.y > hw.y) c *= .35;
          vec2 e = abs(d - hw) * res;
          if ((e.x < 1.2 && d.y <= hw.y) || (e.y < 1.2 && d.x <= hw.x)) c = vec3(1.);
        }
        if (safe) {
          vec2 d = abs(uv - .5), h = hw * .9, e = abs(d - h) * res;
          if ((e.x < 1. && d.y <= h.y) || (e.y < 1. && d.x <= h.x)) c = mix(c, vec3(1., .85, .2), .8);
        }
        o = vec4(c, 1.);
      }`;
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const k of ["img", "lut", "useLut", "zebra", "split", "zlevel", "n", "res", "falseCol", "mono", "peak", "peakThr", "peakCol", "guide", "safe"]) this.u[k] = gl.getUniformLocation(prog, k);
    gl.uniform1i(this.u.img, 0);
    gl.uniform1i(this.u.lut, 1);
    this.imgTex = gl.createTexture();
    this.lutTex = gl.createTexture();
    this.lutN = 2;
    this.hasImage = false;
  }

  setImage(source) {
    if (!this.ok) return;
    const gl = this.gl;
    const w = source.width || source.videoWidth, h = source.height || source.videoHeight;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.hasImage = true;
    this.render();
  }

  setLut(lut) {
    if (!this.ok) return;
    this.useLut = !!lut;
    if (lut) {
      const gl = this.gl, n = lut.n;
      const rgba = new Float32Array(n * n * n * 4);
      for (let i = 0, j = 0; i < lut.data.length; i += 3, j += 4) {
        rgba[j] = lut.data[i]; rgba[j + 1] = lut.data[i + 1]; rgba[j + 2] = lut.data[i + 2]; rgba[j + 3] = 1;
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, rgba);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
      this.lutN = n;
    }
    this.render();
  }

  render() {
    if (!this.ok || !this.hasImage) return;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1i(this.u.useLut, this.useLut ? 1 : 0);
    gl.uniform1i(this.u.zebra, this.zebra ? 1 : 0);
    gl.uniform1f(this.u.split, this.split);
    gl.uniform1f(this.u.zlevel, this.zebraLevel);
    gl.uniform1f(this.u.n, this.lutN);
    gl.uniform2f(this.u.res, this.canvas.width, this.canvas.height);
    gl.uniform1i(this.u.falseCol, this.falseCol ? 1 : 0);
    gl.uniform1i(this.u.mono, this.mono ? 1 : 0);
    gl.uniform1f(this.u.peak, this.peak);
    gl.uniform1f(this.u.peakThr, this.peakThr);
    gl.uniform3f(this.u.peakCol, this.peakCol[0], this.peakCol[1], this.peakCol[2]);
    gl.uniform1f(this.u.guide, this.guide);
    gl.uniform1i(this.u.safe, this.safe ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
