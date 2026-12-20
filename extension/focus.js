import {domain} from './policy.js';

export const FOCUS_ALARM = 'sieve-focus-end';
export const FOCUS_IDS = [5000, 5001];
export const DURATIONS = [15, 25, 50];
export const MAX_HOSTS = 20;

export function newSession(input, minutes, now) {
  if (!DURATIONS.includes(minutes)) throw new Error('Choose 15, 25 or 50 minutes.');
  if (typeof input !== 'string' || !input.trim() || input.length > 4096)
    throw new Error('Enter at least one site.');
  const tokens = input.split(',');
  if (tokens.length > MAX_HOSTS) throw new Error('Use up to 20 sites per session.');
  const hosts = [...new Set(tokens.map(domain))];
  return {hosts, until: now + minutes * 60000};
}

export function focusRules(session, enabled) {
  if (!enabled || !session) return [];
  return FOCUS_IDS.map((id, index) => ({
    id,
    priority: 1000,
    action: {type:'block'},
    condition: {requestDomains:session.hosts,
      [index === 0 ? 'resourceTypes' : 'excludedResourceTypes']: ['main_frame']}
  }));
}

export function remaining(until, now) {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
}
