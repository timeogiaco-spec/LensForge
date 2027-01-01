// Lumix Studio - calcul des LUT (V-Log/V-Gamut -> Rec.709) et rendu WebGL.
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

  const DEFAULTS = { exposure: 0, contrast: 1, saturation: 1, temperature: 0, tint: 0,
                     shadowsTeal: 0, highlightsWarm: 0, fade: 0, whites: 1 };

  const TEMPLATES = {
    "Neutre": {},
    "Teal & Orange": { contrast: 1.1, saturation: 1.12, shadowsTeal: 1, highlightsWarm: 1 },
    "Film chaud": { temperature: 0.45, saturation: 0.85, contrast: 0.9, fade: 0.045, whites: 0.97 },
    "Moody froid": { temperature: -0.45, saturation: 0.72, contrast: 1.15, whites: 0.93, exposure: -0.2 },
    "Pastel lumineux": { exposure: 0.35, contrast: 0.85, saturation: 0.8, fade: 0.06, highlightsWarm: 0.4 },
    "Noir et blanc": { saturation: 0, contrast: 1.2 },
  };

  function transform(p) {
    p = Object.assign({}, DEFAULTS, p);
    const tone = makeTone(0.55 * p.contrast, 0.45);
    const expo = Math.pow(2, p.exposure);
    const wb = [1 + 0.1 * p.temperature, 1 - 0.05 * p.tint, 1 - 0.1 * p.temperature];
    return (r, g, b) => {
      const lr = vlogToLin(r), lg = vlogToLin(g), lb = vlogToLin(b);
      let c = [0, 1, 2].map((i) => {
        const v = M[i][0] * lr + M[i][1] * lg + M[i][2] * lb;
        const soft = Math.max(v, 0) + 0.02 * Math.min(v, 0);
        return tone(Math.max(soft, 0) * expo * wb[i]);
      });
      let l = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
      c = c.map((v) => l + (v - l) * p.saturation);
      l = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
      const sh = (1 - smooth(0, 0.55, l)) * p.shadowsTeal, hi = smooth(0.35, 1, l) * p.highlightsWarm;
      c[0] += sh * -0.035 + hi * 0.04;
      c[1] += sh * 0.012 + hi * 0.008;
      c[2] += sh * 0.04 + hi * -0.04;
      return c.map((v) => clamp01(p.fade + v * (p.whites - p.fade)));
    };
  }

  // Grille n^3, rouge qui varie le plus vite (ordre .cube et .vlt)
  function generate(params, n) {
    const fn = transform(params);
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
    const lines = [`TITLE "${name}"`, "# Lumix Studio - entree V-Log/V-Gamut, sortie Rec.709",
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

  return { DEFAULTS, TEMPLATES, generate, resample, toCube, toVlt, parseCube, sample };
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
    const vs = `#version 300 es
      in vec2 p; out vec2 uv;
      void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
    const fs = `#version 300 es
      precision highp float; precision highp sampler3D;
      in vec2 uv; out vec4 o;
      uniform sampler2D img; uniform sampler3D lut;
      uniform bool useLut, zebra; uniform float split, zlevel, n; uniform vec2 res;
      void main(){
        vec3 c = texture(img, vec2(uv.x, 1. - uv.y)).rgb;
        if (useLut && uv.x >= split) {
          c = texture(lut, c*((n-1.)/n) + 0.5/n).rgb;
        }
        if (zebra && dot(c, vec3(.2126,.7152,.0722)) > zlevel &&
            mod(gl_FragCoord.x + gl_FragCoord.y, 10.) < 5.) c = mix(c, vec3(0.), .55);
        if (useLut && split > 0. && abs(uv.x - split) < 1.5/res.x) c = vec3(1.);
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
    for (const k of ["img", "lut", "useLut", "zebra", "split", "zlevel", "n", "res"]) this.u[k] = gl.getUniformLocation(prog, k);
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
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
