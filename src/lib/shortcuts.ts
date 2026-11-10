import { isMac } from './platform';

export interface CommandInfo {
  name?: string;
  description?: string;
  shortcut?: string;
}

export interface ShortcutRow {
  name: string;
  description: string;
  shortcut: string;
}

/** The extension's own commands as rows, in the manifest's order; the browser's built-in ones (_execute_…) are left out. */
export function shortcutRows(commands: CommandInfo[]): ShortcutRow[] {
  return commands
    .filter((c) => c.name && !c.name.startsWith('_'))
    .map((c) => ({ name: c.name!, description: c.description ?? '', shortcut: displayShortcut(c.shortcut ?? '') }));
}

/** The key assigned to a command, or '' when it has none. */
export const shortcutOf = (commands: CommandInfo[], name: string): string =>
  displayShortcut(commands.find((c) => c.name === name)?.shortcut ?? '');

// Firefox's names for the modifiers on a Mac: "Ctrl" is Command there and "MacCtrl" is Control.
const MAC_MODIFIERS: Record<string, string> = { MacCtrl: '⌃', Alt: '⌥', Option: '⌥', Shift: '⇧', Ctrl: '⌘', Command: '⌘' };
const MAC_ORDER = '⌃⌥⇧⌘';
const MAC_KEYS: Record<string, string> = {
  Comma: ',', Period: '.', Up: '↑', Down: '↓', Left: '←', Right: '→', Delete: '⌫', Space: 'Space',
};

/**
 * A shortcut the way this keyboard writes it. Chrome on a Mac already gives "⌥⇧S"; Firefox gives
 * "Alt+Shift+S" everywhere, which on a Mac becomes "⌥⇧S". Other systems keep the text as it is.
 */
export function displayShortcut(shortcut: string, mac = isMac()): string {
  if (!mac || !shortcut.includes('+')) return shortcut;
  const parts = shortcut.split('+');
  const key = parts.pop()!;
  if (!parts.every((part) => part in MAC_MODIFIERS)) return shortcut;
  const modifiers = parts.map((part) => MAC_MODIFIERS[part]!).sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b));
  return modifiers.join('') + (MAC_KEYS[key] ?? key);
}

/**
 * May the swipe script take Cmd/Ctrl+Shift+C on pages (see copy-link-key.ts)? While the command has that key or
 * none. Chromium writes the default key as "Ctrl+Shift+C" (Windows, Linux) or "⇧⌘C" (macOS).
 */
export function pageTakesCopyKey(shortcut: string | undefined): boolean {
  const key = (shortcut ?? '').replace(/\s+/g, '');
  if (!key) return true;
  return /^(Ctrl\+Shift\+C|Shift\+Ctrl\+C|Command\+Shift\+C|⇧⌘C|⌘⇧C)$/i.test(key);
}
