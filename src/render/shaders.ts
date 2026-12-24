export const MAX_FIELD = 24;
export const MAX_HOLES = 16;

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec4 uView;   // world rect on this canvas
uniform float uPx;    // world units per device pixel
uniform float uTime;
uniform vec3 uPal[11];
const float CELL = 6.5;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// Halftone screen locked to the desktop, so the dots line up from one window to the next.
float tone(vec2 w, float v) {
  if (v <= .015) return 0.;
  vec2 f = fract(rot(.42) * w / CELL) - .5;
  float r = clamp(v, 0., 1.) * .76;
  float aa = max(uPx / CELL, .04) * .8;
  return smoothstep(r + aa, r - aa, length(f));
}
vec3 grain(vec3 c, vec2 w) {
  return c + (hash(floor(w * 1.0)) - .5) * .035;
}
`;

export const QUAD_VS = /* glsl */ `#version 300 es
uniform vec4 uView;
out vec2 vW;
out vec2 vUv;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = q;
  vW = uView.xy + vec2(q.x, 1. - q.y) * uView.zw;
  gl_Position = vec4(q * 2. - 1., 0., 1.);
}`;

export const BACK_FS = /* glsl */ `${COMMON}
uniform vec4 uField[${MAX_FIELD}]; // x, y, strength, radius
uniform int uFieldN;
uniform int uMode;
uniform vec4 uExtra;
in vec2 vW;
out vec4 o;

float swell(vec2 w) {
  vec2 p = w * .0021;
  float t = uTime * .05;
  return sin(p.x * 1.7 + t) * cos(p.y * 1.3 - t * .7) + .5 * sin(p.x * 3.1 - p.y * 2.3 + t * 1.3) + .25 * sin(p.y * 6.1 + p.x * 1.1 - t);
}
float contour(float v, float width) {
  float f = abs(fract(v - .5) - .5) / max(fwidth(v), 1e-5);
  return 1. - smoothstep(width - .6, width + .6, f);
}
void main() {
  vec2 w = vW;
  vec3 paper = uPal[0], line = uPal[1], deep = uPal[4];
  vec3 col = paper;
  float phi = 0.;
  for (int i = 0; i < uFieldN; i++) {
    vec4 f = uField[i];
    vec2 d = w - f.xy;
    phi += f.z * f.w / sqrt(dot(d, d) + f.w * f.w);
  }
  float dev = uPx > .75 ? 1. : .5 / uPx;
  if (uMode == 0) {
    float v = phi + swell(w) * .16;
    col = mix(col, deep, tone(w, smoothstep(.35, 1.9, v) * .85));
    float major = contour(v * 2., 1.1 * dev);
    float minor = contour(v * 8., .55 * dev);
    col = mix(col, line, minor * .20 + major * .34);
    // Stars: one candidate per cell, crosses and pinpricks.
    vec2 g = floor(w / 74.);
    float h = hash(g + 3.7);
    if (h > .52) {
      vec2 c = (g + .2 + .6 * vec2(hash(g + 11.), hash(g + 29.))) * 74.;
      vec2 d = abs(w - c);
      float tw = .55 + .45 * sin(uTime * (1. + h * 2.) + h * 60.);
      float s = h > .93 ? 5.5 * tw : h > .8 ? 2.6 : 1.5;
      float cross = min(max(d.x - s, d.y - .55), max(d.y - s, d.x - .55));
      float dotd = length(d) - s * .7;
      float m = h > .93 ? cross : dotd;
      col = mix(col, line, (1. - smoothstep(-uPx, uPx, m)) * (h > .8 ? .95 : .6));
    }
  } else if (uMode == 1) {
    // Room: a pegboard that bulges around forces.
    vec2 q = w / 34.;
    vec2 f = fract(q) - .5;
    float r = .055 + clamp(abs(phi) * .12, 0., .3);
    float aa = uPx / 34.;
    col = mix(col, phi < 0. ? uPal[2] : deep, smoothstep(r + aa, r - aa, length(f)));
    col = mix(col, line, contour(phi * 3., .8 * dev) * smoothstep(.12, .5, abs(phi)) * .5);
  } else if (uMode == 2) {
    // Water: long slow bands, light nearer the surface.
    vec2 p = w * .004;
    float t = uTime * .12;
    float b = sin(p.y * 5. + sin(p.x * 1.6 + t) * 1.4 + sin(p.x * .7 - t * .6) * 1.9 + phi * 1.6);
    col = mix(col, deep, tone(w, clamp(.33 + .33 * b, 0., 1.) * .72));
    float c = contour(p.y * 1.3 + sin(p.x * 1.6 + t) * .36 + sin(p.x * .7 - t * .6) * .48 + phi * .5, .8 * dev);
    col = mix(col, line, c * .30);
  } else if (uMode == 3) {
    col = mix(col, deep, tone(w, .10));
  } else {
    // Stave: pitch rises up the screen; uExtra = top, spacing, count.
    float y = (w.y - uExtra.x) / uExtra.y;
    float f = abs(fract(y) - .5) * uExtra.y;
    float on = step(0., y) * step(y, uExtra.z);
    col = mix(col, line, on * (1. - smoothstep(.4 * dev * uPx, 1.6 * dev * uPx, f)) * .28);
    col = mix(col, deep, tone(w, smoothstep(.5, 1.7, phi) * .7));
  }
  o = vec4(grain(col, w), 1.);
}`;

export const SHAPE_VS = /* glsl */ `#version 300 es
uniform vec4 uView;
layout(location=0) in vec4 a0; // x y hw hh
layout(location=1) in vec4 a1; // angle shape p0 p1
layout(location=2) in vec4 a2; // inkA inkB alpha p2
layout(location=3) in vec4 a3; // clip nx ny d, p3
out vec2 vP;
out vec2 vW;
flat out vec4 vA0;
flat out vec4 vA1;
flat out vec4 vA2;
flat out vec4 vA3;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vP = q * (a0.zw + 3.);
  float c = cos(a1.x), s = sin(a1.x);
  vW = a0.xy + vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c);
  vA0 = a0; vA1 = a1; vA2 = a2; vA3 = a3;
  vec2 ndc = (vW - uView.xy) / uView.zw * 2. - 1.;
  gl_Position = vec4(ndc.x, -ndc.y, 0., 1.);
}`;

export const SHAPE_FS = /* glsl */ `${COMMON}
in vec2 vP;
in vec2 vW;
flat in vec4 vA0;
flat in vec4 vA1;
flat in vec4 vA2;
flat in vec4 vA3;
out vec4 o;

