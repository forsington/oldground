#!/usr/bin/env node
// Renders a print-ready sheet of the globe at a chosen time.
//   npm run poster -- --ma 300 --place Stockholm
//   npm run poster -- --ma 70 --taxon Tyrannosaurus --size 50x70 --dpi 300 --pdf
//   npm run poster -- --ma 90 --size 60x40 --at 4,12
// --zoom 0 shows the whole globe, 1 comes closer. --at LAT,LON faces another side of the Earth.
// Sizes: a4, a3, a2, or WIDTHxHEIGHT in centimetres. Files go to posters/.
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const fail = (why) => { console.error(why); process.exit(1); };
const known = ['ma', 'place', 'taxon', 'title', 'zoom', 'at', 'dpi', 'size', 'pdf'];
for (const a of args) if (a.startsWith('--') && !known.includes(a.slice(2))) fail(`There is no option ${a}. The options are ${known.map((k) => '--' + k).join(', ')}.`);
const arg = (name, fallback) => {
  const i = args.indexOf('--' + name);
  if (i < 0) return fallback;
  if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`--${name} needs a value after it.`);
  return args[i + 1];
};
const number = (name, fallback, low, high) => {
  const n = Number(arg(name, fallback));
  if (!(n >= low && n <= high)) fail(`--${name} must be a number from ${low} to ${high}.`);
  return n;
};
const ma = number('ma', '300', 0, 540), dpi = number('dpi', '300', 36, 1200);
const zoom = arg('zoom') === undefined ? undefined : number('zoom', '0', -2, 9);
const place = arg('place'), taxon = arg('taxon'), title = arg('title');
if (place && taxon) fail('Choose either --place or --taxon.');
const [lat, lon] = arg('at') === undefined ? [] : arg('at').split(',').map(Number);
if (arg('at') !== undefined && !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) fail('--at must be a latitude and a longitude, such as 4,12.');
const size = arg('size', 'a3').toLowerCase();
const mm = { a4: [210, 297], a3: [297, 420], a2: [420, 594] }[size] ?? size.split('x').map((n) => Number(n) * 10);
if (mm.length !== 2 || !mm.every((n) => n > 50 && n < 3000)) fail('--size must be a4, a3, a2 or WIDTHxHEIGHT in centimetres, such as 50x70.');
// The sheet is laid out at 900 pixels wide and drawn as many times larger as the print needs.
const width = 900, height = Math.round((900 * mm[1]) / mm[0]);
const scale = (mm[0] / 25.4) * dpi / width;

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const { port } = server.httpServer.address();
const gpu = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
let browser;
for (const channel of ['msedge', 'chrome', undefined]) {
  try { browser = await chromium.launch({ channel, args: gpu }); break; } catch (e) { if (!channel) throw e; }
}
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(`http://127.0.0.1:${port}/?poster`);
  await page.waitForSelector('html[data-ready]', { timeout: 120000 });
  await page.evaluate((o) => window.oldground.makePoster(o), { ma, place, taxon, title, zoom, lat, lon });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  mkdirSync('posters', { recursive: true });
  const slug = [title ?? place ?? taxon ?? 'earth', `${ma}ma`, size].join('-').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-');
  const png = `posters/${slug}.png`;
  await page.screenshot({ path: png });
  const px = readFileSync(png), got = [px.readUInt32BE(16), px.readUInt32BE(20)], want = [width * scale, height * scale];
  if (got.some((n, i) => Math.abs(n - want[i]) > 2)) { rmSync(png); throw new Error(`The sheet came out at ${got.join(' by ')} pixels, not ${want.map(Math.round).join(' by ')}. Try a lower --dpi.`); }
  console.log(`${png}: ${got.join(' by ')} pixels, ${(statSync(png).size / 1e6).toFixed(1)} MB`);
  if (args.includes('--pdf')) {
    await page.close(); // the globe's memory, before the sheet is loaded again
    const sheet = await browser.newPage();
    await sheet.setContent(`<style>@page{margin:0}body{margin:0}img{display:block;width:${mm[0]}mm;height:${mm[1] - 0.2}mm}</style><img src="data:image/png;base64,${readFileSync(png).toString('base64')}">`);
    await sheet.pdf({ path: png.replace('.png', '.pdf'), width: `${mm[0]}mm`, height: `${mm[1]}mm`, printBackground: true });
    console.log(png.replace('.png', '.pdf'));
  }
} catch (e) {
  process.exitCode = 1;
  console.error(e.message.replace(/^page\.evaluate: (Error: )?/, '').split('\n')[0]);
} finally {
  await browser.close();
  await server.close();
}
