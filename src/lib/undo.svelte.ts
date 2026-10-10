import { announce } from './announce.svelte';
import { logError } from './error-log';
import { describeSaveError } from './shelf';
import { t } from './t';
import { pushOffer, shouldArm, wasApplied, withoutOffer } from './undo-stack';

/** How long the "Undo" offers stay, in milliseconds. */
export const UNDO_MS = 8000;

export interface UndoOffer {
  id: number;
  message: string;
  /**
   * Puts back what was removed; may fail (for example, when the storage is full) and then throws. It may
   * return false when the data changed so that it could not be applied (nothing was written).
   */
  undo: () => Promise<boolean | void> | boolean | void;
  /** The last try failed: the button says "Retry". */
  failed?: boolean;
}

/** The offers, the newest last: "Undo" takes the newest, then the one before it, and so on. */
let offers = $state<UndoOffer[]>([]);
let timer: ReturnType<typeof setTimeout> | undefined;
let counter = 0;
let notice = $state('');
let noticeId = $state(0);
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let busy = $state(false);
/** The pointer and the keyboard focus are held separately: the time runs only when neither is on the bar. */
const holding = { hover: false, focus: false };

/** The offer to undo next (the newest) and how many wait. */
export const undoOffer = {
  get value(): UndoOffer | null {
    return offers.at(-1) ?? null;
  },
  get count(): number {
    return offers.length;
  },
  get busy(): boolean {
    return busy;
  },
};

/** A failure to report next to the offers (a removal or an undo that could not be saved). */
export const failure = {
  get value(): string {
    return notice;
  },
  /** Changes with every report, so the same text twice is announced twice. */
  get id(): number {
    return noticeId;
  },
};

export function notifyFailure(text: string): void {
  notice = text;
  noticeId += 1;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice = ''), UNDO_MS);
}

/**
 * Run a write the user asked for and report its failure next to the offers. Returns whether it was
 * written, so the caller says "done" or moves the focus only then.
 */
export async function saveOrNotify(task: () => Promise<unknown>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch (e) {
    void logError('newtab', e);
    notifyFailure(describeSaveError(e));
    return false;
  }
}

function arm(): void {
  clearTimeout(timer);
  if (shouldArm(holding, offers.length)) timer = setTimeout(dismissUndo, UNDO_MS);
}

/**
 * Show "message · Undo" for a few seconds. Up to UNDO_MAX removals wait in line: a newer one does not
 * take the older ones' chance away, they are undone newest first.
 */
export function offerUndo(message: string, undo: UndoOffer['undo']): void {
  offers = pushOffer(offers, { id: ++counter, message, undo });
  arm();
}

/** Close the bar; what it offered can no longer be undone. */
export function dismissUndo(): void {
  clearTimeout(timer);
  offers = [];
  holding.hover = holding.focus = false;
}

/** Keep the offers while the pointer or the keyboard focus is on them; the time runs again when both are off. */
export function setUndoHover(on: boolean): void {
  holding.hover = on;
  arm();
}
export function setUndoFocus(on: boolean): void {
  holding.focus = on;
  arm();
}

/**
 * Run the undo of the newest offer. The offer stays until it worked: when it fails the text is shown and
 * the button offers a retry. Returns an error text when it failed, so the host can show it.
 */
export async function runUndo(describe: (error: unknown) => string): Promise<string | undefined> {
  const offer = offers.at(-1);
  if (!offer || busy) return undefined;
  busy = true;
  clearTimeout(timer);
  try {
    const applied = wasApplied(await offer.undo());
    offers = withoutOffer(offers, offer.id);
    if (!applied) {
      const text = t('undo.stale');
      notifyFailure(text);
      return text;
    }
    announce(t('undo.restored'));
    return undefined;
  } catch (e) {
    void logError('newtab', e);
    offers = offers.map((o) => (o.id === offer.id ? { ...o, failed: true } : o));
    const text = describe(e);
    notifyFailure(text);
    return text;
  } finally {
    busy = false;
    if (offers.length === 0) holding.hover = holding.focus = false;
    arm();
  }
}
