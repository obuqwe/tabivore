/**
 * Keyboard focus on the shelf when entries come and go. A removed entry takes the focus with it (it falls
 * to the page), so before a removal we pick the entry that will be next to the gap, and after it, once the
 * list is drawn again, put the focus on the same control of that entry. The entries are found by the
 * `data-shelf-kind` / `data-shelf-id` attributes of their containers, the controls by `data-act`.
 */

type Kind = 'tab' | 'group';

const FRAMES = 40;
const esc = (value: string): string => CSS.escape(value);
const entry = (kind: Kind, id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-shelf-kind="${kind}"][data-shelf-id="${esc(id)}"]`);

/** True when the keyboard focus is nowhere in particular: on the page itself, or on the "Deleted · Undo" bar that is going away. */
function focusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected || active.closest('.undo') !== null;
}

/** Call `fn` on the next frames until it returns true, at most FRAMES times. */
export function whenDrawn(fn: () => boolean): void {
  let left = FRAMES;
  const tick = () => {
    if (fn() || --left <= 0) return;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const HEADING: Record<Kind, string> = { group: 'shelf-groups-title', tab: 'shelf-tabs-title' };

/**
 * The search field of the shelf block that holds `kind` (groups or separate tabs), or its heading when there is
 * nothing to search (the heading takes focus with tabindex -1).
 */
export function fallback(kind: Kind = 'group'): HTMLElement | null {
  const heading = document.getElementById(HEADING[kind]);
  return heading?.closest('section')?.querySelector<HTMLElement>('[data-shelf-search]') ?? heading;
}

function control(container: Element | null, act: string): HTMLElement | null {
  if (!container) return null;
  return container.querySelector<HTMLElement>(`[data-act="${act}"]`) ?? container.querySelector<HTMLElement>('[data-act]');
}

/** The `data-act` of the control that has the focus now, which is the one that was just used. */
const currentAct = (): string => document.activeElement?.closest('[data-act]')?.getAttribute('data-act') ?? 'open';

/**
 * Entries already planned to go (removed a moment ago, maybe not yet gone from the page), so that a second
 * removal in a row does not pick one of them as the place for the focus. They are forgotten after a while.
 */
const PENDING_MS = 2000;
const pending = new Map<string, number>();
const pendingKey = (kind: Kind, id: string): string => `${kind}:${id}`;
const isPending = (kind: Kind, id: string, now: number): boolean => (pending.get(pendingKey(kind, id)) ?? 0) > now;

/** Counts the plans that began to move the focus; only the newest of two overlapping plans may do it. */
let latestRun = 0;

/**
 * Call before removing entries of `kind`. Returns a function to call once the removal is saved: it waits
 * for the list to be drawn again and moves the focus to the same control of the next entry, else of the
 * previous one, else to the search field. The focus is left alone when the user has already moved it.
 */
export function planAfterRemoval(kind: Kind, ids: string[]): () => void {
  if (typeof document === 'undefined') return () => {};
  const gone = new Set(ids);
  const all = [...document.querySelectorAll<HTMLElement>(`[data-shelf-kind="${kind}"]`)];
  const marks = all.map((el, i) => (gone.has(el.dataset.shelfId ?? '') ? i : -1)).filter((i) => i >= 0);
  const first = marks[0] ?? -1;
  const last = marks[marks.length - 1] ?? -1;
  const now = Date.now();
  const survivor = (list: HTMLElement[]) =>
    list.find((el) => !gone.has(el.dataset.shelfId ?? '') && !isPending(kind, el.dataset.shelfId ?? '', now));
  for (const id of gone) pending.set(pendingKey(kind, id), now + PENDING_MS);
  const next = last >= 0 ? survivor(all.slice(last + 1)) : undefined;
  const previous = first >= 0 ? survivor(all.slice(0, first).reverse()) : undefined;
  const target = next ?? previous;
  const nextId = target?.dataset.shelfId;
  const act = currentAct();

  return () => {
    const run = ++latestRun;
    whenDrawn(() => {
      if (run !== latestRun) return true; // a newer removal took over: it knows the entries that are gone by now
      if ([...gone].some((id) => entry(kind, id))) return false; // not redrawn yet
      if (!focusLost()) return true;
      const node = (nextId ? control(entry(kind, nextId), act) : null) ?? fallback(kind);
      node?.focus();
      return true;
    });
  };
}

const annotation = (tabId: string, at: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-ann-tab="${esc(tabId)}"][data-ann-at="${at}"]`);

/**
 * Same for one quote or note of a tab (at position `at`): the focus goes to the same control of the note that
 * takes its place, else of the one before, else to the "Add a note" button of the tab.
 */
export function planAfterAnnotationRemoval(tabId: string, at: number): () => void {
  if (typeof document === 'undefined') return () => {};
  const count = document.querySelectorAll(`[data-ann-tab="${esc(tabId)}"]`).length;
  const act = currentAct();
  return () => {
    const run = ++latestRun;
    whenDrawn(() => {
      if (run !== latestRun) return true;
      if (document.querySelectorAll(`[data-ann-tab="${esc(tabId)}"]`).length >= count && count > 0) return false;
      if (!focusLost()) return true;
      const left = count - 1;
      const index = at < left ? at : left - 1; // the next one moved into this place; else the last one
      const node = (index >= 0 ? control(annotation(tabId, index), act) : null) ?? control(entry('tab', tabId), 'addNote') ?? fallback('tab');
      node?.focus();
      return true;
    });
  };
}

/** After an undo: the focus goes to a control of the restored entry, if it is drawn and the focus was lost. */
export function focusRestored(target: { kind: Kind; id: string; annotationAt?: number }): void {
  if (typeof document === 'undefined') return;
  whenDrawn(() => {
    const container =
      target.annotationAt !== undefined && annotation(target.id, target.annotationAt)
        ? annotation(target.id, target.annotationAt)
        : entry(target.kind, target.id);
    if (!container) return false;
    if (focusLost()) (container.querySelector<HTMLElement>('[data-act="open"]') ?? control(container, 'open'))?.focus();
    return true;
  });
}
