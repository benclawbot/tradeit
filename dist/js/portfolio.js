// Personal records stay on-device; only selected ticker quotes and reference rates use a provider.
(function(root){
'use strict';
const KEY='tradeit.personal-portfolio.v1',kinds=['deposit','withdraw','buy','sell','dividend','fee','mark'],currencies=['CHF','EUR','USD','GBP','JPY','CAD','AUD','SEK','NOK','DKK','HKD','SGD','NZD'];
const finite=n=>typeof n==='number'&&Number.isFinite(n),dateOK=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const today=()=>new Date().toLocaleDateString('sv-SE'),empty=()=>({version:1,base:'CHF',entries:[]}),asset=k=>['buy','sell','mark','dividend'].includes(k),trade=k=>k==='buy'||k==='sell',dayN=d=>Date.parse(d+'T00:00:00Z')/86400000;
function fx(e,base){
 const currency=e.quoteCurrency??e.currency??base,rate=e.fxRate===undefined&&currency===base?1:e.fxRate;
 if(e.quoteCurrency!==undefined&&e.currency!==undefined&&e.quoteCurrency!==e.currency)throw Error('Conflicting quote currencies.');
 if(typeof currency!=='string'||!(/^[A-Z]{3}$/.test(currency)||['USDT','USDC','FDUSD','TUSD','PYUSD','USDP'].includes(currency))||e.currency===null||e.quoteCurrency===null)throw Error('Invalid quote currency.');
 if(!finite(rate)||rate<=0||(currency===base&&rate!==1))throw Error('Enter a positive historical FX rate; base-currency entries use 1.');
 if(e.fxDate!==undefined&&(!dateOK(e.fxDate)||e.fxDate>e.date))throw Error('FX reference date must be on or before the transaction.');
 if(e.fxSource!==undefined&&(typeof e.fxSource!=='string'||e.fxSource.length>160||!e.fxSource.trim()))throw Error('Invalid FX source.');
 return {currency,rate};
}
// Quantities use integer decimal ticks internally, never a blanket epsilon:
// 0.1 + 0.2 = 0.3, but an actual 1e-12 holding still exists. The on-device
// file keeps its v1 numeric quantities (324 covers the smallest JS number).
const tickScale=10n**324n;
function units(n){
 if(Number.isInteger(n))return BigInt(n)*tickScale;
 const [s,exp='0']=String(n).split('e'),[a,b='']=s.split('.');
 return BigInt(a+b)*10n**BigInt(324+Number(exp)-b.length);
}
function quantity(ticks){
 if(ticks%tickScale===0n)return Number(ticks/tickScale);
 return Number(String(ticks)+'e-324');
}
function remaining(held,sold,date){
 const left=held-units(sold);
 if(left>=0n)return left;
 // A "sell all" saved by earlier builds could contain a few extra binary
 // digits of roundoff. Never use this tolerance to drop a positive balance.
 if(held>0n&&sold-quantity(held)<=Number.EPSILON*4*quantity(held))return 0n;
 throw Error('Sale exceeds recorded holdings on '+date+'. Add the missing buys or correct the quantity.');
}
const byDate=(a,b)=>a.date.localeCompare(b.date);
const priced=k=>trade(k)||k==='mark';
const markDate=e=>e.quoteDate===undefined?e.date:e.quoteDate;
const markSource=e=>e.kind==='mark'?(e.quoteSource||(e.source==='Chart close'?'Chart close':'Entered mark')):'Trade price';
function verifiedListing(name){
 if(typeof name!=='string')return null;
 const plain=root.TradeItPortfolioChartPosition?.candidate(name);
 return plain?{plain,qualified:name}:null;
}
function aliases(book,listing){
 // A bare ticker is not a venue. Link aliases only after a matching provider
 // listing, never when the same short code has conflicting verified venues.
 const proofs=new Map(),names=new Map(),proofFor=new Map();
 function add(p){
  if(!p?.plain||verifiedListing(p.qualified)?.plain!==p.plain)return;
  const prev=proofs.get(p.plain);
  proofs.set(p.plain,prev===undefined||prev?.qualified===p.qualified?p:null);
 }
 for(const e of book.entries)if(e.listing)add(verifiedListing(e.listing));
 // Opening another venue must not invalidate the ownership proof used by a
 // settled cross-alias sale. Its own qualified symbol remains independent.
 if(listing&&!proofs.has(listing.plain))add(listing);
 for(const p of proofs.values())if(p){
  proofFor.set(p.plain,p);proofFor.set(p.qualified,p);
 }
 for(const e of book.entries){
  const p=proofFor.get(e.symbol);
  if(p&&!names.has(p.plain)){names.set(p.plain,e.symbol);names.set(p.qualified,e.symbol);}
 }
 return {name:s=>names.get(s)||s,proof:s=>proofFor.get(s)};
}
function nativePosition(book,symbol,quoteCurrency,asOf=today(),listing=null){
 if(!book||!Array.isArray(book.entries)||!symbol||!dateOK(asOf))return null;
 const {name,proof}=aliases(book,listing),target=name(symbol);
 if(listing?.plain===symbol&&proof(symbol)&&proof(symbol).qualified!==listing.qualified)return null;
 const rows=book.entries.filter(e=>name(e.symbol)===target&&trade(e.kind)&&e.date<=asOf).sort(byDate);
 let held=0n,cost=0;
 for(const e of rows){
  check(e);const denomination=fx(e,book.base).currency;
  if(e.kind==='buy'){
   const value=e.qty*e.amount+(e.fee||0);
   if(cost!==null)cost=denomination===quoteCurrency&&finite(value)&&finite(cost+value)?cost+value:null;
   held+=units(e.qty);
  }else{
   const left=remaining(held,e.qty,e.date);
   if(!left)cost=0;else if(cost!==null)cost*=quantity(left)/quantity(held);
   held=left;
  }
 }
 const qty=quantity(held);
 return qty>0?{symbol,qty,currency:quoteCurrency,average:cost===null?null:cost/qty,cost}:null;
}
function available(book,symbol,date,editId,listing=null){
 if(!dateOK(date)||!symbol)return 0;
 const {name}=aliases(book,listing),target=name(symbol);
 const at=editId?book.entries.findIndex(e=>e.id===editId):-1,pos=at<0?book.entries.length:at;
 let held=0n,min=null;
 const rows=book.entries.map((e,i)=>({e,i})).filter(({e,i})=>i!==at&&name(e.symbol)===target&&trade(e.kind)).sort((a,b)=>byDate(a.e,b.e)||a.i-b.i);
 for(const {e,i} of rows){
  const later=e.date>date||(e.date===date&&i>=pos);
  if(later&&(min===null||held<min))min=held;
  held=e.kind==='buy'?held+units(e.qty):remaining(held,e.qty,e.date);
 }
 return quantity(min===null||held<min?held:min);
}
function check(e){
 if(!e||!kinds.includes(e.kind)||!dateOK(e.date)||!finite(e.amount)||e.amount<=0)throw Error('Enter a valid date and positive amount or unit price.');
 if(asset(e.kind)&&(typeof e.symbol!=='string'||!/^[A-Z0-9^][A-Z0-9^.:_!=/+-]{0,59}$/.test(e.symbol)))throw Error('Enter a ticker such as NESN.SW or BTC-USD.');
 if(trade(e.kind)&&(!finite(e.qty)||e.qty<=0))throw Error('Quantity must be positive.');
 if(e.fee!==undefined&&(!finite(e.fee)||e.fee<0))throw Error('Fee cannot be negative.');
 if(!trade(e.kind)&&e.fee)throw Error('Record standalone fees as a fee entry.');
 if(e.listing!==undefined){
  const p=verifiedListing(e.listing);
  if(!p||!asset(e.kind)||![p.plain,p.qualified].includes(e.symbol))throw Error('Invalid listing identity.');
 }
 if(e.quoteDate!==undefined||e.quoteSource!==undefined){
  if(e.kind!=='mark'||(e.quoteDate!==null&&(!dateOK(e.quoteDate)||e.quoteDate>e.date))||typeof e.quoteSource!=='string'||!e.quoteSource.trim()||e.quoteSource.length>160)throw Error('Invalid valuation observation date or source.');
 }
}
function calculate(book,asOf=today(),listing=null){
 if(book?.version!==1||!currencies.includes(book.base)||!Array.isArray(book.entries)||book.entries.length>25000)throw Error('Unrecognized portfolio format. Your saved records have not been changed.');
 const ids=new Set();book.entries.forEach(e=>{check(e);fx(e,book.base);if(typeof e.id!=='string'||!e.id||ids.has(e.id))throw Error('Invalid transaction identity.');ids.add(e.id)});
 const {name}=aliases(book,listing);
 const entries=book.entries.filter(e=>e.date<=asOf).sort(byDate),hold=new Map(),balances=new Map(),curve=[];
 let cash=0,flows=0,realized=0,dividends=0,fees=0,standaloneFees=0;
 function valuation(date){
  let mv=0,unrealized=0,stale=false,missing=false;const holdings=[];
  for(const [symbol,h] of hold){
   if(h.qty<=0)continue;
   if(h.price===null){missing=true;holdings.push({...h,symbol,value:null});continue}
   const value=h.qty*h.price,age=h.markDate===null?null:dayN(date)-dayN(h.markDate);
   mv+=value;unrealized+=value-h.cost;stale||=age===null||age>7;
   if(![mv,cash+mv,cash+mv-flows,unrealized].every(finite))throw Error('Amounts exceed the supported range.');
   holdings.push({...h,symbol,value,age,average:h.cost/h.qty,unrealized:value-h.cost});
  }
  return {cash,flows,realized,dividends,fees,standaloneFees,equity:missing?null:cash+mv,gain:missing?null:cash+mv-flows,unrealized:missing?null:unrealized,holdings,stale,missing};
 }
 let datedEvent=false;
 for(let i=0;i<entries.length;i++){
  const e=entries[i],{kind:k,qty:q}=e,rate=fx(e,book.base).rate,a=e.amount*rate,f=(e.fee||0)*rate,symbol=name(e.symbol);
  const h=hold.get(symbol)||{qty:0,cost:0,price:null,markDate:null,source:''};
  if(asset(k))hold.set(symbol,h);
  if(k!=='mark'||h.qty>0)datedEvent=true;
  if(k==='deposit'||k==='withdraw'){const flow=(k==='deposit'?1:-1)*a;flows+=flow;cash+=flow}
  if(k==='dividend'){cash+=a;dividends+=a}
  if(k==='fee'){cash-=a;fees+=a;standaloneFees+=a}
  if(priced(k)){
   h.price=a;h.markDate=markDate(e);h.source=markSource(e);
  }
  if(k==='buy'){
   const held=(balances.get(symbol)||0n)+units(q);
   balances.set(symbol,held);cash-=a*q+f;h.cost+=a*q+f;h.qty=quantity(held);fees+=f;
  }
  if(k==='sell'){
   const left=remaining(balances.get(symbol)||0n,q,e.date),qty=quantity(left),sold=Math.min(q,h.qty);
   const retained=left?h.cost*(qty/h.qty):0,basis=h.cost-retained;
   balances.set(symbol,left);cash+=a*sold-f;realized+=a*sold-f-basis;h.qty=qty;h.cost=retained;fees+=f;
  }
  if(![cash,flows,fees,dividends,realized,h.cost,h.qty,a].every(finite))throw Error('Amounts exceed the supported range.');
  if(entries[i+1]?.date!==e.date&&datedEvent){
   const v=valuation(e.date);curve.push({date:e.date,equity:v.equity,flows,gain:v.gain,stale:v.stale});datedEvent=false;
  }
 }
 return {...valuation(asOf),curve};
}
function decode(raw){const b=raw===null?empty():JSON.parse(raw);calculate(b,'9999-12-31');return b}
const FORMAT='tradeit.personal-portfolio.backup',cap=16*1024*1024;
const fields=['id','date','kind','symbol','qty','amount','fee','source','quoteCurrency','currency','fxRate','fxDate','fxSource','listing','quoteDate','quoteSource'];
const byteSize=text=>new TextEncoder().encode(text).byteLength;
function validateBackup(b){
 if(Object.keys(b).some(k=>!['version','base','entries'].includes(k)))throw Error('Unknown portfolio fields.');
 const now=today();
 for(const e of b.entries){
  if(Object.keys(e).some(k=>!fields.includes(k))||!/^[-A-Za-z0-9_:.]{1,100}$/.test(e.id)||(e.source!==undefined&&(e.kind!=='mark'||e.source!=='Chart close'))||(!asset(e.kind)&&e.symbol!==undefined)||(!trade(e.kind)&&e.qty!==undefined)||e.date>now)throw Error('Unsupported or malformed transaction in backup.');
 }
}
function backup(book){
 calculate(book,'9999-12-31');validateBackup(book);
 const text=JSON.stringify({format:FORMAT,version:1,portfolio:book},null,book.entries.length>1000?0:2);
 if(byteSize(text)>cap)throw Error('This portfolio exceeds the 16 MiB JSON restore limit. Your records are unchanged.');
 return text;
}
// When an entry is missing, insert it before its next surviving same-day
// neighbour. Appending all missing buys after a sale silently changes basis.
function mergeEntries(local,incoming,known){
 const before=new Map(),waiting=new Map(),positions=new Map(),lastShared=new Map();
 const localOnly=new Set(),incomingIDs=new Set(incoming.map(e=>e.id)),ambiguous=new Set();
 local.forEach((e,i)=>{positions.set(e.id,i);if(!incomingIDs.has(e.id))localOnly.add(e.date)});
 for(const e of incoming){
  if(known.has(e.id)){
   const idx=positions.get(e.id);
   if(idx<(lastShared.get(e.date)??-1))throw Error('The backups disagree on same-day transaction order for '+e.date+'. Nothing was changed.');
   lastShared.set(e.date,idx);
   if(waiting.has(e.date)){before.set(e.id,waiting.get(e.date));waiting.delete(e.date);}
  }else{
   if(localOnly.has(e.date))ambiguous.add(e.date);
   if(!waiting.has(e.date))waiting.set(e.date,[]);
   waiting.get(e.date).push(e);
  }
 }
 const entries=[];
 for(const e of local){for(const x of before.get(e.id)||[])entries.push(x);entries.push(e)}
 const trailing=new Set([...waiting.values()].flat().map(e=>e.id));
 for(const e of incoming)if(trailing.has(e.id))entries.push(e);
 return {entries,ambiguousDates:[...ambiguous].sort()};
}
function importPreview(book,raw){
 if(typeof raw!=='string'||raw.length>cap||byteSize(raw)>cap)throw Error('Choose a portfolio JSON file up to 16 MiB.');
 const doc=JSON.parse(raw.replace(/^\uFEFF/,''));if(doc?.format!==FORMAT||doc.version!==1)throw Error('Unrecognized portfolio backup format or version.');
 const other=doc.portfolio;calculate(other,'9999-12-31');validateBackup(other);
 if(other.base!==book.base)throw Error('Currency mismatch: this backup is '+other.base+'; the portfolio is '+book.base+'. No currency conversion is performed.');
 const sign=e=>JSON.stringify([...fields.slice(0,8).map(k=>e[k]??null),fx(e,book.base).currency,fx(e,book.base).rate,...fields.slice(11).map(k=>e[k]??null)]);
 const known=new Map(book.entries.map(e=>[e.id,sign(e)]));let duplicates=0;
 for(const e of other.entries)if(known.has(e.id)){
  if(known.get(e.id)!==sign(e))throw Error('An entry with the same ID has different values. No changes were made.');
  duplicates++;
 }
 const {entries,ambiguousDates}=mergeEntries(book.entries,other.entries,known);
 const next={...book,entries},after=calculate(next,'9999-12-31');
 return {next,added:other.entries.length-duplicates,duplicates,ambiguousDates,after};
}
function csv(book){
 calculate(book,'9999-12-31');
 const out=[['ID','Date','Type','Symbol','Quantity','Amount or unit price','Fee (quote)','Base currency','Source','Quote currency','Base per quote','FX date','FX source','Amount or unit price (base)','Fee (base)','Verified listing','Valuation observation','Valuation source']];
 for(const e of book.entries)out.push([e.id,e.date,e.kind,e.symbol,e.qty,e.amount,e.fee,book.base,e.source,fx(e,book.base).currency,fx(e,book.base).rate,e.fxDate,e.fxSource,e.amount*fx(e,book.base).rate,(e.fee||0)*fx(e,book.base).rate,e.listing,e.quoteDate,e.quoteSource]);
 const cell=v=>{let a=String(v??'');if(/^[\s]*[=+@-]|^[\t\r\n]/.test(a))a="'"+a;return '"'+a.replace(/"/g,'""')+'"'};
 return out.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
// Chart candles are period starts. Only completed daily observations on a
// date that ends with an open position are eligible, never hidden replay bars.
function chartMarks(book,c,filter='',now=today()){
 const symbol=String(c?.symbol||'').toUpperCase();
 const u=root.TradeItPortfolioMarket?.units(c?.currency||c?.quoteCurrency);
 if(!symbol||!Array.isArray(c?.bars)||c.interval!=='1d'||u?.currency!==book.base||c.referenceOnly)return [];
 const {name,proof}=aliases(book,c.listing),key=name(symbol);
 if(c.listing?.plain===symbol&&proof(symbol)&&proof(symbol).qualified!==c.listing.qualified)return [];
 if(filter&&name(filter)!==key)return [];
 const rows=book.entries.filter(e=>name(e.symbol)===key&&trade(e.kind)).sort(byDate);
 if(!rows.length)return [];
 const dates=new Map(),exists=new Set(book.entries.filter(e=>e.kind==='mark'&&name(e.symbol)===key).map(e=>e.date));
 const utc=new Date().toISOString().slice(0,10);
 for(const b of c.bars){
  if(!finite(b?.timestamp)||!finite(b.close)||b.close<=0)continue;
  const t=b.timestamp*(b.timestamp<1e11?1000:1),d=new Date(t);if(!finite(d.valueOf()))continue;
  const date=d.toISOString().slice(0,10);if(!dateOK(date)||date>=now||date>=utc||exists.has(date))continue;
  if(!dates.has(date)||dates.get(date).t<t)dates.set(date,{t,value:b.close*u.factor});
 }
 let pos=0,held=0n;
 const result=[];
 for(const [date,m] of [...dates].sort(([a],[b])=>a.localeCompare(b))){
  while(pos<rows.length&&rows[pos].date<=date){
   const e=rows[pos++];held=e.kind==='buy'?held+units(e.qty):remaining(held,e.qty,e.date);
  }
  if(held>0n)result.push({kind:'mark',symbol:key,date,amount:m.value,source:'Chart close',...(proof(key)?{listing:proof(key).qualified}:{})});
 }
 return result.slice(-250);
}
function mount(host,hooks={}){
 const doc=host.ownerDocument||root.document;const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n};let epoch=0,disposed=false,tab='overview',assetFilter='',edit=null,baseRaw=null,book=null,remove=null,storageError=false;
 let dirty=false,savePending=false;
 function canLeave(){
  if(savePending){say('Finishing your local save. Please wait.');return false;}
  return !edit||!dirty||root.confirm?.('Discard your unsaved portfolio changes?')===true;
 }
 function storageChange(ev){
  if(disposed||(ev.key!==null&&ev.key!==KEY))return;
  if(edit||savePending){say('Another tab changed your portfolio. Your draft is still here. Reopen the portfolio before saving.');return;}
  remove=null;load();draw();say('Updated from local records in another tab.');
 }
 function beforeUnload(ev){if(edit&&dirty){ev.preventDefault();ev.returnValue=true;}}
 const shell=el('section');shell.className='ti-portfolio';host.replaceChildren(shell);
 const nav=el('nav'),body=el('div'),msg=el('p');nav.setAttribute('aria-label','Portfolio sections');msg.setAttribute('role','status');shell.append(nav,body,msg);
 function say(t){msg.textContent=t;hooks.announce?.(t)}
 function btn(t,fn){const n=el('button',t);n.type='button';n.onclick=()=>Promise.resolve().then(fn).catch(e=>say(e.message||'Unable to save.'));return n}
 function load(){try{baseRaw=root.localStorage.getItem(KEY);book=decode(baseRaw);storageError=false}catch{storageError=true;book=null}}
 function select(values,sel){const n=el('select');for(const [v,t] of values){const o=el('option',t);o.value=v;n.append(o)}n.value=sel;return n}
 function field(box,title,n){const l=el('label',title);l.append(n);box.append(l);return n}
 function inp(type,value){const n=el('input');n.type=type;n.value=value??'';if(type==='number'){n.step='any';n.min=0}return n}
 function note(s){body.append(el('p',s))}
 function formId(){return root.crypto.randomUUID()}
 async function save(next,message){if(storageError)throw Error('Unreadable records have not been overwritten.');calculate(next,'9999-12-31');
  if(!root.navigator?.locks?.request)throw Error('Safe local saving is unavailable in this browser. Nothing was overwritten.');
  const expected=baseRaw;savePending=true;try{await root.navigator.locks.request(KEY,()=>{if(root.localStorage.getItem(KEY)!==expected)throw Error('Another tab updated your portfolio. Reload the portfolio before editing.');
   const text=JSON.stringify(next);root.localStorage.setItem(KEY,text);if(root.localStorage.getItem(KEY)!==text)throw Error('Could not verify the local save.');book=next;baseRaw=text});}finally{savePending=false}
  if(typeof root.dispatchEvent==='function'&&typeof root.Event==='function')root.dispatchEvent(new root.Event('tradeit:portfolio-changed'));
  if(!disposed){edit=null;remove=null;draw();say(message)}
 }
 const fmt=(v,d=2)=>v===null?'Unavailable':d>2&&v!==0&&Math.abs(v)<10**-d?String(v):v.toLocaleString(undefined,{maximumFractionDigits:d}),money=v=>v===null?'Unavailable':fmt(v)+' '+book.base;
 function draw(){if(disposed)return;epoch++;dirty=false;nav.replaceChildren();body.replaceChildren();msg.textContent='';
  if(storageError){note('Portfolio storage is unavailable or unreadable. Existing records were not changed.');return}
  const chart=(hooks.simulationChart||hooks.chart)?.(),listing=chart?.listing;
  const names=aliases(book,listing),summary=()=>calculate(book,today(),listing);
  for(const [k,t] of [['overview','Overview'],['ledger','Transactions'],['backup','Backup']]){const b=btn(t,()=>{if(!canLeave())return;tab=k;if(k==='ledger')assetFilter='';edit=null;remove=null;load();draw()});b.setAttribute('aria-pressed',String(k===tab));nav.append(b)}
  if(tab==='backup'){
   note(book.entries.length+' records · '+book.base+'. This backup is separate from Workspace. JSON restores the full ledger; CSV is for spreadsheets only. Both files are unencrypted. Keep them private.');
   const snapshot=()=>{const raw=root.localStorage.getItem(KEY);if(raw===null&&baseRaw!==null)throw Error('Local records changed. Reopen Portfolio before exporting.');return decode(raw);};
   const download=(serialize,ext,type)=>{const current=snapshot(),text=serialize(current);const url=root.URL.createObjectURL(new Blob([text],{type})),link=el('a');link.href=url;link.download='tradeit-portfolio-'+current.base+'-'+today()+'.'+ext;shell.append(link);link.click();link.remove();say('Download prepared with '+current.entries.length+' saved entries.');setTimeout(()=>root.URL.revokeObjectURL(url),60000)};
   body.append(btn('Export portfolio JSON',()=>download(backup,'json','application/json')),btn('Export ledger CSV',()=>download(csv,'csv','text/csv;charset=utf-8')));
   const input=el('input');input.type='file';input.accept='.json,application/json';field(body,'Select a portfolio JSON backup',input);const preview=el('div');preview.setAttribute('aria-live','polite');body.append(preview);
   const backupEpoch=epoch;let readToken=0;input.onchange=async()=>{const token=++readToken;preview.replaceChildren();const file=input.files?.[0];if(!file)return;try{if(file.size>cap)throw Error('File is larger than 16 MiB.');const raw=await file.text();if(token!==readToken||disposed||backupEpoch!==epoch)return;const plan=importPreview(book,raw),current=baseRaw;
    preview.append(el('p','Preview · '+book.base+' · '+plan.added+' new entries · '+plan.duplicates+' identical entries skipped. Existing entries are kept.'));
    if(plan.added){
     const before=calculate(book),after=plan.after;
     preview.append(el('p','Estimated equity: '+money(before.equity)+' → '+money(after.equity)+'. Realized gain: '+money(before.realized)+' → '+money(after.realized)+'.'));
     if(plan.ambiguousDates.length){
      const dates=new Set(plan.ambiguousDates),details=el('details');
      preview.append(el('p','Both copies have different additions on the same day. Local entries come first between shared entries. Check the order and totals before merging.'));
      details.append(el('summary','Review same-day order ('+dates.size+' dates)'));
      for(const e of plan.next.entries.filter(e=>dates.has(e.date)).sort(byDate))details.append(el('p',e.date+' · '+e.kind+' '+(e.symbol||'')+' '+(e.qty?e.qty+' × ':'')+e.amount+' '+fx(e,book.base).currency));
      preview.append(details);
     }
    }
    if(plan.added)preview.append(btn('Confirm merge',async()=>{if(current!==baseRaw||token!==readToken||backupEpoch!==epoch)throw Error('Portfolio changed. Select the backup again.');await save(plan.next,'Merged '+plan.added+' entries into your local portfolio.')}));else preview.append(el('p','Nothing to import.'));
   }catch(e){say('Import not applied: '+(e.message||'Invalid file.'))}};return;
  }
  if(tab==='overview'){const v=summary();
   if(!book.entries.length){note('Start by recording your opening cash deposit and purchases. Select your base currency before adding the first entry.');const base=field(body,'Base currency',select(currencies.map(c=>[c,c]),book.base));base.onchange=()=>save({...book,base:base.value},'Base currency saved.').catch(e=>say(e.message));}
   function metrics(values,where){const grid=el('div');grid.className='pf-grid';for(const [t,n] of values){const item=el('div');item.append(el('small',t),el('strong',money(n)));grid.append(item)}where.append(grid);}
   metrics([['Estimated equity',v.equity],['Cash',v.cash],['Net deposits',v.flows],['Gain excluding cash flows',v.gain]],body);
   if(v.stale)note('Some prices are undated or over 7 days old. Add a valuation mark to update them.');
   if(v.cash<0)note('Negative cash: check for unrecorded deposits or opening balances.');
   body.append(el('h3','Equity history'));if(!v.curve.length)note('History appears after your first dated entry.');else{
    note('Dated snapshots use the last recorded price. Gains include dividends and fees, but exclude deposits and withdrawals.');
    const points=v.curve.filter(p=>finite(p.equity));if(points.length>1){
    const canvas=el('canvas');canvas.width=640;canvas.height=240;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Equity history in '+book.base+' from '+money(points[0].equity)+' on '+points[0].date+' to '+money(points.at(-1).equity)+' on '+points.at(-1).date);body.append(canvas);
    const ctx=canvas.getContext?.('2d');if(ctx){let lo=Infinity,hi=-Infinity;for(const p of points){lo=Math.min(lo,p.equity,p.flows);hi=Math.max(hi,p.equity,p.flows)}
    if(hi===lo){const headroom=Math.max(Math.abs(hi)*.03,1);hi+=headroom;lo-=headroom;}
    const t0=dayN(points[0].date),dt=dayN(points.at(-1).date)-t0;
    const left=112,right=624,top=14,bottom=196,xx=p=>left+(right-left)*p,yy=p=>bottom-(bottom-top)*(p-lo)/(hi-lo);
    const num=new Intl.NumberFormat(undefined,{notation:Math.max(Math.abs(hi),Math.abs(lo))>=100000?'compact':'standard',maximumFractionDigits:hi-lo<10?2:0});
    const dates=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric', ...(dt>=365?{year:'2-digit'}:{}),timeZone:'UTC'});
    ctx.font='19px system-ui';ctx.fillStyle='#adbacb';ctx.strokeStyle='#2d4055';ctx.lineWidth=1;ctx.setLineDash([]);ctx.textAlign='right';ctx.textBaseline='middle';
    for(let n=0;n<4;n++){const v=hi-(hi-lo)*n/3,y=yy(v);ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(num.format(v),left-10,y);}
    for(const pos of [0,.5,1]){const x=xx(pos);ctx.textAlign=pos===0?'left':pos===1?'right':'center';ctx.fillText(dates.format(new Date((t0+Math.round(dt*pos))*86400000)),x,bottom+23);}
    for(const [key,color,dash] of [['equity','#53c9ad',[]],['flows','#f6bc69',[6,4]]]){
      ctx.beginPath();ctx.setLineDash(dash);let previousY=null;
      for(const p of points){const x=xx((dayN(p.date)-t0)/dt),y=yy(p[key]);if(previousY===null)ctx.moveTo(x,y);else{if(key==='flows')ctx.lineTo(x,previousY);ctx.lineTo(x,y);}previousY=y;}
      ctx.strokeStyle=color;ctx.lineWidth=3;ctx.stroke();
    }}
    note('Amounts in '+book.base+'. Solid teal: equity. Dashed amber: net deposits minus withdrawals.');}
    const details=el('details');details.append(el('summary','Historical values: equity / net deposits / gain'));for(const p of v.curve.slice().reverse())details.append(el('p',p.date+': '+money(p.equity)+' / '+money(p.flows)+' / '+money(p.gain)+(p.stale?' · stale':'')));body.append(details);
   }
   body.append(el('h3','Holdings'));if(!v.holdings.length)note('No open positions.');
   const openAsset=symbol=>{tab='ledger';assetFilter=symbol;edit=null;remove=null;draw();body.querySelector?.('select')?.focus()};
   for(const h of v.holdings.slice().sort((a,b)=>a.symbol.localeCompare(b.symbol))){
    const row=btn('',()=>openAsset(h.symbol));row.className='pf-asset';row.setAttribute('aria-label','View and edit '+h.symbol+' transactions');
    row.append(el('strong',h.symbol),el('strong',money(h.value)),el('small',fmt(h.qty,12)+' units'),el('small','Unrealized '+money(h.unrealized)+' ›'));
    const age=el('small',h.source+' · '+(h.markDate||'date unknown')+(h.age===null||h.age>7?' · stale':''));age.className='pf-age';row.append(age);body.append(row);
   }
   const allAssets=[...new Set(book.entries.map(e=>names.name(e.symbol)).filter(Boolean))].sort(),openNames=new Set(v.holdings.map(h=>h.symbol));
   const closed=allAssets.filter(s=>!openNames.has(s));if(closed.length){const old=el('details');old.append(el('summary','Other recorded assets ('+closed.length+')'));for(const sym of closed){const row=btn(sym,()=>openAsset(sym));row.className='pf-asset';old.append(row)}body.append(old)}
   const detail=el('details');detail.append(el('summary','Gains, dividends and fees'));
   metrics([['Realized gain (average cost)',v.realized],['Unrealized gain',v.unrealized],['Dividends',v.dividends],['Fees recorded',v.fees]],detail);body.append(detail);
   body.append(btn('Add a transaction or price mark',()=>{tab='ledger';assetFilter='';edit={};draw()}));return;
  }
  if(edit){const old=edit, formEpoch=epoch;
   const market=root.TradeItPortfolioMarket;
   const form=el('section');body.append(el('h3',old.id?'Edit entry':'New entry'),form);
   const kLabel={mark:'Valuation mark',fee:'Standalone fee',withdraw:'Withdrawal'};
   const kind=field(form,'Entry type',select(kinds.map(k=>[k,kLabel[k]||k[0].toUpperCase()+k.slice(1)]),old.kind||'buy'));
   const date=field(form,'Date',inp('date',old.date||today())),symbol=inp('text',old.symbol),qty=inp('number',old.qty),amount=inp('number',old.amount),fee=inp('number',old.fee||0);
   const quoteCurrency=inp('text',old.quoteCurrency||old.currency||(old.id?book.base:'')),fxRate=inp('number',old.fxRate),sellAll=inp('checkbox');
   const extras=el('div'),lookup=el('div'),suggestions=el('div'),quoteStatus=el('p'),fxStatus=el('p'),qtyStatus=el('p'),total=el('p');
   const amountField=el('label'),amountLabel=el('span'),feeField=el('label'),feeLabel=el('span');
   amountField.append(amountLabel,amount);feeField.append(feeLabel,fee);lookup.className='pf-ticker-lookup';suggestions.className='pf-ticker-results';suggestions.hidden=true;suggestions.setAttribute('role','group');suggestions.setAttribute('aria-label','Ticker suggestions');suggestions.id='pf-ticker-results';
   symbol.setAttribute('autocomplete','off');symbol.setAttribute('autocapitalize','characters');symbol.setAttribute('aria-controls','pf-ticker-results');
   quoteCurrency.setAttribute('maxlength','8');quoteCurrency.setAttribute('autocapitalize','characters');quoteStatus.setAttribute('role','status');fxStatus.setAttribute('role','status');qtyStatus.setAttribute('aria-live','polite');qty.min=0;
   total.className='pf-total';total.setAttribute('aria-live','polite');
   const fxDetails=el('details'),fxSummary=el('summary','Conversion for portfolio totals');fxDetails.append(fxSummary);field(fxDetails,'Exchange rate (1 quote currency in '+book.base+')',fxRate);fxDetails.append(fxStatus);
   form.append(extras,total);
   let request=0,fxRequest=0,lookupTimer=null,editedAmount=!!old.id,editedCurrency=!!old.id,savedFX=old.fxRate?{rate:old.fxRate,date:old.fxDate,source:old.fxSource}:null,submitting=false;
   const alive=()=>!disposed&&epoch===formEpoch;
   const ticker=()=>symbol.value.trim().toUpperCase(),curr=()=>quoteCurrency.value.trim().toUpperCase();
   let selectedSymbol=ticker(),previousKind=kind.value,identity=names.proof(ticker()),observation=null;
   let amountVersion=0,currencyVersion=0;
   if(old.kind==='mark'&&(old.quoteSource||old.source==='Chart close')){
    observation={quoteDate:old.quoteDate===undefined?old.date:old.quoteDate,quoteSource:old.quoteSource||old.source,...(old.source?{source:old.source}:{})};
    quoteStatus.textContent=observation.quoteSource+' · '+(observation.quoteDate||'date unknown');
   }
   const closeResults=()=>{suggestions.hidden=true;suggestions.replaceChildren();};
   const timestamp=t=>typeof t==='number'&&t>0?t*(t<1e11?1000:1):typeof t==='string'?Date.parse(t):NaN;
   function available(){try{return dateOK(date.value)?root.TradeItPortfolio.availableToSell(book,ticker(),date.value,old.id,identity):0;}catch{return 0;}}
   function preview(){
    const k=kind.value,c=asset(k)?curr():book.base,n=Number(qty.value),a=Number(amount.value),f=trade(k)?Number(fee.value):0;
    total.textContent='';
    if(!c||!(a>0)||!finite(a)||!finite(f)||f<0||(trade(k)&&(!(n>0)||!finite(n))))return;
    if(k==='mark'){total.textContent='Valuation only · no cash movement.';return;}
    const gross=trade(k)?a*n:a,net=(['withdraw','buy','fee'].includes(k)?-gross:gross)-f;
    if(!finite(net))return;
    const rate=c===book.base?1:Number(fxRate.value);
    const detail=trade(k)?fmt(n,12)+' × '+fmt(a,8)+' '+c+(f?' · Fee '+fmt(f,8)+' '+c:'')+' · ':'';
    total.textContent=detail+'Cash change: '+(net>0?'+':'')+fmt(net,8)+' '+c+(c!==book.base&&rate>0&&finite(net*rate)?' ('+money(net*rate)+')':'');
   }
   form.oninput=form.onchange=()=>{dirty=true;preview();};
   function setQty(){
    if(kind.value!=='sell'){qty.removeAttribute?.('max');qty.readOnly=false;preview();return;}
    const max=available();qty.max=String(max);sellAll.disabled=max<=0;
    if(sellAll.checked&&max>0)qty.value=String(max);
    if(sellAll.checked&&max<=0){sellAll.checked=false;qty.value='';}
    qty.readOnly=Boolean(sellAll.checked);
    qtyStatus.textContent=max>0?'Available to sell on this date: '+fmt(max,12)+' units.':'No units available to sell on this date. Check the ticker and recorded purchases.';
    preview();
   }
   function labels(){
    const isAsset=asset(kind.value),ccy=isAsset?(curr()||'ticker currency'):book.base;
    amountLabel.textContent=(priced(kind.value)?'Price per unit':'Amount')+' ('+ccy+')';
    feeLabel.textContent='Transaction fee ('+ccy+')';
    fxDetails.hidden=!isAsset||!curr()||curr()===book.base;
    if(!fxDetails.hidden)fxSummary.textContent='Conversion for portfolio totals ('+curr()+' → '+book.base+')';
    preview();
   }
   function manualFx(){savedFX=null;fxStatus.textContent='Enter the actual rate from your broker, or use a free dated reference rate when available.';}
   function resetRate(){fxRequest++;fxRate.value='';savedFX=null;fxStatus.textContent='';}
   async function getFX(){
    const c=curr(),d=date.value,token=++fxRequest;
    if(!c||c===book.base||!dateOK(d)||!market?.fx)return null;
    fxStatus.textContent='Looking up a free reference rate…';
    try{
     const x=await market.fx(c,book.base,d);
     if(!alive()||token!==fxRequest||curr()!==c||date.value!==d||!asset(kind.value))return null;
     if(!finite(x.rate)||x.rate<=0||(x.from&&x.from!==c)||(x.to&&x.to!==book.base)||(x.date&&(!dateOK(x.date)||x.date>d)))throw Error('No matching rate.');
     savedFX=x;fxRate.value=String(x.rate);fxStatus.textContent=(x.source||'Reference rate')+' · '+(x.date||d)+'. You can replace it with your actual rate.';preview();return x;
    }catch{if(alive()&&token===fxRequest){fxDetails.open=true;fxStatus.textContent='No free rate for this date and currency. Enter your actual conversion rate.';}return null;}
   }
   function resetInstrument(next){
    if(next===selectedSymbol)return;
    selectedSymbol=next;identity=names.proof(next);resetRate();
    amount.value='';fee.value='0';observation=null;editedAmount=false;editedCurrency=false;
    if(sellAll.checked){qty.value='';sellAll.checked=false;}
    // Only a currency explicitly recorded for this exact listing can be
    // carried forward. A typed code must never silently inherit the base.
    const known=new Set(book.entries.filter(e=>next&&names.name(e.symbol)===names.name(next)&&trade(e.kind)).map(e=>e.quoteCurrency||e.currency).filter(Boolean));
    quoteCurrency.value=known.size===1?[...known][0]:'';
    quoteStatus.textContent=next?(curr()?'Currency from your recorded trades.':'Choose a listing or enter its currency and amount manually.'):'';
    labels();setQty();
   }
   async function choose(row,{refresh=false}={}){
    clearTimeout(lookupTimer);const token=++request;closeResults();
    symbol.value=row.symbol;resetInstrument(ticker());symbol.blur?.();setQty();
    // Refresh is non-destructive: an unavailable quote must not erase an
    // execution price or manual FX rate. Do not overwrite subsequent input.
    const amountAtStart=amountVersion,currencyAtStart=currencyVersion;
    if(!market?.quote)return;
    quoteStatus.textContent=kind.value==='dividend'?'Checking the listing currency…':'Looking up the latest available price…';
    try{
     const q=await market.quote(row);
     if(!alive()||token!==request||ticker()!==String(row.symbol).toUpperCase()||!asset(kind.value))return;
     if(q.symbol&&q.symbol!==ticker())throw Error('Mismatched quote.');
     if(q.listing&&verifiedListing(q.listing.qualified)?.plain===q.listing.plain&&[q.listing.plain,q.listing.qualified].includes(ticker()))identity=q.listing;
     const maySetPrice=!editedAmount||refresh&&amountAtStart===amountVersion;
     const maySetCurrency=!editedCurrency||refresh&&currencyAtStart===currencyVersion;
     if(maySetCurrency&&q.currency&&curr()!==q.currency){
      if(curr()&&!maySetPrice){quoteStatus.textContent='The provider uses '+q.currency+'. Verify your entered currency and amount.';return;}
      if(curr()){fee.value='0';amount.value='';observation=null;}
      resetRate();quoteCurrency.value=q.currency;editedCurrency=false;
     }
     const t=timestamp(q.t),dated=finite(t)&&finite(new Date(t).valueOf()),source=String(q.source||'Market data').slice(0,160);
     if(priced(kind.value)&&maySetPrice&&q.currency&&q.currency===curr()&&finite(q.price)&&q.price>0){
      amount.value=String(q.price);editedAmount=false;observation={quoteDate:dated?new Date(t).toISOString().slice(0,10):null,quoteSource:source};
     }
     labels();setQty();
     if(kind.value==='dividend')quoteStatus.textContent='Enter the cash dividend paid, not the share price.'+(curr()?'':' Enter the payment currency.');
     else if(q.currency&&curr()!==q.currency)quoteStatus.textContent='The quote is in '+q.currency+'. Enter the actual execution price in '+curr()+'.';
     else quoteStatus.textContent=q.currency
      ?source+' · '+(q.delay||q.kind||'latest available observation')+' · '+(dated?new Date(t).toLocaleString():'time unavailable')+(q.unit&&q.unit!==q.currency?' · '+q.unit+' converted to '+q.currency:'')+'. Use your actual price if different.'
      :source+' did not verify the quote currency. Enter the price and currency yourself.';
     if(curr()&&curr()!==book.base&&!fxRate.value)void getFX();
    }catch{if(alive()&&token===request)quoteStatus.textContent='Quote unavailable. Enter the actual amount and currency manually.';}
   }
   symbol.oninput=()=>{
    clearTimeout(lookupTimer);const q=ticker(),token=++request;closeResults();resetInstrument(q);
    if(!q||!market?.search)return;
    lookupTimer=setTimeout(async()=>{
      if(!alive()||token!==request)return;
      try{const rows=await market.search(q);if(!alive()||token!==request)return;
       const held=[...new Set(book.entries.map(e=>e.symbol).filter(s=>s&&s.includes(q)))].slice(0,6).map(s=>({symbol:s,name:'Recorded in this portfolio'}));
       const combined=[...new Map([...rows,...held].map(row=>[row.symbol,row])).values()];
       const matches=[...held,...combined.filter(row=>!held.some(h=>h.symbol===row.symbol))];
       if(!matches.length){quoteStatus.textContent='No matching symbol. You can still enter the ticker, currency and price manually.';return;}
       for(const row of matches.slice(0,8)){
        const b=btn('',()=>{dirty=true;return choose(row)});b.className='pf-ticker-result';b.append(el('strong',row.symbol),el('small',[row.name,row.venue].filter(Boolean).join(' · ')));suggestions.append(b);
       }
       suggestions.hidden=false;
      }catch{if(alive()&&token===request)quoteStatus.textContent='Ticker search unavailable. You can still enter it manually.';}
    },200);
   };
   symbol.onkeydown=suggestions.onkeydown=e=>{
    if(e.key==='Escape'&&!suggestions.hidden){e.preventDefault();e.stopPropagation();request++;closeResults();symbol.focus?.();}
    if(e.key==='ArrowDown'&&!suggestions.hidden){e.preventDefault();(e.target?.nextElementSibling?.matches?.('button')?e.target.nextElementSibling:suggestions.firstElementChild)?.focus();}
    if(e.key==='ArrowUp'&&!suggestions.hidden){e.preventDefault();(e.target?.previousElementSibling?.matches?.('button')?e.target.previousElementSibling:symbol).focus?.();}
   };
   amount.oninput=()=>{amountVersion++;editedAmount=true;observation=null;};
   quoteCurrency.oninput=()=>{
    currencyVersion++;editedCurrency=true;resetRate();manualFx();
    if(observation||old.id&&curr()!==(old.quoteCurrency||old.currency||book.base)){amount.value='';fee.value='0';observation=null;editedAmount=true;}
    labels();
   };
   quoteCurrency.onchange=()=>{quoteCurrency.value=curr();if(curr()!==book.base&&!fxRate.value)void getFX();};
   fxRate.oninput=()=>{fxRequest++;savedFX=null;fxStatus.textContent='Using your entered rate for portfolio totals.';};
   date.onchange=()=>{setQty();if(asset(kind.value)&&curr()!==book.base){resetRate();void getFX();}};
   sellAll.onchange=setQty;
   const useCurrent=btn('Use latest available price',()=>{if(ticker()){dirty=true;return choose({symbol:ticker()},{refresh:true});}});
   function adapt(){closeResults();extras.replaceChildren();
    const k=kind.value;
    if(asset(k)){extras.append(lookup);lookup.replaceChildren();field(lookup,'Ticker (include exchange if needed)',symbol);lookup.append(suggestions,quoteStatus);field(extras,'Quote currency',quoteCurrency);}
    if(trade(k)){field(extras,'Units',qty);if(k==='sell'){field(extras,'Sell all available units',sellAll).parentElement?.classList?.add('pf-sell-all');extras.append(qtyStatus);}}
    extras.append(amountField);if(trade(k))extras.append(feeField);
    if(priced(k))extras.append(useCurrent);
    if(asset(k))extras.append(fxDetails);
    labels();setQty();
   }
   kind.onchange=()=>{
    dirty=true;
    const k=kind.value,previous=previousKind;previousKind=k;
    if(k!==previous&&!(priced(k)&&priced(previous))){
     amount.value='';observation=null;editedAmount=false;
     if(!asset(k)){request++;clearTimeout(lookupTimer);symbol.value='';resetInstrument('');resetRate();}
     if(k==='dividend')quoteStatus.textContent='Enter the cash dividend received, not the share price.';
    }
    if(!trade(k)){qty.value='';fee.value='0';}
    if(k!=='sell'){if(sellAll.checked)qty.value='';sellAll.checked=false;}
    adapt();
    // Buy and Sell share an in-flight quote. Switching out of Dividend
    // requires a price, but no cash entry can ever consume it.
    if(previous==='dividend'&&priced(k)&&ticker())void choose({symbol:ticker()});
   };
   adapt();
   if(!old.id&&old.symbol)void choose({symbol:old.symbol});
   const submit=btn(old.id?'Save edited entry':'Save entry',async()=>{
    if(submitting)return;
    if(!dateOK(date.value)||date.value>today())throw Error('Use today or an earlier date for recorded transactions.');
    const k=kind.value,isAsset=asset(k),ccy=isAsset?curr():book.base,n=Number(qty.value),day=date.value,tick=ticker();
    if(k==='sell'){
      const max=available();
      if(!finite(n)||n<=0||n>max)throw Error('You can sell at most '+fmt(max,12)+' units on this date.');
    }
    if(isAsset&&!/^[A-Z]{3,8}$/.test(ccy))throw Error('Enter the ticker’s quote currency (for example USD or CHF).');
    const ticketAmount=Number(amount.value),ticketFee=Number(fee.value);
    if(!finite(ticketAmount)||ticketAmount<=0)throw Error('Enter a positive amount or unit price.');
    if(trade(k)&&(!finite(n)||n<=0||!finite(ticketFee)||ticketFee<0))throw Error('Enter positive units and a non-negative fee.');
    if(priced(k)&&observation){
     if(observation.quoteDate>day)throw Error('The suggested price is newer than the entry. Enter the actual price for this date.');
     const stale=!observation.quoteDate||dayN(day)-dayN(observation.quoteDate)>7;
     if(stale&&!root.confirm('This suggested price is '+(observation.quoteDate?'from '+observation.quoteDate:'undated')+'. Use it for '+day+'?'))return;
    }
    submitting=true;submit.disabled=true;
    try{
     let f=Number(fxRate.value);
     if(isAsset&&ccy!==book.base){
      if(!finite(f)||f<=0){const x=await getFX();f=x?.rate;}
      if(!finite(f)||f<=0){fxDetails.open=true;throw Error('Enter a positive conversion rate to '+book.base+'. Your transaction has not been saved.');}
     }
     if(!alive())return;
     if(kind.value!==k||date.value!==day||ticker()!==tick||(isAsset&&curr()!==ccy)||Number(qty.value)!==n||Number(amount.value)!==ticketAmount||Number(fee.value)!==ticketFee)throw Error('The form changed while fetching the rate. Review your entries and save again.');
     const e={id:old.id||formId(),kind:k,date:day,amount:ticketAmount};
     if(isAsset){
      e.symbol=tick;e.quoteCurrency=ccy;e.fxRate=ccy===book.base?1:f;
      if(ccy!==book.base&&savedFX?.date)e.fxDate=savedFX.date;
      if(ccy!==book.base&&savedFX?.source)e.fxSource=savedFX.source;
      if(identity&&[identity.plain,identity.qualified].includes(tick)){
       const existing=names.proof(identity.plain);
       if(!existing||existing.qualified===identity.qualified)e.listing=identity.qualified;
       else if(tick===identity.plain)throw Error('This ticker is linked to another venue. Enter the exchange-qualified symbol.');
      }
     }
     if(trade(k)){e.qty=n;e.fee=ticketFee;}
     if(k==='mark'&&observation)Object.assign(e,observation);
     if(old.id&&!root.confirm('Save these changes to the recorded entry?'))return;
     await save({...book,entries:old.id?book.entries.map(x=>x.id===old.id?e:x):[...book.entries,e]},'Entry saved on this device.');
    }finally{submitting=false;submit.disabled=false;}
   });
   form.append(submit,btn('Cancel',()=>{if(!canLeave())return;edit=null;load();draw()}));return;
  }
  const symbols=[...new Set(book.entries.map(e=>names.name(e.symbol)).filter(Boolean))].sort();if(!symbols.includes(assetFilter))assetFilter='';
  const filter=field(body,'Filter transactions by asset',select([['','All transactions (including cash)'],...symbols.map(s=>[s,s])],assetFilter));filter.onchange=()=>{assetFilter=filter.value;remove=null;draw()};
  const rows=book.entries.filter(e=>!assetFilter||names.name(e.symbol)===assetFilter).reverse().sort((a,b)=>byDate(b,a));
  if(assetFilter){
   body.append(el('h3',assetFilter+' transactions'));
   // Reuse the chart's native basis. A later mark may use a different
   // currency; never back-convert historical costs with its FX rate.
   const asOf=today(),buy=rows.find(e=>e.date<=asOf&&e.kind==='buy');
   const position=buy&&nativePosition(book,assetFilter,fx(buy,book.base).currency,asOf,names.proof(assetFilter));
   if(position){
    const last=rows.find(e=>e.date<=asOf&&priced(e.kind));
    const average=finite(position.average)?fmt(position.average,8)+' '+position.currency+' per unit':'unavailable (check purchase currencies)';
    note('Average cost '+average+' · Last valuation per unit '+fmt(last.amount,8)+' '+fx(last,book.base).currency+' · '+markSource(last)+' '+(markDate(last)||'date unknown'));
    body.append(btn('Add valuation mark',()=>{edit={symbol:assetFilter,kind:'mark'};draw()}));
   }
  }
  body.append(btn('Add entry',()=>{edit=assetFilter?{symbol:assetFilter,kind:'buy'}:{};draw()}));
  const marks=chartMarks(book,chart,assetFilter);
  if(marks.length){
   const scope=chart.replaying?'Revealed replay candles only. ':'';
   const details=scope+marks[0].date+' to '+marks.at(-1).date+' · Completed daily closes while held. Existing marks are kept.';
   note(details);
   body.append(btn('Import '+marks.length+' chart closes for '+chart.symbol,async()=>{
    if(!root.confirm(details+' Save '+marks.length+' price marks in '+book.base+'? No cash moves.'))return;
    await save({...book,entries:[...book.entries,...marks.map(m=>({...m,id:formId()}))]},'Chart marks saved locally.');
   }));
  }
  note('Entries are applied by date, then insertion order within each day. Marks update valuations only and do not move cash.');
  for(const e of rows){const row=el('article');row.append(el('strong',e.date+' · '+e.kind+(e.symbol?' · '+e.symbol:'')),el('p',(trade(e.kind)?fmt(e.qty,8)+' × ':'')+fmt(e.amount,8)+' '+(e.quoteCurrency||e.currency||book.base)+(e.fee?' · Fee '+fmt(e.fee,8)+' '+(e.quoteCurrency||e.currency||book.base):'')));
   if(remove===e.id)row.append(el('p','Permanently delete this entry?'),btn('Confirm deletion',()=>save({...book,entries:book.entries.filter(x=>x.id!==e.id)},'Entry deleted.')),btn('Keep entry',()=>{remove=null;draw()}));
   else row.append(btn('Edit',()=>{edit=e;remove=null;draw()}),btn('Delete',()=>{remove=e.id;draw()}));body.append(row)}
 }
 load();draw();
 root.addEventListener?.('storage',storageChange);
 root.addEventListener?.('beforeunload',beforeUnload);
 return {canLeave,refresh(){if(!canLeave())return;edit=null;remove=null;load();draw()},dispose(){
  disposed=true;root.removeEventListener?.('storage',storageChange);root.removeEventListener?.('beforeunload',beforeUnload);shell.remove();
 }};
}
root.TradeItPortfolio=Object.freeze({mount,calculate,decode,empty,backup,importPreview,csv,chartMarks,nativePosition,available,availableToSell:available});
})(typeof window==='undefined'?globalThis:window);
