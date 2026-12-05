/** Turning a thrown value into a short text that is safe to keep: no addresses, no object contents. */

const MAX_MESSAGE = 300;
const MAX_STACK = 700;

/** File extensions of the extension's own scripts: "background.js:10:5" is a place in the code, not a site. */
const CODE_FILE = /\.(?:m?js|cjs|ts|tsx|jsx|svelte|json|css|html|map|wasm)$/i;
/** Names of browser and language objects: "chrome.tabs.query" is not an address. */
const API_NAME = /^(?:chrome|browser|window|document|navigator|self|globalThis|console|JSON|Object|Array|Promise|Math|Date|Error|String|Number|Intl|URL|this|storage|runtime|tabs)\./;
const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i;

function scrubToken(token: string): string {
  // A Firefox frame "name@ext:/file.js:1:2"; SpiderMonkey names nested and async functions "outer/inner", "async*run".
  // No ":" before the "@", so "scheme://..." can never pass for a frame.
  if (token.startsWith('ext:/') || /^[\w.$<>/*]*@ext:\//.test(token)) return token;
  // "a.com,b.com": parts of a list, unless the token is one address that has a comma in it (data:text/plain,hi)
  if (/[,;]./.test(token) && !/^[a-z][a-z0-9+.-]*:/i.test(token)) return token.replace(/[^,;]+/g, scrubToken);
  // an address inside the token: "reading=https://host/x", "at https://host"
  let text = token.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, '<url>');
  if (text.includes('<url>')) return text;
  // "scheme:rest" (mailto:, data:, about:, javascript:, tel:), but not "name:10" (a line number) or "Error:"
  if (/^[a-z][a-z0-9+.-]*:[^\d\s]/i.test(text)) return '<url>';
  // a mail address
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(text)) return '<email>';
  // trailing punctuation does not belong to an address
  const trail = /[.,:;!?]+$/.exec(text)?.[0] ?? '';
  text = trail ? text.slice(0, -trail.length) : text;
  const bare = text.replace(/:\d+(?::\d+)?$/, ''); // "file.js:10:5"
  if (CODE_FILE.test(bare) || API_NAME.test(text)) return token;
  // "host.tld", "host.tld/path", "host:3000/path", "a/b.c", "/a/b"
  if (/^localhost(?::\d+)?(?:[/?#].*)?$/i.test(text) || /^[\w.-]+:\d+[/?#]/.test(text)) return '<url>';
  if (DOMAIN.test(text) || /^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/.*)?$/.test(text)) return '<url>';
  if (/^\.{0,2}\/[^\s/]/.test(text) && /[/.]/.test(text.slice(1))) return '<url>';
  if (text.includes('/') && text.includes('.')) return '<url>';
  return token;
}

/**
 * Take addresses out of a text: page URLs may be in an error message, and they are private. Besides
 * "scheme://..." this removes "scheme:..." (data:, mailto:, about:, javascript:), "host.tld", "host/path",
 * mail addresses and paths. The extension's own file names and line numbers stay, they help to find a bug.
 */
export function scrub(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      // "at fn.name (place)": the function name is code, not an address, so it stays
      const frame = /^(\s*at (?:(?:async|new) )*)([^\s(]+)( \(.*)$/.exec(line);
      return frame ? `${frame[1]}${frame[2]}${scrubLine(frame[3]!)}` : scrubLine(line);
    })
    .join('\n');
}

const scrubLine = (line: string): string =>
  line.replace(/(?:chrome-extension:\/\/[a-p]{32}|moz-extension:\/\/[a-z0-9-]+)\//gi, 'ext:/').replace(/[^\s()'"<>[\]{}]+/g, scrubToken);

/** What to keep of a thrown value: no object contents, only a short scrubbed message and stack. */
export function describeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    const stack = error.stack ? scrub(error.stack).slice(0, MAX_STACK) : undefined;
    return { message: scrub(`${error.name}: ${error.message}`).slice(0, MAX_MESSAGE), ...(stack ? { stack } : {}) };
  }
  return { message: scrub(typeof error === 'string' ? error : 'Non-error value was thrown').slice(0, MAX_MESSAGE) };
}
