/** One colour per group, in the pipeline's order of groups. */
export const COLORS: Record<string, string> = {
  other: '#a9adb3',
  micro: '#8fb7c9',
  plants: '#7fcf6b',
  corals: '#ff8f7a',
  brachiopods: '#c9a27a',
  molluscs: '#6aa7ff',
  arthropods: '#c58bff',
  fishes: '#3fd6c6',
  reptiles: '#ff5d3a',
  mammals: '#ffd24a',
};
/** The legend's order: roughly from the simplest bodies to ours, and the leftovers last. */
export const ORDER = ['micro', 'plants', 'corals', 'brachiopods', 'molluscs', 'arthropods', 'fishes', 'reptiles', 'mammals', 'other'];

export function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 1.6) as [number, number, number];
}
