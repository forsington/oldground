import table from './timescale.json';

export interface Interval { name: string; type: string; from: number; to: number; color: string }

const all = table as Interval[];
export const periods = all.filter((i) => i.type === 'period').sort((a, b) => a.to - b.to);
export const ages = all.filter((i) => i.type === 'age').sort((a, b) => a.to - b.to);
export const epochs = all.filter((i) => i.type === 'epoch').sort((a, b) => a.to - b.to);

/** The interval that holds a moment. A boundary belongs to the younger side. */
export function intervalAt(list: Interval[], ma: number): Interval | undefined {
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (ma < list[m].to) hi = m - 1;
    else if (ma >= list[m].from) lo = m + 1;
    else return list[m];
  }
  return undefined;
}

/** The big five, dated to the interval boundary they fall at (ICS 2024), the Late Devonian to the Frasnian-Famennian boundary. */
export const extinctions = [
  { name: 'End-Ordovician extinction', ma: 443.1 },
  { name: 'Late Devonian extinction', ma: 372.15 },
  { name: 'End-Permian extinction', ma: 251.9 },
  { name: 'End-Triassic extinction', ma: 201.4 },
  { name: 'End-Cretaceous extinction', ma: 66 },
];

/** Ages as people read them: fine near today, whole numbers in deep time. */
export function formatMa(ma: number): string {
  if (ma <= 0) return '0';
  if (ma < 0.1) return ma.toFixed(3).replace(/0+$/, '');
  if (ma < 10) return ma.toFixed(1).replace(/\.0$/, '');
  return String(Math.round(ma));
}
