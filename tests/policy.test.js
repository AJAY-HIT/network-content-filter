import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {AD_DOMAINS, LIMIT, change, defaults, domain, match, rulesFor} from '../extension/policy.js';
import {createEngine} from '../extension/engine.js';

const put = (host,mode='block') => ({type:'put',host,mode});
const toggle = (key,value) => ({type:'toggle',key,value});
const remove = host => ({type:'remove',host});

test('MV3 manifest references packaged files and requests only three permissions', () => {
  const m = JSON.parse(readFileSync('extension/manifest.json'));
  assert.equal(m.manifest_version,3);
  assert.deepEqual(m.permissions.sort(),['activeTab','declarativeNetRequest','storage']);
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
  const state = {policy:undefined,rules:[]};
  const api = {
    storage:{local:{
      get:async()=>({policy:state.policy}),
      set:async({policy})=>{
        if(state.failStorage) throw new Error('storage failure');
        state.policy=policy;
      }
    }},
    declarativeNetRequest:{
      getDynamicRules:async()=>state.rules,
      updateDynamicRules:async({removeRuleIds,addRules})=>{
        if(state.failDnr) throw new Error('DNR failure');
        assert.deepEqual(removeRuleIds,state.rules.map(r=>r.id));
        state.rules=addRules;
      }
    }
  };
  return {state,run:createEngine(api)};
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
