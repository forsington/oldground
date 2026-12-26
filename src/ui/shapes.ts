import { fetchJson } from '../data/decode';
import type { TaxonInfo } from '../data/search';
import { el } from './dom';

/** File, what it shows, artist, licence, PhyloPic id, and 1 when the clade lends it to its members. */
type Shape = [string, string, string, string, string, 0 | 1];

/** Silhouettes from PhyloPic: a taxon's own, or that of the nearest clade whose members look alike. */
export class Shapes {
  private table: Record<string, Shape> = {};
  constructor(private base: string) {}

  async load() { this.table = await fetchJson<Record<string, Shape>>(this.base + 'shapes.json.bin').catch(() => ({})); }

  /** The drawing for a printed sheet, only when it shows the taxon itself. */
  own(t: TaxonInfo) {
    const s = this.table[t.id];
    return s ? { url: `${this.base}shapes/${s[0]}.webp`, vector: `https://images.phylopic.org/images/${s[4]}/vector.svg`, artist: s[2], licence: s[3] } : null;
  }

  of(t: TaxonInfo): HTMLElement | null {
    const lent = t.parents.find((p) => this.table[p.id]?.[5]);
    const own = this.table[t.id];
    const s = own ?? (lent && this.table[lent.id]);
    if (!s) return null;
    const [file, shows, artist, licence, id] = s;
    const a = el('a', { className: 'shape', href: `https://www.phylopic.org/images/${id}`, target: '_blank', rel: 'noopener',
      title: `${shows}, ${artist ? `by ${artist}, ` : ''}${licence}, PhyloPic` });
    a.setAttribute('aria-label', a.title);
    a.style.setProperty('--shape', `url("${this.base}shapes/${file}.webp")`);
    // the box takes the drawing's own proportions, so that text can sit beside it
    const img = new Image();
    img.onload = () => { a.style.width = Math.min(128, (58 * img.width) / img.height) + 'px'; };
    img.src = `${this.base}shapes/${file}.webp`;
    const genus = (s: string) => s.split(' ')[0];
    if (own && genus(shows) === genus(t.name)) return a;
    return el('figure', { className: 'lent' }, a, el('figcaption', {}, own ? 'Drawing: ' : 'Drawing of a relative, ', el('i', {}, shows)));
  }
}
