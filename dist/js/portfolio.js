// Personal, device-only records. Never places an order or requests market data.
(function(root){
'use strict';
const KEY='tradeit.personal-portfolio.v1',kinds=['deposit','withdraw','buy','sell','dividend','fee','mark'],currencies=['CHF','EUR','USD','GBP','JPY','CAD','AUD','SEK','NOK','DKK','HKD','SGD','NZD'];
const finite=n=>typeof n==='number'&&Number.isFinite(n),dateOK=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const today=()=>new Date().toLocaleDateString('sv-SE'),empty=()=>({version:1,base:'CHF',entries:[]}),asset=k=>['buy','sell','mark','dividend'].includes(k),trade=k=>k==='buy'||k==='sell',dayN=d=>Date.parse(d+'T00:00:00Z')/86400000;
function check(e){
 if(!e||!kinds.includes(e.kind)||!dateOK(e.date)||!finite(e.amount)||e.amount<=0)throw Error('Enter a valid date and positive amount or unit price.');
 if(asset(e.kind)&&(typeof e.symbol!=='string'||!/^[A-Z0-9^][A-Z0-9^.:_!=/+-]{0,59}$/.test(e.symbol)))throw Error('Enter a ticker such as NESN.SW or BTC-USD.');
 if(trade(e.kind)&&(!finite(e.qty)||e.qty<=0))throw Error('Quantity must be positive.');
 if(e.fee!==undefined&&(!finite(e.fee)||e.fee<0))throw Error('Fee cannot be negative.');
 if(!trade(e.kind)&&e.fee)throw Error('Record standalone fees as a fee entry.');
}
function calculate(book,asOf=today()){
 if(book.version!==1||!currencies.includes(book.base)||!Array.isArray(book.entries)||book.entries.length>25000)throw Error('Unrecognized portfolio format. Your saved records have not been changed.');
 const ids=new Set();book.entries.forEach(e=>{check(e);if(typeof e.id!=='string'||!e.id||ids.has(e.id))throw Error('Invalid transaction identity.');ids.add(e.id)});
 const entries=book.entries.filter(e=>e.date<=asOf).slice().sort((a,b)=>a.date.localeCompare(b.date)),hold=new Map(),curve=[];
 let cash=0,flows=0,realized=0,dividends=0,fees=0,standaloneFees=0;
 function valuation(date){let mv=0,unrealized=0,stale=false,missing=false;const holdings=[];for(const [symbol,h] of hold){if(h.qty<=0)continue;
  if(h.price===null){missing=true;holdings.push({...h,symbol,value:null});continue}
  const value=h.qty*h.price,age=dayN(date)-dayN(h.markDate);mv+=value;unrealized+=value-h.cost;stale||=age>7;
  holdings.push({...h,symbol,value,age,average:h.cost/h.qty,unrealized:value-h.cost});
 }return {cash,flows,realized,dividends,fees,standaloneFees,equity:missing?null:cash+mv,gain:missing?null:cash+mv-flows,unrealized:missing?null:unrealized,holdings,stale,missing}}
 for(let i=0;i<entries.length;i++){const e=entries[i],{kind:k,amount:a,qty:q}=e,f=e.fee||0;
  const h=hold.get(e.symbol)||{qty:0,cost:0,price:null,markDate:null,source:''};if(asset(k))hold.set(e.symbol,h);
  if(k==='deposit'||k==='withdraw'){const flow=(k==='deposit'?1:-1)*a;flows+=flow;cash+=flow}
  if(k==='dividend'){cash+=a;dividends+=a}
  if(k==='fee'){cash-=a;fees+=a;standaloneFees+=a}
  if(trade(k)||k==='mark'){h.price=a;h.markDate=e.date;h.source=k==='mark'?(e.source==='Chart close'?'Chart close':'Entered mark'):'Trade price'}
  if(k==='buy'){cash-=a*q+f;h.cost+=a*q+f;h.qty+=q;fees+=f}
  if(k==='sell'){if(q>h.qty+1e-10*Math.min(1,h.qty)||h.qty<=0)throw Error('Sale exceeds recorded holdings on '+e.date+'. Add the missing buys or correct the quantity.');
   const sold=Math.min(q,h.qty),basis=h.cost*(sold/h.qty);cash+=a*sold-f;realized+=a*sold-f-basis;h.qty-=sold;h.cost-=basis;fees+=f}
  if(![cash,flows,realized,h.cost,h.qty].every(finite))throw Error('Amounts exceed the supported range.');
  if(entries[i+1]?.date!==e.date){const v=valuation(e.date);curve.push({date:e.date,equity:v.equity,flows,gain:v.gain,stale:v.stale})}
 }
 return {...valuation(asOf),curve};
}
function decode(raw){const b=raw===null?empty():JSON.parse(raw);calculate(b,'9999-12-31');return b}
const FORMAT='tradeit.personal-portfolio.backup',cap=6*1024*1024;
function backup(book){calculate(book,'9999-12-31');return JSON.stringify({format:FORMAT,version:1,portfolio:book},null,2)}
function importPreview(book,raw){
 if(typeof raw!=='string'||raw.length>cap)throw Error('Choose a portfolio JSON file smaller than 6 MiB.');
 const doc=JSON.parse(raw.replace(/^\uFEFF/,''));if(doc?.format!==FORMAT||doc.version!==1)throw Error('Unrecognized portfolio backup format or version.');
 const other=doc.portfolio;calculate(other,'9999-12-31');if(other.base!==book.base)throw Error('Currency mismatch: this backup is '+other.base+'; the portfolio is '+book.base+'. No currency conversion is performed.');
 const keys=['id','date','kind','symbol','qty','amount','fee','source'];
 const sign=e=>JSON.stringify(keys.map(k=>e[k]??null));
 const known=new Map(book.entries.map(e=>[e.id,sign(e)])),add=[];let duplicates=0;
 if(Object.keys(other).some(k=>!['version','base','entries'].includes(k)))throw Error('Unknown portfolio fields.');
 for(const e of other.entries){
  if(Object.keys(e).some(k=>!keys.includes(k))||!/^[-A-Za-z0-9_:.]{1,100}$/.test(e.id)||(e.source!==undefined&&(e.kind!=='mark'||e.source!=='Chart close'))||(!asset(e.kind)&&e.symbol!==undefined)||(!trade(e.kind)&&e.qty!==undefined)||e.date>today())throw Error('Unsupported or malformed transaction in backup.');
  if(known.has(e.id)){if(known.get(e.id)!==sign(e))throw Error('An entry with the same ID has different values. No changes were made.');duplicates++;}else add.push(e);
 }
 const next={...book,entries:[...book.entries,...add]};calculate(next,'9999-12-31');return {next,added:add.length,duplicates};
}
function csv(book){calculate(book,'9999-12-31');const out=[['ID','Date','Type','Symbol','Quantity','Amount or unit price','Fee','Base currency','Source']];
 for(const e of book.entries)out.push([e.id,e.date,e.kind,e.symbol,e.qty,e.amount,e.fee,book.base,e.source]);
 const cell=v=>{let a=String(v??'');if(/^[\s]*[=+@-]|^[\t\r\n]/.test(a))a="'"+a;return '"'+a.replace(/"/g,'""')+'"'};
 return out.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
function mount(host,hooks={}){
 const doc=host.ownerDocument||root.document;const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n};let disposed=false,tab='overview',assetFilter='',edit=null,baseRaw=null,book=null,remove=null,storageError=false;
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
  const expected=baseRaw;await root.navigator.locks.request(KEY,()=>{if(root.localStorage.getItem(KEY)!==expected)throw Error('Another tab updated your portfolio. Reload the portfolio before editing.');
   const text=JSON.stringify(next);root.localStorage.setItem(KEY,text);if(root.localStorage.getItem(KEY)!==text)throw Error('Could not verify the local save.');book=next;baseRaw=text});
  if(!disposed){edit=null;remove=null;draw();say(message)}
 }
 const fmt=(v,d=2)=>v===null?'Unavailable':v.toLocaleString(undefined,{maximumFractionDigits:d}),money=v=>v===null?'Unavailable':fmt(v)+' '+book.base;
 function draw(){if(disposed)return;nav.replaceChildren();body.replaceChildren();msg.textContent='';
  if(storageError){note('Portfolio storage is unavailable or unreadable. Existing records were not changed.');return}
  for(const [k,t] of [['overview','Overview'],['ledger','Transactions'],['backup','Backup']]){const b=btn(t,()=>{tab=k;if(k==='ledger')assetFilter='';edit=null;remove=null;draw()});b.setAttribute('aria-pressed',String(k===tab));nav.append(b)}
  if(tab==='backup'){
   note('Download a private copy before changing devices or clearing browser data. JSON restores the full ledger. CSV is for spreadsheets only. Files are processed on this device.');
   const download=(text,ext,type)=>{const url=root.URL.createObjectURL(new Blob([text],{type})),link=el('a');link.href=url;link.download='tradeit-portfolio-'+book.base+'-'+today()+'.'+ext;shell.append(link);link.click();link.remove();setTimeout(()=>root.URL.revokeObjectURL(url),60000)};
   body.append(btn('Export portfolio JSON',()=>download(backup(book),'json','application/json')),btn('Export ledger CSV',()=>download(csv(book),'csv','text/csv;charset=utf-8')));
   const input=el('input');input.type='file';input.accept='.json,application/json';field(body,'Select a portfolio JSON backup',input);const preview=el('div');preview.setAttribute('aria-live','polite');body.append(preview);
   let readToken=0;input.onchange=async()=>{const token=++readToken;preview.replaceChildren();const file=input.files?.[0];if(!file)return;try{if(file.size>cap)throw Error('File is larger than 6 MiB.');const raw=await file.text();if(token!==readToken||disposed)return;const plan=importPreview(book,raw),current=baseRaw;
    preview.append(el('p','Preview · '+book.base+' · '+plan.added+' new entries · '+plan.duplicates+' identical entries skipped. Existing entries are kept.'));
    if(plan.added)preview.append(btn('Confirm merge',async()=>{if(current!==baseRaw)throw Error('Portfolio changed. Select the backup again.');await save(plan.next,'Merged '+plan.added+' entries into your local portfolio.')}));else preview.append(el('p','Nothing to import.'));
   }catch(e){say('Import not applied: '+(e.message||'Invalid file.'))}};return;
  }
  if(tab==='overview'){const v=calculate(book);
   if(!book.entries.length){note('Start by recording your opening cash deposit and purchases. Select your base currency before adding the first entry.');const base=field(body,'Base currency',select(currencies.map(c=>[c,c]),book.base));base.onchange=()=>save({...book,base:base.value},'Base currency saved.').catch(e=>say(e.message));}
   function metrics(values,where){const grid=el('div');grid.className='pf-grid';for(const [t,n] of values){const item=el('div');item.append(el('small',t),el('strong',money(n)));grid.append(item)}where.append(grid);}
   metrics([['Estimated equity',v.equity],['Cash',v.cash],['Net deposits',v.flows],['Gain excluding cash flows',v.gain]],body);
   if(v.stale)note('Some prices are over 7 days old. Add a valuation mark to update them.');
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
    row.append(el('strong',h.symbol),el('strong',money(h.value)),el('small',fmt(h.qty,8)+' units'),el('small','Unrealized '+money(h.unrealized)+' ›'));body.append(row);
   }
   const allAssets=[...new Set(book.entries.map(e=>e.symbol).filter(Boolean))].sort(),openNames=new Set(v.holdings.map(h=>h.symbol));
   const closed=allAssets.filter(s=>!openNames.has(s));if(closed.length){const old=el('details');old.append(el('summary','Other recorded assets ('+closed.length+')'));for(const sym of closed){const row=btn(sym,()=>openAsset(sym));row.className='pf-asset';old.append(row)}body.append(old)}
   const detail=el('details');detail.append(el('summary','Gains, dividends and fees'));
   metrics([['Realized gain (average cost)',v.realized],['Unrealized gain',v.unrealized],['Dividends',v.dividends],['Fees recorded',v.fees]],detail);body.append(detail);
   body.append(btn('Add a transaction or price mark',()=>{tab='ledger';assetFilter='';edit={};draw()}));return;
  }
  if(edit){const old=edit;body.append(el('h3',old.id?'Edit entry':'New entry'));note('All amounts and fees are in '+book.base+'. For a foreign asset, enter its price converted using your actual exchange rate for that date. No automatic FX conversion.');
   const kind=field(body,'Entry type',select(kinds.map(k=>[k,({mark:'Valuation mark',fee:'Standalone fee',withdraw:'Withdrawal'}[k]||k[0].toUpperCase()+k.slice(1))]),old.kind||'deposit')),date=field(body,'Date',inp('date',old.date||today())),symbol=inp('text',old.symbol),qty=inp('number',old.qty),amount=inp('number',old.amount),fee=inp('number',old.fee||0);
   const extras=el('div');body.append(extras);const adapt=()=>{extras.replaceChildren();if(asset(kind.value))field(extras,'Ticker (include exchange if needed)',symbol);if(trade(kind.value))field(extras,'Units',qty);
   field(extras,(kind.value==='mark'||trade(kind.value)?'Price per unit':'Amount')+' ('+book.base+')',amount);if(trade(kind.value))field(extras,'Transaction fee ('+book.base+')',fee)};kind.onchange=adapt;adapt();
   body.append(btn(old.id?'Save edited entry':'Save entry',async()=>{if(date.value>today())throw Error('Use today or an earlier date for recorded transactions.');const k=kind.value,e={id:old.id||formId(),kind:k,date:date.value,amount:Number(amount.value),...(asset(k)?{symbol:symbol.value.trim().toUpperCase()}:{}),...(trade(k)?{qty:Number(qty.value),fee:Number(fee.value)}:{})};
    if(old.id&&!root.confirm('Save these changes to the recorded entry?'))return;await save({...book,entries:old.id?book.entries.map(x=>x.id===old.id?e:x):[...book.entries,e]},'Entry saved on this device.')}),btn('Cancel',()=>{edit=null;draw()}));return;
  }
  const symbols=[...new Set(book.entries.map(e=>e.symbol).filter(Boolean))].sort();if(!symbols.includes(assetFilter))assetFilter='';
  const filter=field(body,'Filter transactions by asset',select([['','All transactions (including cash)'],...symbols.map(s=>[s,s])],assetFilter));filter.onchange=()=>{assetFilter=filter.value;remove=null;draw()};
  if(assetFilter){body.append(el('h3',assetFilter+' transactions'));const h=calculate(book).holdings.find(h=>h.symbol===assetFilter);if(h)note('Average cost '+money(h.average)+' · '+h.source+' '+h.markDate+' · Last unit price '+money(h.price));}
  body.append(btn('Add entry',()=>{edit=assetFilter?{symbol:assetFilter,kind:'buy'}:{};draw()}));
  // No new provider request: use only already-loaded chart closes for a held symbol
  // with explicitly identified matching quote currency. Do not guess FX or pence units.
  const c=hooks.chart?.(),symbol=String(c?.symbol||'').toUpperCase(),ccy=c?.currency||c?.quoteCurrency;
  if((!assetFilter||assetFilter===symbol)&&ccy===book.base&&book.entries.some(e=>trade(e.kind)&&e.symbol===symbol)&&Array.isArray(c?.bars)){
   const days=new Map(),exists=new Set(book.entries.filter(e=>e.kind==='mark'&&e.symbol===symbol).map(e=>e.date));
   for(const b of c.bars){if(!finite(b?.timestamp)||!finite(b.close)||b.close<=0)continue;
    const t=b.timestamp*(b.timestamp<1e11?1000:1),d=new Date(t);if(!finite(d.valueOf()))continue;
    const date=d.toISOString().slice(0,10);if(!dateOK(date)||date>=today()||exists.has(date))continue;
    if(!days.has(date)||days.get(date).t<t)days.set(date,{t,value:b.close})}
   const marks=[...days].sort(([a],[b])=>a.localeCompare(b)).slice(-250);
   if(marks.length)body.append(btn('Import '+marks.length+' chart closes for '+symbol,async()=>{
    if(!root.confirm('Save the last available chart close per UTC date as '+book.base+' marks? Existing marks are kept; no cash moves.'))return;
    await save({...book,entries:[...book.entries,...marks.map(([date,m])=>({id:formId(),kind:'mark',symbol,date,amount:m.value,source:'Chart close'}))]},'Chart marks saved locally.');}));
  }
  note('Entries are applied by date, then insertion order within each day. Marks update valuations only and do not move cash.');
  for(const e of book.entries.filter(e=>!assetFilter||e.symbol===assetFilter).reverse().sort((a,b)=>b.date.localeCompare(a.date))){const row=el('article');row.append(el('strong',e.date+' · '+e.kind+(e.symbol?' · '+e.symbol:'')),el('p',(trade(e.kind)?fmt(e.qty,8)+' × ':'')+money(e.amount)+(e.fee?' · Fee '+money(e.fee):'')));
   if(remove===e.id)row.append(el('p','Permanently delete this entry?'),btn('Confirm deletion',()=>save({...book,entries:book.entries.filter(x=>x.id!==e.id)},'Entry deleted.')),btn('Keep entry',()=>{remove=null;draw()}));
   else row.append(btn('Edit',()=>{edit=e;remove=null;draw()}),btn('Delete',()=>{remove=e.id;draw()}));body.append(row)}
 }
 load();draw();return {refresh(){edit=null;remove=null;load();draw()},dispose(){disposed=true;shell.remove()}};
}
root.TradeItPortfolio=Object.freeze({mount,calculate,decode,empty,backup,importPreview,csv});
})(typeof window==='undefined'?globalThis:window);
