<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '@/lib/t';
  import { logError } from '@/lib/error-log';
  import { linkKind } from '@/lib/open-link';
  import { notifyFailure } from '@/lib/undo.svelte';

  let { url, class: className = '', children }: { url: string; class?: string; children: Snippet } = $props();

  const kind = $derived(linkKind(url));

  /** Pages the browser keeps to itself (chrome:, file:, about:) cannot be a link of an extension page: open them by the tabs API. */
  async function open(event: MouseEvent) {
    if (kind !== 'browser') return;
    if (event.type === 'auxclick' && event.button !== 1) return;
    event.preventDefault();
    const background = event.type === 'auxclick' || event.metaKey || event.ctrlKey || event.shiftKey;
    try {
      if (background) await chrome.tabs.create({ url, active: false });
      else await chrome.tabs.update({ url });
    } catch (error) {
      void logError('newtab', error);
      notifyFailure(t('bookmarks.cantOpen'));
    }
  }
</script>

{#if kind === 'blocked'}
  <!-- code in an address (a bookmarklet, data:) is not run from here; the click says so -->
  <button class="{className} blocked" title={t('bookmarks.cantOpenTitle')} onclick={() => notifyFailure(t('bookmarks.cantOpen'))}>
    {@render children()}
  </button>
{:else}
  <a class={className} href={url} title={url} onclick={open} onauxclick={open}>
    {@render children()}
  </a>
{/if}

<style>
  .blocked { width: 100%; border: 0; text-align: left; border-radius: 8px; }
</style>
