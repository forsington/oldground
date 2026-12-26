/** The shareable part of the address: time, view, chosen taxon, place and groups. */
export interface Shared { t?: number; view?: [number, number, number]; taxon?: string; place?: number; groups?: number }

export function readHash(hash: string): Shared {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Shared = {};
  const number = (k: string) => { const v = q.get(k); const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? n : undefined; };
  const t = number('t');
  if (t !== undefined) out.t = Math.min(540, Math.max(0, t));
  const v = q.get('v')?.split(',').map(Number);
  if (v?.length === 3 && v.every(Number.isFinite)) out.view = [v[0], Math.min(88, Math.max(-88, v[1])), Math.min(3, Math.max(-4, v[2]))];
  const taxon = q.get('taxon');
  if (taxon !== null) out.taxon = taxon; // empty: a genus page whose card was closed
  const place = number('place');
  if (place !== undefined) out.place = place;
  const g = number('g');
  if (g !== undefined && g & 0xffff) out.groups = g & 0xffff; // a globe with no group at all is nobody's wish
  return out;
}

export function writeHash(s: Shared): string {
  const parts: string[] = [];
  if (s.t !== undefined) parts.push(`t=${+s.t.toFixed(s.t < 10 ? 2 : 1)}`);
  if (s.view) parts.push(`v=${s.view.map((n) => +n.toFixed(2)).join(',')}`);
  if (s.taxon !== undefined) parts.push(`taxon=${encodeURIComponent(s.taxon).replace(/%20/g, '+').replace(/%40/g, '@')}`);
  if (s.place !== undefined) parts.push(`place=${s.place}`);
  if (s.groups !== undefined && s.groups !== 0xffff) parts.push(`g=${s.groups}`);
  return '#' + parts.join('&');
}
