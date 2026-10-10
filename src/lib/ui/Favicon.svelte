<script lang="ts">
  import { hueIndex, letterOf, domainOf } from '@/lib/shelf';

  let { url, title = '', size = 24 }: { url: string; title?: string; size?: number } = $props();

  // The address that failed to load, not a flag: a new url is a new try without any reset.
  let failedSrc = $state('');

  const src = $derived.by(() => {
    const icon = new URL(chrome.runtime.getURL('/_favicon/'));
    icon.searchParams.set('pageUrl', url);
    icon.searchParams.set('size', String(size * 2));
    return icon.toString();
  });

  const failed = $derived(failedSrc === src);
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
