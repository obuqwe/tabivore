<script lang="ts">
  import { hueIndex, letterOf, domainOf } from '@/lib/shelf';

  let { url, title = '', size = 24 }: { url: string; title?: string; size?: number } = $props();

  let failed = $state(false);

  const src = $derived.by(() => {
    const icon = new URL(chrome.runtime.getURL('/_favicon/'));
    icon.searchParams.set('pageUrl', url);
    icon.searchParams.set('size', String(size * 2));
    return icon.toString();
  });
</script>

<span
  class="fav {failed ? `letter-${hueIndex(domainOf(url))}` : ''}"
  style="width:{size}px;height:{size}px;font-size:{Math.round(size * 0.5)}px"
>
  {#if failed}
    {letterOf(title, url)}
  {:else}
    <img {src} alt="" draggable="false" onerror={() => (failed = true)} />
  {/if}
</span>
