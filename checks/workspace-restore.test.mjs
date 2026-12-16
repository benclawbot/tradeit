import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
function fixture(){const w={},ctx={window:w,TextEncoder};for(const mod of ['watchlist-model','watchlist-store','workspace-store','workspace-restore'])vm.runInNewContext(fs.readFileSync('dist/js/'+mod+'.js','utf8'),ctx);
const m=new Map();const storage={get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
return {w,m,storage,store:w.TradeItWorkspaceStore.open({storage,locks:{request:(n,o,fn)=>fn()}}),api:w.TradeItWorkspaceRestore}}
const wl=id=>({lists:[[{id,name:id,cls:'stock'}]],listNames:['Ideas'],active:0,grouping:[{sections:[],byTicker:{}}]});
const drawing=id=>({id,name:'segment',points:[{timestamp:2,value:3},{timestamp:4,value:5}],lock:false,visible:true});
const doc=files=>({format:'tradeit.workspace.backup',version:1,exportedAt:'2026-12-10T00:00:00Z',files});
test('real store export / settings input / preview / explicit commit; no clobber, stable repeated restores',async()=>{
 const {w,store,api}=fixture();await store.write('watchlist.json',wl('MSFT'));await store.write('prefs.json',{params:{theme:true}});await store.write('drawings/MSFT.json',{symbol:'MSFT',notes:'Local',tf:{'*':[drawing('one')]}});
 const b=doc({'watchlist.json':wl('AAPL'),'prefs.json':{params:{theme:false,grid:true}},'layout.json':{view:'1',panes:[{sym:'MSFT',cls:'stock',interval:'1d'}]},'drawings/MSFT.json':{symbol:'MSFT',notes:'Incoming',tf:{'*':[drawing('one'),drawing('two')]}}});
 const els=new Map();w.document={getElementById:k=>{if(!els.has(k))els.set(k,{addEventListener(){},click(){}});return els.get(k)}};let refreshed=false;
 api.bind({backup:()=>store.backup(),apply:c=>store.applyRestore(c),current:()=>wl('MSFT'),done:()=>refreshed=true});
 const picker=els.get('restore-picker');picker.files=[{size:400,text:async()=>JSON.stringify(b)}];await picker.onchange();assert.equal(els.get('restore-preview').hidden,false);assert.match(els.get('restore-summary').textContent,/1 new watchlists, 1 additional drawings/);assert.equal((await store.read('watchlist.json')).lists.length,1);await els.get('restore-apply').onclick();assert(refreshed);let out=await store.backup();
 assert.equal(out.files['watchlist.json'].lists[0][0].id,'MSFT');assert.equal(out.files['watchlist.json'].listNames[1],'Ideas (2)');assert.equal(out.files['drawings/MSFT.json'].notes,'Local');assert.equal(out.files['prefs.json'].params.theme,true);assert.equal(out.files['prefs.json'].params.grid,true);
 assert.equal(api.plan(api.parse(JSON.stringify(b)),out).changes.length,0);assert.equal(api.parse(JSON.stringify(out)).version,1)
});
test('refuses malformed, excessive, secret and prototype content including separate drafts',()=>{
 const {api}=fixture();for(const d of [{...doc({}),version:90},doc({'prefs.json':{params:{apiKey:'no'}}}),doc({'prefs.json':{notAllowed:2}}),doc({'drawings/../foo.json':[]}),doc({'layout.json':{panes:[{sym:'<script>'}]}}),{...doc({}),unsavedDrafts:{'private.key':'no'}}])assert.throws(()=>api.parse(JSON.stringify(d)));
 assert.throws(()=>api.parse(' '.repeat(8*1024*1024+1)));assert.throws(()=>api.parse(JSON.stringify(doc({'prefs.json':JSON.parse('{"__proto__":{}}')}))))
});
test('changed preimage aborts entire batch; quota rolls back prior writes',async()=>{
 const {store,storage,m}=fixture();await store.write('prefs.json',{params:{theme:true}});let steps=[{file:'watchlist.json',before:null,after:wl('AAPL')},{file:'prefs.json',before:{},after:{params:{}}}];await assert.rejects(store.applyRestore(steps),e=>e.code==='WORKSPACE_CONFLICT');assert.equal(await store.read('watchlist.json'),null);
 steps[1].before={params:{theme:true}};const original=storage.setItem;storage.setItem=(k,v)=>{if(k.endsWith('prefs.json'))throw Error('quota');original(k,v)};await assert.rejects(store.applyRestore(steps),/quota/);assert.equal(m.has('tradeit.workspace.v2:watchlist.json'),false);
});

test('same ID with edited points and changed notes are visible, not overwritten; identical backup is quiet',async()=>{
 const {w,api,store}=fixture();
 const item={...drawing('one'),styles:{color:'red',line:{width:2,style:'solid'}}};
 const path='drawings/MSFT.json', original={symbol:'MSFT',notes:'local memo',tf:{'1d':[item]}};
 await store.write(path,original);
 const local=await store.backup(),reordered={...item,styles:{line:{style:'solid',width:2},color:'red'}};
 const same=doc({[path]:{...original,tf:{'1d':[reordered]}}});
 const els=new Map();w.document={getElementById:k=>{if(!els.has(k))els.set(k,{addEventListener(){}});return els.get(k)}};
 const view=api.bind({backup:()=>store.backup(),apply:()=>assert.fail(),current:()=>null,done:()=>assert.fail()});
 const draft={...original,notes:'changed',tf:{'*':[{...item,points:[{timestamp:2,value:8}]}]}};
 await view.preview({...same,unsavedDrafts:{[path]:draft}});
 assert.match(els.get('restore-summary').textContent,/Nothing new to restore/);
 const choose=els.get('restore-draft');choose.checked=true;choose.onchange();
 assert.match(els.get('restore-summary').textContent,/1 drawing and 1 note for MSFT. Keeping the local versions. No files will change/);
 assert.equal(els.get('restore-apply').disabled,true);
 choose.checked=false;choose.onchange();assert.doesNotMatch(els.get('restore-summary').textContent,/Different in backup/);
 assert.deepEqual((await store.backup()).files,local.files);
});
test('mixed legacy, cross-timeframe and new drawings keep local values and list only differing symbols',()=>{
 const {api}=fixture(),d=drawing('one'),diff={...d,visible:false};
 const file=(symbol,tf,notes='')=>({symbol,tf,notes});
 const old=doc({'drawings/AAPL__1d.json':[d],'drawings/USDCHF.json':file('USDCHF',{'1d':[d]},'old'),'drawings/TSLA.json':file('TSLA',{},'kept')});
 const incoming=doc({'drawings/AAPL__1d.json':[diff,drawing('two')],'drawings/USDCHF.json':file('USDCHF',{'1d':[diff],'*':[diff,drawing('two')]},'changed'),'drawings/TSLA.json':file('TSLA',{},'kept')});
 const p=api.plan(api.parse(JSON.stringify(incoming)),old);
 assert.equal(p.stats.drawingConflicts,2);assert.equal(p.stats.noteConflicts,1);assert.equal(p.stats.drawings,2);
 assert.deepEqual([...p.stats.affected],['AAPL','USDCHF']);
 assert.equal(p.changes[0].after[0].visible,true);
 assert.equal(p.changes[1].after.notes,'old');assert.equal(p.changes[1].after.tf['*'][0].visible,true);
});
