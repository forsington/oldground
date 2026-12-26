#!/usr/bin/env node
// Opens Old Ground in a real browser, checks the main moves and saves screenshots at four moments.
//   npm run smoke [-- --url http://127.0.0.1:5311/ --out shots --browser chromium|webkit|firefox]
// --pages also walks through the genus pages, which only the built site has.
// Uses an installed Edge or Chrome unless another browser is named. Starts a dev server if none answers.
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import * as playwright from 'playwright-core';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const url = arg('url', 'http://127.0.0.1:5311/');
const out = arg('out', 'posters/smoke');
const kind = arg('browser', 'chromium');
mkdirSync(out, { recursive: true });

const answers = () => fetch(url).then((r) => r.ok, () => false);
let server;
if (!(await answers())) {
  server = spawn('npx', ['vite', '--port', new URL(url).port, '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 60 && !(await answers()); i++) await new Promise((r) => setTimeout(r, 250));
}

const failures = [];
const check = (ok, what) => { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) failures.push(what); };

async function launch() {
  if (kind !== 'chromium') return playwright[kind].launch();
  const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
  for (const channel of ['msedge', 'chrome']) {
    try { return await playwright.chromium.launch({ channel, args }); } catch { /* try the next one */ }
  }
  return playwright.chromium.launch({ args });
}
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const settled = () => page.waitForSelector('html[data-ready]', { timeout: 60000 });

  const began = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#globe').width > 300 && document.querySelector('#ma').textContent);
  console.log(`      page up after ${Date.now() - began} ms`);
  await settled();
  console.log(`      every find drawn after ${Date.now() - began} ms`);
  {
    // someone who takes hold of the time scale during the opening keeps it
    const other = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    await other.goto(url);
    await other.waitForSelector('html[data-ready]', { timeout: 60000 });
    await other.waitForTimeout(2500);
    const bar = await other.locator('#scale').boundingBox();
    await other.mouse.click(bar.x + bar.width / 2, bar.y + bar.height - 12);
    await other.waitForTimeout(1500);
    const first = await other.evaluate(() => window.oldground.ma);
    await other.waitForTimeout(2500);
    check(Math.abs((await other.evaluate(() => window.oldground.ma)) - first) < 0.01 && Math.abs(first - 270) < 12, `the opening lets go of the time scale (${first.toFixed(1)} Ma)`);
    check(/t=2/.test(new URL(other.url()).hash), 'and the address follows');
    await other.close();
  }
  await page.waitForTimeout(12000);
  const end = await page.evaluate(() => window.oldground.ma);
  check(Math.abs(end - 250) < 0.5, `the opening runs back to Pangaea (${end.toFixed(1)} Ma)`);
  const pace = await page.evaluate(() => {
    const f = window.oldground.frames, d = f.slice(1).map((t, i) => t - f[i]).filter((x) => x < 500).sort((a, b) => a - b);
    return { n: d.length, median: d[d.length >> 1], p99: d[Math.floor(d.length * 0.99)], share: window.oldground.renderer.share };
  });
  console.log(`      frames during the opening: median ${pace.median?.toFixed(1)} ms, 99th percentile ${pace.p99?.toFixed(1)} ms, ${pace.n} frames`);

  for (const ma of [0, 66, 252, 300]) {
    await page.evaluate((t) => window.oldground.setTime(t), ma);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${kind}-${ma}.png` });
  }
  const text = await page.textContent('#now');
  check(/300/.test(text) && /Carboniferous/.test(text), 'the clock names the time');

  await page.fill('#search input', 'Tyrannosaurus');
  await page.waitForSelector('#results li');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#panel h2');
  check((await page.textContent('#panel h2')) === 'Tyrannosaurus', 'a taxon opens from the search box');
  await page.waitForTimeout(2600);
  const t = await page.evaluate(() => window.oldground.ma);
  check(t > 66 && t < 75, `time jumps to when it lived (${t.toFixed(1)} Ma)`);
  await page.screenshot({ path: `${out}/${kind}-taxon.png` });

  const spot = await page.evaluate(() => {
    const { world, cam } = window.oldground;
    for (let y = 150; y < 700; y += 6) for (let x = 400; x < 1100; x += 6) {
      const p = cam.unproject(x, y);
      if (p && world.pick(p, 3 * cam.radPerPx, { groups: 0xffff, taxon: null }).length) return [x, y];
    }
  });
  await page.keyboard.press('Escape');
  await page.mouse.click(...spot);
  await page.waitForSelector('#panel .foot a, #panel .kinds button');
  if (await page.$('#panel .kinds button')) await page.click('#panel .kinds button'); // a spot with several kinds lists them first
  await page.waitForSelector('#panel .foot a');
  check((await page.getAttribute('#panel .foot a', 'href')).includes('paleobiodb.org'), 'a click on a find opens its card');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${kind}-find.png` });

  for (const [typed, want] of [['dinosaurs', 'Dinosauria'], ['trilobites', 'Trilobita'], ['T. rex', 'Tyrannosaurus rex']]) {
    await page.fill('#search input', typed);
    await page.waitForFunction((w) => document.querySelector('#results li')?.textContent.startsWith(w), want, { timeout: 5000 }).then(() => check(true, `"${typed}" finds ${want}`), () => check(false, `"${typed}" finds ${want}`));
  }
  await page.fill('#search input', 'qqqzzz');
  await page.waitForSelector('#nothing:not([hidden])');
  check(true, 'a search without a match says so');

  await page.fill('#search input', 'umea');
  await page.waitForSelector('#results li.place');
  await page.locator('#results li.place').first().click();
  await page.waitForSelector('#panel .chart');
  await page.waitForTimeout(3000);
  check(/north|south|equator/.test(await page.textContent('#panel .lat')), 'a town opens with its latitude');
  await page.screenshot({ path: `${out}/${kind}-place.png` });
  check(/place=602150/.test(await page.evaluate(() => location.hash)), 'the address keeps the place');
  if (process.argv.includes('--pages')) {
    await page.goto(new URL('taxon/', url).href);
    await page.locator('li a', { hasText: /^Tyrannosaurus$/ }).click();
    await page.waitForSelector('#panel h2', { timeout: 60000 });
    check((await page.textContent('#panel h2')) === 'Tyrannosaurus', 'the list of genera leads to a genus page with its card open');
    check(new URL(page.url()).pathname === new URL('taxon/tyrannosaurus/', url).pathname, 'the genus page keeps its address');
    await page.waitForFunction(() => window.oldground?.world.chunks.length && [...window.oldground.world.chunks].every(Boolean));
    await page.goto(new URL('taxon/', url).href);
    await page.locator('h1 a').click();
    await page.waitForSelector('html[data-ready]', { timeout: 60000 });
    check(page.url().split('#')[0] === url, 'and the list leads back to the globe');
  }
  check(errors.length === 0, `no errors in the console${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}
if (failures.length) { console.log(`${failures.length} failed`); process.exit(1); }
