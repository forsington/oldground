import { ages, formatMa, intervalAt, periods } from '../data/timescale';
import { config } from '../config';
import { posterCredits } from './credits';
import { canvas2d, el, num } from './dom';

/** What the sheet is about. Each kind has one drawing over the time scale. */
export type Subject =
  | { kind: 'earth'; finds: ArrayLike<number> }
  | { kind: 'town'; name: string; lat: ArrayLike<number> }
  | { kind: 'taxon'; name: string; italic: boolean; count: number; all: [number, number]; most: [number, number]; shape: { url: string; vector: string; artist: string; licence: string } | null };

const degrees = (lat: number) => {
  const n = Math.round(Math.abs(lat));
  return n ? `${n}\u00b0 ${lat > 0 ? 'north' : 'south'}` : 'on the equator';
};

/** The caption of a printed sheet: a title, the moment, one drawing over the time scale, and the credits the licences ask for. */
export function posterSheet(o: { ma: number; title?: string; subject: Subject }): HTMLElement {
  const s = o.subject, wide = innerWidth > innerHeight;
  const u = Math.min(innerWidth, innerHeight * 0.71) / 100;
  const age = o.ma < 0.005 ? 'Today' : `${formatMa(o.ma)} million years ago`;
  const period = intervalAt(periods, o.ma)?.name ?? '', stage = intervalAt(ages, o.ma)?.name;
  const title = o.title ?? (s.kind === 'earth' ? age : s.name);
  const lines = s.kind === 'town' ? [`${age}, ${degrees(s.lat[Math.round(o.ma)])}`]
    : s.kind === 'taxon' ? [`${s.all.join() === s.most.join() ? `${num(s.count)} find${s.count === 1 ? '' : 's'},` : `Most of the ${num(s.count)} finds are`} ${formatMa(s.most[0])} to ${formatMa(s.most[1])} million years old`, `The Earth ${age === 'Today' ? 'today' : age}`]
    : [o.title && age, [period, stage].filter(Boolean).join(', ')];
  const credits = posterCredits({ town: s.kind === 'town', drawing: s.kind === 'taxon' ? s.shape : null, site: config.siteUrl });
  // print wants the outline itself; without a connection the small picture has to do
  const shape = s.kind === 'taxon' && s.shape && el('img', { className: 'animal', src: s.shape.vector, alt: '' });
  if (shape) shape.onerror = () => { shape.onerror = null; shape.src = (s as { shape: { url: string } }).shape.url; };
  return el('div', { id: 'poster', className: `${s.kind} ${wide ? 'wide' : 'tall'}` },
    el('header', {}, shape, el('h1', { className: s.kind === 'taxon' && s.italic && !o.title ? 'it' : '' }, title),
      ...lines.map((l) => l && el('p', {}, l))),
    timeDrawing(s, o.ma, u, wide ? innerWidth : innerWidth - 18 * u),
    // an address is never split over two lines
    el('small', {}, ...credits.split(' ').flatMap((w) => [w.includes('/') ? el('span', {}, w) : w, ' '])));
}

/** The time scale from edge to edge, with the subject drawn above it and the moment cut through both. */
function timeDrawing(s: Subject, ma: number, u: number, w: number) {
  const top = (s.kind === 'taxon' ? 2.4 : s.kind === 'town' ? 15 : 13) * u, bar = 1.7 * u, h = top + bar + 3 * u;
  const x = (m: number) => (1 - Math.min(m, 540) / 540) * w;
  return canvas2d(w, h, (c) => {
    c.textBaseline = 'alphabetic';
    const font = (size: number) => { c.font = `${size * u}px "Alegreya Sans", sans-serif`; };
    for (const p of periods) {
      if (p.to >= 540) continue;
      const a = x(p.from), b = x(p.to), here = ma >= p.to && ma < p.from;
      const live = s.kind === 'taxon' ? s.most[0] > p.to && s.most[1] < p.from : here;
      c.globalAlpha = live ? 1 : 0.5;
      c.fillStyle = p.color;
      c.fillRect(a, top, Math.max(b - a - 0.14 * u, 0.1 * u), bar);
      font(1.45);
      if (c.measureText(p.name).width < b - a - 0.4 * u) {
        c.textAlign = 'center';
        c.fillStyle = live ? '#fff' : '#a9afb5';
        c.globalAlpha = 1;
        c.fillText(p.name, (a + b) / 2, top + bar + 2 * u);
      }
    }
    c.globalAlpha = 1;
    if (s.kind === 'earth') {
      // as on the screen: the crowded last five million years run off the top
      const max = Math.max(...Array.from(s.finds).slice(5));
      c.fillStyle = 'rgba(200,206,212,.34)';
      c.beginPath();
      c.moveTo(w, top - 0.14 * u);
      for (let i = 0; i < 540; i++) {
        const y = top - 0.14 * u - Math.min(1, Math.sqrt(s.finds[i] / max)) * (top - 2.5 * u);
        c.lineTo(x(i), y);
        c.lineTo(x(i + 1), y);
      }
      c.lineTo(0, top - 0.14 * u);
      c.fill();
    }
    if (s.kind === 'town') {
      const v = Array.from(s.lat), hi = Math.max(8, ...v), lo = Math.min(-8, ...v);
      const y = (lat: number) => 2 * u + ((hi - lat) / (hi - lo)) * (top - 4 * u);
      c.strokeStyle = 'rgba(255,255,255,.28)';
      c.lineWidth = 0.09 * u;
      c.beginPath(); c.moveTo(0, y(0)); c.lineTo(w, y(0)); c.stroke();
      c.strokeStyle = '#fff8ea';
      c.lineWidth = 0.3 * u;
      c.lineJoin = 'round';
      c.beginPath();
      v.forEach((lat, i) => c.lineTo(x(i), y(lat)));
      c.stroke();
      font(1.6);
      c.fillStyle = '#a9afb5';
      // the equator is named at the end where the line is farther from it
      c.textAlign = 'left';
      c.fillText('Equator', 0, y(0) + (v[520] > 0 ? 1.7 : -0.6) * u);
      c.fillStyle = '#fff';
      c.textAlign = 'right';
      c.fillText(degrees(v[0]) + ' today', w, y(v[0]) + (v[25] > v[0] ? 2.4 : -1) * u);
      c.beginPath(); c.arc(x(ma), y(v[Math.round(ma)]), 0.75 * u, 0, 7); c.fill();
    }
    c.fillStyle = '#fff';
    if (s.kind === 'taxon') c.fillRect(x(s.most[0]), top - 0.9 * u, Math.max(x(s.most[1]) - x(s.most[0]), 0.4 * u), 0.5 * u);
    else c.fillRect(x(ma) - 0.12 * u, s.kind === 'earth' ? 0 : top - 0.8 * u, 0.24 * u, s.kind === 'earth' ? top + bar : bar + 0.8 * u);
  }, 12);
}
