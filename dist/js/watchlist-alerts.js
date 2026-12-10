/* Local one-shot alerts: evaluate only the quotes actually delivered to this open app. */
(function(root){'use strict';
 const KEY='tradeit.watchlist-alerts.v1',MAX=500;let mem=Object.create(null),dlg=null,box=null,activeSymbol='',opener=null;
 const sym=s=>typeof s==='string'&&/^[A-Z0-9^][A-Z0-9_=^.:/!-]{0,63}$/.test(s)&&s!=='__PROTO__'?s:'';
 const positive=v=>(typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)&&+v>0?+v:null;
 function load(){try{const raw=root.localStorage.getItem(KEY);if(raw===null)return mem;
  const rows=JSON.parse(raw);if(!Array.isArray(rows))return mem;
  const next=Object.create(null);for(const a of rows.slice(0,MAX)){const id=sym(a?.symbol),p=positive(a?.threshold);
   if(!id||!p||!['above','below'].includes(a.direction))continue;
   next[id]={symbol:id,direction:a.direction,threshold:p,enabled:a.enabled===true,firedAt:Number.isFinite(a.firedAt)?a.firedAt:0};
  }mem=next;}catch{}return mem;}
 function save(){try{root.localStorage.setItem(KEY,JSON.stringify(Object.values(mem)));return true;}catch{return false;}}
 function put(symbol,direction,threshold,enabled=true){symbol=sym(symbol);threshold=positive(threshold);load();
  if(!symbol||!threshold||!['above','below'].includes(direction)||(!mem[symbol]&&Object.keys(mem).length>=MAX))return false;
  mem[symbol]={symbol,direction,threshold,enabled:!!enabled,firedAt:0};save();return true;}
 function erase(symbol){load();delete mem[symbol];save();}
 const fmt=n=>Number(n).toLocaleString(undefined,{maximumSignificantDigits:12});
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
 function notify(f){if(!root.document)return;if(!box){box=el('aside',null,'wl-alert-notices');box.setAttribute('aria-live','polite');box.setAttribute('aria-label','Price alerts');document.body.append(box);}
  const item=el('div',null,'wl-alert-notice'),msg=el('span',f.symbol+' is '+fmt(f.price)+', '+(f.direction==='above'?'at or above ':'at or below ')+fmt(f.threshold)+'.'),x=el('button','Dismiss');x.type='button';x.setAttribute('aria-label','Dismiss '+f.symbol+' price alert');x.onclick=()=>item.remove();item.append(msg,x);box.append(item);}
 function check(quotes){load();const fired=[];
  if(!quotes||typeof quotes!=='object')return fired;
  for(const a of Object.values(mem)){if(!a.enabled||!Object.hasOwn(quotes,a.symbol))continue;
   const price=positive(quotes[a.symbol]?.p);if(price===null||!(a.direction==='above'?price>=a.threshold:price<=a.threshold))continue;
   a.enabled=false;a.firedAt=Date.now();fired.push({...a,price});
  }if(fired.length){save();fired.forEach(notify);}return fired;}
 function close(){if(dlg?.open)dlg.close();}
 function open(symbol,currentPrice){const id=sym(String(typeof symbol==='object'?symbol?.id:symbol).trim().toUpperCase());if(!id||!root.document)return false;load();
  if(!dlg){dlg=el('dialog',null,'wl-alert-dialog');dlg.setAttribute('aria-labelledby','wl-alert-title');dlg.addEventListener('close',()=>{activeSymbol='';const back=opener;opener=null;if(back?.isConnected&&typeof back.focus==='function')back.focus();});document.body.append(dlg);}
  if(!dlg.open)opener=document.activeElement;activeSymbol=id;const a=mem[id],p=positive(currentPrice?.p??currentPrice);
  const form=el('form',null,'wl-alert-form'),title=el('h2',a?'Edit price alert':'Add price alert');title.id='wl-alert-title';
  const sub=el('p',id+(p===null?' · Current quote unavailable':' · Latest quote '+fmt(p)));
  const side=el('label','Notify me when the quoted price is '),sel=el('select');
  for(const [v,l] of [['above','at or above'],['below','at or below']]){const o=el('option',l);o.value=v;sel.append(o);}sel.value=a?.direction||'above';side.append(sel);
  const priceLabel=el('label','Target price '),input=el('input');input.type='number';input.step='any';input.min='0';input.required=true;input.inputMode='decimal';input.autocomplete='off';if(a)input.value=String(a.threshold);else if(p)input.placeholder=String(p);priceLabel.append(input);
  const enableLabel=el('label'),enabled=el('input');enabled.type='checkbox';enabled.checked=a?a.enabled:true;enableLabel.append(enabled,document.createTextNode(' Alert enabled'));
  const note=el('p','Checked only when TradeIt is open and receives a quote for this ticker. Fires once, then turns off. No background or push notifications.','wl-alert-status');
  if(a?.firedAt){note.append(document.createTextNode(' Last fired '+new Date(a.firedAt).toLocaleString()+'. Check “Alert enabled” to arm it again.'));}
  const err=el('p','','wl-alert-status');err.setAttribute('role','alert');const actions=el('div',null,'wl-alert-actions'),cancel=el('button','Cancel'),submit=el('button','Save alert');cancel.type='button';cancel.onclick=close;submit.type='submit';
  if(a){const del=el('button','Remove alert');del.type='button';del.onclick=()=>{erase(id);close()};actions.append(del);}actions.append(cancel,submit);
  form.append(title,sub,side,priceLabel,enableLabel,note,err,actions);form.addEventListener('submit',e=>{e.preventDefault();if(activeSymbol!==id)return;
   if(!positive(input.value)){err.textContent='Enter a target price greater than zero.';input.focus();return;}
   if(!put(id,sel.value,input.value,enabled.checked)){err.textContent='Could not save the alert. Remove an older alert and try again.';return;}close();});
  dlg.replaceChildren(form);if(!dlg.open)dlg.showModal();input.focus();return true;
 }
 root.TradeItWatchlistAlerts=Object.freeze({open,check});
})(window);
