#version 460 core
#include <flutter/runtime_effect.glsl>
// LensForge Mobile - direct : LUT 3D (bande 2D), avant / après, zébra, peaking, fausses couleurs, noir et blanc.
// Les textures sont lues au centre des texels et interpolées ici : le rendu ne dépend pas du filtrage de l'appareil.

uniform vec2 uSize;      // taille dessinée
uniform vec2 uTex;       // taille de l'image de la caméra (pixels)
uniform float uN;        // taille de la LUT (0 = pas de LUT)
uniform float uSplit;    // avant / après : 0 = tout avec la LUT
uniform float uZebra;    // niveau du zébra (0 = coupé)
uniform float uPeak;     // force du peaking (0 = coupé)
uniform float uFalse;    // fausses couleurs (1 = oui)
uniform float uMono;     // noir et blanc (1 = oui)
uniform vec3 uPeakCol;   // couleur du peaking
uniform sampler2D uImg;
uniform sampler2D uLut;

out vec4 fragColor;

// sur OpenGL ES (certains Android), les textures données par Flutter sont retournées verticalement
vec2 fixUv(vec2 t) {
#ifdef IMPELLER_TARGET_OPENGLES
  t.y = 1.0 - t.y;
#endif
  return t;
}

vec3 texel(vec2 ij) {
  vec2 q = clamp(ij, vec2(0.0), uTex - 1.0);
  return texture(uImg, fixUv((q + 0.5) / uTex)).rgb;
}

vec3 img(vec2 uv) {
  vec2 p = uv * uTex - 0.5;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec3 a = mix(texel(i), texel(i + vec2(1.0, 0.0)), f.x);
  vec3 b = mix(texel(i + vec2(0.0, 1.0)), texel(i + vec2(1.0, 1.0)), f.x);
  return mix(a, b, f.y);
}

vec3 lutAt(float r, float g, float b) {
  return texture(uLut, fixUv(vec2((b * uN + r + 0.5) / (uN * uN), (g + 0.5) / uN))).rgb;
}

vec3 lut3(vec3 c) {
  vec3 p = clamp(c, 0.0, 1.0) * (uN - 1.0);
  vec3 i0 = floor(p);
  vec3 i1 = min(i0 + 1.0, vec3(uN - 1.0));
  vec3 f = p - i0;
  vec3 c00 = mix(lutAt(i0.r, i0.g, i0.b), lutAt(i1.r, i0.g, i0.b), f.r);
  vec3 c10 = mix(lutAt(i0.r, i1.g, i0.b), lutAt(i1.r, i1.g, i0.b), f.r);
  vec3 c01 = mix(lutAt(i0.r, i0.g, i1.b), lutAt(i1.r, i0.g, i1.b), f.r);
  vec3 c11 = mix(lutAt(i0.r, i1.g, i1.b), lutAt(i1.r, i1.g, i1.b), f.r);
  return mix(mix(c00, c10, f.g), mix(c01, c11, f.g), f.b);
}

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// fausses couleurs : violet = bouché, bleu = sombre, vert = gris 18 %, rose = peau, jaune / rouge = brûlé
vec3 falseColor(float l) {
  if (l < 0.025) return vec3(0.55, 0.2, 0.75);
  if (l < 0.10) return vec3(0.15, 0.35, 0.95);
  if (l > 0.38 && l < 0.45) return vec3(0.2, 0.8, 0.3);
  if (l > 0.52 && l < 0.58) return vec3(0.95, 0.55, 0.65);
  if (l > 0.97) return vec3(0.95, 0.15, 0.15);
  if (l > 0.90) return vec3(0.98, 0.85, 0.2);
  return vec3(l * 0.8);
}

void main() {
  vec2 frag = FlutterFragCoord().xy;
  vec2 uv = frag / uSize;
  vec3 c = img(uv);
  if (uN > 1.5 && uv.x >= uSplit) c = lut3(c);
  float l = lum(c);
  if (uMono > 0.5) c = vec3(l);
  if (uFalse > 0.5) c = falseColor(l);
  if (uPeak > 0.0) {
    vec2 px = 1.0 / uTex;
    float gx = lum(img(uv + vec2(px.x, 0.0))) - lum(img(uv - vec2(px.x, 0.0)));
    float gy = lum(img(uv + vec2(0.0, px.y))) - lum(img(uv - vec2(0.0, px.y)));
    float g = length(vec2(gx, gy));
    float thr = 0.10;
    if (g > thr) c = mix(c, uPeakCol, clamp((g - thr) * 10.0 * uPeak, 0.0, 1.0));
  }
  if (uZebra > 0.0 && l > uZebra && mod(frag.x + frag.y, 10.0) < 5.0) c = mix(c, vec3(0.0), 0.55);
  if (uN > 1.5 && uSplit > 0.0 && abs(uv.x - uSplit) * uSize.x < 1.5) c = vec3(1.0);
  fragColor = vec4(c, 1.0);
}
