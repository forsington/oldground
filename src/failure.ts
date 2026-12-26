/** What the page says when something it needs is missing. The error itself goes to the console. */

/** A file did not arrive, or not whole. */
export class DataError extends Error {}
export class NoWebGL extends Error {}

/** When the globe cannot be drawn. */
export function whyNotStarted(e: unknown): string {
  if (e instanceof DataError) return 'The data could not be loaded. Reload the page to try again.';
  if (e instanceof NoWebGL) return 'The globe needs WebGL2. Try another browser.';
  return 'The globe could not be drawn.';
}

/** When it has started, and a later file is missing. */
export const PART_MISSING = 'Part of the data could not be loaded. Reload the page to try again.';
