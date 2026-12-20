import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {AD_DOMAINS, LIMIT, change, defaults, domain, match, rulesFor} from '../extension/policy.js';
import {newSession, remaining, FOCUS_ALARM, FOCUS_IDS} from '../extension/focus.js';
import {createEngine} from '../extension/engine.js';

const put = (host,mode='block') => ({type:'put',host,mode});
const toggle = (key,value) => ({type:'toggle',key,value});
const remove = host => ({type:'remove',host});

test('MV3 manifest references packaged files and requests only four permissions', () => {
  const m = JSON.parse(readFileSync('extension/manifest.json'));
  assert.equal(m.manifest_version,3);
  assert.deepEqual(m.permissions.sort(),['activeTab','alarms','declarativeNetRequest','storage']);
  assert.equal(m.host_permissions,undefined);
  for (const name of [m.action.default_popup,m.options_page,m.background.service_worker,...Object.values(m.icons)])
    assert.ok(existsSync('extension/' + name));
});

test('normalizes URLs without keeping path, query, port or fragment', () => {
  assert.equal(domain(' Https://SHOP.Example.COM.:443/cart?x=1#address '),'shop.example.com');
  assert.equal(domain('example.org:8080/test'),'example.org');
  assert.equal(domain('www.example.com'),'www.example.com');
});

test('international domains use ASCII rule keys', () => {
  assert.equal(domain('bücher.example'),'xn--bcher-kva.example');
});

test('rejects unsupported schemes, wildcard syntax, credentials and malformed hosts', () => {
  for (const raw of ['',null,'*.example.com','a..com','x y.com','-a.com','test-.dev','a_b.com',
    'ftp://example.org','https://u:p@a.com','chrome://settings','https:///abc.com','file:///test',
    '127.1','123','com','[::1]','a'.repeat(64)+'.org']) assert.throws(() => domain(raw),String(raw));
});

test('localhost and IPv4 can be used for local testing', () => {
  assert.equal(domain('http://localhost:9010'),'localhost');
  assert.equal(domain('127.0.0.1:8000'),'127.0.0.1');
});

test('same domain changes list without duplication', () => {
  const before = change(defaults(),put('example.com'));
  const after = change(before,put('https://EXAMPLE.com/path','allow'));
  assert.equal(before.entries[0].mode,'block');
  assert.deepEqual(after.entries,[{host:'example.com',mode:'allow'}]);
  assert.deepEqual(change(after,remove('example.com')).entries,[]);
});

test('most specific rule wins independent of insertion order, only on label boundaries', () => {
  const p = [put('docs.example.com','allow'),put('example.com'),put('old.docs.example.com')].reduce(change,defaults());
  const mode = h => match(p.entries,h)?.mode;
  assert.equal(mode('example.com'),'block');
  assert.equal(mode('shop.example.com'),'block');
  assert.equal(mode('en.docs.example.com'),'allow');
  assert.equal(mode('old.docs.example.com'),'block');
  assert.equal(mode('notexample.com'),undefined);
  assert.equal(mode('example.com.other.net'),undefined);
});

test('built-in list is unique, valid and restricted to third-party resources', () => {
  const [rule] = rulesFor(defaults());
  assert.equal(new Set(AD_DOMAINS).size,AD_DOMAINS.length);
  for (const host of AD_DOMAINS) assert.equal(domain(host),host);
  assert.equal(rule.condition.domainType,'thirdParty');
  assert.deepEqual(rule.condition.excludedResourceTypes,['main_frame']);
  assert.equal(rule.action.type,'block');
});

test('page exceptions override advertising but never outrank explicit resource rules', () => {
  const p = [put('example.com'),put('help.example.com','allow'),put('other.net')].reduce(change,defaults());
  const rules = rulesFor(p);
  const page = host => rules.find(r => r.condition.requestDomains[0]===host && r.condition.resourceTypes);
  const allowed = page('help.example.com');
  assert.equal(allowed.action.type,'allowAllRequests');
  assert.ok(allowed.priority > page('example.com').priority);
  assert.ok(allowed.priority > rules[0].priority);
  assert.ok(rules.find(r=>r.condition.requestDomains[0]==='other.net' && r.condition.excludedResourceTypes).priority > allowed.priority);
});

