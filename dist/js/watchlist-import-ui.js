// The selected files are parsed in memory on this device, never uploaded.
(function(host){
'use strict';
const MAX_FILES=30,MAX_BYTES=256*1024;
let opened=null;
function node(tag,cls,txt){let n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n}
function btn(label,fn,cls){let b=node('button',cls,label);b.type='button';b.onclick=fn;return b}
function count(x){return Array.isArray(x)?x.length:Math.max(0,Number(x)||0)}
function open({commit}){
 if(opened){opened.focus();return}if(typeof commit!=='function')throw new TypeError('Import requires a commit handler.');
 const origin=document.activeElement,dlg=node('dialog','wli-dialog'),wrap=node('div','wli-body'),head=node('header','wli-head'),title=node('h2','','Import watchlists'),sub=node('p','wli-sub','Select TradingView TXT files or ticker-only CSVs. Each file becomes a separate watchlist. Files stay on this device.');
 opened=dlg;title.id='wli-title';dlg.setAttribute('aria-labelledby',title.id);
 const closeBtn=btn('×',close,'wli-close');closeBtn.setAttribute('aria-label','Close import');head.append(title,closeBtn);
 const middle=node('div','wli-middle'),zone=node('div','wli-drop'),pick=btn('Choose files…',()=>input.click(),'wli-primary'),input=node('input');
 input.type='file';input.multiple=true;input.accept='.txt,.csv,text/plain,text/csv';input.hidden=true;
 zone.append(pick,node('small','','Or drop files here · Up to 30 files, 256 KiB each'),input);
 const note=node('p','wli-note'),list=node('ul','wli-list'),label=node('label','wli-selectlabel','Open after import'),select=node('select');select.id='wli-active';label.htmlFor=select.id;
 const status=node('p','wli-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const foot=node('footer','wli-foot'),cancel=btn('Cancel',close),submit=btn('Import',apply,'wli-primary');foot.append(cancel,submit);
 middle.append(sub,zone,note,list,label,select,status);wrap.append(head,middle,foot);dlg.append(wrap);
 let entries=[],active=null,lastId=0,busy=false,dead=false,notice='';
 function close(){if(busy)return;dead=true;dlg.close();dlg.remove();opened=null;origin?.focus?.({preventScroll:true})}
 function draw(){
  const valid=entries.filter(r=>r.result),loading=entries.some(r=>r.loading);
  if(!valid.some(r=>r.id===active))active=valid[0]?.id??null;
  list.replaceChildren();select.replaceChildren();
  for(const r of entries){let li=node('li',r.error?'wli-invalid':''),identity=node('div'),filename=node('strong','',r.file.name),info=node('small','',r.loading?'Reading…':r.error||[r.result.symbols.length+' tickers',count(r.result.skipped)+' skipped',count(r.result.duplicates)+' duplicates'].join(' · '));identity.append(filename,info);
    const del=btn('Remove',()=>{entries=entries.filter(x=>x!==r);notice='';draw()});del.setAttribute('aria-label','Remove '+r.file.name);del.disabled=busy;li.append(identity,del);list.append(li)
  }
  for(const r of valid){const o=node('option','',r.result.name+' · '+r.file.name);o.value=String(r.id);o.selected=r.id===active;select.append(o)}
  note.textContent=entries.length?valid.length+' ready'+(entries.some(r=>r.error)?' · Files with errors will not be imported.':''):'No files selected.';
  label.hidden=select.hidden=!valid.length;select.disabled=busy||loading;submit.disabled=busy||loading||!valid.length;submit.textContent=busy?'Importing…':'Import '+(valid.length||'')+(valid.length===1?' watchlist':' watchlists');
  closeBtn.disabled=cancel.disabled=pick.disabled=busy;status.textContent=notice;
 }
 async function add(fileList){
  if(dead||busy)return;const files=Array.from(fileList||[]);if(!files.length)return;notice='';
  if(files.length+entries.length>MAX_FILES){notice='No files added. Choose at most 30 files in total.';draw();return}
  const batch=files.map(file=>({file,id:++lastId,loading:true}));entries.push(...batch);draw();
  await Promise.all(batch.map(async r=>{try{
    if(!/\.(txt|csv)$/i.test(r.file.name))throw Error('Unsupported file type. Choose TXT or CSV.');
    if(r.file.size>MAX_BYTES)throw Error('File exceeds 256 KiB.');
    if(!host.TradeItWatchlistImport?.parse)throw Error('The watchlist parser is unavailable. Reload and retry.');
    const res=host.TradeItWatchlistImport.parse(await r.file.text(),r.file.name);
    if(!Array.isArray(res?.symbols)||!res.symbols.length)throw Error('No usable tickers · '+count(res?.skipped)+' skipped.');
    const limit=host.TradeItWatchlistStore?.MAX_TICKERS||5000;
    if(res.symbols.length>limit)throw Error("More than "+limit+" tickers. Split this file before importing.");
    r.result=res;
   }catch(err){r.error=err?.message||'Could not read file.'}finally{r.loading=false}}));
  if(!dead)draw()
 }
 async function apply(){
   const valid=entries.filter(r=>r.result),idx=valid.findIndex(r=>r.id===active);if(dead||busy||entries.some(r=>r.loading)||idx<0)return;
   busy=true;notice='';draw();
   try{await commit(valid.map(r=>r.result),idx);busy=false;close()}catch(err){busy=false;notice=err?.message||'Import failed. Your files are still selected.';draw()}
 }
 input.onchange=()=>{add(input.files);input.value=''};select.onchange=()=>{active=Number(select.value)};
 for(const type of ['dragover','dragenter','dragleave','drop'])zone.addEventListener(type,e=>{e.preventDefault();zone.classList.toggle('wli-over',type==='dragover'||type==='dragenter');if(type==='drop')add(e.dataTransfer?.files)});
 dlg.addEventListener('cancel',e=>{e.preventDefault();close()});
 document.body.append(dlg);draw();dlg.showModal();pick.focus();
}
host.TradeItWatchlistImportUI=Object.freeze({open});
})(window);
