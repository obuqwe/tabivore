/**
 * Is `host` one of the excluded sites, or a subdomain of one? "example.com" covers "www.example.com"
 * and "app.example.com", but not "notexample.com". Free of chrome.* so it is unit-tested.
 */
export function isHostExcluded(host: string, excluded: readonly string[]): boolean {
  const name = host.toLowerCase().replace(/\.$/, '');
  return excluded.some((raw) => {
    const entry = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    return entry !== '' && (name === entry || name.endsWith(`.${entry}`));
  });
}
