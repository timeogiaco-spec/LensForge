// Lumix Studio - moteur de rendu de l'editeur photo (WebGL2)
// Tout est non destructif : chaque rendu recalcule l'image depuis l'original + les reglages.
"use strict";

const EDITOR_FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 vUv; out vec4 outColor;

uniform sampler2D uTex;      // image de base (avec mipmaps : flous rapides)
uniform sampler2D uMask;     // pinceau : r=exposition g=saturation b=chaleur a=structure (0.5 = neutre)
uniform sampler2D uCurve;    // courbes 256x1 (r,g,b)
uniform sampler3D uLut;      // look 3D optionnel
uniform sampler2D uTex2;     // double exposition

uniform vec2 uOut, uSrc;     // tailles en pixels (sortie, base)
uniform float uA;            // rapport largeur/hauteur de l'image orientee
uniform vec2 uCropC, uCropS; // recadrage (unites : hauteur de l'image orientee = 1, centre = 0)
uniform float uRot;          // redressement (radians)
uniform mat3 uHinv;          // perspective (inverse)
uniform int uRot90; uniform bool uFlipH, uFlipV;
uniform bool uShowOutside;   // outil recadrage : montre l'image hors cadre

uniform float uExpo, uBright, uContrast, uSat, uAmb, uHigh, uShadow, uWarm, uTint, uVib, uBlacks, uWhites;
uniform float uStruct, uSharp, uDenoise;
uniform vec3 uHsl[8];        // par teinte : decalage teinte, saturation, luminosite
uniform bool uCurveOn, uLutOn; uniform float uLutMix, uLutN;
uniform int uNSel; uniform vec4 uSelA[16]; uniform vec4 uSelB[16];   // A : x, y, rayon, luminosite / B : contraste, saturation, structure, -
uniform bool uMaskOn;
uniform float uSkin, uSkinGlow;
// effet de focus
uniform int uFocusMode; uniform vec4 uFocusA; uniform vec4 uFocusB;   // A : x, y, taille, transition / B : flou, angle, luminosite exterieure, -
// effets
uniform vec4 uFx1;   // grain, delave, flou lumineux (glow), halo (bloom)
uniform vec4 uFx2;   // aberration chromatique, flou directionnel, angle, hdr
uniform vec4 uFx3;   // drama, fuite de lumiere, rayures, grunge
uniform vec4 uBW;    // actif, filtre (0 neutre,1 rouge,2 orange,3 jaune,4 vert,5 bleu), contraste, -
uniform vec3 uGradeS, uGradeH; uniform float uGradeMix;   // virage partiel : ombres / hautes lumieres
uniform vec4 uVig;   // force (neg = sombre), taille, centre x, centre y
uniform vec4 uDbl;   // actif, mode (0 ecran,1 multiplier,2 eclaircir,3 incrustation), opacite, -
uniform float uSeed;

const vec3 L = vec3(.2126, .7152, .0722);
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= .5; } return v; }
vec3 rgb2hsv(vec3 c) { vec4 K = vec4(0., -1./3., 2./3., -1.); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6. * d + 1e-10)), d / (q.x + 1e-10), q.x); }
vec3 hsv2rgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1., 2./3., 1./3.)) * 6. - 3.); return c.z * mix(vec3(1.), clamp(p - 1., 0., 1.), c.y); }

// sortie (0..1, y vers le bas) -> coordonnees dans la texture de base
vec2 geom(vec2 o) {
  vec2 p = uCropC + (o - .5) * uCropS;
  float c = cos(uRot), s = sin(uRot);
  p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  vec3 h = uHinv * vec3(p, 1.); p = h.xy / h.z;
  vec2 q = vec2(p.x / uA + .5, p.y + .5);
  if (uFlipH) q.x = 1. - q.x;
  if (uFlipV) q.y = 1. - q.y;
  if (uRot90 == 1) q = vec2(q.y, 1. - q.x); else if (uRot90 == 2) q = 1. - q; else if (uRot90 == 3) q = vec2(1. - q.y, q.x);
  return q;
}
bool inside(vec2 t) { return t.x >= 0. && t.y >= 0. && t.x <= 1. && t.y <= 1.; }
vec3 blurAt(vec2 t, float lod) {   // flou doux : 5 echantillons sur un niveau de mipmap
  vec2 d = exp2(lod) / uSrc;
  return (textureLod(uTex, t, lod).rgb * 2. + textureLod(uTex, t + vec2(d.x, d.y), lod).rgb + textureLod(uTex, t + vec2(-d.x, d.y), lod).rgb
        + textureLod(uTex, t + vec2(d.x, -d.y), lod).rgb + textureLod(uTex, t - d, lod).rgb) / 6.;
}

