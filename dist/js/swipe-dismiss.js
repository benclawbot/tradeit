// Mobile sheet dismissal. Never intercept mouse, desktop panels, editors or confirmations.
(function(root){
'use strict';
const mq='(max-width:760px), (max-width:950px) and (max-height:500px) and (pointer:coarse)';
const CONTROL='button,a,input,textarea,select,label,summary,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[draggable="true"],.wl-row-options,.panel-grip';
function gesture(x,y,t,row=false){return {x,y,t,row,locked:false,cancel:false,peakY:0};}
function sample(g,x,y,t,done=false){
 if(!g||g.cancel)return false;
 const dx=Math.abs(x-g.x),dy=y-g.y,age=t-g.t;
 if(!g.locked){if(dy< -7||dx>=12&&dx>Math.max(dy,0)*.78||g.row&&age>=270){g.cancel=true;return false}
  if(dy>=12&&dy>dx*1.7)g.locked=true;}
 g.peakY=Math.max(g.peakY,dy);
 if(dx>Math.max(24,dy*.7)||dy<g.peakY-22||age>1200){g.cancel=true;return false}
 return g.locked&&(!done||dy>=62&&dy>=dx*1.7);
}
const specs=[
 ['side','.side-head','#wl-list','btn-wl','watch'],
 ['toolsmenu','.tm-head','.tm-body','btn-tools','draw'],
 ['data-settings','.install-heading',null,'data-close','settings'],
 ['research','.research-head',null,'research-close','research']
];
function attach(w){
 const doc=w.document,query=w.matchMedia(mq),now=()=>w.performance.now();
 const shown=e=>e&&!e.hidden&&e.getClientRects().length>0;
 for(const [id,header,scroll,close,key] of specs){
  const panel=doc.getElementById(id),closer=doc.getElementById(close);if(!panel||!closer)continue;
  const dialog=panel.tagName==='DIALOG';let track=null;
  const open=()=>query.matches&&!doc.body.classList.contains('portfolio-open')&&shown(panel)&&
   (dialog?panel.open:!panel.classList.contains('collapsed')&&!panel.classList.contains('panel-movable-ready')&&panel.dataset.floating!=='true')&&
   ![...doc.querySelectorAll('dialog[open]')].some(d=>d!==panel)&&
   !(key==='watch'&&shown(doc.getElementById('wl-rename-form')))&&
   !(key==='settings'&&(shown(doc.getElementById('restore-preview'))||shown(doc.getElementById('workspace-recovery-confirm'))||doc.getElementById('alpha-key')?.value))&&
   // The list selector receives focus when opened and is not a draft.
   // CONTROL still rejects a swipe started directly on that selector.
   !panel.querySelector('input:focus,textarea:focus,select:focus:not(#wl-switch),[contenteditable="true"]:focus')&&!closer.disabled;
  panel.addEventListener('touchstart',ev=>{
   track=null;if(ev.touches.length!==1||!open()||ev.defaultPrevented)return;
   const target=ev.target;if(!target?.closest||target.closest(CONTROL))return;
   const h=target.closest(header),list=scroll&&target.closest(scroll);if(!h&&!list||list&&list.scrollTop>1)return;
   const point=ev.touches[0];track={id:point.identifier,g:gesture(point.clientX,point.clientY,now(),!!target.closest('.wl-row')),list};
  },{passive:true});
  panel.addEventListener('touchmove',ev=>{
   if(!track)return;if(ev.touches.length!==1||ev.defaultPrevented||track.list?.scrollTop>1){track=null;return}
   const p=ev.touches[0];if(p.identifier!==track.id){track=null;return}
   if(sample(track.g,p.clientX,p.clientY,now())&&ev.cancelable)ev.preventDefault();
  },{passive:false});
  panel.addEventListener('touchend',ev=>{
   const t=track;track=null;if(!t||ev.touches.length||ev.defaultPrevented||!open()||t.list?.scrollTop>1)return;
   const p=Array.from(ev.changedTouches).find(p=>p.identifier===t.id);
   if(!p||!sample(t.g,p.clientX,p.clientY,now(),true))return;
   if(ev.cancelable)ev.preventDefault();closer.click();
   if(!dialog)doc.querySelector('#mob-nav [data-dest="'+key+'"]')?.focus({preventScroll:true});
  },{passive:false});
  panel.addEventListener('touchcancel',()=>track=null,{passive:true});
 }
}
root.TradeItSwipeDismiss={gesture,sample,attach};
if(root.document)attach(root);
})(typeof window==='undefined'?globalThis:window);
