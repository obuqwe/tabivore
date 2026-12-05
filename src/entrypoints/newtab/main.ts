import { mount } from 'svelte';
import { installErrorLogging, logError } from '@/lib/error-log';
import { CHROMIUM_NEW_TAB, mountWhenEnabled, newTabAction } from '@/lib/new-tab-choice';
import { initLocale } from '@/lib/page-locale.svelte';
import { watchSettings, loadSettings } from '@/lib/storage';
import { t } from '@/lib/t';
import { initTheme } from '@/lib/theme';
import App from './App.svelte';
import './app.css';

installErrorLogging('newtab');
initTheme();

/** Hands this tab to the browser's own new tab page; false when the browser refuses. */
async function leaveForBrowserPage(): Promise<boolean> {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id === undefined) return false;
    await chrome.tabs.update(tab.id, { url: CHROMIUM_NEW_TAB });
    return true;
  } catch (error) {
    void logError('newtab', error);
    return false;
  }
}

const action = newTabAction(location.search, (await loadSettings()).showShelfOnNewTab, import.meta.env.FIREFOX);
// Texts are read while the page renders, so the chosen language has to be known first.
await initLocale(() => t('newtab.title'));

// With the setting off, Firefox gets an empty page (it lets no extension open its own one), and where the
// browser refuses to open its page, the shelf is shown after all rather than nothing.
const mounted = action === 'blank' || (action === 'browser' && (await leaveForBrowserPage()))
  ? undefined
  : mount(App, { target: document.getElementById('app')! });

if (action === 'blank') {
  mountWhenEnabled({ getValue: loadSettings, watch: watchSettings }, () => {
    mount(App, { target: document.getElementById('app')! });
  });
}

export default mounted;
