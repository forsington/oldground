import { DEG, clamp, cross, dot, fromLatLon, type Vec3 } from './math';

const FOV = 26 * DEG;
const TAN = Math.tan(FOV / 2);
/** The closest view: about 880 km from top to bottom. The elevation maps have a cell every 20 km. */
const MIN_ALT = 0.3;
const MAX_ALT = 14;
const IDEAL_ALT = 1 / Math.sin(FOV / 2) - 1;

/** The part of the canvas the globe should sit in, in CSS pixels. */
export interface Frame { width: number; height: number; top: number; bottom: number; left: number; right: number }

/** An orbit camera, north up: a point on the globe to look at and an altitude above it. */
export class Camera {
  lon = -20;
  lat = 18;
  /** log(altitude), in Earth radii. */
  zoom = Math.log(IDEAL_ALT);
  /** Jump instead of gliding, for people who asked for less motion. */
  calm = false;
  private vLon = 0;
  private vLat = 0;
  private toZoom = this.zoom;
  private anchor: [number, number] | null = null;
  private flight: { from: [number, number, number]; to: [number, number, number]; t: number; dur: number } | null = null;
  frame: Frame = { width: 1, height: 1, top: 0, bottom: 0, left: 0, right: 0 };

  right: Vec3 = [0, 1, 0];
  up: Vec3 = [0, 0, 1];
  out: Vec3 = [1, 0, 0];
  readonly viewProj = new Float32Array(16);

  get dist() { return 1 + Math.exp(this.zoom); }
  get tan() { return TAN; }
  get aspect() { return this.frame.width / this.frame.height; }
  /** Where the globe's centre falls, in clip space. */
  get shift(): [number, number] {
    const f = this.frame;
    return [(f.left - f.right) / f.width, (f.bottom - f.top) / f.height];
  }
  /** Altitude at which the whole globe fits the free part of the frame. */
  get fitZoom() {
    const f = this.frame;
    const free = Math.min(f.width - f.left - f.right, f.height - f.top - f.bottom) / f.height;
    const half = Math.atan(TAN * free * 0.94);
    return Math.log(1 / Math.sin(half) - 1);
  }
  get moving() {
    return !!this.flight || Math.abs(this.vLon) + Math.abs(this.vLat) > 0.002 || Math.abs(this.toZoom - this.zoom) > 0.0005;
  }
  /** Radians of globe under one CSS pixel at the centre of the view. */
  get radPerPx() { return (2 * TAN * Math.exp(this.zoom)) / this.frame.height; }

  /** 0 with the whole globe in view, 1 at the closest. */
  get nearness() { return clamp((Math.log(1.4) - this.zoom) / Math.log(1.4 / (MIN_ALT * 1.15)), 0, 1); }

  set(lon: number, lat: number, zoom: number) {
    zoom = Math.max(zoom, Math.log(MIN_ALT));
    this.lon = lon; this.lat = lat; this.zoom = this.toZoom = zoom;
    this.vLon = this.vLat = 0; this.flight = null;
  }

  /** Take a new altitude without disturbing a flight or a throw. */
  reframe(zoom: number) {
    const d = zoom - this.zoom;
    this.zoom += d; this.toZoom += d;
    if (this.flight) { this.flight.from[2] += d; this.flight.to[2] += d; }
  }

  drag(dx: number, dy: number, dt: number) {
    const k = Math.min(this.radPerPx, 0.012) / DEG;
    const dLon = (-dx * k) / Math.max(Math.cos(this.lat * DEG), 0.25);
    const dLat = dy * k;
    this.lon += dLon;
    this.lat = clamp(this.lat + dLat, -88, 88);
    const rate = 1000 / Math.max(dt, 8);
    this.vLon = this.vLon * 0.6 + dLon * rate * 0.4;
    this.vLat = this.vLat * 0.6 + dLat * rate * 0.4;
  }
  grab() { this.flight = null; this.vLon = this.vLat = 0; this.toZoom = this.zoom; }
  /** Let go after a pause: no throw. */
  still() { this.vLon = this.vLat = 0; }

  zoomBy(delta: number, x: number, y: number) {
    this.flight = null;
    const lo = Math.log(MIN_ALT), hi = Math.min(Math.log(MAX_ALT), this.fitZoom + 0.5);
    this.toZoom = clamp(this.toZoom + delta, lo, hi);
    this.anchor = [x, y];
  }
  setZoom(z: number, x: number, y: number) {
    this.zoomBy(z - this.toZoom, x, y);
    this.applyZoom(this.toZoom);
  }

