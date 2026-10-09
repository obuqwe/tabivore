import { loadSettings, updateSettings } from './storage';

export interface PendingDelete {
  message: string;
  run: () => void;
}

let current = $state<PendingDelete | null>(null);

/** The question waiting for an answer, or null when none is. */
export const pending = {
  get value(): PendingDelete | null {
    return current;
  },
};

/**
 * Run `run` once the user has confirmed the removal. With the confirmation switched off in the
 * settings it runs at once; otherwise the question is shown (see ConfirmHost) and answered by resolvePending.
 */
export async function askDelete(message: string, run: () => void): Promise<void> {
  if (!(await loadSettings()).confirmDelete) {
    run();
    return;
  }
  current = { message, run };
}

/** Answer the question: confirmed runs the removal (and, with dontAskAgain, switches the confirmation off). */
export async function resolvePending(confirmed: boolean, dontAskAgain: boolean): Promise<void> {
  const job = current;
  current = null;
  if (!job || !confirmed) return;
  job.run();
  if (dontAskAgain) await updateSettings({ confirmDelete: false });
}
