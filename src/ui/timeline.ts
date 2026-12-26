import { clamp } from '../core/math';
import { ages, epochs, extinctions, intervalAt, periods, type Interval } from '../data/timescale';

const MAX = 540;
/** The usual map symbols, where a first letter would be shared. */
const SHORT: Record<string, string> = { Cambrian: 'Cm', Cretaceous: 'K', Paleogene: 'Pg', Triassic: 'Tr' };

/** The strip along the bottom: periods, stages, finds per million years, and the playhead. */
export class Timeline {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private pad = 0;
  private total: Float64Array = new Float64Array(MAX);
  private chosen: Float64Array | null = null;
  private span: [number, number] | null = null;
  private back = document.createElement('canvas');
  private dirty = true;
  private hover: number | null = null;
  private ma = 0;
  onScrub: (ma: number, start: boolean) => void = () => {};
  onRelease: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private tip: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    let held = false;
    const at = (e: PointerEvent) => this.toMa(e.clientX - canvas.getBoundingClientRect().left);
    canvas.addEventListener('pointerdown', (e) => {
      held = true;
      canvas.setPointerCapture(e.pointerId);
      this.onScrub(at(e), true);
      this.tip.hidden = true;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (held) this.onScrub(at(e), false);
      else if (e.pointerType === 'mouse') this.point(e);
    });
    const up = () => { if (held) { held = false; this.onRelease(); } };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.tip.hidden = true; this.draw(this.ma); });
  }

  private get bands() {
    const period = this.w < 600 ? 20 : 22, stage = 7;
    return { period, stage, hist: this.h - period - stage };
  }
  private x(ma: number) { return this.pad + (1 - ma / MAX) * (this.w - 2 * this.pad); }
  private toMa(x: number) { return clamp((1 - (x - this.pad) / (this.w - 2 * this.pad)) * MAX, 0, MAX); }

  resize(w: number, h: number, dpr: number) {
    this.w = w; this.h = h; this.pad = w < 600 ? 14 : 24;
    for (const c of [this.canvas, this.back]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.back.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
    this.draw(this.ma);
  }

  setTotal(h: Float64Array) { this.total = h; this.dirty = true; this.draw(this.ma); }
  /** Finds per million years of the chosen taxon, on its own scale, and the span it is known from. */
  setChosen(h: Float64Array | null, span: [number, number] | null) {
    this.chosen = h; this.span = span; this.dirty = true; this.draw(this.ma);
  }

  private bars(c: CanvasRenderingContext2D, h: Float64Array, height: number, base: number, style: string) {
    let max = 0;
    // The last five million years hold so many finds that they would flatten the rest: they run off the top.
    for (let i = 5; i < MAX; i++) if (h[i] > max) max = h[i];
    if (!max) for (const v of h) if (v > max) max = v;
    if (!max) return;
    c.fillStyle = style;
    c.beginPath();
    c.moveTo(this.x(0), base);
    for (let i = 0; i < MAX; i++) {
      // square root, so that quiet times are still visible beside the crowded ones
      const y = base - Math.min(1, Math.sqrt(h[i] / max)) * height;
      c.lineTo(this.x(i), y);
      c.lineTo(this.x(i + 1), y);
    }
    c.lineTo(this.x(MAX), base);
    c.fill();
  }

  private band(c: CanvasRenderingContext2D, list: Interval[], y: number, h: number, label: boolean) {
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.font = '500 13px "Alegreya Sans", sans-serif';
    for (const i of list) {
      if (i.to >= MAX) continue;
      const a = this.x(Math.min(i.from, MAX)), b = this.x(i.to);
      c.fillStyle = i.color;
      c.fillRect(a, y, Math.max(b - a - 0.75, 0.75), h);
      if (!label) continue;
      let text = i.name;
      if (text === 'Quaternary') { // too narrow for a letter, which goes in the margin beside it
        c.fillStyle = i.color;
        c.textAlign = 'left';
        c.fillText('Q', b + 3, y + h / 2 + 0.5);
        c.textAlign = 'center';
        continue;
      }
      if (c.measureText(text).width > b - a - 5) text = SHORT[text] ?? text.slice(0, 1);
      if (c.measureText(text).width > b - a - 2) continue;
      c.fillStyle = luminance(i.color) > 0.32 ? 'rgba(0,0,0,.82)' : 'rgba(255,255,255,.95)';
      c.fillText(text, (a + b) / 2, y + h / 2 + 0.5);
    }
  }

  private paint() {
    const c = this.back.getContext('2d')!;
    const { period, stage, hist } = this.bands;
    c.clearRect(0, 0, this.w, this.h);
    this.bars(c, this.total, hist - 12, hist, this.chosen ? 'rgba(200,206,212,.16)' : 'rgba(200,206,212,.34)');
    if (this.chosen) this.bars(c, this.chosen, hist - 12, hist, 'rgba(255,250,240,.88)');
    this.band(c, epochs, hist, stage, false); // the Pridoli has no stages of its own
    this.band(c, ages, hist, stage, false);
    this.band(c, periods, hist + stage, period, true);
    c.fillStyle = 'rgba(235,238,240,.75)';
    for (const e of extinctions) {
      const x = this.x(e.ma);
      c.beginPath();
      c.moveTo(x - 3.5, 0);
      c.lineTo(x + 3.5, 0);
      c.lineTo(x, 7);
      c.fill();
      c.globalAlpha = 0.4;
      c.fillRect(x - 0.5, 0, 1, hist);
      c.globalAlpha = 1;
    }
    if (this.span) {
      const a = this.x(Math.min(this.span[0], MAX)), b = this.x(this.span[1]);
      c.fillStyle = 'rgba(255,250,240,.95)';
      c.fillRect(a, hist - 1.5, Math.max(b - a, 1.5), 1.5);
    }
    this.dirty = false;
  }

  draw(ma: number) {
    this.ma = ma;
    if (!this.w) return;
    if (this.dirty) this.paint();
    const c = this.ctx;
    c.clearRect(0, 0, this.w, this.h);
    c.drawImage(this.back, 0, 0, this.w, this.h);
    if (this.hover !== null) {
      c.fillStyle = 'rgba(255,255,255,.3)';
      c.fillRect(this.x(this.hover) - 0.5, 0, 1, this.h);
    }
    const x = this.x(ma);
    c.fillStyle = 'rgba(5,6,8,.55)';
    c.fillRect(x - 2, 0, 4, this.h);
    c.fillStyle = '#fff';
    c.fillRect(x - 1, 0, 2, this.h);
    c.beginPath();
    c.arc(x, 6, 5.5, 0, Math.PI * 2);
    c.fill();
  }

  private point(e: PointerEvent) {
    const box = this.canvas.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    const ma = this.toMa(x);
    this.hover = ma;
    const near = extinctions.find((k) => Math.abs(this.x(k.ma) - x) < 6);
    const { hist, stage } = this.bands;
    const p = intervalAt(periods, ma)?.name ?? '', a = intervalAt(ages, ma)?.name;
    const text = near && y < hist ? near.name : y < hist + stage && a ? `${a}, ${p}` : p;
    const n = Math.round(near && y < hist ? near.ma : ma);
    this.tip.textContent = `${text}, ${n || 'less than a'} million years ago`;
    this.tip.hidden = false;
    const half = this.tip.offsetWidth / 2;
    this.tip.style.left = clamp(e.clientX, half + 8, innerWidth - half - 8) + 'px';
    this.tip.style.top = box.top - 8 + 'px';
    this.draw(this.ma);
  }
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
