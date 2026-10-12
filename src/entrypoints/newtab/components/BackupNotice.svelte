<script lang="ts">
  import { t } from '@/lib/t';
  import { autoBackupItem, DEFAULT_AUTO_BACKUP, restoreBackupAccess } from '@/lib/auto-backup';
  import { logError } from '@/lib/error-log';
  import { stored } from '@/lib/stored.svelte';

  const state = stored(autoBackupItem, DEFAULT_AUTO_BACKUP);
  const paused = $derived(state.value.enabled && state.value.status === 'needs-access');

  /** A click is the user gesture the browser wants before the folder may be written to again. */
  async function allow() {
    try {
      await restoreBackupAccess();
    } catch (error) {
      void logError('newtab', error);
    }
  }
</script>

{#if paused}
  <div class="card notice" role="status">
    <span class="grow">{t('backup.autoNotice', state.value.folderName)}</span>
    <button onclick={allow}>{t('backup.autoAllow')}</button>
  </div>
{/if}

<style>
  .notice { display: flex; align-items: center; gap: 10px; padding: 8px 12px; margin: 0 auto; width: min(560px, 100%); }
  .grow { flex: 1; min-width: 0; }
</style>
