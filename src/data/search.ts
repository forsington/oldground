/** Name search over the taxon tree and the gazetteer. */
import { EVERYDAY, singulars } from './everyday';

export interface TaxonInfo {
  id: number;
  /** Last taxon of its clade: the tree is numbered depth first, so a clade is the range id..end. */
  end: number;
  name: string;
  rank: string;
  common: string;
  finds: number;
  parents: { id: number; name: string; rank: string }[];
  /** The older or replaced name that was typed, when it differs. */
  via?: string;
  /** What a link calls it: its name, with a parent after an @ when a better known taxon has the same name. */
  key: string;
  /** The whole of one of its names was typed. */
  whole?: boolean;
}

export interface PlaceInfo {
  id: number;
  name: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  plate: number;
  /** Its plate in the second model, or -1. */
  plate2: number;
  /** The other name that was typed. */
  via?: string;
  /** The whole of one of its names was typed. */
  whole?: boolean;
}

export const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe');

/** Doubled letters count once, so that "woolly" finds "wooly". */
const squeeze = (s: string) => s.replace(/([a-z])\1/g, '$1');

export class Names {
  private names: string[];
  private low: string[];
  private sums: Float64Array;
  private parent: Int32Array;
  private common: [string, number][];
  private commonOf: Record<string, string>;
  private synonyms: [string, number][];
  private ranks: string[];

  constructor(text: string, private below: Uint32Array, own: Uint32Array, private rank: Uint8Array,
    extra: { common: Record<string, string>; synonyms: [string, number][]; ranks: string[] }) {
    const n = below.length;
    this.names = text.split('\n');
    this.parent = new Int32Array(n).fill(-1);
    const open: number[] = [];
    for (let i = 0; i < n; i++) {
      while (open.length && open[open.length - 1] + below[open[open.length - 1]] < i) open.pop();
      if (open.length) this.parent[i] = open[open.length - 1];
      open.push(i);
      // "~rex" stands for the parent's first word and " rex"
      const s = this.names[i];
      if (s[0] === '~') this.names[i] = this.names[this.parent[i]].split(' ')[0] + ' ' + s.slice(1);
    }
    this.low = this.names.map((s) => s.toLowerCase());
    this.sums = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) this.sums[i + 1] = this.sums[i] + own[i];
    this.commonOf = extra.common;
    this.common = Object.entries(extra.common).map(([k, v]) => [squeeze(v.toLowerCase()), +k]);
    this.synonyms = extra.synonyms;
    this.ranks = extra.ranks;
  }

  rankOf(id: number) { return this.ranks[this.rank[id]]; }
  /** Finds in the whole clade. */
  finds(id: number) { return this.sums[id + this.below[id] + 1] - this.sums[id]; }

  /** The first taxon of each name, and from each taxon the next one with the same name. Made when first needed. */
  private index: { first: Map<string, number>; next: Int32Array } | null = null;
  private all(q: string): number[] {
    if (!this.index) {
      const first = new Map<string, number>(), next = new Int32Array(this.low.length).fill(-1);
      for (let i = this.low.length - 1; i >= 0; i--) {
        next[i] = first.get(this.low[i]) ?? -1;
        first.set(this.low[i], i);
      }
      this.index = { first, next };
    }
    const out: number[] = [];
    for (let i = this.index.first.get(q) ?? -1; i >= 0; i = this.index.next[i]) out.push(i);
    return out.sort((a, b) => this.finds(b) - this.finds(a));
  }
  private under(id: number, parent: string) {
    for (let p = this.parent[id]; p >= 0; p = this.parent[p]) if (this.low[p] === parent) return true;
    return false;
  }
  /** The taxon a link or a card names. "Name@Parent" picks among taxa that share a name; else the one with most finds. */
  exact(name: string): number {
    const [q, parent] = name.toLowerCase().split('@'), all = this.all(q);
    const hit = parent ? all.find((i) => this.under(i, parent)) ?? all[0] : all[0];
    return hit ?? this.synonyms.find((s) => s[0].toLowerCase() === q)?.[1] ?? -1;
  }
  private key(id: number): string {
    const name = this.names[id];
    if (this.exact(name) === id) return name;
    for (let p = this.parent[id]; p >= 0; p = this.parent[p]) if (this.exact(`${name}@${this.names[p]}`) === id) return `${name}@${this.names[p]}`;
    return name;
  }

  /** Finds counted by genus, or by exact name when they share one genus. */
  tally(ids: number[]): { id: number; end: number; name: string; rank: string; count: number }[] {
    const genus = this.ranks.indexOf('genus');
    const count = (of: (id: number) => number) => {
      const n = new Map<number, number>();
      for (const id of ids) n.set(of(id), (n.get(of(id)) ?? 0) + 1);
      return n;
    };
    let n = count((id) => { for (let p = id; p >= 0; p = this.parent[p]) if (this.rank[p] === genus) return p; return id; });
    if (n.size < 2) n = count((id) => id);
    return [...n].sort((a, b) => b[1] - a[1])
      .map(([id, c]) => ({ id, end: id + this.below[id], name: this.names[id], rank: this.ranks[this.rank[id]], count: c }));
  }

  describe(id: number, via?: string): TaxonInfo {
    const parents: TaxonInfo['parents'] = [];
    for (let p = this.parent[id]; p >= 0; p = this.parent[p])
      parents.push({ id: p, name: this.names[p], rank: this.ranks[this.rank[p]] });
    return {
      id, end: id + this.below[id], name: this.names[id], rank: this.ranks[this.rank[id]],
      common: this.commonOf[id] ?? '', finds: this.finds(id), parents, via, key: this.key(id),
    };
  }

  search(query: string, limit: number): TaxonInfo[] {
    const q = fold(query.trim());
    if (q.length < 2) return [];
    const hits = new Map<number, { score: number; via?: string }>();
    const add = (id: number, match: number, via?: string) => {
      // an exact name first, then whole words, then beginnings; more finds break ties
      const score = match * 100 + Math.log10(this.finds(id) + 1) * 14;
      const had = hits.get(id);
      if (!had || had.score < score) hits.set(id, { score, via });
    };
    const loose = this.ranks.indexOf('name as written');
    const grade = (s: string, w = q) => (s === w ? 5 : s.startsWith(w + ' ') ? 1.6 : s.startsWith(w) ? 1.5 : s.includes(' ' + w) ? 0.6 : 0);
    for (let i = 0; i < this.low.length; i++) {
      const g = this.low[i].charCodeAt(0) === q.charCodeAt(0) || this.low[i].includes(' ' + q) ? grade(this.low[i]) : 0;
      if (g) add(i, this.rank[i] === loose && g < 5 ? g * 0.4 : g); // names nobody has classified come last
    }
    const words = singulars(q), plain = words.map(squeeze);
    // everyday words and their plurals: "dinosaurs", "fish"
    for (const w of new Set(words.flatMap((w) => [w, w.replace(/-/g, ' ')]))) (EVERYDAY[w] ?? []).forEach((name, k) => {
      const id = this.exact(name);
      if (id >= 0) add(id, 9 - k);
    });
    // "T. rex", "t rex", "T-Rex"
    const short = /^([a-z])[. -]+([a-z]{3,})$/.exec(q);
    if (short) for (let i = 0; i < this.low.length; i++)
      if (this.low[i][0] === short[1] && this.low[i].endsWith(' ' + short[2]) && this.low[i].split(' ').length === 2) add(i, 6);
    for (const [name, id] of this.common) {
      const whole = plain.some((w) => name === w || name === w + 's' || name === w + 'es');
      const g = whole ? 5.2 : grade(name, plain[0]) * 0.9;
      if (g) add(id, g);
    }
    for (const [name, id] of this.synonyms) {
      const g = grade(name.toLowerCase());
      if (g) add(id, g * 0.8, name);
    }
    return [...hits].sort((a, b) => b[1].score - a[1].score).slice(0, limit)
      .map(([id, h]) => ({ ...this.describe(id, h.via), whole: h.score >= 400 }));
  }
}

