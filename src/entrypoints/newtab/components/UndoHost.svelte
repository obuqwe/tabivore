<script lang="ts">
  import { t } from '@/lib/t';
  import { describeSaveError } from '@/lib/shelf';
  import { isTextTarget, isUndoKey, undoKeyShortcut } from '@/lib/platform';
  import { dismissUndo, failure, holdUndo, releaseUndo, runUndo, undoOffer } from '@/lib/undo.svelte';

  // Shown once per page (see Shelf); the offer itself comes from undo.svelte.ts.
  const undo = () => runUndo(describeSaveError);

  /** Cmd+Z / Ctrl+Z undoes the removal on screen, unless a text field has the focus (it keeps its own undo). */
  function onWindowKey(event: KeyboardEvent) {
    if (!undoOffer.value || event.defaultPrevented || !isUndoKey(event) || isTextTarget(event.target)) return;
    event.preventDefault();
    void undo();
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!--
  A live region: the offer is announced when it appears. It is a plain row of buttons, so the keyboard
  reaches it by Tab; Escape closes it from inside. The time is paused while the pointer or focus is on it.
-->
<div
  class="undo"
  role="status"
  aria-live="polite"
  onmouseenter={holdUndo}
  onmouseleave={releaseUndo}
  onfocusin={holdUndo}
  onfocusout={releaseUndo}
  onkeydown={(e) => e.key === 'Escape' && dismissUndo()}
>
  {#if undoOffer.value}
    {#key undoOffer.value.id}
      <div class="toast card">
        <span class="msg">{undoOffer.value.message}</span>
        <span aria-hidden="true">·</span>
        <button class="link-btn" aria-keyshortcuts={undoKeyShortcut()} onclick={undo}>{t('undo.undo')}</button>
      </div>
    {/key}
  {:else if failure.value}
    <div class="toast card error">{failure.value}</div>
  {/if}
</div>

<style>
  .undo { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 20; max-width: calc(100vw - 32px); }
  .toast { display: flex; align-items: center; gap: 8px; padding: 8px 12px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); }
  .msg { overflow-wrap: anywhere; }
  .link-btn { border: 0; background: transparent; padding: 4px 6px; font-weight: 700; color: var(--accent); }
  .error { color: var(--danger); }
</style>
