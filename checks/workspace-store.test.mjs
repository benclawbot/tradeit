import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import test from 'node:test';
const window={};vm.runInNewContext(fs.readFileSync(new URL('../dist/js/workspace-store.js',import.meta.url),'utf8'),{window});const prefix='tradeit.workspace.v1:';
function setup(){const m=new Map(),storage={key:i=>[...m.keys()][i],get length(){return m.size},getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};let turn=Promise.resolve();const locks={request:(n,o,fn)=>{const p=turn.then(fn);turn=p.catch(()=>{});return p}};const open=(extra={})=>window.TradeItWorkspaceStore.open({storage,locks,...extra});return {storage,m,open}}
test('legacy JSON is readable; next write upgrades; stale tabs cannot replace newer watchlist',async()=>{const {m,open}=setup();m.set(prefix+'watchlist.json','{"symbols":["A"]}');const a=open(),b=open();await Promise.all([a.read('watchlist.json'),b.read('watchlist.json')]);const r=await Promise.allSettled([a.write('watchlist.json',{symbols:['A','B']}),b.write('watchlist.json',{symbols:['A','C']})]);assert.equal(r[0].value.revision,1);assert.equal(r[1].reason.code,'WORKSPACE_CONFLICT');const backup=await b.backup();assert.equal(backup.files['watchlist.json'].symbols[1],'B');assert.equal(backup.unsavedDrafts['watchlist.json'].symbols[1],'C');assert.equal((await b.read('watchlist.json')).symbols[1],'C');await b.reload('watchlist.json');assert.equal((await b.write('watchlist.json',{symbols:['D']})).revision,2)});
test('blind overwrite rejected; snapshots exclude non-workspace keys, tokens and nested credentials',async()=>{const {m,open}=setup();m.set('tradeit.alphaVantageKey.v2','SECRET');m.set(prefix+'key.json','"SECRET"');m.set(prefix+'prefs.json',JSON.stringify({theme:'dark',nested:{apiKey:'SECRET',password:'SECRET'}}));const s=open();await assert.rejects(s.write('prefs.json',{}),e=>e.code==='WORKSPACE_CONFLICT');const text=JSON.stringify(await s.backup());assert(!text.includes('SECRET'));assert(!text.includes('key.json'));assert.throws(()=>s.read('../data.json'));assert.equal((await s.write('drawings/AAPL.json',{tf:{}})).revision,1)});
test('missing serialization leaves explicit unsaved draft and available backup',async()=>{const {open}=setup();const s=open({locks:null,indexedDB:null});await assert.rejects(s.write('layout.json',{view:2}),e=>e.code==='WORKSPACE_UNSAFE');assert.equal((await s.backup()).unsavedDrafts['layout.json'].view,2)});
test('future schema and quota are not silently overwritten',async()=>{const {m,open,storage}=setup();m.set(prefix+'layout.json',JSON.stringify({format:'tradeit.workspace.file',version:99}));const s=open();await assert.rejects(s.read('layout.json'),e=>e.code==='WORKSPACE_FORMAT');storage.setItem=()=>{throw Error('quota')};await assert.rejects(s.write('prefs.json',{theme:'dark'}),/quota/);assert.equal(s.pending()[0],'prefs.json')});
test('legacy tabs cannot overwrite authoritative v2; mixed-prefix backup prefers v2 and leaves v1 intact',async()=>{const {open,m}=setup();const w='watchlist.json';m.set(prefix+w,'{"v":"original"}');m.set(prefix+'layout.json','{"view":2}');const s=open();await s.read(w);await s.write(w,{v:'canonical'});assert.equal(m.get(prefix+w),'{"v":"original"}');assert(m.has('tradeit.workspace.v2:'+w));m.set(prefix+w,'{"v":"old-tab-clobber"}');assert.equal((await open().read(w)).v,'canonical');const saved=await s.backup();assert.equal(saved.files[w].v,'canonical');assert.equal(saved.files['layout.json'].view,2);assert.equal(Object.keys(saved.files).length,2);await s.write(w,{v:'next'});assert.equal((await open().read(w)).v,'next')});
test('mixed-version session: old tab edits v1 after upgrade, preview is recoverable without reviving deleted lists',async()=>{
 const {m,open}=setup(),f='watchlist.json',seed={lists:[[{id:'CAT'}]],listNames:['First']},modern=open();m.set(prefix+f,JSON.stringify(seed));
 assert.equal(await modern.legacyWatchlistBackup(),null);await modern.read(f);await modern.write(f,{...seed,updated:'now',active:0});
 assert.equal(await modern.legacyWatchlistBackup(),null);
 await modern.write(f,{lists:[[]],listNames:['Empty']});
 const old={lists:[[{id:'CAT'}],[{id:'AMD'}]],listNames:['First','Old-tab picks'],grouping:[{},{}],active:1};
 m.set(prefix+f,JSON.stringify(old));const before=[...m],fresh=open();
 assert.deepEqual(JSON.parse(JSON.stringify(await fresh.read(f))),{lists:[[]],listNames:['Empty']});
 const preview=await fresh.legacyWatchlistBackup();assert.deepEqual(JSON.parse(JSON.stringify(preview.files[f])),old);assert.deepEqual([...m],before);
});
test('recovery offers only supported reasons and preserves malformed primary bytes',async()=>{
 const {m,open}=setup(),f='watchlist.json',k='tradeit.workspace.v2:'+f,legacy={lists:[[{id:'AAA'}]],updated:'2026-12-10T18:05:00Z'};
 m.set(prefix+f,JSON.stringify(legacy));m.set(k,JSON.stringify({lists:[[]],updated:'2026-12-10T17:05:00Z'}));let s=open();
 assert.equal((await s.legacyWatchlistBackup()).recoveryReason,'legacy-newer');
 m.set(k,'{');assert.equal((await s.legacyWatchlistBackup()).recoveryReason,'primary-invalid');assert.equal(m.get(k),'{');
});
test('explicit damaged-primary recovery compares both raw snapshots, preserves exact bytes and ignores mutable preview contents',async()=>{
 const {m,open}=setup(),f='watchlist.json',k='tradeit.workspace.v2:'+f,legacy=JSON.stringify({lists:[[{id:'LEGACY'}]]});
 m.set(prefix+f,legacy);m.set(k,'broken');const s=open(),preview=await s.legacyWatchlistBackup();m.set(k,'broken again');
 await assert.rejects(s.recoverInvalidLegacyWatchlist(preview),e=>e.code==='WORKSPACE_CONFLICT');
 const checked=await s.legacyWatchlistBackup();checked.files[f].lists=[];
 assert.equal((await s.recoverInvalidLegacyWatchlist(checked)).ok,true);
 assert.equal((await s.read(f)).lists[0][0].id,'LEGACY');assert.equal(m.get(prefix+f),legacy);assert([...m].some(([key,v])=>key.startsWith('tradeit.recovery.preserved:')&&v==='broken again'));
});
test('future envelope never replaced by recovery',async()=>{const {m,open}=setup(),f='watchlist.json',k='tradeit.workspace.v2:'+f;
 m.set(prefix+f,JSON.stringify({lists:[[{id:'CAT'}]]}));const future=JSON.stringify({format:'tradeit.workspace.file',version:55,data:{}});m.set(k,future);const s=open();
 await assert.rejects(s.recoverInvalidLegacyWatchlist(await s.legacyWatchlistBackup()),e=>e.code==='WORKSPACE_FORMAT');assert.equal(m.get(k),future);
});
