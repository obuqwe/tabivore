<script lang="ts">
  import { t } from '@/lib/t';
  import { stashedGroupsItem, stashedTabsItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import GroupCard from './GroupCard.svelte';
  import OpenGroups from './OpenGroups.svelte';
  import StashedTabs from './StashedTabs.svelte';

  const groups = stored(stashedGroupsItem, []);
  const tabs = stored(stashedTabsItem, []);

  let message = $state('');
  let shortcut = $state('');
  let timer: ReturnType<typeof setTimeout>;

  function showError(text: string) {
    message = text;
    clearTimeout(timer);
    timer = setTimeout(() => (message = ''), 4000);
  }

  $effect(() => {
    void chrome.commands.getAll().then((all) => {
      shortcut = all.find((c) => c.name === 'stash-tab')?.shortcut ?? '';
    });
    return () => clearTimeout(timer);
  });

  const isEmpty = $derived(groups.ready && tabs.ready && groups.value.length === 0 && tabs.value.length === 0);
</script>

<section aria-labelledby="shelf-title">
  <h2 id="shelf-title"><Icon name="archive" size={15} />{t('shelf.title')}</h2>

  <OpenGroups onerror={showError} />

  {#if message}<p class="error" role="alert">{message}</p>{/if}

  <div class="groups">
    {#each groups.value as group (group.id)}
      <GroupCard {group} onerror={showError} />
    {/each}
  </div>

  <StashedTabs />

  {#if isEmpty}
    <p class="empty">{shortcut ? t('shelf.emptyWithShortcut', shortcut) : t('shelf.empty')}</p>
  {/if}
</section>

<style>
  .groups { display: grid; gap: 8px; margin-bottom: 12px; }
  .groups:empty { margin: 0; }
  .error { margin: 0 0 8px; color: var(--danger); }
</style>
