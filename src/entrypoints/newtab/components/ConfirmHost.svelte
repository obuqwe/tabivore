<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '@/lib/t';
  import { pending, resolvePending } from '@/lib/confirm.svelte';

  // Shown once per page (see Shelf); the question itself comes from confirm.svelte.ts.
  let dialog: HTMLDialogElement;
  let dontAsk = $state(false);
  // The control that asked for the question (the delete button), focused again once the dialog closes.
  let opener: HTMLElement | null = null;

  $effect(() => {
    const open = pending.value !== null;
    if (open && !dialog.open) {
      dontAsk = false;
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      // Cancel is the safe default: focus it rather than the first control.
      void tick().then(() => dialog.querySelector<HTMLButtonElement>('.cancel')?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  });
</script>

<!-- The question itself is the dialog's name: there is no separate heading. -->
<dialog
  bind:this={dialog}
  aria-labelledby="confirm-message"
  onclose={() => {
    if (pending.value) void resolvePending(false, false);
    opener?.focus();
    opener = null;
  }}
  onclick={(e) => e.target === dialog && void resolvePending(false, false)}
>
  {#if pending.value}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void resolvePending(true, dontAsk);
      }}
    >
      <p id="confirm-message" class="message">{pending.value.message}</p>
      <label class="check">
        <input type="checkbox" bind:checked={dontAsk} />
        {t('confirm.dontAsk')}
      </label>
      <div class="actions">
        <span class="spacer"></span>
        <button type="button" class="cancel" onclick={() => void resolvePending(false, false)}>{t('common.cancel')}</button>
        <button type="submit" class="danger-solid">{t('common.delete')}</button>
      </div>
    </form>
  {/if}
</dialog>

<style>
  dialog {
    width: min(380px, calc(100vw - 32px)); padding: 0;
    color: var(--text); background: var(--card);
    border: 1px solid var(--border); border-radius: 12px;
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
  form { display: grid; gap: 12px; padding: 18px; }
  .message { margin: 0; font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
  .check { display: flex; align-items: center; justify-content: flex-start; gap: 8px; color: var(--secondary); }
  .check input { flex: none; width: auto; margin: 0; padding: 0; }
  .actions { display: flex; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .danger-solid { background: var(--danger); border-color: var(--danger); color: var(--on-solid); }
  .danger-solid:hover { background: var(--danger); filter: brightness(1.1); }
</style>
