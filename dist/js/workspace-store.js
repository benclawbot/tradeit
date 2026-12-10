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
function cleanBackup(value){return JSON.parse(JSON.stringify(value,(k,v)=>forbidden.test(k)||['__proto__','constructor','prototype'].includes(k)?undefined:v))}
function open(opts={}){
 const storage=()=>opts.storage??root.localStorage;
 const locks=()=>('locks'in opts?opts.locks:root.navigator?.locks);
 const indexed=()=>('indexedDB'in opts?opts.indexedDB:root.indexedDB);
 const seen=new Map(),unsaved=new Map();let tail=Promise.resolve(),dbReady=null;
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
 function write(file,content){const key=fileKey(file),json=typeof content==='string'?content:JSON.stringify(content),data=JSON.parse(json);
  return queue(async()=>{unsaved.set(file,json);return serialize(()=>{
    const st=storage(),snap=snapshot(st,file,key),last=unpack(snap.raw),previous=seen.get(file)||{source:'',raw:null};
    if(previous.source!==snap.source||previous.raw!==snap.raw)throw fault('WORKSPACE_CONFLICT','Another tab changed '+file+'. Your changes were not saved. Export your draft before reloading.');
    const revision=last.revision+1;if(!Number.isSafeInteger(revision))throw Error('Workspace revision limit reached.');
    const next=JSON.stringify({format:FORMAT,version:2,revision,data});st.setItem(key,next);
    if(st.getItem(key)!==next)throw fault('WORKSPACE_CONFLICT','A concurrent write prevented verification. Your changes were not saved.');
    seen.set(file,{source:PREFIX,raw:next});unsaved.delete(file);return {ok:true,revision}
  })})
 }
 function backup(){return queue(()=>{const st=storage(),files=Object.create(null),drafts=Object.create(null);
   const collect=()=>{const names=new Set();for(let i=0;i<st.length;i++){const k=st.key(i);if(!k)continue;const prefix=k.startsWith(PREFIX)?PREFIX:k.startsWith(LEGACY)?LEGACY:null;if(!prefix)continue;const name=k.slice(prefix.length);if(allowed(name))names.add(name)}
    for(const name of names){const {raw}=snapshot(st,name,fileKey(name));if(raw!==null)files[name]=cleanBackup(unpack(raw).data)}
    for(const [f,s]of unsaved)drafts[f]=cleanBackup(JSON.parse(s));return {format:'tradeit.workspace.backup',version:1,exportedAt:new Date().toISOString(),files,...(unsaved.size?{unsavedDrafts:drafts}:{})}};
   // Read-only backup is also available when safe writes cannot be locked.
   if(!locks()?.request&&!indexed())return collect();return serialize(collect)
 })}
 return Object.freeze({read,write,reload,backup,pending:()=>Array.from(unsaved.keys())})
}
root.TradeItWorkspaceStore=Object.freeze({open});
})(window);
