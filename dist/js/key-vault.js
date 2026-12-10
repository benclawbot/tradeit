/* Alpha Vantage credentials never leave this browser except for direct requests
 * to Alpha Vantage. This store does not use cookies, cache, or remote backups. */
(function(root){
  "use strict";
  const legacy="tradeit.alphaVantageKey.v1", current="tradeit.alphaVantageKey.v2";
  const validKey=k=>typeof k==="string"&&/^[a-z0-9]{8,64}$/i.test(k);
  const validRecord=r=>r&&Number.isFinite(r.rev)&&r.rev>=0&&(r.key===""||validKey(r.key));
  function local(get){
    return {
      async read(){
        const s=get(), raw=s.getItem(current);
        if(raw!==null){const r=JSON.parse(raw);if(validRecord(r))return r;}
        const value=s.getItem(legacy);
        return validKey(value)?{key:value,rev:0}:null;
      },
      async write(record){
        const s=get();s.setItem(current,JSON.stringify(record));
        const r=JSON.parse(s.getItem(current));
        if(!validRecord(r)||r.key!==record.key||r.rev!==record.rev)throw Error("Local read-back failed");
        try{s.removeItem(legacy);}catch{}
      },
      async clearBefore(rev){
        const s=get(); let r;
        try{r=JSON.parse(s.getItem(current));}catch{}
        if(!validRecord(r)||r.rev<rev){s.removeItem(current);s.removeItem(legacy);}
      }
    };
  }
  function database(get){
    const name="TradeItLocalCredentials", bucket="secrets";
    function transact(mode,run){
      return new Promise((resolve,reject)=>{
        let conn,tx,done=false;
        const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);conn?.close();error?reject(error):resolve(value);};
        const timer=setTimeout(()=>{try{tx?.abort();}catch{}finish(Error("Device storage took too long"));},1300);
        try{
          const open=get().open(name,1);
          open.onupgradeneeded=()=>{if(!open.result.objectStoreNames.contains(bucket))open.result.createObjectStore(bucket);};
          open.onerror=()=>finish(Error("Device storage is unavailable"));
          open.onsuccess=()=>{
            conn=open.result;if(done){conn.close();return;}
            try{
              tx=conn.transaction(bucket,mode);
              let result;run(tx.objectStore(bucket),value=>{result=value;});
              tx.oncomplete=()=>finish(null,result);
              tx.onabort=tx.onerror=()=>finish(Error("Device storage transaction failed"));
            }catch(e){finish(e);}
          };
        }catch(e){finish(e);}
      });
    }
    const read=()=>transact("readonly",(store,result)=>{const req=store.get(current);req.onsuccess=()=>result(req.result);});
    return {read,async write(record){
      await transact("readwrite",store=>store.put(record,current));
      const r=await read();if(!validRecord(r)||r.key!==record.key||r.rev!==record.rev)throw Error("Device read-back failed");
    },clearBefore(rev){
      return transact("readwrite",store=>{const req=store.get(current);req.onsuccess=()=>{if(!validRecord(req.result)||req.result.rev<rev)store.delete(current);};});
    }};
  }
  function create(primary,backup,now=Date.now,events={}){
    let state={key:"",rev:0},init,queue=Promise.resolve(),epoch=0,session=null;
    const safeRead=adapter=>Promise.resolve().then(()=>adapter.read()).catch(()=>undefined);
    async function reload(){
      const generation=epoch;
      const [a,b]=await Promise.all([safeRead(primary),safeRead(backup)]);
      if(generation===epoch&&(a!==undefined||b!==undefined))state=[a,b].filter(validRecord).sort((x,y)=>y.rev-x.rev || Number(!y.key)-Number(!x.key))[0]||{key:"",rev:0};
    }
    function ready(){return init||=(reload());}
    function invalidate(){epoch++;state={key:"",rev:0};init=reload();try{events.changed?.();}catch{}}
    events.listen?.(invalidate);
    async function persist(key){
      // Read inside the origin-wide write lock, not just once when opening the tab.
      await reload();
      const record={key,rev:Math.max(now(),state.rev+1)};
      for(const [store,other] of [[primary,backup],[backup,primary]]){
        try{await store.write(record);}catch{continue;}
        try{await other.clearBefore(record.rev);}catch{}
        epoch++;state=record;init=Promise.resolve();return;
      }
      throw Error("This window couldn’t save the key. Try session-only mode or open TradeIt directly in your browser.");
    }
    function set(raw,{remember=true}={}){
      const key=String(raw||"").replace(/\u200b/g,"").trim();
      if(key&&!validKey(key))return Promise.reject(new TypeError("Use the letters and numbers from your Alpha Vantage key."));
      const action=async()=>{
        await ready();
        if(key&&!remember){await reload();if(state.key){await persist("");events.notify?.();}session=key;return;}
        if(!key&&session!==null&&!state.key){session=null;return;}
        await persist(key);session=null;events.notify?.();
      };
      const save=queue.then(()=>events.lock?events.lock(action):action());queue=save.catch(()=>{});return save;
    }
    return Object.freeze({ready,get:()=>session??state.key,mode:()=>session!==null?'session':state.key?'device':'none',set,invalidate});
  }
  const signal='tradeit.key-invalidation.v1';
  function open(){
    let channel;try{if(root.BroadcastChannel)channel=new root.BroadcastChannel(signal);}catch{}
    const legacyStorage=local(()=>root.localStorage);
    // New secrets live only in IndexedDB. A localStorage.setItem(secret) would
    // expose both old and new values in the native cross-tab StorageEvent.
    const tombstone=legacyStorage.write;legacyStorage.write=async record=>{if(record.key)throw Error("Legacy storage is read-only");return tombstone(record);};
    return create(database(()=>root.indexedDB),legacyStorage,Date.now,{
      listen(fn){channel?.addEventListener('message',e=>{if(e.data==='invalidate')fn();});
        root.addEventListener?.('storage',e=>{if(e.key===signal||e.key===current||e.key===legacy||e.key===null)fn();});
        root.addEventListener?.('pageshow',fn);root.document?.addEventListener('visibilitychange',()=>{if(!root.document.hidden)fn();});},
      lock:root.navigator?.locks?.request?fn=>root.navigator.locks.request(signal,fn):null,
      notify(){try{channel?.postMessage('invalidate');}catch{}try{root.localStorage.setItem(signal,Date.now()+':'+Math.random());}catch{}},
      changed(){try{root.dispatchEvent(new Event('tradeit-key-invalidated'));}catch{}}
    });
  }
  root.TradeItKeyVault=Object.freeze({create,open});
})(window);
