/* A small, bounded editor for a documented Pine-compatible indicator subset. */
(function(root){
'use strict';
const KEY='tradeit.pine.local.v1',MAX=8;
const example='//@version=6\nindicator("My moving average", overlay=true)\nplot(ta.sma(close, 20), title="SMA")';
const titlePattern='[A-Za-z0-9 _./:+()-]{1,50}';
const title=new RegExp('^indicator\\("('+titlePattern+')"\\s*,\\s*overlay\\s*=\\s*(true|false)\\)$');
const plot=new RegExp('^plot\\(\\s*(close|open|high|low|volume|ta\\.(?:sma|ema|rsi)\\(\\s*(?:close|open|high|low|volume)\\s*,\\s*[1-9]\\d{0,2}\\s*\\))\\s*(?:,\\s*title\\s*=\\s*"('+titlePattern+')")?\\s*\\)$');
function validate(source){
 if(typeof source!=='string'||source.length>1800)throw Error('Use at most 1,800 characters.');
 const lines=source.trim().split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('//'));
 const head=lines[0]?.match(title);
 if(!head)throw Error('Start with indicator("Name", overlay=true) or overlay=false.');
 if(lines.length<2||lines.length>5)throw Error('Write one to four plot() lines.');
 const names=new Set();
 for(let i=1;i<lines.length;i++){
  const m=lines[i].match(plot);
  if(!m)throw Error('Plot '+i+': use OHLC/volume, ta.sma(), ta.ema(), or ta.rsi() with a whole-number period.');
  const label=(m[2]??m[1]).toLowerCase();
  if(names.has(label))throw Error('Give each plot a distinct title.');
  names.add(label);
 }
 return {name:head[1],source:lines.join('\n')};
}
function read(){
 try{
  const data=JSON.parse(root.localStorage.getItem(KEY)||'[]');
  if(!Array.isArray(data))return [];
  return data.slice(0,MAX).flatMap(r=>{try{return /^local_[a-f0-9]{16}$/.test(r?.id)?[{id:r.id,...validate(r.source)}]:[]}catch{return []}});
 }catch{return []}
}
function save(items){root.localStorage.setItem(KEY,JSON.stringify(items));}
function register(item){return root.PINEIND.registerLocal(item.id,item.source);}
function load(){
 return read().flatMap(item=>{try{return [register(item)]}catch{return []}});
}
function mount(host,hooks){
 const d=root.document,newEl=(tag,text)=>{const el=d.createElement(tag);if(text)el.textContent=text;return el};
 const explanation=newEl('p','Runs on this device. Supports up to four plots using OHLC, volume, SMA, EMA or RSI. Full TradingView Pine scripts and strategy code are not supported.');
 const label=newEl('label','Indicator source'),editor=newEl('textarea');editor.id='local-pine-source';label.htmlFor=editor.id;editor.rows=6;editor.spellcheck=false;editor.style.width='100%';editor.value=example;
 const install=newEl('button','Save and plot'),port=newEl('button','Load example'),saved=newEl('ul'),feedback=newEl('p');feedback.setAttribute('role','status');
 for(const b of [install,port])b.type='button';
 function render(){
  saved.replaceChildren();
  for(const item of read()){
   const li=newEl('li',item.name+' '),loadBtn=newEl('button','Open source'),remove=newEl('button','Remove');
   loadBtn.type=remove.type='button';
   loadBtn.onclick=()=>{editor.value=item.source;editor.focus();};
   remove.setAttribute('aria-label','Remove '+item.name);
   remove.onclick=()=>{try{save(read().filter(x=>x.id!==item.id));hooks.removeIndicator('PINE_'+item.id);feedback.textContent='Removed '+item.name+'.';render();}catch{feedback.textContent='Could not update local storage.';}};
   li.append(loadBtn,remove);saved.append(li);
  }
 }
 install.onclick=async()=>{
  if(install.disabled)return;install.disabled=true;
  try{
   const candidate=validate(editor.value),items=read();
   const duplicate=items.find(x=>x.source===candidate.source);
   if(duplicate){await hooks.addIndicator(register(duplicate));hooks.closeHub();return;}
   if(items.length>=MAX)throw Error('Remove a saved indicator before adding another (limit '+MAX+').');
   const id='local_'+[...root.crypto.getRandomValues(new Uint8Array(8))].map(v=>v.toString(16).padStart(2,'0')).join('');
   const item={id,...candidate};const config=register(item);
   save([...items,item]);await hooks.addIndicator(config);render();hooks.closeHub();hooks.announce(candidate.name+' added to the chart.');
  }catch(e){feedback.textContent=e.message||'Could not add the indicator.';}finally{install.disabled=false;}
 };
 port.onclick=()=>{editor.value=example;editor.focus();};
 host.append(explanation,label,editor,install,port,feedback,newEl('h3','On this device'),saved);render();
}
root.TradeItLocalPine=Object.freeze({validate,load,mount});
})(typeof window==='undefined'?globalThis:window);
