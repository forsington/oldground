import { clamp } from '../core/math';
import { formatMa, intervalAt, periods } from '../data/timescale';
import type { PlaceInfo, TaxonInfo } from '../data/search';
import { $, canvas2d, el, isItalic, num } from './dom';

const width = () => (innerHeight < 560 ? 238 : innerWidth < 700 ? innerWidth - 56 : 280);

const spanText = (old: number, young: number) =>
  (formatMa(old) === formatMa(young) ? `${formatMa(old)} million years` : `${formatMa(old)} to ${formatMa(young)} million years`);

/** A small copy of the time scale with a span marked on it, and a wider, fainter one around it. */
export function rangeBar(old: number, young: number, widest?: [number, number]): HTMLCanvasElement {
  const w0 = width();
  const bar = canvas2d(w0, 30, (c) => {
    const x = (ma: number) => (1 - clamp(ma, 0, 540) / 540) * w0;
    for (const p of periods) {
      if (p.to >= 540) continue;
      c.globalAlpha = 0.38;
      c.fillStyle = p.color;
      c.fillRect(x(p.from), 20, Math.max(x(p.to) - x(p.from) - 0.5, 0.5), 6);
    }
    c.globalAlpha = 1;
    const a = x(old), b = Math.max(x(young), a + 2);
    for (const p of periods) {
      const l = Math.max(x(p.from), a), r = Math.min(Math.max(x(p.to), l), b);
      if (r <= l) continue;
      c.fillStyle = p.color;
      c.fillRect(l, 17, r - l, 12);
    }
    if (widest) {
      c.fillStyle = 'rgba(238,240,242,.6)';
      c.fillRect(x(widest[0]), 22.5, x(widest[1]) - x(widest[0]), 1);
    }
    c.fillStyle = '#eef0f2';
    c.font = '500 14px "Alegreya Sans", sans-serif';
    const label = spanText(old, young);
    const w = c.measureText(label).width;
    c.fillText(label, clamp((a + b) / 2 - w / 2, 0, w0 - w), 11);
  });
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', spanText(old, young));
  return bar;
}

const closer = (onClose: () => void) => {
  const b = el('button', { className: 'close', type: 'button', title: 'Close' }, '\u00d7');
  b.setAttribute('aria-label', 'Close');
  b.onclick = onClose;
  return b;
};

export const link = (href: string, text: string) =>
  el('a', { href, target: '_blank', rel: 'noopener', className: 'out' }, text);

export interface TaxonView extends TaxonInfo { old: number; young: number; most: [number, number]; color: string; group: string; silhouette?: Node | null }

const KNOWN = new Set(['Dinosauria', 'Theropoda', 'Sauropodomorpha', 'Ornithischia', 'Pterosauria', 'Ichthyosauria', 'Plesiosauria',
  'Mosasauridae', 'Ammonoidea', 'Belemnoidea', 'Trilobita', 'Cetacea', 'Eurypterida', 'Synapsida', 'Aves', 'Angiospermae']);

export function lineage(t: TaxonInfo, onPick: (id: number) => void, count = 5): HTMLElement {
  // the nearest name of each main rank, and the clades that people know by name
  const seen = new Set<string>();
  const keep = t.parents.filter((p) => KNOWN.has(p.name) ||
    (/^(genus|family|order|class|phylum|kingdom)$/.test(p.rank) && !seen.has(p.rank) && seen.add(p.rank))).slice(0, count);
  const row = el('p', { className: 'line' });
  keep.forEach((p, i) => {
    const b = el('button', { type: 'button', title: p.rank, className: isItalic(p.rank) ? 'it' : '' }, p.name);
    b.onclick = () => onPick(p.id);
    row.append(el('span', { className: 'one' }, b, i < keep.length - 1 ? ',' : ''), ' ');
  });
  return row;
}

