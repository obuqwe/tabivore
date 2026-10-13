import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  modules: ['@wxt-dev/module-svelte', '@wxt-dev/i18n/module'],
  // The styles use light-dark() and the theme setting relies on it, so keep it native instead of letting
  // the CSS compiler rewrite it into a version that only follows the system's day/night setting.
  vite: () => ({ build: { cssTarget: 'chrome123' } }),
  manifest: {
    minimum_chrome_version: '123',
    default_locale: 'en',
    // The brand plus what it is, in the user's language; the short name is the brand alone.
    name: '__MSG_extName__',
    short_name: 'Tabivore',
    description: '__MSG_extDescription__',
    permissions: ['storage', 'tabs', 'tabGroups', 'bookmarks', 'favicon', 'contextMenus', 'search', 'topSites', 'unlimitedStorage', 'alarms'],
    // Asked for in the site dialog, only when the user turns on address suggestions from history.
    optional_permissions: ['history'],
    // No popup: a click is handled in the background (stash the tab, or open the settings).
    action: { default_title: 'Tabivore' },
    commands: {
      'stash-tab': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: '__MSG_cmdStashTab__',
      },
      'stash-group': {
        suggested_key: { default: 'Alt+Shift+G' },
        description: '__MSG_cmdStashGroup__',
      },
      // No default keys: Shift cannot be combined with a hotkey, so the one-off variants get their own commands.
      'stash-tab-keep': { description: '__MSG_cmdStashTabKeep__' },
      'stash-tab-close': { description: '__MSG_cmdStashTabClose__' },
    },
  },
});
