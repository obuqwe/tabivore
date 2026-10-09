/** How much of each shelf entry is shown. No browser APIs here, so it can be unit-tested as it is. */

export const SHELF_DENSITIES = ['compact', 'standard', 'detailed'] as const;

export type ShelfDensity = (typeof SHELF_DENSITIES)[number];

/** Anything that is not one of the three sizes (a hand-edited file, an old version) reads as 'standard'. */
export function cleanDensity(value: unknown): ShelfDensity {
  return (SHELF_DENSITIES as readonly unknown[]).includes(value) ? (value as ShelfDensity) : 'standard';
}
