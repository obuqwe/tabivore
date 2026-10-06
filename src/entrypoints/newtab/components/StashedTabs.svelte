<script lang="ts">
  import { t } from '@/lib/t';
  import { logError } from '@/lib/error-log';
  import { clip, describeSaveError, domainOf, formatFullDate, formatSavedAt, NOTE_MAX, removeById } from '@/lib/shelf';
  import { submitKeyLabel } from '@/lib/platform';
  import { stashedTabsItem, updateItem } from '@/lib/shelf-storage';
  import { stored } from '@/lib/stored.svelte';
  import Favicon from '@/lib/ui/Favicon.svelte';
  import Icon from '@/lib/ui/Icon.svelte';

  const tabs = stored(stashedTabsItem, []);

  /** Entries whose quote and note are shown in full; the rest show a one-line preview. */
  let opened = $state<string[]>([]);
  let editing = $state<string | null>(null);
  let draft = $state('');
  let error = $state('');

  const toggle = (id: string) => (opened = opened.includes(id) ? opened.filter((x) => x !== id) : [...opened, id]);

  const remove = (id: string) => void updateItem(stashedTabsItem, (list) => removeById(list, id));

  function edit(id: string, note: string | undefined) {
    editing = id;
    draft = note ?? '';
    error = '';
    if (!opened.includes(id)) opened = [...opened, id];
  }

  async function saveNote(id: string) {
    const note = clip(draft, NOTE_MAX);
    try {
      await updateItem(stashedTabsItem, (list) =>
        list.map((t) => {
          if (t.id !== id) return t;
          const { note: _old, ...rest } = t;
          return note ? { ...rest, note } : rest;
        }),
      );
      editing = null;
    } catch (e) {
      void logError('newtab', e);
      error = describeSaveError(e);
    }
  }

  const focusOnMount = (node: HTMLTextAreaElement) => {
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  };
</script>

{#if tabs.value.length > 0}
  <div class="muted label">{t('stashed.title')}</div>
  <div>
    {#each tabs.value as tab (tab.id)}
      <div class="item">
        <div class="row">
          <a class="grow link" href={tab.url}>
            <Favicon url={tab.url} title={tab.title} size={24} />
            <span class="grow">
              <span class="ellipsis block">{tab.title}</span>
              <span class="muted ellipsis block" title={formatFullDate(tab.savedAt)}>
                {domainOf(tab.url)} · {formatSavedAt(tab.savedAt)}{tab.source === 'auto' ? ` · ${t('stashed.auto')}` : ''}
              </span>
            </span>
          </a>
          <button
            class="icon remove"
            aria-label={tab.note ? t('stashed.editNote') : t('stashed.addNote')}
            onclick={() => edit(tab.id, tab.note)}
          >
            <Icon name="pencil" size={13} />
          </button>
          <button class="icon remove" aria-label={t('stashed.remove')} onclick={() => remove(tab.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>

        {#if tab.quote || tab.note}
          <button
            class="peek"
            aria-expanded={opened.includes(tab.id)}
            onclick={() => toggle(tab.id)}
            title={opened.includes(tab.id) ? t('stashed.collapse') : t('stashed.expand')}
          >
            <Icon name={opened.includes(tab.id) ? 'chevron-down' : 'chevron-right'} size={12} />
            {#if tab.quote}<span class="chip">{t('stashed.quote')}</span>{/if}
            {#if tab.note}<span class="chip">{t('stashed.note')}</span>{/if}
            {#if !opened.includes(tab.id)}
              <span class="preview ellipsis">{tab.note ?? tab.quote}</span>
            {/if}
          </button>
        {/if}

        {#if opened.includes(tab.id)}
          {#if tab.quote}
            <blockquote class="quote">{tab.quote}</blockquote>
          {/if}

          {#if editing === tab.id}
            <div class="editor">
              <textarea
                bind:value={draft}
                use:focusOnMount
                maxlength={NOTE_MAX}
                placeholder={t('note.placeholder')}
                aria-label={t('note.label')}
                onkeydown={(e) => {
                  if (e.key === 'Escape') editing = null;
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveNote(tab.id);
                }}
              ></textarea>
              {#if error}<p class="error" role="alert">{error}</p>{/if}
              <div class="actions">
                <span class="muted">{t('stashed.counter', draft.length, NOTE_MAX, submitKeyLabel())}</span>
                <button onclick={() => (editing = null)}>{t('common.cancel')}</button>
                <button class="primary" onclick={() => saveNote(tab.id)}>{t('common.save')}</button>
              </div>
            </div>
          {:else if tab.note}
            <p class="note">{tab.note}</p>
          {/if}
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .label { margin: 4px 0 4px 8px; }
  .block { display: block; }
  .item { border-radius: 8px; }
  .link { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .peek {
    display: flex; align-items: center; gap: 6px; width: calc(100% - 42px); margin: -4px 8px 4px 42px;
    border: 0; padding: 2px 4px; text-align: left; color: var(--muted); font-size: 12px;
  }
  .peek:hover { color: var(--text); background: var(--hover); }
  .chip { flex: none; border: 1px solid var(--border-strong); border-radius: 10px; padding: 0 7px; font-size: 11px; }
  .preview { min-width: 0; color: var(--secondary); }
  .quote, .note, .editor { margin: 0 8px 8px 42px; }
  .quote {
    padding: 2px 8px; border-left: 3px solid var(--accent); max-height: 160px; overflow: auto;
    color: var(--secondary); font-style: italic; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .note { max-height: 200px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  .editor { display: grid; gap: 6px; }
  textarea {
    font: inherit; color: var(--text); background: var(--card); resize: vertical; min-height: 60px;
    border: 1px solid var(--border-strong); border-radius: 8px; padding: 8px;
  }
  .actions { display: flex; align-items: center; gap: 8px; }
  .actions .muted { flex: 1; }
  .primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .primary:hover { background: var(--accent); filter: brightness(1.1); }
  .error { margin: 0; color: var(--danger); }
</style>
