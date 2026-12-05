import { STASHED_MS, prefersReducedMotion } from './motion';

const GREEN = '#34a853';

const CSS = `
  :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; }
  .glow { position: absolute; inset: 0; opacity: 0;
    box-shadow: inset 0 0 0 3px ${GREEN}, inset 0 0 70px rgba(52, 168, 83, 0.5); }
  .badge { position: absolute; left: 50%; top: 50%; width: 72px; height: 72px; margin: -36px 0 0 -36px;
    border-radius: 50%; background: ${GREEN}; display: grid; place-items: center; opacity: 0;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  svg { width: 40px; height: 40px; fill: none; stroke: #fff; stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; }
`;

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Confirm on the page itself that the tab was put on the shelf: the toolbar icon may be unpinned, and a hotkey
 * has no window of its own. A green glow around the edges and a check mark; only a fade when motion is reduced.
 * `label` is said to screen readers through a status region, which is in the page before its text so that
 * the change is announced. The DOM is built node by node: pages that enforce Trusted Types forbid innerHTML.
 */
export function playStashed(label?: string): void {
  if (document.visibilityState === 'hidden' || !(document.documentElement instanceof HTMLElement)) return;
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;

  const status = document.createElement('div');
  status.className = 'sr';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const glowNode = document.createElement('div');
  glowNode.className = 'glow';
  const badgeNode = document.createElement('div');
  badgeNode.className = 'badge';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
  svg.append(path);
  badgeNode.append(svg);

  root.append(style, status, glowNode, badgeNode);
  document.documentElement.append(host);
  if (label) requestAnimationFrame(() => (status.textContent = label));

  const glow = root.querySelector('.glow')!;
  const badge = root.querySelector('.badge')!;
  const options: KeyframeAnimationOptions = { duration: STASHED_MS, easing: 'ease-out', fill: 'forwards' };
  const still = prefersReducedMotion();

  glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], options);
  const done = badge.animate(
    still
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : [
          { opacity: 0, transform: 'scale(0.6)' },
          { opacity: 1, transform: 'scale(1.08)', offset: 0.25 },
          { opacity: 1, transform: 'scale(1)', offset: 0.7 },
          { opacity: 0, transform: 'scale(1)' },
        ],
    options,
  );
  const remove = () => host.remove();
  done.addEventListener('finish', remove);
  done.addEventListener('cancel', remove);
}