void main() {
  vec2 o = vec2(vUv.x, 1. - vUv.y);
  vec2 t = geom(o);
  if (!inside(t)) { outColor = vec4(vec3(uShowOutside ? .12 : .08), 1.); return; }
  vec3 c = texture(uTex, t).rgb;

  // --- flou directionnel ---
  if (uFx2.y > 0.) {
    vec2 dir = vec2(cos(uFx2.z), sin(uFx2.z)) * uFx2.y * .06;
    vec3 acc = vec3(0.); float n = 0.;
    for (int i = -8; i <= 8; i++) { vec2 tt = geom(o + dir * float(i) / 8.); if (inside(tt)) { acc += textureLod(uTex, tt, 1.).rgb; n += 1.; } }
    c = acc / max(n, 1.);
  }
  // --- aberration chromatique ---
  if (uFx2.x > 0.) {
    vec2 d = (o - .5) * uFx2.x * .012;
    vec2 tr = geom(o + d), tb = geom(o - d);
    if (inside(tr)) c.r = texture(uTex, tr).r;
    if (inside(tb)) c.b = texture(uTex, tb).b;
  }
  // --- effet de focus (flou d'objectif) ---
  float outside = 0.;
  if (uFocusMode > 0) {
    vec2 q = (o - uFocusA.xy) * vec2(uOut.x / uOut.y, 1.);
    float dist;
    if (uFocusMode == 1) dist = length(q);
    else { vec2 n = vec2(-sin(uFocusB.y), cos(uFocusB.y)); dist = abs(dot(q, n)); }
    outside = smoothstep(uFocusA.z, uFocusA.z + max(.01, uFocusA.w), dist);
    if (outside > 0. && uFocusB.x > 0.) {
      float r = uFocusB.x * outside * 40.;                 // rayon en pixels source
      float lod = clamp(log2(max(r, 1.)) - .5, 0., 8.);
      vec3 acc = textureLod(uTex, t, lod).rgb; float n = 1.;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * .5236 + .3;
        vec2 tt = t + vec2(cos(a), sin(a)) * r / uSrc;
        acc += textureLod(uTex, tt, lod).rgb; n += 1.;
      }
      c = mix(c, acc / n, smoothstep(0., .15, outside));
    }
  }

  // --- details ---
  vec3 bS = blurAt(t, 1.2), bL = blurAt(t, 4.5), bXL = blurAt(t, 6.5);
  if (uSharp != 0.) {
    vec2 d = 1. / uSrc;
    vec3 nb = (texture(uTex, t + vec2(d.x, 0)).rgb + texture(uTex, t - vec2(d.x, 0)).rgb + texture(uTex, t + vec2(0, d.y)).rgb + texture(uTex, t - vec2(0, d.y)).rgb) * .25;
    c += uSharp * 1.2 * (c - mix(nb, bS, .5));
  }
  if (uDenoise > 0.) {
    float flat_ = 1. - smoothstep(.02, .12, length(c - bS));
    c = mix(c, bS, uDenoise * (.35 + .65 * flat_));
  }
  float mid = 1. - abs(dot(c, L) - .5) * 2.;
  float structK = uStruct;
  if (uMaskOn) structK += (texture(uMask, t).a - .5) * 2.;
  if (structK != 0.) c += structK * .9 * (c - bL) * (.4 + .6 * mid);
  // portrait : lissage de la peau
  if (uSkin > 0. || uSkinGlow > 0.) {
    float cb = -.169 * c.r - .331 * c.g + .5 * c.b, cr = .5 * c.r - .419 * c.g - .081 * c.b;
    float skin = smoothstep(.02, .06, cr) * (1. - smoothstep(.17, .24, cr)) * (1. - smoothstep(-.02, .06, cb + .02)) * smoothstep(.15, .3, dot(c, L));
    vec3 smooth_ = blurAt(t, 2.2);
    c = mix(c, smooth_ + (c - blurAt(t, .6)) * .25, uSkin * skin * .85);
    c += uSkinGlow * skin * .08;
  }

  // --- exposition, balance des blancs ---
  vec3 l = pow(clamp(c, 0., 1.), vec3(2.2));
  float ex = uExpo;
  if (uMaskOn) ex += (texture(uMask, t).r - .5) * 2.4;
  l *= exp2(ex);
  float warm = uWarm + (uMaskOn ? (texture(uMask, t).b - .5) * 2. : 0.);
  l *= vec3(1. + .14 * warm, 1. - .07 * uTint, 1. - .14 * warm);
  c = pow(max(l, 0.), vec3(1. / 2.2));
  // luminosite (tons moyens)
  if (uBright != 0.) c = pow(clamp(c, 0., 1.), vec3(exp2(-uBright * .9)));
  // ambiance + hdr/drama : contraste local
  float y = dot(c, L);
  float lc = uAmb * .55 + uFx2.w * 1.6 + uFx3.x * 1.3;
  if (lc != 0.) {
    vec3 base = mix(bL, bXL, .5);
    c = c + lc * (c - base) * (.5 + .5 * mid);
    if (uAmb != 0.) { float s = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); c = mix(vec3(dot(c, L)), c, 1. + uAmb * .35 * (1. - s)); }
  }
  y = dot(c, L);
  float sh = 1. - smoothstep(0., .55, y), hi = smoothstep(.45, 1., y);
  float ny = y + uShadow * .4 * sh * (1. - y) + uHigh * .4 * hi * (uHigh > 0. ? (1. - y) : y);
  c *= (ny + 1e-4) / (y + 1e-4);
  float bp = -uBlacks * .1, wp = 1. - uWhites * .18;
  c = clamp((c - bp) / (wp - bp), 0., 1.);
  if (uContrast >= 0.) c = mix(c, c * c * (3. - 2. * c), uContrast); else c = mix(c, vec3(.5), -uContrast * .5);

  // --- couleurs ---
  y = dot(c, L);
  float satK = uSat + uFx3.x * -.35;
  if (uMaskOn) satK += (texture(uMask, t).g - .5) * 2.;
  float sp = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(y), c, 1. + satK);
  c = mix(vec3(y), c, 1. + uVib * (1. - sp));
  // teinte / saturation / luminosite par couleur
  vec3 hsv = rgb2hsv(clamp(c, 0., 1.));
  vec3 adj = vec3(0.);
  float wsum = 0.;
  const float HC[8] = float[8](0., .083, .167, .333, .5, .625, .75, .875);
  for (int i = 0; i < 8; i++) {
    float d = abs(hsv.x - HC[i]); d = min(d, 1. - d);
    float w = max(0., 1. - d / .095);
    adj += uHsl[i] * w; wsum += w;
  }
  if (dot(abs(adj), vec3(1.)) > 0.) {
    float wsat = smoothstep(.05, .25, hsv.y);
    hsv.x = fract(hsv.x + adj.x * .08 * wsat);
    hsv.y = clamp(hsv.y * (1. + adj.y * wsat), 0., 1.);
    hsv.z = clamp(hsv.z * (1. + adj.z * .5 * wsat), 0., 1.);
    c = hsv2rgb(hsv);
  }
  // reglages selectifs (points)
  for (int i = 0; i < 16; i++) {
    if (i >= uNSel) break;
    vec4 A = uSelA[i], B = uSelB[i];
    vec2 dp = (t - A.xy) * uSrc / uSrc.y;
    float w = exp(-dot(dp, dp) / (2. * A.z * A.z));
    if (w < .002) continue;
    c *= 1. + A.w * .6 * w;
    c = mix(c, c * c * (3. - 2. * c), clamp(B.x * w, 0., 1.)); if (B.x < 0.) c = mix(c, vec3(.5), -B.x * .5 * w);
    float yy = dot(c, L); c = mix(vec3(yy), c, 1. + B.y * w);
    c += B.z * w * .9 * (c - bL);
  }
  // courbes
  if (uCurveOn) { c = clamp(c, 0., 1.); c = vec3(texture(uCurve, vec2(c.r, .5)).r, texture(uCurve, vec2(c.g, .5)).g, texture(uCurve, vec2(c.b, .5)).b); }
  // look 3D
  if (uLutOn) c = mix(c, texture(uLut, clamp(c, 0., 1.) * ((uLutN - 1.) / uLutN) + .5 / uLutN).rgb, uLutMix);

  // --- effets ---
  // virage partiel (film, vintage...)
  if (uGradeMix > 0.) { float yy = dot(c, L); vec3 g = mix(uGradeS, uGradeH, smoothstep(.1, .9, yy)); c = mix(c, c * g * 1.2 + (g - .5) * .12, uGradeMix); }
  // noir et blanc avec filtre couleur
  if (uBW.x > .5) {
    vec3 w = vec3(.30, .59, .11);
    int f = int(uBW.y + .5);
    if (f == 1) w = vec3(.75, .2, .05); else if (f == 2) w = vec3(.6, .35, .05); else if (f == 3) w = vec3(.45, .48, .07);
    else if (f == 4) w = vec3(.2, .7, .1); else if (f == 5) w = vec3(.1, .3, .6);
    float g = clamp(dot(c, w), 0., 1.);
    g = mix(g, g * g * (3. - 2. * g), uBW.z);
    c = vec3(g);
  }
  // flou lumineux / halo
  vec3 gl = mix(bL, bXL, .4);
  if (uFx1.z > 0.) c = mix(c, 1. - (1. - c) * (1. - gl * .9), uFx1.z * .6);
  if (uFx1.w > 0.) c += max(gl - .55, 0.) * 2.2 * uFx1.w;
  // delave
  if (uFx1.y > 0.) c = mix(c, vec3(.12) + c * .82, uFx1.y);
  // double exposition
  if (uDbl.x > .5) {
    float ar2 = float(textureSize(uTex2, 0).x) / float(textureSize(uTex2, 0).y), arO = uOut.x / uOut.y;
    vec2 q = o - .5; if (arO > ar2) q.y *= ar2 / arO; else q.x *= arO / ar2;
    vec3 d = texture(uTex2, q + .5).rgb;
    vec3 r;
    int m = int(uDbl.y + .5);
    if (m == 0) r = 1. - (1. - c) * (1. - d); else if (m == 1) r = c * d; else if (m == 2) r = max(c, d);
    else r = mix(2. * c * d, 1. - 2. * (1. - c) * (1. - d), step(.5, c));
    c = mix(c, r, uDbl.z);
  }
  // fuite de lumiere (retrolux)
  if (uFx3.y > 0.) {
    vec2 p1 = vec2(fract(uSeed * 3.7), fract(uSeed * 7.1) * .6), p2 = vec2(1. - fract(uSeed * 5.3) * .4, .4 + fract(uSeed * 2.9) * .6);
    float l1 = exp(-dot(o - p1, o - p1) * 6.), l2 = exp(-dot(o - p2, o - p2) * 9.);
    c = 1. - (1. - c) * (1. - (vec3(1., .45, .15) * l1 + vec3(1., .2, .45) * l2) * uFx3.y * .9);
  }
  // rayures et poussieres
  if (uFx3.z > 0.) {
    float x = o.x * uOut.x;
    float line = step(.9985, hash(vec2(floor(x / 2.), floor(uSeed * 50.)))) * (.5 + .5 * noise(vec2(x * .1, o.y * 30.)));
    float dust = step(.9993, hash(floor(o * uOut / 3.) + uSeed));
    c = mix(c, vec3(.92, .9, .85), (line * .6 + dust) * uFx3.z);
  }
  // grunge
  if (uFx3.w > 0.) {
    float tex = fbm(o * vec2(uOut.x / uOut.y, 1.) * 6. + uSeed * 10.);
    float spots = smoothstep(.55, .8, fbm(o * 20. + uSeed * 3.));
    c = mix(c, c * (.6 + .8 * tex) * vec3(1.05, 1., .88) - spots * .25, uFx3.w);
  }
  // vignettage (+ luminosite exterieure de l'effet de focus)
  vec2 vq = (o - uVig.zw) * vec2(uOut.x / uOut.y, 1.);
  float vd = length(vq);
  if (uVig.x != 0.) c *= 1. + uVig.x * smoothstep(uVig.y * .4, uVig.y * .4 + .65, vd);
  if (uFocusMode > 0 && uFocusB.z != 0.) c *= 1. + uFocusB.z * .5 * outside;
  // grain
  if (uFx1.x > 0.) {
    float g = (hash(o * uOut + uSeed * 91.) - .5) + (hash(o * uOut * .5 + 7.) - .5) * .6;
    c += g * uFx1.x * .22 * (.4 + .6 * (1. - abs(dot(c, L) - .5) * 2.));
  }
  outColor = vec4(clamp(c, 0., 1.), 1.);
}`;

const EDITOR_VS = `#version 300 es
in vec2 p; out vec2 vUv; void main(){ vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

class EditorGL {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    this.ok = !!gl;
    if (!gl) return;
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, EDITOR_VS)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, EDITOR_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i), name = info.name.replace(/\[0\]$/, "");
      this.u[name] = gl.getUniformLocation(prog, info.name);
    }
    this.tex = gl.createTexture(); this.mask = gl.createTexture(); this.curve = gl.createTexture();
    this.lut = gl.createTexture(); this.tex2 = gl.createTexture();
    [["uTex", 0], ["uMask", 1], ["uCurve", 2], ["uLut", 3], ["uTex2", 4]].forEach(([k, i]) => gl.uniform1i(this.u[k], i));
    this._init1x1(this.tex2, 4);
    this._init1x1(this.mask, 1, [128, 128, 128, 128]);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.srcW = 0; this.srcH = 0;
    this.fbo = null;
  }
  _init1x1(tex, unit, px = [0, 0, 0, 255]) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px));
  }
  _params2D(mip) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  setBase(source) {   // ImageBitmap, canvas ou ImageData
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    this._params2D(true);
    this.srcW = source.width; this.srcH = source.height;
  }
  setMask(canvas) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    this._params2D(false);
  }
  setCurve(rgba256) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.curve);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba256);
    this._params2D(false);
  }
  setLut(lut) {
    if (!lut) return;
    const gl = this.gl, n = lut.n, rgba = new Float32Array(n * n * n * 4);
    for (let i = 0, j = 0; i < lut.data.length; i += 3, j += 4) { rgba[j] = lut.data[i]; rgba[j + 1] = lut.data[i + 1]; rgba[j + 2] = lut.data[i + 2]; rgba[j + 3] = 1; }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, rgba);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    this.lutN = n;
  }
  setTex2(source) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.tex2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    this._params2D(true);
  }

  // Rendu : g = geometrie calculee par l'editeur, s = etat ; target = null (ecran) ou {w, h} (export)
  render(g, s, outW, outH, toFbo = false) {
    const gl = this.gl, u = this.u;
    if (toFbo) {
      if (this.fbo) { gl.deleteFramebuffer(this.fbo.fb); gl.deleteTexture(this.fbo.t); }
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, outW, outH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.fbo = { fb, t };
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
    }
    gl.viewport(0, 0, outW, outH);
    const f1 = (k, v) => u[k] && gl.uniform1f(u[k], v || 0);
    const i1 = (k, v) => u[k] && gl.uniform1i(u[k], v || 0);
    gl.uniform2f(u.uOut, outW, outH);
    gl.uniform2f(u.uSrc, this.srcW, this.srcH);
    f1("uA", g.a);
    gl.uniform2f(u.uCropC, g.cropC[0], g.cropC[1]);
    gl.uniform2f(u.uCropS, g.cropS[0], g.cropS[1]);
    f1("uRot", g.rot);
    gl.uniformMatrix3fv(u.uHinv, false, g.hinv);
    i1("uRot90", s.rot90); i1("uFlipH", s.flipH ? 1 : 0); i1("uFlipV", s.flipV ? 1 : 0);
    i1("uShowOutside", g.showOutside ? 1 : 0);
    const a = s.adj;
    f1("uExpo", a.exposure); f1("uBright", a.brightness); f1("uContrast", a.contrast); f1("uSat", a.saturation);
    f1("uAmb", a.ambiance); f1("uHigh", a.highlights); f1("uShadow", a.shadows); f1("uWarm", a.warmth); f1("uTint", a.tint);
    f1("uVib", a.vibrance); f1("uBlacks", a.blacks); f1("uWhites", a.whites);
    f1("uStruct", s.details.structure); f1("uSharp", s.details.sharpen); f1("uDenoise", s.details.denoise);
    const hsl = new Float32Array(24);
    HSL_BANDS.forEach((b, i) => { const v = s.hsl[b.k]; hsl[i * 3] = v.h; hsl[i * 3 + 1] = v.s; hsl[i * 3 + 2] = v.l; });
    gl.uniform3fv(u.uHsl, hsl);
    i1("uCurveOn", s.curvesActive ? 1 : 0);
    i1("uLutOn", s.lookLut ? 1 : 0); f1("uLutMix", s.lookLutMix); f1("uLutN", this.lutN || 2);
    const n = Math.min(16, s.selective.length);
    const A = new Float32Array(64), B = new Float32Array(64);
    s.selective.slice(0, 16).forEach((p, i) => { A.set([p.x, p.y, p.r, p.bright], i * 4); B.set([p.contrast, p.sat, p.struct, 0], i * 4); });
    i1("uNSel", n); gl.uniform4fv(u.uSelA, A); gl.uniform4fv(u.uSelB, B);
    i1("uMaskOn", s.maskOn ? 1 : 0);
    f1("uSkin", s.portrait.smooth); f1("uSkinGlow", s.portrait.glow);
    const fc = s.focus;
    i1("uFocusMode", fc.mode === "radial" ? 1 : fc.mode === "linear" ? 2 : 0);
    gl.uniform4f(u.uFocusA, fc.x, fc.y, fc.size, fc.feather);
    gl.uniform4f(u.uFocusB, fc.blur, fc.angle, fc.outBright, 0);
    const e = s.fx;
    gl.uniform4f(u.uFx1, e.grain, e.fade, e.glow, e.bloom);
    gl.uniform4f(u.uFx2, e.chroma, e.motion, e.motionAngle, e.hdr);
    gl.uniform4f(u.uFx3, e.drama, e.leak, e.scratch, e.grunge);
    gl.uniform4f(u.uBW, e.bw ? 1 : 0, e.bwFilter, e.bwContrast, 0);
    gl.uniform3fv(u.uGradeS, e.gradeS); gl.uniform3fv(u.uGradeH, e.gradeH); f1("uGradeMix", e.gradeMix);
    const v = s.vignette;
    gl.uniform4f(u.uVig, v.amount, v.size, v.x, v.y);
    gl.uniform4f(u.uDbl, e.dblOn ? 1 : 0, e.dblMode, e.dblOpacity, 0);
    f1("uSeed", e.seed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  readPixels(w, h) {   // apres render(..., true)
    const gl = this.gl, px = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // WebGL lit de bas en haut : on retourne
    const row = w * 4, tmp = new Uint8ClampedArray(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row, b = (h - 1 - y) * row;
      tmp.set(px.subarray(a, a + row)); px.copyWithin(a, b, b + row); px.set(tmp, b);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px;
  }
}

const HSL_BANDS = [
  { k: "red", label: "Rouges", c: "#e5484d" }, { k: "orange", label: "Oranges", c: "#f08c2e" }, { k: "yellow", label: "Jaunes", c: "#e8c62b" },
  { k: "green", label: "Verts", c: "#46a758" }, { k: "aqua", label: "Turquoises", c: "#12a594" }, { k: "blue", label: "Bleus", c: "#3e63dd" },
  { k: "purple", label: "Violets", c: "#8e4ec6" }, { k: "magenta", label: "Magentas", c: "#d6409f" },
];
