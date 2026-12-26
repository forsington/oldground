/** What the sources of a printed sheet ask for: creator, licence, where the material is, and what was changed. */
export const LICENCES: Record<string, string> = {
  'CC BY 4.0': 'creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'creativecommons.org/licenses/by/3.0/',
};

/** One line that stands by itself: nobody can click on paper. `site` is the address of Old Ground, if it has one. */
export function posterCredits(o: { town?: boolean; drawing?: { artist: string; licence: string } | null; site?: string }): string {
  const by4 = 'CC BY 4.0', d = o.drawing;
  const list = (parts: (string | undefined | false | null)[], sep = ', ') => parts.filter(Boolean).join(sep);
  const licences = [...new Set([by4, d?.licence ?? by4])].flatMap((l) => LICENCES[l] ?? []);
  const site = o.site?.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return list([
    'Fossil finds: Paleobiology Database, CC0.',
    `Plate motions: PALEOMAP, C. R. Scotese, ${by4}, zenodo.org/records/10596610.`,
    `Elevation: C. R. Scotese and N. M. Wright, ${by4}, zenodo.org/records/5460860.`,
    'Coasts: Natural Earth.',
    o.town && `Town: GeoNames, ${by4}, geonames.org.`,
    d && `Drawing: ${list([d.artist, d.licence, 'phylopic.org'])}.`,
    `Changed for this sheet: ${list(['plate motions sampled every million years', 'elevation resampled, smoothed and coloured',
      o.town && 'town position rounded', d && 'drawing recoloured'], '; ')}.`,
    site && `All sources: ${site}.`,
    `${licences.length > 1 ? 'Licences' : 'Licence'}: ${licences.join(' and ')}`,
  ], ' ');
}
