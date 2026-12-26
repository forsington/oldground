/** Reads the built data with the same code the page uses, and checks that known finds land where they should. */
import { readFileSync, statSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { fromLatLon, toLatLon } from '../src/core/math';
import { World, type PlateInfo } from '../src/core/world';
import { decodeRotations, undelta, unpack, unshuffle, unzigzag } from '../src/data/decode';
import { decodeChunk, decodeDetails, groupOfTaxon, packVertices, type FindsManifest } from '../src/data/finds';
import { fold, Names, Places, type PlaceTable } from '../src/data/search';
import { EVERYDAY } from '../src/data/everyday';
import { readHash, writeHash } from '../src/core/url';
import samples from './gplates.json';

const file = async (f: string) => {
  const b = readFileSync(new URL(`../public/data/${f}`, import.meta.url));
  return unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const json = async <T>(f: string) => JSON.parse(new TextDecoder().decode(await file(f))) as T;

let world: World, m: FindsManifest, names: Names, places: Places;

beforeAll(async () => {
  const info = await json<PlateInfo>('plates.json');
  world = new World(info);
  world.rotations = decodeRotations(await file('rotations.bin'), info.plates.length, info.maxMa);
  m = world.manifest = await json<FindsManifest>('finds.json.bin');
  world.groupOf = groupOfTaxon(m);
  for (let i = 0; i < m.chunks.length; i++) world.chunks[i] = decodeChunk(await file(`finds-${i}.bin`), m.chunks[i]);
  const bin = new Uint8Array(await file('taxa.bin')), n = m.taxa;
  names = new Names(new TextDecoder().decode(await file('names.txt.bin')), unshuffle(bin, 3, n),
    unshuffle(bin.subarray(n * 3), 3, n), bin.slice(n * 6, n * 7), await json('taxa.json.bin'));
  places = new Places(await json<PlaceTable>('places.json.bin'));
}, 60000);

const clade = (name: string): [number, number] => {
  const t = names.describe(names.exact(name));
  return [t.id, t.end];
};

/** Every find of a clade: [latitude, longitude, oldest, youngest] of today, or of a past moment. */
function finds(name: string, ma?: number) {
  const [a, b] = clade(name), out: [number, number, number, number][] = [];
  if (ma !== undefined) world.setTime(ma);
  for (const c of world.chunks)
    for (let s = 0; s < c!.sitePlate.length; s++) {
      const home = c!.sitePos.subarray(s * 3, s * 3 + 3);
      for (let q = c!.siteColl[s]; q < c!.siteColl[s + 1]; q++)
        for (let f = c!.collFind[q]; f < c!.collFind[q + 1]; f++)
          if (c!.taxon[f] >= a && c!.taxon[f] <= b) {
            const [lat, lon] = toLatLon(ma === undefined ? home : world.place(home, c!.sitePlate[s]));
            const [old, young] = m.ages[c!.collAge[q]];
            out.push([lat, lon, old, young]);
          }
    }
  return out;
}
const share = <T>(list: T[], ok: (x: T) => boolean) => list.filter(ok).length / list.length;

describe('packing', () => {
  it('undoes zigzag, steps and byte planes', () => {
    expect([0, 1, 2, 3, 4].map(unzigzag)).toEqual([0, -1, 1, -2, 2]);
    expect([...undelta(new Uint32Array([5, 1, 0xffffffff]))]).toEqual([5, 6, 5]);
    expect([...unshuffle(new Uint8Array([1, 2, 0, 1]), 2, 2)]).toEqual([1, 258]);
  });
});

describe('the built data', () => {
  it('holds every find that the manifest promises', () => {
    expect(m.finds).toBeGreaterThan(1_900_000);
    expect(m.chunks.reduce((s, c) => s + c.finds, 0)).toBe(m.finds);
    expect(m.groups.reduce((s, g) => s + g.finds, 0)).toBe(m.finds);
    world.chunks.forEach((c, i) => {
      expect(c!.taxon.length).toBe(m.chunks[i].finds);
      expect(c!.collFind.at(-1)).toBe(m.chunks[i].finds);
      expect(c!.siteColl.at(-1)).toBe(m.chunks[i].collections);
      expect(c!.sitePlate.every((p) => p < world.info.plates.length)).toBe(true);
    });
    expect(names.finds(0)).toBeGreaterThan(1_900_000);
  });
  it('spreads the histogram so that it adds up to the finds', () => {
    const sum = m.histogram.flat().reduce((a, b) => a + b, 0);
    expect(sum / m.finds).toBeGreaterThan(0.99);
    expect(sum / m.finds).toBeLessThanOrEqual(1.001);
  });
  it('agrees with the histogram that the page computes', () => {
    const [a, b] = clade('Mammalia');
    const { h, count } = world.histogram([a, b]);
    const g = m.groups.findIndex((x) => x.id === 'mammals');
    expect(count).toBe(m.groups[g].finds);
    for (const i of [1, 20, 50, 100]) expect(h[i]).toBeCloseTo(m.histogram[g][i], 0);
  });
  it('packs a vertex as the shader reads it', () => {
    const c = world.chunks[0]!;
    const v = packVertices(c, m.ages, world.groupOf), id = new Uint32Array(v), u16 = new Uint16Array(v), i16 = new Int16Array(v);
    const f = c.collFind[c.siteColl[5]];
    expect(id[f * 4 + 3] & 0xfffff).toBe(c.taxon[f]);
    expect((id[f * 4 + 3] >>> 20) & 15).toBe(world.groupOf[c.taxon[f]]);
    expect(id[f * 4 + 3] >>> 24).toBe(c.sitePlate[5]);
    expect(u16[f * 8 + 4] / 100).toBeCloseTo(Math.min(m.ages[c.collAge[c.siteColl[5]]][0], 655.35), 1);
    expect(i16[f * 8] / 32767).toBeCloseTo(c.sitePos[15], 3);
  });
  it('fits the bit fields of a vertex', () => {
    expect(m.taxa).toBeLessThan(2 ** 20);
    expect(m.groups.length).toBeLessThanOrEqual(16);
    expect(world.info.plates.length).toBeLessThanOrEqual(256);
  });
  it('finds a record again through its details', async () => {
    const [a, b] = clade('Tyrannosaurus');
    const where = new Set<string>();
    for (let i = 0; i < m.chunks.length; i++) {
      const d = decodeDetails(await file(`detail-${i}.bin`), m.chunks[i]), c = world.chunks[i]!;
      for (let q = 0; q < c.collAge.length; q++)
        for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) if (c.taxon[f] >= a && c.taxon[f] <= b) where.add(m.countries[d.country[q]]);
    }
    expect([...where].sort()).toEqual(['Canada', 'Mexico', 'United States']);
  });
});

describe('known finds land where they should', () => {
  it('Tyrannosaurus: western North America, end of the Cretaceous', () => {
    const f = finds('Tyrannosaurus');
    expect(f.length).toBeGreaterThan(60);
    expect(share(f, ([lat, lon]) => lat > 28 && lat < 60 && lon > -125 && lon < -95)).toBe(1);
    expect(share(f, ([, , old, young]) => young >= 66 && old <= 73)).toBeGreaterThan(0.85);
  });
  it('Archaeopteryx: Bavaria, 150 million years ago', () => {
    const f = finds('Archaeopteryx');
    expect(share(f, ([lat, lon, old, young]) => Math.abs(lat - 48.9) < 1 && Math.abs(lon - 11.2) < 2 && old > 145 && young < 153)).toBeGreaterThanOrEqual(0.9);
  });
  it('Tiktaalik: today in the Arctic, then in the tropics', () => {
    expect(finds('Tiktaalik').every(([lat]) => lat > 75)).toBe(true);
    expect(finds('Tiktaalik', 375).every(([lat]) => Math.abs(lat) < 25)).toBe(true);
  });
  it('Lystrosaurus: Africa, India and Antarctica side by side in the far south', () => {
    const now = finds('Lystrosaurus'), then = finds('Lystrosaurus', 251);
    const has = (f: typeof now, la: number, lo: number) => f.some(([lat, lon]) => Math.abs(lat - la) < 8 && Math.abs(lon - lo) < 12);
    expect(has(now, -31, 26) && has(now, 23, 87) && now.some(([lat]) => lat < -80)).toBe(true);
    const south = then.filter(([, , ], i) => now[i][0] < 25 && now[i][1] < 100);
    expect(share(south, ([lat]) => lat < -40)).toBeGreaterThan(0.95);
  });
  it('trilobites end with the Permian', () => {
    const f = finds('Trilobita');
    expect(f.length).toBeGreaterThan(50_000);
    expect(share(f, ([, , old]) => old > 251.9)).toBeGreaterThan(0.999);
  });
  it('Homo sapiens is young', () => {
    expect(share(finds('Homo sapiens'), ([, , old]) => old < 2.6)).toBeGreaterThan(0.95);
  });
});

describe('plate motion', () => {
  it('agrees with the GPlates Web Service on sample points', () => {
    for (const s of samples.points) {
      const plate = world.info.plates.indexOf(s.plate);
      world.setTime(s.ma);
      const p = world.place(fromLatLon(s.lat, s.lon), plate), q = fromLatLon(s.then[0], s.then[1]);
      const km = Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])) * 6371;
      expect(km, `${s.name} at ${s.ma} Ma`).toBeLessThan(5);
    }
  });
  it('closes the Atlantic', () => {
    const gap = (ma: number) => {
      world.setTime(ma);
      const a = world.place(fromLatLon(-7, -35), world.info.plates.indexOf(201)), b = world.place(fromLatLon(4, 9), world.info.plates.indexOf(714));
      return Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 6371;
    };
    expect(gap(0)).toBeGreaterThan(4500);
    expect(gap(200)).toBeLessThan(800);
  });
  it('leaves today where it is', () => {
    world.setTime(0);
    for (let p = 0; p < world.info.plates.length; p++) expect(world.now[p * 4 + 3]).toBeCloseTo(1, 4);
  });
  // pipeline/08_ground.py checks the elevations themselves, before they are packed
  it('has an elevation map for every moment the timeline names', () => {
    const { demAges } = world.info;
    expect(demAges[0]).toBe(0);
    expect(demAges.at(-1)).toBe(540);
    for (const a of demAges) expect(statSync(new URL(`../public/data/relief/${a}.avif`, import.meta.url)).size).toBeGreaterThan(3000);
  });
});

