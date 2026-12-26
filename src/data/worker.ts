/** Fetches, unpacks and searches off the main thread, so that the globe never waits. */
import { DataError } from '../failure';
import { fetchJson, fetchPacked, unshuffle } from './decode';
import { decodeChunk, decodeDetails, groupOfTaxon, packVertices, type FindsManifest } from './finds';
import { Names, Places, type PlaceTable } from './search';

let base = '';
let manifest: FindsManifest;
let names: Promise<Names> | null = null;
let places: Promise<Places> | null = null;

const url = (f: string) => base + f;

function loadNames(): Promise<Names> {
  return (names ??= (async () => {
    const [text, bin, extra] = await Promise.all([
      fetchPacked(url('names.txt.bin')),
      fetchPacked(url('taxa.bin')),
      fetchJson<{ common: Record<string, string>; synonyms: [string, number][]; ranks: string[] }>(url('taxa.json.bin')),
    ]);
    const n = manifest.taxa, b = new Uint8Array(bin);
    return new Names(
      new TextDecoder().decode(text),
      unshuffle(b, 3, n), // extra taxa below each one
      unshuffle(b.subarray(n * 3), 3, n), // finds named at exactly this taxon
      b.slice(n * 6, n * 7), // rank
      extra,
    );
  })().catch((e) => { names = null; throw e; })); // the next search asks again
}

const loadPlaces = () =>
  (places ??= fetchJson<PlaceTable>(url('places.json.bin')).then((t) => new Places(t)).catch((e) => { places = null; throw e; }));

const calls = {
  async init(b: string) {
    base = b;
    manifest = await fetchJson<FindsManifest>(url('finds.json.bin'));
    return manifest;
  },
  async warm() {
    await Promise.all([loadNames(), loadPlaces()]);
  },
  async search(q: string) {
    const [n, p] = await Promise.all([loadNames(), loadPlaces()]);
    return { taxa: n.search(q, 8), places: p.search(q, 5) };
  },
  async taxon(key: number | string) {
    const n = await loadNames();
    const id = typeof key === 'number' ? key : n.exact(key);
    return id < 0 ? null : n.describe(id);
  },
  /** What a list of finds holds: genera, or what is known of each find, with the most common first. */
  async tally(ids: number[]) {
    return (await loadNames()).tally(ids);
  },
  async place(id: number) {
    return (await loadPlaces()).byId(id);
  },
  async details(chunk: number) {
    return decodeDetails(await fetchPacked(url(`detail-${chunk}.bin`)), manifest.chunks[chunk]);
  },
  async reference(no: number) {
    const shard = await fetchJson<Record<string, [string, string]>>(url(`refs/${Math.floor(no / 1000)}.json.bin`));
    return shard[no] ?? null;
  },
};
export type Calls = typeof calls;

async function stream() {
  const groups = groupOfTaxon(manifest);
  for (let i = 0; i < manifest.chunks.length; i++) {
    const chunk = decodeChunk(await fetchPacked(url(`finds-${i}.bin`)), manifest.chunks[i]);
    const vertices = packVertices(chunk, manifest.ages, groups);
    postMessage({ chunk: i, data: chunk, vertices }, {
      transfer: [vertices, chunk.sitePos.buffer, chunk.sitePlate.buffer, chunk.siteColl.buffer,
        chunk.collFind.buffer, chunk.collAge.buffer, chunk.taxon.buffer],
    });
  }
}

onmessage = async (e: MessageEvent<{ id: number; call: keyof Calls | 'stream'; args: unknown[] }>) => {
  const { id, call, args } = e.data;
  try {
    if (call === 'stream') return void (await stream());
    const result = await (calls[call] as (...a: unknown[]) => Promise<unknown>)(...args);
    postMessage({ id, result });
  } catch (err) {
    postMessage({ id, error: String(err), missing: err instanceof DataError });
  }
};
