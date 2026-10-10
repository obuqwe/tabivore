/**
 * Messages said within the same moment are spoken together: the live region would otherwise say only the
 * last one. Repeats are dropped, each message ends with a full stop so they read as sentences.
 */
export function mergeMessages(messages: string[]): string {
  const seen: string[] = [];
  for (const raw of messages) {
    const text = raw.trim();
    if (text && !seen.includes(text)) seen.push(text);
  }
  return seen.map((text) => (/[.!?…。！？]$/.test(text) || seen.length === 1 ? text : `${text}.`)).join(' ');
}
