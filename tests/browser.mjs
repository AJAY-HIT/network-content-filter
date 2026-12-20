// Run an unpacked extension in a temporary Chromium profile.
// No traffic is sent to advertised domains. Those checks use hypothetical requests.
import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';

const extension = resolve('extension');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
});
const server = createServer((req,res) => {
  if (req.url === '/asset') {
    res.writeHead(200, {'Content-Type':'text/plain','Cache-Control':'no-store',
                        'Access-Control-Allow-Origin':'*'});
    res.end('local fixture');
    return;
  }
  res.writeHead(200, {'Content-Type':'text/html', 'Cache-Control':'no-store'});
  res.end('<title>Fixture</title><h1>Local test page</h1>');
});
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const fixture = 'http://127.0.0.1:' + server.address().port + '/';
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const root = new URL(worker.url()).host;
  const options = await context.newPage();
  const errors = [];
  options.on('pageerror', err => errors.push(err.message));
  await options.goto('chrome-extension://' + root + '/options.html');
  const rules = () => options.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  async function waitForRules(count) {
    await options.waitForFunction(async expected =>
      (await chrome.declarativeNetRequest.getDynamicRules()).length === expected, count,
      {timeout:8000});
  }
  async function save(host,mode) {
    await options.fill('#host',host);
    await options.selectOption('#mode',mode);
    await options.click('#save');
    await options.waitForFunction(() => document.querySelector('#host').value === '' ||
      document.querySelector('#notice').classList.contains('error'));
    assert.equal(await options.locator('#notice.error').count(),0,await options.locator('#notice').innerText());
  }
  async function matched(url, type, initiator) {
    return options.evaluate(async request => {
      const result = await chrome.declarativeNetRequest.testMatchOutcome(request);
      const ids = result.matchedRules.map(m => m.ruleId);
      const all = await chrome.declarativeNetRequest.getDynamicRules();
      return all.filter(r => ids.includes(r.id)).map(r=>r.action.type);
    }, {url, type, ...(initiator ? {initiator} : {})});
  }
  await waitForRules(1);
  const ad = 'https://ads.doubleclick.net/test.js';
  assert.deepEqual(await matched(ad,'script','https://news.example/'),['block']);
  assert.deepEqual(await matched(ad,'main_frame'),[]);
  assert.deepEqual(await matched(ad,'script','https://doubleclick.net/'),[]);
  console.log('Passed third-party ad matching and main-frame exclusions.');

  await save('example.com','block');
  await save('https://DOCS.example.com/guide','allow');
  assert.deepEqual(await matched('https://other.example.com/','main_frame'),['block']);
  assert.deepEqual(await matched('https://docs.example.com/','main_frame'),['allowAllRequests']);
  assert.deepEqual(await matched('https://notexample.com/','main_frame'),[]);
  await options.reload();
  await options.getByText('docs.example.com',{exact:true}).waitFor();
  console.log('Passed inherited domain rules, exceptions and saved settings.');

  const site = await context.newPage();
  await site.goto(fixture);
  await save('127.0.0.1','block');
  await assert.rejects(site.goto(fixture+'blocked'), /ERR_BLOCKED_BY_CLIENT/);
  await options.getByRole('button',{name:'Allow 127.0.0.1',exact:true}).click();
  await options.getByRole('button',{name:'Block 127.0.0.1',exact:true}).waitFor();
  await site.goto(fixture+'permitted');
  assert.equal(await site.title(),'Fixture');
  console.log('Passed blocked and allowed navigation to a local HTTP server.');

  // Test the page-level exception with a loopback-only copy of the ad rule.
  // Its destination is localhost, a different site from the 127.0.0.1 page.
  const resource = fixture.replace('127.0.0.1','localhost') + 'asset';
  async function loadAsset() {
    return site.evaluate(async url => {
      try { const res = await fetch(url, {cache:'no-store'}); return await res.text() === 'local fixture'; }
      catch { return false; }
    },resource);
  }
  site.on('requestfailed', req=>console.log('Fixture request failed:',req.url(),req.failure()));
  site.on('console', msg=>{ if(msg.type()==='error') console.log(msg.text()); });
  assert.ok(await loadAsset(),'The cross-origin local fixture works before applying the test rule.');
  await options.evaluate(async () => {
    const [adRule] = (await chrome.declarativeNetRequest.getDynamicRules()).filter(r=>r.priority===1);
    adRule.id = 9999;
    adRule.condition.requestDomains = ['localhost'];
    await chrome.declarativeNetRequest.updateDynamicRules({addRules:[adRule]});
  });
  // Navigate after changes so Chromium evaluates the page exception on a fresh document.
  await site.goto(fixture + 'after-rule-installation');
  assert.deepEqual(await matched(resource,'xmlhttprequest',fixture),['block']);
  assert.ok(await loadAsset(),'An allowed page can load a simulated third-party ad.');
  await save('localhost','block');
  await site.reload();
  assert.equal(await loadAsset(),false,'A manual resource block overrides the page exception.');
  await options.click('#enabled');
  await waitForRules(0);
  await site.reload();
  assert.ok(await loadAsset(),'Paused filtering allows the resource again.');
  await options.click('#enabled');
  await waitForRules(9);
  await options.click('#ads');
  await waitForRules(8);
  assert.ok((await rules()).every(rule=>rule.priority>1));
  console.log('Passed page exceptions, manual block precedence, pause and ad toggle.');

  const popup = await context.newPage();
  popup.on('pageerror', err=>errors.push(err.message));
  await popup.goto('chrome-extension://' + root + '/popup.html');
  await popup.getByText('Filtering on',{exact:true}).waitFor();
  assert.equal(await popup.locator('#counts').innerText(),'2 blocked · 2 allowed');
  assert.deepEqual(errors,[]);
  console.log('Passed popup rendering.');

  const focus = async (sites, minutes) => {
    await options.fill('#focusSites',sites);
    await options.selectOption('#minutes',String(minutes));
    await options.click('#startFocus');
    await options.locator('#endFocus').waitFor({timeout:6000});
  };
  await focus('127.0.0.1, news.example',15);
  await popup.locator('#endFocus').waitFor();
  assert.equal(await popup.locator('#targets').textContent(),'2 sites');
  await assert.rejects(site.goto(fixture+'focus'), /ERR_BLOCKED_BY_CLIENT/);
  const saved = await options.evaluate(async () => (await chrome.storage.local.get('policy')).policy);
  assert.ok(!('focus' in saved));
  assert.equal(saved.entries.find(e=>e.host==='127.0.0.1').mode,'allow');
  const alarm = await options.evaluate(()=>chrome.alarms.get('sieve-focus-end'));
  assert.ok(alarm && alarm.scheduledTime > Date.now());
  await options.reload();
  await options.locator('#endFocus').waitFor();
  assert.match(await options.locator('#remaining').textContent(),/^1[45]:[0-5][0-9]$/);
  await options.click('#enabled');
  await options.getByText('Paused',{exact:true}).waitFor();
  await site.goto(fixture+'paused');
  await options.click('#enabled');
  await options.getByText('Active',{exact:true}).waitFor();
  await assert.rejects(site.goto(fixture+'resumed'), /ERR_BLOCKED_BY_CLIENT/);
  await popup.click('#endFocus');
  await options.locator('#focusSites').waitFor();
  await site.goto(fixture+'after-focus');
  assert.equal(await site.title(),'Fixture');
  assert.deepEqual(await options.evaluate(()=>chrome.declarativeNetRequest.getSessionRules()),[]);
  console.log('Passed temporary block, saved allow rule, reload, pause, resume and popup cancellation.');

  // Exercise the popup's quick-start control. In a standalone extension tab
  // Chromium grants no toolbar gesture, so only its activeTab response is stubbed.
  const quick = await context.newPage();
  await quick.addInitScript(url => {
    if (location.protocol === 'chrome-extension:') chrome.tabs.query = async () => [{id:100,url}];
  },fixture);
  await quick.goto('chrome-extension://' + root + '/popup.html');
  await quick.locator('#startFocus').click({timeout:6000});
  await quick.locator('#endFocus').waitFor();
  assert.match(await quick.locator('#remaining').textContent(),/^2[45]:[0-5][0-9]$/);
  assert.match(await quick.locator('#explanation').textContent(),/Blocked by Focus mode/);
  await assert.rejects(site.goto(fixture+'quick'), /ERR_BLOCKED_BY_CLIENT/);
  await quick.locator('#endFocus').click();
  await quick.locator('#startFocus').waitFor();
  await quick.close();
  await site.goto(fixture+'after-quick');
  console.log('Passed popup quick start with simulated active tab and real Chrome rules.');

  // Simulate a timer that elapsed during sleep and trigger a real Chrome alarm.
  await focus('expired.example',50);
  await popup.close();
  await options.goto('about:blank');
  await worker.evaluate(async () => {
    const {focus}=await chrome.storage.session.get('focus');
    await chrome.storage.session.set({focus:{...focus,until:Date.now()-1500}});
    await chrome.alarms.create('sieve-focus-end',{when:Date.now()+1200});
  });
  await worker.evaluate(async () => {
    const deadline=Date.now()+10000;
    while (Date.now()<deadline) {
      if (!(await chrome.storage.session.get('focus')).focus &&
          !(await chrome.declarativeNetRequest.getSessionRules()).length &&
          !(await chrome.alarms.get('sieve-focus-end'))) return;
      await new Promise(resolve=>setTimeout(resolve,120));
    }
    throw new Error('Alarm failed to remove the temporary block.');
  });
  await options.goto('chrome-extension://' + root + '/options.html');
  console.log('Passed expiry cleanup.');

  // Capture the actual extension UI with invented domains in the temporary profile.
  await options.setViewportSize({width:1280,height:800});
  await options.evaluate(async () => {
    for (const {host} of (await chrome.storage.local.get('policy')).policy.entries)
      await chrome.runtime.sendMessage({type:'remove',host});
    await chrome.runtime.sendMessage({type:'toggle',key:'ads',value:true});
  });
  await options.reload();
  await save('games.example','block');
  await save('learn.games.example','allow');
  await save('promos.example','block');
  await options.reload();
  await options.getByText('learn.games.example',{exact:true}).waitFor();
  await options.mouse.move(0,0);
  await mkdir('artifacts',{recursive:true});
  await options.fill('#focusSites','social.example, video.example');
  await options.locator('h1').click();
  await options.screenshot({path:'artifacts/setup.png'});
  await options.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await options.screenshot({path:'artifacts/domain-rules.png'});
  await options.evaluate(()=>window.scrollTo(0,0));
  await focus('social.example, video.example',25);
  await options.mouse.move(0,0);
  await options.getByText('Active',{exact:true}).waitFor();
  await options.screenshot({path:'artifacts/focus-mode.png'});
  for (const width of [1280,901,560,375]) {
    await options.setViewportSize({width,height:800});
    assert.ok(await options.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),
      'No horizontal overflow at '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('Passed focus UI layout and captured store previews.');
} finally {
  await context.close();
  server.close();
}
