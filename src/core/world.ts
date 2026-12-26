import type { Chunk, FindsManifest } from '../data/finds';
import { clamp, dot, platesAt, rotate, type Vec3 } from './math';

export interface PlateInfo {
  plates: number[];
  maxMa: number;
  demAges: number[];
  mesh: [number, number];
  coast: [number, number];
  land: [number, number];
}

/** One find, by where it sits in the chunks. */
export interface FindRef { chunk: number; site: number; coll: number; find: number }

export interface Filter { groups: number; taxon: [number, number] | null }

/** The moving plates and everything that rides them, as the main thread sees it. */
/** The narrowest dates that together hold four finds in five: a few loose dates should not stretch the span. */
export function mostly(finds: Map<number, number>, ages: FindsManifest['ages']): [number, number] {
  let count = 0, held = 0, old = 0, young = Infinity;
  for (const n of finds.values()) count += n;
  if (!count) return [0, 0];
  const width = (a: number) => ages[a][0] - ages[a][1];
  for (const [a, n] of [...finds].sort(([a], [b]) => width(a) - width(b))) {
    if (held >= count * 0.8) break;
    held += n;
    old = Math.max(old, ages[a][0]); young = Math.min(young, ages[a][1]);
  }
  return [old, young];
}

export class World {
  rotations: Float32Array | null = null;
  /** Every plate's rotation at the current moment. */
  now: Float32Array;
  ma = 0;
  chunks: (Chunk | undefined)[] = [];
  manifest: FindsManifest | null = null;
  groupOf: Uint8Array = new Uint8Array(0);

  constructor(readonly info: PlateInfo) {
    this.now = new Float32Array(info.plates.length * 4);
    for (let i = 3; i < this.now.length; i += 4) this.now[i] = 1;
  }

  setTime(ma: number) {
    this.ma = ma;
    if (this.rotations) platesAt(this.rotations, this.info.plates.length, this.info.maxMa, ma, this.now);
  }

  /** Every plate's rotation at another moment. */
  at(ma: number, out: Float32Array) { if (this.rotations) platesAt(this.rotations, this.info.plates.length, this.info.maxMa, ma, out); }

  /** Carry a present-day point on a plate to where it was. */
  place(home: ArrayLike<number>, plate: number): Vec3 { return rotate(this.now, plate * 4, home); }

  age(chunk: number, coll: number) { return this.manifest!.ages[this.chunks[chunk]!.collAge[coll]]; }

  /** The coordinate in the record. Every find is drawn exactly there. */
  home(r: FindRef): Vec3 { return [...this.chunks[r.chunk]!.sitePos.subarray(r.site * 3, r.site * 3 + 3)] as Vec3; }
  taxon(r: FindRef) { return this.chunks[r.chunk]!.taxon[r.find]; }

  private shows(chunk: Chunk, find: number, f: Filter) {
    const t = chunk.taxon[find];
    if (f.taxon && (t < f.taxon[0] || t > f.taxon[1])) return false;
    return ((f.groups >> this.groupOf[t]) & 1) === 1;
  }

  /** The site nearest to a point on the globe, within `reach` radians, and its finds that show: lit ones, or else buried ones. */
  pick(at: ArrayLike<number>, reach: number, filter: Filter): FindRef[] {
    const plates = this.info.plates.length;
    const local = new Float32Array(plates * 3);
    for (let p = 0; p < plates; p++) local.set(rotate(this.now, p * 4, at, true), p * 3);
    const near: { d: number; chunk: number; site: number }[] = [], most = reach * reach;
    this.chunks.forEach((c, chunk) => {
      if (!c) return;
      for (let s = 0; s < c.sitePlate.length; s++) {
        const p = c.sitePlate[s] * 3, o = s * 3;
        const d = (c.sitePos[o] - local[p]) ** 2 + (c.sitePos[o + 1] - local[p + 1]) ** 2 + (c.sitePos[o + 2] - local[p + 2]) ** 2;
        if (d <= most) near.push({ d, chunk, site: s });
      }
    });
    near.sort((a, b) => a.d - b.d);
    for (const lit of [true, false]) for (const { chunk, site } of near) {
      const found = this.findsAt(chunk, site, filter, lit);
      if (found.length) return found;
    }
    return [];
  }