describe('picking', () => {
  it('returns the find that is under the pointer', () => {
    world.setTime(70);
    const [a, b] = clade('Tyrannosaurus'), c = world.chunks.findIndex((x) => x!.taxon.some((t) => t >= a && t <= b));
    const chunk = world.chunks[c]!, f = chunk.taxon.findIndex((t) => t >= a && t <= b);
    const coll = chunk.collFind.findIndex((s) => s > f) - 1, site = chunk.siteColl.findIndex((s) => s > coll) - 1;
    const ref = { chunk: c, site, coll, find: f };
    const at = world.place(world.home(ref), chunk.sitePlate[site]);
    const hit = world.pick(at, 1e-4, { groups: 0xffff, taxon: [a, b] });
    expect(hit.map((r) => r.find)).toContain(f);
    expect(hit.every((r) => r.site === site && r.chunk === c)).toBe(true);
    expect(world.pick([0, 0, -1], 1e-4, { groups: 0xffff, taxon: null })).toEqual([]);
  });
  it('gives a crowded site as one mark with all its finds', () => {
    world.setTime(0);
    let best = { n: 0, chunk: 0, site: 0 };
    world.chunks.forEach((c, chunk) => { for (let s = 0; s < c!.sitePlate.length; s++) { const n = c!.collFind[c!.siteColl[s + 1]] - c!.collFind[c!.siteColl[s]]; if (n > best.n) best = { n, chunk, site: s }; } });
    const all = [true, false].flatMap((lit) => world.findsAt(best.chunk, best.site, { groups: 0xffff, taxon: null }, lit));
    expect(best.n).toBeGreaterThan(5000);
    expect(all.length).toBeGreaterThan(0);
    const kinds = names.tally(all.map((r) => world.taxon(r)));
    expect(kinds.reduce((s, k) => s + k.count, 0)).toBe(all.length);
    expect(kinds[0].count).toBeGreaterThanOrEqual(kinds.at(-1)!.count);
  });
});

