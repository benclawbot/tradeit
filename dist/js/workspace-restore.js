// Restore only TradeIt's portable, credential-free workspace format.
(function(root){
'use strict';
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),keys=(x,ok)=>obj(x)&&Object.keys(x).every(k=>ok.includes(k)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),str=(s,n)=>typeof s==='string'&&s.length<=n,fail=msg=>{throw Error(msg||'Invalid TradeIt backup.')};
const symbol=s=>str(s,100)&&/^[a-z\d^][a-z\d^=!:./_-]*$/i.test(s),safeId=s=>str(s,180)&&/^[a-z\d.:_*^!=/-]+$/i.test(s),frame=s=>/^([1-9]\d{0,3}(s|m|h|d|w|wk|mo|M)|\*)$/.test(s);
const forbidden=/api.?key|access.?key|private.?key|secret|token|password|passwd|authorization|credential|cookie|bearer|alpha.?vantage.?key/i;
function checkTree(x,depth=0){if(depth>20)fail('Backup nesting exceeds the limit.');if(Array.isArray(x)){if(x.length>20000)fail();x.forEach(v=>checkTree(v,depth+1))}else if(obj(x)){for(const [k,v]of Object.entries(x)){if(forbidden.test(k)||['__proto__','constructor','prototype'].includes(k))fail('Credentials and unsafe keys are not allowed in backups.');checkTree(v,depth+1)}}else if(typeof x==='number'&&!Number.isFinite(x))fail()}
const cfg=x=>x===null||typeof x==='boolean'||typeof x==='number'||(str(x,120)&&/^[\w\s.,#()%-]*$/.test(x)&&!/(?:url|expression)\s*\(/i.test(x))||(Array.isArray(x)&&x.every(cfg))||(obj(x)&&Object.entries(x).every(([k,v])=>/^[A-Za-z0-9_.-]{1,70}$/.test(k)&&cfg(v)));
function ticker(t){return keys(t,['id','name','cls'])&&symbol(t.id)&&(!('name'in t)||str(t.name,240))&&(!('cls'in t)||/^[a-zA-Z0-9_-]{1,30}$/.test(t.cls))}
function watch(v){if(!keys(v,['symbols','lists','listNames','grouping','active','updated']))return false;
 const lists=v.lists??(v.symbols?[v.symbols]:null);if(!Array.isArray(lists)||lists.length<1||lists.length>120||!lists.every(l=>Array.isArray(l)&&l.length<=5000&&l.every(ticker)))return false;
 if(v.symbols&&(!Array.isArray(v.symbols)||!v.symbols.every(ticker)))return false;
 if(v.active!==undefined&&(!Number.isInteger(v.active)||v.active<0||v.active>=lists.length))return false;
 if(v.listNames&&(!Array.isArray(v.listNames)||v.listNames.length!==lists.length||!v.listNames.every(n=>str(n,200)&&n.trim())))return false;
 return !v.grouping||(Array.isArray(v.grouping)&&v.grouping.length===lists.length&&v.grouping.every(g=>keys(g,['sections','flags','byTicker'])&&Array.isArray(g.sections)&&g.sections.length<=60&&g.sections.every(s=>keys(s,['id','name'])&&safeId(s.id)&&str(s.name,100))&&['byTicker','flags'].every(k=>!g[k]||(obj(g[k])&&Object.entries(g[k]).every(([id,val])=>symbol(id)&&safeId(val))))))}
const names=new Set('segment straightLine verticalStraightLine horizontalStraightLine rayLine priceRange priceLine rect parallelStraightLine priceChannelLine fibonacciLine tradeitRiskReward volumeProfile'.split(' '));
function drawing(d){return keys(d,['id','groupId','name','points','styles','extendData','lock','visible'])&&safeId(d.id)&&names.has(d.name)&&Array.isArray(d.points)&&d.points.length<=16&&d.points.every(p=>keys(p,['timestamp','value'])&&Number.isFinite(p.timestamp)&&Number.isFinite(p.value))&&(!d.styles||cfg(d.styles))&&(!d.extendData||cfg(d.extendData))&&(!d.groupId||safeId(d.groupId))}
const list=x=>Array.isArray(x)&&x.length<=10000&&x.every(drawing);
function validate(k,v){if(k==='watchlist.json')return watch(v);if(k==='prefs.json')return keys(v,['params','toolColors','palette','drawStyle'])&&cfg(v);
 if(k==='layout.json')return keys(v,['panes','auto','view','sameSym'])&&Array.isArray(v.panes)&&v.panes.length>=1&&v.panes.length<=2&&v.panes.every(p=>keys(p,['sym','cls','interval','scale','dtype','indicators','params','styles'])&&(p.sym==null||symbol(p.sym))&&(!p.interval||frame(p.interval))&&(!p.styles||cfg(p.styles))&&(!p.params||cfg(p.params))&&(!p.indicators||(Array.isArray(p.indicators)&&p.indicators.every(s=>safeId(s))))&&['cls','scale','dtype'].every(k=>!p[k]||safeId(p[k])))&&['auto','sameSym'].every(k=>v[k]===undefined||typeof v[k]==='boolean')&&(v.view===undefined||[1,2,'1','2'].includes(v.view));
 const m=/^drawings\/([a-z\d^=!:._-]{1,100})\.json$/i.exec(k);if(!m)return false;
 if(Array.isArray(v))return m[1].includes('__')&&list(v);
 return keys(v,['symbol','notes','tf'])&&v.symbol===m[1]&&(!v.notes||str(v.notes,100000))&&obj(v.tf)&&Object.entries(v.tf).every(([k,a])=>frame(k)&&list(a))}
function parse(text){if(typeof text!=='string'||new TextEncoder().encode(text).length>8*1024*1024)fail('Maximum backup size is 8 MiB.');let b;try{b=JSON.parse(text)}catch{fail('Choose a valid TradeIt backup JSON file.')}
 if(!keys(b,['format','version','exportedAt','files','unsavedDrafts'])||b.format!=='tradeit.workspace.backup'||b.version!==1||!obj(b.files)||(b.unsavedDrafts!==undefined&&!obj(b.unsavedDrafts)))fail('Unsupported TradeIt backup format or version.');
 checkTree(b);
 for(const group of [b.files,b.unsavedDrafts||{}]){if(Object.keys(group).length>1000)fail('Too many workspace files.');for(const [f,v] of Object.entries(group))if(!validate(f,v))fail('Invalid or unsupported workspace file: '+f.slice(0,120))}
 return b}
function missing(a,b){if(!obj(a)||!obj(b))return a;const out={...a};for(const [k,v] of Object.entries(b))out[k]=Object.hasOwn(a,k)?missing(a[k],v):v;return out}
function mergeDraw(a,b){const seen=new Set(a.map(x=>x.id));return [...a,...b.filter(d=>!seen.has(d.id)&&(seen.add(d.id),true))]}
function plan(b,stored,localWatch){const changes=[],stats={lists:0,drawings:0,settings:0,skipped:0,drafts:Object.keys(b.unsavedDrafts||{}).length};
 for(const [file,source] of Object.entries(b.files)){const before=stored.files[file]??null;let after=before;
 if(file==='watchlist.json'){
 const normalize=v=>root.TradeItWatchlistStore.restore(v,[],root.TradeItWatchlistModel),src=normalize(source),dst=normalize(before||localWatch||{lists:[[]]});
 const li=dst.lists.slice(),ns=dst.listNames.slice(),gs=dst.grouping.slice();
 for(let i=0;i<src.lists.length;i++){const base=src.listNames[i];let name=base,n=1,added=false;while(!added){const j=ns.findIndex(s=>s.toLowerCase()===name.toLowerCase());if(j<0){if(li.length>=120)fail('Restoring would exceed the 120-watchlist limit.');li.push(src.lists[i]);ns.push(name);gs.push(src.grouping[i]);stats.lists++;added=true;break}if(same(li[j],src.lists[i])&&same(gs[j],src.grouping[i]))break;const suffix=' ('+(++n)+')';name=Array.from(base).slice(0,72-suffix.length).join('')+suffix}}
 if(li.length!==dst.lists.length)after={...(before||{}),lists:li,listNames:ns,grouping:gs,active:dst.active,symbols:li[0],updated:new Date().toISOString()};
 }else if(file.startsWith('drawings/')){if(Array.isArray(source)){after=mergeDraw(Array.isArray(before)?before:[],source);stats.drawings+=after.length-(before?.length||0)}else{const dest=before||{symbol:source.symbol,notes:'',tf:{}},tf={...dest.tf},existing=Object.values(tf).flat(),ids=new Set(existing.map(d=>d.id)),incoming=Object.values(source.tf).flat().filter(d=>!ids.has(d.id)&&(ids.add(d.id),true));if(incoming.length){stats.drawings+=incoming.length;tf['*']=mergeDraw(mergeDraw([],existing),incoming)}after={...dest,notes:dest.notes||source.notes||'',tf}}}
 else{after=before===null?source:missing(before,source);if(!same(before,after))stats.settings++}
 if(!same(after,before))changes.push({file,before,after});else stats.skipped++}
 return {changes,stats}}
function bind({backup,apply,current,done}){
 const d=root.document,$=id=>d.getElementById(id),pick=$('restore-picker'),open=$('workspace-restore'),box=$('restore-preview'),button=$('restore-apply'),cancel=$('restore-cancel'),summary=$('restore-summary'),status=$('workspace-export-result');let proposed=null,token=0,busy=false;
 function reset(){token++;proposed=null;box.hidden=true;pick.value=''}
 open.onclick=()=>{if(!busy){reset();status.textContent='';pick.click()}};
 cancel.onclick=()=>{if(!busy){reset();status.textContent='Restore canceled. Nothing changed.'}};
 $('data-settings').addEventListener('close',()=>{if(!busy)reset()});
 async function preview(load,label='Backup'){if(busy)return;reset();const turn=token;
 try{const b=parse(await load()),dest=await backup();if(turn!==token)return;if(dest.unsavedDrafts)fail('Export or resolve your unsaved edits before restoring.');
 const p=plan(b,dest,current());proposed=p;const a=p.stats;
 summary.textContent=label+': '+a.lists+' new watchlists, '+a.drawings+' additional drawings, '+a.settings+' settings/layout files with missing values. '+p.changes.length+' files will change. Existing entries stay unchanged. '+(a.drafts?a.drafts+' unsaved draft files in this backup will not be restored. ':'')+(p.changes.length?'The app will reload after you confirm.':'Nothing new to restore.');
 button.disabled=!p.changes.length;box.hidden=false;status.textContent='';
 }catch(e){if(turn===token)status.textContent=e.message||'Could not read this backup.'}};
 pick.onchange=()=>{const f=pick.files?.[0];if(!f)return;return preview(()=>{if(f.size>8*1024*1024)fail('Maximum backup size is 8 MiB.');return f.text()})};
 button.onclick=async()=>{if(busy||!proposed?.changes.length)return;busy=true;button.disabled=cancel.disabled=open.disabled=true;
 try{await apply(proposed.changes);reset();status.textContent='Workspace restored.';done()}catch(e){reset();status.textContent=e.message||'Could not restore. Preview the file again.'}finally{busy=false;cancel.disabled=open.disabled=false}};
 return {preview:(doc,label)=>preview(()=>JSON.stringify(doc),label)};
}
root.TradeItWorkspaceRestore=Object.freeze({parse,plan,bind});
})(window);
