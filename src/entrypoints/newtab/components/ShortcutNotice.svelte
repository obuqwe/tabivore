<script lang="ts">
  import { t } from '@/lib/t';
  import { shortcutOf } from '@/lib/shortcuts';
  import { canOpenShortcuts, openShortcutsPage } from '@/lib/shortcuts-page';
  import { shortcutNoticeHiddenItem } from '@/lib/shortcut-notice';
  import { stored } from '@/lib/stored.svelte';

  const hidden = stored(shortcutNoticeHiddenItem, false);
  /** The browser answered and the stash command has no keys. Chrome leaves a suggested key unset when another extension holds it. */
  let unset = $state(false);

  $effect(() => {
    let alive = true;
    // Only a reminder: a browser without the API, or a refusal, shows nothing.
    try {
      void Promise.resolve(chrome.commands?.getAll())
        .then((all) => {
          if (alive && Array.isArray(all)) unset = shortcutOf(all, 'stash-tab') === '';
        })
        .catch(() => {});
    } catch {
      // no commands API
    }
    return () => {
      alive = false;
    };
  });

  const shown = $derived(unset && hidden.ready && !hidden.value && canOpenShortcuts());
</script>

{#if shown}
  <div class="card notice" role="status">
    <span class="grow">{t('shortcutNotice.text')}</span>
    <button onclick={() => void openShortcutsPage()}>{t('shortcutNotice.set')}</button>
    <button class="plain" onclick={() => void shortcutNoticeHiddenItem.setValue(true)}>{t('shortcutNotice.hide')}</button>
  </div>
{/if}

<style>
  .notice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 8px 12px; margin: 0 auto; width: min(560px, 100%); }
  .grow { flex: 1 1 14rem; min-width: 0; }
  .plain { border-color: transparent; color: var(--muted); }
</style>
