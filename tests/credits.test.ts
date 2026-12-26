import { describe, expect, it } from 'vitest';
import { LICENCES, posterCredits } from '../src/ui/credits';

describe('the credit line on a poster', () => {
  it('names a licence and its address for every CC BY source, and says what was changed', () => {
    const drawing = (licence: string) => ({ artist: 'Someone', licence });
    const sheets = [posterCredits({}), posterCredits({ town: true }), ...['CC BY 3.0', 'CC BY 4.0', 'CC0', 'public domain'].map((l) => posterCredits({ drawing: drawing(l) }))];
    for (const line of sheets) {
      for (const who of ['PALEOMAP, C. R. Scotese', 'C. R. Scotese and N. M. Wright']) expect(line).toContain(`${who}, CC BY 4.0, zenodo.org/records/`);
      for (const [licence] of line.matchAll(/CC BY \d\.\d/g)) expect(line).toContain(LICENCES[licence]);
      expect(line).toContain('Changed for this sheet: ');
    }
    expect(sheets[1]).toContain('GeoNames, CC BY 4.0, geonames.org');
    expect(sheets[2]).toContain('Drawing: Someone, CC BY 3.0, phylopic.org');
    expect(sheets[4]).not.toContain('by/3.0');
    expect(sheets[0]).not.toContain('All sources');
    expect(posterCredits({ site: 'https://example.org/oldground/' })).toContain('All sources: example.org/oldground.');
  });
});
