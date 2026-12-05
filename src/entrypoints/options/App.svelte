<script lang="ts">
  import { followValue } from '@/lib/stored-core';
  import { onMount } from 'svelte';
  import { archiveAfterOptions, describeSaveError, formatBytes, formatSavedAt } from '@/lib/shelf';
  import { LANGUAGES, t } from '@/lib/t';
  import { countOf, type BackupData } from '@/lib/backup';
  import { clearErrorLog, errorLogItem, logError } from '@/lib/error-log';
  import { clearGestureLog } from '@/lib/gesture-log';
  import { FEEDBACK_URL, collectReport, downloadReport } from '@/lib/feedback';
  import { applyImport, downloadBackup, parseBackupFile, readAll, type ImportMode } from '@/lib/backup-io';
  import { autoBackupItem, canPickBackupFolder, chooseBackupFolder, DEFAULT_AUTO_BACKUP, disableAutoBackup, restoreBackupAccess, resumeAutoBackupIfAllowed, runAutoBackup } from '@/lib/auto-backup';
  import { stored } from '@/lib/stored.svelte';
  import { normalizeHosts } from '@/lib/excluded-hosts';
  import { shortcutRows, type ShortcutRow } from '@/lib/shortcuts';
  import { canOpenShortcuts, openShortcutsPage } from '@/lib/shortcuts-page';
  import { suggestionsEnabledItem } from '@/lib/suggestions-pref';
  import { DEFAULT_SETTINGS, STORAGE_SOFT_LIMIT, loadSettings, updateSettings, watchSettings, type Settings } from '@/lib/storage';
  import { localBytesInUse } from '@/lib/storage-bytes';
  import SiteAccessNotice from '@/lib/ui/SiteAccessNotice.svelte';
  import { cleanDensity } from '@/lib/density';
  import { openOwnPage } from '@/lib/own-page';
  import { PALETTE_FAMILIES, resolveThemePref } from '@/lib/palettes';
  import {
    COLUMN_COUNTS,
    DEFAULT_LAYOUT,
    cleanLayout,
    effectivePlace,
    moveBlock,
    placeBlock,
    setColumns,
    toggleBlock,
    type BlockId,
    type BlockLayout,
    type ColumnCount,
    type Layout,
    type Place,
  } from '@/lib/layout';

  let settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  const layout = $derived(cleanLayout(settings.layout));
  let hostsText = $state('');
  let ready = $state(false);
  let used = $state(0);
  let shortcuts = $state<ShortcutRow[]>([]);
  /** The list came back and the main command has no keys: usually another extension (a second copy) holds them. */
  const stashShortcutMissing = $derived(shortcuts.length > 0 && !shortcuts.find((c) => c.name === 'stash-tab')?.shortcut);
  let suggestTopSites = $state(true);
  const auto = stored(autoBackupItem, DEFAULT_AUTO_BACKUP);
  let autoBusy = $state(false);
  let autoNote = $state('');

  /** Every action of the automatic backup is a click: the browser needs a user gesture for the folder. */
  async function autoAction(run: () => Promise<unknown>) {
    if (autoBusy) return;
    autoBusy = true;
    autoNote = '';
    try {
      await run();
    } catch (error) {
      void logError('options', error);
      autoNote = t('backup.autoError', describeSaveError(error));
    } finally {
      autoBusy = false;
    }
  }
  /** Limit of an imported file: a backup of tens of thousands of tabs is a few megabytes. */
  const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

  // Every source is read on its own, and the page is shown whatever fails: a missing number or list must not leave it empty.
  /** Show the stored settings. Also after an import replaced them: the form must not save the old values back. */
  function showStoredSettings(next: Settings) {
    if (!ready || next.excludedHosts.join('\n') !== settings.excludedHosts.join('\n')) {
      clearTimeout(hostsTimer);
      hostsTimer = undefined;
      hostsText = next.excludedHosts.join('\n');
    }
    next.shelfDensity = cleanDensity(next.shelfDensity);
    next.theme = resolveThemePref(next.theme);
    settings = next;
  }
  onMount(() => {
    void loadDetails();
    return followValue({ getValue: loadSettings, watch: watchSettings }, showStoredSettings,
      () => (ready = true), (error) => void logError('options', error));
  });

  async function loadDetails() {
    // The access may be back already (kept "on every visit"): then the stale request is not shown.
    if (canPickBackupFolder()) void resumeAutoBackupIfAllowed().catch((error) => logError('options', error));
    used = await localBytesInUse().catch(() => 0);
    suggestTopSites = await suggestionsEnabledItem.getValue().catch(() => true);
    void refreshReport().catch(() => {});
    shortcuts = await chrome.commands
      .getAll()
      .then(shortcutRows)
      .catch(() => []);
  }

  let report_text = $state('');
  let errorCount = $state(0);
  let feedbackNote = $state('');

  async function refreshReport() {
    report_text = await collectReport();
    errorCount = (await errorLogItem.getValue()).reduce((n, e) => n + e.count, 0);
  }

  const saveSuggestions = () => suggestionsEnabledItem.setValue(suggestTopSites);

  async function copyReport(note: string) {
    try {
      await refreshReport();
      await navigator.clipboard.writeText(report_text);
      feedbackNote = note;
    } catch (error) {
      feedbackNote = describeSaveError(error);
    }
  }

  async function sendReport() {
    await copyReport(t('feedback.sendHint'));
    try {
      await chrome.tabs.create({ url: FEEDBACK_URL });
    } catch (error) {
      feedbackNote = describeSaveError(error);
    }
  }

  async function saveReport() {
    feedbackNote = ''; // a message from an earlier action must not stand for this one
    try {
      await refreshReport();
      downloadReport(report_text);
    } catch (error) {
      feedbackNote = describeSaveError(error);
    }
  }

  async function clearLog() {
    await Promise.all([clearErrorLog(), clearGestureLog()]);
    feedbackNote = '';
    await refreshReport();
  }

  /** Saves the settings. The sites text is rewritten only when `rewrite` is set: while the user types, it stays as typed. */
  async function save(rewrite = true) {
    // what was pasted may be an address: keep the host name, lower case, without www and repeats
    settings.excludedHosts = normalizeHosts(hostsText.split('\n'));
    if (rewrite) hostsText = settings.excludedHosts.join('\n');
    await updateSettings({ excludedHosts: [...settings.excludedHosts] });
  }

  /** The sites field saves a short pause after the last key, and at once when it loses focus. */
  const HOSTS_SAVE_PAUSE_MS = 400;
  const SAVED_NOTE_MS = 2000;
  let hostsTimer: ReturnType<typeof setTimeout> | undefined;
  let hostsSaved = $state(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  async function saveHosts(rewrite: boolean) {
    clearTimeout(hostsTimer);
    hostsTimer = undefined;
    await save(rewrite);
    hostsSaved = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (hostsSaved = false), SAVED_NOTE_MS);
  }

  function onHostsInput() {
    clearTimeout(hostsTimer);
    hostsTimer = setTimeout(() => void saveHosts(false), HOSTS_SAVE_PAUSE_MS);
  }

  /** A pause that has not ended yet is saved when the page is left, not dropped. */
  function flushHosts() {
    if (hostsTimer !== undefined) void saveHosts(false);
  }

  const saveArchive = () =>
    updateSettings({ autoArchive: settings.autoArchive, autoArchiveAfterHours: Number(settings.autoArchiveAfterHours) });

  let fileInput = $state<HTMLInputElement>();
  /** What the chosen file brings, waiting for the user to say add or replace. */
  let incoming = $state<BackupData | null>(null);
  let report = $state<{ text: string; failed: boolean } | null>(null);

  async function chooseFile() {
    const file = fileInput?.files?.[0];
    if (fileInput) fileInput.value = ''; // so the same file can be chosen again
    incoming = null;
    confirming = null;
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      report = { text: t('backup.errTooBig', formatBytes(MAX_IMPORT_BYTES)), failed: true };
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      void logError('options', error);
      report = { text: t('backup.errFormat'), failed: true };
      return;
    }
    const parsed = parseBackupFile(text);
    if (parsed.ok) {
      incoming = parsed.data;
      report = null;
    } else {
      const reasons = { format: t('backup.errFormat'), version: t('backup.errVersion'), empty: t('backup.errEmpty') };
      report = { text: reasons[parsed.reason], failed: true };
    }
  }

  /** What replacing would remove, shown before it is done (null: nothing asked yet). */
  let confirming = $state<{ sites: number; tabs: number; groups: number } | null>(null);

  async function askReplace() {
    let current: { sites: number; tabs: number; groups: number };
    try {
      current = countOf(await readAll());
    } catch (error) {
      void logError('options', error);
      report = { text: t('backup.failed', describeSaveError(error)), failed: true };
      incoming = null;
      return;
    }
    // with nothing stored there is nothing to lose: no question and no backup
    if (current.sites + current.tabs + current.groups === 0) await runImport('replace', false);
    else confirming = current;
  }

  async function runImport(mode: ImportMode, backupFirst = mode === 'replace') {
    if (!incoming) return;
    const data = $state.snapshot(incoming);
    incoming = null;
    confirming = null;
    try {
      // a replace first hands the current data over as a file, so it can be brought back
      if (backupFirst) await downloadBackup();
      await applyImport(data, mode);
      report = { text: mode === 'merge' ? t('backup.doneMerge') : t('backup.doneReplace'), failed: false };
      used = await localBytesInUse();
    } catch (error) {
      void logError('options', error);
      report = { text: t('backup.failed', describeSaveError(error)), failed: true };
    }
  }

  async function toggleStorageLimit() {
    await updateSettings({ liftStorageLimit: settings.liftStorageLimit });
    used = await localBytesInUse();
  }

  /** Every change of the new-tab layout: computes the next layout from the saved one and stores it. */
  function editLayout(change: (current: Layout) => Layout) {
    const next = change(cleanLayout($state.snapshot(settings.layout)));
    settings.layout = next;
    return updateSettings({ layout: next });
  }

  function blockName(id: BlockId): string {
    switch (id) {
      case 'sites':
        return t('layout.block.sites');
      case 'groups':
        return t('layout.block.groups');
      case 'tabs':
        return t('layout.block.tabs');
      case 'bookmarks':
        return t('layout.block.bookmarks');
    }
  }

  /** Whether the block can move one step up (-1) or down (1) among the blocks of its own place. */
  function canMove(block: BlockLayout, direction: -1 | 1): boolean {
    const place = effectivePlace(layout, block);
    const same = layout.blocks.filter((other) => effectivePlace(layout, other) === place);
    const index = same.findIndex((other) => other.id === block.id);
    return index + direction >= 0 && index + direction < same.length;
  }

  function parsePlace(value: string): Place {
    return value === 'top' ? 'top' : (Number(value) as Place);
  }
