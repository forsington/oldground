/** Which sentence the page shows when it cannot start. */
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, fetchPacked } from '../src/data/decode';
import { NoWebGL, whyNotStarted } from '../src/failure';

const said = (p: Promise<unknown>) => p.then(() => 'started', whyNotStarted);
const answer = (r: () => Response) => vi.stubGlobal('fetch', async () => r());
const DATA = 'The data could not be loaded. Reload the page to try again.';
afterEach(() => { vi.unstubAllGlobals(); });

describe('when the globe cannot be drawn', () => {
  it('asks for a reload when a file does not arrive', async () => {
    answer(() => { throw new TypeError('Failed to fetch'); });
    expect(await said(fetchPacked('a.bin'))).toBe(DATA);
    answer(() => new Response('not here', { status: 404 }));
    expect(await said(fetchPacked('a.bin'))).toBe(DATA);
  });
  it('asks for a reload when a file is cut short', async () => {
    const whole = gzipSync(JSON.stringify({ a: 'Tyrannosaurus' }));
    answer(() => new Response(whole));
    expect(await fetchJson('a.json.bin')).toEqual({ a: 'Tyrannosaurus' });
    for (const n of [0, 1, 2, 20, whole.length - 1]) {
      answer(() => new Response(whole.subarray(0, n)));
      expect(await said(fetchJson('a.json.bin')), `${n} bytes`).toBe(DATA);
    }
    answer(() => new Response('{"a": "Tyr'));
    expect(await said(fetchJson('a.json'))).toBe(DATA);
  });
  it('names WebGL only when that is what is missing, and blames nothing else on the data', () => {
    expect(whyNotStarted(new NoWebGL())).toBe('The globe needs WebGL2. Try another browser.');
    expect(whyNotStarted(new TypeError('x is undefined'))).toBe('The globe could not be drawn.');
  });
});
