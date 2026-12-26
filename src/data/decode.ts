/** Readers for the packed files that the pipeline writes. */
import { DataError } from '../failure';

/** Files carry their own gzip, so any static host serves them small. A host may also unpack them. */
export async function unpack(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function fetchPacked(url: string): Promise<ArrayBuffer> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength) throw new Error('empty');
    return await unpack(buffer);
  } catch (e) { throw new DataError(`${url}: ${(e as Error).message}`); }
}

export async function fetchJson<T>(url: string): Promise<T> {
  const text = new TextDecoder().decode(await fetchPacked(url));
  try { return JSON.parse(text) as T; } catch (e) { throw new DataError(`${url}: ${(e as Error).message}`); }
}

/** Undo the byte-plane split: all low bytes first, then the next bytes, and so on. */
export function unshuffle(src: Uint8Array, itemSize: 2 | 3 | 4, count: number): Uint32Array {
  const out = new Uint32Array(count);
  for (let b = 0; b < itemSize; b++) {
    const plane = b * count, shift = b * 8;
    for (let i = 0; i < count; i++) out[i] |= src[plane + i] << shift;
  }
  return out;
}

export function unshuffleI16(src: Uint8Array, count: number): Int16Array {
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) out[i] = src[i] | (src[count + i] << 8);
  return out;
}

/** Running sum in place, wrapping at 32 bits. */
export function undelta(a: Uint32Array): Uint32Array {
  let s = 0;
  for (let i = 0; i < a.length; i++) a[i] = s = (s + a[i]) >>> 0;
  return a;
}

export const unzigzag = (n: number) => (n >>> 1) ^ -(n & 1);

/** The rotation table: [plate][Ma][x y z w]. Stored as 16-bit steps along time, one component at a time. */
export function decodeRotations(buffer: ArrayBuffer, plates: number, maxMa: number): Float32Array {
  const steps = maxMa + 1;
  const n = plates * steps * 4;
  const d = unshuffleI16(new Uint8Array(buffer), n);
  const out = new Float32Array(n);
  for (let c = 0; c < 4; c++)
    for (let p = 0; p < plates; p++) {
      let s = 0;
      for (let t = 0; t < steps; t++) {
        s = ((s + d[(c * plates + p) * steps + t]) << 16) >> 16;
        out[(p * steps + t) * 4 + c] = s / 32767;
      }
    }
  return out;
}

export interface Shape {
  /** Unit vectors as normalised 16-bit integers, four per vertex: x, y, z and the plate's index. */
  position: Int16Array;
  /** The age the model gives each vertex's ground, in millions of years. */
  begin: Uint16Array;
  index: Uint32Array;
}

export function decodeShape(buffer: ArrayBuffer, verts: number, primitives: number, corners: 2 | 3): Shape {
  const bytes = new Uint8Array(buffer);
  const xyz = unshuffleI16(bytes, verts * 3);
  const plate = new Uint16Array(buffer.slice(verts * 6, verts * 8));
  const begin = new Uint16Array(buffer.slice(verts * 8, verts * 10));
  const index = unshuffle(bytes.subarray(verts * 10), 4, primitives * corners);
  const position = new Int16Array(verts * 4);
  for (let i = 0; i < verts; i++) {
    position[i * 4] = xyz[i];
    position[i * 4 + 1] = xyz[verts + i];
    position[i * 4 + 2] = xyz[verts * 2 + i];
    position[i * 4 + 3] = plate[i];
  }
  return { position, begin, index };
}
