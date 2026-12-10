import assert from 'node:assert/strict';import test from 'node:test';import fs from 'node:fs';import vm from 'node:vm';
const read=f=>fs.readFileSync(new URL('../dist/js/'+f,import.meta.url),'utf8'),app=read('app.js');
test('all ticker/section actions incl pointer drag route through shared Undo',()=>{
 for(const name of ['removeWatchTicker','moveWatchlist','reorderWatchlist','openTickerSectionMove','confirmWatchSectionDelete','showWatchSectionMenu']){
  const block=app.split('function '+name+'(')[1].split('\n  function ')[0];assert.match(block,/captureWatchUndo\(/,name);assert.match(block,/watchCommit\(false,undo\)/,name);
 }assert.match(app,/if \(t\) reorderWatchlist\(/);
});
test('guarded Undo cannot overwrite other tabs, newer same-tab saves, or an in-flight UI change',async()=>{
 const window={};vm.runInNewContext(read('workspace-store.js'),{window});const m=new Map,storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 const locks={request:async(n,opts,fn)=>fn()},create=()=>window.TradeItWorkspaceStore.open({storage,locks}),a=create(),b=create(),f='watchlist.json';
 const {revision}=await a.write(f,{rows:['B']});await b.read(f);await b.write(f,{rows:['C']});
 await assert.rejects(a.write(f,{rows:['A']},{revision,valid:()=>true}),e=>e.code==='WORKSPACE_CONFLICT');assert.equal(a.pending().length,0);assert.deepEqual((await a.reload(f)).rows.join(','),'C');
 await assert.rejects(a.write(f,{rows:['A']},{revision:2,valid:()=>false}),e=>e.code==='WORKSPACE_CONFLICT');assert.equal(a.pending().length,0);
 await a.write(f,{rows:['D']});await assert.rejects(a.write(f,{rows:['A']},{revision:2,valid:()=>true}),e=>e.code==='WORKSPACE_CONFLICT');
 await a.write(f,{rows:['C']},{revision:3,valid:()=>true});assert.equal((await a.reload(f)).rows[0],'C');
});
test('click restores full ticker settings, section order, flags and sort only after successful persistence',async()=>{
 class N{append(...kids){this.kids=kids}setAttribute(){}remove(){this.removed=true}focus(){}}
 const body=new N,state={wlActive:0,watchlists:[[{id:'A'},{id:'B'}]],watchMeta:[{sections:[{id:'g',name:'Group'}],byTicker:{A:'g'},flags:{A:'red'}}],watchNames:['Mine'],foldedGroups:[new Set(['g'])],sideSort:{key:'name',dir:1}};
 const env={state,document:{body,createElement:()=>new N},setTimeout:()=>1,clearTimeout(){},watchCollection:()=>({lists:state.watchlists,grouping:state.watchMeta,listNames:state.watchNames,active:0}),renderWatchlist(){},saveWatchlistNow:async()=>({ok:true,revision:8}),storeTickers:(i,x)=>state.watchlists[i]=x,localStorage:{setItem(){}},queueVisibleQuotes(){},invalidateWatchQuotes(){},msg(){},$:()=>null,TD:{postSave:async(f,c,g)=>{assert.equal(g.revision,8);assert(g.valid());assert.equal(JSON.parse(c).lists[0].length,2);}}};
 vm.createContext(env);vm.runInContext(app.slice(app.indexOf('  let undoGeneration'),app.indexOf('  function removeWatchTicker')),env);
 const old=env.captureWatchUndo('A removed');state.watchlists[0]=[{id:'B'}];state.watchMeta[0]={sections:[],byTicker:{}};state.foldedGroups[0].clear();state.sideSort={key:'manual',dir:1};env.watchCommit(false,old);await Promise.resolve();
 await body.kids[0].kids[1].onclick();assert.equal(state.watchlists[0][0].id,'A');assert.equal(state.watchMeta[0].flags.A,'red');assert.equal(state.watchMeta[0].byTicker.A,'g');assert.equal(state.sideSort.key,'name');assert(state.foldedGroups[0].has('g'));assert(body.kids[0].removed);
});
