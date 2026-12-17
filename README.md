# Tabivore

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/pcipdnmiomjaekpdccomhfcddieicppd?label=Chrome%20Web%20Store&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/tabivore/pcipdnmiomjaekpdccomhfcddieicppd)
[![Firefox Add-ons](https://img.shields.io/amo/v/tabivore?label=Firefox%20Add-ons&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/firefox/addon/tabivore/)
[![Checks](https://github.com/obuqwe/tabivore/actions/workflows/checks.yml/badge.svg)](https://github.com/obuqwe/tabivore/actions/workflows/checks.yml)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

[Website](https://tabivore.obukhov.dev/) · [Chrome Web Store](https://chromewebstore.google.com/detail/tabivore/pcipdnmiomjaekpdccomhfcddieicppd) · [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tabivore/) · [Privacy policy](https://obukhov.dev/tabivore/privacy/) · [Build guide](BUILD.md)

Follow a link into a new tab, read the page, then swipe back on your trackpad. Tabivore closes the tab and takes you back to the one you came from. A tab you opened yourself stays open.

When you want to come back later, save the tab to your **shelf**. A new tab shows your saved pages alongside bookmarks and favorite sites. You can also keep your usual new tab page.

![A study group expanded on the shelf, saved pages with notes, and bookmarks alongside](.github/images/shelf.png)

## Try it

- Press **Alt+Shift+S** (⌥⇧S on Mac) to save a tab. It stays open by default. Choose **Stash and close tab** for a one-time clean-up.
- Press **Alt+Shift+G** to save a group. Open it again from the shelf to restore the tabs together.
- Select a passage and right-click to save a quote with a note. Search the shelf to find it later.
- Adjust swipe distance and direction in settings, or turn the gesture off for a particular site.

Available in English, Spanish, French, Japanese, Russian and Simplified Chinese.

## What stays on your device

Tabivore stores the shelf and settings in your browser. It has no account system, backend or analytics. You can export a JSON backup. Treat it as private because it can contain addresses, notes and quotes.

The content script runs on websites to recognize the gesture and show controls. History suggestions require an optional permission. On Firefox, Tabivore may request an icon from a saved site without sending cookies or a referrer. Web searches use your browser's search provider.

## Build and load locally

Use Node.js 24 and npm. From the repository root, run the following commands.

```sh
npm ci
npm run build
npm run build:firefox
```

- **Chrome 123+** — open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/chrome-mv3/`.
- **Firefox 140+** — open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `dist/firefox-mv3/manifest.json`.

See [BUILD.md](BUILD.md) for packaging and the source layout. The extension uses WXT, Svelte 5 and TypeScript.

## Contributing

[Open an issue](https://github.com/obuqwe/tabivore/issues) with your browser version, OS, steps to reproduce and what you expected. For gesture bugs, include your input device and how the tab was opened. Remove private URLs and notes from examples and screenshots.

For a pull request, add a regression test when fixing a bug, keep translations in `src/locales/` in sync and run the checks below. For changes to gestures or browser controls, describe what you tried in the installed extension.

```sh
npm run check
npm test
npm run build
npm run build:firefox
npm run lint:firefox
```

## License

Tabivore's source code is available under the [Mozilla Public License 2.0](LICENSE).
See [third-party notices](THIRD_PARTY_NOTICES.md) for theme credits and the [SIL Open Font License](public/fonts/OFL.txt) for Nunito Sans.
