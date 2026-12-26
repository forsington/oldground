import { config } from '../config';
import type { FindsManifest } from '../data/finds';
import { el, num } from './dom';
import { link } from './panel';

/** What the dots are, what is measured, what is modelled, and every source. */
export function fillInfo(d: HTMLDialogElement, m: FindsManifest) {
  const close = el('button', { type: 'button', className: 'close' }, '\u00d7');
  close.setAttribute('aria-label', 'Close');
  close.onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); };
  const p = (...k: (Node | string)[]) => el('p', {}, ...k);
  const pct = Math.round((100 * m.fromSea) / m.settingKnown);
  d.replaceChildren(el('div', {}, close,
    el('h2', {}, 'Old Ground'),
    p(`The lights are ${num(m.finds)} fossil finds from the Paleobiology Database. Each glows during the span it is dated to and is a grey speck after that. The colour is that of its group, and white where no group leads.`),
    p('The lights show where people have looked. Europe and North America have been searched the longest.'),
    p(`${pct}% of the finds whose rock has a recorded setting come from the sea or its shore. Shallow sea is the lighter blue. It often covered what is now dry land.`),
    p('Bars beside the groups show their share of the moment\u2019s finds. Triangles on the time scale mark the five great extinctions.'),
    el('h3', {}, 'Accuracy'),
    p('Every find is drawn within 200 metres of its recorded coordinate. Its age is that of the rock around it.'),
    p('Where the ground lay is a model. Before about 200 million years ago its longitude is a best guess. The land carries some modern shapes into the past, such as the Great Lakes. A crater is there 70 million years ago, four million years before it was made.'),
    el('h3', {}, 'Sources'),
    el('p', {},
      link('https://paleobiodb.org', 'Paleobiology Database'), `, ${new Date(m.fetched + 'T12:00').toLocaleDateString(undefined, { dateStyle: 'long' })}, CC0. `,
      link('https://zenodo.org/records/10596610', 'Plate motions'), ' by C. R. Scotese, ', link('https://zenodo.org/records/5460860', 'elevation'), ' by C. R. Scotese and N. M. Wright, ',
      link('https://zenodo.org/records/13635864', 'second plate model'), ' by A. S. Merdith and others, and towns by ', link('https://www.geonames.org', 'GeoNames'), ', all ',
      link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), '. Changed here: motions sampled every million years, elevation resampled, smoothed and coloured, town list cut down and positions rounded. ',
      link('https://stratigraphy.org/chart', 'Time scale'), ' by the ICS. Coasts: ', link('https://www.naturalearthdata.com', 'Natural Earth'), '. Drawings: ',
      link('https://www.phylopic.org', 'PhyloPic'), ', ', link(new URL('data/shapes/CREDITS.txt', document.baseURI).href, 'artists, licences and changes'), '.'),
    config.sourceUrl && p(link(config.sourceUrl, 'See the source code')),
    config.supportUrl && p(link(config.supportUrl, 'Support Old Ground')),
  ));
}
