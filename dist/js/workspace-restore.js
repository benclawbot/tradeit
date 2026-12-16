// Restore only TradeIt's portable, credential-free workspace format.
(function(root){
'use strict';
// New lists are capped at 5,000 rows, but files created before that limit
// must still be recoverable. Guard raw input before parsing and bound work.
const MAX_BYTES=16*1024*1024, MAX_FILES=25000, LEGACY_ROWS=100000;
const tooLarge='Maximum workspace file size is 16 MiB. Use selective transfers for larger backups.';
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),keys=(x,ok)=>obj(x)&&Object.keys(x).every(k=>ok.includes(k)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),str=(s,n)=>typeof s==='string'&&s.length<=n,fail=msg=>{throw Error(msg||'Invalid TradeIt backup.')};
const symbol=s=>str(s,100)&&/^[a-z\d^][a-z\d^=!:./_-]*$/i.test(s),safeId=s=>str(s,180)&&/^[a-z\d.:_*^!=/-]+$/i.test(s),frame=s=>/^([1-9]\d{0,3}(s|m|h|d|w|wk|mo|M)|\*)$/.test(s);
function checkTree(x,permitted,depth=0){
 if(depth>20)fail('Backup nesting exceeds the limit.');
 if(Array.isArray(x)){
   if(x.length>LEGACY_ROWS)fail();
   x.forEach(v=>checkTree(v,permitted,depth+1));
 }else if(obj(x)){
   for(const [k,v] of Object.entries(x)){
     if(!permitted(x,k))fail('Credentials and unsafe keys are not allowed in backups.');
     checkTree(v,permitted,depth+1);
   }
 }else if(typeof x==='number'&&!Number.isFinite(x))fail();
}
const cfg=x=>x===null||typeof x==='boolean'||typeof x==='number'||(str(x,120)&&/^[\w\s.,#()%-]*$/.test(x)&&!/(?:url|expression)\s*\(/i.test(x))||(Array.isArray(x)&&x.every(cfg))||(obj(x)&&Object.entries(x).every(([k,v])=>/^[A-Za-z0-9_.-]{1,70}$/.test(k)&&cfg(v)));
function ticker(t){return keys(t,['id','name','cls'])&&symbol(t.id)&&(!('name'in t)||str(t.name,240))&&(!('cls'in t)||/^[a-zA-Z0-9_-]{1,30}$/.test(t.cls))}
function watch(v){if(!keys(v,['symbols','lists','listNames','grouping','active','updated']))return false;
 const lists=v.lists??(v.symbols?[v.symbols]:null);if(!Array.isArray(lists)||lists.length<1||lists.length>120||!lists.every(l=>Array.isArray(l)&&l.length<=LEGACY_ROWS&&l.every(ticker)))return false;
 if(v.symbols&&(!Array.isArray(v.symbols)||!v.symbols.every(ticker)))return false;
 if(v.active!==undefined&&(!Number.isInteger(v.active)||v.active<0||v.active>=lists.length))return false;
 if(v.listNames&&(!Array.isArray(v.listNames)||v.listNames.length!==lists.length||!v.listNames.every(n=>str(n,200)&&n.trim())))return false;
 return !v.grouping||(Array.isArray(v.grouping)&&v.grouping.length===lists.length&&v.grouping.every(g=>keys(g,['sections','flags','byTicker'])&&Array.isArray(g.sections)&&g.sections.length<=60&&g.sections.every(s=>keys(s,['id','name'])&&safeId(s.id)&&str(s.name,100))&&['byTicker','flags'].every(k=>!g[k]||(obj(g[k])&&Object.entries(g[k]).every(([id,val])=>symbol(id)&&safeId(val))))))}
const names=new Set('segment straightLine verticalStraightLine horizontalStraightLine rayLine priceRange priceLine rect parallelStraightLine priceChannelLine fibonacciLine tradeitRiskReward volumeProfile'.split(' '));
function drawing(d){return keys(d,['id','groupId','name','points','styles','extendData','lock','visible'])&&safeId(d.id)&&names.has(d.name)&&Array.isArray(d.points)&&d.points.length<=16&&d.points.every(p=>keys(p,['timestamp','value'])&&Number.isFinite(p.timestamp)&&Number.isFinite(p.value))&&(!d.styles||cfg(d.styles))&&(!d.extendData||cfg(d.extendData))&&(!d.groupId||safeId(d.groupId))}
const list=x=>Array.isArray(x)&&x.length<=LEGACY_ROWS&&x.every(drawing);
function validate(k,v){if(k==='watchlist.json')return watch(v);if(k==='prefs.json')return keys(v,['params','toolColors','palette','drawStyle'])&&cfg(v);
 if(k==='layout.json')return keys(v,['panes','auto','view','sameSym'])&&Array.isArray(v.panes)&&v.panes.length>=1&&v.panes.length<=2&&v.panes.every(p=>keys(p,['sym','cls','interval','scale','dtype','indicators','params','styles'])&&(p.sym==null||symbol(p.sym))&&(!p.interval||frame(p.interval))&&(!p.styles||cfg(p.styles))&&(!p.params||cfg(p.params))&&(!p.indicators||(Array.isArray(p.indicators)&&p.indicators.every(s=>safeId(s))))&&['cls','scale','dtype'].every(k=>!p[k]||safeId(p[k])))&&['auto','sameSym'].every(k=>v[k]===undefined||typeof v[k]==='boolean')&&(v.view===undefined||[1,2,'1','2'].includes(v.view));
 const m=/^drawings\/([a-z\d^=!:._-]{1,100})\.json$/i.exec(k);if(!m)return false;
 if(Array.isArray(v))return m[1].includes('__')&&list(v);
 return keys(v,['symbol','notes','tf'])&&v.symbol===m[1]&&(!v.notes||str(v.notes,100000))&&obj(v.tf)&&Object.entries(v.tf).every(([k,a])=>frame(k)&&list(a))}
function parse(text){if(typeof text!=='string'||text.length>MAX_BYTES||new TextEncoder().encode(text).length>MAX_BYTES)fail(tooLarge);let b;try{b=JSON.parse(text)}catch{fail('Choose a valid TradeIt backup JSON file.')}
 if(!keys(b,['format','version','exportedAt','files','unsavedDrafts'])||b.format!=='tradeit.workspace.backup'||b.version!==1||!obj(b.files)||(b.unsavedDrafts!==undefined&&!obj(b.unsavedDrafts)))fail('Unsupported TradeIt backup format or version.');
 checkTree(b,root.TradeItWorkspaceStore.portableKeyPolicy([b.files,b.unsavedDrafts]));
 for(const group of [b.files,b.unsavedDrafts||{}]){if(Object.keys(group).length>MAX_FILES)fail('Too many workspace files.');for(const [f,v] of Object.entries(group))if(!validate(f,v))fail('Invalid or unsupported workspace file: '+f.slice(0,120))}
 return b}
function missing(a,b){if(!obj(a)||!obj(b))return a;const out={...a};for(const [k,v] of Object.entries(b))out[k]=Object.hasOwn(a,k)?missing(a[k],v):v;return out}
function mergeDraw(a,b){const seen=new Set(a.map(x=>x.id));return [...a,...b.filter(d=>!seen.has(d.id)&&(seen.add(d.id),true))]}
// A portable drawing is JSON. Object key order does not matter; point order does.
function identical(a,b){
 if(a===b)return true;
 if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>identical(v,b[i]));
 if(!obj(a)||!obj(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&identical(a[k],b[k]));
}
function compareLocal(stats,symbol,existing,source){
 if(!existing.length)return;
 const local=new Map(existing.map(d=>[d.id,d])),changed=new Set();
 for(const d of source){
   const prior=local.get(d.id);
   if(prior&&!changed.has(d.id)&&!identical(prior,d))changed.add(d.id);
 }
 if(changed.size){stats.drawingConflicts+=changed.size;stats.affected.add(symbol);}
}
function conflictSummary(stats){
 const {drawingConflicts:d,noteConflicts:n,affected}=stats;
 if(!affected.length)return '';
 const what=[d&&(d+' drawing'+(d===1?'':'s')),n&&(n+' note'+(n===1?'':'s'))].filter(Boolean).join(' and ');
 const symbols=affected.length<=8?affected.join(', '):affected.length+' symbols (listed below)';
 return 'Different in backup: '+what+' for '+symbols+'. Keeping the local versions. ';
}
// Export and selective transfer go through the *same* parser as Restore.
// Compact JSON avoids rejecting a list merely because it was pretty-printed.
function encode(doc){
 const text=JSON.stringify(doc);parse(text);return text;
}

function plan(b,stored,localWatch,options={}){
 const changes=[],stats={lists:0,drawings:0,settings:0,skipped:0,drawingConflicts:0,noteConflicts:0,affected:new Set(),drafts:Object.keys(b.unsavedDrafts||{}).length};
 const files=options.useDrafts?{...b.files,...b.unsavedDrafts}:b.files;
 const legacy=legacyMarkers(files);
 for(const [file,source] of Object.entries(files)){
   const before=stored.files[file]??null;
   let after=before;
   if(file==='watchlist.json'){
     const model=root.TradeItWatchlistModel,store=root.TradeItWatchlistStore;
     const normalize=v=>store.restore(v,[],model),src=normalize(source);
     // A never-saved starter workspace is not a user-created collection.
     // Without replacing it on a fresh device, a valid 120-list backup
     // wouldn't fit alongside the three demonstration lists.
     const dst=before?normalize(before):{lists:[],listNames:[],grouping:[],active:0};
     const li=dst.lists.slice(),ns=dst.listNames.slice(),gs=dst.grouping.slice();
     const mapped=[];
     for(let i=0;i<src.lists.length;i++){
       const base=src.listNames[i];let name=base,n=1;
       for(;;){
         const j=ns.findIndex(s=>s.toLowerCase()===name.toLowerCase());
         if(j<0){
           if(li.length>=store.MAX_LISTS)fail('Restoring would exceed the 120-watchlist limit.');
           mapped[i]=li.length;li.push(src.lists[i]);ns.push(name);gs.push(src.grouping[i]);stats.lists++;break;
         }
         if(same(li[j],src.lists[i])&&same(gs[j],src.grouping[i])){mapped[i]=j;break;}
         const suffix=' ('+(++n)+')';name=Array.from(base).slice(0,72-suffix.length).join('')+suffix;
       }
     }
     const proposed=mapped[src.active],active=options.openWatch||!before?proposed:dst.active;
     stats.watchName=ns[proposed];stats.watchChanged=active!==dst.active;
     if(li.length!==dst.lists.length || stats.watchChanged)
       after={...(before||{}),lists:li,listNames:ns,grouping:gs,active,symbols:li[0],updated:new Date().toISOString()};
   }else if(file.startsWith('drawings/')){
     if(Array.isArray(source)){
       const existing=Array.isArray(before)?before:[];
       compareLocal(stats,file.slice('drawings/'.length,file.lastIndexOf('__')),existing,source);
       after=mergeDraw(existing,source);
       stats.drawings+=after.length-(before?.length||0);
     }else{
       const dest=before||{symbol:source.symbol,notes:'',tf:{}},tf={...dest.tf};
       const existing=Object.values(tf).flat(), ids=new Set(existing.map(d=>d.id));
       const imported=Object.values(source.tf).flat();
       compareLocal(stats,source.symbol,existing,imported);
       if(dest.notes&&typeof source.notes==='string'&&dest.notes!==source.notes){
         stats.noteConflicts++;stats.affected.add(source.symbol);
       }
       const incoming=imported.filter(d=>!ids.has(d.id)&&(ids.add(d.id),true));
       if(incoming.length){stats.drawings+=incoming.length;tf['*']=mergeDraw(mergeDraw([],existing),incoming)}
       // Don't rewrite a thousand empty files left by previous versions.
       // Keep a tombstone when it masks drawings in a legacy timeframe file.
       if(!before&&!incoming.length&&!source.notes&&!legacy.has(file)){stats.skipped++;continue;}
       after={...dest,notes:dest.notes||source.notes||'',tf};
     }
   }else{
     const replaceLayout=file==='layout.json' && options.useLayout;
     after=before===null||replaceLayout?source:missing(before,source);
     if(!same(before,after)){stats.settings++;if(replaceLayout && before)stats.layoutReplaced=true;}
   }
   if(!same(after,before)){
     if(!validate(file,after))fail('Merged file would exceed workspace limits: '+file.slice(0,120));
     changes.push({file,before,after});
   }else stats.skipped++;
 }
 stats.affected=[...stats.affected].sort();
 return {changes,stats}
}

function legacyMarkers(files){return new Set(Object.keys(files).filter(f=>Array.isArray(files[f]))
  .map(f=>f.slice(0,f.lastIndexOf('__'))+'.json'));}

function bindPersistence($){
 const persist=$('workspace-persist'),message=$('workspace-persist-result');
 let storage;
 try {storage=root.navigator?.storage;}catch{}
 if(!persist||!message||typeof storage?.persist!=='function')return;
 persist.hidden=false;
 const already=()=>{persist.hidden=true;message.textContent='Persistent storage granted for this site. Keep a backup in case you clear the browser or lose this device.';};
 message.textContent='Ask your browser to keep local records when space is low. This does not create a backup or change API key settings.';
 persist.onclick=async()=>{
   persist.disabled=true;
   try {
     if(await storage.persist())already();
     else message.textContent='Your browser did not grant persistent storage. Saved records are unchanged. Keep a backup.';
   }catch{message.textContent='Your browser could not grant persistent storage. Keep a backup.';}
   finally{persist.disabled=false;}
 };
 // A passive check is separate from the explicit, user-initiated request.
 if(typeof storage.persisted==='function')Promise.resolve().then(()=>storage.persisted()).then(v=>{if(v)already();}).catch(()=>{});
}

function bind({backup,apply,current,done}){
 const d=root.document,$=id=>d.getElementById(id),pick=$('restore-picker'),open=$('workspace-restore'),box=$('restore-preview'),button=$('restore-apply'),cancel=$('restore-cancel'),summary=$('restore-summary'),status=$('workspace-export-result');
 const layout=$('restore-layout'),watch=$('restore-watch'),draft=$('restore-draft');
 let proposed=null,token=0,busy=false;
 bindPersistence($);
 function reset(){token++;proposed=null;box.hidden=true;pick.value='';for(const el of [layout,watch,draft]){el.checked=false;el.onchange=null;}}
 open.onclick=()=>{if(!busy){reset();status.textContent='';pick.click()}};
 cancel.onclick=()=>{if(!busy){reset();status.textContent='Restore canceled. Nothing changed.'}};
 $('data-settings').addEventListener('close',()=>{if(!busy)reset()});
 async function preview(load,label='Backup'){
   if(busy)return;reset();const turn=token;
   try{
     const b=parse(await load()),dest=await backup();if(turn!==token)return;
     if(dest.unsavedDrafts)fail('Export or resolve your unsaved edits before restoring.');
     const local=current();
     const render=()=>{
       if(turn!==token||busy)return;
       try{
         const p=plan(b,dest,local,{openWatch:watch.checked,useLayout:layout.checked,useDrafts:draft.checked});
         proposed=p;const a=p.stats;
         $('restore-draft-choice').hidden=!a.drafts;
         $('restore-layout-choice').hidden=!((draft.checked&&b.unsavedDrafts?.['layout.json'])||b.files['layout.json'])||!dest.files['layout.json'];
         $('restore-watch-choice').hidden=!a.watchName||!dest.files['watchlist.json'];
         $('restore-watch-name').textContent=a.watchName||'';
         const details=$('restore-conflicts');
         if(details){
           details.open=false;details.hidden=a.affected.length<=8;
           $('restore-symbols').textContent=details.hidden?'':a.affected.join(', ');
         }
         summary.textContent=label+': '+a.lists+' new watchlists, '+a.drawings+' additional drawings, '+a.settings+' settings/layout updates. '+
           (a.layoutReplaced?'The current chart layout will be replaced. ':'')+
           (a.drafts?(draft.checked?'Using drafts in place of saved files for this preview. ':a.drafts+' unsaved draft files will be skipped. '):'')+
           conflictSummary(a)+
           (p.changes.length?p.changes.length+' files will change. Existing lists and drawing IDs stay intact. The app will reload.':a.affected.length?'No files will change.':'Nothing new to restore.');
         button.disabled=!p.changes.length;box.hidden=false;status.textContent='';
       }catch(e){proposed=null;button.disabled=true;status.textContent=e.message||'Could not preview this backup.';}
     };
     layout.onchange=watch.onchange=draft.onchange=render;
     render();
   }catch(e){if(turn===token)status.textContent=e.message||'Could not read this backup.'}
 }
 pick.onchange=()=>{const f=pick.files?.[0];if(!f)return;return preview(()=>{if(f.size>MAX_BYTES)fail(tooLarge);return f.text()})};
 button.onclick=async()=>{
   if(busy||!proposed?.changes.length)return;
   busy=true;button.disabled=cancel.disabled=open.disabled=layout.disabled=watch.disabled=draft.disabled=true;
   try{await apply(proposed.changes);reset();status.textContent='Workspace restored.';done()}
   catch(e){reset();status.textContent=e.message||'Could not restore. Preview the file again.'}
   finally{busy=false;cancel.disabled=open.disabled=layout.disabled=watch.disabled=draft.disabled=false}
 };
 return {preview:(doc,label)=>preview(()=>JSON.stringify(doc),label)};
}
root.TradeItWorkspaceRestore=Object.freeze({parse,encode,plan,bind,MAX_BYTES,tooLarge});
})(window);
