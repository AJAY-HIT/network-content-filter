# Sieve · Network Content Filter

[![Extension checks](https://github.com/AJAY-HIT/network-content-filter/actions/workflows/test.yml/badge.svg)](https://github.com/AJAY-HIT/network-content-filter/actions/workflows/test.yml)

A Manifest V3 extension for desktop Chrome with temporary Focus sessions and saved domain rules. Use the toolbar to block or allow the current hostname, or manage both lists from a searchable settings page. Chrome enforces the rules even when the popup is closed.

## Focus mode

Open the toolbar on a web page and choose **Block this site for 25 min**. To block several sites, open **Manage rules**, enter up to 20 comma-separated domains and choose 15, 25 or 50 minutes. Reload existing tabs to apply changes. The extension does not close tabs.

- A Focus block includes subdomains and takes priority over saved exceptions until it expires. A session holds one list. End it before starting another.
- Choose **End session** from the toolbar or settings to finish early. Your saved lists stay intact. Pausing filtering suspends the block while the timer continues.
- Full browser restarts end the session. If a device sleeps, Chrome may delay an alarm. Sieve also checks the end time on worker startup and when you reopen the popup.

## Install locally

1. Download the [repository ZIP](https://github.com/AJAY-HIT/network-content-filter/archive/refs/heads/feature/focus-sessions.zip) and extract it.
2. In desktop Chrome 120 or newer, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`. For a packaged store ZIP, select the extracted folder with `manifest.json` at its root. No build, sign-in or API key is needed.
4. Pin Sieve from the Extensions menu. Open a regular web page and click the toolbar icon.

Keep the extracted folder in place. If you update the files, click the extension's reload icon on the Extensions page, then reload any open sites.

## Try it in a minute

1. Open **Manage rules**. Save `example.com` as **Block**. Visit the site in a new tab. Chrome should display its blocked-page message.
2. In **Manage rules**, switch the entry to **Allow**. Reload the tab. It should now load if it is reachable and no other filter blocks it.
3. Click **Remove** to return to the default. Pause **Network filtering** to temporarily suspend all rules without losing either list.

The popup uses the exact hostname. Blocking `www.example.com` leaves the parent `example.com` unaffected. To cover both, enter the parent domain in settings. If a blocked page has no readable address in the popup, remove its rule in settings.

## Rule behavior

| Setting | Effect |
| --- | --- |
| Block a domain | Blocks navigation and embedded requests for that hostname and its subdomains. |
| Allow a domain | Permits that destination. On its top-level pages the built-in ad filter also steps aside. Explicit blocks on other destinations still apply. |
| More specific rule | A rule for `docs.example.com` takes precedence over one for `example.com`. Saving the same host again replaces its old rule. |
| Third-party ad filtering | Filters third-party resources from [20 built-in domains](extension/policy.js). Does not block direct visits to those domains by default. |
| Focus | Temporary session blocks override saved rules on the selected sites. |
| Pause | Suspends saved and temporary rules. Resume restores any unexpired blocks. |

The allowlist creates exceptions. Sites without a matching rule remain accessible. Domain controls apply across ports and paths. Pasted HTTP(S) URLs become hostnames. Internationalized names use ASCII Punycode. The extension supports IPv4 and localhost, with up to 500 custom entries. Wildcards, IPv6 literals and single-label names other than localhost are unsupported. Check broad entries carefully, especially multi-part public suffixes.

## Design and privacy

- [focus.js](extension/focus.js) creates temporary session rules with priority 1000. The new `alarms` permission lets Chrome wake the service worker at the deadline. The hostnames and deadline use session storage, separate from the saved domain list.

- [policy.js](extension/policy.js) normalizes input and compiles declarative rules. The ad rule uses priority 1. Page rules use 10 plus hostname depth. Explicit resource rules use 200 plus depth so a trusted page cannot bypass a manual resource block.
- [engine.js](extension/engine.js) serializes changes. It replaces the extension's dynamic rules atomically and restores the previous set if saving preferences fails. [worker.js](extension/worker.js) reconciles rules at installation and browser startup.
- The extension uses [declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) for network rules, [storage](https://developer.chrome.com/docs/extensions/reference/api/storage) for local settings and [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) for the current tab when the popup opens.
- It has no content scripts, backend, analytics, remote lists or browsing-history log. Saved entries contain hostnames and decisions. URL paths, credentials and query strings are not stored.

**Scope.** This is a domain filter for one Chrome profile. It cannot remove ads embedded in first-party content, hide empty page elements, filter other apps or override other extensions. The bundled list is intentionally small and can miss ads or break page features. Add an exception or turn off ad filtering if a page breaks. Only use with a browser profile you control.

## Tests

Use Node.js 22 or later. The extension itself has no runtime dependencies.

```sh
npm test
```

The unit suite checks the manifest, normalization, subdomain precedence, settings changes, rollback and recovery. For integration tests, install the test-only browser tooling.

```sh
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium
npm run test:browser
```

The browser suite loads the actual extension into a temporary Chromium profile. It exercises the settings and popup, checks hypothetical ad requests with Chrome's rule matcher, and tests blocked and permitted navigation on a loopback HTTP server. The popup quick-start check simulates the active tab response and verifies real blocking against the local HTTP server. Test the native toolbar click separately in desktop Chrome. No ad servers are contacted by the test fixtures.

## Store preview

See the [listing draft](store/LISTING.md) and [privacy policy](PRIVACY.md). Download the `sieve-preview` artifact from a successful extension check to get the packaged ZIP and three screenshots. The build does not submit anything to the Chrome Web Store.

## Community and license

[How to contribute](CONTRIBUTING.md) · [Report a security concern](SECURITY.md) · [MIT license](LICENSE)