export function taxonPanel(t: TaxonView, on: { pick: (id: number) => void; close: () => void }): HTMLElement {
  return el('div', { className: 'card' },
    closer(on.close),
    el('h2', { className: isItalic(t.rank) ? 'it' : '' }, t.name),
    t.silhouette,
    t.common && el('p', { className: 'common' }, t.common),
    lineage(t, on.pick),
    el('p', { className: 'count' }, dot(t.color), `${num(t.finds)} ${t.finds === 1 ? 'find' : 'finds'}`),
    t.finds > 0 && rangeBar(...t.most, [t.old, t.young]),
    t.finds > 0 && spanText(...t.most) !== spanText(t.old, t.young) && el('p', { className: 'widest' }, `Widest dates: ${spanText(t.old, t.young)}`),
  );
}

const dot = (color: string) => {
  const s = el('span', { className: 'dot' });
  s.style.background = color;
  return s;
};

export interface FindView {
  taxon: TaxonInfo;
  color: string;
  group: string;
  old: number;
  young: number;
  where: string[];
  rock: string;
  setting: string;
  collection: number;
  reference: Promise<[string, string] | null>;
  index: number;
  count: number;
  silhouette?: Node | null;
}

export function findPanel(f: FindView, on: { pick: (id: number) => void; close: () => void; step: (d: number) => void }): HTMLElement {
  const ref = el('p', { className: 'ref' });
  void f.reference.then((r) => {
    if (!r) return;
    const [text, doi] = r;
    ref.append(doi ? link(`https://doi.org/${doi}`, text) : text);
  }).catch(() => {});
  const title = el('button', { type: 'button', title: 'Show every find' }, f.taxon.name);
  title.onclick = () => on.pick(f.taxon.id);
  const step = (d: number, label: string, text: string) => {
    const b = el('button', { type: 'button', title: label }, text);
    b.setAttribute('aria-label', label);
    b.onclick = () => on.step(d);
    return b;
  };
  return el('div', { className: 'card' },
    closer(on.close),
    el('h2', { className: isItalic(f.taxon.rank) ? 'it' : '' }, title),
    f.silhouette,
    f.taxon.common && el('p', { className: 'common' }, f.taxon.common),
    lineage(f.taxon, on.pick),
    rangeBar(f.old, f.young),
    el('p', { className: 'where' }, f.where.filter(Boolean).join(', ')),
    (f.rock || f.setting) && el('p', { className: 'rock' }, [f.rock, f.setting].filter(Boolean).join(', ')),
    ref,
    el('div', { className: 'foot' },
      link(`https://paleobiodb.org/classic/basicCollectionSearch?collection_no=${f.collection}`, 'See the record'),
      f.count > 1 && el('span', { className: 'step' }, step(-1, 'Previous find here', '\u2039'),
        `${num(f.index + 1)} of ${num(f.count)} here`, step(1, 'Next find here', '\u203a'))),
  );
}

export interface Kind { id: number; end: number; name: string; rank: string; count: number; color: string }

/** What was found at one spot, most common first. */
export function sitePanel(p: { where: string[]; rock: string; finds: number; old: number; young: number; kinds: Kind[] },
  on: { pick: (k: Kind) => void; close: () => void }): HTMLElement {
  const place = p.where.filter(Boolean), list = el('ul', { className: 'kinds' });
  const row = (k: Kind) => {
    const b = el('button', { type: 'button' }, dot(k.color), el('span', { className: isItalic(k.rank) ? 'it' : '' }, k.name), el('em', {}, num(k.count)));
    b.onclick = () => on.pick(k);
    return el('li', {}, b);
  };
  const add = (from: number, to: number) => {
    list.append(...p.kinds.slice(from, to).map(row));
    if (to >= p.kinds.length) return;
    const more = el('button', { type: 'button', className: 'more' }, `${num(p.kinds.length - to)} more`);
    more.onclick = () => { more.parentElement!.remove(); add(to, to + 60); };
    list.append(el('li', {}, more));
  };
  add(0, 8);
  return el('div', { className: 'card' }, closer(on.close),
    el('h2', {}, `${num(p.finds)} finds`),
    el('p', { className: 'rock' }, [...place, p.rock].filter(Boolean).join(', ')),
    rangeBar(p.old, p.young), list);
}

export interface Track { lat: Float32Array; reach: number }

