/** The text screen readers should announce next; LiveRegion shows it. Use announce() to set it. */
let text = $state('');
let timer: ReturnType<typeof setTimeout> | undefined;

export const announcement = {
  get value(): string {
    return text;
  },
};

/**
 * Speak `message` through the live region. It is cleared first, so the same text said twice in a
 * row is announced again.
 */
export function announce(message: string): void {
  clearTimeout(timer);
  text = '';
  timer = setTimeout(() => (text = message), 50);
}
