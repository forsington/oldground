const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** Every moving vertex fetches its plate's rotation for the current moment and turns by it. */
const PLATE = `
uniform sampler2D uPlates;
uniform mat4 uViewProj;
uniform vec3 uOut;
uniform float uHorizon;
vec3 turn(vec3 v, int plate) {
  vec4 q = texelFetch(uPlates, ivec2(plate, 0), 0);
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
`;

/**
 * Shared look of the ground. The elevation maps on either side of the current moment are read where the
 * ground lay in each, so that hills travel with their plate while one map turns into the next.
 */
const GROUND = `
uniform sampler2D uLand, uMapA, uMapB;
uniform float uToday, uMix, uPixel, uRelief, uDist;
uniform vec3 uRight, uUp, uOut;
const float PI = 3.14159265;
const float CELL = PI / 1024.0;
const vec3 ABYSS = vec3(0.007, 0.013, 0.034);
const vec3 DEEP = vec3(0.012, 0.034, 0.078);
const vec3 SLOPE = vec3(0.022, 0.080, 0.150);
const vec3 SHELF = vec3(0.050, 0.170, 0.245);
const vec3 LOW = vec3(0.118, 0.110, 0.099);
const vec3 MID = vec3(0.275, 0.243, 0.203);
const vec3 HIGH = vec3(0.680, 0.635, 0.570);
const vec3 AIR = vec3(0.24, 0.46, 0.78);
vec3 spin(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
vec2 sheet(vec3 v) { return vec2(atan(v.y, v.x) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(v.z, -1.0, 1.0)) / PI); }
float todaysLand(vec3 v) { return (textureLod(uLand, sheet(v), 0.0).r * 255.0 - 128.0) / 32.0; }
// Up close the map is read through a cubic B-spline, so its cells do not show. Far off its smaller copies serve.
float peek(sampler2D map, vec3 v, float lod) {
  vec2 uv = sheet(v);
  if (lod > 0.0) return textureLod(map, uv, lod).r;
  const vec2 size = vec2(2048.0, 1024.0);
  vec2 x = uv * size - 0.5, i = floor(x), f = x - i, g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 lo = w0 + w1, hi = w2 + w3;
  vec4 at = vec4(i - 0.5 + w1 / lo, i + 1.5 + w3 / hi) / size.xyxy;
  float a = mix(textureLod(map, at.zy, 0.0).r, textureLod(map, at.xy, 0.0).r, lo.x);
  float b = mix(textureLod(map, at.zw, 0.0).r, textureLod(map, at.xw, 0.0).r, lo.x);
  return mix(b, a, lo.y);
}
float level(vec3 a, vec3 b, float lod) {
  return mix(peek(uMapA, a, lod), peek(uMapB, b, lod), uMix) * 2.00787 - 1.00787;
}
float metres(float e) { return e * abs(e) * 6000.0; }
float grid(vec3 n) {
  float lat = asin(clamp(n.z, -1.0, 1.0)) * 180.0 / PI;
  float lon = atan(n.y, n.x) * 180.0 / PI;
  float a = abs(fract(lat / 30.0 + 0.5) - 0.5) * 30.0;
  float b = abs(fract(lon / 30.0 + 0.5) - 0.5) * 30.0 * cos(lat * PI / 180.0);
  float wa = max(fwidth(lat), 1e-5), wb = max(length(vec2(dFdx(n.x), dFdy(n.x))) + length(vec2(dFdx(n.y), dFdy(n.y))), 1e-6) * 57.3;
  float la = 1.0 - smoothstep(0.5, 1.5, a / wa);
  float lo = (1.0 - smoothstep(0.5, 1.5, b / wb)) * step(abs(lat), 75.0);
  float eq = la * step(abs(lat), 15.0);
  return max(max(la, lo) * 0.35, eq);
}
/** The point under this pixel, painted. qa and qb carry it to where it lay in either map, home to today. */
vec3 paint(vec3 n, vec4 now, vec4 qa, vec4 qb, bool gap) {
  vec3 view = normalize(uOut * uDist - n);
  float tilt = max(dot(n, view), 0.12);
  float foot = uPixel * length(uOut * uDist - n) / sqrt(tilt);
  float lod = log2(foot / CELL);
  vec3 home = spin(vec4(-now.xyz, now.w), n);
  vec3 toLight = uUp - uRight;
  toLight = normalize(toLight - n * dot(toLight, n));
  float reach = max(CELL * 0.8, foot);
  vec3 step_ = spin(vec4(-now.xyz, now.w), toLight) * reach;
  float e = level(spin(qa, home), spin(qb, home), lod);
  float e1 = level(spin(qa, normalize(home + step_)), spin(qb, normalize(home + step_)), lod);
  float e0 = level(spin(qa, normalize(home - step_)), spin(qb, normalize(home - step_)), lod);
  if (gap) {
    // between the plates only ground that both maps call land is land
    float least = min(peek(uMapA, n, lod), peek(uMapB, n, lod)) * 2.00787 - 1.00787;
    if (e > 0.0 && least < 0.0) e = max(least, -0.12);
  }
  float shore = todaysLand(home), ws = max(fwidth(shore), 1e-4);
  float we = max(fwidth(e), 1e-4);
  float now_ = clamp(shore / ws + 0.5, 0.0, 1.0);
  float land = mix(clamp(e / we + 0.5, 0.0, 1.0), now_, uToday);
  float m1 = metres(e1), m0 = metres(e0);
  float s = (m1 - m0) / (2.0 * reach * 6371000.0) * uRelief;
  float hill = (1.0 - s) / sqrt(1.0 + s * s);
  float d = max(-e, 0.0);
  vec3 sea = mix(SHELF, SLOPE, smoothstep(0.10, 0.36, d));
  sea = mix(sea, DEEP, smoothstep(0.34, 0.70, d));
  sea = mix(sea, ABYSS, smoothstep(0.70, 0.96, d));
  sea *= mix(1.0, clamp(hill, 0.3, 1.5), 0.45);
  float h = max(e, 0.0);
  vec3 dry = mix(LOW, MID, smoothstep(0.12, 0.50, h));
  dry = mix(dry, HIGH, smoothstep(0.46, 0.95, h));
  dry *= clamp(hill, 0.42, 1.45);
  vec3 c = mix(sea, dry, land);
  float line = mix((1.0 - smoothstep(0.5, 1.5, abs(e) / we)) * step(we, 0.2), (1.0 - smoothstep(0.5, 1.5, abs(shore) / ws)) * step(ws, 3.0), uToday);
  c += vec3(0.11, 0.17, 0.19) * line;
  c += vec3(0.030, 0.040, 0.050) * grid(n);
  // Soft light from the upper left of the view: enough to round the ball, no day and night.
  float lit = dot(n, normalize(uOut + 0.55 * uUp - 0.55 * uRight));
  c *= mix(0.34, 1.16, smoothstep(-0.25, 1.0, lit));
  float edge = 1.0 - max(dot(n, view), 0.0);
  c += AIR * (0.62 * pow(edge, 5.0) + 0.10 * pow(edge, 2.0)) * smoothstep(-0.5, 0.9, lit);
  return c;
}
`;

