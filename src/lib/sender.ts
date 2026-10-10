/** Who sent a runtime message (the part of chrome.runtime.MessageSender that matters here). */
export interface SenderLike {
  id?: string;
  url?: string;
}

/**
 * Is the message from one of our own extension pages (new tab, settings)? A content script has our
 * extension id too, but its url is the web page's, so the address prefix is what tells them apart.
 * `baseUrl` is `chrome.runtime.getURL('')`.
 */
export function isOwnPage(sender: SenderLike, ownId: string, baseUrl: string): boolean {
  return sender.id === ownId && !!sender.url && sender.url.startsWith(baseUrl);
}