float ink(float d) { return 1. - smoothstep(-uPx * .7, uPx * .7, d); }
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float ell(vec2 p, vec2 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.) / max(k1, 1e-5); }

void main() {
  if (dot(vA3.xyz, vA3.xyz) > 0. && dot(vW, vA3.xy) < vA3.z) discard;
  int shape = int(vA1.y + .5);
  vec2 p = vP;
  vec2 hs = vA0.zw;
  float R = min(hs.x, hs.y);
  float p0 = vA1.z, p1 = vA1.w, p2 = vA2.w, p3 = vA3.w;
  vec3 A = uPal[int(vA2.x + .5)];
  vec3 B = uPal[int(vA2.y + .5)];
  vec3 col = A;
  float m = 0.;
  // Light always falls from the upper left of the desktop.
  float c = cos(-vA1.x), s = sin(-vA1.x);
  vec2 L = normalize(vec2(-.6 * c + .8 * s, -.6 * s - .8 * c));

  if (shape == 0) {            // disc, halftone shaded. p0 shade amount
    float d = length(p) - R;
    m = ink(d);
    float sh = smoothstep(-.35, 1.05, -dot(p / R, L)) * p0;
    col = mix(A, B, tone(vW, sh));
  } else if (shape == 1) {     // ring. p0 thickness
    m = ink(abs(length(p) - R + p0 * .5) - p0 * .5);
  } else if (shape == 2) {     // rounded box, shaded. p0 corner, p1 shade
    m = ink(box(p, hs, p0));
    col = mix(A, B, tone(vW, smoothstep(-.4, 1.1, -dot(p / hs, L)) * p1));
  } else if (shape == 3) {     // star. p0 points, p1 inner radius
    float n = 3.14159265 / p0;
    float a = abs(mod(atan(p.y, p.x) + n, 2. * n) - n);
    vec2 q = length(p) * vec2(cos(a), sin(a));
    vec2 tip = vec2(R, 0.), dent = R * p1 * vec2(cos(n), sin(n));
    vec2 e = normalize(dent - tip);
    m = ink((q.x - tip.x) * -e.y * -1. + (q.y - tip.y) * -e.x);
  } else if (shape == 4) {     // capsule bar
    m = ink(box(p, hs, R));
  } else if (shape == 5) {     // small eye. p0,p1 gaze, p2 lid 0 open..1 shut
    float d = length(p) - R;
    m = ink(d);
    col = mix(A, B, ink(length(p - vec2(p0, p1) * R * .45) - R * .52));
    col = mix(col, A, ink(length(p - vec2(p0, p1) * R * .45 + R * vec2(.16, .2)) - R * .15));
    m *= step(abs(p.y), R * (1. - p2) + uPx);
  } else if (shape == 6) {     // jelly bell. p0 pulse phase
    float sq = 1. + .13 * sin(p0);
    vec2 q = vec2(p.x / sq, p.y * sq);
    float d = ell(q + vec2(0., R * .15), vec2(R * .82, R * .74));
    float skirt = q.y - R * .28 - sin(q.x / R * 9. + p0) * R * .07;
    m = ink(max(d, skirt));
    col = mix(A, B, tone(vW, smoothstep(.75, -.6, -q.y / R) * .95));
  } else if (shape == 7) {     // fish. p0 swim phase, p1 pattern
    float x = p.x / hs.x;
    float y = p.y - sin(x * 2.6 - p0) * hs.y * .34 * (1. - x) * .6;
    float body = ell(vec2(p.x - hs.x * .2, y), vec2(hs.x * .76, hs.y * .62));
    float tail = max(abs(y) - (-x - .42) * hs.y * 1.5, max(-p.x - hs.x * .98, p.x + hs.x * .4));
    m = ink(min(body, tail));
    col = mix(A, B, p1 > .5 ? step(.5, fract(x * 2.2 + .2)) : tone(vW, smoothstep(-.2, 1., y / hs.y) * .9));
  } else if (shape == 8) {     // portal mouth. p0 spin, p1 charge
    float d = ell(p, hs);
    float a = atan(p.y / hs.y, p.x / hs.x);
    float r = length(p / hs);
    float sw = fract(a / 6.2831853 * 3. + r * 1.4 - p0 * .5);
    m = ink(d);
    col = mix(B, A, smoothstep(.5 - fwidth(r) * 2., .5 + fwidth(r) * 2., abs(sw - .5) * 2. * (.4 + r * .7)));
    col = mix(col, A, step(1. - 5. / hs.x, r));
    col = mix(col, uPal[6], clamp(p1, 0., 1.) * step(r, p1));
  } else if (shape == 9) {     // halo of shrinking dots. p0 strength
    float r = length(p / hs);
    m = tone(vW, p0 * smoothstep(1., .1, r));
  } else if (shape == 10) {    // flower. p0 petals, p1 openness
    float a = atan(p.y, p.x);
    float r = R * (.62 + .34 * cos(a * p0) * p1);
    m = ink((length(p) - r) * .8);
    col = mix(A, B, ink(length(p) - R * .26));
  } else if (shape == 11) {    // progress arc from the top, clockwise. p0 fraction, p1 thickness
    float d = abs(length(p) - R + p1 * .5) - p1 * .5;
    float a = fract(atan(p.x, -p.y) / 6.2831853);
    m = ink(d) * step(a, p0);
  } else if (shape == 12) {    // travelling wave front, breaking into dots. p0 thickness, p1 ink
    float r = length(p);
    float e = (R - r) / p0;
    float v = step(0., e) * smoothstep(1., 0., e);
    m = max(tone(vW, v * p1), ink(abs(R - r - 1.) - 1.) * p1);
  } else if (shape == 13) {    // planet's ring seen edge-on. p0 thickness, p1 0 all / 1 near / 2 far half
    vec2 rr = hs - 1.;
    float d = abs(ell(p, rr) + p0 * .5) - p0 * .5 * clamp(abs(p.x) / hs.x + .25, 0., 1.);
    m = ink(d);
    if (p1 > .5) m *= p1 < 1.5 ? step(0., p.y) : step(p.y, 0.);
  } else if (shape == 14) {    // the Neighbour's eye. p0,p1 gaze, p2 lid
    float open = 1. - p2;
    float lid = hs.y * open * (1. - pow(abs(p.x) / hs.x, 2.2));
    float d = abs(p.y) - lid;
    m = ink(d - 9.);
    vec2 g = p - vec2(p0, p1) * vec2(hs.x * .42, hs.y * .34);
    float r = length(g), ir = hs.y * .62, a = atan(g.y, g.x);
    col = uPal[6];
    col = mix(col, uPal[4], tone(vW, smoothstep(.45, 1.1, length(p / hs)) * .8));
    float rays = .5 + .5 * sin(a * 26. + sin(a * 7.) * 2.);
    vec3 iris = mix(A, B, smoothstep(.35, .65, rays * smoothstep(ir * .4, ir, r)));
    col = mix(col, iris, ink(r - ir));
    col = mix(col, uPal[7], max(ink(r - ir * .46), ink(abs(r - ir) - 3.)));
    col = mix(col, uPal[6], ink(length(g + ir * vec2(.26, .3)) - ir * .15));
    col = mix(uPal[7], col, ink(d));
  } else if (shape == 15) {    // flat rectangle, for overprinting
    m = 1. - step(0., max(abs(p.x) - hs.x, abs(p.y) - hs.y));
  } else if (shape == 16) {    // banded planet. p0 band seed, p1 shade
    float d = length(p) - R;
    m = ink(d);
    float y = p.y / R;
    float bands = sin(y * 9. + p0 * 7. + sin(p.x / R * 2. + p0) * .5) + .5 * sin(y * 21. + p0);
    col = mix(A, B, smoothstep(-.05, .05, bands - .35));
    col = mix(col, uPal[7], tone(vW, smoothstep(-.1, 1.15, -dot(p / R, L)) * p1));
  } else if (shape == 17) {    // comet tail, head at +x
    float x = clamp((p.x + hs.x) / (2. * hs.x), 0., 1.);
    float w = hs.y * x;
    float v = smoothstep(1., .2, abs(p.y) / max(w, .01)) * x;
    m = tone(vW, v * p0) * step(abs(p.x), hs.x);
  } else if (shape == 18) {    // cup: open at the top. p0 wall thickness
    float outer = box(p, hs, 8.);
    float inner = box(p + vec2(0., p0), hs - vec2(p0, 0.), 3.);
    m = ink(max(outer, -inner));
    float fill = step(hs.y - p1 * hs.y * 2., p.y);
    float liquid = ink(max(inner, outer)) * fill;
    col = mix(A, B, liquid * (1. - m));
    m = max(m, liquid * .9);
  } else {                     // 19: double-headed door mark
    m = ink(abs(abs(p.x) - hs.x * .5 + abs(p.y) * .6) - 1.6) * step(abs(p.y), hs.y);
  }
  m *= vA2.z;
  if (m <= .003) discard;
  o = vec4(grain(col, vW) * m, m);
}`;

export const WALL_FS = /* glsl */ `${COMMON}
uniform vec4 uHole[${MAX_HOLES}]; // centre, half size
uniform float uRound[${MAX_HOLES}];
uniform int uHoleN;
uniform float uIris;
uniform vec4 uIrisAt; // x y radius
in vec2 vW;
out vec4 o;
float hole(vec2 w, vec2 off) {
  float d = 1e5;
  for (int i = 0; i < uHoleN; i++) {
    vec4 h = uHole[i];
    vec2 q = abs(w - h.xy - off) - h.zw + uRound[i];
    d = min(d, length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uRound[i]);
  }
  if (uIris > 0.) d = min(d, length(w - uIrisAt.xy - off) - uIrisAt.z);
  return d;
}
void main() {
  float aa = uPx * .7;
  float cut = hole(vW, vec2(0.));
  float back = hole(vW, vec2(7., 9.));
  float wall = smoothstep(-aa, aa, cut);
  float rim = smoothstep(-aa, aa, back) * (1. - wall);
  // The board has thickness: you see its cut edge on the upper left of every hole.
  vec3 board = uPal[5];
  vec3 edge = board * .62;
  vec3 col = mix(edge, board, wall);
  float m = max(wall, rim);
  if (m <= .003) discard;
  o = vec4(grain(col, vW) * m, m);
}`;

/** The old world, frozen, burning away from the point where the new one was chosen. */
export const WIPE_FS = /* glsl */ `${COMMON}
uniform sampler2D uOld;
uniform vec4 uWipe; // x y radius
in vec2 vW;
in vec2 vUv;
out vec4 o;
void main() {
  float d = length(vW - uWipe.xy) - uWipe.z;
  d += sin(atan(vW.y - uWipe.y, vW.x - uWipe.x) * 7.) * 14.;
  float keep = step(120., d) + tone(vW, clamp(d / 120., 0., 1.)) * step(d, 120.);
  if (d < 0.) discard;
  vec3 c = texture(uOld, vUv).rgb;
  o = vec4(c, 1.) * clamp(keep, 0., 1.);
}`;
