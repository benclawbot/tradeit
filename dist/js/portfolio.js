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
// Exact ticker and price-unit match only. The base-currency ledger is never
// relabelled; sale proceeds and sale fees do not change the remaining entry basis.
function nativePosition(book,symbol,quoteCurrency,asOf=today()){
 if(!book||!Array.isArray(book.entries)||!symbol||!dateOK(asOf))return null;
 const rows=book.entries.filter(e=>e.symbol===symbol&&trade(e.kind)&&e.date<=asOf).sort((a,b)=>a.date.localeCompare(b.date));
 let qty=0,cost=0;
 for(const e of rows){
  check(e);const denomination=fx(e,book.base).currency;
  if(e.kind==='buy'){const value=e.qty*e.amount+(e.fee||0);
   if(cost!==null)cost=denomination===quoteCurrency&&finite(value)&&finite(cost+value)?cost+value:null;qty+=e.qty;
  }else{
   if(qty<=0||e.qty>qty+1e-10*Math.min(1,qty))throw Error('Sale exceeds recorded holdings.');
   const remain=Math.max(0,qty-e.qty);
   if(remain<=Number.EPSILON*Math.max(e.qty,qty)*4){qty=0;cost=0}else{if(cost!==null)cost*=remain/qty;qty=remain}
  }
 }
 return qty>0?{symbol,qty,currency:quoteCurrency,average:cost===null?null:cost/qty,cost}:null;
}
function available(book,symbol,date,editId){
 if(!dateOK(date)||!symbol)return 0;
 const at=editId?book.entries.findIndex(e=>e.id===editId):-1,pos=at<0?book.entries.length:at;
 let held=0,min=Infinity;
 const rows=book.entries.map((e,i)=>({e,i})).filter(({e,i})=>i!==at&&e.symbol===symbol&&trade(e.kind)).sort((a,b)=>a.e.date.localeCompare(b.e.date)||a.i-b.i);
 for(const {e,i} of rows){const later=e.date>date||(e.date===date&&i>=pos);if(later)min=Math.min(min,held);held+=(e.kind==='buy'?1:-1)*e.qty;if(later)min=Math.min(min,held);}
 return Math.max(0,Math.min(held,min));
}
function check(e){
 if(!e||!kinds.includes(e.kind)||!dateOK(e.date)||!finite(e.amount)||e.amount<=0)throw Error('Enter a valid date and positive amount or unit price.');
 if(asset(e.kind)&&(typeof e.symbol!=='string'||!/^[A-Z0-9^][A-Z0-9^.:_!=/+-]{0,59}$/.test(e.symbol)))throw Error('Enter a ticker such as NESN.SW or BTC-USD.');
 if(trade(e.kind)&&(!finite(e.qty)||e.qty<=0))throw Error('Quantity must be positive.');
 if(e.fee!==undefined&&(!finite(e.fee)||e.fee<0))throw Error('Fee cannot be negative.');
 if(!trade(e.kind)&&e.fee)throw Error('Record standalone fees as a fee entry.');
}
function calculate(book,asOf=today()){
 if(book.version!==1||!currencies.includes(book.base)||!Array.isArray(book.entries)||book.entries.length>25000)throw Error('Unrecognized portfolio format. Your saved records have not been changed.');
 const ids=new Set();book.entries.forEach(e=>{check(e);fx(e,book.base);if(typeof e.id!=='string'||!e.id||ids.has(e.id))throw Error('Invalid transaction identity.');ids.add(e.id)});
 const entries=book.entries.filter(e=>e.date<=asOf).slice().sort((a,b)=>a.date.localeCompare(b.date)),hold=new Map(),curve=[];
 let cash=0,flows=0,realized=0,dividends=0,fees=0,standaloneFees=0;
 function valuation(date){let mv=0,unrealized=0,stale=false,missing=false;const holdings=[];for(const [symbol,h] of hold){if(h.qty<=0)continue;
  if(h.price===null){missing=true;holdings.push({...h,symbol,value:null});continue}
  const value=h.qty*h.price,age=dayN(date)-dayN(h.markDate);mv+=value;unrealized+=value-h.cost;stale||=age>7;
  holdings.push({...h,symbol,value,age,average:h.cost/h.qty,unrealized:value-h.cost});
 }return {cash,flows,realized,dividends,fees,standaloneFees,equity:missing?null:cash+mv,gain:missing?null:cash+mv-flows,unrealized:missing?null:unrealized,holdings,stale,missing}}
 for(let i=0;i<entries.length;i++){const e=entries[i],{kind:k,qty:q}=e,rate=fx(e,book.base).rate,a=e.amount*rate,f=(e.fee||0)*rate;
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
 const keys=['id','date','kind','symbol','qty','amount','fee','source','quoteCurrency','currency','fxRate','fxDate','fxSource'];
 const sign=e=>JSON.stringify([...keys.slice(0,8).map(k=>e[k]??null),fx(e,book.base).currency,fx(e,book.base).rate,e.fxDate??null,e.fxSource??null]);
 const known=new Map(book.entries.map(e=>[e.id,sign(e)])),add=[];let duplicates=0;
 if(Object.keys(other).some(k=>!['version','base','entries'].includes(k)))throw Error('Unknown portfolio fields.');
 for(const e of other.entries){
  if(Object.keys(e).some(k=>!keys.includes(k))||!/^[-A-Za-z0-9_:.]{1,100}$/.test(e.id)||(e.source!==undefined&&(e.kind!=='mark'||e.source!=='Chart close'))||(!asset(e.kind)&&e.symbol!==undefined)||(!trade(e.kind)&&e.qty!==undefined)||e.date>today())throw Error('Unsupported or malformed transaction in backup.');
  if(known.has(e.id)){if(known.get(e.id)!==sign(e))throw Error('An entry with the same ID has different values. No changes were made.');duplicates++;}else add.push(e);
 }
 const next={...book,entries:[...book.entries,...add]};calculate(next,'9999-12-31');return {next,added:add.length,duplicates};
}
function csv(book){calculate(book,'9999-12-31');const out=[['ID','Date','Type','Symbol','Quantity','Amount or unit price','Fee (quote)','Base currency','Source','Quote currency','Base per quote','FX date','FX source','Amount or unit price (base)','Fee (base)']];
 for(const e of book.entries)out.push([e.id,e.date,e.kind,e.symbol,e.qty,e.amount,e.fee,book.base,e.source,fx(e,book.base).currency,fx(e,book.base).rate,e.fxDate,e.fxSource,e.amount*fx(e,book.base).rate,(e.fee||0)*fx(e,book.base).rate]);
 const cell=v=>{let a=String(v??'');if(/^[\s]*[=+@-]|^[\t\r\n]/.test(a))a="'"+a;return '"'+a.replace(/"/g,'""')+'"'};
 return out.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
function mount(host,hooks={}){
 const doc=host.ownerDocument||root.document;const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n};let epoch=0,disposed=false,tab='overview',assetFilter='',edit=null,baseRaw=null,book=null,remove=null,storageError=false;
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
  if(typeof root.dispatchEvent==='function'&&typeof root.Event==='function')root.dispatchEvent(new root.Event('tradeit:portfolio-changed'));
  if(!disposed){edit=null;remove=null;draw();say(message)}
 }
 const fmt=(v,d=2)=>v===null?'Unavailable':v.toLocaleString(undefined,{maximumFractionDigits:d}),money=v=>v===null?'Unavailable':fmt(v)+' '+book.base;
 function draw(){if(disposed)return;epoch++;nav.replaceChildren();body.replaceChildren();msg.textContent='';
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
  if(edit){const old=edit, formEpoch=epoch;
   const market=root.TradeItPortfolioMarket;
   const form=el('section');body.append(el('h3',old.id?'Edit entry':'New entry'),form);
   const kLabel={mark:'Valuation mark',fee:'Standalone fee',withdraw:'Withdrawal'};
   const kind=field(form,'Entry type',select(kinds.map(k=>[k,kLabel[k]||k[0].toUpperCase()+k.slice(1)]),old.kind||'buy'));
   const date=field(form,'Date',inp('date',old.date||today())),symbol=inp('text',old.symbol),qty=inp('number',old.qty),amount=inp('number',old.amount),fee=inp('number',old.fee||0);
   const quoteCurrency=inp('text',old.quoteCurrency||old.currency||book.base),fxRate=inp('number',old.fxRate),sellAll=inp('checkbox');
   const extras=el('div'),lookup=el('div'),suggestions=el('div'),quoteStatus=el('p'),fxStatus=el('p'),qtyStatus=el('p');
   const amountField=el('label'),amountLabel=el('span'),feeField=el('label'),feeLabel=el('span');
   amountField.append(amountLabel,amount);feeField.append(feeLabel,fee);lookup.className='pf-ticker-lookup';suggestions.className='pf-ticker-results';suggestions.hidden=true;suggestions.setAttribute('aria-label','Ticker suggestions');suggestions.id='pf-ticker-results';
   symbol.setAttribute('autocomplete','off');symbol.setAttribute('autocapitalize','characters');symbol.setAttribute('aria-controls','pf-ticker-results');symbol.setAttribute('aria-expanded','false');
   quoteCurrency.setAttribute('maxlength','8');quoteCurrency.setAttribute('autocapitalize','characters');quoteStatus.setAttribute('role','status');fxStatus.setAttribute('role','status');qtyStatus.setAttribute('aria-live','polite');qty.min=0;
   const fxDetails=el('details'),fxSummary=el('summary','Conversion for portfolio totals');fxDetails.append(fxSummary);field(fxDetails,'Exchange rate (1 quote currency in '+book.base+')',fxRate);fxDetails.append(fxStatus);
   form.append(extras);
   let request=0,fxRequest=0,lookupTimer=null,editedAmount=!!old.id,editedCurrency=!!old.id,savedFX=old.fxRate?{rate:old.fxRate,date:old.fxDate,source:old.fxSource}:null,submitting=false;
   const alive=()=>!disposed&&epoch===formEpoch;
   const ticker=()=>symbol.value.trim().toUpperCase();
   const curr=()=>quoteCurrency.value.trim().toUpperCase();
   const closeResults=()=>{suggestions.hidden=true;suggestions.replaceChildren();symbol.setAttribute('aria-expanded','false');};
   const formatDate=t=>{const n=typeof t==='number'?t*(t<1e11?1000:1):Date.parse(t);return Number.isFinite(n)?new Date(n).toLocaleString():'time unavailable';};
   function available(){try{return availableToSellHere();}catch{return 0;}}
   const availableToSellHere=()=>dateOK(date.value)?root.TradeItPortfolio.availableToSell(book,ticker(),date.value,old.id):0;
   function setQty(){
    if(kind.value!=='sell'){qty.removeAttribute?.('max');qty.readOnly=false;return;}
    const max=available();qty.max=String(max);sellAll.disabled=max<=0;
    if(sellAll.checked&&max>0)qty.value=String(max);
    if(sellAll.checked&&max<=0){sellAll.checked=false;qty.value='';}
    qty.readOnly=Boolean(sellAll.checked);
    qtyStatus.textContent=max>0?'Available to sell on this date: '+fmt(max,12)+' units.':'No units available to sell on this date. Check the ticker and recorded purchases.';
   }
   function labels(){
    const isAsset=asset(kind.value),ccy=isAsset?(curr()||'ticker currency'):book.base;
    amountLabel.textContent=(kind.value==='mark'||trade(kind.value)?'Price per unit':'Amount')+' ('+ccy+')';
    feeLabel.textContent='Transaction fee ('+ccy+')';
    fxDetails.hidden=!isAsset||!curr()||curr()===book.base;
    if(!fxDetails.hidden)fxSummary.textContent='Conversion for portfolio totals ('+curr()+' → '+book.base+')';
   }
   function manualFx(){savedFX=null;fxStatus.textContent='Enter the actual rate from your broker, or use a free dated reference rate when available.';}
   async function getFX(){
    const c=curr(),d=date.value,token=++fxRequest;
    if(!c||c===book.base||!dateOK(d)||!market?.fx)return null;
    fxStatus.textContent='Looking up a free reference rate…';
    try{const x=await market.fx(c,book.base,d);if(!alive()||token!==fxRequest)return null;
     if(!Number.isFinite(x.rate)||x.rate<=0)throw Error('No matching rate.');
     savedFX=x;fxRate.value=String(x.rate);fxStatus.textContent=(x.source||'Reference rate')+' · '+(x.date||d)+'. You can replace it with your actual rate.';return x;
    }catch{if(alive()&&token===fxRequest){fxDetails.open=true;fxStatus.textContent='No free rate for this date and currency. Enter your actual conversion rate.';}return null;}
   }
   async function choose(row,{keepAmount=false}={}){
    const token=++request;closeResults();
    symbol.value=row.symbol;symbol.blur?.();setQty();
    if(!editedCurrency){quoteCurrency.value='';fxRate.value='';savedFX=null;fxRequest++;labels();}
    if(!editedAmount&&!keepAmount)amount.value='';
    if(!market?.quote)return;
    quoteStatus.textContent='Looking up the latest available price…';
    try{const q=await market.quote(row);if(!alive()||token!==request||ticker()!==String(row.symbol).toUpperCase())return;
     if(!editedCurrency&&q.currency)quoteCurrency.value=q.currency;
     labels();
     if(!editedAmount&&q.currency&&q.currency===curr()&&Number.isFinite(q.price)&&q.price>0)amount.value=String(q.price);
     quoteStatus.textContent=q.currency
      ?(q.source||'Market data')+' · '+(q.delay||q.kind||'latest available observation')+' · '+formatDate(q.t)+(q.unit&&q.unit!==q.currency?' · '+q.unit+' converted to '+q.currency:'')+'. Replace it with your actual execution price if different.'
      :(q.source||'Market data')+' did not verify the quote currency. Enter the price and currency yourself.';
     if(curr()&&curr()!==book.base&&!fxRate.value)void getFX();
    }catch{if(alive()&&token===request)quoteStatus.textContent='Price unavailable. Enter the actual price and currency manually.';}
   }
   symbol.oninput=()=>{
    clearTimeout(lookupTimer);const q=ticker(),token=++request;closeResults();setQty();
    if(!old.id&&!editedAmount)amount.value='';
    if(!old.id&&!editedCurrency){quoteCurrency.value=book.base;fxRate.value='';savedFX=null;fxRequest++;labels();}
    quoteStatus.textContent='';
    if(q.length<2||!market?.search)return;
    lookupTimer=setTimeout(async()=>{
      if(!alive()||token!==request)return;
      try{const rows=await market.search(q);if(!alive()||token!==request)return;
       const held=[...new Set(book.entries.map(e=>e.symbol).filter(s=>s&&s.includes(q)))].slice(0,6).map(s=>({symbol:s,name:'Recorded in this portfolio'}));
       const combined=[...new Map([...rows,...held].map(row=>[row.symbol,row])).values()];
       const matches=[...held,...combined.filter(row=>!held.some(h=>h.symbol===row.symbol))];
       if(!matches.length){quoteStatus.textContent='No matching symbol. You can still enter the ticker, currency and price manually.';return;}
       for(const row of matches.slice(0,8)){
        const b=btn('',()=>choose(row));b.className='pf-ticker-result';b.append(el('strong',row.symbol),el('small',[row.name,row.venue].filter(Boolean).join(' · ')));suggestions.append(b);
       }
       suggestions.hidden=false;symbol.setAttribute('aria-expanded','true');
      }catch{if(alive()&&token===request)quoteStatus.textContent='Ticker search unavailable. You can still enter it manually.';}
    },200);
   };
   symbol.onkeydown=e=>{if(e.key==='Escape'){request++;closeResults();}if(e.key==='ArrowDown'&&!suggestions.hidden){e.preventDefault();suggestions.firstElementChild?.focus();}};
   amount.oninput=()=>{editedAmount=true;};
   quoteCurrency.oninput=()=>{editedCurrency=true;fxRequest++;fxRate.value='';manualFx();labels();};
   quoteCurrency.onchange=()=>{quoteCurrency.value=curr();if(curr()!==book.base&&!fxRate.value)void getFX();};
   fxRate.oninput=()=>{fxRequest++;savedFX=null;fxStatus.textContent='Using your entered rate for portfolio totals.';};
   date.onchange=()=>{setQty();if(asset(kind.value)&&curr()!==book.base){fxRequest++;fxRate.value='';savedFX=null;void getFX();}};
   sellAll.onchange=setQty;
   const useCurrent=btn('Use latest available price',()=>{if(ticker()){editedAmount=false;editedCurrency=false;return choose({symbol:ticker()},{keepAmount:true});}});
   function adapt(){closeResults();extras.replaceChildren();
    const k=kind.value;
    if(asset(k)){extras.append(lookup);lookup.replaceChildren();field(lookup,'Ticker (include exchange if needed)',symbol);lookup.append(suggestions,quoteStatus);field(extras,'Quote currency',quoteCurrency);}
    if(trade(k)){field(extras,'Units',qty);if(k==='sell'){field(extras,'Sell all available units',sellAll).parentElement?.classList?.add('pf-sell-all');extras.append(qtyStatus);}}
    extras.append(amountField);if(trade(k))extras.append(feeField);
    if(k==='buy'||k==='sell'||k==='mark')extras.append(useCurrent);
    if(asset(k))extras.append(fxDetails);
    labels();setQty();
   }
   kind.onchange=()=>{request++;adapt();};adapt();
   if(!old.id&&old.symbol)void choose({symbol:old.symbol});
   const submit=btn(old.id?'Save edited entry':'Save entry',async()=>{
    if(submitting)return;
    if(!dateOK(date.value)||date.value>today())throw Error('Use today or an earlier date for recorded transactions.');
    const k=kind.value,isAsset=asset(k),ccy=isAsset?curr():book.base,n=Number(qty.value),day=date.value,tick=ticker();
    if(k==='sell'){
      const max=available();
      if(!Number.isFinite(n)||n<=0||n>max+Math.min(1,max)*1e-10)throw Error('You can sell at most '+fmt(max,12)+' units on this date.');
    }
    if(isAsset&&!/^[A-Z]{3,8}$/.test(ccy))throw Error('Enter the ticker’s quote currency (for example USD or CHF).');
    const ticketAmount=Number(amount.value),ticketFee=Number(fee.value);
    if(!Number.isFinite(ticketAmount)||ticketAmount<=0)throw Error('Enter a positive amount or unit price.');
    if(trade(k)&&(!Number.isFinite(n)||n<=0||!Number.isFinite(ticketFee)||ticketFee<0))throw Error('Enter positive units and a non-negative fee.');
    submitting=true;submit.disabled=true;
    try{
     let f=Number(fxRate.value);
     if(isAsset&&ccy!==book.base){
      if(!Number.isFinite(f)||f<=0){const x=await getFX();f=x?.rate;}
      if(!Number.isFinite(f)||f<=0){fxDetails.open=true;throw Error('Enter a positive conversion rate to '+book.base+'. Your transaction has not been saved.');}
     }
     if(!alive())return;
     if(kind.value!==k||date.value!==day||ticker()!==tick||(isAsset&&curr()!==ccy)||Number(qty.value)!==n||Number(amount.value)!==ticketAmount||Number(fee.value)!==ticketFee)throw Error('The form changed while fetching the rate. Review your entries and save again.');
     const e={id:old.id||formId(),kind:k,date:day,amount:ticketAmount,...(isAsset?{symbol:tick,quoteCurrency:ccy,fxRate:ccy===book.base?1:f,...(ccy!==book.base&&savedFX?.date?{fxDate:savedFX.date}:{}),...(ccy!==book.base&&savedFX?.source?{fxSource:savedFX.source}:{} )}:{}),...(trade(k)?{qty:n,fee:ticketFee}:{})};
     if(old.id&&!root.confirm('Save these changes to the recorded entry?'))return;
     await save({...book,entries:old.id?book.entries.map(x=>x.id===old.id?e:x):[...book.entries,e]},'Entry saved on this device.');
    }finally{submitting=false;submit.disabled=false;}
   });
   form.append(submit,btn('Cancel',()=>{edit=null;draw()}));return;
  }
  const symbols=[...new Set(book.entries.map(e=>e.symbol).filter(Boolean))].sort();if(!symbols.includes(assetFilter))assetFilter='';
  const filter=field(body,'Filter transactions by asset',select([['','All transactions (including cash)'],...symbols.map(s=>[s,s])],assetFilter));filter.onchange=()=>{assetFilter=filter.value;remove=null;draw()};
  if(assetFilter){body.append(el('h3',assetFilter+' transactions'));const h=calculate(book).holdings.find(h=>h.symbol===assetFilter);if(h)note('Average cost '+money(h.average)+' · '+h.source+' '+h.markDate+' · Last valuation per unit in '+book.base+' · '+money(h.price));}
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
  for(const e of book.entries.filter(e=>!assetFilter||e.symbol===assetFilter).reverse().sort((a,b)=>b.date.localeCompare(a.date))){const row=el('article');row.append(el('strong',e.date+' · '+e.kind+(e.symbol?' · '+e.symbol:'')),el('p',(trade(e.kind)?fmt(e.qty,8)+' × ':'')+fmt(e.amount,8)+' '+(e.quoteCurrency||e.currency||book.base)+(e.fee?' · Fee '+fmt(e.fee,8)+' '+(e.quoteCurrency||e.currency||book.base):'')));
   if(remove===e.id)row.append(el('p','Permanently delete this entry?'),btn('Confirm deletion',()=>save({...book,entries:book.entries.filter(x=>x.id!==e.id)},'Entry deleted.')),btn('Keep entry',()=>{remove=null;draw()}));
   else row.append(btn('Edit',()=>{edit=e;remove=null;draw()}),btn('Delete',()=>{remove=e.id;draw()}));body.append(row)}
 }
 load();draw();return {refresh(){edit=null;remove=null;load();draw()},dispose(){disposed=true;shell.remove()}};
}
root.TradeItPortfolio=Object.freeze({mount,calculate,decode,empty,backup,importPreview,csv,nativePosition,available,availableToSell:available});
})(typeof window==='undefined'?globalThis:window);