test('pause retains both lists and the ad setting', () => {
  const on = change(defaults(),put('example.org'));
  const off = change(on,toggle('enabled',false));
  assert.deepEqual(rulesFor(off),[]);
  assert.deepEqual(change(off,toggle('enabled',true)),on);
  assert.equal(rulesFor(change(on,toggle('ads',false))).length,2);
});

test('rejects invalid actions and values', () => {
  for (const op of [toggle('foo',true),toggle('ads',1),put('site.org','bogus'),{type:'other'}])
    assert.throws(() => change(defaults(),op));
});

test('bounds the rule count and keeps every ID unique at capacity', () => {
  let p=defaults();
  for (let i=0;i<LIMIT;i++) p=change(p,put(i+'.example.org'));
  assert.throws(()=>change(p,put('extra.example.org')));
  p=change(p,put('0.example.org','allow'));
  const ids=rulesFor(p).map(r=>r.id);
  assert.equal(new Set(ids).size,2*LIMIT+1);
});

function fixture() {
  const state = {policy:undefined,rules:[],sessionRules:[],now:123456};
  const api = {
    alarms:{
      create:async (name, info) => {
        assert.equal(name, FOCUS_ALARM);
        if (state.failAlarm) throw new Error('alarm failure');
        state.alarm = info;
      },
      clear:async name => { assert.equal(name,FOCUS_ALARM); delete state.alarm; }
    },
    storage:{session:{
      get:async () => ({focus:state.focus}),
      set:async ({focus}) => {
        if (state.failSession) throw new Error('session failure');
        state.focus = focus;
      },
      remove:async key => {
        assert.equal(key,'focus');
        if (state.failSession) throw new Error('session failure');
        delete state.focus;
      }
    },local:{
      get:async()=>({policy:state.policy}),
      set:async({policy})=>{
        if(state.failStorage) throw new Error('storage failure');
        state.policy=policy;
      }
    }},
    declarativeNetRequest:{
      updateSessionRules:async ({removeRuleIds,addRules})=>{
        assert.deepEqual(removeRuleIds, FOCUS_IDS);
        if (state.failFocus && addRules.length) throw new Error('focus rule failure');
        state.sessionRules = addRules;
      },
      getDynamicRules:async()=>state.rules,
      updateDynamicRules:async({removeRuleIds,addRules})=>{
        if(state.failDnr) throw new Error('DNR failure');
        assert.deepEqual(removeRuleIds,state.rules.map(r=>r.id));
        state.rules=addRules;
      }
    }
  };
  return {state,run:createEngine(api,()=>state.now)};
}

test('concurrent writes are processed in order',async()=>{
  const {run,state}=fixture();
  await Promise.all([run(put('a.com')),run(put('b.com','allow')),run(toggle('ads',false))]);
  assert.equal(state.policy.entries.length,2);
  assert.equal(state.rules.length,4);
});

test('failed DNR update preserves previous policy and later writes succeed',async()=>{
  const {run,state}=fixture();
  await run(put('first.org'));
  state.failDnr=true;
  await assert.rejects(run(put('second.org')),/DNR/);
  assert.equal(state.policy.entries.length,1);
  state.failDnr=false;
  await run(remove('first.org'));
  assert.deepEqual(state.rules,rulesFor(defaults()));
});

test('failed storage write rolls back network rules',async()=>{
  const {run,state}=fixture();
  await run(put('good.org','allow'));
  const before=state.rules;
  state.failStorage=true;
  await assert.rejects(run(toggle('enabled',false)),/storage/);
  assert.deepEqual(state.rules,before);
  assert.equal(state.policy.enabled,true);
});

test('startup reconciles stale dynamic rules with persisted policy',async()=>{
  const {run,state}=fixture();
  await run(put('local.test'));
  state.rules=[];
  await run({type:'sync'});
  assert.deepEqual(state.rules,rulesFor(state.policy));
});

const start = (sites='news.example',minutes=25) => ({type:'startFocus',sites,minutes});

