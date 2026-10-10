import { logError } from './error-log';

/** The browser's own page where extension shortcuts are changed; it is not reachable from an extension in every browser. */
const CHROME_SHORTCUTS = 'chrome://extensions/shortcuts';

type WithOpener = { openShortcutSettings?: () => void };

const nativeOpener = (): (() => void) | undefined => {
  const api = (globalThis as { chrome?: { commands?: WithOpener } }).chrome?.commands;
  return typeof api?.openShortcutSettings === 'function' ? () => api.openShortcutSettings!() : undefined;
};

const isFirefox = (): boolean => typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent);

/** Can the button "Change shortcuts" do anything here? Firefox without the opener API has no page to go to. */
export const canOpenShortcuts = (): boolean => nativeOpener() !== undefined || !isFirefox();

/** Open the browser's shortcut settings; a failure is logged, the page goes on. */
export async function openShortcutsPage(): Promise<void> {
  try {
    const native = nativeOpener();
    if (native) native();
    else if (canOpenShortcuts()) await chrome.tabs.create({ url: CHROME_SHORTCUTS });
  } catch (error) {
    void logError('options', error);
  }
}
