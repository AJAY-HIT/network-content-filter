import {defaults, change, rulesFor} from './policy.js';

// One writer prevents two popup/settings changes from replacing each other.
export function createEngine(api) {
  const dnr = api.declarativeNetRequest;
  let tail = Promise.resolve();
  async function replace(old, next) {
    if (!old.length && !next.length) return;
    await dnr.updateDynamicRules({removeRuleIds: old.map(r => r.id), addRules: next});
  }

  async function process(op) {
    const current = (await api.storage.local.get('policy')).policy ?? defaults();
    if (op.type === 'get') return current;
    const next = op.type === 'sync' ? current : change(current, op);
    const oldRules = await dnr.getDynamicRules();
    await replace(oldRules, rulesFor(next));
    if (op.type !== 'sync') {
      try {
        await api.storage.local.set({policy: next});
      } catch (err) {
        await replace(rulesFor(next), oldRules);
        throw err;
      }
    }
    return next;
  }

  return op => {
    const job = tail.then(() => process(op));
    tail = job.catch(() => {});
    return job;
  };
}
