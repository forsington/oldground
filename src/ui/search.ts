import type { PlaceInfo, TaxonInfo } from '../data/search';
import { el, isItalic, num } from './dom';

type Row = { taxon: TaxonInfo } | { place: PlaceInfo };

export class SearchBox {
  private input: HTMLInputElement;
  private list: HTMLElement;
  private rows: Row[] = [];
  private at = 0;
  private turn = 0;
  private note: HTMLElement;
  onWarm: () => void = () => {};
  onQuery: (q: string) => Promise<{ taxa: TaxonInfo[]; places: PlaceInfo[] }> = async () => ({ taxa: [], places: [] });
  onTaxon: (t: TaxonInfo) => void = () => {};
  onPlace: (p: PlaceInfo) => void = () => {};

  constructor(root: HTMLElement) {
    this.input = root.querySelector('input')!;
    this.list = root.querySelector('ul')!;
    this.note = root.querySelector('#nothing')!;
    this.input.addEventListener('focus', () => { this.onWarm(); if (this.rows.length) this.open(true); });
    this.input.addEventListener('input', () => void this.run());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.mark(this.at + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter') this.choose(this.at);
      else if (e.key === 'Escape') { this.input.value = ''; this.close(); this.input.blur(); }
      e.stopPropagation();
    });
    document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target as Node)) { this.open(false); this.say(''); } });
  }
  /** A few words under the box, when there is nothing to list. */
  say(text: string) { this.note.textContent = text; this.note.hidden = !text; }
  private open(on: boolean) {
    this.list.hidden = !on;
    this.input.setAttribute('aria-expanded', String(on));
    if (!on) this.input.removeAttribute('aria-activedescendant');
  }
  focus() { this.input.focus(); this.input.select(); }

  private async run() {
    const q = this.input.value, turn = ++this.turn;
    if (q.trim().length < 2) return this.close();
    const { taxa, places } = await this.onQuery(q);
    if (turn !== this.turn) return;
    const t: Row[] = taxa.map((taxon) => ({ taxon })), p: Row[] = places.map((place) => ({ place }));
    // a place typed in full goes above taxa that merely begin alike
    const placeFirst = places[0]?.whole && !taxa[0]?.whole;
    this.rows = placeFirst ? [...p.slice(0, 3), ...t.slice(0, 6)] : [...t.slice(0, 6), ...p.slice(0, 4)];
    this.at = 0;
    this.render();
    this.say(this.rows.length ? '' : 'No fossil or town by that name');
  }
  private render() {
    this.open(!!this.rows.length);
    this.list.replaceChildren(...this.rows.map((r, i) => {
      const li = 'taxon' in r
        ? el('li', {}, el('span', { className: isItalic(r.taxon.rank) ? 'it' : '' }, r.taxon.name),
            el('small', {}, r.taxon.via ? `was ${r.taxon.via}` : r.taxon.common || (isItalic(r.taxon.rank) ? r.taxon.parents.find((p) => p.rank === 'family')?.name ?? '' : r.taxon.rank === 'unranked clade' ? 'clade' : r.taxon.rank)),
            el('em', {}, num(r.taxon.finds)))
        : el('li', { className: 'place' }, el('span', {}, r.place.name),
            el('small', {}, [r.place.via, r.place.region !== r.place.name && r.place.region, r.place.country].filter(Boolean).join(', ')));
      li.setAttribute('role', 'option');
      li.id = `result-${i}`;
      li.onpointerdown = (e) => { e.preventDefault(); this.choose(i); };
      li.onpointermove = () => { if (this.at !== i) this.mark(i); };
      return li;
    }));
    this.mark(0);
  }
  private mark(i: number) {
    const n = this.rows.length;
    if (!n) return;
    this.at = (i + n) % n;
    [...this.list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === this.at)));
    this.input.setAttribute('aria-activedescendant', `result-${this.at}`);
  }
  private choose(i: number) {
    const r = this.rows[i];
    if (!r) return;
    this.input.value = '';
    this.input.blur();
    this.close();
    if ('taxon' in r) this.onTaxon(r.taxon);
    else this.onPlace(r.place);
  }
  private close() { this.turn++; this.rows = []; this.open(false); this.say(''); this.list.replaceChildren(); }
}
