/**
 * The finds, unpacked. A site is one coordinate in the database; it holds collections; a
 * collection holds finds. Finds are numbered in that order inside each chunk.
 * Runs in the worker and in tests, so it touches no DOM.
 */
import { DEG } from '../core/math';
import { undelta, unshuffle, unzigzag } from './decode';

export interface FindsManifest {
  finds: number;
  chunks: { sites: number; collections: number; finds: number }[];
  /** [oldest Ma, youngest Ma, first interval, last interval] shared by many collections. */
  ages: [number, number, string, string][];
  taxa: number;
  groups: { id: string; name: string; ranges: [number, number][]; finds: number }[];
  countries: string[];
  regions: string[];
  formations: string[];
  environments: string[];
  /** Finds per million years for each group, [group][Ma]. */
  histogram: number[][];
  fetched: string;
  /** Finds whose name the database has not entered as a taxon. */
  nameNotEntered: number;
  /** Records left out. */
  tooOld: number;
  noPlace: number;
  /** Finds whose rock has a recorded setting, and how many of those are from the sea or its shore. */
  settingKnown: number;
  fromSea: number;
}

export interface Chunk {
  /** Present-day unit vectors, three per site. */
  sitePos: Float32Array;
  sitePlate: Uint8Array;
  /** First collection of each site, with one extra entry at the end. */
  siteColl: Uint32Array;
  /** First find of each collection, with one extra entry at the end. */
  collFind: Uint32Array;
  collAge: Uint16Array;
  taxon: Uint32Array;
}

export function decodeChunk(buffer: ArrayBuffer, size: { sites: number; collections: number; finds: number }): Chunk {
  const { sites, collections, finds } = size;
  const b = new Uint8Array(buffer);
  let o = 0;
  const take = (n: number) => b.subarray(o, (o += n));
  const lat = unshuffle(take(sites * 4), 4, sites), lon = unshuffle(take(sites * 4), 4, sites);
  const sitePlate = take(sites).slice();
  const nColl = unshuffle(take(sites * 2), 2, sites);
  const collAge = Uint16Array.from(unshuffle(take(collections * 2), 2, collections));
  const nFind = unshuffle(take(collections * 2), 2, collections);
  const taxon = unshuffle(take(finds * 3), 3, finds);

  const sitePos = new Float32Array(sites * 3);
  let la = 0, lo = 0;
  for (let i = 0; i < sites; i++) {
    la += unzigzag(lat[i]);
    lo += unzigzag(lon[i]);
    const c = Math.cos(la * 1e-4 * DEG);
    // rounded exactly as the vertex buffer rounds, so that a click lands on what is drawn
    const x = Math.round(c * Math.cos(lo * 1e-4 * DEG) * 32767);
    const y = Math.round(c * Math.sin(lo * 1e-4 * DEG) * 32767);
    const z = Math.round(Math.sin(la * 1e-4 * DEG) * 32767);
    const l = 1 / Math.hypot(x, y, z);
    sitePos[i * 3] = x * l;
    sitePos[i * 3 + 1] = y * l;
    sitePos[i * 3 + 2] = z * l;
  }
  const starts = (n: Uint32Array) => {
    const s = new Uint32Array(n.length + 1);
    for (let i = 0; i < n.length; i++) s[i + 1] = s[i] + n[i];
    return s;
  };
  return { sitePos, sitePlate, siteColl: starts(nColl), collFind: starts(nFind), collAge, taxon };
}

/** Which group each taxon belongs to. Later groups win, so a group can be cut out of a wider one. */
export function groupOfTaxon(m: Pick<FindsManifest, 'groups' | 'taxa'>): Uint8Array {
  const g = new Uint8Array(m.taxa);
  m.groups.forEach((group, i) => group.ranges.forEach(([a, b]) => g.fill(i, a, b + 1)));
  return g;
}

/** The vertex buffer for one chunk: 16 bytes per find. See the finds shader for the layout. */
export function packVertices(c: Chunk, ages: FindsManifest['ages'], groups: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(c.taxon.length * 16);
  const i16 = new Int16Array(out), u16 = new Uint16Array(out), u32 = new Uint32Array(out);
  for (let s = 0; s < c.sitePlate.length; s++) {
    const x = Math.round(c.sitePos[s * 3] * 32767);
    const y = Math.round(c.sitePos[s * 3 + 1] * 32767);
    const z = Math.round(c.sitePos[s * 3 + 2] * 32767);
    for (let q = c.siteColl[s]; q < c.siteColl[s + 1]; q++) {
      const [old, young] = ages[c.collAge[q]];
      const a = Math.min(65535, Math.round(old * 100)), y2 = Math.min(65535, Math.round(young * 100));
      for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) {
        i16[f * 8] = x;
        i16[f * 8 + 1] = y;
        i16[f * 8 + 2] = z;
        u16[f * 8 + 4] = a;
        u16[f * 8 + 5] = y2;
        u32[f * 4 + 3] = (c.taxon[f] | (groups[c.taxon[f]] << 20) | (c.sitePlate[s] << 24)) >>> 0;
      }
    }
  }
  return out;
}

export interface Details {
  collection: Uint32Array;
  country: Uint8Array;
  region: Uint32Array;
  formation: Uint32Array;
  environment: Uint8Array;
  occurrence: Uint32Array;
  reference: Uint32Array;
}

/** What the card needs beyond the drawing: record numbers, places, rocks and references. */
export function decodeDetails(buffer: ArrayBuffer, size: { collections: number; finds: number }): Details {
  const { collections: c, finds: f } = size;
  const b = new Uint8Array(buffer);
  let o = 0;
  const take = (n: number) => b.subarray(o, (o += n));
  const signed = (a: Uint32Array) => {
    for (let i = 0; i < a.length; i++) a[i] = unzigzag(a[i]) >>> 0;
    return undelta(a);
  };
  return {
    collection: signed(unshuffle(take(c * 4), 4, c)),
    country: take(c).slice(),
    region: unshuffle(take(c * 2), 2, c),
    formation: unshuffle(take(c * 3), 3, c),
    environment: take(c).slice(),
    occurrence: signed(unshuffle(take(f * 4), 4, f)),
    reference: signed(unshuffle(take(f * 4), 4, f)),
  };
}
