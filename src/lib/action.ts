import { ensureLocale } from './locale-prefs';
import { loadSettings } from './storage';
import { t } from './t';

/** The toolbar icon's tooltip says what a click does, in the language chosen in the settings. */
export async function syncActionTitle(): Promise<void> {
  await ensureLocale();
  const { stashOnIconClick } = await loadSettings();
  await chrome.action.setTitle({ title: stashOnIconClick ? t('action.stash') : t('action.settings') });
}
