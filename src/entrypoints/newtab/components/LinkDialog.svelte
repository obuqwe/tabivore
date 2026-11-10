<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '@/lib/t';
  import { domainOf, normalizeLinkUrl, type StashedGroupTab } from '@/lib/shelf';

  let {
    link,
    onsave,
    oncancel,
  }: {
    link: StashedGroupTab;
    /** Resolves to an error message to show, or nothing when the change was saved. */
    onsave: (link: StashedGroupTab) => Promise<string | undefined>;
    oncancel: () => void;
  } = $props();

  // The dialog is mounted per edit, so the form starts from the link it was opened for.
  // svelte-ignore state_referenced_locally
  let title = $state(link.title);
  // svelte-ignore state_referenced_locally
  let url = $state(link.url);
  let error = $state('');
  let dialog: HTMLDialogElement;
  /** Did the press begin on the backdrop? Selecting text inside and releasing outside must not close the dialog. */
  let pressedOnBackdrop = false;
  // The dialog is mounted per edit and removed on save, cancel and Escape alike, so focus returns here on destroy.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  $effect(() => dialog.showModal());

  onDestroy(() => {
    if (opener?.isConnected) opener.focus();
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const address = normalizeLinkUrl(url);
    if (!address) {
      error = t('err.enterAddress');
      return;
    }
    error = (await onsave({ url: address, title: title.trim() || domainOf(address) })) ?? '';
  }
</script>

<dialog bind:this={dialog} aria-labelledby="link-dialog-title" onclose={oncancel}
  onpointerdown={(e) => (pressedOnBackdrop = e.target === dialog)}
  onclick={(e) => {
    if (e.target === dialog && pressedOnBackdrop) oncancel();
    pressedOnBackdrop = false;
  }}
>
  <form onsubmit={submit}>
    <h3 id="link-dialog-title">{t('link.edit')}</h3>
    <label>
      {t('site.address')}
      <input type="text" bind:value={url} oninput={() => (error = '')} autocomplete="off" />
    </label>
    <label>
      {t('site.name')}
      <input type="text" bind:value={title} autocomplete="off" />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <span class="spacer"></span>
      <button type="button" onclick={oncancel}>{t('common.cancel')}</button>
      <button type="submit" class="primary">{t('common.save')}</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(380px, calc(100vw - 32px)); padding: 0;
    color: var(--text); background: var(--card);
    border: 1px solid var(--border); border-radius: 12px;
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
  form { display: grid; gap: 12px; padding: 18px; }
  h3 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 800; }
  label { display: grid; gap: 4px; color: var(--secondary); }
  .error { margin: 0; color: var(--danger); }
  .actions { display: flex; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .primary { background: var(--accent-solid); border-color: var(--accent-solid); color: var(--on-solid); }
  .primary:hover { background: var(--accent-solid); filter: brightness(1.1); }
</style>
