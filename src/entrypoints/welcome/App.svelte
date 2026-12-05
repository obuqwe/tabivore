<script lang="ts">
  import { followValue } from '@/lib/stored-core';
  import { onMount } from 'svelte';
  import { t } from '@/lib/t';
  import { openOwnPage } from '@/lib/own-page';
  import { DEFAULT_GESTURE_CONFIG, SwipeDetector } from '@/lib/gesture';
  import { copyLinkKeyLabel, isCopyLinkKey, isMac, submitKeyLabel } from '@/lib/platform';
  import { displayShortcut, shortcutRows, type ShortcutRow } from '@/lib/shortcuts';
  import { canOpenShortcuts, openShortcutsPage } from '@/lib/shortcuts-page';
  import { DEFAULT_SETTINGS, loadSettings, updateSettings, watchSettings, type Settings } from '@/lib/storage';
  import SiteAccessNotice from '@/lib/ui/SiteAccessNotice.svelte';

  let settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  /** The extension's commands with the keys the browser has for them now (wxt.config.ts suggests the defaults). */
  let commands = $state<ShortcutRow[]>([]);

  onMount(() => {
    void chrome.commands
      .getAll()
      .then((all) => (commands = shortcutRows(all)))
      .catch(() => {}); // the page is shown without the keys
    return followValue({ getValue: loadSettings, watch: watchSettings }, (next) => (settings = next), () => {});
  });

  // Command descriptions in the page's language; the browser gives them in its own.
  const COMMAND_TEXTS: Record<string, string> = {
    'stash-tab': 'cmdStashTab',
    'stash-group': 'cmdStashGroup',
    'stash-tab-keep': 'cmdStashTabKeep',
    'stash-tab-close': 'cmdStashTabClose',
    'copy-link': 'cmdCopyLink',
  };
  const keyOf = (name: string): string => commands.find((c) => c.name === name)?.shortcut ?? '';
  // On Chromium the swipe script takes Cmd/Ctrl+Shift+C on pages even when the command has no key.
  const copyKey = $derived(keyOf('copy-link') || (import.meta.env.FIREFOX ? '' : copyLinkKeyLabel()));
  // The browser lists the commands in its own order: show them in the order above, the unknown ones last.
  const rank = (name: string) => {
    const at = Object.keys(COMMAND_TEXTS).indexOf(name);
    return at === -1 ? Infinity : at;
  };
  const browserKeys = $derived(
    [...commands].sort((a, b) => rank(a.name) - rank(b.name)).map((c) => ({
      name: c.name,
      text: COMMAND_TEXTS[c.name] ? t(COMMAND_TEXTS[c.name]!) : c.description,
      key: c.name === 'copy-link' ? copyKey : c.shortcut,
    })),
  );
  const mac = isMac();
  const shelfKeys = $derived([
    { text: t('welcome.keyUndo'), key: mac ? '⌘Z' : 'Ctrl+Z' },
    { text: t('welcome.keyMoveTab'), key: `${displayShortcut('Alt+↑', mac)} ${displayShortcut('Alt+↓', mac)}` },
    { text: t('welcome.keyMoveSite'), key: `${displayShortcut('Alt+←', mac)} ${displayShortcut('Alt+→', mac)}` },
    { text: t('welcome.keySave'), key: submitKeyLabel() },
    { text: t('welcome.keyEscape'), key: 'Esc' },
  ]);

  const saveSwipe = () =>
    updateSettings({ enabled: settings.enabled, threshold: Number(settings.threshold), invertDirection: settings.invertDirection });

  // The practice area: the same detector as on pages, with the user's length and direction.
  const detector = new SwipeDetector({ ...DEFAULT_GESTURE_CONFIG });
  const SWIPED_MS = 1800;
  let progress = $state(0);
  let swiped = $state(false);
  let swipeTried = $state(false);
  let endTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => detector.setConfig({ threshold: Number(settings.threshold) }));

  function onWheel(event: WheelEvent) {
    // A sideways swipe here must not scroll the page or go back.
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) event.preventDefault();
    if (swiped) return;
    const dx = settings.invertDirection ? -event.deltaX : event.deltaX;
    const update = detector.feed({ dx, dy: event.deltaY, t: event.timeStamp, canScrollLeft: false, consumed: false });
    clearTimeout(endTimer);
    if (update.phase === 'triggered') {
      progress = 1;
      swiped = swipeTried = true;
      setTimeout(() => {
        swiped = false;
        progress = 0;
      }, SWIPED_MS);
      return;
    }
    progress = update.phase === 'tracking' ? update.progress : 0;
    endTimer = setTimeout(() => {
      detector.end();
      progress = 0;
    }, DEFAULT_GESTURE_CONFIG.gapMs);
  }

  /** Svelte adds wheel listeners as passive; this one has to be able to stop the page's own sideways scroll. */
  function wheel(node: HTMLElement, handler: (event: WheelEvent) => void) {
    node.addEventListener('wheel', handler, { passive: false });
    return { destroy: () => node.removeEventListener('wheel', handler) };
  }

  // Copying: the key is tried here, the field checks what landed on the clipboard.
  let pasted = $state('');
  let copyNote = $state('');
  let copyTried = $state(false);

  function onKey(event: KeyboardEvent) {
    // Firefox handles its own key as a command; on Chromium the key would open the DevTools picker on this page.
    if (import.meta.env.FIREFOX || !isCopyLinkKey(event)) return;
    event.preventDefault();
    if (event.repeat) return;
    navigator.clipboard.writeText(location.href).then(
      () => (copyNote = t('note.linkCopied')),
      () => (copyNote = t('note.linkNotCopied')),
    );
  }

  function onPaste(event: ClipboardEvent) {
    event.preventDefault();
    pasted = event.clipboardData?.getData('text/plain').trim() ?? '';
    copyTried = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(pasted);
    copyNote = copyTried ? t('welcome.copyOk') : t('welcome.copyNot');
  }

  // A sample of the shelf's selection mode.
  const SAMPLE = ['en.wikipedia.org', 'github.com', 'developer.mozilla.org'];
  let selecting = $state(false);
  let picked = $state<string[]>([]);
  let sampleNote = $state('');
  const togglePick = (site: string) => (picked = picked.includes(site) ? picked.filter((x) => x !== site) : [...picked, site]);
  function endSelecting() {
    selecting = false;
    picked = [];
    sampleNote = '';
  }
