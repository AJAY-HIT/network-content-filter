# Sieve privacy policy

This policy covers Sieve — Network Content Filter, version 1.1.0. Maintained by AJAY-HIT. Last updated 20 December 2026.

## What Sieve uses

Sieve filters requests in your Chrome profile. When you open the toolbar popup, Sieve reads the current tab’s address to display its hostname and offer site controls. When you paste a web address into settings, Sieve extracts the hostname. It discards the path, query string and fragment. Chrome evaluates the filtering rules.

## Where information stays

- Chrome’s local extension storage holds the hostnames and decisions you save, plus the filter switches. Sieve also installs the corresponding dynamic rules in Chrome. These remain in the profile across browser restarts.
- Focus mode keeps the chosen hostnames and end time in extension session memory. Temporary rules use Chrome’s session rules. Chrome schedules an alarm containing the timer deadline. Ending a session removes these temporary rules and clears the alarm. Restarting the browser clears session memory and session rules.
- Sieve does not log visited pages, count individual requests, include analytics, or send data to its developer or to third parties. It has no account system, remote lists, advertising SDK or cloud synchronization. Websites you choose to visit still receive requests that Chrome permits.

## Your controls

Remove a saved entry in **Manage rules**. Choose **End session** to clear a temporary list. Pausing the filter keeps saved settings and lets the timer run. Removing the extension removes its local extension data and rules.

For privacy questions, use the [project issue tracker](https://github.com/AJAY-HIT/network-content-filter/issues). It is public. Use invented domains and omit personal details, real URLs and screenshots of browsing activity. See the [security reporting guide](SECURITY.md) for sensitive concerns.
