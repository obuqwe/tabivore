import type { GestureEvent } from './gesture-trace';

/** Every text the in-page note dialog shows, resolved by the background so pages need no catalogs. */
export interface NoteTexts {
  title: string;
  placeholder: string;
  label: string;
  hint: string;
  cancel: string;
  stash: string;
  saved: string;
  noReply: string;
  failed: string;
  /** Said in place of the hint after a first Escape on a note that has text. */
  discard: string;
}

/** Messages sent from content scripts to the background service worker. */
export type ContentMessage =
  | { type: 'query-closable' }
  /** `delayMs`: how long the page needs to play its exit animation before the tab goes away. */
  | { type: 'swipe-close'; delayMs: number }
  /** From the note dialog on the page: stash this tab with a quote and/or a note. */
  | { type: 'stash-with-note'; quote?: string; note?: string }
  /** A decision of the swipe, for the trail kept for bug reports. `detail` is a short plain note, never an address. */
  | { type: 'gesture-trace'; event: GestureEvent; detail?: string };

export interface QueryClosableResponse {
  closable: boolean;
  /** Said on the page when a back swipe finds nothing to close; the worker resolves it in the user's language. */
  hint?: string;
}

export interface SwipeCloseResponse {
  /** True when a target to return to exists and the tab is about to close. */
  closed: boolean;
}

/** Messages sent from the background service worker to a content script. */
export type BackgroundMessage =
  | { type: 'reveal' }
  /** This tab was just put on the shelf: show it on the page. */
  | { type: 'stashed'; /** Spoken to screen readers: the glow and the check mark are only visual. */ label?: string }
  /** Ask for the text of the link that was right-clicked last; `url` guards against a stale answer. */
  | { type: 'link-text'; url: string }
  /** Open the "stash with a note" dialog; `quote` is the selection as the menu saw it. */
  | { type: 'compose-note'; quote: string; texts: NoteTexts; colorScheme: string };

export interface CommandResult {
  ok: boolean;
  /** Short, user-facing reason when `ok` is false. */
  error?: string;
}

/** Messages sent from our own pages (popup, new tab) to the background service worker. */
export type UiMessage =
  /** Defaults to the active tab of the focused window. `closeTab` overrides "close after stashing" once. */
  | { type: 'stash-tab'; tabId?: number; closeTab?: boolean }
  /** Defaults to the group of the active tab. `closeTab` overrides "close after stashing" once. */
  | { type: 'stash-group'; groupId?: number; closeTab?: boolean }
  | { type: 'restore-group'; id: string }
  | { type: 'stash-link'; url: string; title?: string };

const UI_TYPES: readonly string[] = ['stash-tab', 'stash-group', 'restore-group', 'stash-link'];

export const isUiMessage = (message: { type: string }): message is UiMessage => UI_TYPES.includes(message.type);
