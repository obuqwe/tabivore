export const SLIDE_OUT_MS = 200;
export const REVEAL_MS = 160;

const REVEAL_FROM = { transform: 'translateX(-20px)', opacity: 0.6 };
const REVEAL_GIVE_UP_MS = 2000;

export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The page slides off to the right and fades, like leaving a screen. Stays at its end state. */
export function slideOut(): Animation {
  return document.documentElement.animate(
    [
      { transform: 'translateX(0)', opacity: 1 },
      { transform: 'translateX(40vw)', opacity: 0 },
    ],
    { duration: SLIDE_OUT_MS, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)', fill: 'forwards' },
  );
}

/**
 * The page we return to eases in from the left. It takes the start pose right away
 * and plays once the tab is on screen, so even its first painted frame is part of
 * the animation instead of flashing in full before it starts.
 */
export function armReveal(): void {
  const root = document.documentElement;
  const { opacity, transform } = root.style;
  root.style.opacity = String(REVEAL_FROM.opacity);
  root.style.transform = REVEAL_FROM.transform;

  let done = false;
  const finish = (play: boolean) => {
    if (done) return;
    done = true;
    document.removeEventListener('visibilitychange', onVisible);
    clearTimeout(giveUp);
    root.style.opacity = opacity;
    root.style.transform = transform;
    if (play) {
      root.animate([REVEAL_FROM, { transform: 'translateX(0)', opacity: 1 }], {
        duration: REVEAL_MS,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    }
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') finish(true);
  };
  const giveUp = setTimeout(() => finish(false), REVEAL_GIVE_UP_MS); // the switch never happened

  if (document.visibilityState === 'visible') finish(true);
  else document.addEventListener('visibilitychange', onVisible);
}
