// Read-only local screening and user-triggered file transfers. No analytics,
// network upload, persistence, timers or provider call on mount/local scan.
(function(root){
'use strict';
const finite=Number.isFinite, unit=t=>new Date(t).toISOString(), id=x=>x?.id||'', MAX=12;
const K=['watchlist','drawings','settings'];
function txt(l){if(!Array.isArray(l?.symbols)||!l.symbols.length)throw Error('The active watchlist is empty.');return l.symbols.map(w=>{const s=id(w);if(!/^[A-Z0-9^][A-Z0-9.:_^!/=\-]{0,99}$/i.test(s))throw Error('Unsupported ticker in the list.');return s}).join('\n')+'\n'}
function csv(c){if(!Array.isArray(c?.bars)||!c.bars.length)throw Error('Open a native chart with candles first. Embedded charts do not expose price history.');
 const ref=c.referenceOnly===true||/reference rate|ECB/i.test(c.source||'');const field=v=>String(v).replace(/"/g,'""'),quote=v=>'"'+field(/^[=+@\-\t\r]/.test(String(v))?"'"+v:v)+'"';
 const rows=c.bars.map(b=>{if(!finite(b.timestamp)||![b.open,b.high,b.low,b.close].every(finite))throw Error('This chart has incomplete price bars.');return [unit(b.timestamp),quote(c.symbol),quote(c.interval),quote(c.source||'Source unavailable'),ref?'reference fixing':'OHLCV',...(ref?['','','',b.close,'']:[b.open,b.high,b.low,b.close,finite(b.volume)?b.volume:''])].join(',')});
 return 'Timestamp UTC,Symbol,Interval,Source,Observation,Open,High,Low,Close,Volume\r\n'+rows.join('\r\n')+'\r\n'}
function trend(bars){if(!Array.isArray(bars)||bars.length<20)return null;const last=bars.slice(-20);if(last.some((b,i)=>!finite(b.close)||!finite(b.timestamp)||(i&&b.timestamp<=last[i-1].timestamp)))return null;
 const avg=last.reduce((s,b)=>s+b.close,0)/20;return {close:last[19].close,avg,above:last[19].close>avg,t:last[19].timestamp}}
function choose(doc,categories){const set=new Set(categories),files=Object.create(null);
 for(const [f,v]of Object.entries(doc.files||{})){const category=f==='watchlist.json'?'watchlist':/^drawings\//.test(f)?'drawings':['prefs.json','layout.json'].includes(f)?'settings':'';if(category&&set.has(category))files[f]=v}
 if(!Object.keys(files).length)throw Error('No saved files in the selected categories.');
 return {format:doc.format,version:doc.version,exportedAt:doc.exportedAt,files}}
function scan(w,history,criteria={}){return w.symbols.map(row=>{const q=w.quotes?.[id(row)],h=history.get(id(row)),p=finite(q?.p)?q.p:null,change=finite(q?.chg)?q.chg*100:null;let absent=false,miss=false;
 for(const [f,val,op]of [['min',p,(v,n)=>v>=n],['chg',change,(v,n)=>v>=n]])if(finite(criteria[f])){if(val===null)absent=true;else if(!op(val,criteria[f]))miss=true}
 if(criteria.technical&&criteria.technical!=='any'){if(!h?.trend)absent=true;else if(criteria.technical==='above'?!h.trend.above:h.trend.close>=h.trend.avg)miss=true}
 const state=miss?'No match':absent||(!finite(criteria.min)&&!finite(criteria.chg)&&(!criteria.technical||criteria.technical==='any')&&p===null&&change===null&&!h?.trend)?'Missing data':'Match';
 return {row,p,change,q,h,state}})}
function mount(host,hooks){host.replaceChildren();let latest=null,epoch=0,history=new Map(),results=[],busy=false;const doc=host.ownerDocument;
 const n=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;return e};
 const main=n('div');main.className='tr-research';host.append(main);
 const sect=(title,help)=>{const s=n('section');s.append(n('h3',title),n('p',help));main.append(s);return s};
 const btn=(p,t,fn)=>{const e=n('button',t);e.type='button';e.onclick=fn;p.append(e);return e};
 const group=p=>{const e=n('div');e.className='tr-fields';p.append(e);return e};
 const alert=n('p');alert.setAttribute('role','status');const say=t=>{alert.textContent=t;hooks.announce?.(t)};
 const labels=(p,title,e)=>{const l=n('label',title);l.append(e);p.append(l);return e};
 const field=(p,title)=>{const e=n('input');e.type='number';e.step='any';e.placeholder='Any';return labels(p,title,e)};
 const sel=(p,title,options)=>{const e=n('select');for(const [v,t]of options){const o=n('option',t);o.value=v;e.append(o)}return labels(p,title,e)};
 if(hooks.surface!=='transfer'){
 const screen=sect('Watchlist screener','Filter prices in each ticker’s quote currency, daily percentage changes and the latest daily close versus its 20-session simple average. Missing quotes are never treated as zero.');
 const filter=n('details');filter.className='tr-screener-filters';filter.append(n('summary','Filters'));screen.append(filter);
 const fields=group(filter),min=field(fields,'Minimum price'),chg=field(fields,'Minimum change (%)'),tech=sel(fields,'Daily close vs SMA20',[['any','Any'],['above','Above'],['below','Below']]),mode=sel(fields,'Show',[['match','Matches & missing'],['all','All results']]);
 const actions=group(screen),summary=n('p'),rows=n('ul');rows.className='tr-results';screen.append(summary,rows);
 const num=e=>e.value===''?null:Number(e.value);let more=30;
 function paint(){if(!latest)return;results=scan(latest,history,{min:num(min),chg:num(chg),technical:tech.value});rows.replaceChildren();const display=results.filter(r=>mode.value==='all'||r.state!=='No match');
 summary.textContent=latest.name+' · '+results.filter(r=>r.state==='Match').length+' matches · '+results.filter(r=>r.state==='Missing data').length+' missing · '+results.length+' tickers. Screen uses cached observations, not guaranteed live prices.';
 for(const r of display.slice(0,more)){const li=n('li'),open=btn(li,id(r.row),()=>hooks.openSymbol?.(id(r.row),r.row.name,r.row.cls));open.setAttribute('aria-label','Open '+id(r.row));li.append(n('strong',r.state));
 const t=r.q?.t>0?new Date(r.q.t*(r.q.t<1e12?1000:1)).toLocaleDateString():'date unknown';
 li.append(n('small',(r.p===null?'Price unavailable':r.p.toLocaleString(undefined,{maximumFractionDigits:8}))+' · '+(r.change===null?'Change unavailable':r.change.toFixed(2)+'%')+' · '+(r.q?.source||'Watchlist quote cache')+' · '+t));
 if(r.h)li.append(n('small',r.h.trend?'SMA20 '+r.h.trend.avg.toLocaleString(undefined,{maximumFractionDigits:6})+' · '+r.h.source+' · '+unit(r.h.trend.t).slice(0,10):r.h.reason));rows.append(li)}
 if(display.length>more)btn(rows,'Show 30 more',()=>{more+=30;paint()});
 }
 function local(){epoch++;busy=false;fetchBtn.disabled=false;history=new Map();latest=hooks.watchlist();more=30;const chart=hooks.chart();if(chart?.interval==='1d'&&chart.symbol)history.set(chart.symbol,{trend:trend(chart.bars),source:chart.source||'Native daily chart',reason:'Daily chart has fewer than 20 usable observations.'});paint()}
 btn(actions,'Scan cached data',local);const fetchBtn=btn(actions,'Fetch daily history (up to 12)',async()=>{if(busy)return;if(!latest)local();const turn=++epoch;busy=true;fetchBtn.disabled=true;const items=latest.symbols.filter(x=>!history.get(id(x))?.trend).slice(0,MAX);let cursor=0;
 const worker=async()=>{while(turn===epoch&&cursor<items.length&&host.contains(main)&&main.isConnected&&(!host.closest?.('dialog')||host.closest('dialog').open)){const w=items[cursor++];try{const data=await hooks.candles(id(w),w.cls,'1d');if(turn!==epoch)return;const src=data?.meta?.source||'Native daily history';history.set(id(w),{trend:trend(data?.bars),source:src,reason:'Fewer than 20 usable daily observations · '+src})}catch{if(turn===epoch)history.set(id(w),{reason:'Daily history unavailable.'})}}};
 try{await Promise.all([worker(),worker()]);if(turn===epoch){paint();say('Daily-history scan finished for '+cursor+' selected watchlist tickers.')}}finally{if(turn===epoch){busy=false;fetchBtn.disabled=false}}});
 screen.insertBefore(n('p','Scan cached data stays on this device. Fetch daily history sends up to 12 ticker symbols to the configured market providers, two at a time. No sample prices are substituted.'),summary);
 for(const e of [min,chg,tech,mode])e.oninput=e.onchange=()=>paint();
 local();
 }
 if(hooks.surface!=='screen'){
 const file=sect('Export data','Save ticker IDs from the active watchlist or the bars currently loaded on the native chart. FX reference observations export as close only; missing volume is blank.');
 const name=x=>String(x||'TradeIt').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,72);
 function download(filename,payload,type){const u=URL.createObjectURL(new Blob([payload],{type}));const a=n('a');a.href=u;a.download=filename;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);say('Download prepared: '+filename)}
 const safe=fn=>async()=>{try{await fn()}catch(e){say(e?.message||'Action unavailable.')}};
 const exp=group(file);btn(exp,'Watchlist TXT',safe(()=>{const w=hooks.watchlist();download(name(w.name)+'.txt',txt(w),'text/plain')}));btn(exp,'Chart OHLCV CSV',safe(()=>{const c=hooks.chart();download(name(c?.symbol)+'-'+name(c?.interval)+'.csv',csv(c),'text/csv')}));
 const xfer=sect('Transfer between devices','Choose what to carry. Download a local file, send it yourself using a trusted channel, then open it here on your other device. No cloud sync or automatic upload. API keys and unsaved drafts are excluded. Workspace files are not encrypted.');
 const picks=group(xfer),checks=K.map((k,i)=>{const t=n('input');t.type='checkbox';t.checked=i===0;labels(picks,['All saved watchlists','Drawings & notes','Preferences & layout'][i],t);return t});
 const cat=()=>K.filter((k,i)=>checks[i].checked);const xacts=group(xfer);
 btn(xacts,'Save selected categories',safe(async()=>{if(!hooks.backup)throw Error('Backup is unavailable.');const b=choose(await hooks.backup(),cat());download('TradeIt-transfer.json',JSON.stringify(b,null,2),'application/json')}));
 const picker=n('input');picker.type='file';picker.accept='.json,application/json';picker.hidden=true;xfer.append(picker);btn(xacts,'Preview local file…',()=>{picker.value='';picker.click()});
 picker.onchange=safe(async()=>{const f=picker.files?.[0];if(!f)return;if(f.size>8*1024*1024)throw Error('Maximum file size is 8 MiB.');if(!hooks.previewTransfer||!root.TradeItWorkspaceRestore)throw Error('Workspace restore unavailable.');
 const b=choose(root.TradeItWorkspaceRestore.parse(await f.text()),cat());await hooks.previewTransfer(b,'Selected categories from transfer')});
 }
 main.append(alert);return ()=>{epoch++;main.remove()}
}
root.TradeItResearchTools=Object.freeze({mount,txt,csv,trend,scan,choose});
})(window);
