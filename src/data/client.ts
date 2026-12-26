import { DataError } from '../failure';
import type { Chunk } from './finds';
import type { Calls } from './worker';

type Result<K extends keyof Calls> = Awaited<ReturnType<Calls[K]>>;

/** The main thread's side of the worker. */
export class DataClient {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  private next = 1;
  onChunk: (i: number, chunk: Chunk, vertices: ArrayBuffer) => void = () => {};
  onError: (e: Error) => void = () => {};

  constructor() {
    this.worker.onmessage = (e) => {
      const d = e.data;
      if (d.chunk !== undefined) return this.onChunk(d.chunk, d.data, d.vertices);
      const w = this.waiting.get(d.id);
      this.waiting.delete(d.id);
      if (d.error) {
        const e = d.missing ? new DataError(d.error) : new Error(d.error);
        return w ? w.no(e) : this.onError(e);
      }
      w?.ok(d.result as never);
    };
    // the worker's own file did not arrive
    this.worker.onerror = () => {
      for (const w of this.waiting.values()) w.no(new DataError('worker'));
      this.waiting.clear();
    };
  }
  call<K extends keyof Calls>(call: K, ...args: Parameters<Calls[K]>): Promise<Result<K>> {
    const id = this.next++;
    this.worker.postMessage({ id, call, args });
    return new Promise((ok, no) => this.waiting.set(id, { ok: ok as (v: never) => void, no }));
  }
  stream() { this.worker.postMessage({ id: 0, call: 'stream', args: [] }); }
}
