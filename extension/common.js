import {remaining} from './focus.js';

export const $ = id => document.getElementById(id);

export function notify(text, problem = false) {
  $('notice').textContent = text;
  $('notice').classList.toggle('error', problem);
}

// The service worker is the only writer. Read the committed policy after each change.
export function controller(render) {
  let policy, timer;
  const isOptions = Boolean($('focusForm'));
  const flash = (message, problem = false) => {
    if (!isOptions) return notify(message, problem);
    $('focusNotice').textContent = message;
    $('focusNotice').classList.toggle('error', problem);
  };
  $('endFocus').onclick = () => {
    if (policy?.focus) send({type:'endFocus', until:policy.focus.until},
      'Session ended. Reload open pages.', flash);
  };
  if (isOptions) {
    $('focusForm').onsubmit = async e => {
      e.preventDefault();
      if (await send({type:'startFocus', sites:$('focusSites').value,
          minutes:Number($('minutes').value)}, 'Focus started. Reload open pages.', flash)) {
        $('focusSites').value = '';
      }
    };
  }
  function show(next) {
    const previous = policy?.focus;
    policy = next;
    const {focus, enabled} = policy;
    clearInterval(timer);
    $('session').hidden = !focus;
    $('startFocus').disabled = !enabled;
    if (isOptions) {
      $('focusForm').hidden = Boolean(focus);
      $('focusHelp').textContent = enabled
        ? 'Separate up to 20 domains with commas. Focus overrides saved exceptions.'
        : 'Turn on network filtering to start a session.';
      $('focusTag').textContent = !focus ? 'Temporary' : enabled ? 'Active' : 'Paused';
    }
    if (focus) {
      const tick = () => {
        $('remaining').textContent = remaining(focus.until, Date.now());
        if (focus.until <= Date.now()) {
          clearInterval(timer);
          send({type:'get'}, null, flash);
        }
      };
      timer = setInterval(tick,1000);
      tick();
      if (isOptions) {
        $('targets').textContent = focus.hosts.join(', ');
        $('sessionNote').textContent = enabled
          ? 'Saved rules return when the timer ends or Chrome restarts.'
          : 'Blocking is paused. The timer continues.';
      } else {
        $('focusTag').textContent = enabled ? 'Focus mode' : 'Focus paused';
        $('targets').textContent = focus.hosts.length === 1 ? '1 site' : focus.hosts.length + ' sites';
      }
    } else if (previous) {
      flash('Session ended. Reload open pages.');
    }
    $('enabled').checked = policy.enabled;
    $('enabled').disabled = false;
    $('ads').checked = policy.ads;
    $('ads').disabled = !policy.enabled;
    render(policy);
  }
  async function send(op, message, feedback = notify) {
    try {
      const result = await chrome.runtime.sendMessage(op);
      if (result.error) throw new Error(result.error);
      show(result.policy);
      if (message) feedback(message);
      return true;
    } catch (err) {
      if (policy && (!policy.focus || policy.focus.until > Date.now())) show(policy);
      feedback(err.message || 'Could not reach Sieve. Reopen the extension.', true);
      return false;
    }
  }
  for (const key of ['enabled', 'ads']) {
    $(key).onchange = () => send({type:'toggle', key, value:$(key).checked},
      'Settings saved. Reload open pages to apply.');
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'local' && changes.policy) || (area === 'session' && changes.focus)) send({type:'get'});
  });
  send({type:'get'});
  return send;
}
