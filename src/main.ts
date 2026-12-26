import './style.css';
import { Camera } from './core/camera';
import { clamp, fromLatLon, platesAt, rotate, toLatLon, type Vec3 } from './core/math';
import { readHash, writeHash, type Shared } from './core/url';
import { World, type FindRef, type PlateInfo } from './core/world';
import { DataClient } from './data/client';
import { decodeRotations, decodeShape, fetchJson, fetchPacked } from './data/decode';
import type { Details } from './data/finds';
import type { PlaceInfo, TaxonInfo } from './data/search';
import { DataError, PART_MISSING, whyNotStarted } from './failure';
import { ages, epochs, extinctions, formatMa, intervalAt, periods } from './data/timescale';
import { Renderer, type Scene } from './gl/renderer';
import { COLORS, ORDER, rgb } from './palette';
import { $, isItalic, num } from './ui/dom';
import { fillInfo } from './ui/info';
import { posterSheet, type Subject } from './ui/poster';
import { Shapes } from './ui/shapes';
import { Legend } from './ui/legend';
import { findPanel, PlacePanel, show, sitePanel, taxonPanel, type Neighbour, type Track } from './ui/panel';
import { SearchBox } from './ui/search';
import { Relief } from './gl/relief';
import { Timeline } from './ui/timeline';

const DATA = new URL('data/', document.baseURI).href;
const PLAY = '<svg viewBox="0 0 20 20"><path d="M6 3.8v12.4L16 10z"/></svg>';
const PAUSE = '<svg viewBox="0 0 20 20"><path d="M5.500 4h3v12h-3zM11.500 4h3v12h-3z"/></svg>';

const canvas = $<HTMLCanvasElement>('#globe');
const shared = readHash(location.hash);
const poster = new URLSearchParams(location.search).has('poster');
// a page built for one taxon names it on <html>; the address wins over it
if (shared.taxon === undefined && shared.place === undefined) shared.taxon = document.documentElement.dataset.taxon;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cam = new Camera();
cam.calm = calm;
const data = new DataClient();
const colorList = new Float32Array(48);

