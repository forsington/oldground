import type { FindsManifest } from '../data/finds';
import { clamp } from '../core/math';
import { el } from './dom';

/** The groups, each with a bar for its share of the finds of the moment. A click isolates one. */
export class Legend {
  private bars: HTMLElement[] = [];
  private items: HTMLElement[] = [];
  private order: number[];
  /** One bit per group. */
  mask = 0xffff;
  onChange: () => void = () => {};

  constructor(root: HTMLElement, private m: FindsManifest, colors: string[], order: number[]) {
    this.order = order;
    for (const g of order) {
      const bar = el('i');
      bar.style.background = colors[g];
      const dot = el('span', { className: 'dot' });
      dot.style.background = colors[g];
      const button = el('button', { type: 'button' }, m.groups[g].name, dot, el('b', {}, bar));
      button.setAttribute('aria-pressed', 'true');
      button.onclick = () => this.isolate(g);
      const tell = () => { button.title = `${Math.round(this.share(g) * 100)}% of the finds of this time`; };
      button.addEventListener('pointerenter', tell);
      button.addEventListener('focus', tell);
      const li = el('li', {}, button);
      this.bars.push(bar);
      this.items.push(li);
      root.append(li);
    }
  }

  isolate(g: number) {
    this.setMask(this.mask === 1 << g ? 0xffff : 1 << g);
  }
  setMask(mask: number) {
    this.mask = mask;
    this.items.forEach((li, i) => {
      const on = ((mask >> this.order[i]) & 1) === 1;
      li.classList.toggle('off', !on);
      li.firstElementChild!.setAttribute('aria-pressed', String(on));
    });
    this.onChange();
  }

  private at = 0;
  private share(g: number) {
    let total = 0;
    for (const k of this.order) total += this.m.histogram[k][this.at];
    return total ? this.m.histogram[g][this.at] / total : 0;
  }
  update(ma: number) {
    this.at = clamp(Math.floor(ma), 0, 539);
    this.order.forEach((g, k) => { this.bars[k].style.transform = `scaleX(${this.share(g).toFixed(4)})`; });
  }

  /** Finds per million years of the groups that are on. */
  total(): Float64Array {
    const h = new Float64Array(540);
    for (const g of this.order) if ((this.mask >> g) & 1) for (let i = 0; i < 540; i++) h[i] += this.m.histogram[g][i];
    return h;
  }
}
