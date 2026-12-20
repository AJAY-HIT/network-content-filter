# Sieve · Network Content Filter

[![Extension checks](https://github.com/AJAY-HIT/network-content-filter/actions/workflows/test.yml/badge.svg)](https://github.com/AJAY-HIT/network-content-filter/actions/workflows/test.yml)

A Manifest V3 extension for desktop Chrome built with JavaScript, HTML and CSS. Use the toolbar to block or allow the current hostname, or manage both lists from a searchable settings page. Chrome enforces the rules even when the popup is closed.

## Install locally

1. Download the [repository ZIP](https://github.com/AJAY-HIT/network-content-filter/archive/refs/heads/main.zip) and extract it.
2. In desktop Chrome 120 or newer, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`. No build, sign-in or API key is needed.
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
| Pause | Removes active dynamic rules. Resume rebuilds them from saved preferences. |

The allowlist creates exceptions. Sites without a matching rule remain accessible. Domain controls apply across ports and paths. Pasted HTTP(S) URLs become hostnames. Internationalized names use ASCII Punycode. The extension supports IPv4 and localhost, with up to 500 custom entries. Wildcards, IPv6 literals and single-label names other than localhost are unsupported. Check broad entries carefully, especially multi-part public suffixes.

## Design and privacy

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

The browser suite loads the actual extension into a temporary Chromium profile. It exercises the settings and popup, checks hypothetical ad requests with Chrome's rule matcher, and tests blocked and permitted navigation on a loopback HTTP server. No ad servers are contacted by the test fixtures.

## Community and license

[How to contribute](CONTRIBUTING.md) · [Report a security concern](SECURITY.md) · [MIT license](LICENSE)
