import {AD_DOMAINS, domain} from './policy.js';
import {$, controller, notify} from './common.js';

let policy, filter = 'all';
$('adTitle').textContent = 'Built-in ad list (' + AD_DOMAINS.length + ')';
for (const item of AD_DOMAINS) {
  const li = document.createElement('li');
  li.textContent = item;
  $('adList').append(li);
}

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const rows = policy.entries.filter(e =>
    (filter === 'all' || filter === e.mode) && e.host.includes(query));
  $('entries').replaceChildren();
  $('empty').hidden = rows.length > 0;
  $('emptyTitle').textContent = policy.entries.length ? 'No matching domains' : 'No custom rules yet';
  $('emptyBody').textContent = policy.entries.length ? 'Try another filter or search.' : 'Add your first domain above or use the toolbar popup.';
  for (const {host,mode} of rows) {
    const row = document.createElement('div');
    row.className = 'entry';
    const name = document.createElement('strong');
    name.textContent = host;
    const badge = document.createElement('span');
    badge.className = 'badge ' + mode;
    badge.textContent = mode === 'block' ? 'Blocked' : 'Allowed';
    const flip = document.createElement('button');
    const next = mode === 'block' ? 'allow' : 'block';
    flip.textContent = next === 'allow' ? 'Allow' : 'Block';
    flip.setAttribute('aria-label', flip.textContent + ' ' + host);
    flip.onclick = () => send({type:'put', host, mode:next}, 'Updated ' + host + '. Reload open pages.');
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove ' + host);
    remove.onclick = () => send({type:'remove', host}, 'Removed ' + host + '. Reload open pages.');
    row.append(name, badge, flip, remove);
    $('entries').append(row);
  }
}
function selectFilter(mode) {
  filter = mode;
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', button.dataset.mode === filter);
  }
  if (policy) renderList();
}
const send = controller(next => {
  policy = next;
  const blocked = policy.entries.filter(x => x.mode === 'block').length;
  $('total').textContent = policy.entries.length;
  $('blocked').textContent = blocked;
  $('allowed').textContent = policy.entries.length - blocked;
  $('summary').textContent = !policy.enabled ? 'Paused. Your rules are saved.'
    : policy.ads ? 'Filters third-party requests to ' + AD_DOMAINS.length + ' known ad domains.'
    : 'Only your custom domain rules are active.';
  $('save').disabled = false;
  renderList();
});

$('search').oninput = () => { if (policy) renderList(); };
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => selectFilter(button.dataset.mode);
}
$('add').onsubmit = async event => {
  event.preventDefault();
  try {
    const host = domain($('host').value);
    const mode = $('mode').value;
    if (await send({type:'put', host, mode}, 'Saved ' + host + '. Reload open pages to apply.')) {
      $('host').value = $('search').value = '';
      selectFilter('all');
      $('host').focus();
    }
  } catch (err) {
    notify(err.message, true);
  }
};
