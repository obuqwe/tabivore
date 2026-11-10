import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  modules: ['@wxt-dev/module-svelte', '@wxt-dev/i18n/module'],
  // Build component markup node by node instead of parsing HTML strings: no innerHTML in the bundle, which
  // addons.mozilla.org's validator flags as unsafe.
  svelte: { vite: { compilerOptions: { fragments: 'tree' } } },
  // The styles use light-dark() and the theme setting relies on it, so keep it native instead of letting
  // the CSS compiler rewrite it into a version that only follows the system's day/night setting.
  vite: () => ({ build: { cssTarget: 'chrome123' } }),
  // The sources archive goes to addons.mozilla.org reviewers: only what the build needs, plus BUILD.md.
  zip: {
    excludeSources: [
      'AGENTS.md', 'PRIVACY_POLICY.md', 'STORE_LISTING.md', 'AMO_LISTING.md', 'extension-review-report.md',
      'docs/**', 'promo-video/**', 'coverage/**',
    ],
  },
  // Manifest V3 in every browser: Firefox gets background scripts instead of the service worker from WXT.
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'tabivore-firefox@obukhov.dev',
              // tabGroups arrived in 139; 140 (ESR) is the first that reads data_collection_permissions.
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
            // Android is not offered (no tab groups there); 142 is the first Firefox for Android that reads
            // data_collection_permissions, and naming it keeps the linter from warning about 140.
            gecko_android: { strict_min_version: '142.0' },
          },
          // Fetching a site's icon when one of its pages is stashed (Firefox has no _favicon page). The swipe
          // script already runs on every site, so the install prompt asks for nothing new.
          host_permissions: ['<all_urls>'],
        }
      : { minimum_chrome_version: '123' }),
    default_locale: 'en',
    // The brand plus what it is, in the user's language; the short name is the brand alone.
    // addons.mozilla.org allows at most 50 characters, so some languages have a shorter name there.
    name: browser === 'firefox' ? '__MSG_extNameFirefox__' : '__MSG_extName__',
    short_name: 'Tabivore',
    description: '__MSG_extDescription__',
    // "favicon" (the _favicon page) is Chromium-only; Firefox shows the site's letter instead.
    permissions: [
      'storage', 'tabs', 'tabGroups', 'bookmarks', ...(browser === 'firefox' ? [] : ['favicon']),
      'contextMenus', 'search', 'topSites', 'unlimitedStorage', 'alarms',
    ],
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
      // Like Arc. Chromium's DevTools element picker has the same key: the swipe script takes it on pages first.
      // Firefox keeps Ctrl+Shift+C for its inspector whatever a command or page does, so it gets Alt+Shift+C.
      'copy-link': {
        suggested_key: browser === 'firefox' ? { default: 'Alt+Shift+C' } : { default: 'Ctrl+Shift+C', mac: 'Command+Shift+C' },
        description: '__MSG_cmdCopyLink__',
      },
    },
  }),
});
