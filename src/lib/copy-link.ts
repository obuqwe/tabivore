/**
 * Put text on the clipboard from a page's content script. Chromium's service worker has no clipboard, and an
 * offscreen page may only copy with the "clipboardWrite" permission, which would ask every user to approve
 * "modify data you copy and paste" again. The page itself may copy while it has focus: the clipboard API where
 * the page is secure, otherwise the old copy command, which needs the key press that is still being handled.
 */
export async function copyOnPage(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    const written = await navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    );
    if (written) return true;
  }
  if (!(document.documentElement instanceof HTMLElement)) return false;
  const field = document.createElement('textarea');
  field.value = text;
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  const focused = document.activeElement as HTMLElement | null;
  document.documentElement.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    focused?.focus?.({ preventScroll: true });
  }
}
