/**
 * A small log of what went wrong, kept on this computer only, so a user can attach it to a bug report.
 * It never leaves by itself and holds no addresses, page titles or notes: messages are scrubbed first.
 */
import { storage } from '@wxt-dev/storage';
import { describeError } from './error-text';
import { withLock } from './lock';

export interface ErrorEntry {
  /** When it last happened (ms since epoch). */
  at: number;
  /** Which part of the extension: "background", "newtab", "options"… */
  where: string;
  message: string;
  stack?: string;
  /** How many times in a row the same thing happened. */
  count: number;
}

export const MAX_ERRORS = 40;

export const errorLogItem = storage.defineItem<ErrorEntry[]>('local:errorLog', { fallback: [], version: 1 });

/** Add to the log; the same error twice in a row only counts up. Never throws: a broken log must not break anything. */
export async function logError(where: string, error: unknown, now: number = Date.now()): Promise<void> {
  try {
    const { message, stack } = describeError(error);
    await withLock('error-log', async () => {
      const list = await errorLogItem.getValue();
      const last = list[list.length - 1];
      const next =
        last && last.where === where && last.message === message
          ? [...list.slice(0, -1), { ...last, at: now, count: last.count + 1 }]
          : [...list, { at: now, where, message, ...(stack ? { stack } : {}), count: 1 }].slice(-MAX_ERRORS);
      await errorLogItem.setValue(next);
    });
  } catch {
    // nothing sensible left to do
  }
}

export const clearErrorLog = (): Promise<void> => withLock('error-log', () => errorLogItem.setValue([]));

/** Record uncaught errors and rejected promises of this page or worker. */
export function installErrorLogging(where: string): void {
  const target = globalThis as unknown as EventTarget;
  target.addEventListener('error', (event) => {
    const e = event as ErrorEvent;
    void logError(where, e.error ?? e.message);
  });
  target.addEventListener('unhandledrejection', (event) => {
    void logError(where, (event as PromiseRejectionEvent).reason);
  });
}
