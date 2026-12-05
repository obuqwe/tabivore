import { HEAD_END_R, HEAD_END_X, MID_Y, dropGeometry, type DropGeometry } from './drop-shape';
import { prefersReducedMotion } from './motion';

const NS = 'http://www.w3.org/2000/svg';
const RING_R = 19;
/** Distance between the ring and the edge of the full-size drop: HEAD_END_R minus RING_R. */
const RING_INSET = HEAD_END_R - RING_R;
const RING_LENGTH = 2 * Math.PI * RING_R;
const SNAP_BACK_MS = 180;

const STYLE = `
.drop {
  position: fixed; left: 0; top: 50%;
  width: 120px; height: 100px; margin-top: -50px;
  opacity: 0; transform-origin: ${HEAD_END_X}px ${MID_Y}px;
  filter: drop-shadow(0 0 1px rgba(255, 255, 255, 0.7)) drop-shadow(0 2px 8px rgba(0, 0, 0, 0.3));
}
.drop.visible { opacity: 0.92; }
.shape { fill: #2a2a2c; }
.drop.done .shape { fill: #d63e34; }
.ring {
  fill: none; stroke: #fff; stroke-width: 2.5; stroke-linecap: round;
  stroke-dasharray: ${RING_LENGTH}; stroke-dashoffset: ${RING_LENGTH};
}
.cross { fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; }
.drop.pop { animation: pop 0.2s ease-out forwards; }
@keyframes pop { 0% { scale: 1; } 40% { scale: 1.25; } 100% { scale: 0.8; opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .drop.pop { animation: none; opacity: 0; } }
`;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

/** A drop pulled out of the left edge as the swipe progresses; a ring fills around its "×". */
export class SwipeIndicator {
  private host: HTMLElement | undefined;
  private root: SVGSVGElement | undefined;
  private goo: SVGGElement | undefined;
  private head: SVGCircleElement | undefined;
  private anchor: SVGEllipseElement | undefined;
  private face: SVGGElement | undefined;
  private ring: SVGCircleElement | undefined;

  private progress = 0;
  private snapFrame = 0;

  update(progress: number): void {
    this.stopSnapBack();
    if (!(document.documentElement instanceof HTMLElement)) return;
    const root = this.ensure();
    root.classList.add('visible');
    root.classList.remove('done', 'pop');
    this.render(progress);
  }

  complete(): void {
    this.stopSnapBack();
    if (!(document.documentElement instanceof HTMLElement)) return;
    const root = this.ensure();
    root.classList.add('visible', 'done');
    this.render(1);
    root.classList.add('pop');
  }

  /** Let go: the drop is pulled back into the edge. */
  hide(): void {
    const root = this.root;
    if (!root || !root.classList.contains('visible')) return;
    root.classList.remove('done', 'pop');
    root.style.scale = '';
    this.stopSnapBack();
    if (prefersReducedMotion()) return this.vanish();

    const from = this.progress;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SNAP_BACK_MS);
      this.render(from * (1 - t) ** 2);
      if (t < 1) this.snapFrame = requestAnimationFrame(step);
      else this.vanish();
    };
    this.snapFrame = requestAnimationFrame(step);
  }

  destroy(): void {
    this.stopSnapBack();
    this.host?.remove();
    this.host = undefined;
    this.root = undefined;
    this.goo = undefined;
    this.head = undefined;
    this.anchor = undefined;
    this.face = undefined;
    this.ring = undefined;
    this.progress = 0;
  }

  private vanish(): void {
    this.root?.classList.remove('visible');
    this.progress = 0;
  }

  private stopSnapBack(): void {
    cancelAnimationFrame(this.snapFrame);
  }

  private render(progress: number): void {
    this.progress = progress;
    const fancy = !prefersReducedMotion() && !document.querySelector('base[href]');
    const g: DropGeometry = dropGeometry(progress, fancy);

    this.head!.setAttribute('cx', String(g.headX));
    this.head!.setAttribute('r', String(g.headR));
    this.anchor!.setAttribute('rx', String(g.anchorRx));
    this.anchor!.setAttribute('ry', String(g.anchorRy));
    this.goo!.setAttribute('filter', fancy ? 'url(#goo)' : '');
    // The ring and the "×" follow the head as it swells, so the ring never floats outside a small drop.
    // The ring keeps the same distance from the edge of the drop at every size (3px, as on the full drop).
    const scale = Math.max(0, (g.headR - RING_INSET) / (HEAD_END_R - RING_INSET));
    this.face!.setAttribute('transform', `translate(${g.headX} ${MID_Y}) scale(${scale}) translate(0 ${-MID_Y})`);
    this.face!.style.opacity = progress > 0 ? '1' : '0';
    this.ring!.style.strokeDashoffset = String(RING_LENGTH * (1 - Math.min(1, progress)));
  }

  private ensure(): SVGSVGElement {
    if (this.host && this.root) {
      if (!this.host.isConnected) document.documentElement.append(this.host);
      return this.root;
    }

    const host = document.createElement('div');
    host.style.cssText =
      'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = STYLE;

    const filter = svg('filter', { id: 'goo', x: '-30%', y: '-30%', width: '160%', height: '160%' });
    filter.append(
      svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '6', result: 'blur' }),
      svg('feColorMatrix', { in: 'blur', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -8' }),
    );
    const defs = svg('defs');
    defs.append(filter);

    const anchor = svg('ellipse', { class: 'shape', cx: '0', cy: String(MID_Y), rx: '0', ry: '0' });
    const head = svg('circle', { class: 'shape', cy: String(MID_Y), r: '0' });
    const goo = svg('g');
    goo.append(anchor, head);

    const ring = svg('circle', { class: 'ring', cx: '0', cy: String(MID_Y), r: String(RING_R), transform: `rotate(-90 0 ${MID_Y})` });
    const cross = svg('path', { class: 'cross', d: `M-6 ${MID_Y - 6}l12 12M6 ${MID_Y - 6}l-12 12` });
    const face = svg('g');
    face.append(ring, cross);

    const root = svg('svg', { class: 'drop', viewBox: '0 0 120 100', width: '120', height: '100' });
    root.append(defs, goo, face);

    shadow.append(style, root);
    document.documentElement.append(host);
    Object.assign(this, { host, root, goo, head, anchor, face, ring });
    this.render(0);
    return root;
  }
}