describe('search', () => {
  it('finds taxa by name, by common name and by an older name', () => {
    expect(names.search('Tyrannosaurus', 5)[0].name).toBe('Tyrannosaurus');
    expect(names.search('tyrannosaurus rex', 5)[0].name).toBe('Tyrannosaurus rex');
    expect(names.search('mammoth', 8)[0].name).toBe('Mammuthus');
    expect(names.search('woolly mammoth', 8)[0].name).toBe('Mammuthus primigenius');
    expect(names.search('x', 5)).toEqual([]);
  });
  it('knows the tree', () => {
    const t = names.describe(names.exact('Tyrannosaurus rex'));
    expect(t.parents.map((p) => p.name)).toEqual(expect.arrayContaining(['Tyrannosaurus', 'Theropoda', 'Dinosauria', 'Chordata', 'Animalia']));
  });
  it('finds towns with or without their accents, and by country', () => {
    expect(places.search('umea', 3)[0]).toMatchObject({ name: 'Umeå', country: 'Sweden' });
    expect(places.search('Paris, United States', 3)[0].country).toBe('United States');
    expect(fold('Łódź')).toBe('lodz');
  });
  it('knows everyday words, plurals and short forms', () => {
    const first = (q: string) => names.search(q, 5)[0]?.name;
    const want: Record<string, string> = {
      dinosaurs: 'Dinosauria', trilobites: 'Trilobita', mammoths: 'Mammuthus', whales: 'Cetacea', birds: 'Aves', crocodiles: 'Crocodylia',
      sharks: 'Selachii', fish: 'Actinopterygii', ammonites: 'Ammonoidea', 'T. rex': 'Tyrannosaurus rex', 't rex': 'Tyrannosaurus rex',
      'T-Rex': 'Tyrannosaurus rex', trex: 'Tyrannosaurus rex', corals: 'Anthozoa', wolves: 'Canis', butterflies: 'Papilionoidea', 'sea scorpions': 'Eurypterida',
    };
    for (const [q, name] of Object.entries(want)) expect(first(q), q).toBe(name);
    for (const list of Object.values(EVERYDAY)) expect(list.some((n) => names.exact(n) >= 0), list.join()).toBe(true);
    expect(names.search('zzzzqqq', 5)).toEqual([]);
  });
  it('gives every taxon a name in a link that leads back to it', () => {
    let twice = 0;
    for (let i = 0; i < m.taxa; i += 97) { const t = names.describe(i); if (t.key.includes('@')) twice++; if (t.key.includes('@') || names.exact(t.name) === i) expect(names.exact(t.key)).toBe(i); }
    expect(twice).toBeGreaterThan(0);
  });
  it('finds towns by the names people there use', () => {
    const want = { 'Göteborg': 'Gothenburg', Firenze: 'Florence', Moskva: 'Moscow', Peking: 'Beijing', Bombay: 'Mumbai', 'München': 'Munich', Wien: 'Vienna', Roma: 'Rome' };
    for (const [q, name] of Object.entries(want)) expect(places.search(q, 3)[0], q).toMatchObject({ name, whole: true });
  });
});

describe('groups and dates', () => {
  it('keeps conodonts and sea squirts out of the fishes', () => {
    const fishes = m.groups.findIndex((g) => g.id === 'fishes');
    for (const n of ['Conodonta', 'Tunicata']) expect(world.groupOf[names.exact(n)], n).not.toBe(fishes);
    for (const n of ['Chondrichthyes', 'Placodermi', 'Actinopterygii']) expect(world.groupOf[names.exact(n)], n).toBe(fishes);
  });
  it('gives the span that most finds fall in', () => {
    for (const n of ['Tyrannosaurus', 'Triceratops']) {
      const { most } = world.histogram(clade(n));
      expect(Math.round(most[0])).toBe(72);
      expect(most[1]).toBe(66);
    }
  });
});

describe('the address', () => {
  it('reads what it writes and shrugs off nonsense', () => {
    const s = { t: 66, view: [10, 20, 0.5] as [number, number, number], taxon: 'Homo sapiens', groups: 4 };
    expect(readHash(writeHash(s))).toEqual(s);
    expect(readHash('#g=0').groups).toBeUndefined();
    expect(readHash('#taxon=').taxon).toBe('');
    expect(readHash('#t=x&v=1,2')).toEqual({});
  });
});
