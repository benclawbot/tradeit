// UI-only editor. All mutations belong to the active watchlist's controller.
(function(host){
'use strict';
let dlg,controller=null,pending=null,lastFocus=null,status='';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const idOf=x=>typeof x==='string'?x:x.id;
function button(label,fn,cls,aria,key){const b=el('button',cls,label);b.type='button';if(aria)b.setAttribute('aria-label',aria);if(key)b.dataset.weFocus=key;b.addEventListener('click',fn);return b}
function request(type,payload,msg){try{controller.action(type,payload);status=msg;pending=null;render()}catch(err){status=err.message||'That change could not be saved.';render()}}
function close(reason='close'){if(!controller)return;const prev=controller;controller=null;pending=null;dlg.close();if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});prev.onClose?.(reason);if(reason==='add')prev.add?.()}
function editorForm(id,current){const f=el('form','we-form'),input=el('input');input.type='text';input.maxLength=48;input.placeholder='Section name';input.setAttribute('aria-label','Section name');input.required=true;input.value=current;input.dataset.weFocus='entry';
 const submit=el('button','we-primary',id?'Save':'Create');submit.type='submit';f.append(input,submit,button('Cancel',()=>{pending=null;render()}));f.addEventListener('submit',e=>{e.preventDefault();const name=input.value.trim();if(!name){input.focus();return}
 const same=controller.snapshot().sections.some(s=>s.id!==id&&s.name.toLowerCase()===name.toLowerCase());if(same){input.setCustomValidity('A section with that name already exists.');input.reportValidity();return}
 request(id?'section:rename':'section:add',id?{id,name}:{name},id?'Section renamed.':'Section created.')});input.oninput=()=>input.setCustomValidity('');return f}
function confirmation(text,run){const box=el('div','we-confirm');box.append(el('span','',text),button('Cancel',()=>{pending=null;render()}),button('Confirm',run,'we-danger'));return box}
function render(){if(!controller)return;const {symbols=[],sections=[],byTicker={}}=controller.snapshot(),old=dlg.querySelector('.we-scroll'),pos=old?.scrollTop||0,focus=document.activeElement?.dataset?.weFocus;
 const root=el('div','we-root'),header=el('header','we-head'),title=el('div'),h=el('h2','','Edit watchlist');h.id='we-title';title.append(el('small','',controller.name||'Watchlist'),h);header.append(title,button('×',()=>close(),'we-close','Close editor','close'));
 const area=el('div','we-scroll'),tools=el('div','we-tools');tools.append(button('+ Add ticker',()=>close('add'),'we-primary',null,'add'),button('+ New section',()=>{pending={kind:'new'};render();dlg.querySelector('.we-form input')?.focus()},'',null,'new'));area.append(tools);
 if(pending?.kind==='new')area.append(editorForm('', ''));
 const known=new Set(sections.map(s=>s.id));
 for(const [ix,section] of [{id:'',name:'Ungrouped'},...sections].entries()){
  const tickers=symbols.filter(x=>(known.has(byTicker[idOf(x)])?byTicker[idOf(x)]:'')===section.id),group=el('section','we-group'),head=el('div','we-section'),caption=el('div','we-caption');
  caption.append(el('h3','',section.name),el('span','',String(tickers.length)));head.append(caption);
  if(section.id){const actions=el('div','we-actions');for(const [delta,label] of [[-1,'↑'],[1,'↓']]){const b=button(label,()=>request('section:move',{id:section.id,delta},'Section moved.'),'we-arrow','Move '+section.name+(delta<0?' up':' down'),section.id+delta);b.disabled=delta<0?ix===1:ix===sections.length;actions.append(b)}
  actions.append(button('Rename',()=>{pending={kind:'rename',id:section.id};render();dlg.querySelector('.we-form input')?.focus()},'',null,'rename'+section.id),button('Delete',()=>{pending={kind:'delete',id:section.id};render()},'we-danger','Delete section '+section.name,'delete'+section.id));head.append(actions)}
  group.append(head);
  if(pending?.id===section.id&&pending.kind==='rename')group.append(editorForm(section.id,section.name));
  if(pending?.id===section.id&&pending.kind==='delete')group.append(confirmation('Delete this section? Its tickers will move to Ungrouped.',()=>request('section:delete',{id:section.id},'Section deleted; tickers kept.')));
  if(!tickers.length)group.append(el('p','we-empty','No tickers in this section.'));
  tickers.forEach((x,j)=>{const symbol=idOf(x),r=el('div','we-row'),label=el('div','we-symbol');label.append(el('strong','',symbol));if(x.name)label.append(el('small','',x.name));r.append(label);
    const select=el('select','we-select');select.setAttribute('aria-label','Section for '+symbol);select.dataset.weFocus='group'+symbol;
    for(const item of [{id:'',name:'Ungrouped'},...sections]){const o=el('option','',item.name);o.value=item.id;o.selected=item.id===section.id;select.append(o)}
    select.addEventListener('change',()=>request('ticker:group',{symbol,id:select.value},symbol+' moved.'));r.append(select);
    const act=el('div','we-actions');for(const [delta,label] of [[-1,'↑'],[1,'↓']]){const b=button(label,()=>request('ticker:move',{symbol,delta},symbol+' reordered.'),'we-arrow','Move '+symbol+(delta<0?' up':' down'),symbol+delta);b.disabled=delta<0?j===0:j===tickers.length-1;act.append(b)}
    act.append(button('Remove',()=>{pending={kind:'remove',symbol};render()},'we-danger','Remove '+symbol,'rm'+symbol));r.append(act);group.append(r);
    if(pending?.kind==='remove'&&pending.symbol===symbol)group.append(confirmation('Remove '+symbol+' from this watchlist?',()=>request('ticker:remove',{symbol},symbol+' removed.')));});area.append(group)}
 const live=el('div','we-status',status);live.setAttribute('role','status');root.append(header,area,live);dlg.replaceChildren(root);area.scrollTop=pos;
 if(focus){const restore=[...dlg.querySelectorAll('[data-we-focus]')].find(n=>n.dataset.weFocus===focus&&!n.disabled);restore?.focus({preventScroll:true})}
}
function open(c){if(!dlg){dlg=el('dialog','watchlist-editor');dlg.setAttribute('aria-labelledby','we-title');document.body.append(dlg);dlg.addEventListener('cancel',e=>{e.preventDefault();close()})}
 controller=c;pending=null;status='';lastFocus=document.activeElement;render();if(!dlg.open)dlg.showModal();dlg.querySelector('.we-close').focus({preventScroll:true})}
host.TradeItWatchlistEditor=Object.freeze({open});
})(window);
