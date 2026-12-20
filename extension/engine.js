import {defaults, change, rulesFor} from './policy.js';
import {FOCUS_ALARM, FOCUS_IDS, focusRules, newSession} from './focus.js';

// All changes, including the alarm and the open popup's timer, share one queue.
export function createEngine(api, now = Date.now) {
  const dnr = api.declarativeNetRequest;
  let tail = Promise.resolve();

  async function replace(old, next) {
    if (!old.length && !next.length) return;
    await dnr.updateDynamicRules({removeRuleIds: old.map(r => r.id), addRules: next});
  }

  const installFocus = (session, enabled) => dnr.updateSessionRules({
    removeRuleIds: FOCUS_IDS, addRules: focusRules(session, enabled)
  });
  // Repeating only after expiry gives a failed cleanup another chance.
  const arm = session => api.alarms.create(FOCUS_ALARM, {when:session.until, periodInMinutes:1});

  async function stop(session, enabled) {
    await installFocus(null, false);
    try {
      await api.storage.session.remove('focus');
    } catch (err) {
      if (session && session.until > now()) await installFocus(session, enabled);
      throw err;
    }
    await api.alarms.clear(FOCUS_ALARM);
  }

  async function process(op) {
    const current = (await api.storage.local.get('policy')).policy ?? defaults();
    let {focus = null} = await api.storage.session.get('focus');
    if (focus && focus.until <= now()) {
      await stop(focus, current.enabled);
      focus = null;
    }
    if (op.type === 'get') return {...current, focus};
    if (op.type === 'endFocus') {
      // A stale popup must not end a newer session.
      if (focus && focus.until === op.until) {
        await stop(focus, current.enabled);
        focus = null;
      }
      return {...current, focus};
    }
    if (op.type === 'startFocus') {
      if (focus) throw new Error('End the current session first.');
      if (!current.enabled) throw new Error('Turn on network filtering to start.');
      const next = newSession(op.sites, op.minutes, now());
      await arm(next);
      try {
        await installFocus(next, true);
        await api.storage.session.set({focus:next});
      } catch (err) {
        await installFocus(null, false);
        await api.alarms.clear(FOCUS_ALARM);
        throw err;
      }
      return {...current, focus:next};
    }
    if (op.type === 'reconcileFocus' || op.type === 'sync') {
      if (focus) {
        await arm(focus);
        await installFocus(focus, current.enabled);
      } else {
        await stop(null, false);
      }
      if (op.type === 'reconcileFocus') return {...current, focus};
    }
    const next = op.type === 'sync' ? current : change(current, op);
    const oldRules = await dnr.getDynamicRules();
    await replace(oldRules, rulesFor(next));
    if (op.type !== 'sync') {
      const updateFocus = focus && next.enabled !== current.enabled;
      try {
        if (updateFocus) await installFocus(focus, next.enabled);
        await api.storage.local.set({policy: next});
      } catch (err) {
        await replace(rulesFor(next), oldRules);
        if (updateFocus) await installFocus(focus, current.enabled);
        throw err;
      }
    }
    return {...next, focus};
  }

  return op => {
    const job = tail.then(() => process(op));
    tail = job.catch(() => {});
    return job;
  };
}