async function main() {
  const info = await fetchJson<PlateInfo>(DATA + 'plates.json');
  const world = new World(info);
  const renderer = new Renderer(canvas, colorList);
  const timeline = new Timeline($<HTMLCanvasElement>('#scale'), $('#tip'));
  let legend: Legend | null = null;

  // ---- time ------------------------------------------------------------------------------
  let ma = shared.t ?? 0;
  let goal = ma;
  let playing = false;
  let speed = 0; // Ma per second, eased
  let sweep: { from: number; to: number; t: number; ms: number } | null = null;
  let rate = 0; // how fast time is moving now, for the softness of the finds' edges

  // ---- what is chosen --------------------------------------------------------------------
  let taxon: TaxonInfo | null = null;
  let find: FindRef | null = null;
  let site: FindRef[] | null = null; // the finds of one spot, when it holds several
  let place: { info: PlaceInfo; home: Vec3; panel: PlacePanel } | null = null;
  let turn = 0;
  let dirty = true;
  let held = false;
  const wake = () => { dirty = true; };

  const filter = () => ({ groups: legend?.mask ?? 0xffff, taxon: taxon ? ([taxon.id, taxon.end] as [number, number]) : null });
  const colorOf = (id: number) => COLORS[world.manifest!.groups[world.groupOf[id]].id];
  const groupName = (id: number) => world.manifest!.groups[world.groupOf[id]].name;

  // ---- layout ----------------------------------------------------------------------------
  const sheet = $('#panel');
  function layout() {
    const w = innerWidth, h = innerHeight, short = h < 560, phone = w < 700 && !short;
    const before = cam.fitZoom - cam.zoom;
    const strip = short ? 64 : phone ? 84 : 104;
    cam.frame = phone
      ? { width: w, height: h, top: 64, bottom: strip + 76 + (sheet.hidden ? 128 : sheet.offsetHeight), left: 0, right: 0 }
      : { width: w, height: h, top: short ? 8 : 20, bottom: strip + 12, left: 0, right: 0 };
    if (poster) cam.frame = w > h
      ? { width: w, height: h, top: h * 0.04, bottom: h * 0.24, left: w * 0.36, right: w * 0.02 }
      : { width: w, height: h, top: h * 0.035, bottom: h * 0.36, left: 0, right: 0 };
    renderer.resize(w, h, poster ? 1 : Math.min(devicePixelRatio || 1, 2));
    timeline.resize(w, strip, Math.min(devicePixelRatio || 1, 3));
    document.body.classList.toggle('sheet', !sheet.hidden);
    // hold the same share of the free space when that space changes
    if (laidOut) cam.reframe(cam.fitZoom - before);
    laidOut = true;
    wake();
  }
  let laidOut = false;
  layout();
  new ResizeObserver(() => { if (innerWidth < 700 && innerHeight >= 560) layout(); }).observe(sheet);
  window.addEventListener('resize', layout);
  cam.set(...((shared.view ? [shared.view[0], shared.view[1], cam.fitZoom - shared.view[2]] : [-25, 22, cam.fitZoom]) as [number, number, number]));

  // ---- controls: time --------------------------------------------------------------------
  const playButton = $('#play');
  function setPlaying(on: boolean) {
    playing = on;
    sweep = null;
    if (on && ma < 0.5) { ma = goal = 540; }
    playButton.innerHTML = on ? PAUSE : PLAY;
    playButton.title = on ? 'Pause' : 'Play';
    playButton.setAttribute('aria-label', playButton.title);
    wake();
  }
  setPlaying(false);
  playButton.onclick = () => { interrupt(); timeTouched = true; setPlaying(!playing); remember(); };
  timeline.onScrub = (t) => { interrupt(); timeTouched = true; if (playing) setPlaying(false); sweep = null; goal = t; wake(); };
  timeline.onRelease = () => remember();
  /** Set once the visitor has chosen a time. Nothing but their own request moves it after that. */
  let timeTouched = shared.t !== undefined, later = 0;
  for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, () => { clearTimeout(later); interrupt(); }, { capture: true, passive: true });
  function goTo(t: number, ms = 1600) {
    playing = false;
    playButton.innerHTML = PLAY;
    sweep = calm ? null : { from: ma, to: clamp(t, 0, 540), t: 0, ms };
    if (calm) goal = ma = t;
    wake();
  }

  // ---- controls: globe -------------------------------------------------------------------
  const touches = new Map<number, { x: number; y: number }>();
  let last = 0, travelled = 0, pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) travelled = 0;
    held = true;
    last = performance.now();
    pinch = 0;
    cam.grab();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = touches.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') hover(e.clientX, e.clientY); return; }
    const now = performance.now();
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (touches.size === 1) { if (travelled > 3) cam.drag(dx, dy, now - last); }
    else {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) cam.setZoom(cam.zoom - Math.log(d / pinch) * 1.15, (a.x + b.x) / 2, (a.y + b.y) / 2);
      cam.drag(dx / 2, dy / 2, 1e9);
      pinch = d;
      travelled = 99;
    }
    last = now;
    wake();
  });
  const release = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    pinch = 0;
    held = touches.size > 0;
    if (held) return;
    if (performance.now() - last > 80) cam.still();
    if (e.type === 'pointerup' && travelled < 6) click(e.clientX, e.clientY, e.pointerType === 'touch' ? 20 : 8);
    remember();
    wake();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1;
    cam.zoomBy(clamp(e.deltaY * unit, -160, 160) * (e.ctrlKey ? 0.009 : 0.0022), e.clientX, e.clientY);
    remember();
    wake();
  }, { passive: false });
  for (const type of ['gesturestart', 'gesturechange']) window.addEventListener(type, (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).matches?.('input')) return;
    const info = $<HTMLDialogElement>('#info');
    if (info.open) return;
    const step = e.shiftKey ? 10 : 1, onScale = e.target === scale;
    const move = (t: number) => { timeTouched = true; setPlaying(false); goal = clamp(t, 0, 540); };
    if (e.key === ' ' && !(e.target as HTMLElement).matches?.('button')) { timeTouched = true; setPlaying(!playing); }
    else if (e.key === 'ArrowLeft' || (onScale && e.key === 'ArrowUp')) move(Math.round(goal) + step);
    else if (e.key === 'ArrowRight' || (onScale && e.key === 'ArrowDown')) move(Math.round(goal) - step);
    else if (e.key === 'PageUp') move(Math.round(goal) + 10);
    else if (e.key === 'PageDown') move(Math.round(goal) - 10);
    else if (onScale && e.key === 'Home') move(0);
    else if (onScale && e.key === 'End') move(540);
    else if (e.key === '/') search.focus();
    else if (e.key === '+' || e.key === '=') cam.zoomBy(-0.4, cam.frame.width / 2, cam.frame.height / 2);
    else if (e.key === '-') cam.zoomBy(0.4, cam.frame.width / 2, cam.frame.height / 2);
    else if (e.key === 'Escape') closePanel();
    else return;
    e.preventDefault();
    sweep = null;
    remember();
    wake();
  });
  /** The opening gives way to the first touch, key or turn of the wheel, wherever it lands and however early. */
  function interrupt() {
    if (!opening) return;
    opening = false;
    sweep = null;
    goal = ma;
    cam.grab();
    remember();
  }

  // ---- picking ---------------------------------------------------------------------------
  const tip = $('#tip');
  let hoverAt: [number, number] | null = null, hoverTurn = 0;
  let clicked: [number, number] | null = null; // the card names this find: no label until the pointer leaves it
  function hover(x: number, y: number) {
    if (clicked && Math.hypot(x - clicked[0], y - clicked[1]) < 14) return;
    clicked = null;
    hoverAt = [x, y];
  }
  function pickAt(x: number, y: number, px: number): FindRef[] {
    const p = world.manifest && cam.unproject(x, y);
    return p ? world.pick(p, Math.min(px * cam.radPerPx, 0.05), filter()) : [];
  }
  async function showHover() {
    const at = hoverAt;
    hoverAt = null;
    if (!at) return;
    const mine = ++hoverTurn;
    const r = pickAt(at[0], at[1], 8);
    canvas.style.cursor = r.length ? 'pointer' : '';
    if (!r.length) { tip.hidden = true; return; }
    const t = await data.call('taxon', world.taxon(r[0]));
    if (mine !== hoverTurn || !t || cam.moving || held || playing || sweep) return;
    tip.textContent = r.length > 1 ? `${num(r.length)} finds` : t.name;
    tip.className = r.length === 1 && isItalic(t.rank) ? 'it' : '';
    tip.hidden = false;
    tip.style.left = clamp(at[0], 80, innerWidth - 80) + 'px';
    tip.style.top = at[1] - 14 + 'px';
  }
  canvas.addEventListener('pointerleave', () => { hoverAt = null; hoverTurn++; tip.hidden = true; });

  function click(x: number, y: number, px: number) {
    tip.hidden = true;
    hoverTurn++;
    hoverAt = null;
    const r = pickAt(x, y, px);
    clicked = r.length ? [x, y] : null;
    if (r.length) void openSite(r);
    else if (find || site) { find = site = null; reopen(); wake(); }
  }

  // ---- panels ----------------------------------------------------------------------------
  const shapes = new Shapes(DATA);
  const details = new Map<number, Promise<Details>>();
  const detailsOf = (chunk: number) => {
    if (!details.has(chunk)) details.set(chunk, data.call('details', chunk).catch((e) => { details.delete(chunk); throw e; }));
    return details.get(chunk)!;
  };
  const pickTaxon = (n: number) => void data.call('taxon', n).then((x) => x && openTaxon(x));

  /** One spot. With several kinds of fossil it lists them; with one it goes straight to the find. */
  async function openSite(refs: FindRef[]) {
    const mine = ++turn, m = world.manifest!, c = world.chunks[refs[0].chunk]!;
    site = refs;
    find = null;
    wake();
    const [d, kinds] = await Promise.all([detailsOf(refs[0].chunk), refs.length > 1 ? data.call('tally', refs.map((r) => world.taxon(r))) : null]);
    if (mine !== turn) return;
    if (!kinds || kinds.length < 2) { site = null; return void openFind(refs[0], refs); }
    let old = 0, young = Infinity;
    for (const r of refs) { const [o, y] = m.ages[c.collAge[r.coll]]; old = Math.max(old, o); young = Math.min(young, y); }
    const rocks = new Set(refs.map((r) => m.formations[d.formation[r.coll]])), first = refs[0].coll;
    show(sitePanel({
      where: [m.regions[d.region[first]], m.countries[d.country[first]]], rock: rocks.size === 1 ? [...rocks][0] : '',
      finds: refs.length, old, young, kinds: kinds.map((k) => ({ ...k, color: colorOf(k.id) })),
    }, {
      pick: (k) => {
        // a find belongs to the narrowest row that holds it: "Mammalia" next to "Equus" means the rest
        const row = (t: number) => kinds.filter((x) => t >= x.id && t <= x.end).reduce((a, b) => (b.end - b.id < a.end - a.id ? b : a));
        const some = refs.filter((r) => row(world.taxon(r)).id === k.id);
        void openFind(some[0], some);
      },
      close: closePanel,
    }));
  }

  async function openFind(r: FindRef, here: FindRef[]) {
    const mine = ++turn;
    find = r;
    wake();
    const c = world.chunks[r.chunk]!, id = world.taxon(r), m = world.manifest!;
    const [d, t] = await Promise.all([detailsOf(r.chunk), data.call('taxon', id)]);
    if (mine !== turn || !t) return;
    const [old, young] = m.ages[c.collAge[r.coll]];
    const index = here.indexOf(r);
    show(findPanel({
      taxon: t, color: colorOf(id), group: groupName(id), old, young,
      where: [m.regions[d.region[r.coll]], m.countries[d.country[r.coll]]],
      rock: m.formations[d.formation[r.coll]], setting: m.environments[d.environment[r.coll]].replace(/ indet\.| \((?:carbonate|siliciclastic)\)/g, ''),
      silhouette: shapes.of(t),
      collection: d.collection[r.coll], reference: data.call('reference', d.reference[r.find]),
      index, count: here.length,
    }, {
      pick: pickTaxon,
      close: closePanel,
      step: (k) => void openFind(here[(index + k + here.length) % here.length], here),
    }));
  }

  let wanted: TaxonInfo | null = null; // chosen before all the finds had arrived
  function openTaxon(t: TaxonInfo, jump = true) {
    turn++;
    timeTouched = true; // it goes to when the taxon lived, and stays there
    taxon = t;
    find = site = null;
    place = null;
    renderer.setTrail(new Float32Array(0));
    if (legend && legend.mask !== 0xffff) legend.setMask(0xffff);
    if (world.chunks.filter(Boolean).length < (world.manifest?.chunks.length ?? 1)) wanted = t;
    const { h, old, young, most, count } = world.histogram([t.id, t.end]);
    timeline.setChosen(count ? h : null, count ? most : null);
    show(taxonPanel({ ...t, old, young, most, color: colorOf(t.id), group: groupName(t.id), silhouette: shapes.of(t) }, {
      pick: pickTaxon,
      close: closePanel,
    }));
    if (jump && count) {
      // Go to the crowded middle of its span, and turn the globe to where it lived then.
      let best = 0, sum = 0, half = 0;
      for (const v of h) sum += v;
      for (let i = 0; i < 540; i++) { half += h[i]; if (half >= sum / 2) { best = i; break; } }
      const to = clamp(best + 0.5, young, Math.min(old, 540));
      const back = world.ma;
      world.setTime(to);
      const c = world.centre([t.id, t.end]);
      world.setTime(back);
      goTo(to);
      if (c && c.spread < 0.85) {
        const [lat, lon] = toLatLon(c.at);
        cam.flyTo(lon, lat * 0.85, cam.fitZoom - clamp(0.55 - c.spread * 2.2, 0, 0.5), 1700);
      }
    }
    remember();
    wake();
  }

  let second: Promise<{ table: Float32Array; reach: number[]; n: number }> | null = null;
  const loadSecond = () => (second ??= Promise.all([
    fetchJson<{ plates: number[]; reach: number[] }>(DATA + 'plates2.json'), fetchPacked(DATA + 'rotations2.bin'),
  ]).then(([p, b]) => ({ table: decodeRotations(b, p.plates.length, 540), reach: p.reach, n: p.plates.length })).catch((e) => { second = null; throw e; }));

  function track(table: Float32Array, plate: number, home: Vec3, reach: number, trail?: Float32Array): Track {
    const one = table.subarray(plate * 541 * 4, (plate + 1) * 541 * 4);
    const lat = new Float32Array(541), q = new Float32Array(4);
    for (let i = 0; i <= 540; i++) {
      platesAt(one, 1, 540, i, q);
      const p = rotate(q, 0, home);
      lat[i] = toLatLon(p)[0];
      trail?.set([p[0] * 1.0005, p[1] * 1.0005, p[2] * 1.0005, i], i * 4);
    }
    return { lat, reach };
  }

  async function openPlace(p: PlaceInfo, jump = true) {
    const mine = ++turn;
    const other = await loadSecond();
    await ready;
    if (mine !== turn) return;
    clearTaxon();
    find = site = null;
    const home = fromLatLon(p.lat, p.lon);
    const trail = new Float32Array(541 * 4);
    const one = track(world.rotations!, p.plate, home, 540, trail);
    renderer.setTrail(trail);
    const two = p.plate2 >= 0 ? track(other.table, p.plate2, home, other.reach[p.plate2]) : null;
    const panel = new PlacePanel(p, one, two, { pick: pickTaxon, close: closePanel });
    place = { info: p, home, panel };
    near = null;
    nearMa = -99;
    panel.setTime(ma);
    show(panel.root);
    if (jump) {
      const [lat, lon] = toLatLon(world.place(home, p.plate));
      cam.flyTo(lon, lat, Math.min(cam.zoom, cam.fitZoom - 0.15), 1300);
      // A first look at a town runs back in time, unless the visitor has already chosen a time or does anything meanwhile.
      if (!timeTouched && !calm && ma < 250) later = window.setTimeout(() => { if (place?.info === p) goTo(300, 7000); }, 1500);
    }
    remember();
    wake();
  }

  // The nearest living finds to the place, refreshed as time moves
  let near: { chunk: number; site: number; km: number }[] | null = null, nearMa = -99, nearAt = 0, nearTurn = 0;
  async function refreshNear(now: number) {
    if (!place || !world.manifest || Math.abs(ma - nearMa) < 0.5 || now - nearAt < 160) return;
    if (world.chunks.filter(Boolean).length < world.manifest.chunks.length) return;
    near ??= world.sitesNear(place.home, 1500);
    nearMa = ma; nearAt = now;
    const mine = ++nearTurn, at = place, seen = new Map<number, number>();
    let had = 1; // unclassified finds tell little
    outer: for (const s of near) {
      const c = world.chunks[s.chunk]!;
      for (let q = c.siteColl[s.site]; q < c.siteColl[s.site + 1]; q++) {
        const [old, young] = world.manifest.ages[c.collAge[q]];
        if (ma > old || ma < young || old - young > 40) continue;
        for (let f = c.collFind[q]; f < c.collFind[q + 1]; f++) {
          const g = world.groupOf[c.taxon[f]];
          if ((had >> g) & 1) continue; // the nearest one of each group
          had |= 1 << g;
          seen.set(c.taxon[f], s.km);
          if (seen.size >= 5) break outer;
        }
      }
    }
    const list = await Promise.all([...seen].map(async ([id, km]): Promise<Neighbour | null> => {
      const t = await data.call('taxon', id);
      return t && { id, name: t.name, italic: isItalic(t.rank), km, color: colorOf(id) };
    }));
    if (mine === nearTurn && place === at) at.panel.setNear(list.filter((x) => x !== null), ma);
  }

  function clearTaxon() { taxon = wanted = null; timeline.setChosen(null, null); }
  function reopen() {
    turn++;
    if (taxon) openTaxon(taxon, false);
    else if (place) show(place.panel.root);
    else show(null);
  }
  /** Closing a find returns to what was open before it. */
  function closePanel() {
    if (find) { find = null; if (site) void openSite(site); else reopen(); }
    else if (site) { site = null; reopen(); }
    else closeAll();
    remember();
    wake();
  }
  function closeAll() {
    turn++;
    clearTaxon();
    find = site = place = null;
    renderer.setTrail(new Float32Array(0));
    show(null);
  }

  // ---- search and info -------------------------------------------------------------------
  const search = new SearchBox($('#search'));
  search.onWarm = () => void data.call('warm');
  search.onQuery = (q) => data.call('search', q);
  search.onTaxon = (t) => { interrupt(); openTaxon(t); };
  search.onPlace = (p) => { interrupt(); sweep = null; goal = ma; void openPlace(p); };
  /** A file is missing after the start: what is on the globe stays, and a line under the search box says so. */
  const partMissing = () => { if (!document.querySelector('.failed')) search.say(PART_MISSING); };
  window.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof DataError) partMissing(); });
  $('#about').onclick = () => $<HTMLDialogElement>('#info').showModal();

  // ---- the address -----------------------------------------------------------------------
  // A new taxon or town is a step that the back button undoes; everything else rewrites the current entry.
  let timer = 0, chosen: string | null = null;
  const choice = () => `${taxon?.key ?? ''}|${place?.info.id ?? ''}`;
  function remember() {
    if (poster) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      // a new choice is written at once, the rest when things have come to a stop
      if (opening || ((cam.moving || sweep || playing) && chosen === choice())) return void remember();
      const to = location.pathname + location.search + writeHash({
        t: ma, view: [((((cam.lon + 180) % 360) + 360) % 360) - 180, cam.lat, cam.fitZoom - cam.zoom],
        // a genus page left without its genus says so, or a reload would bring it back
        taxon: taxon?.key ?? (document.documentElement.dataset.taxon && !place ? '' : undefined), place: place?.info.id, groups: legend?.mask,
      });
      if (chosen !== null && chosen !== choice()) history.pushState(null, '', to);
      else history.replaceState(null, '', to);
      chosen = choice();
    }, 400);
  }
  /** Show what an address asks for: at the start, on the back button, or when a link is opened in the same tab. */
  async function follow(want: Shared, started: boolean) {
    const jump = want.t === undefined;
    if (!started) {
      opening = false;
      playing && setPlaying(false);
      sweep = null;
      find = site = null;
      legend!.setMask(want.groups ?? 0xffff);
      if (want.t !== undefined) { timeTouched = true; goTo(want.t, 900); }
    }
    let at: Vec3 | undefined;
    if (want.taxon) {
      const t = await data.call('taxon', want.taxon);
      await allIn;
      if (t) openTaxon(t, jump); else { closeAll(); search.say(`No fossil called ${want.taxon}`); }
      if (t && !jump) { world.setTime(want.t!); at = world.centre([t.id, t.end])?.at; world.setTime(ma); }
    } else if (want.place !== undefined) {
      const p = await data.call('place', want.place);
      if (p) await openPlace(p, jump); else { closeAll(); search.say('No such town'); }
      if (p && !jump) { world.setTime(want.t!); at = world.place(fromLatLon(p.lat, p.lon), p.plate); world.setTime(ma); }
    } else if (!started) closeAll();
    if (want.groups !== undefined && legend!.mask !== want.groups) legend!.setMask(want.groups);
    if (want.view && !started) cam.set(want.view[0], want.view[1], cam.fitZoom - want.view[2]);
    else if (!want.view && at) face(at);
    if (!started) chosen = choice();
    shownMa = -1;
    wake();
  }
  window.addEventListener('hashchange', () => { clearTimeout(timer); clearTimeout(later); void follow(readHash(location.hash), false); });

  // ---- readouts --------------------------------------------------------------------------
  const maText = $('#ma'), unit = $('#unit'), stage = $('#stage'), scale = $('#scale');
  function readout() {
    const text = formatMa(ma);
    if (maText.textContent !== text) {
      maText.textContent = ma < 0.005 ? 'Today' : text;
      unit.textContent = ma < 0.005 ? '' : 'million years ago';
      const period = intervalAt(periods, ma)?.name ?? '', part = (intervalAt(ages, ma) ?? intervalAt(epochs, ma))?.name;
      // the marks on the scale say their names as time passes them: a finger cannot hover
      const end = extinctions.find((e) => Math.abs(e.ma - ma) < 0.75)?.name;
      stage.textContent = ma < 0.005 ? '\u00a0' : end ?? (part ? `${period}, ${part}` : period);
      scale.setAttribute('aria-valuenow', text);
      scale.setAttribute('aria-valuetext', `${maText.textContent} ${unit.textContent}${ma < 0.005 ? '' : `, ${stage.textContent}`}`);
    }
    timeline.draw(ma);
    legend?.update(ma);
    place?.panel.setTime(ma);
  }

  const marks = $<SVGSVGElement>('#marks');
  function drawMarks() {
    const out: string[] = [];
    const spot = find ?? site?.[0];
    if (spot) {
      const p = cam.project(world.place(world.home(spot), world.chunks[spot.chunk]!.sitePlate[spot.site]));
      if (p.visible) out.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="8"/>`);
    }
    if (place) {
      const p = cam.project(world.place(place.home, place.info.plate));
      if (p.visible) {
        const x = p.x.toFixed(1), y = p.y.toFixed(1);
        out.push(`<path d="M${x} ${y}v-26"/><circle class="full" cx="${x}" cy="${y}" r="3"/><text x="${x}" y="${(p.y - 32).toFixed(1)}"></text>`);
      }
    }
    const html = out.join('');
    marks.innerHTML = html;
    const label = marks.querySelector('text');
    if (label && place) label.textContent = poster ? '' : place.info.name;
  }

  // ---- the frame -------------------------------------------------------------------------
  let before = performance.now(), shownMa = -1, slow = 0;
  const frames: number[] = [];
  function anchorNow(): Vec3 | null {
    const spot = find ?? site?.[0];
    if (spot) return world.place(world.home(spot), world.chunks[spot.chunk]!.sitePlate[spot.site]);
    if (place) return world.place(place.home, place.info.plate);
    return null;
  }

  function frame(now: number) {
    requestAnimationFrame(frame);
    const ms = Math.min(now - before, 60);
    before = now;

    const was = ma;
    if (sweep) {
      sweep.t = Math.min(1, sweep.t + ms / sweep.ms);
      const e = sweep.t < 0.5 ? 2 * sweep.t ** 2 : 1 - (-2 * sweep.t + 2) ** 2 / 2;
      goal = ma = sweep.from + (sweep.to - sweep.from) * e;
      if (sweep.t === 1) { sweep = null; if (opening) { opening = false; } remember(); }
    } else {
      speed += ((playing ? 11 : 0) - speed) * (1 - Math.exp(-ms / 260));
      if (playing) goal = Math.max(0, goal - (speed * ms) / 1000);
      if (playing && goal === 0) { setPlaying(false); remember(); }
      const d = goal - ma;
      ma = Math.abs(d) < 0.004 ? goal : ma + d * (1 - Math.exp(-ms / (playing ? 1 : 70)));
    }
    rate += ((Math.abs(ma - was) * 1000) / Math.max(ms, 1) - rate) * 0.2;

    if (ma !== shownMa) {
      const from = !held && anchorNow();
      world.setTime(ma);
      if (from) {
        const [la0, lo0] = toLatLon(from), [la1, lo1] = toLatLon(anchorNow()!);
        let d = lo1 - lo0;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        if (Math.abs(la1) < 86) cam.carry(d, la1 - la0);
      }
      relief?.seek(ma);
      mapsMoved = true;
      shownMa = ma;
      readout();
      dirty = true;
    }
    if (mapsMoved) {
      mapsMoved = false;
      const pair = relief?.pair() ?? null, n = world.now.length;
      plateRows.set(world.now);
      if (pair) {
        world.at(pair.ageA, plateRows.subarray(n, n * 2));
        world.at(pair.ageB, plateRows.subarray(n * 2));
      }
      renderer.setPlates(plateRows);
      renderer.setPair(pair);
      dirty = true;
    }
    const moving = cam.moving || held || playing || !!sweep || ma !== goal;
    cam.tick(ms, held);
    if (moving) { dirty = true; if (!tip.className.includes('keep')) { tip.hidden = true; hoverTurn++; } }
    if (hoverAt && !moving) void showHover();
    if (place) void refreshNear(now);

    // a slow device draws an even sample while things move, and all of it when they rest
    if (moving) {
      slow = slow * 0.92 + (now - lastFrame > 0 ? now - lastFrame : 16) * 0.08;
      if (slow > 30 && renderer.share > 0.2) { renderer.share *= 0.8; slow = 20; }
    } else if (renderer.share < 1) { renderer.share = 1; dirty = true; }
    lastFrame = now;
    if (!dirty) return;
    dirty = false;
    if (printed) return;
    renderer.draw(cam, scene());
    drawMarks();
    if (moving) { frames.push(now); if (frames.length > 600) frames.shift(); }
  }
  function scene(): Scene {
    return {
      ma, taxon: taxon ? [taxon.id, taxon.end] : null, groups: legend?.mask ?? 0xffff,
      soft: 0.7 + Math.min(rate * 0.035, 2.5), trail: !!place && !poster,
    };
  }
  let printed = false;
  let relief: Relief | null = null, mapsMoved = true;
  const plateRows = new Float32Array(world.now.length * 3);
  let lastFrame = before;
  let opening = shared.t === undefined && !shared.taxon && shared.place === undefined && !poster;
  readout();
  void Promise.all(['400', '500'].map((w) => document.fonts.load(`${w} 13px "Alegreya Sans"`))).then(() => { layout(); place && reopen(); });

  function face(v?: Vec3) {
    if (!v) return;
    const [lat, lon] = toLatLon(v);
    cam.set(lon, lat * 0.85, cam.fitZoom);
    wake();
  }

  // ---- loading: today's Earth first, then the plates, then the finds ----------------------
  const land = fetchPacked(DATA + 'land.bin').then((b) => { renderer.setTodaysLand(new Uint8Array(b), info.land[0], info.land[1]); wake(); });
  requestAnimationFrame(frame);
  const ready = (async () => {
    const [rot, mesh, coast] = await Promise.all(['rotations.bin', 'mesh.bin', 'coast.bin'].map((f) => fetchPacked(DATA + f)));
    world.rotations = decodeRotations(rot, info.plates.length, info.maxMa);
    renderer.setLand(decodeShape(mesh, info.mesh[0], info.mesh[1], 3));
    renderer.setCoast(decodeShape(coast, info.coast[0], info.coast[1], 2));
    relief = new Relief(info.demAges, DATA + 'relief/', renderer);
    relief.onChange = () => { mapsMoved = true; };
    relief.onError = (e) => { console.error(e); partMissing(); };
    await relief.load(ma);
    shownMa = -1;
    wake();
  })();
  void land;

  const manifest = await data.call('init', DATA);
  world.manifest = manifest;
  world.groupOf = new Uint8Array(manifest.taxa);
  manifest.groups.forEach((g, i) => {
    g.ranges.forEach(([a, b]) => world.groupOf.fill(i, a, b + 1));
    colorList.set(rgb(COLORS[g.id]), i * 3);
  });
  legend = new Legend($('#legend'), manifest, manifest.groups.map((g) => COLORS[g.id]), ORDER.map((id) => manifest.groups.findIndex((g) => g.id === id)));
  legend.onChange = () => { timeline.setTotal(legend!.total()); remember(); wake(); };
  if (shared.groups !== undefined) legend.setMask(shared.groups);
  timeline.setTotal(legend.total());
  legend.update(ma);
  fillInfo($<HTMLDialogElement>('#info'), manifest);

  const firsts: number[] = [];
  manifest.chunks.reduce((s, c, i) => ((firsts[i] = s), s + c.finds), 0);
  renderer.reserveFinds(manifest.finds);
  const allIn = new Promise<void>((done) => {
    let n = 0;
    data.onChunk = (i, chunk, vertices) => {
      world.chunks[i] = chunk;
      renderer.addFinds(vertices, firsts[i]);
      wake();
      if (++n === manifest.chunks.length) done();
    };
  });
  data.onError = (e) => { console.error(e); partMissing(); };
  data.stream();
  await Promise.all([ready, shapes.load()]);

  if (shared.taxon || shared.place !== undefined) await follow(shared, true);
  else if (opening && !calm) {
    // The Atlantic closes: from today back to Pangaea.
    setTimeout(() => {
      if (!opening) return;
      sweep = { from: 0, to: 250, t: 0, ms: 11000 };
      cam.flyTo(12, 4, cam.fitZoom, 11000);
      wake();
    }, 900);
  } else opening = false;
  remember();
  await allIn;
  if (wanted) openTaxon(wanted);
  wanted = null;
  void data.call('warm');

  // For the smoke run and the poster script
  const setTime = (t: number) => { opening = false; sweep = null; goal = ma = t; cam.grab(); wake(); };
  async function makePoster(o: { ma: number; place?: string; taxon?: string; title?: string; zoom?: number; lat?: number; lon?: number }) {
    document.body.classList.add('poster');
    renderer.boost = 1.6;
    if (!relief) throw new Error('No ground to draw');
    while (!world.manifest || world.chunks.filter(Boolean).length < world.manifest.chunks.length) await new Promise((r) => setTimeout(r, 50));
    const town = o.place ? (await data.call('search', o.place)).places[0] : null;
    if (o.place && !town) throw new Error(`No town called ${o.place}`);
    const t = o.taxon ? await data.call('taxon', o.taxon) : null;
    if (o.taxon && !t) throw new Error(`No taxon called ${o.taxon}`);
    if (town) await openPlace(town, false);
    if (t) { taxon = t; }
    setTime(o.ma);
    world.setTime(o.ma);
    relief.seek(o.ma);
    await relief.settled();
    const at = town ? world.place(fromLatLon(town.lat, town.lon), town.plate) : t ? world.centre([t.id, t.end])?.at : undefined;
    face(o.lat !== undefined ? fromLatLon(o.lat, o.lon ?? 0) : at ?? fromLatLon(4, 12));
    // a taxon fills the sheet with the ground it lived on
    cam.set(cam.lon, cam.lat, cam.fitZoom - (o.zoom ?? (t ? 1.05 : 0)));
    shownMa = -1;
    let subject: Subject = { kind: 'earth', finds: legend!.total() };
    if (town) subject = { kind: 'town', name: town.name, lat: track(world.rotations!, town.plate, fromLatLon(town.lat, town.lon), 540).lat };
    else if (t) {
      const { count, old, young, most } = world.histogram([t.id, t.end]);
      renderer.grey = 0.09;
      subject = { kind: 'taxon', name: t.name, italic: isItalic(t.rank), count, all: [old, young], most, shape: shapes.own(t) };
    }
    document.body.append(posterSheet({ ma: o.ma, title: o.title, subject }));
    layout();
    // draw the last state of the plates, then the sheet at its real size
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    printed = true;
    cam.basis();
    drawMarks();
    const print = Object.assign(document.createElement('canvas'), { id: 'print', width: Math.round(innerWidth * devicePixelRatio), height: Math.round(innerHeight * devicePixelRatio) });
    renderer.print(print.getContext('2d', { willReadFrequently: true })!, devicePixelRatio, cam, scene());
    canvas.replaceWith(print);
  }
  Object.assign(window, { oldground: { world, cam, renderer, frames, setTime, makePoster, get ma() { return ma; }, setPlaying } });
  document.documentElement.dataset.ready = 'true';
}

main().catch((e) => {
  console.error(e);
  document.body.append(Object.assign(document.createElement('p'), { className: 'failed', textContent: whyNotStarted(e) }));
});
