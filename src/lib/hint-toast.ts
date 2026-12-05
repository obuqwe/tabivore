import { prefersReducedMotion } from './motion';

/** How long the hint stays on the page. */
export const HINT_MS = 3500;
/** A hint is shown at most this often per page: the swipe may well be repeated in a row. */
export const HINT_COOLDOWN_MS = 30_000;

const CSS = `
  :host { all: initial !important; position: fixed !important; left: 0 !important; right: 0 !important; bottom: 24px !important; z-index: 2147483647 !important; pointer-events: none !important;
    display: flex !important; justify-content: center !important; }
  .toast { max-width: min(420px, calc(100vw - 32px)); padding: 10px 16px; border-radius: 10px; opacity: 0;
    background: rgba(32, 33, 36, 0.94); color: #fff; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3);
    font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  @media (forced-colors: active) { .toast { background: Canvas; color: CanvasText; border: 1px solid CanvasText; } }
`;

/** True when enough time passed since `last` (undefined: never shown). Pure, so it is unit-tested. */
export function hintDue(last: number | undefined, now: number, cooldown: number = HINT_COOLDOWN_MS): boolean {
  return last === undefined || now - last >= cooldown;
}

/**
 * A quiet note at the bottom of the page. The status region is in the page before its text, because screen
 * readers announce changes of a live region and not a region that appears already filled.
 */
let dismissHint: (() => void) | undefined;

export function showHint(text: string): void {
  dismissHint?.();
  if (document.visibilityState === 'hidden' || !(document.documentElement instanceof HTMLElement)) return;
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  root.append(style, toast);
  document.documentElement.append(host);

  const remove = () => {
    host.remove();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (dismissHint === remove) dismissHint = undefined;
  };
  dismissHint = remove;
  const timer = setTimeout(remove, HINT_MS + 200);
  const frame = requestAnimationFrame(() => {
    toast.textContent = text;
    const still = prefersReducedMotion();
    const rise = still ? [] : [{ transform: 'translateY(8px)' }, { transform: 'translateY(0)' }];
    const animation = toast.animate(
      [
        { opacity: 0, ...(rise[0] ?? {}) },
        { opacity: 1, offset: 0.1, ...(rise[1] ?? {}) },
        { opacity: 1, offset: 0.9 },
        { opacity: 0 },
      ],
      { duration: HINT_MS, easing: 'ease-out', fill: 'forwards' },
    );
    animation.addEventListener('finish', remove);
    animation.addEventListener('cancel', remove);
  });
}
