// This small, editable destination list applies only to third-party resources.
// It deliberately avoids generic CDNs and broad first-party domains.
export const AD_DOMAINS = Object.freeze([
  'adform.net', 'adnxs.com', 'adsrvr.org', 'adsymptotic.com',
  'advertising.com', 'amazon-adsystem.com', 'casalemedia.com', 'criteo.com',
  'criteo.net', 'doubleclick.net', 'googleadservices.com', 'googlesyndication.com',
  'media.net', 'openx.net', 'pubmatic.com', 'rubiconproject.com',
  'smartadserver.com', 'taboola.com', 'teads.tv', 'yieldmo.com'
]);

export const LIMIT = 500;
export const defaults = () => ({enabled: true, ads: true, entries: []});

// Use the browser URL parser for IDN conversion. Save only a canonical hostname.
export function domain(input) {
  if (typeof input !== 'string') throw new Error('Enter a domain.');
  const raw = input.trim();
  if (!raw || raw.length > 4096 || /[\s\\*]/.test(raw) ||
      (/^[a-z][\w+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw))) {
    throw new Error('Enter a domain or an HTTP(S) address without wildcards.');
  }
  const address = raw.replace(/^https?:\/\//i, '');
  const authority = address.split(/[/?#]/)[0];
  if (!authority || /[@%]/.test(authority)) throw new Error('Enter a hostname without credentials.');
  let url;
  try {
    url = new URL('https://' + address);
  } catch {
    throw new Error('Check the spelling of the domain.');
  }
  const host = url.hostname.replace(/\.$/, '');
  const labels = host.split('.');
  if (host.length > 253 || (labels.length === 1 && host !== 'localhost') ||
      labels.some(x => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))) {
    throw new Error('Use a full domain, IPv4 address or localhost.');
  }
  // Reject ambiguous browser shorthand like 127.1 or a single numeric label.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) &&
      authority.split(':')[0].replace(/\.$/, '') !== host) {
    throw new Error('Use the complete dotted IPv4 address.');
  }
  return host;
}

export function match(entries, host) {
  let best = null;
  for (const entry of entries) {
    if ((host === entry.host || host.endsWith('.' + entry.host)) &&
        (!best || entry.host.length > best.host.length)) best = entry;
  }
  return best;
}

export function change(before, op) {
  switch (op.type) {
    case 'toggle': {
      if (!['ads', 'enabled'].includes(op.key) || typeof op.value !== 'boolean')
        throw new Error('Invalid setting.');
      return {...before, [op.key]: op.value};
    }
    case 'put':
    case 'remove': {
      const host = domain(op.host);
      const entries = before.entries.filter(e => e.host !== host);
      if (op.type === 'put') {
        if (!['allow', 'block'].includes(op.mode)) throw new Error('Choose a valid list.');
        if (entries.length >= LIMIT) throw new Error('Remove a rule before adding another.');
        entries.unshift({host, mode: op.mode});
      }
      return {...before, entries};
    }
    default:
      throw new Error('Unknown operation.');
  }
}

export function rulesFor(settings) {
  if (!settings.enabled) return [];
  const rules = [];
  function add(priority, type, condition) {
    rules.push({id: rules.length + 1, priority, action: {type}, condition});
  }
  if (settings.ads) {
    add(1, 'block', {
      requestDomains: [...AD_DOMAINS],
      domainType: 'thirdParty',
      excludedResourceTypes: ['main_frame']
    });
  }
  for (const {host, mode} of settings.entries) {
    const depth = host.split('.').length;
    const allowed = mode === 'allow';
    // An allowed page may load ads. User resource rules outrank this exception.
    add(10 + depth, allowed ? 'allowAllRequests' : 'block', {
      requestDomains: [host], resourceTypes: ['main_frame']
    });
    add(200 + depth, allowed ? 'allow' : 'block', {
      requestDomains: [host], excludedResourceTypes: ['main_frame']
    });
  }
  return rules;
}