export const sphereVS = `${HEAD}
out vec2 vNdc;
void main() {
  vNdc = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(vNdc, 0.0, 1.0);
}`;

export const sphereFS = `${HEAD}${GROUND}
in vec2 vNdc;
uniform vec2 uShift, uTan;
uniform vec4 uTile;
out vec4 frag;
void main() {
  vec2 k = (vNdc * uTile.xy + uTile.zw - uShift) * uTan;
  vec3 dir = normalize(uRight * k.x + uUp * k.y - uOut);
  vec3 eye = uOut * uDist;
  float b = dot(eye, dir);
  float miss = sqrt(max(uDist * uDist - b * b, 0.0));
  float edge = max(fwidth(miss), 1e-6);
  float disc = 1.0 - miss * miss;
  vec3 n = normalize(eye + dir * (-b - sqrt(max(disc, 0.0))));
  vec3 out_ = normalize(eye - dir * b);
  float side = smoothstep(-0.9, 0.9, dot(out_, normalize(0.55 * uUp - 0.55 * uRight + 0.25 * uOut)));
  float high = max(miss - 1.0, 0.0);
  vec3 sky = vec3(0.004, 0.005, 0.008) + AIR * (0.62 * exp(-high * 95.0) + 0.085 * exp(-high * 13.0)) * mix(0.18, 1.0, side);
  const vec4 still = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 c = paint(n, still, still, still, uToday < 1.0);
  frag = vec4(mix(sky, c, clamp((1.0 - miss) / edge + 0.5, 0.0, 1.0)), 1.0);
}`;

