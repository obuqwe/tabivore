import { NOTE_MAX } from './limits';
import type { NoteTexts } from './messages';
import { placeNear, type Anchor } from './place-near';

const STYLE = `
:host { all: initial; }
.card {
  width: 100%; box-sizing: border-box;
  display: grid; gap: 10px; padding: 14px;
  font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif;
  color: light-dark(#1d1d1f, #f5f5f7); background: light-dark(#fff, #2a2a2d);
  border: 1px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14)); border-radius: 12px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
}
h3 { margin: 0; font-size: 14px; font-weight: 500; }
blockquote {
  margin: 0; padding: 6px 10px; max-height: 120px; overflow: auto;
  border-left: 3px solid light-dark(#0a74ff, #4d9bff);
  background: light-dark(rgba(10, 116, 255, 0.06), rgba(77, 155, 255, 0.12));
  font-style: italic; white-space: pre-wrap;
}
textarea {
  font: inherit; color: inherit; background: transparent; resize: vertical;
  min-height: 64px; padding: 8px; box-sizing: border-box; width: 100%;
  border: 1px solid light-dark(rgba(0, 0, 0, 0.22), rgba(255, 255, 255, 0.28)); border-radius: 8px;
}
textarea:focus { outline: 2px solid #0a74ff; outline-offset: 0; border-color: transparent; }
.actions { display: flex; align-items: center; gap: 8px; }
.hint { flex: 1; color: #8a8a8f; font-size: 12px; }
button {
  font: inherit; cursor: pointer; padding: 4px 12px; border-radius: 8px;
  color: inherit; background: transparent;
  border: 1px solid light-dark(rgba(0, 0, 0, 0.22), rgba(255, 255, 255, 0.28));
}
button.primary { color: #fff; background: #0860d4; border-color: #0860d4; }
.error { margin: 0; color: light-dark(#b9362d, #ff6a5e); }
.done { color: #34a853; }
.warn { color: light-dark(#8a5300, #ffb74d); }
`;

const WIDTH = 360;

export interface NoteDialogOptions {
  quote: string;
  texts: NoteTexts;
  /** The CSS `color-scheme` to render in. Resolved by the sender: this file runs in web pages and must not pull in the palettes. */
  colorScheme: string;
  /** Where the quote is on screen; the card opens next to it. Without it the card sits top right. */
  anchor?: Anchor;
  /** Resolves to an error message, or undefined when the tab was stashed. */
  onsave: (note: string) => Promise<string | undefined>;
}

let current: (() => void) | undefined;

/** Small card in the page's top-right corner: the selected quote plus a note to stash with it. */
export function closeNoteDialog(): void {
  current?.();
}

export function openNoteDialog({ quote, anchor, texts, colorScheme, onsave }: NoteDialogOptions): void {
  closeNoteDialog();
  if (!(document.documentElement instanceof HTMLElement)) return;
  // Where the keyboard was, to give it back when the card goes away.
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const host = document.createElement('div');
  const width = Math.min(WIDTH, window.innerWidth - 32);
  // Hidden until placed, so it never flashes at the wrong spot.
  host.style.cssText = `all: initial; position: fixed; top: 0; left: 0; width: ${width}px; z-index: 2147483647; visibility: hidden; color-scheme: ${colorScheme};`;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = STYLE;

  const card = document.createElement('div');
  card.className = 'card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', texts.title);

  const title = document.createElement('h3');
  title.textContent = texts.title;
  card.append(title);

  if (quote) {
    const block = document.createElement('blockquote');
    block.textContent = quote;
    card.append(block);
  }

  const note = document.createElement('textarea');
  note.placeholder = texts.placeholder;
  note.maxLength = NOTE_MAX;
  note.setAttribute('aria-label', texts.label);

  const error = document.createElement('p');
  error.className = 'error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = texts.hint;
  const cancel = document.createElement('button');
  cancel.textContent = texts.cancel;
  const save = document.createElement('button');
  save.className = 'primary';
  save.textContent = texts.stash;
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(hint, cancel, save);

  card.append(note, error, actions);
  shadow.append(style, card);
  document.documentElement.append(host);
  place(host, width, anchor);
  note.focus({ preventScroll: true });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const hadFocus = document.activeElement === host;
    host.remove();
    if (current === close) current = undefined;
    // Only when focus was in the card: if the user clicked elsewhere meanwhile, leave it there.
    if (hadFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  };
  current = close;

  async function submit() {
    if (closed || save.disabled) return;
    save.disabled = true;
    const problem = await onsave(note.value).catch(() => texts.failed);
    if (closed) return;
    if (problem) {
      error.textContent = problem;
      error.hidden = false;
      save.disabled = false;
      return;
    }
    hint.textContent = texts.saved;
    hint.classList.add('done');
    setTimeout(close, 700);
  }

  cancel.addEventListener('click', close);
  save.addEventListener('click', () => void submit());
  // Keep the page's own shortcuts (j/k, /, s…) away from what is typed here.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  // Typed text is not thrown away by one stray Escape: the first one asks (in the hint line), the second closes.
  let discardAsked = false;
  const resetDiscard = () => {
    if (!discardAsked) return;
    discardAsked = false;
    hint.textContent = texts.hint;
    hint.classList.remove('warn');
  };
  note.addEventListener('input', resetDiscard);
  host.addEventListener('keydown', (event) => {
    // Escape that ends an IME composition (Japanese, Chinese…) belongs to the IME, not to the dialog.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      if (note.value.trim() !== '' && !discardAsked) {
        discardAsked = true;
        hint.textContent = texts.discard;
        hint.classList.add('warn');
        return;
      }
      close();
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!event.repeat) void submit();
    }
    // aria-modal: keep Tab inside the card instead of letting it wander into the page behind.
    if (event.key === 'Tab') {
      const order: HTMLElement[] = [note, cancel, save].filter((el) => !el.disabled);
      const index = order.indexOf(shadow.activeElement as HTMLElement);
      const next = event.shiftKey ? index <= 0 : index === order.length - 1;
      if (next && order.length > 0) {
        event.preventDefault();
        order[event.shiftKey ? order.length - 1 : 0]?.focus();
      }
    }
  });
}

/**
 * Next to the quote and moving with the page when it scrolls; top right when the quote's position
 * is unknown. The host is sized by its card, so measure it before choosing the spot.
 */
function place(host: HTMLElement, width: number, anchor: Anchor | undefined) {
  if (!anchor) {
    host.style.cssText += ' top: 16px; left: auto; right: 16px;';
  } else {
    const { top, left } = placeNear(anchor, { width, height: host.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    host.style.position = 'absolute';
    host.style.top = `${top + window.scrollY}px`;
    host.style.left = `${left + window.scrollX}px`;
  }
  host.style.visibility = 'visible';
}