/** A place's latitude through time, as two plate models have it. The gap between them is how far they disagree. */
function latitudeChart(one: Track, two: Track | null) {
  const w = width(), h = 92, left = 0, bottom = 14;
  const x = (ma: number) => left + (1 - ma / 540) * (w - left);
  const y = (lat: number) => ((90 - lat) / 180) * (h - bottom);
  return canvas2d(w, h, (c) => {
    for (const p of periods) {
      if (p.to >= 540) continue;
      c.fillStyle = p.color;
      c.globalAlpha = 0.6;
      c.fillRect(x(p.from), h - bottom + 5, Math.max(x(p.to) - x(p.from) - 0.5, 0.5), 5);
    }
    c.globalAlpha = 1;
    c.strokeStyle = 'rgba(255,255,255,.22)';
    c.beginPath(); c.moveTo(0, y(0)); c.lineTo(w, y(0)); c.stroke();
    if (two) {
      const n = Math.min(two.reach, 540);
      c.fillStyle = 'rgba(200,206,212,.2)';
      c.beginPath();
      for (let i = 0; i <= n; i++) c.lineTo(x(i), y(one.lat[i]));
      for (let i = n; i >= 0; i--) c.lineTo(x(i), y(two.lat[i]));
      c.fill();
      c.strokeStyle = 'rgba(200,206,212,.5)';
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i <= n; i++) c.lineTo(x(i), y(two.lat[i]));
      c.stroke();
    }
    c.strokeStyle = '#fff8ea';
    c.lineWidth = 1.6;
    c.beginPath();
    for (let i = 0; i <= 540; i++) c.lineTo(x(i), y(one.lat[i]));
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.font = '12px "Alegreya Sans", sans-serif';
    c.fillText('Equator', 2, y(0) - 3);
  });
}

export interface Neighbour { id: number; name: string; italic: boolean; km: number; color: string }

export class PlacePanel {
  readonly root: HTMLElement;
  private lat = el('p', { className: 'lat' });
  private near = el('ul', { className: 'near' });
  private head = el('i', { className: 'head' });

  constructor(p: PlaceInfo, private one: Track, two: Track | null, private on: { pick: (id: number) => void; close: () => void }) {
    const drawn = latitudeChart(one, two);
    drawn.setAttribute('role', 'img');
    drawn.setAttribute('aria-label', 'Latitude through time');
    const chart = el('div', { className: 'chart', title: two ? 'Latitude through time. The bright line is PALEOMAP, the model on the globe. The grey line is Merdith and others 2021.' : 'Latitude through time' },
      drawn, this.head);
    this.root = el('div', { className: 'card' }, closer(on.close),
      el('h2', {}, p.name), el('p', { className: 'common' }, [p.region !== p.name && p.region, p.country].filter(Boolean).join(', ')),
      this.lat, chart, this.near);
  }
  setTime(ma: number) {
    const lat = this.one.lat[Math.round(clamp(ma, 0, 540))];
    const deg = Math.round(Math.abs(lat));
    const side = deg === 0 ? 'on the equator' : `${deg}\u00b0 ${lat > 0 ? 'north' : 'south'}`;
    const text = ma < 1 ? `Today ${side}` : `${formatMa(ma)} million years ago, ${side}`;
    if (this.lat.textContent !== text) this.lat.textContent = text;
    this.head.style.left = (1 - ma / 540) * 100 + '%';
  }
  setNear(list: Neighbour[], ma: number) {
    this.near.replaceChildren(...(list.length ? [el('li', { className: 'title' }, ma < 1 ? 'Nearest young finds' : `Nearest finds, ${intervalAt(periods, ma)?.name ?? ''}`)] : []),
      ...list.map((n) => {
        const b = el('button', { type: 'button' }, dot(n.color), el('span', { className: n.italic ? 'it' : '' }, n.name),
          el('em', {}, n.km < 1 ? 'here' : `${num(Math.round(n.km))} km`));
        b.onclick = () => this.on.pick(n.id);
        return el('li', {}, b);
      }));
  }
}

export function show(root: Node | null) {
  const p = $('#panel');
  p.hidden = !root;
  p.replaceChildren(...(root ? [root] : []));
}
