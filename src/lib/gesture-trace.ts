/** What the swipe did and why, kept as a short trail for bug reports. Pure helpers; storage is in gesture-log.ts. */

export const GESTURE_EVENTS = [
  'opened-by-link', // detail: yes | no
  'left-to-browser', // the tab has history: the browser's own back gesture is left alone; detail: history numbers
  'triggered', // the swipe went past the threshold
  'cancelled', // let go early; detail: how far it got
  'closed', // the tab was closed and the one it came from is shown
  'no-target', // nowhere to return to, so nothing was closed
] as const;

export type GestureEvent = (typeof GESTURE_EVENTS)[number];

export interface GestureEntry {
  /** When it last happened (ms since epoch). */
  at: number;
  event: GestureEvent;
  detail?: string;
  /** How many times in a row. */
  count: number;
}

export const MAX_GESTURE_ENTRIES = 30;

export const isGestureEvent = (value: unknown): value is GestureEvent =>
  typeof value === 'string' && (GESTURE_EVENTS as readonly string[]).includes(value);

/** A short plain note: letters, digits and a few signs, so no address or title can slip in. */
export function cleanDetail(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  const text = value.slice(0, 60);
  return /^[\w .,=%:<>+/-]*$/.test(text) && !/[a-z]+:\/\//i.test(text) ? text : undefined;
}

/** Add an entry; the same event twice in a row only counts up (and keeps the latest detail). */
export function addGestureEntry(
  list: GestureEntry[],
  event: GestureEvent,
  detail: string | undefined,
  now: number,
): GestureEntry[] {
  const last = list[list.length - 1];
  if (last && last.event === event) {
    const { detail: _old, ...rest } = last;
    return [...list.slice(0, -1), { ...rest, ...(detail ? { detail } : {}), at: now, count: last.count + 1 }];
  }
  return [...list, { at: now, event, ...(detail ? { detail } : {}), count: 1 }].slice(-MAX_GESTURE_ENTRIES);
}
