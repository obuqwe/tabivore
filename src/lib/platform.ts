/** The shortcut for "save" in text fields, written the way this computer's keyboard says it. */
export function submitKeyLabel(): string {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  const platform = nav?.userAgentData?.platform ?? nav?.platform ?? '';
  return /mac|iphone|ipad/i.test(platform) ? '⌘↵' : 'Ctrl+↵';
}
