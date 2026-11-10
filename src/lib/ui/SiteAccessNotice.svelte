<script lang="ts">
  import { t } from '@/lib/t';
  import { logError } from '@/lib/error-log';

  // The swipe script and the site icons need access to every site. Firefox lets the user turn it off (and a
  // temporarily loaded add-on may start without it); Chromium grants it with the extension, so this is Firefox only.
  const ALL_SITES: chrome.permissions.Permissions = { origins: ['<all_urls>'] };

  /** The browser answered and the access is missing. */
  let missing = $state(false);

  async function check() {
    try {
      missing = !(await chrome.permissions.contains(ALL_SITES));
    } catch {
      missing = false; // no answer: nothing to offer
    }
  }

  $effect(() => {
    if (!import.meta.env.FIREFOX) return; // only Firefox declares this access as something the user can withdraw
    void check();
    const changed = () => void check();
    chrome.permissions.onAdded?.addListener(changed);
    chrome.permissions.onRemoved?.addListener(changed);
    return () => {
      chrome.permissions.onAdded?.removeListener(changed);
      chrome.permissions.onRemoved?.removeListener(changed);
    };
  });

  function allow() {
    // Called straight from the click: the browser only shows its dialog for a user action.
    chrome.permissions
      .request(ALL_SITES)
      .then(() => check())
      .catch((error) => void logError('site-access', error));
  }
</script>

{#if missing}
  <div class="card notice" role="status">
    <span class="grow">{t('siteAccess.text')}</span>
    <button class="primary" onclick={allow}>{t('siteAccess.allow')}</button>
  </div>
{/if}

<style>
  .notice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 8px 12px; margin: 0 auto; width: min(560px, 100%); }
  .grow { flex: 1 1 14rem; min-width: 0; }
</style>
