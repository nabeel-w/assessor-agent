/**
 * List windowing for the review screen: only the rows that fit are rendered, so 1,500 controls
 * cost no more to draw than a screenful (P5-T5).
 */

/** The rows shown: `top` to `end`, end exclusive. */
export interface ListWindow {
  readonly top: number;
  readonly end: number;
}

/** A number kept within `min` and `max`; `max` below `min` gives `min`. */
export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max));

/**
 * The window of `height` rows over `total` that keeps `cursor` visible, moving `top` only as far
 * as it must, so the list scrolls a row at a time rather than jumping.
 */
export function listWindow(total: number, cursor: number, height: number, top: number): ListWindow {
  const rows = Math.max(1, height);
  const maxTop = Math.max(0, total - rows);
  let next = clamp(top, 0, maxTop);
  if (cursor < next) next = cursor;
  if (cursor >= next + rows) next = cursor - rows + 1;
  next = clamp(next, 0, maxTop);
  return { top: next, end: Math.min(total, next + rows) };
}