test('focus accepts bounded, unique, canonical hostnames and drops paths',()=>{
  assert.deepEqual(newSession('News.example, https://NEWS.example/path?q=2, bücher.example',15,0),
    {hosts:['news.example','xn--bcher-kva.example'],until:900000});
  for (const input of ['', 'example.org,', 'bad..host', 'https://a:b@example.org/', Array(21).fill('a.org').join(',')])
    assert.throws(()=>newSession(input,25,0));
  for (const duration of [-1,0,1,16,51,'15',NaN]) assert.throws(()=>newSession('a.org',duration,0));
  assert.equal(remaining(3000000,0),'50:00');
  assert.equal(remaining(61000,1),'1:01');
  assert.equal(remaining(500,600),'0:00');
});

test('temporary block outranks saved exceptions without editing saved settings',async()=>{
  const {run,state}=fixture();
  await run(put('docs.news.example','allow'));
  const before=structuredClone(state.policy);
  const {focus}=await run(start());
  assert.equal(state.alarm.when,focus.until);
  assert.equal(focus.until,state.now+25*60000);
  assert.deepEqual(state.policy,before);
  assert.ok(state.sessionRules.every(rule=>rule.action.type==='block' &&
    state.rules.every(r=>r.priority<rule.priority)));
  assert.deepEqual(state.sessionRules[0].condition.resourceTypes,['main_frame']);
  assert.deepEqual(state.sessionRules[1].condition.excludedResourceTypes,['main_frame']);
  await run({type:'endFocus',until:focus.until});
  assert.deepEqual(state.sessionRules,[]);
  assert.equal(state.alarm,undefined);
  assert.deepEqual(state.policy,before);
});

test('pause suspends focus, preserves its deadline and blocks new sessions',async()=>{
  const {run,state}=fixture();
  await run(toggle('enabled',false));
  await assert.rejects(run(start()),/Turn on/);
  await run(toggle('enabled',true));
  const {focus}=await run(start());
  await run(toggle('enabled',false));
  assert.equal(state.sessionRules.length,0);
  state.now+=20000;
  await run(toggle('enabled',true));
  assert.equal(state.sessionRules.length,2);
  assert.equal(state.focus.until,focus.until);
  await run(toggle('enabled',false));
  state.now=focus.until;
  await run(toggle('enabled',true));
  assert.equal(state.sessionRules.length,0);
  assert.equal(state.focus,undefined);
});

test('missed alarm is reconciled on worker wake or read, including after sleep',async()=>{
  const {run,state}=fixture();
  await run(start());
  state.sessionRules=[];
  delete state.alarm;
  await run({type:'reconcileFocus'});
  assert.equal(state.sessionRules.length,2);
  assert.equal(state.alarm.when,state.focus.until);
  state.now=state.focus.until+100000;
  assert.equal((await run({type:'get'})).focus,null);
  assert.deepEqual(state.sessionRules,[]);
  assert.equal(state.alarm,undefined);
  await run({type:'reconcileFocus'});
  assert.equal(state.focus,undefined);
});

test('parallel starts serialize and stale end messages leave newer sessions alone',async()=>{
  const {run,state}=fixture();
  const [a,b]=await Promise.allSettled([run(start()),run(start('other.example'))]);
  assert.equal(a.status,'fulfilled');
  assert.equal(b.status,'rejected');
  const old=state.focus.until;
  state.now=old;
  await run(start('other.example',50));
  await run({type:'endFocus',until:old});
  assert.deepEqual(state.focus.hosts,['other.example']);
  assert.equal(state.sessionRules.length,2);
});

test('failed start does not leave invisible blocks or orphaned alarms',async()=>{
  for (const failure of ['failSession','failAlarm','failFocus']) {
    const {run,state}=fixture();
    state[failure]=true;
    await assert.rejects(run(start()),/failure/);
    assert.deepEqual(state.sessionRules,[]);
    assert.equal(state.focus,undefined);
    assert.equal(state.alarm,undefined);
  }
});

test('failed pause and end restore focus until a successful retry',async()=>{
  const {run,state}=fixture();
  await run(put('a.org'));
  await run(start());
  state.failStorage=true;
  await assert.rejects(run(toggle('enabled',false)), /storage/);
  assert.equal(state.sessionRules.length,2);
  assert.equal(state.policy.enabled,true);
  state.failSession=true;
  const end={type:'endFocus',until:state.focus.until};
  await assert.rejects(run(end), /session/);
  assert.equal(state.sessionRules.length,2);
  state.failSession=false;
  await run(end);
  assert.equal(state.sessionRules.length,0);
});
