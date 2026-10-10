/**
 * The list of hosts where the swipe is off, as the user typed it (one per line; a pasted address is
 * fine) cleaned up: just the host name, lower case, no "www." and no duplicates.
 */
export function normalizeHosts(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    let text = raw.trim().toLowerCase();
    if (!text) continue;
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = `https://${text}`;
    let host: string;
    try {
      host = new URL(text).hostname;
    } catch {
      continue;
    }
    host = host.replace(/^\*\./, '').replace(/^www\./, '').replace(/\.$/, '');
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}
