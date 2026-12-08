'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');
function harness(){
 const scope='https://example.test/sole-trader-tax/',handlers={},deleted=[],cached=new Map(),added=[],network=[],prefix='sole-trader-tax:'+scope+':',name=prefix+'2026-12-08-filing1';let claimed=0;
 const store={addAll:async reqs=>{for(const r of reqs){added.push(r);cached.set(r.url,{body:'current '+r.url})}},match:async url=>cached.get(url)};
 const self={registration:{scope},clients:{claim:async()=>{claimed++}},addEventListener(type,fn){assert.ok(!handlers[type],'Duplicate '+type);handlers[type]=fn}};
 const caches={open:async k=>{assert.equal(k,name);return store},keys:async()=>[name,prefix+'old','sole-trader-tax-v1','other-app-cache'],delete:async k=>{deleted.push(k);return true}};
 class Request {constructor(url,opts){this.url=url;this.cache=opts?.cache;}}
 vm.runInNewContext(source,{self,caches,URL,Request,fetch:async req=>{network.push(req.url);return {body:'network'}}});
 async function event(type,request){let result;handlers[type]({request,waitUntil(p){result=p},respondWith(p){result=p}});return result===undefined?undefined:await result;}
 return {scope,handlers,event,added,deleted,cached,network,get claimed(){return claimed},prefix,name};
}
test('Install precaches every shell dependency with correct subdirectory scope',async()=>{const h=harness();assert.deepEqual(Object.keys(h.handlers),['install','activate','fetch']);await h.event('install');assert.equal(h.added.length,9);assert.ok(h.added.every(r=>r.url.startsWith(h.scope)&&r.cache==='reload'));assert.ok(h.added.some(r=>r.url.endsWith('/tax-engine.js')));assert.ok(h.added.some(r=>r.url.endsWith('/tax-ui.js')));for(const name of ['filing-core.js','filing-ui.js','filing.css'])assert.ok(h.added.some(r=>r.url.endsWith('/'+name)));});
test('Activate removes only older caches belonging to this exact installation',async()=>{const h=harness();await h.event('activate');assert.deepEqual(h.deleted,[h.prefix+'old']);assert.equal(h.claimed,1);});
test('Offline shell, scope root and query variants use the new cached version',async()=>{const h=harness();await h.event('install');assert.equal((await h.event('fetch',{method:'GET',mode:'navigate',url:h.scope})).body,'current '+h.scope+'index.html');assert.equal((await h.event('fetch',{method:'GET',mode:'cors',url:h.scope+'tax-engine.js?v=1'})).body,'current '+h.scope+'tax-engine.js');assert.equal(h.network.length,0);});
test('Unrelated requests and non-GET writes are never intercepted',async()=>{const h=harness();assert.equal(await h.event('fetch',{method:'POST',url:h.scope+'app.js'}),undefined);assert.equal(await h.event('fetch',{method:'GET',url:'https://other.test/tax-engine.js'}),undefined);assert.equal(await h.event('fetch',{method:'GET',url:'https://example.test/elsewhere/app.js'}),undefined);assert.equal(await h.event('fetch',{method:'GET',url:h.scope+'private-data.json'}),undefined);});
