<script lang="ts">
  import { announcement } from '@/lib/announce.svelte';
</script>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement.value}</div>

<style>
  .sr-only {
    position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
</style>
