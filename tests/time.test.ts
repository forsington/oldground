import { describe, expect, it } from 'vitest';
import { ages, epochs, extinctions, formatMa, intervalAt, periods } from '../src/data/timescale';
import { readHash, writeHash } from '../src/core/url';

describe('time scale', () => {
  it('names the interval of a moment', () => {
    expect(intervalAt(periods, 0)?.name).toBe('Quaternary');
    expect(intervalAt(periods, 67)?.name).toBe('Cretaceous');
    expect(intervalAt(ages, 67)?.name).toBe('Maastrichtian');
    expect(intervalAt(periods, 300)?.name).toBe('Carboniferous');
    expect(intervalAt(ages, 252.5)?.name).toBe('Changhsingian');
    expect(intervalAt(epochs, 421)?.name).toBe('Pridoli');
    expect(intervalAt(ages, 421)).toBeUndefined();
  });
  it('gives a boundary to the older side, as the interval that begins there has ended', () => {
    expect(intervalAt(periods, 66)?.name).toBe('Cretaceous');
    expect(intervalAt(periods, 65.99)?.name).toBe('Paleogene');
  });
  it('has periods without gaps from today to 540 million years', () => {
    let at = 0;
    for (const p of periods) { expect(p.to).toBeCloseTo(at, 6); at = p.from; }
    expect(at).toBeGreaterThan(540);
  });
  it('puts every mass extinction on a boundary between stages', () => {
    for (const e of extinctions) expect(ages.some((a) => Math.abs(a.to - e.ma) < 0.01), e.name).toBe(true);
  });
  it('writes ages the way people read them', () => {
    expect([0, 0.0117, 0.126, 2.58, 66, 251.902].map(formatMa)).toEqual(['0', '0.012', '0.1', '2.6', '66', '252']);
  });
});

describe('shareable address', () => {
  it('survives a round trip', () => {
    const s = { t: 66, view: [-68.5, 48.25, 0.4] as [number, number, number], taxon: 'Tyrannosaurus rex', groups: 256 };
    expect(readHash(writeHash(s))).toEqual(s);
    expect(readHash(writeHash({ t: 300, place: 602150 }))).toEqual({ t: 300, place: 602150 });
  });
  it('ignores nonsense', () => {
    expect(readHash('#t=abc&v=1,2&place=&g=x')).toEqual({});
    expect(readHash('#t=9999').t).toBe(540);
  });
});
