import { initPageLocale } from './locale-prefs';
import { trackLocale, uiLanguage } from './t';

// Reading this inside a template, $derived or $effect (which every t() call does) makes that
// piece of the page depend on the language, so a change repaints it in place.
let version = $state(0);
trackLocale(() => void version);

/**
 * Apply the saved language before the first paint and keep the page in step with later changes:
 * the texts repaint, the document's `lang` and tab title are renewed, and inputs keep their content.
 * `title` words the tab title, if the page has one.
 */
export async function initLocale(title?: () => string): Promise<void> {
  const label = () => {
    document.documentElement.lang = uiLanguage();
    if (title) document.title = title();
  };
  await initPageLocale(() => {
    version++;
    label();
  });
  label();
}
