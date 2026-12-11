import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const doc=files=>({format:'tradeit.workspace.backup',version:1,files});
const row=id=>({id,name:id,cls:'stock'});
const lines=(id,v=3)=>({id,name:'horizontalStraightLine',points:[{timestamp:2,value:v}]});
const symbolFile=(symbol,drawings=[],notes='')=>({symbol,notes,tf:{'*':drawings}});

function fixture(){
  const records=new Map(),els=new Map();
  const localStorage={
    get length(){return records.size},
    key:i=>[...records.keys()][i],
    getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)
  };
  const document={documentElement:{classList:{contains:()=>false}},getElementById:k=>{
    if(!els.has(k))els.set(k,{addEventListener(){},click(){}});
    return els.get(k);
  }};
  const navigator={locks:{request:(n,o,fn)=>fn()}};
  const w={localStorage,navigator,document,TradeItKeyVault:{open:()=>({})}};
  const ctx=vm.createContext({window:w,localStorage,navigator,document,TextEncoder});
  for(const mod of ['watchlist-model','watchlist-store','workspace-store','workspace-restore','data','drawings'])
    vm.runInContext(fs.readFileSync('dist/js/'+mod+'.js','utf8'),ctx,{filename:mod+'.js'});
  return {w,records,els,store:w.TradeItWorkspaceStore.open(),api:w.TradeItWorkspaceRestore,
    lists:w.TradeItWatchlistStore,model:w.TradeItWatchlistModel};
}

test('new list cap is explicit; a larger legacy collection still round trips without truncation',async()=>{
  const {store,api,lists,model}=fixture();
  const rows=Array.from({length:5001},(_,i)=>row('T'+i));
  const current=lists.restore({lists:[[]],listNames:['Ideas']},[],model);
  assert.throws(()=>lists.append(current,[{name:'Old',symbols:rows}],0,model),/5000/);
  assert.equal(lists.append(current,[{name:'Full',symbols:rows.slice(1)}],0,model).lists[1].length,5000);
  assert.throws(()=>lists.create(current,' ideas ',model),/already exists/);
  const created=lists.create(current,' New   list ',model);
  assert.equal(created.listNames[created.active],'New list');
  assert.equal(created.lists[created.active].length,0);
  const old={lists:[rows,...Array.from({length:119},()=>[])],active:119};
  const parsed=api.parse(api.encode(doc({'watchlist.json':old})));
  const proposal=api.plan(parsed,await store.backup(),current);
  await store.applyRestore(proposal.changes);
  const output=api.parse(api.encode(await store.backup()));
  const result=output.files['watchlist.json'];
  assert.equal(result.lists.length,120);
  assert.equal(result.active,119);
  assert.equal(result.lists[0].length,5001);
  assert.equal(result.lists[0][5000].id,'T5000');
  assert.equal(api.plan(parsed,output).changes.length,0);
  assert.throws(()=>lists.create(result,'Extra',model),/120/);
});

test('chart visits are read-only; portable export skips empty history without resurrecting deleted legacy drawings',async()=>{
  const {records,api,w}=fixture();
  for(let i=0;i<1001;i++)await w.TD.migrateValueFile('T'+i,'stock');
  assert.equal(records.size,0);
  const legacy=(symbol,value)=>records.set('tradeit.workspace.v1:drawings/'+symbol+'.json',JSON.stringify(value));
  for(let i=0;i<1001;i++)legacy('T'+i,symbolFile('T'+i));
  legacy('AAPL__1d',[lines('removed')]);
  legacy('AAPL',symbolFile('AAPL'));
  legacy('MSFT',symbolFile('MSFT',[],'Remember this'));
  const complete=await w.TD.exportWorkspace();
  assert.equal(Object.keys(api.parse(api.encode(complete)).files).length,1004);
  const portable=api.parse(api.encode(await w.TD.exportWorkspace({portable:true})));
  assert.equal(Object.keys(portable.files).length,3);
  const dest=fixture(),proposal=dest.api.plan(portable,await dest.store.backup());
  await dest.store.applyRestore(proposal.changes);
  const restored=await dest.w.TD.loadValueFile('AAPL') || await dest.w.TD.migrateValueFile('AAPL','stock');
  assert.equal(Object.values(restored.tf).flat().length,0);
  assert.equal((await dest.w.TD.loadValueFile('MSFT')).notes,'Remember this');
});

