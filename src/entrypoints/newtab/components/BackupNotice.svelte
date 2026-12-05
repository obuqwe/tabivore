<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '@/lib/t';
  import { autoBackupItem, canPickBackupFolder, DEFAULT_AUTO_BACKUP, restoreBackupAccess, resumeAutoBackupIfAllowed } from '@/lib/auto-backup';
  import { shouldAskForAccess } from '@/lib/auto-backup-core';
  import { logError } from '@/lib/error-log';
  import { describeSaveError } from '@/lib/shelf';
  import { stored } from '@/lib/stored.svelte';

  const backup = stored(autoBackupItem, DEFAULT_AUTO_BACKUP);
  // Not on the first morning after a restart: the notice waits a few days without a backup (see auto-backup-core).
  const paused = $derived(shouldAskForAccess(backup.value, Date.now()));

  // No gesture here, so no prompt: only a quiet check whether the browser has given the access back.
  onMount(() => {
    if (canPickBackupFolder()) void resumeAutoBackupIfAllowed().catch((error) => logError('newtab', error));
  });

  /** A click is the user gesture the browser wants before the folder may be written to again. */
  let busy = $state(false);
  let failure = $state('');
  $effect(() => {
    if (backup.value.status === 'ok') failure = '';
  });
  async function allow() {
    if (busy) return;
    busy = true;
    failure = '';
    try {
      if (await restoreBackupAccess() === 'error') failure = t('backup.autoError', (await autoBackupItem.getValue()).error ?? '');
    } catch (error) {
      failure = t('backup.autoError', describeSaveError(error));
      void logError('newtab', error);
    } finally {
      busy = false;
    }
  }
</script>

{#if canPickBackupFolder() && failure}<p class="card notice error" role="alert">{failure}</p>{/if}
{#if canPickBackupFolder() && paused}
  <div class="card notice" role="status">
    <span class="grow">
      {t('backup.autoNotice', backup.value.folderName)}
      <small>{t('backup.autoEveryVisit')}</small>
    </span>
    <button disabled={busy} onclick={allow}>{t('backup.autoAllow')}</button>
  </div>
{/if}

<style>
  .notice { display: flex; align-items: center; gap: 10px; padding: 8px 12px; margin: 0 auto; width: min(560px, 100%); }
  .grow { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .error { color: var(--danger); }
</style>
