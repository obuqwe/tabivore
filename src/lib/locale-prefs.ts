import { loadSettings, watchSettings } from './storage';
import { setLanguage, setTimeFormat } from './t';

let ready: Promise<void> | undefined;

/** Apply the saved language and time format. Safe to call from anywhere: it runs once. */
export function ensureLocale(): Promise<void> {
  if (!ready) {
    const attempt: Promise<void> = loadSettings().then(
      (settings) => {
        setLanguage(settings.language);
        setTimeFormat(settings.timeFormat);
      },
      (error) => {
        // A failed read must not stick: forget it, so the next caller tries again.
        if (ready === attempt) ready = undefined;
        throw error;
      },
    );
    ready = attempt;
  }
  return ready;
}

/**
 * For our own pages: apply both before the first paint, and call `onchange` when either is changed
 * (here or in another page) so the page can repaint in place; nothing the user typed is lost.
 */
export async function initPageLocale(onchange: () => void): Promise<void> {
  const settings = await loadSettings();
  setLanguage(settings.language);
  setTimeFormat(settings.timeFormat);
  ready = Promise.resolve();
  let shown = `${settings.language}/${settings.timeFormat}`;
  watchSettings((next) => {
    const now = `${next.language}/${next.timeFormat}`;
    if (now === shown) return;
    shown = now;
    setLanguage(next.language);
    setTimeFormat(next.timeFormat);
    onchange();
  });
}