</script>

<svelte:window onkeydown={onKey} />

<main>
  <header>
    <img src="/icon/96.png" alt="" width="48" height="48" />
    <h1>{t('welcome.title')}</h1>
  </header>
  <p class="lead">{t('welcome.lead')}</p>
  <SiteAccessNotice />

  <section class="card" aria-labelledby="w-swipe">
    <div class="head">
      <h2 id="w-swipe">{t('welcome.swipeTitle')}</h2>
      {#if swipeTried}<span class="tried">✓ {t('welcome.tried')}</span>{/if}
    </div>
    <p>{t('welcome.swipeText')}</p>
    <div class="pad" role="group" aria-label={t('welcome.padLabel')} use:wheel={onWheel}>
      <div class="sample-tab" class:gone={swiped} style="--p: {progress}">
        <span class="dot" aria-hidden="true"></span>
        <span>{t('welcome.padTab')}</span>
      </div>
      <div class="meter" aria-hidden="true"><span style="width: {progress * 100}%"></span></div>
      <small aria-live="polite">{swiped ? t('welcome.padDone') : t('welcome.padHint')}</small>
    </div>
    {#if !settings.enabled}<small class="warn-text">{t('welcome.swipeOff')}</small>{/if}
    <div class="settings">
      <label class="switch">
        <input type="checkbox" bind:checked={settings.enabled} onchange={() => void saveSwipe()} />
        <span>{t('options.swipeClose')}</span>
      </label>
      <label class="field">
        <span>{t('options.threshold', settings.threshold)}</span>
        <input type="range" min="60" max="500" step="10" bind:value={settings.threshold} onchange={() => void saveSwipe()} />
        <small>{t('options.thresholdHint')}</small>
      </label>
      <div class="field">
        <label class="switch">
          <input type="checkbox" bind:checked={settings.invertDirection} onchange={() => void saveSwipe()} />
          <span>{t('options.invert')}</span>
        </label>
        <small>{t('options.invertHint')}</small>
      </div>
    </div>
  </section>

  <section class="card" aria-labelledby="w-stash">
    <h2 id="w-stash">{t('welcome.stashTitle')}</h2>
    <p>{t('welcome.stashIcon')}</p>
    {#if keyOf('stash-tab') || keyOf('stash-group')}
      <ul class="shortcuts">
        {#each ['stash-tab', 'stash-group'] as name (name)}
          <li class:unset={!keyOf(name)}>
            <span>{t(COMMAND_TEXTS[name]!)}</span>
            {#if keyOf(name)}<kbd>{keyOf(name)}</kbd>{:else}<em>{t('options.shortcutNone')}</em>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="warn-text">{t('welcome.noKey')}</p>
    {/if}
    <small>{t('welcome.onceText')}</small>
    <div class="settings">
      <label class="switch">
        <input type="checkbox" bind:checked={settings.stashOnIconClick} onchange={() => updateSettings({ stashOnIconClick: settings.stashOnIconClick })} />
        <span>{t('options.iconClick')}</span>
      </label>
      <label class="switch">
        <input type="checkbox" bind:checked={settings.closeAfterStash} onchange={() => updateSettings({ closeAfterStash: settings.closeAfterStash })} />
        <span>{t('options.closeAfterStash')}</span>
      </label>
    </div>
  </section>

  <section class="card" aria-labelledby="w-copy">
    <div class="head">
      <h2 id="w-copy">{t('welcome.copyTitle')}</h2>
      {#if copyTried}<span class="tried">✓ {t('welcome.tried')}</span>{/if}
    </div>
    {#if copyKey}
      <p>{t('welcome.copyText')} <kbd>{copyKey}</kbd></p>
      <label class="field">
        <small>{t('welcome.copyTry')}</small>
        <input class="paste" type="text" bind:value={pasted} onpaste={onPaste} placeholder={t('welcome.copyField')} spellcheck="false" />
      </label>
      <small class:ok={copyTried} aria-live="polite">{copyNote}</small>
    {:else}
      <p class="warn-text">{t('welcome.copyNoKey')}</p>
    {/if}
  </section>

  <section class="card" aria-labelledby="w-quote">
    <h2 id="w-quote">{t('welcome.quoteTitle')}</h2>
    <p>{t('welcome.quoteText')}</p>
  </section>

  <section class="card" aria-labelledby="w-select">
    <h2 id="w-select">{t('welcome.selectTitle')}</h2>
    <p>{t('welcome.selectText')}</p>
    <div class="sample">
      <div class="bar">
        {#if selecting}
          <span class="muted" role="status">{t('bulk.selected', picked.length)}</span>
          <div class="tools">
            <button disabled={picked.length === 0} onclick={() => (sampleNote = t('welcome.sampleNote'))}>{t('bulk.open')}</button>
            <button class="danger" disabled={picked.length === 0} onclick={() => (sampleNote = t('welcome.sampleNote'))}>{t('bulk.delete')}</button>
            <button onclick={endSelecting}>{t('bulk.done')}</button>
          </div>
        {:else}
          <div class="tools"><button onclick={() => (selecting = true)}>{t('bulk.select')}</button></div>
        {/if}
      </div>
      <ul class="sample-list">
        {#each SAMPLE as site (site)}
          <li>
            {#if selecting}
              <label class="sample-row">
                <input type="checkbox" checked={picked.includes(site)} onchange={() => togglePick(site)} />
                <span class="letter" aria-hidden="true">{site[0]!.toUpperCase()}</span>
                <span>{site}</span>
              </label>
            {:else}
              <span class="sample-row">
                <span class="letter" aria-hidden="true">{site[0]!.toUpperCase()}</span>
                <span>{site}</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
      {#if sampleNote}<small aria-live="polite">{sampleNote}</small>{/if}
    </div>
  </section>

  <section class="card" aria-labelledby="w-keys">
    <h2 id="w-keys">{t('welcome.keysTitle')}</h2>
    {#if browserKeys.length > 0}
      <p class="sub">{t('welcome.keysBrowser')}</p>
      <ul class="shortcuts">
        {#each browserKeys as row (row.name)}
          <li class:unset={!row.key}>
            <span>{row.text}</span>
            {#if row.key}<kbd>{row.key}</kbd>{:else}<em>{t('options.shortcutNone')}</em>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <p class="sub">{t('welcome.keysShelf')}</p>
    <ul class="shortcuts">
      {#each shelfKeys as row (row.text)}
        <li><span>{row.text}</span><kbd>{row.key}</kbd></li>
      {/each}
    </ul>
    {#if canOpenShortcuts()}
      <div><button onclick={() => void openShortcutsPage()}>{t('options.shortcutsChange')}</button></div>
    {/if}
  </section>

  <section class="card" aria-labelledby="w-shelf">
    <h2 id="w-shelf">{t('welcome.shelfTitle')}</h2>
    <p>{t('welcome.shelfText')}</p>
    <div class="settings">
      <label class="switch">
        <input type="checkbox" bind:checked={settings.showShelfOnNewTab} onchange={() => updateSettings({ showShelfOnNewTab: settings.showShelfOnNewTab })} />
        <span>{t('options.newTabShelf')}</span>
      </label>
      <small>{import.meta.env.FIREFOX ? t('options.newTabShelfHintFirefox') : t('options.newTabShelfHint')}</small>
    </div>
    <div class="row">
      <button class="primary" onclick={() => void openOwnPage('newtab')}>{t('welcome.openShelf')}</button>
      <button onclick={() => void chrome.runtime.openOptionsPage()}>{t('welcome.openSettings')}</button>
    </div>
  </section>
</main>

<style>
  p { margin: 0; }
  .lead { color: var(--muted); margin: 0; font-size: 17px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .tried { font-size: 13px; font-weight: 700; color: var(--accent); }
  .sub { margin: 0; font-size: 14px; font-weight: 700; color: var(--muted); }
  .settings { display: grid; gap: 12px; padding-top: 14px; border-top: 1px solid var(--border); }
  .warn-text { color: var(--accent); }
  .ok { color: var(--accent); font-weight: 700; }

  /* The practice area: the sample page moves with the fingers and slides away once the swipe is long enough. */
  .pad {
    display: grid; gap: 10px; padding: 18px 16px 14px; overflow: hidden;
    background: var(--page); border: 1px dashed var(--border-strong); border-radius: 10px;
    overscroll-behavior-x: none;
  }
  .sample-tab {
    display: flex; align-items: center; gap: 10px; padding: 10px 12px; font-weight: 600;
    background: var(--card); border: 1px solid var(--border); border-radius: 8px;
    transform: translateX(calc(var(--p) * 48px));
    transition: transform 0.08s linear, opacity 0.25s ease;
  }
  .sample-tab.gone { transform: translateX(110%); opacity: 0; transition: transform 0.3s ease-in, opacity 0.3s ease-in; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); flex: none; }
  .meter { height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; }
  .meter span { display: block; height: 100%; background: var(--accent); transition: width 0.08s linear; }

  .paste { font: inherit; color: inherit; background: var(--page); border: 1px solid var(--border-strong); border-radius: 8px; padding: 6px 10px; }

  .sample { display: grid; gap: 8px; padding: 12px; background: var(--page); border: 1px solid var(--border); border-radius: 10px; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 30px; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; font-size: 14px; }
  .tools button { padding: 3px 9px; }
  .tools .danger { color: var(--danger); }
  .muted { color: var(--muted); font-size: 14px; }
  .sample-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .sample-row { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 8px; }
  label.sample-row { cursor: pointer; }
  label.sample-row:hover { background: var(--card); }
  .letter {
    display: inline-grid; place-items: center; width: 18px; height: 18px; flex: none; border-radius: 5px;
    font-size: 12px; font-weight: 700; background: var(--accent-solid); color: var(--on-solid);
  }
</style>
