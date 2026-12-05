/** The shortcut for "save" in text fields, written the way this computer's keyboard says it. */
export function submitKeyLabel(): string {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  const platform = nav?.userAgentData?.platform ?? nav?.platform ?? '';
  return /mac|iphone|ipad/i.test(platform) ? '⌘↵' : 'Ctrl+↵';
}

const platformName = (): string => {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  return nav?.userAgentData?.platform ?? nav?.platform ?? '';
};

/** True on macOS, where shortcuts use Cmd instead of Ctrl. */
export const isMac = (): boolean => /mac|iphone|ipad/i.test(platformName());

/** The undo shortcut in the `aria-keyshortcuts` notation. */
export const undoKeyShortcut = (mac = isMac()): string => (mac ? 'Meta+Z' : 'Control+Z');

/** True for Cmd+Z (macOS) or Ctrl+Z (elsewhere), without Shift or Alt. */
function shortcutLetter(event: Pick<KeyboardEvent, 'key' | 'code'>, letter: string): boolean {
  return /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() === letter : event.code === `Key${letter.toUpperCase()}`;
}

export function isUndoKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat'>, mac = isMac()): boolean {
  if (event.shiftKey || event.altKey || event.repeat) return false;
  if (!shortcutLetter(event, 'z')) return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** True for Cmd+Shift+C (macOS) or Ctrl+Shift+C (elsewhere): "copy the link", which Chromium also gives DevTools. */
export function isCopyLinkKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>, mac = isMac()): boolean {
  if (!event.shiftKey || event.altKey) return false;
  if (!shortcutLetter(event, 'c')) return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** "Copy the link" as this keyboard writes it: the swipe script takes this key on pages even without the command. */
export const copyLinkKeyLabel = (mac = isMac()): string => (mac ? '⇧⌘C' : 'Ctrl+Shift+C');

/** True when the key goes to a text control (a field, a text area, a select, editable content), which keeps its own Ctrl+Z. */
export function isTextTarget(target: EventTarget | null): boolean {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!(el as HTMLElement).isContentEditable || el.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select') !== null;
}
