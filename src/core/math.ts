/** Vectors are in the plate model's frame: z to the north pole, x to 0N 0E, y to 0N 90E. */
export type Vec3 = [number, number, number];

export const DEG = Math.PI / 180;
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function fromLatLon(lat: number, lon: number): Vec3 {
  const c = Math.cos(lat * DEG);
  return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)];
}

export function toLatLon(v: ArrayLike<number>): [number, number] {
  return [Math.asin(clamp(v[2], -1, 1)) / DEG, Math.atan2(v[1], v[0]) / DEG];
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function normalize(v: ArrayLike<number>): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function cross(a: ArrayLike<number>, b: ArrayLike<number>): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Rotate v by the quaternion at q[o..o+3] (x, y, z, w). `inverse` rotates back. */
export function rotate(q: ArrayLike<number>, o: number, v: ArrayLike<number>, inverse = false): Vec3 {
  const s = inverse ? -1 : 1;
  const x = q[o] * s, y = q[o + 1] * s, z = q[o + 2] * s, w = q[o + 3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
}

/**
 * Every plate's rotation at one moment. The table holds one quaternion per plate per million
 * years, sign-continuous in time, so a normalised blend of two neighbours is smooth.
 */
export function platesAt(table: Float32Array, plates: number, maxMa: number, ma: number, out: Float32Array) {
  const t = clamp(ma, 0, maxMa);
  const i = Math.min(Math.floor(t), maxMa - 1);
  const f = t - i;
  const row = (maxMa + 1) * 4;
  for (let p = 0; p < plates; p++) {
    const a = p * row + i * 4;
    const x = table[a] + (table[a + 4] - table[a]) * f;
    const y = table[a + 1] + (table[a + 5] - table[a + 1]) * f;
    const z = table[a + 2] + (table[a + 6] - table[a + 2]) * f;
    const w = table[a + 3] + (table[a + 7] - table[a + 3]) * f;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
    out[p * 4] = x * l;
    out[p * 4 + 1] = y * l;
    out[p * 4 + 2] = z * l;
    out[p * 4 + 3] = w * l;
  }
}