</script>

<svelte:window onpagehide={flushHosts} />

<main>
  <header>
    <img src="/icon/96.png" alt="" width="48" height="48" />
    <h1>Tabivore</h1>
  </header>
  <SiteAccessNotice />

  {#if ready}
    <section class="card">
      <h2>{t('options.sectionSwipe')}</h2>
      <label class="switch">
        <input type="checkbox" checked={settings.enabled} onchange={(e) => void updateSettings({ enabled: e.currentTarget.checked })} />
        <span>{t('options.swipeClose')}</span>
      </label>

      <label class="field">
        <span>{t('options.threshold', settings.threshold)}</span>
        <!-- The label follows the drag; storage is written once, on release. -->
        <input
          type="range"
          min="60"
          max="500"
          step="10"
          value={settings.threshold}
          oninput={(e) => (settings.threshold = e.currentTarget.valueAsNumber)}
          onchange={(e) => void updateSettings({ threshold: e.currentTarget.valueAsNumber })}
        />
        <small>{t('options.thresholdHint')}</small>
      </label>

      <div class="field">
        <label class="switch">
          <input type="checkbox" checked={settings.invertDirection} onchange={(e) => void updateSettings({ invertDirection: e.currentTarget.checked })} />
          <span>{t('options.invert')}</span>
        </label>
        <small>{t('options.invertHint')}</small>
      </div>

      <label class="field">
        <span>{t('options.excluded')}</span>
        <textarea
          rows="4"
          bind:value={hostsText}
          oninput={onHostsInput}
          onblur={() => void saveHosts(true)}
          placeholder="figma.com"
        ></textarea>
      </label>
      <small class="saved-note" aria-live="polite">{hostsSaved ? t('options.saved') : ''}</small>
    </section>

    <section class="card">
      <h2>{t('options.sectionShelf')}</h2>
      <div class="field">
        <label class="switch">
          <input
            type="checkbox"
            bind:checked={settings.showShelfOnNewTab}
            onchange={() => updateSettings({ showShelfOnNewTab: settings.showShelfOnNewTab })}
          />
          <span>{t('options.newTabShelf')}</span>
        </label>
        <small>{import.meta.env.FIREFOX ? t('options.newTabShelfHintFirefox') : t('options.newTabShelfHint')}</small>
      </div>
      <div class="field">
        <div><button onclick={() => void openOwnPage('newtab')}>{t('options.openShelf')}</button></div>
        <small>{t('options.openShelfHint')}</small>
      </div>
      <div class="field">
        <label class="switch">
          <input
            type="checkbox"
            bind:checked={settings.stashOnIconClick}
            onchange={() => updateSettings({ stashOnIconClick: settings.stashOnIconClick })}
          />
          <span>{t('options.iconClick')}</span>
        </label>
        <small>{t('options.iconClickHint')}</small>
      </div>

      <div class="field">
        <label class="switch">
          <input
            type="checkbox"
            bind:checked={settings.closeAfterStash}
            onchange={() => updateSettings({ closeAfterStash: settings.closeAfterStash })}
          />
          <span>{t('options.closeAfterStash')}</span>
        </label>
        <small>{t('options.closeAfterStashHint')}</small>
      </div>

      <div class="field">
        <label class="switch">
          <input
            type="checkbox"
            bind:checked={settings.syncGroups}
            onchange={() => updateSettings({ syncGroups: settings.syncGroups })}
          />
          <span>{t('options.syncGroups')}</span>
        </label>
        <small>{t('options.syncGroupsHint')}</small>
      </div>

      <div class="field">
        <label class="switch">
          <input type="checkbox" bind:checked={settings.autoArchive} onchange={saveArchive} />
          <span>{t('options.autoArchive')}</span>
        </label>
        <label class="row indent">
          {t('options.after')}
          <select bind:value={settings.autoArchiveAfterHours} onchange={saveArchive} disabled={!settings.autoArchive}>
            {#each archiveAfterOptions() as option (option.hours)}
              <option value={option.hours}>{option.label}</option>
            {/each}
          </select>
        </label>
        <small>{t('options.archiveHint')}</small>
      </div>

      <div class="field">
        <label class="switch">
          <input type="checkbox" bind:checked={suggestTopSites} onchange={saveSuggestions} />
          <span>{t('options.suggestSites')}</span>
        </label>
        <small>{t('options.suggestSitesHint')}</small>
      </div>

      <div class="field">
        <span id="shortcuts-label">{t('options.shortcuts')}</span>
        <ul class="shortcuts" aria-labelledby="shortcuts-label">
          {#each shortcuts as command (command.name)}
            <li class:unset={command.name === 'stash-tab' && !command.shortcut}>
              <span>{command.description}</span>
              {#if command.shortcut}<kbd>{command.shortcut}</kbd>{:else}<em>{t('options.shortcutNone')}</em>{/if}
            </li>
          {/each}
        </ul>
        {#if stashShortcutMissing}<small class="warn" role="note">{t('options.shortcutMissing')}</small>{/if}
        {#if canOpenShortcuts()}
          <div><button onclick={() => void openShortcutsPage()}>{t('options.shortcutsChange')}</button></div>
        {/if}
      </div>
    </section>

    <section class="card">
      <h2>{t('options.sectionLook')}</h2>
      <div class="field">
        <label class="row between">
          {t('options.language')}
          <select bind:value={settings.language} onchange={() => updateSettings({ language: settings.language })}>
            <option value="auto">{t('options.languageAuto')}</option>
            {#each LANGUAGES as language (language.code)}
              <option value={language.code}>{language.name}</option>
            {/each}
          </select>
        </label>
        <small>{t('options.languageHint')}</small>
      </div>

      <label class="row between">
        {t('options.theme')}
        <select bind:value={settings.theme} onchange={() => updateSettings({ theme: settings.theme })}>
          <optgroup label={t('options.themeGroupSystem')}>
            <option value="auto">{t('options.themeAuto')}</option>
            <option value="light">{t('options.themeLight')}</option>
            <option value="dark">{t('options.themeDark')}</option>
          </optgroup>
          {#each PALETTE_FAMILIES as family (family.name)}
            <optgroup label={family.name}>
              {#each family.palettes as palette (palette.id)}
                <option value={palette.id}>{palette.name}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
      </label>

      <div class="field">
        <h3 class="sub">{t('options.themeCredits')}</h3>
        <small>{t('options.themeCreditsHint')}</small>
        <ul class="credits">
          {#each PALETTE_FAMILIES as family (family.name)}
            <li>
              <a href={family.url} target="_blank" rel="noopener noreferrer">{family.name}</a>
              <span class="muted-text">{family.author} · {family.license}</span>
            </li>
          {/each}
        </ul>
      </div>

      <label class="row between">
        {t('options.timeFormat')}
        <select bind:value={settings.timeFormat} onchange={() => updateSettings({ timeFormat: settings.timeFormat })}>
          <option value="auto">{t('options.timeAuto')}</option>
          <option value="24h">{t('options.time24')}</option>
          <option value="12h">{t('options.time12')}</option>
        </select>
      </label>

      <div class="field">
        <label class="row between">
          {t('options.density')}
          <select bind:value={settings.shelfDensity} onchange={() => updateSettings({ shelfDensity: settings.shelfDensity })}>
            <option value="compact">{t('options.densityCompact')}</option>
            <option value="standard">{t('options.densityStandard')}</option>
            <option value="detailed">{t('options.densityDetailed')}</option>
          </select>
        </label>
        <small>{t('options.densityHint')}</small>
      </div>
    </section>

    <section class="card">
      <h2>{t('layout.title')}</h2>
      <small>{t('layout.hint')}</small>

      <label class="row between">
        {t('layout.columns')}
        <select value={String(layout.columns)} onchange={(event) => void editLayout((current) => setColumns(current, Number(event.currentTarget.value) as ColumnCount))}>
          {#each COLUMN_COUNTS as count (count)}
            <option value={String(count)}>{count}</option>
          {/each}
        </select>
      </label>

      <ul class="layout-blocks">
        {#each layout.blocks as block (block.id)}
          {@const name = blockName(block.id)}
          {@const place = effectivePlace(layout, block)}
          <li class="layout-block" class:off={block.hidden}>
            <strong class="layout-name">{name}</strong>
            <label class="switch">
              <input
                type="checkbox"
                aria-label={`${t('layout.show')}: ${name}`}
                checked={!block.hidden}
                onchange={(event) => void editLayout((current) => toggleBlock(current, block.id, !event.currentTarget.checked))}
              />
              <span>{t('layout.show')}</span>
            </label>
            <label class="row layout-place">
              <span class="visually-hidden">{t('layout.place')}</span>
              <select
                aria-label={`${t('layout.place')}: ${name}`}
                value={String(place)}
                onchange={(event) => void editLayout((current) => placeBlock(current, block.id, parsePlace(event.currentTarget.value)))}
              >
                <option value="top">{t('layout.top')}</option>
                {#each Array.from({ length: layout.columns }, (_, index) => index + 1) as column (column)}
                  <option value={String(column)}>{t('layout.column', column)}</option>
                {/each}
              </select>
            </label>
            <span class="layout-moves">
              <button
                type="button"
                title={t('layout.up', name)}
                aria-label={t('layout.up', name)}
                disabled={!canMove(block, -1)}
                onclick={() => void editLayout((current) => moveBlock(current, block.id, -1))}>↑</button
              >
              <button
                type="button"
                title={t('layout.down', name)}
                aria-label={t('layout.down', name)}
                disabled={!canMove(block, 1)}
                onclick={() => void editLayout((current) => moveBlock(current, block.id, 1))}>↓</button
              >
            </span>
          </li>
        {/each}
      </ul>

      <div class="row">
        <button onclick={() => void editLayout(() => DEFAULT_LAYOUT)}>{t('layout.reset')}</button>
      </div>
    </section>

    <section class="card">
      <h2>{t('options.sectionData')}</h2>
      <div class="field">
        <span>
          {settings.liftStorageLimit
            ? t('options.storageNoLimit', formatBytes(used))
            : t('options.storageLimited', formatBytes(used), formatBytes(STORAGE_SOFT_LIMIT))}
        </span>
        <label class="switch">
          <input type="checkbox" bind:checked={settings.liftStorageLimit} onchange={toggleStorageLimit} />
          <span>{t('options.liftLimit')}</span>
        </label>
        <small>{t('options.liftHint')}</small>
      </div>

      <div class="field">
        <h3 class="sub">{t('backup.title')}</h3>
        <small>{t('backup.hint')}</small>
        <div class="row">
          <button onclick={() => downloadBackup().catch((error) => { report = { text: t('backup.failed', describeSaveError(error)), failed: true }; })}>{t('backup.export')}</button>
          <button onclick={() => fileInput?.click()}>{t('backup.import')}</button>
          <input bind:this={fileInput} type="file" accept=".json,application/json" hidden onchange={chooseFile} />
        </div>

        {#if incoming}
          {@const found = countOf(incoming)}
          <div class="panel">
            <span>{t('backup.found', found.sites, found.tabs, found.groups)}</span>
            {#if confirming}
              <span role="alert">{t('backup.replaceConfirm', confirming.sites, confirming.tabs, confirming.groups)}</span>
              <div class="row">
                <button class="primary" onclick={() => runImport('replace')}>{t('backup.replaceGo')}</button>
                <button onclick={() => (confirming = null)}>{t('common.cancel')}</button>
              </div>
            {:else}
              <div class="row">
                <button class="primary" onclick={() => runImport('merge')}>{t('backup.merge')}</button>
                <button onclick={askReplace}>{t('backup.replace')}</button>
                <button onclick={() => (incoming = null)}>{t('common.cancel')}</button>
              </div>
              <small>{t('backup.replaceHint')}</small>
            {/if}
          </div>
        {/if}
        {#if report}
          <p class="report" class:failed={report.failed} role="status">{report.text}</p>
        {/if}
      </div>

      <!-- Firefox has no folder picker for pages, so the automatic backup is left out there. -->
      {#if canPickBackupFolder()}
      <div class="field">
        <h3 class="sub">{t('backup.autoTitle')}</h3>
        <small>{t('backup.autoHint')}</small>
        {#if auto.value.enabled}
          <span>{t('backup.autoFolder', auto.value.folderName)}</span>
          <span>{auto.value.lastAt ? t('backup.autoLast', formatSavedAt(auto.value.lastAt)) : t('backup.autoNever')}</span>
          {#if auto.value.status === 'needs-access'}
            <p class="report failed" role="alert">{t('backup.autoNeedsAccess')}</p>
            <small>{t('backup.autoEveryVisit')}</small>
          {:else if auto.value.status === 'error'}
            <p class="report failed" role="alert">{t('backup.autoError', auto.value.error ?? '')}</p>
          {/if}
          <div class="row">
            {#if auto.value.status === 'needs-access'}
              <button class="primary" disabled={autoBusy} onclick={() => autoAction(restoreBackupAccess)}>{t('backup.autoAllow')}</button>
            {:else}
              <button disabled={autoBusy} onclick={() => autoAction(() => runAutoBackup({ force: true }))}>{t('backup.autoNow')}</button>
            {/if}
            <button disabled={autoBusy} onclick={() => autoAction(chooseBackupFolder)}>{t('backup.autoChange')}</button>
            <button disabled={autoBusy} onclick={() => autoAction(disableAutoBackup)}>{t('backup.autoOff')}</button>
          </div>
        {:else}
          <div class="row">
            <button disabled={autoBusy} onclick={() => autoAction(chooseBackupFolder)}>{t('backup.autoChoose')}</button>
          </div>
        {/if}
        {#if autoNote}<p class="report failed" role="alert">{autoNote}</p>{/if}
      </div>
      {/if}
    </section>

    <section class="card">
      <h2>{t('feedback.title')}</h2>
      <small>{t('feedback.lead')}</small>
      <div class="row">
        {#if FEEDBACK_URL}<button class="primary" onclick={sendReport}>{t('feedback.send')}</button>{/if}
        <button onclick={() => copyReport(t('feedback.copied'))}>{t('feedback.copy')}</button>
        <button onclick={saveReport}>{t('feedback.save')}</button>
      </div>
      {#if feedbackNote}<p class="report" role="status">{feedbackNote}</p>{/if}
      <details ontoggle={refreshReport}>
        <summary>{t('feedback.show')}</summary>
        <textarea readonly rows="12" value={report_text} aria-label={t('feedback.show')}></textarea>
      </details>
      <div class="row between">
        <span>{t('feedback.errors', errorCount)}</span>
        <button onclick={clearLog} disabled={errorCount === 0}>{t('feedback.clear')}</button>
      </div>
    </section>
  {/if}
</main>

<style>
  /* A sub-heading inside a section: it keeps the look of the old bold label. */
  .sub { margin: 0; font-size: inherit; font-weight: 700; }
  .credits { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .credits li { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .muted-text { color: var(--muted); font-size: 14px; }
  .saved-note { min-height: 1.2em; color: var(--muted); }
</style>