  /** Glide to a point. Altitude is optional. */
  flyTo(lon: number, lat: number, zoom = this.zoom, ms = 1400) {
    let d = (lon - this.lon) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    this.vLon = this.vLat = 0;
    if (this.calm) return this.set(this.lon + d, clamp(lat, -80, 80), zoom);
    this.flight = { from: [this.lon, this.lat, this.zoom], to: [this.lon + d, clamp(lat, -80, 80), zoom], t: 0, dur: ms };
  }
  /** Shift the view with a point that the plates are carrying. */
  carry(dLon: number, dLat: number) {
    this.lon += dLon;
    this.lat = clamp(this.lat + dLat, -85, 85);
    if (this.flight) {
      this.flight.from[0] += dLon; this.flight.to[0] += dLon;
      this.flight.from[1] += dLat; this.flight.to[1] = clamp(this.flight.to[1] + dLat, -80, 80);
    }
  }

  private applyZoom(z: number) {
    // Keep the ground under the pointer where it is while the altitude changes.
    const a = this.anchor;
    const before = a && this.unproject(a[0], a[1]);
    this.zoom = z;
    if (!before || !a) return;
    this.basis();
    const after = this.unproject(a[0], a[1]);
    if (!after) return;
    const la = (v: Vec3) => Math.asin(clamp(v[2], -1, 1)) / DEG, lo = (v: Vec3) => Math.atan2(v[1], v[0]) / DEG;
    let d = lo(before) - lo(after);
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    if (Math.abs(d) < 20) {
      this.lon += d;
      this.lat = clamp(this.lat + la(before) - la(after), -88, 88);
    }
  }

  tick(ms: number, held: boolean) {
    const f = this.flight;
    if (f) {
      f.t = Math.min(1, f.t + ms / f.dur);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      this.lon = f.from[0] + (f.to[0] - f.from[0]) * e;
      this.lat = f.from[1] + (f.to[1] - f.from[1]) * e;
      this.zoom = this.toZoom = f.from[2] + (f.to[2] - f.from[2]) * e;
      if (f.t === 1) this.flight = null;
    } else {
      if (!held) {
        this.lon += (this.vLon * ms) / 1000;
        this.lat = clamp(this.lat + (this.vLat * ms) / 1000, -88, 88);
        const k = Math.exp(-ms / 320);
        this.vLon *= k; this.vLat *= k;
      }
      const d = this.toZoom - this.zoom;
      if (Math.abs(d) > 0.0005) this.applyZoom(this.zoom + d * (1 - Math.exp(-ms / 90)));
    }
    this.basis();
  }

  basis() {
    this.out = fromLatLon(this.lat, this.lon);
    this.right = [-Math.sin(this.lon * DEG), Math.cos(this.lon * DEG), 0];
    this.up = cross(this.out, this.right);
    const { right: r, up: u, out: o, dist: d } = this;
    const fy = 1 / TAN, fx = fy / this.aspect;
    const near = Math.max((d - 1) * 0.5, 0.001), far = d + 1;
    const a = (far + near) / (near - far), b = (2 * far * near) / (near - far);
    const [sx, sy] = this.shift;
    const m = this.viewProj;
    for (let i = 0; i < 3; i++) {
      m[i * 4] = r[i] * fx - o[i] * sx;
      m[i * 4 + 1] = u[i] * fy - o[i] * sy;
      m[i * 4 + 2] = o[i] * a;
      m[i * 4 + 3] = -o[i];
    }
    m[12] = d * sx;
    m[13] = d * sy;
    m[14] = -d * a + b;
    m[15] = d;
  }

  /** CSS pixels to a point on the globe, or null in the sky. */
  unproject(x: number, y: number): Vec3 | null {
    const f = this.frame, [sx, sy] = this.shift;
    const nx = ((x / f.width) * 2 - 1 - sx) * TAN * this.aspect;
    const ny = (1 - (y / f.height) * 2 - sy) * TAN;
    const { right: r, up: u, out: o, dist } = this;
    const dir = [0, 1, 2].map((i) => r[i] * nx + u[i] * ny - o[i]) as Vec3;
    const a = dot(dir, dir), b = dist * dot(o, dir), c = dist * dist - 1;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / a;
    return [o[0] * dist + dir[0] * t, o[1] * dist + dir[1] * t, o[2] * dist + dir[2] * t];
  }

  /** A point on the globe to CSS pixels. `visible` is false beyond the horizon. */
  project(p: ArrayLike<number>): { x: number; y: number; visible: boolean } {
    const m = this.viewProj, f = this.frame;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    const cx = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w;
    const cy = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    return { x: ((cx + 1) / 2) * f.width, y: ((1 - cy) / 2) * f.height, visible: dot(p, this.out) > 1 / this.dist };
  }
}
