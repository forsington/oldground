#!/usr/bin/env node
// After the build: one page for each of the most-found genera, at dist/taxon/<name>/.
// Each opens the globe on that genus and says in plain HTML what is known about it.
//   TAXON_PAGES=5000 by default. Set siteUrl in site.config.json for canonical links, a sitemap and
// absolute addresses in the tags that give a shared link its picture.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'vite';

const LIMIT = Number(process.env.TAXON_PAGES ?? 5000);
const site = JSON.parse(readFileSync('site.config.json', 'utf8'));
const root = site.siteUrl.replace(/\/+$/, '');
const read = (f) => { const b = gunzipSync(readFileSync(`dist/data/${f}`)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (f) => JSON.parse(new TextDecoder().decode(read(f)));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = (n) => n.toLocaleString('en-US');

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { unshuffle } = await vite.ssrLoadModule('/src/data/decode.ts');
const { decodeChunk, decodeDetails } = await vite.ssrLoadModule('/src/data/finds.ts');
const { Names } = await vite.ssrLoadModule('/src/data/search.ts');
const { shareHead } = await vite.ssrLoadModule('/src/share.ts');
const { mostly } = await vite.ssrLoadModule('/src/core/world.ts');
const { formatMa, intervalAt, periods } = await vite.ssrLoadModule('/src/data/timescale.ts');

const m = json('finds.json.bin'), n = m.taxa, bin = new Uint8Array(read('taxa.bin'));
const names = new Names(new TextDecoder().decode(read('names.txt.bin')), unshuffle(bin, 3, n),
  unshuffle(bin.subarray(n * 3), 3, n), bin.slice(n * 6, n * 7), json('taxa.json.bin'));

// Well-known genera outside those clades, or with few finds.
const ALSO = new Set(['Tiktaalik', 'Ichthyostega', 'Acanthostega', 'Dimetrodon', 'Edaphosaurus', 'Anomalocaris', 'Opabinia', 'Hallucigenia', 'Wiwaxia', 'Marrella', 'Paradoxides', 'Arthropleura', 'Meganeura', 'Helicoprion', 'Archelon', 'Titanoboa', 'Smilodon', 'Megatherium', 'Basilosaurus']);
const seen = new Set(), genera = [];
for (let i = 0; i < n; i++) {
  if (names.rankOf(i) !== 'genus') continue;
  const g = names.describe(i);
  if (g.finds >= 3 || (g.finds && ALSO.has(g.name))) genera.push(g);
}
// Three in five pages go to clades that people look up by name, the rest to the genera with the most finds.
const LOOKED_UP = new Set(['Dinosauria', 'Pterosauria', 'Ichthyosauria', 'Plesiosauria', 'Mosasauridae', 'Hominidae', 'Proboscidea', 'Eurypterida', 'Therapsida', 'Placodermi']);
const famous = (g) => ALSO.has(g.name) || g.parents.some((p) => LOOKED_UP.has(p.name)) && !g.parents.some((p) => p.name === 'Aves');
genera.sort((a, b) => b.finds - a.finds);
const usable = genera.filter((g) => { const k = g.name.toLowerCase(); return /^[a-z]+$/.test(k) && !seen.has(k) && seen.add(k); });
const chosen = [...new Set([...usable.filter((g) => ALSO.has(g.name)), ...usable.filter(famous).slice(0, Math.round(LIMIT * 0.6)), ...usable])].slice(0, LIMIT).sort((a, b) => b.finds - a.finds);
const of = new Int32Array(n).fill(-1);
chosen.forEach((g, k) => of.fill(k, g.id, g.end + 1));
const facts = chosen.map(() => ({ old: 0, young: 999, where: new Map(), dates: new Map() }));
m.chunks.forEach((size, i) => {
  const c = decodeChunk(read(`finds-${i}.bin`), size), d = decodeDetails(read(`detail-${i}.bin`), size);
  for (let q = 0; q < c.collAge.length; q++) for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) {
    const k = of[c.taxon[f]];
    if (k < 0) continue;
    const [old, young] = m.ages[c.collAge[q]], x = facts[k], land = m.countries[d.country[q]];
    x.old = Math.max(x.old, old); x.young = Math.min(x.young, young);
    x.dates.set(c.collAge[q], (x.dates.get(c.collAge[q]) ?? 0) + 1);
    if (land) x.where.set(land, (x.where.get(land) ?? 0) + 1);
  }
});
await vite.close();

const page = readFileSync('dist/index.html', 'utf8');
// The analytics tag of the main page, for the list of genera, which has its own HTML.
const beacon = (page.match(/<!-- Cloudflare Web Analytics -->[\s\S]*?<!-- End Cloudflare Web Analytics -->/) ?? [''])[0];
const head = (title, about, path) => shareHead(page, { site: site.siteUrl, path, title, about }).replace('<head>', '<head>\n    <base href="../../" />');

chosen.forEach((g, k) => {
  const { old, young, where } = facts[k];
  const lands = [...where].sort((a, b) => b[1] - a[1]), top = lands.slice(0, 5).map((l) => l[0]);
  const most = mostly(facts[k].dates, m.ages);
  const from = intervalAt(periods, Math.min(most[0], 539.9) - 0.001)?.name, to = intervalAt(periods, most[1])?.name;
  const say = (old, young) => (young < 0.02 ? `${formatMa(old)} million years ago to today` : `${formatMa(old)} to ${formatMa(young)} million years ago`);
  const span = say(...most), widest = say(old, young);
  const family = g.parents.find((p) => p.rank === 'family')?.name, klass = g.parents.find((p) => p.rank === 'class')?.name;
  const finds = `${num(g.finds)} ${g.finds === 1 ? 'find' : 'finds'}`;
  const title = `${g.name} fossils on the map of their time`;
  const text = `${g.name}${g.common ? ` (${g.common})` : ''} is known from ${finds} in the Paleobiology Database. ` +
    `${g.finds === 1 ? 'It is' : 'Most are'} dated ${span} (${from === to ? from : `${from} to ${to}`}). ` + (widest !== span ? `The widest dates run from ${widest}. ` : '') + (top.length ? `${lands.length > 1 ? 'Most come from' : 'Found in'} ${top.join(', ')}.` : '');
  const path = `taxon/${g.name.toLowerCase()}/`;
  mkdirSync(`dist/${path}`, { recursive: true });
  writeFileSync(`dist/${path}index.html`, head(title, text, path)
    .replace('<html lang="en">', `<html lang="en" data-taxon="${esc(g.name)}">`)
    .replace('</body>', `<noscript><h1>${esc(g.name)}</h1><p>${esc(text)}</p><p>${esc([family, klass].filter(Boolean).join(', '))}</p><p><a href="taxon/">See all genera</a></p></noscript>\n  </body>`));
});

const list = [...chosen].sort((a, b) => a.name.localeCompare(b.name));
mkdirSync('dist/taxon', { recursive: true });
writeFileSync('dist/taxon/index.html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Fossil genera</title><link rel="icon" href="../icon.svg" type="image/svg+xml" />${root ? `<link rel="canonical" href="${root}/taxon/" />` : ''}
<style>body{margin:0 auto;max-width:1100px;padding:32px 24px;background:#07090c;color:#eceef0;font:17px/1.6 'Alegreya Sans',Candara,sans-serif}h1{font-weight:500;font-size:28px}a{color:inherit;text-decoration:none;font-style:italic}a:hover{text-decoration:underline}ul{list-style:none;padding:0;columns:200px}span{color:#9aa1a8}</style></head>
<body><h1><a href="../" style="font-style:normal">Old Ground</a></h1><ul>${list.map((g) => `<li><a href="${g.name.toLowerCase()}/">${esc(g.name)}</a> <span>${num(g.finds)}</span></li>`).join('')}</ul>${beacon}</body></html>\n`);
writeFileSync('dist/index.html', shareHead(page, { site: site.siteUrl }));
if (root) writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', 'taxon/', ...chosen.map((g) => `taxon/${g.name.toLowerCase()}/`)].map((p) => `<url><loc>${root}/${p}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log(`${chosen.length} genus pages, ${chosen.filter(famous).length} of them dinosaurs, mammoths and other clades that people look up; fewest finds ${chosen.at(-1).finds}`);