  /** The finds of a site that pass the filter: those lit at the current moment, or those already buried. */
  findsAt(chunk: number, site: number, filter: Filter, lit = true): FindRef[] {
    const c = this.chunks[chunk]!, out: FindRef[] = [];
    for (let q = c.siteColl[site]; q < c.siteColl[site + 1]; q++) {
      const [old, young] = this.manifest!.ages[c.collAge[q]];
      const now = this.ma <= old + 0.6 && this.ma >= young - 0.6;
      if (lit ? !now : now || this.ma > young) continue;
      for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) if (this.shows(c, f, filter)) out.push({ chunk, site, coll: q, find: f });
    }
    return out;
  }

  /** How a clade's finds are spread over time, and the span its well-dated finds cover. */
  histogram(range: [number, number]) {
    const h = new Float64Array(540);
    let old = 0, young = Infinity, count = 0;
    const spanWeight = new Map<number, number>();
    for (const c of this.chunks) {
      if (!c) continue;
      for (let q = 0; q < c.collAge.length; q++) {
        let n = 0;
        for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) if (c.taxon[f] >= range[0] && c.taxon[f] <= range[1]) n++;
        if (n) spanWeight.set(c.collAge[q], (spanWeight.get(c.collAge[q]) ?? 0) + n);
        count += n;
      }
    }
    for (const [a, n] of spanWeight) {
      const [o, y] = this.manifest!.ages[a];
      const span = Math.max(o - y, 0.01);
      old = Math.max(old, o); young = Math.min(young, y);
      for (let i = Math.floor(y); i < Math.min(540, Math.ceil(y + span)); i++)
        h[i] += (n * clamp(Math.min(i + 1, y + span) - Math.max(i, y), 0, 1)) / span;
    }
    return { h, count, old, young: count ? young : 0, most: mostly(spanWeight, this.manifest!.ages) };
  }

  /** Where a clade's living finds are centred at the current moment, and how widely they spread. */
  centre(range: [number, number]): { at: Vec3; spread: number } | null {
    const sum: Vec3 = [0, 0, 0];
    let n = 0;
    for (const c of this.chunks) {
      if (!c) continue;
      for (let s = 0; s < c.sitePlate.length; s++) {
        let k = 0;
        for (let q = c.siteColl[s]; q < c.siteColl[s + 1]; q++) {
          const [old, young] = this.manifest!.ages[c.collAge[q]];
          if (this.ma > old || this.ma < young) continue;
          for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) if (c.taxon[f] >= range[0] && c.taxon[f] <= range[1]) k++;
        }
        if (!k) continue;
        k = Math.sqrt(k); // one rich quarry should not outvote a continent
        const p = this.place(c.sitePos.subarray(s * 3, s * 3 + 3), c.sitePlate[s]);
        sum[0] += p[0] * k; sum[1] += p[1] * k; sum[2] += p[2] * k;
        n += k;
      }
    }
    if (!n) return null;
    const l = Math.hypot(...sum);
    return { at: [sum[0] / l, sum[1] / l, sum[2] / l], spread: 1 - l / n };
  }

  /** Sites near a present-day point, nearest first, with the distance in km. */
  sitesNear(home: Vec3, km: number): { chunk: number; site: number; km: number }[] {
    const out: { chunk: number; site: number; km: number }[] = [];
    const lim = Math.cos(km / 6371);
    this.chunks.forEach((c, chunk) => {
      if (!c) return;
      for (let s = 0; s < c.sitePlate.length; s++) {
        const d = dot(home, c.sitePos.subarray(s * 3, s * 3 + 3));
        if (d > lim) out.push({ chunk, site: s, km: Math.acos(Math.min(1, d)) * 6371 });
      }
    });
    return out.sort((a, b) => a.km - b.km);
  }
}