export interface PlaceTable {
  countries: string[];
  regions: string[];
  /** id, name, region, country, lat, lon, plate, second model's plate; most populous first. */
  rows: [number, string, number, number, number, number, number, number][];
  /** Other names of the largest towns, in the order of the rows. */
  also: string[][];
}

export class Places {
  private low: string[];
  private also: string[][];
  constructor(private t: PlaceTable) {
    this.low = t.rows.map((r) => fold(r[1]));
    this.also = t.also.map((names) => names.map(fold));
  }
  private info(i: number): PlaceInfo {
    const [id, name, region, country, lat, lon, plate, plate2] = this.t.rows[i];
    return { id, name, region: this.t.regions[region], country: this.t.countries[country], lat, lon, plate, plate2 };
  }
  byId(id: number) {
    const i = this.t.rows.findIndex((r) => r[0] === id);
    return i < 0 ? null : this.info(i);
  }
  search(query: string, limit: number): PlaceInfo[] {
    const [q, where = ''] = fold(query.trim()).split(/\s*,\s*/);
    if (q.length < 2) return [];
    // a town known by exactly this name in any language, then names that begin so; larger towns first
    const whole: [number, string?][] = [], starts: [number, string?][] = [];
    for (let i = 0; i < this.low.length; i++) {
      let list: typeof whole | null = this.low[i] === q ? whole : this.low[i].startsWith(q) ? starts : null, via: string | undefined;
      const also = this.also[i];
      if (list !== whole && also) {
        const k = also.indexOf(q), b = k < 0 && !list && q.length > 3 ? also.findIndex((a) => a.startsWith(q)) : k;
        if (b >= 0) { list = k >= 0 ? whole : starts; via = this.t.also[i][b]; }
      }
      if (!list) continue;
      if (where) {
        const [, , r, c] = this.t.rows[i];
        if (!fold(this.t.regions[r]).startsWith(where) && !fold(this.t.countries[c]).startsWith(where)) continue;
      }
      list.push([i, via]);
    }
    return [...whole.map((x) => [...x, true] as const), ...starts.map((x) => [x[0], x[1], false] as const)].slice(0, limit)
      .map(([i, via, all]) => ({ ...this.info(i as number), via: via as string | undefined, whole: all as boolean }));
  }
}
