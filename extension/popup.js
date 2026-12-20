import {domain, match} from './policy.js';
import {$, controller} from './common.js';

let host, tabId;
try {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (tab?.url && /^https?:\/\//i.test(tab.url)) {
    host = domain(new URL(tab.url).hostname);
    tabId = tab.id;
  }
} catch {
  // Browser-controlled pages and non-web tabs have no editable host.
}

$('site').textContent = host || 'No editable site';
$('choices').hidden = !host;
$('manage').onclick = () => chrome.runtime.openOptionsPage();
$('reload').onclick = async () => {
  if (tabId != null) await chrome.tabs.reload(tabId);
  window.close();
};

const send = controller(policy => {
  $('state').textContent = policy.enabled ? 'Filtering on' : 'Filtering paused';
  const blocked = policy.entries.filter(e => e.mode === 'block').length;
  $('counts').textContent = blocked + ' blocked · ' + (policy.entries.length - blocked) + ' allowed';
  $('quickFocus').hidden = !policy.focus && (!host || !policy.enabled);
  $('startFocus').hidden = Boolean(policy.focus);
  if (!host) {
    $('explanation').textContent = 'Open a regular web page or use Manage rules to add a domain.';
    return;
  }
  const entry = match(policy.entries, host);
  const exact = entry?.host === host;
  const label = entry?.mode === 'block' ? 'Blocked' : 'Allowed';
  const reason = entry ? label + (exact ? ' by your site rule.' : ' by the rule for ' + entry.host + '.')
    : 'No custom rule applies to this site.';
  $('explanation').textContent = policy.enabled ? reason : 'Rules are paused. ' + (entry ? label + ' when resumed.' : reason);
  if (policy.enabled && policy.focus?.hosts.some(h => host === h || host.endsWith('.' + h))) {
    $('explanation').textContent = 'Blocked by Focus mode. Changes to saved rules apply when it ends.';
  }
  $('remove').hidden = !exact;
  for (const mode of ['block','allow']) {
    $(mode).disabled = exact && entry.mode === mode;
  }
});
for (const mode of ['block','allow','remove']) {
  $(mode).onclick = () => send({type: mode === 'remove' ? 'remove' : 'put', host, mode},
    'Rule saved. Reload to see the change.');
}
$('startFocus').onclick = () => send({type:'startFocus',sites:host,minutes:25},
  'Focus started. Reload to block this page.');
new MutationObserver(() => {
  $('reload').hidden = !host || $('notice').classList.contains('error');
}).observe($('notice'), {childList:true});
