/** Turning a thrown value into a short text that is safe to keep: no addresses, no object contents. */

const MAX_MESSAGE = 300;
const MAX_STACK = 700;

/** Take addresses out of a text: page URLs may be in an error message, and they are private. */
export function scrub(text: string): string {
  return text
    .replace(/chrome-extension:\/\/[a-p]{32}\//g, 'ext:/')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s)'"<>]+/gi, '<url>');
}

/** What to keep of a thrown value: no object contents, only a short scrubbed message and stack. */
export function describeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    const stack = error.stack ? scrub(error.stack).slice(0, MAX_STACK) : undefined;
    return { message: scrub(`${error.name}: ${error.message}`).slice(0, MAX_MESSAGE), ...(stack ? { stack } : {}) };
  }
  return { message: scrub(typeof error === 'string' ? error : 'Non-error value was thrown').slice(0, MAX_MESSAGE) };
}
