// Read-only local exports and user-triggered workspace transfers. No data uploads.
(function(root){
'use strict';
const finite=Number.isFinite, unit=t=>new Date(t).toISOString(), id=x=>x?.id||'';
const K=['watchlist','drawings','settings'];
function txt(l){if(!Array.isArray(l?.symbols)||!l.symbols.length)throw Error('The active watchlist is empty.');return l.symbols.map(w=>{const s=id(w);if(!/^[A-Z0-9^][A-Z0-9.:_^!/=\-]{0,99}$/i.test(s))throw Error('Unsupported ticker in the list.');return s}).join('\n')+'\n'}
function csv(c){if(!Array.isArray(c?.bars)||!c.bars.length)throw Error('Open a native chart with candles first. Embedded charts do not expose price history.');
 const ref=c.referenceOnly===true||/reference rate|ECB/i.test(c.source||'');const field=v=>String(v).replace(/"/g,'""'),quote=v=>'"'+field(/^[=+@\-\t\r]/.test(String(v))?"'"+v:v)+'"';
 const rows=c.bars.map(b=>{if(!finite(b.timestamp)||![b.open,b.high,b.low,b.close].every(finite))throw Error('This chart has incomplete price bars.');return [unit(b.timestamp),quote(c.symbol),quote(c.interval),quote(c.source||'Source unavailable'),ref?'reference fixing':'OHLCV',...(ref?['','','',b.close,'']:[b.open,b.high,b.low,b.close,finite(b.volume)?b.volume:''])].join(',')});
 return 'Timestamp UTC,Symbol,Interval,Source,Observation,Open,High,Low,Close,Volume\r\n'+rows.join('\r\n')+'\r\n'}
function choose(doc,categories){const set=new Set(categories),files=Object.create(null);
 for(const [f,v]of Object.entries(doc.files||{})){const category=f==='watchlist.json'?'watchlist':/^drawings\//.test(f)?'drawings':['prefs.json','layout.json'].includes(f)?'settings':'';if(category&&set.has(category))files[f]=v}
 if(!Object.keys(files).length)throw Error('No saved files in the selected categories.');
 return {format:doc.format,version:doc.version,exportedAt:doc.exportedAt,files}}
function mount(host,hooks){host.replaceChildren();const doc=host.ownerDocument;
 const n=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;return e};
 const main=n('div');main.className='tr-research';host.append(main);
 const sect=(title,help)=>{const s=n('section');s.append(n('h3',title),n('p',help));main.append(s);return s};
 const btn=(p,t,fn)=>{const e=n('button',t);e.type='button';e.onclick=fn;p.append(e);return e};
 const group=p=>{const e=n('div');e.className='tr-fields';p.append(e);return e};
 const alert=n('p');alert.setAttribute('role','status');const say=t=>{alert.textContent=t;hooks.announce?.(t)};
 const labels=(p,title,e)=>{const l=n('label',title);l.append(e);p.append(l);return e};
 const file=sect('Export data','Save ticker IDs or native chart bars. During replay, only revealed candles are exported. FX reference rates export as close only; missing volume is blank.');
 const name=x=>String(x||'TradeIt').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,72);
 function download(filename,payload,type){const u=URL.createObjectURL(new Blob([payload],{type}));const a=n('a');a.href=u;a.download=filename;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);say('Download prepared: '+filename)}
 const safe=fn=>async()=>{try{await fn()}catch(e){say(e?.message||'Action unavailable.')}};
 const exp=group(file);btn(exp,'Watchlist TXT',safe(()=>{const w=hooks.watchlist();download(name(w.name)+'.txt',txt(w),'text/plain')}));btn(exp,'Chart OHLCV CSV',safe(()=>{const c=hooks.chart();download(name(c?.symbol)+'-'+name(c?.interval)+(c?.replaying?'-replay':'')+'.csv',csv(c),'text/csv')}));
 const xfer=sect('Transfer between devices','Choose what to carry. Download a local file, send it yourself using a trusted channel, then open it here on your other device. No cloud sync or automatic upload. This file is not encrypted. It excludes Portfolio, alerts, named layouts, custom studies, API keys and unsaved drafts.');
 const picks=group(xfer),checks=K.map((k,i)=>{const t=n('input');t.type='checkbox';t.checked=i===0;labels(picks,['All saved watchlists','Drawings & notes','Preferences & layout'][i],t);return t});
 const cat=()=>K.filter((k,i)=>checks[i].checked);const xacts=group(xfer);
 btn(xacts,'Save selected categories',safe(async()=>{if(!hooks.backup)throw Error('Backup is unavailable.');const b=choose(await hooks.backup(),cat());download('TradeIt-transfer.json',root.TradeItWorkspaceRestore.encode(b),'application/json')}));
 const picker=n('input');picker.type='file';picker.accept='.json,application/json';picker.hidden=true;xfer.append(picker);btn(xacts,'Preview local file…',()=>{picker.value='';picker.click()});
 picker.onchange=safe(async()=>{const f=picker.files?.[0];if(!f)return;if(!hooks.previewTransfer||!root.TradeItWorkspaceRestore)throw Error('Workspace restore unavailable.');if(f.size>root.TradeItWorkspaceRestore.MAX_BYTES)throw Error(root.TradeItWorkspaceRestore.tooLarge);
 const b=choose(root.TradeItWorkspaceRestore.parse(await f.text()),cat());await hooks.previewTransfer(b,'Selected categories from transfer')});
 main.append(alert);return ()=>main.remove()
}
root.TradeItResearchTools=Object.freeze({mount,txt,csv,choose});
})(window);
