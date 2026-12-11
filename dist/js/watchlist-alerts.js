/* Local one-shot alerts: evaluate only the quotes actually delivered to this open app. */
(function(root){'use strict';
 const KEY='tradeit.watchlist-alerts.v1',MAX=500;let mem=Object.create(null),dlg=null,box=null,activeSymbol='',opener=null;
 const audit=new Map(),LIMIT=12;let service=null,inflight=false,timer=null,pending=[],info=null;
 let redraw=null,unreadable=false;
 // The same symbol may belong to several lists. Removing the last reference
 // pauses monitoring without destroying a user's threshold or their Undo.
 function membership(){
  if(!service?.watchlists)return null;
  const lists=service.remote??service.watchlists();
  return new Set(lists.flatMap(list=>list.map(w=>w.id)));
 }
 const hidden=()=>root.document?.hidden===true;
 const kind=id=>{try{return service?.classify(id)||(root.TD?.isCrypto?.(id)?'crypto':/=X$/.test(id)?'forex':'stock');}catch{return 'stock';}};
 const seconds=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e11?v:0;
 const when=v=>v?new Date(v).toLocaleString():'not available';
 const policy=id=>kind(id)==='crypto'?'Crypto: quote must be at most 15 minutes old.':'Stocks and FX: dated closing/reference prices up to 36 hours old may trigger; these are not live ticks.';
 function status(id){const a=audit.get(id);return a?'Last checked: '+when(a.at)+'. Quote time: '+when(a.qt*1000)+'. '+a.reason:'Not checked in this session.';}
 function record(id,qt,reason){audit.set(id,{at:Date.now(),qt,reason});if(audit.size>MAX)audit.delete(audit.keys().next().value);if(activeSymbol===id&&info)info.textContent=status(id);}
 const sym=s=>typeof s==='string'&&/^[A-Z0-9^][A-Z0-9_=^.:/!-]{0,63}$/.test(s)&&s!=='__PROTO__'?s:'';
 const positive=v=>(typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)&&+v>0?+v:null;
 // A malformed, future or inaccessible record is not an empty list.
 // In that case suppress evaluation and preserve the original bytes.
 function load(){
  const next=Object.create(null);
  try{
   const raw=root.localStorage.getItem(KEY),rows=raw===null?[]:JSON.parse(raw);
   if(!Array.isArray(rows)||rows.length>MAX)throw Error();
   for(const a of rows){
    const id=sym(a?.symbol),p=positive(a?.threshold);
    if(!id||!p||!['above','below'].includes(a.direction)||next[id])throw Error();
    next[id]={symbol:id,direction:a.direction,threshold:p,enabled:a.enabled===true,firedAt:Number.isFinite(a.firedAt)?a.firedAt:0};
   }
   unreadable=false;mem=next;
  }catch{unreadable=true;mem=Object.create(null);}
  return mem;
 }
 function save(){
  if(unreadable)return false;
  try{root.localStorage.setItem(KEY,JSON.stringify(Object.values(mem)));return true;}catch{return false;}
 }
 function put(symbol,direction,threshold,enabled=true){symbol=sym(symbol);threshold=positive(threshold);load();
  if(!symbol||!threshold||!['above','below'].includes(direction)||(!mem[symbol]&&Object.keys(mem).length>=MAX))return false;
  const old=mem[symbol];mem[symbol]={symbol,direction,threshold,enabled:!!enabled,firedAt:0};if(!save()){if(old)mem[symbol]=old;else delete mem[symbol];return false;}pending=[];schedule(100);return true;}
 function erase(symbol){load();const old=mem[symbol];delete mem[symbol];if(!save()){if(old)mem[symbol]=old;return false;}audit.delete(symbol);return true;}
 const fmt=n=>Number(n).toLocaleString(undefined,{maximumSignificantDigits:12});
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
 function notify(f){if(!root.document)return;if(!box){box=el('aside',null,'wl-alert-notices');box.setAttribute('aria-live','polite');box.setAttribute('aria-label','Price alerts');document.body.append(box);}
  if(box.childElementCount>=12)box.firstElementChild?.remove();const item=el('div',null,'wl-alert-notice'),msg=el('span',f.symbol+' is '+fmt(f.price)+', '+(f.direction==='above'?'at or above ':'at or below ')+fmt(f.threshold)+'. Quote: '+when(f.quoteTime*1000)+(kind(f.symbol)==='crypto'?'.':' (may be a daily close/reference).')),x=el('button','Dismiss');x.type='button';x.setAttribute('aria-label','Dismiss '+f.symbol+' price alert');x.onclick=()=>item.remove();item.append(msg,x);box.append(item);}
 function check(quotes,requested){load();const fired=[],now=Date.now();
  if(hidden()||!quotes||typeof quotes!=='object')return fired;
  const allowed=membership();
  for(const id of requested||Object.keys(quotes)){const a=mem[id];if(!a?.enabled||(allowed&&!allowed.has(id)))continue;
   const q=Object.hasOwn(quotes,id)?quotes[id]:null,price=positive(q?.p),qt=seconds(q?.t);
   if(!q||!price){record(id,qt,'No usable quote.');continue;}
   if(!qt||qt>now/1000){record(id,qt,qt?'Future quote ignored.':'Undated quote ignored.');continue;}
   if(now/1000-qt>(kind(id)==='crypto'?900:129600)){record(id,qt,'Quote too old; alert remains armed.');continue;}
   if(!(a.direction==='above'?price>=a.threshold:price<=a.threshold)){record(id,qt,'Target not met.');continue;}
   const old={...a};a.enabled=false;a.firedAt=now;
   if(!save()){mem[id]=old;record(id,qt,'Cannot save one-shot state. No notification sent; alert remains armed.');continue;}
   record(id,qt,'Target met.');fired.push({...a,price,quoteTime:qt});
  }fired.forEach(notify);if(fired.length)redraw?.();return fired;}
 function cancel(){if(timer!==null)root.clearTimeout(timer);timer=null;}
 function schedule(delay){cancel();if(service&&!hidden()&&!inflight)timer=root.setTimeout(run,delay);}
 async function run(){
  timer=null;if(!service||inflight||hidden())return;const owner=service,allowed=membership(),ids=Object.values(load()).filter(a=>a.enabled&&(!allowed||allowed.has(a.symbol))).map(a=>a.symbol).sort();
  if(!ids.length){pending=[];schedule(60000);return;}
  const armed=new Set(ids);pending=pending.filter(id=>armed.has(id));if(!pending.length)pending=ids.slice(0,MAX);
  const batch=pending.splice(0,LIMIT);
  inflight=true;try{const stocks=batch.filter(id=>kind(id)!=='crypto'),crypto=batch.filter(id=>kind(id)==='crypto');
   const res=await owner.loadQuotes(stocks,crypto);if(service===owner&&!hidden())check(res?.quotes||{},batch);
  }catch{if(service===owner&&!hidden())batch.forEach(id=>record(id,0,'Quote service unavailable; will retry.'));}
  finally{inflight=false;schedule(owner!==service?0:pending.length?5000:60000);}
 }
 function start({loadQuotes,classify,watchlists}={}){
  if(typeof loadQuotes!=='function')throw TypeError('Expected loadQuotes');service?.stop();pending=[];
  const onChange=()=>{if(hidden())cancel();else schedule(0);};
  // Read other tabs' saved membership independently: never advance the
  // editable workspace's revision marker or overwrite its unsaved draft.
  let revision=0;
  const onStorage=async e=>{
   if(e.key===KEY){redraw?.();onChange();return;}
   if(!watchlists||!(e.key===null||/^tradeit\.workspace\.v[12]:watchlist\.json$/.test(e.key)))return;
   const seq=++revision;st.remote=[];
   try{
    const snapshot=await root.TradeItWorkspaceStore.open().read('watchlist.json');
    if(seq!==revision||service!==st)return;
    const lists=snapshot?.lists??[snapshot?.symbols||[]];
    if(Array.isArray(lists)&&lists.every(a=>Array.isArray(a)&&a.every(w=>typeof w?.id==='string')))st.remote=lists;
   }catch{} // The saved selection is uncertain; leave price alerts paused.
   if(service===st){redraw?.();onChange();}
  };
  const st={loadQuotes,watchlists,classify:typeof classify==='function'?classify:()=> 'stock',stop(){
   if(service!==st)return;
   cancel();root.document?.removeEventListener?.('visibilitychange',onChange);root.removeEventListener?.('storage',onStorage);service=null;
  }};
  service=st;root.document?.addEventListener?.('visibilitychange',onChange);root.addEventListener?.('storage',onStorage);schedule(0);return st.stop;
 }
 function mountManager(parent){
  const panel=el('details',null,'wl-alert-manager'),summary=el('summary'),list=el('ul');
  panel.append(summary,el('p','Edit, pause or remove price alerts here. They pause when a symbol leaves all lists and resume when it returns.'),list);
  parent.append(panel);
  const controls=new Map();
  function paint(){
   const records=Object.values(load()).sort((a,b)=>a.symbol.localeCompare(b.symbol)),allowed=membership();
   summary.textContent=unreadable?'Watchlist alerts unavailable':'Watchlist price alerts ('+records.length+')';
   if(!panel.open)return;
   const focused=[...controls].find(([,button])=>button===document.activeElement)?.[0];
   controls.clear();
   const next=records.map(a=>{
    const row=el('li'),label=el('span'),button=el('button','Edit');
    const status=a.enabled?(allowed&&!allowed.has(a.symbol)?'Paused · outside lists':'Armed'):a.firedAt?'Fired':'Off';
    label.textContent=a.symbol+' '+(a.direction==='above'?'≥':'≤')+' '+fmt(a.threshold)+' · '+status;
    button.type='button';button.setAttribute('aria-label','Edit '+a.symbol+' price alert');button.onclick=()=>open(a.symbol);
    row.append(label,button);controls.set(a.symbol,button);return row;
   });
   list.replaceChildren(...(next.length?next:[el('li',unreadable?'Saved alerts could not be read. Checks are paused and nothing was overwritten.':'No price alerts yet. Add one from a watchlist row.')]));
   if(focused)(controls.get(focused)||summary).focus?.({preventScroll:true});
  }
  panel.ontoggle=paint;redraw=paint;paint();
  return {dispose(){if(redraw===paint)redraw=null;controls.clear();}};
 }
 function close(){if(dlg?.open)dlg.close();}
 function open(symbol,currentPrice){const id=sym(String(typeof symbol==='object'?symbol?.id:symbol).trim().toUpperCase());if(!id||!root.document)return false;load();
  if(!dlg){dlg=el('dialog',null,'wl-alert-dialog');dlg.setAttribute('aria-labelledby','wl-alert-title');dlg.addEventListener('close',()=>{activeSymbol='';const back=opener;opener=null;if(back?.isConnected&&typeof back.focus==='function')back.focus();redraw?.();});document.body.append(dlg);}
  if(!dlg.open)opener=document.activeElement;activeSymbol=id;const a=mem[id],p=positive(currentPrice?.p??currentPrice);
  const form=el('form',null,'wl-alert-form'),title=el('h2',a?'Edit price alert':'Add price alert');title.id='wl-alert-title';
  const sub=el('p',id+(p===null?' · Current quote unavailable':' · Latest quote '+fmt(p)));
  const side=el('label','Notify me when the quoted price is '),sel=el('select');
  for(const [v,l] of [['above','at or above'],['below','at or below']]){const o=el('option',l);o.value=v;sel.append(o);}sel.value=a?.direction||'above';side.append(sel);
  const priceLabel=el('label','Target price '),input=el('input');input.type='number';input.step='any';input.min='0';input.required=true;input.inputMode='decimal';input.autocomplete='off';if(a)input.value=String(a.threshold);else if(p)input.placeholder=String(p);priceLabel.append(input);
  const enableLabel=el('label',null,'wl-alert-enable'),enabled=el('input');enabled.type='checkbox';enabled.checked=a?a.enabled:true;enableLabel.append(enabled,document.createTextNode(' Alert enabled'));
  const note=el('p','Checked while TradeIt is visible. Paused outside all watchlists. Fires once. Manage under Studies → Alerts.','wl-alert-status');
  note.append(document.createTextNode(' '+policy(id)));info=el('p',status(id),'wl-alert-status');info.setAttribute('aria-live','polite');if(a?.firedAt){note.append(document.createTextNode(' Last fired '+new Date(a.firedAt).toLocaleString()+'. Check “Alert enabled” to arm it again.'));}
  const err=el('p','','wl-alert-status');err.setAttribute('role','alert');const actions=el('div',null,'wl-alert-actions'),cancel=el('button','Cancel'),submit=el('button','Save alert');cancel.type='button';cancel.onclick=close;submit.type='submit';
  if(a){const del=el('button','Remove alert');del.type='button';del.onclick=()=>{if(erase(id))close();else err.textContent='Could not remove alert from browser storage.';};actions.append(del);}actions.append(cancel,submit);
  form.append(title,sub,side,priceLabel,enableLabel,note,info,err,actions);form.addEventListener('submit',e=>{e.preventDefault();if(activeSymbol!==id)return;
   if(!positive(input.value)){err.textContent='Enter a target price greater than zero.';input.focus();return;}
   if(!put(id,sel.value,input.value,enabled.checked)){err.textContent='Could not save the alert. Check browser storage or remove an older alert.';return;}close();});
  dlg.replaceChildren(form);if(!dlg.open)dlg.showModal();input.focus();return true;
 }
 root.TradeItWatchlistAlerts=Object.freeze({open,check,start,mountManager});
})(window);
