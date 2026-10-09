<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '@/lib/t';
  import { openOwnPage } from '@/lib/own-page';
  import { shortcutOf } from '@/lib/shortcuts';

  let keys = $state({ stash: '', group: '' });

  onMount(async () => {
    const commands = await chrome.commands.getAll();
    keys = { stash: shortcutOf(commands, 'stash-tab'), group: shortcutOf(commands, 'stash-group') };
  });

  const openShortcuts = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
</script>

<main>
  <header>
    <img src="/icon/96.png" alt="" width="48" height="48" />
    <h1>{t('welcome.title')}</h1>
  </header>
  <p class="lead">{t('welcome.lead')}</p>

  <section class="card" aria-labelledby="w-swipe">
    <h2 id="w-swipe">{t('welcome.swipeTitle')}</h2>
    <p>{t('welcome.swipeText')}</p>
  </section>

  <section class="card" aria-labelledby="w-stash">
    <h2 id="w-stash">{t('welcome.stashTitle')}</h2>
    <p>{t('welcome.stashIcon')}</p>
    <p>
      {#if keys.stash}
        {t('welcome.stashKey')} <kbd>{keys.stash}</kbd>{#if keys.group}; {t('welcome.groupKey')} <kbd>{keys.group}</kbd>{/if}.
      {:else}
        {t('welcome.noKey')}
      {/if}
    </p>
    <div><button onclick={openShortcuts}>{t('options.shortcutsChange')}</button></div>
  </section>

  <section class="card" aria-labelledby="w-quote">
    <h2 id="w-quote">{t('welcome.quoteTitle')}</h2>
    <p>{t('welcome.quoteText')}</p>
  </section>

  <section class="card" aria-labelledby="w-once">
    <h2 id="w-once">{t('welcome.onceTitle')}</h2>
    <p>{t('welcome.onceText')}</p>
  </section>

  <section class="card" aria-labelledby="w-shelf">
    <h2 id="w-shelf">{t('welcome.shelfTitle')}</h2>
    <p>{t('welcome.shelfText')}</p>
    <div class="row">
      <button class="primary" onclick={() => void openOwnPage('newtab')}>{t('welcome.openShelf')}</button>
      <button onclick={() => void chrome.runtime.openOptionsPage()}>{t('welcome.openSettings')}</button>
    </div>
  </section>
</main>

<style>
  p { margin: 0; }
  .lead { color: var(--muted); margin: 0; }
</style>