test('persistence is requested only on click; draft restore requires preview and explicit approval',async()=>{
  const {store,api,w,els}=fixture();
  let requests=0,refreshed=false;
  w.navigator.storage={persisted:async()=>false,persist:async()=>{requests++;return true}};
  api.bind({backup:()=>store.backup(),apply:c=>store.applyRestore(c),current:()=>null,done:()=>{refreshed=true}});
  const value=id=>({'watchlist.json':{lists:[[row(id)]],listNames:['Ideas'],active:0}});
  const payload={...doc(value('AAPL')),unsavedDrafts:value('MSFT')};
  const pick=els.get('restore-picker');
  pick.files=[{size:100,text:async()=>api.encode(payload)}];
  await pick.onchange();
  assert.match(els.get('restore-summary').textContent,/draft files will be skipped/);
  const draft=els.get('restore-draft');
  draft.checked=true;draft.onchange();
  assert.match(els.get('restore-summary').textContent,/Using drafts/);
  assert.equal(await store.read('watchlist.json'),null);
  await els.get('restore-apply').onclick();
  assert.equal(refreshed,true);
  assert.equal((await store.read('watchlist.json')).lists[0][0].id,'MSFT');
  assert.equal(requests,0);
  await els.get('workspace-persist').onclick();
  assert.equal(requests,1);
  assert.match(els.get('workspace-persist-result').textContent,/granted/);
});

test('stale linked edits preserve newer changes, hidden drawings and deletions from the other pane',()=>{
  const {w}=fixture(),base=[lines('edited'),lines('deleted'),lines('removed')];
  const latest=[lines('edited',8),lines('hidden'),lines('removed')],current=[lines('edited'),lines('deleted'),lines('new')];
  const merged=w.TDRAW.mergeChanges(latest,base,current);
  assert.deepEqual(JSON.parse(JSON.stringify(merged)),[lines('edited',8),lines('hidden'),lines('new')]);
});

test('real token-like symbols keep their flags, groups and drawings; unrelated credentials remain blocked',async()=>{
  const {store,api}=fixture(),ticker='TOKENUSDT',other='COOKIEUSDT';
  const watch={lists:[[{id:ticker,cls:'crypto'},{id:other,cls:'crypto'}]],
    grouping:[{sections:[{id:'sec-1',name:'Ideas'}],byTicker:{[ticker]:'sec-1'},flags:{[other]:'red'}}]};
  const file='drawings/'+ticker+'.json';
  await store.write('watchlist.json',watch);
  await store.write(file,symbolFile(ticker,[lines('mine')]));
  const exported=api.parse(api.encode(await store.backup({portable:true})));
  const dest=fixture();
  await dest.store.applyRestore(dest.api.plan(exported,await dest.store.backup()).changes);
  const group=(await dest.store.read('watchlist.json')).grouping[0];
  assert.equal(group.byTicker[ticker],'sec-1');
  assert.equal(group.flags[other],'red');
  assert.equal((await dest.store.read(file)).tf['*'][0].id,'mine');
  for(const key of ['refreshToken','TOKENUSDT','COOKIEUSDT','apiKey','SECRET']){
    assert.throws(()=>api.encode(doc({'prefs.json':{params:{[key]:'red'}}})),/unsafe keys/);
    const invalid=structuredClone(watch);
    invalid.grouping[0].flags[key]='not-a-color';
    assert.throws(()=>api.encode(doc({'watchlist.json':invalid})),/unsafe keys/);
  }
  const emptyNotes=symbolFile(other,[]);emptyNotes.secret='private';
  await store.write('drawings/'+other+'.json',emptyNotes);
  assert.ok(!api.encode(await store.backup()).includes('private'));
});
