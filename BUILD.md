# Building Tabivore from source

The extension is written in TypeScript and Svelte 5 and bundled with [WXT](https://wxt.dev) (Vite).
The code in the add-on package is the bundler's output; this archive holds everything needed to rebuild it.

## Requirements

- Node.js 22 or newer (built with Node 22.23, npm 10.9)
- Any OS: macOS, Linux or Windows

## Firefox build

```sh
npm ci                 # exact dependency versions from package-lock.json
npm run zip:firefox    # → dist/tabivore-<version>-firefox.zip
```

The unpacked add-on is in `dist/firefox-mv3/` (`npm run build:firefox` builds only that folder).
`npm run lint:firefox` runs `web-ext lint` on it.

## Chrome build

```sh
npm run zip            # → dist/tabivore-<version>-chrome.zip, unpacked in dist/chrome-mv3/
```

## Checks

```sh
npm test               # unit tests (Vitest)
npm run check          # svelte-check and TypeScript
```

## Layout

- `src/entrypoints/`: background script, the swipe content script and the new tab, settings and welcome pages.
- `src/lib/`: shared logic (gestures, tabs, storage, the shelf).
- `src/locales/`: translations, turned into `_locales/*/messages.json` at build time.
- `public/`: icons and fonts copied as they are (fonts: Nunito Sans, SIL Open Font License, see `public/fonts/OFL.txt`).
- `wxt.config.ts`: build settings and the manifest for each browser.

## Public repository

The maintained source is [obuqwe/tabivore](https://github.com/obuqwe/tabivore) on `main`.
The public history starts from the original development commits through 0.1.6 with
local author addresses replaced by the GitHub no-reply address and private store
drafts omitted. The extension sources at the point of import match the local 0.1.6 tree.
Changes to the public branch go through the checks in [GitHub Actions](.github/workflows/checks.yml).
