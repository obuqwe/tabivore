import { mergeMessages } from './announce-merge';

/** The text screen readers should announce next; LiveRegion shows it. Use announce() to set it. */
let text = $state('');
let timer: ReturnType<typeof setTimeout> | undefined;
/** Messages given since the region was last cleared; they are spoken together. */
let pending: string[] = [];

export const announcement = {
  get value(): string {
    return text;
  },
};

/**
 * Speak `message` through the live region. It is cleared first, so the same text said twice in a
 * row is announced again. Messages given within the same 50 ms are merged, so none is lost.
 */
export function announce(message: string): void {
  clearTimeout(timer);
  text = '';
  pending.push(message);
  timer = setTimeout(() => {
    text = mergeMessages(pending);
    pending = [];
  }, 50);
}
