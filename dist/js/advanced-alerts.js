// Local Research alerts. Deliberately no network or push-subscription access here;
// the provider is the same free candle source as the chart, injected by the shell.
(function(root){'use strict';
const KEY='tradeit.alerts.rules.v1', OS='tradeit.alerts.foreground.v1', DAY=86400000, MAX=24;
const intervals={'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':DAY,'1w':7*DAY,'1wk':7*DAY,'1M':31*DAY,'1mo':31*DAY};
const number=x=>typeof x==='number'&&Number.isFinite(x),clean=s=>typeof s==='string'&&/^[A-Z0-9^][A-Z0-9_:./=!^-]{0,63}$/.test(s);
const labels={price:'Price',sma:'Price vs SMA',rsi:'RSI (Wilder)',line:'Price vs trendline'};
function valid(c){if(!c||!Object.hasOwn(labels,c.type)||!['above','below'].includes(c.dir))return false;
 if(c.type==='price')return number(c.value)&&c.value>0;
 if(c.type==='line')return Array.isArray(c.points)&&c.points.length===2&&c.points.every(p=>number(p.timestamp)&&p.timestamp>0&&number(p.value)&&p.value>0)&&c.points[1].timestamp>c.points[0].timestamp;
 return Number.isInteger(c.period)&&c.period>=2&&c.period<=100&&(c.type==='sma'||(number(c.value)&&c.value>=0&&c.value<=100));}
function validRule(r){return r&&typeof r.id==='string'&&r.id.length<80&&clean(r.symbol)&&['stock','forex','crypto','index','etf'].includes(r.cls)&&Object.hasOwn(intervals,r.interval)&&['once','repeat'].includes(r.mode)&&['all','any'].includes(r.combine)&&Array.isArray(r.conditions)&&r.conditions.length>0&&r.conditions.length<=3&&r.conditions.every(valid)&&number(r.expires);}
function observation(r,bars,now){
 if(!Array.isArray(bars)||!bars.length)return {issue:'No dated bars available.'};const a=bars.slice(-500),last=a.at(-1);
 if(!a.every((b,i)=>b&&number(b.timestamp)&&b.timestamp>=1e12&&number(b.close)&&b.close>0&&(!i||b.timestamp>a[i-1].timestamp)))return {issue:'Undated, unordered or invalid bars ignored.'};
 const age=now-last.timestamp,period=intervals[r.interval],limit=period>=DAY?(period===DAY?36*3600000:period+DAY):Math.max(900000,period+Math.min(period*.25,1800000));
 if(age<0||age>limit)return {issue:'Future or stale observation ignored.',t:last.timestamp};
 // Use the latest observed bar; it may be developing. Do not infer an intrabar crossing between polls.
 const meets=c=>{let x=last.close,y=c.value;
  if(c.type==='sma'){if(a.length<c.period)return null;y=a.slice(-c.period).reduce((s,b)=>s+b.close,0)/c.period;}
  if(c.type==='line'){const [p,q]=c.points;y=p.value+(q.value-p.value)*(last.timestamp-p.timestamp)/(q.timestamp-p.timestamp);if(last.timestamp<p.timestamp||!number(y))return null;}
  if(c.type==='rsi'){if(a.length<=c.period)return null;let g=0,l=0;for(let i=1;i<a.length;i++){const d=a[i].close-a[i-1].close,G=Math.max(0,d),L=Math.max(0,-d);
   if(i<=c.period){g+=G/c.period;l+=L/c.period;}else{g=(g*(c.period-1)+G)/c.period;l=(l*(c.period-1)+L)/c.period;}}x=l===0?(g?100:50):100-100/(1+g/l);}
  return c.dir==='above'?x>=y:x<=y;};
 // A known OR hit is sufficient even while another indicator warms up.
 // An unresolved rule must not re-arm a previously met condition.
 const vals=r.conditions.map(meets),any=r.combine==='any';
 if(vals.includes(null)&&!(any&&vals.includes(true)))return {issue:'Waiting for enough indicator/anchor history.',t:last.timestamp};
 return {met:any?vals.some(Boolean):vals.every(Boolean),t:last.timestamp,price:last.close};}
const describe=c=>labels[c.type]+' '+(c.type==='sma'||c.type==='rsi'?'('+c.period+') ':'')+c.dir+(c.type==='price'||c.type==='rsi'?' '+c.value:'');
function create({storage,clock=Date.now,fetchBars,signal,visible=()=>true}){
 const all=()=>{let s=storage.getItem(KEY);if(!s)return [];let rows=JSON.parse(s);if(!Array.isArray(rows)||rows.some(r=>!validRule(r)))throw Error('Alert storage is unreadable; nothing was overwritten.');return rows;};const write=rows=>storage.setItem(KEY,JSON.stringify(rows));
 const history=new Map(),schedule=new Map();let busy=false,cursor=0;
 function add(r){const rows=all();if(rows.length>=MAX)throw Error('Remove an older rule first (24 maximum).');const now=clock(),n={...r,id:root.crypto?.randomUUID?.()||now.toString(36)+Math.random().toString(36).slice(2),enabled:true,expires:now+DAY*Math.max(1,Math.min(30,Number(r.days)||7)),lastMet:false,lastBar:0,lastFire:0};if(!validRule(n))throw Error('Check the symbol, interval and condition values.');write([...rows,n]);return n;}
 function remove(id){write(all().filter(r=>r.id!==id));history.delete(id);}
 const armed=()=>all().filter(r=>r.enabled&&r.expires>clock());
 // Group rules sharing a feed. Space intraday checks by at least 30s,
 // daily+ checks by 15 min, and back off failed free feeds for up to an hour.
 // Manual evaluation remains deterministic for callers supplying their own data.
 const group=r=>JSON.stringify([r.symbol,r.cls,r.interval]);
 function dueIn(){
   const now=clock(),groups=new Set(armed().map(group));
   for(const key of schedule.keys())if(!groups.has(key))schedule.delete(key);
   return Math.max(0,Math.min(...[...groups].map(key=>(schedule.get(key)?.due||0)-now)));
 }
 async function tick({scheduled=false}={}){
  if(busy||!visible())return;busy=true;
  try{
   const active=armed(),groups=[...new Set(active.map(group))];if(!groups.length)return;
   const start=cursor%groups.length,now=clock();
   const key=[...groups.slice(start),...groups.slice(0,start)].find(k=>!scheduled||(schedule.get(k)?.due||0)<=now);
   if(!key)return;
   cursor=groups.indexOf(key)+1;
   const [symbol,cls,interval]=JSON.parse(key),initial=new Set(active.filter(r=>group(r)===key).map(r=>r.id));
   const cadence=Math.min(900000,Math.max(30000,intervals[interval]/30));
   let resp;
   try{
     resp=await fetchBars(symbol,cls,interval);
     if(!resp?.bars?.length)throw Error('Missing bars');
     if(scheduled)schedule.set(key,{due:clock()+cadence,failures:0});
   }catch{
     const failures=Math.min(7,(schedule.get(key)?.failures||0)+1);
     const delay=Math.min(3600000,cadence*2**failures);
     if(scheduled)schedule.set(key,{due:clock()+delay,failures});
     for(const id of initial)history.set(id,{at:clock(),issue:'Free feed unavailable; no evaluation.'+(scheduled?' Retry in about '+Math.ceil(delay/60000)+' min.':'')});
     return;
   }
   if(!visible())return;
   const rows=all(),fires=[];let changed=false;
   for(const r of rows){if(!initial.has(r.id)||!r.enabled||r.expires<=clock())continue;
    const o=observation(r,resp?.bars,clock());history.set(r.id,{...o,at:clock()});if(o.issue||r.lastBar>o.t)continue;
    const fire=o.met&&!r.lastMet&&r.lastFireBar!==o.t;if(fire){r.lastFire=clock();r.lastFireBar=o.t;if(r.mode==='once')r.enabled=false;fires.push([r,o]);}
    if(r.lastMet!==o.met||r.lastBar!==o.t||fire){r.lastMet=o.met;r.lastBar=o.t;changed=true;}
   }
   if(changed)write(rows);for(const [r,o] of fires)signal(r,o);
  }finally{busy=false;}}
 return {all,add,remove,armed,tick,history,dueIn};}
let engine,hooks,host,timer=null,active=false,paintList=null;const doc=()=>root.document;
function report(s){hooks?.announce?.(s);}
function pulse(r,o){const m=r.symbol+' alert met at '+o.price+' · observation '+new Date(o.t).toLocaleString();report(m);
 if(root.localStorage.getItem(OS)==='yes'&&root.Notification?.permission==='granted'&&!doc().hidden){
  const opt={body:m,tag:'tradeit-rule-'+r.id};if(root.navigator?.serviceWorker)root.navigator.serviceWorker.getRegistration().then(reg=>reg?.showNotification('TradeIt · '+r.symbol,opt)).catch(()=>{});
  else try{new root.Notification('TradeIt · '+r.symbol,opt);}catch{} }}
function kick(delay=0){
 if(timer!==null)root.clearTimeout(timer);timer=null;
 if(!engine||active||doc().hidden)return;
 try{delay=Math.max(delay,engine.dueIn());}catch{return;}
 if(!Number.isFinite(delay))return;
 timer=root.setTimeout(async()=>{
   timer=null;active=true;
   try{await engine.tick({scheduled:true});}
   catch{report('Alert state could not be saved or read; no new notification sent.');}
   finally{active=false;paintList?.();kick(15000);}
 },delay);
}
function start(h){hooks=h;if(engine)return;
 engine=create({storage:root.localStorage,fetchBars:(sym,cls,tf)=>hooks.candles(sym,cls,tf,{keylessOnly:true}),signal:pulse,visible:()=>!doc().hidden});
 doc().addEventListener('visibilitychange',()=>kick());root.addEventListener('storage',e=>{if(e.key===KEY){paintList?.();kick();}});kick();}
function mount(el,h){
 start(h);host=el;host.replaceChildren();const d=doc(),mk=(tag,txt,parent=host)=>{const n=d.createElement(tag);if(txt!=null)n.textContent=txt;parent.append(n);return n;};
 const chart=hooks.chart()||{},symbol=String(chart.symbol||'').toUpperCase(),cls=String(chart.class||'stock').toLowerCase(),interval=chart.interval||'1d';
 const manager=root.TradeItWatchlistAlerts?.mountManager?.(host);
 if(chart.replaying)mk('p','Alerts monitor current observations, not the replay. Return to latest to arm a new rule.');
 mk('h3','Technical rules');mk('p','Use free, dated bars for '+(symbol||'the selected chart')+' · '+interval+'. Rules are independent of watchlists and run only while this tab is visible. They never use your API key. Intraday checks start at 30 seconds; daily or longer, at 15 minutes. Bars may be delayed or still forming.');
 const form=mk('form'),conditions=mk('div',null,form),controls=[],sel=(node,items)=>{const x=mk('select',null,node);for(const [v,n] of items){const o=mk('option',n,x);o.value=v;}return x;};
 form.className='advanced-alert-form';
 function field(node,title){const l=mk('label',title+' ',node);l.style.display='block';return l;}
 function btn(node,text,fn){const b=mk('button',text,node);b.type='button';b.onclick=fn;return b;}
 function num(node,title,val,step='any'){const x=mk('input',null,field(node,title));x.type='number';x.step=step;x.value=String(val);return x;}
 const lines=(chart.trendlines||[]).filter(l=>valid({type:'line',dir:'above',points:l.points})).slice(0,40);
 function condition(){const row=mk('fieldset',null,conditions),leg=mk('legend','Condition',row),type=sel(field(row,'Measure'),Object.entries(labels)),dir=sel(field(row,'Compare'),[['above','at or above'],['below','at or below']]),args=mk('div',null,row);
  let parse;const set=()=>{args.replaceChildren();const ty=type.value;
   if(ty==='price'){const v=num(args,'Price',chart.bars?.at(-1)?.close??'');parse=()=>({value:v.value.trim()?Number(v.value):NaN});}
   if(ty==='sma'||ty==='rsi'){const n=num(args,'Period (2–100 bars)',ty==='rsi'?14:20,'1');const target=ty==='rsi'?num(args,'RSI threshold (0–100)',70):null;parse=()=>({period:Number(n.value),...(target?{value:target.value.trim()?Number(target.value):NaN}:{})});}
   if(ty==='line'){
    const choice=sel(field(args,'Line'),[['manual','Enter two dated anchors'],...lines.map((l,i)=>[String(i),l.name||('Chart line '+(i+1))])]),anchors=mk('div',null,args);
    const controls=[0,1].map((i)=>{const x=mk('input',null,field(anchors,'Anchor '+(i+1)+' local time'));x.type='datetime-local';const b=chart.bars?.at(i===0?-5:-1);
     if(b?.timestamp){const local=new Date(b.timestamp);x.value=new Date(+local-local.getTimezoneOffset()*60000).toISOString().slice(0,16);}const y=num(anchors,'Anchor '+(i+1)+' price',b?.close??'');return [x,y];});
    choice.onchange=()=>{anchors.hidden=choice.value!=='manual';};parse=()=>({points:choice.value==='manual'?controls.map(([x,y])=>({timestamp:new Date(x.value).getTime(),value:Number(y.value)})):lines[Number(choice.value)].points.map(p=>({timestamp:p.timestamp,value:p.value}))});
    mk('small','The line is extended after the second anchor; saved rules keep these anchors if the drawing changes.',args);
   }
  };type.onchange=set;set();const item={row,read:()=>({type:type.value,dir:dir.value,...parse()})};controls.push(item);
  if(controls.length>1)btn(row,'Remove condition',()=>{row.remove();controls.splice(controls.indexOf(item),1);addBtn.disabled=false;});addBtn.disabled=controls.length>=3;
 }
 const addBtn=btn(form,'Add condition',condition);condition();
 const logic=sel(field(form,'Trigger when'),[['all','All conditions match'],['any','Any condition matches']]),mode=sel(field(form,'Frequency'),[['once','Once'],['repeat','Repeat on re-entry']]);
 mk('small','Repeat rearms after the rule becomes false. At most one notification per bar.',form);
 const days=num(form,'Expires after (1–30 days)',7,'1');days.min=1;days.max=30;const submit=mk('button','Arm on this device',form);submit.type='submit';const msg=mk('p','',form);msg.setAttribute('role','status');
 if(chart.replaying){form.hidden=true;submit.disabled=true;}
 form.onsubmit=e=>{e.preventDefault();if(chart.replaying)return;try{if(!Number.isInteger(+days.value)||+days.value<1||+days.value>30)throw Error('Choose 1–30 days.');
  engine.add({symbol,cls,interval,mode:mode.value,combine:logic.value,conditions:controls.map(x=>x.read()),days:+days.value});
  msg.textContent='Rule armed on this device.';paintList();kick();}catch(err){msg.textContent=err.message||'Could not save the rule.';}};
 const opts=mk('details'),summary=mk('summary','Notification options',opts),os=btn(opts,'',async()=>{try{if(root.localStorage.getItem(OS)==='yes'){root.localStorage.removeItem(OS);msg.textContent='Device notifications off.';}
  else{if(!root.Notification||await root.Notification.requestPermission()!=='granted')throw Error('Device notifications unavailable or permission not granted. In-app alerts still work.');root.localStorage.setItem(OS,'yes');msg.textContent='Device notifications enabled while this app is visible.';}osLabel();}catch(err){msg.textContent=err.message;}});
 function osLabel(){os.textContent=root.localStorage.getItem(OS)==='yes'?'Turn off device notifications':'Allow device notifications while app is visible';}osLabel();
 mk('p','Closed-app Web Push is not configured for this Site. No rules, subscriptions, API keys or watchlists are uploaded. Deleting a rule stops its checks.',opts);
 mk('h4','Saved on this device');const list=mk('div');paintList=()=>{if(!list.isConnected)return;list.replaceChildren();let rows;try{rows=engine.all();}catch(e){mk('p',e.message,list);return;}if(!rows.length){mk('p','No advanced rules yet.',list);return;}
  for(const r of rows){const card=mk('article',null,list),hist=engine.history.get(r.id);mk('strong',r.symbol+' · '+r.interval+' · '+(r.expires<=Date.now()?'Expired':r.enabled?'Armed':'Fired'),card);
   mk('p',r.conditions.map(describe).join(r.combine==='all'?' AND ':' OR ')+' · '+(r.mode==='once'?'Once':'Repeats on re-entry'),card);
   mk('small','Expires '+new Date(r.expires).toLocaleDateString()+(r.lastFire?' · Last fired '+new Date(r.lastFire).toLocaleString():'')+(hist?' · Checked '+new Date(hist.at).toLocaleTimeString()+(hist.t?' · Bar '+new Date(hist.t).toLocaleString():'')+' · '+(hist.issue||(hist.met?'Matched':'Not matched')):' · Not checked this session'),card);
   const del=btn(card,'Delete rule',()=>{try{engine.remove(r.id);paintList();kick();}catch{msg.textContent='Could not delete rule from this device.';}});
   del.setAttribute('aria-label','Delete rule for '+r.symbol+' · '+r.interval+' · '+r.conditions.map(describe).join(r.combine==='all'?' AND ':' OR '));}
 };paintList();
 return ()=>{manager?.dispose();paintList=null;host=null;};
}
root.TradeItAdvancedAlerts=Object.freeze({start,mount,create,observation,validRule});
})(typeof window!=='undefined'?window:globalThis);
