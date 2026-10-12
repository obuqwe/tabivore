<script lang="ts">
  import { t } from '@/lib/t';
  import { describeSaveError } from '@/lib/shelf';
  import { isTextTarget, isUndoKey, undoKeyShortcut } from '@/lib/platform';
  import { dismissUndo, failure, runUndo, setUndoFocus, setUndoHover, undoOffer } from '@/lib/undo.svelte';

  // Mounted once by the new tab page (App.svelte), not by the shelf blocks; the offers themselves come from undo.svelte.ts.
  const undo = () => runUndo(describeSaveError);

  /** The label of the button: "Retry" after a failed try, "Undo (3)" while more removals wait in line. */
  const label = $derived.by(() => {
    const offer = undoOffer.value;
    if (offer?.failed) return t('undo.retry');
    return undoOffer.count > 1 ? t('undo.undoMany', undoOffer.count) : t('undo.undo');
  });

  /** Cmd+Z / Ctrl+Z undoes the removal on screen, unless a text field has the focus (it keeps its own undo). */
  function onWindowKey(event: KeyboardEvent) {
    if (!undoOffer.value || event.defaultPrevented || !isUndoKey(event) || isTextTarget(event.target)) return;
    event.preventDefault();
    void undo();
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<!--
  The offers are a live region: the newest is announced when it appears. It is a plain row of buttons, so the
  keyboard reaches it by Tab; Escape closes it from inside. The time is paused while the pointer or the focus
  is on it (each held separately). A failure is a separate alert, so it is not hidden by the offer.
-->
<div class="undo">
  <div role="status" aria-live="polite">
    {#if undoOffer.value}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_static_element_interactions -->
    <div
      class="toast card"
      onmouseenter={() => setUndoHover(true)}
      onmouseleave={() => setUndoHover(false)}
      onfocusin={() => setUndoFocus(true)}
      onfocusout={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setUndoFocus(false);
      }}
      onkeydown={(e) => e.key === 'Escape' && dismissUndo()}
    >
      <span class="msg">{undoOffer.value.message}</span>
      <span aria-hidden="true">·</span>
      <button class="link-btn" aria-keyshortcuts={undoKeyShortcut()} aria-disabled={undoOffer.busy} onclick={undo}>{label}</button>
    </div>
    {/if}
  </div>
  {#if failure.value}
    {#key failure.id}
      <div class="toast card error" role="alert">{failure.value}</div>
    {/key}
  {/if}
</div>

<style>
  .undo { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 20; max-width: calc(100vw - 32px); display: grid; gap: 8px; }
  .toast { display: flex; align-items: center; gap: 8px; padding: 8px 12px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); }
  .msg { overflow-wrap: anywhere; }
  .link-btn { border: 0; background: transparent; padding: 4px 6px; font-weight: 700; color: var(--accent); }
  .error { color: var(--danger); }
</style>
