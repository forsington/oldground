type Child = Node | string | null | undefined | false;

/** A small element builder. Text goes in as text, so record contents can never become markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {}, ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const { data, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (data) Object.assign(e.dataset, data);
  e.append(...kids.filter((k): k is Node | string => !!k));
  return e;
}

export const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector(q) as T;

export function canvas2d(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, sharpest = 3): HTMLCanvasElement {
  const dpr = Math.min(devicePixelRatio || 1, sharpest);
  const c = el('canvas', { width: Math.round(w * dpr), height: Math.round(h * dpr) });
  c.style.width = w + 'px';
  c.style.height = h + 'px';
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  draw(ctx);
  return c;
}

export const num = (n: number) => n.toLocaleString('en-US');

/** Genus and species names are set in italics by convention. */
export const isItalic = (rank: string) => /^(sub)?(genus|species)$/.test(rank) || rank === 'name as written';
