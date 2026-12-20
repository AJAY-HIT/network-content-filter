import {FOCUS_ALARM} from './focus.js';
import {createEngine} from './engine.js';

const run = createEngine(chrome);
function reconcile() {
  run({type:'sync'}).catch(err => console.error('Failed to restore Sieve rules:', err));
}
chrome.runtime.onInstalled.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);
chrome.runtime.onMessage.addListener((op, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  run(op).then(policy => reply({policy}), err => reply({error: err.message}));
  return true;
});

// The worker can be suspended during a session. Restore the deadline on wake.
function reconcileFocus() {
  run({type:'reconcileFocus'}).catch(() => console.error('Could not restore Focus mode.'));
}
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === FOCUS_ALARM) reconcileFocus();
});
reconcileFocus();
