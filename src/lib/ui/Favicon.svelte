<script lang="ts">
  import { hueIndex, letterOf, domainOf } from '@/lib/shelf';
  import { keptIcon } from '@/lib/site-icons.svelte';

  let { url, title = '', size = 24 }: { url: string; title?: string; size?: number } = $props();

  // The address that failed to load, not a flag: a new url is a new try without any reset.
  let failedSrc = $state('');

  const src = $derived.by(() => {
    // Firefox has no _favicon page: the icon the extension kept for the site, or the letter.
    if (import.meta.env.FIREFOX) return keptIcon(url) ?? '';
    const icon = new URL(chrome.runtime.getURL('/_favicon/'));
    icon.searchParams.set('pageUrl', url);
    icon.searchParams.set('size', String(size * 2));
    return icon.toString();
  });

  const failed = $derived(!src || failedSrc === src);
</script>

<span
  class="fav {failed ? `letter-${hueIndex(domainOf(url))}` : ''}"
  style="width:{size}px;height:{size}px;font-size:{Math.round(size * 0.5)}px"
>
  {#if failed}
    {letterOf(title, url)}
  {:else}
    <img {src} alt="" draggable="false" loading="lazy" onerror={() => (failedSrc = src)} />
  {/if}
</span>
