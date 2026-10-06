import type { CommandResult, UiMessage } from './messages';
import { t } from './t';

/** Ask the background worker to stash or restore; it outlives the page that asked. */
export async function command(message: UiMessage): Promise<CommandResult> {
  try {
    const reply = await chrome.runtime.sendMessage<UiMessage, CommandResult>(message);
    return reply ?? { ok: false, error: t('err.noReply') };
  } catch {
    return { ok: false, error: t('err.noReply') };
  }
}
