import { DataError } from '../failure';
import type { Renderer } from './renderer';

/**
 * The elevation maps. All are fetched, the nearest in time first, and kept packed.
 * The renderer holds a few of them unpacked around the current moment.
 */
export class Relief {
  private packed: (Blob | undefined)[] = [];
  private busy = new Set<number>();
  private ready: number[] = []; // unpacked, most recently used last
  private lost = new Set<number>();
  private at = 0;
  onChange = () => {};
  onError: (e: Error) => void = () => {};

  constructor(private ages: number[], private base: string, private renderer: Renderer) {}

  /** Fetch every map, six at a time. Resolves when the two around the current moment can be drawn, fails when one of them is missing. */
  load(ma: number): Promise<void> {
    this.seek(ma);
    const left = new Set(this.ages.keys());
    const next = async (): Promise<void> => {
      if (!left.size) return;
      let k = -1;
      for (const i of left) if (k < 0 || Math.abs(i - this.at) < Math.abs(k - this.at)) k = i;
      left.delete(k);
      try {
        const res = await fetch(`${this.base}${this.ages[k]}.avif`);
        if (!res.ok) throw new Error(String(res.status));
        this.packed[k] = await res.blob();
        this.seek(this.now);
      } catch (e) { this.lose(k, e as Error); }
      return next();
    };
    for (let i = 0; i < 6; i++) void next();
    return this.settled();
  }

  private now = 0;
  private waiting: { done: () => void; no: (e: Error) => void }[] = [];
  settled(): Promise<void> {
    return new Promise((done, no) => { this.waiting.push({ done, no }); this.answer(); });
  }
  private answer() {
    if (!this.waiting.length) return;
    const gone = [this.at, this.at + 1].find((i) => this.lost.has(i));
    if (gone !== undefined) for (const w of this.waiting.splice(0)) w.no(new DataError(`relief ${this.ages[gone]}`));
    else if (this.exact()) for (const w of this.waiting.splice(0)) w.done();
  }
  /** A map that did not arrive, or not whole. The nearest others are drawn in its place. */
  private lose(i: number, e: Error) {
    this.lost.add(i);
    this.answer();
    this.onError(new DataError(`${this.base}${this.ages[i]}.avif: ${e.message}`));
  }
  private exact() { return this.ready.includes(this.at) && this.ready.includes(this.at + 1); }

  /** Unpack what this moment needs and the maps next to it. */
  seek(ma: number) {
    this.now = ma;
    let k = 0;
    while (k < this.ages.length - 2 && this.ages[k + 1] <= ma) k++;
    this.at = k;
    for (const i of [k, k + 1, k + 2, k - 1]) if (this.packed[i] && !this.lost.has(i) && !this.busy.has(i) && !this.ready.includes(i)) void this.unpack(i);
    this.answer();
  }

  private async unpack(i: number) {
    if (this.busy.size >= 4) return;
    this.busy.add(i);
    let image: ImageBitmap;
    try {
      image = await createImageBitmap(this.packed[i]!, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    } catch (e) {
      this.busy.delete(i);
      return this.lose(i, e as Error);
    }
    this.renderer.setMap(i, image);
    image.close();
    this.busy.delete(i);
    this.ready.push(i);
    if (this.ready.length > 14) {
      const far = this.ready.reduce((a, b) => (Math.abs(b - this.at) > Math.abs(a - this.at) ? b : a));
      this.ready.splice(this.ready.indexOf(far), 1);
      this.renderer.dropMap(far);
    }
    this.seek(this.now);
    this.onChange();
  }

  /** The two maps to draw with: those around the moment, or the closest that have arrived. */
  pair(): { a: number; b: number; mix: number; ageA: number; ageB: number } | null {
    if (!this.ready.length) return null;
    const before = this.ready.filter((i) => i <= this.at), after = this.ready.filter((i) => i > this.at);
    const a = before.length ? Math.max(...before) : Math.min(...after);
    const b = after.length ? Math.min(...after) : a;
    const ageA = this.ages[a], ageB = this.ages[b];
    return { a, b, ageA, ageB, mix: ageB > ageA ? Math.min(Math.max((this.now - ageA) / (ageB - ageA), 0), 1) : 0 };
  }
}
