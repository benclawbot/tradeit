// Versioned local workspace. All cooperating tabs use the same origin lock;
// re-check the exact raw snapshot inside it, including legacy/unversioned writes.
(function(root){
'use strict';
const LEGACY='tradeit.workspace.v1:',PREFIX='tradeit.workspace.v2:', FORMAT='tradeit.workspace.file', LOCK='tradeit.workspace.transaction.v2';
const allowed=f=>typeof f==='string'&&(/^(?:watchlist|prefs|layout)\.json$/.test(f)||/^drawings\/[a-z\d^=!:._-]{1,100}\.json$/i.test(f));
function fileKey(f){if(!allowed(f))throw TypeError('Invalid workspace file.');return PREFIX+f}
function fault(code,message){return Object.assign(new Error(message),{code})}
function unpack(raw){
 if(raw===null)return {revision:0,data:null};
 const j=JSON.parse(raw);if(j?.format!==FORMAT)return {revision:0,data:j};
 if(j.version!==2||!Number.isSafeInteger(j.revision)||j.revision<1||!Object.hasOwn(j,'data'))throw fault('WORKSPACE_FORMAT','This workspace file uses an unsupported version. Nothing was overwritten.');
 return j
}
const forbidden=/api.?key|access.?key|private.?key|secret|token|password|passwd|authorization|credential|cookie|bearer|alpha.?vantage.?key/i;
// Some legitimate symbols contain words such as TOKEN and COOKIE. Only
// exempt exact drawing-file keys and normalized, known-symbol sidecar values.
// Object identity binds each exception to that one map, never to nested fields.
function portableKeyPolicy(groups){
 const files=new WeakSet(),sidecars=new WeakMap();
 for(const group of groups){
   if(!group||typeof group!=='object')continue;
   files.add(group);
   const watch=group['watchlist.json'],model=root.TradeItWatchlistModel;
   if(!model||!Array.isArray(watch?.grouping))continue;
   const lists=Array.isArray(watch.lists)?watch.lists:[watch.symbols];
   watch.grouping.forEach((item,i)=>{
     if(!Array.isArray(lists[i]))return;
     const normalized=model.normalize(item,lists[i]);
     for(const field of ['byTicker','flags']){
       if(item?.[field]&&typeof item[field]==='object'&&normalized[field])
         sidecars.set(item[field],normalized[field]);
     }
   });
 }
 return function permitted(parent,k){
   if(['__proto__','constructor','prototype'].includes(k))return false;
   if(!forbidden.test(k))return true;
   if(files.has(parent)&&allowed(k)&&k.startsWith('drawings/')){
     const symbol=k.slice(9,-5),data=parent[k];
     return data?.symbol===symbol || (Array.isArray(data)&&/^.+__[1-9]\d{0,3}(s|m|h|d|w|wk|mo|M)$/.test(symbol));
   }
   const known=sidecars.get(parent);
   return !!known && Object.hasOwn(known,k) && known[k]===parent[k];
 };
}
function cleanBackup(value,file){
 const permitted=portableKeyPolicy([{[file]:value}]);
 return JSON.parse(JSON.stringify(value,function(k,v){return permitted(this,k)?v:undefined}));
}
function open(opts={}){
 const storage=()=>opts.storage??root.localStorage;
 const locks=()=>('locks'in opts?opts.locks:root.navigator?.locks);
 const indexed=()=>('indexedDB'in opts?opts.indexedDB:root.indexedDB);
 const seen=new Map(),unsaved=new Map(),recoveryPreviews=new WeakMap();let tail=Promise.resolve(),dbReady=null;
 function queue(fn){const p=tail.then(fn);tail=p.catch(()=>{});return p}
 function serialize(fn){
   if(locks()?.request)return locks().request(LOCK,{mode:'exclusive'},fn);
   const idb=indexed();if(!idb)return Promise.reject(fault('WORKSPACE_UNSAFE','Safe local saving is unavailable in this browser. Your changes are not saved; export a backup or use another browser.'));
   if(!dbReady)dbReady=new Promise((resolve,reject)=>{const r=idb.open(LOCK,1);r.onupgradeneeded=()=>r.result.createObjectStore('mutex');r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();dbReady=null};resolve(db)};r.onerror=()=>{dbReady=null;reject(r.error)};r.onblocked=()=>reject(fault('WORKSPACE_BUSY','Close other TradeIt tabs and try again.'))});
   return dbReady.then(db=>new Promise((resolve,reject)=>{const tx=db.transaction('mutex','readwrite'),r=tx.objectStore('mutex').get('turn');let value,err;
    r.onsuccess=()=>{try{value=fn()}catch(e){err=e;tx.abort()}};tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(err||tx.error||Error('Local storage could not be locked.'))}))
 }
 function snapshot(st,file,key){const cur=st.getItem(key);if(cur!==null)return {raw:cur,source:PREFIX};const old=st.getItem(LEGACY+file);return {raw:old,source:old===null?'':LEGACY}}
 function read(file){const key=fileKey(file);return queue(()=>{if(unsaved.has(file))return JSON.parse(unsaved.get(file));const snap=snapshot(storage(),file,key),j=unpack(snap.raw);seen.set(file,snap);return j.data})}
 function reload(file){const key=fileKey(file);return queue(()=>{const snap=snapshot(storage(),file,key),j=unpack(snap.raw);seen.set(file,snap);unsaved.delete(file);return j.data})}
 function write(file,content,guard){const key=fileKey(file),json=typeof content==='string'?content:JSON.stringify(content),data=JSON.parse(json);
  return queue(async()=>{if(!guard)unsaved.set(file,json);return serialize(()=>{
    const st=storage(),snap=snapshot(st,file,key),last=unpack(snap.raw),previous=seen.get(file)||{source:'',raw:null};
    if(guard&&(last.revision!==guard.revision||unsaved.has(file)||!guard.valid()))throw fault('WORKSPACE_CONFLICT','Watchlist changed; undo was not applied.');
    if(previous.source!==snap.source||previous.raw!==snap.raw)throw fault('WORKSPACE_CONFLICT','Another tab changed '+file+'. Your changes were not saved. Export your draft before reloading.');
    const revision=last.revision+1;if(!Number.isSafeInteger(revision))throw Error('Workspace revision limit reached.');
    const next=JSON.stringify({format:FORMAT,version:2,revision,data});st.setItem(key,next);
    if(st.getItem(key)!==next)throw fault('WORKSPACE_CONFLICT','A concurrent write prevented verification. Your changes were not saved.');
    seen.set(file,{source:PREFIX,raw:next});unsaved.delete(file);return {ok:true,revision}
  })})
 }
 function backup({portable=false}={}){return queue(()=>{const st=storage(),files=Object.create(null),drafts=Object.create(null);
   const collect=()=>{const names=new Set();for(let i=0;i<st.length;i++){const k=st.key(i);if(!k)continue;const prefix=k.startsWith(PREFIX)?PREFIX:k.startsWith(LEGACY)?LEGACY:null;if(!prefix)continue;const name=k.slice(prefix.length);if(allowed(name))names.add(name)}
    for(const name of names){const {raw}=snapshot(st,name,fileKey(name));if(raw!==null)files[name]=cleanBackup(unpack(raw).data,name)}
    if(portable){
      // Keep empty tombstones if they mask older per-timeframe drawing files;
      // omit only empty records produced by merely visiting a chart.
      const legacySymbols=new Set(Object.keys(files).filter(f=>Array.isArray(files[f]))
        .map(f=>f.slice(0,f.lastIndexOf('__'))+'.json'));
      for(const [name,data] of Object.entries(files)){
        if(!name.startsWith('drawings/')||legacySymbols.has(name)||!data?.tf||
           data.notes||!Object.keys(data).every(k=>['symbol','notes','tf'].includes(k)))continue;
        if(Object.values(data.tf).every(items=>Array.isArray(items)&&!items.length))delete files[name];
      }
    }
    for(const [f,s]of unsaved)drafts[f]=cleanBackup(JSON.parse(s),f);return {format:'tradeit.workspace.backup',version:1,exportedAt:new Date().toISOString(),files,...(unsaved.size?{unsavedDrafts:drafts}:{})}};
   // Read-only backup is also available when safe writes cannot be locked.
   if(!locks()?.request&&!indexed())return collect();return serialize(collect)
 })}
 // The caller must preview all changes first. Lock the entire batch, check
 // every preimage before writing, and roll back prepared writes on quota failure.
 function applyRestore(changes){return queue(()=>serialize(()=>{
  if(unsaved.size)throw fault('WORKSPACE_CONFLICT','Export or resolve unsaved edits before restoring.');
  const st=storage(),steps=changes.map(({file,before,after})=>{
   const key=fileKey(file),snap=snapshot(st,file,key),last=unpack(snap.raw),prior=seen.get(file);
   if((prior&&(prior.raw!==snap.raw||prior.source!==snap.source))||JSON.stringify(last.data)!==JSON.stringify(before))
    throw fault('WORKSPACE_CONFLICT','The workspace changed after preview. Nothing was restored; preview the file again.');
   if(!Number.isSafeInteger(last.revision+1))throw Error('Workspace revision limit reached.');
   return {file,key,old:st.getItem(key),next:JSON.stringify({format:FORMAT,version:2,revision:last.revision+1,data:after})}
  });
  const done=[];try{for(const x of steps){st.setItem(x.key,x.next);done.push(x);if(st.getItem(x.key)!==x.next)throw Error("Could not verify restored data. Changes were rolled back.")}}catch(e){for(const x of done.reverse()){if(x.old===null)st.removeItem(x.key);else st.setItem(x.key,x.old)}throw e}
  for(const x of steps)seen.set(x.file,{source:PREFIX,raw:x.next});return {ok:true,files:steps.length}
 }))}
 // Read-only manual recovery for an old tab's independent v1 writes. An intentionally
 // empty current record is authoritative: never select the legacy copy at startup.
 function legacyWatchlistBackup(){return queue(()=>{
   const st=storage(),f='watchlist.json',old=st.getItem(LEGACY+f),current=st.getItem(fileKey(f));
   if(old===null||current===null)return null; // absent v2: normal startup already reads v1
   const prior=cleanBackup(unpack(old).data,f);
   if(!prior||typeof prior!=='object'||(!Array.isArray(prior.lists)&&!Array.isArray(prior.symbols)))return null;
   const lists=Array.isArray(prior.lists)?prior.lists:[prior.symbols];
   if(!lists.length||!lists.every(a=>Array.isArray(a)&&a.every(v=>v&&typeof v.id==='string'&&v.id.trim())))return null;
   const key=d=>JSON.stringify({lists:d?.lists??[d?.symbols],listNames:d?.listNames,grouping:d?.grouping});
   let recoveryReason='alternate';
   try{
     const primary=unpack(current).data;
     if(key(prior)===key(primary))return null;
     if(!primary||(!(Array.isArray(primary.lists)&&primary.lists.every(Array.isArray))&&!Array.isArray(primary.symbols)))recoveryReason='primary-invalid';
     else if(Number.isFinite(Date.parse(prior.updated))&&Number.isFinite(Date.parse(primary.updated))&&Date.parse(prior.updated)>Date.parse(primary.updated))recoveryReason='legacy-newer';
   }catch{recoveryReason='primary-invalid'}
   // Hints drive whether the UI proactively offers a preview, never a write.
   const preview={format:'tradeit.workspace.backup',version:1,exportedAt:new Date().toISOString(),recoveryReason,files:{[f]:prior}};
   if(recoveryReason==='primary-invalid')recoveryPreviews.set(preview,{current,old});return preview;
 })}
 // Explicit confirmation only, using exactly the original in-memory preview. Preserve
 // both historical bytes and refuse races, unsupported future envelopes or pending drafts.
 function recoverInvalidLegacyWatchlist(preview){return queue(()=>serialize(()=>{
   const f='watchlist.json',k=fileKey(f),st=storage(),p=recoveryPreviews.get(preview);
   if(!p||unsaved.has(f)||st.getItem(k)!==p.current||st.getItem(LEGACY+f)!==p.old)throw fault('WORKSPACE_CONFLICT','The recovery preview changed. Reload before continuing.');
   let previousRevision=0;
   try{previousRevision=unpack(p.current).revision||0;}catch(e){if(e.code==='WORKSPACE_FORMAT')throw e}
   const nextRevision=previousRevision+1;if(!Number.isSafeInteger(nextRevision))throw Error('Workspace revision limit reached.');
   const recovered=cleanBackup(unpack(p.old).data,f),next=JSON.stringify({format:FORMAT,version:2,revision:nextRevision,data:recovered});
   const base='tradeit.recovery.preserved:watchlist.json:'+Date.now()+':';let index=0;while(st.getItem(base+index)!==null)index++;
   st.setItem(base+index,p.current);if(st.getItem(base+index)!==p.current)throw Error('Could not preserve the unreadable current copy.');
   st.setItem(k,next);if(st.getItem(k)!==next)throw fault('WORKSPACE_CONFLICT','Could not verify the recovered watchlists.');
   seen.set(f,{source:PREFIX,raw:next});recoveryPreviews.delete(preview);return {ok:true,revision:nextRevision};
 }))}
 return Object.freeze({read,write,reload,backup,applyRestore,legacyWatchlistBackup,recoverInvalidLegacyWatchlist,pending:()=>Array.from(unsaved.keys())})
}
root.TradeItWorkspaceStore=Object.freeze({open,portableKeyPolicy});
})(window);
