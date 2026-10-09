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
    .map((c) => ({ name: c.name!, description: c.description ?? '', shortcut: c.shortcut ?? '' }));
}

/** The key assigned to a command, or '' when it has none. */
export const shortcutOf = (commands: CommandInfo[], name: string): string => commands.find((c) => c.name === name)?.shortcut ?? '';
