import { announce } from './announce.svelte';
import { t } from './t';

/** How long the "Undo" offer stays, in milliseconds. */
export const UNDO_MS = 8000;

export interface UndoOffer {
  id: number;
  message: string;
  /** Puts back what was removed; may fail (for example, when the storage is full) and then throws. */
  undo: () => Promise<void> | void;
}

let current = $state<UndoOffer | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let counter = 0;
let notice = $state('');
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/** The offer on screen, or null when there is none. */
export const undoOffer = {
  get value(): UndoOffer | null {
    return current;
  },
};

/** A failure to report next to the offers (a removal or an undo that could not be saved). */
export const failure = {
  get value(): string {
    return notice;
  },
};

export function notifyFailure(text: string): void {
  notice = text;
  announce(text);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice = ''), UNDO_MS);
}

function arm(): void {
  clearTimeout(timer);
  timer = setTimeout(dismissUndo, UNDO_MS);
}

/**
 * Show "message · Undo" for a few seconds. One offer at a time: a newer removal replaces the older
 * one, which can then no longer be undone.
 */
export function offerUndo(message: string, undo: UndoOffer['undo']): void {
  current = { id: ++counter, message, undo };
  arm();
}

export function dismissUndo(): void {
  clearTimeout(timer);
  current = null;
}

/** Keep the offer while the pointer or the keyboard focus is on it. */
export const holdUndo = (): void => clearTimeout(timer);
export const releaseUndo = (): void => {
  if (current) arm();
};

/**
 * Run the undo of the offer on screen. Returns an error text when it failed, so the host can show it;
 * the offer goes away either way.
 */
export async function runUndo(describe: (error: unknown) => string): Promise<string | undefined> {
  const offer = current;
  dismissUndo();
  if (!offer) return undefined;
  try {
    await offer.undo();
  } catch (e) {
    const text = describe(e);
    notifyFailure(text);
    return text;
  }
  announce(t('undo.restored'));
  return undefined;
}
