export const $ = id => document.getElementById(id);

export function notify(text, problem = false) {
  $('notice').textContent = text;
  $('notice').classList.toggle('error', problem);
}

// The service worker is the only writer. Read the committed policy after each change.
export function controller(render) {
  let policy;
  function show(next) {
    policy = next;
    $('enabled').checked = policy.enabled;
    $('enabled').disabled = false;
    $('ads').checked = policy.ads;
    $('ads').disabled = !policy.enabled;
    render(policy);
  }
  async function send(op, message) {
    try {
      const result = await chrome.runtime.sendMessage(op);
      if (result.error) throw new Error(result.error);
      show(result.policy);
      if (message) notify(message);
      return true;
    } catch (err) {
      if (policy) show(policy);
      notify(err.message || 'Could not reach Sieve. Reopen the extension.', true);
      return false;
    }
  }
  for (const key of ['enabled', 'ads']) {
    $(key).onchange = () => send({type:'toggle', key, value:$(key).checked},
      'Settings saved. Reload open pages to apply.');
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.policy?.newValue) show(changes.policy.newValue);
  });
  send({type:'get'});
  return send;
}