export const landVS = `${HEAD}${PLATE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in int aPlate;
layout(location = 2) in uint aBegin;
layout(location = 3) in float aInner;
uniform float uMa;
out vec3 vWorld;
out float vAge;
flat out vec4 vNow, vA, vB;
void main() {
  vec3 p = turn(normalize(aPos), aPlate);
  vWorld = p;
  vNow = texelFetch(uPlates, ivec2(aPlate, 0), 0);
  vA = texelFetch(uPlates, ivec2(aPlate, 1), 0);
  vB = texelFetch(uPlates, ivec2(aPlate, 2), 0);
  // The rim of a plate melts into the map behind it, so that no crack shows.
  vAge = clamp((float(aBegin) - uMa) / 6.0 + 1.0, 0.0, 1.0) * aInner;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

export const landFS = `${HEAD}${GROUND}
in vec3 vWorld;
in float vAge;
flat in vec4 vNow, vA, vB;
uniform float uHorizon;
out vec4 frag;
void main() {
  vec3 n = normalize(vWorld);
  float face = dot(n, uOut) - uHorizon;
  vec3 c = paint(n, vNow, vA, vB, false);
  if (face < 0.0) discard;
  frag = vec4(c, vAge * clamp(face / max(fwidth(face), 1e-6), 0.0, 1.0));
}`;

export const lineVS = `${HEAD}${PLATE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in int aPlate;
layout(location = 2) in uint aBegin;
uniform float uMa;
out float vFade;
void main() {
  vec3 p = turn(normalize(aPos), aPlate);
  float face = dot(p, uOut) - uHorizon;
  vFade = clamp((float(aBegin) - uMa) / 4.0 + 1.0, 0.0, 1.0) * smoothstep(0.0, 0.04, face);
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

export const lineFS = `${HEAD}
in float vFade;
uniform vec4 uColor;
out vec4 frag;
void main() { frag = vec4(uColor.rgb, uColor.a * vFade); }`;

export const trailVS = `${HEAD}
layout(location = 0) in vec4 aPos;
uniform mat4 uViewProj;
uniform vec3 uOut;
uniform float uHorizon, uMa;
out float vFade;
void main() {
  float face = dot(aPos.xyz, uOut) - uHorizon;
  vFade = smoothstep(0.0, 0.04, face) * (aPos.w <= uMa ? 1.0 : 0.0);
  gl_Position = uViewProj * vec4(aPos.xyz, 1.0);
}`;

export const findsVS = `${HEAD}${PLATE}
layout(location = 0) in vec3 aPos;     // the site
layout(location = 1) in uvec2 aAge;   // oldest and youngest, in 0.01 Ma
layout(location = 2) in uint aId;     // taxon 20 bits, group 4 bits, plate 8 bits
uniform float uMa, uSize, uGain, uSoft;
uniform ivec3 uTaxon;                 // first, last, 1 when a taxon is chosen
uniform int uGroups;                  // one bit per group that is on
out vec2 vLight;                     // light of the living, and the grey of the buried
flat out int vSlot;
out float vSoft;
void main() {
  int taxon = int(aId & 0xFFFFFu);
  int group = int((aId >> 20) & 15u);
  int plate = int(aId >> 24);
  float old = float(aAge.x) * 0.01, young = float(aAge.y) * 0.01;
  float lit = smoothstep(old + uSoft, old, uMa) * smoothstep(young - uSoft, young, uMa);
  float buried = (1.0 - lit) * step(uMa, young);
  // A find dated to a narrow span shines; one dated only to a whole period is faint.
  float sure = clamp(sqrt(6.0 / (old - young + 1.0)), 0.25, 1.0);
  bool on = (uGroups >> group & 1) == 1;
  float bright = on ? lit * sure : 0.0, grey = on ? buried : 0.0, size = uSize * (1.0 + 0.5 * lit);
  if (uTaxon.z == 1) {
    if (taxon >= uTaxon.x && taxon <= uTaxon.y) {
      bright = lit * (1.2 + 2.0 * sure);
      grey = buried * 6.0;
      size = uSize * 1.8 + 1.0;
    } else { bright = 0.0; grey = on ? max(buried, lit) * 0.3 : 0.0; size = uSize; }
  }
  vec3 p = turn(normalize(aPos), plate);
  float face = dot(p, uOut) - uHorizon;
  float up = smoothstep(0.0, 0.05, face);
  vLight = vec2(bright, grey) * up * uGain;
  vSlot = group;
  if (max(bright, grey) * up < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  gl_Position = uViewProj * vec4(p, 1.0);
  gl_PointSize = size;
  vSoft = size;
}`;

/** Each group adds up in a channel of its own, so that a pixel still knows who is there. The buried share the last one. */
export const findsFS = `${HEAD}
in vec2 vLight;
in float vSoft;
flat in int vSlot;
layout(location = 0) out vec4 s0;
layout(location = 1) out vec4 s1;
layout(location = 2) out vec4 s2;
void main() {
  float r = length(gl_PointCoord - 0.5) * vSoft;
  float a = vSoft < 2.01 ? 1.0 : clamp(vSoft * 0.5 - r + 0.25, 0.0, 1.0);
  vec4 one = vec4(equal(ivec4(vSlot & 3), ivec4(0, 1, 2, 3))) * vLight.x * a;
  int bank = vSlot >> 2;
  s0 = bank == 0 ? one : vec4(0.0);
  s1 = bank == 1 ? one : vec4(0.0);
  s2 = bank == 2 ? one : vec4(0.0);
  s2.a = vLight.y * a;
}`;

/** The groups on a pixel become one colour: that of the group which dominates, and white only where none does. */
export const resolveFS = `${HEAD}
uniform sampler2D uS0, uS1, uS2;
uniform vec3 uColors[16];
out vec4 frag;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uS0, at, 0), b = texelFetch(uS1, at, 0), c = texelFetch(uS2, at, 0);
  float w[11] = float[11](a.r, a.g, a.b, a.a, b.r, b.g, b.b, b.a, c.r, c.g, c.b);
  float sum = 0.0, top = 0.0, weight = 0.0;
  for (int i = 0; i < 11; i++) { sum += w[i]; top = max(top, w[i]); }
  if (sum <= 0.0) { frag = vec4(0.0, 0.0, 0.0, c.a); return; }
  vec3 hue = vec3(0.0);
  for (int i = 0; i < 11; i++) { float k = pow(w[i] / top, 3.0); hue += uColors[i] * k; weight += k; }
  hue /= weight;
  hue = mix(hue, vec3(1.0), smoothstep(0.42, 0.24, top / sum) * smoothstep(1.0, 4.0, sum));
  hue /= max(hue.r, max(hue.g, hue.b));
  // a site with thousands of finds is a stronger light, not a thousand times stronger
  frag = vec4(hue * 6.0 * log(1.0 + sum / 6.0), c.a);
}`;

/** Light spills: the lit finds are shrunk step by step, then grown back and added up. */
export const shrinkFS = `${HEAD}
in vec2 vNdc;
uniform sampler2D uSum;
uniform vec2 uTexel;
uniform float uFirst;
out vec4 frag;
vec3 take(vec2 at) {
  vec3 c = textureLod(uSum, at, 0.0).rgb;
  float m = max(c.r, max(c.g, c.b));
  return uFirst > 0.5 ? c / (1.0 + m * 0.10) : c;
}
void main() {
  vec2 at = vNdc * 0.5 + 0.5;
  vec3 c = take(at) * 4.0;
  c += take(at + uTexel * vec2(1, 1)) + take(at + uTexel * vec2(-1, 1)) + take(at + uTexel * vec2(1, -1)) + take(at - uTexel);
  frag = vec4(c / 8.0, 1.0);
}`;

export const growFS = `${HEAD}
in vec2 vNdc;
uniform sampler2D uSum;
uniform vec2 uTexel;
uniform float uGain;
out vec4 frag;
void main() {
  vec2 at = vNdc * 0.5 + 0.5, t = uTexel;
  vec3 c = textureLod(uSum, at + vec2(-2, 0) * t, 0.0).rgb + textureLod(uSum, at + vec2(2, 0) * t, 0.0).rgb
         + textureLod(uSum, at + vec2(0, 2) * t, 0.0).rgb + textureLod(uSum, at + vec2(0, -2) * t, 0.0).rgb
         + 2.0 * (textureLod(uSum, at + vec2(1, 1) * t, 0.0).rgb + textureLod(uSum, at + vec2(-1, 1) * t, 0.0).rgb
         + textureLod(uSum, at + vec2(1, -1) * t, 0.0).rgb + textureLod(uSum, at - t, 0.0).rgb);
  frag = vec4(c / 12.0 * uGain, 1.0);
}`;

/** Many finds on one pixel add up. This rolls the sum off without washing out its colour. */
export const composeFS = `${HEAD}
in vec2 vNdc;
uniform sampler2D uSum, uGlow;
uniform float uBloom;
uniform float uGrey;
out vec4 frag;
void main() {
  vec4 s = texelFetch(uSum, ivec2(gl_FragCoord.xy), 0);
  vec3 c = s.rgb * 2.6 + textureLod(uGlow, vNdc * 0.5 + 0.5, 0.0).rgb * uBloom;
  // brightness is rolled off, the colour is left alone
  float m = max(c.r, max(c.g, c.b));
  c *= m > 0.0 ? (1.0 - exp(-m)) / m : 0.0;
  float buried = uGrey * (1.0 - exp(-0.25 * s.a));
  c = max(c, vec3(0.90, 0.96, 1.02) * buried);
  frag = vec4(c, 1.0);
}`;
