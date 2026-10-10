/** Pure parts of the undo bar (undo.svelte.ts keeps the reactive state): the list of offers and the timer rule. */

/** How many removals can wait for their turn to be undone. */
export const UNDO_MAX = 5;

/** The newest offer goes last; when there are more than `max` the oldest is forgotten. */
export const pushOffer = <T>(list: T[], offer: T, max: number = UNDO_MAX): T[] => [...list, offer].slice(-max);

export const withoutOffer = <T extends { id: number }>(list: T[], id: number): T[] => list.filter((offer) => offer.id !== id);

/**
 * An undo may report that it could not apply (the data changed meanwhile) by returning false; no
 * result (undefined) counts as applied.
 */
export const wasApplied = (result: unknown): boolean => result !== false;

/** The offers go away by themselves only when neither the pointer nor the keyboard focus is on the bar (WCAG 2.2.1). */
export const shouldArm = (state: { hover: boolean; focus: boolean }, offers: number): boolean => offers > 0 && !state.hover && !state.focus;
