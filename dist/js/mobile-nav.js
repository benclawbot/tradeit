(()=>{
"use strict";
const d=document,$=id=>d.getElementById(id), nav=$('mob-nav'),more=$('mob-more'),scrim=$('mob-scrim'),actions=$('chart-actions'),side=$('side'),tools=$('toolsmenu'),settings=$('data-settings'),mq=matchMedia('(max-width:760px), (max-width:950px) and (max-height:500px) and (pointer:coarse)');
// Mirror live instrument identity and feed status above the compact control strip.
for(const id of ['A','B']){const pane=$('pane'+id),symbol=$('sym'+id),name=$('name'+id),status=$('st'+id),header=d.createElement('div');
 header.className='mobile-market-header';const instrument=d.createElement('button'),description=d.createElement('span'),feed=d.createElement('small');
 instrument.type='button';instrument.title='Change symbol';instrument.onclick=()=>symbol.click();header.append(instrument,description,feed);pane.insertBefore(header,pane.firstChild);
 const mirror=()=>{instrument.textContent=symbol.textContent;description.textContent=name.textContent;feed.textContent=status.textContent;feed.title=status.textContent;feed.classList.toggle('err',status.classList.contains('err'))};
 const obs=new MutationObserver(mirror);for(const el of [symbol,name,status])obs.observe(el,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});mirror()}
const buttons=[...nav.querySelectorAll('[data-dest]')],panels={watch:[side,$('btn-wl')],draw:[tools,$('btn-tools')]};
function floating(el){return el.getAttribute("data-floating")==="true"}
function shown(el){return !el.classList.contains('collapsed')}
function menu(open){actions.classList.toggle('mobile-open',open);more.setAttribute('aria-expanded',String(open))}
function sync(){
 const watching=shown(side),drawing=shown(tools),open=settings.open, exploring=$('research').open&&$('research').dataset.surface==='explore', portfolio=document.body.classList.contains('portfolio-open');
 const states={explore:exploring,portfolio:!open&&portfolio,watch:!open&&!portfolio&&watching,draw:!open&&!portfolio&&drawing,chart:!open&&!exploring&&!portfolio&&!watching&&!drawing};
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(states[b.dataset.dest])));
 scrim.hidden=!mq.matches||open||portfolio||!((watching&&!floating(side))||(drawing&&!floating(tools)));
}
function go(dest){menu(false);for(const [id,[el,toggle]] of Object.entries(panels)){
 if(floating(el)&&id!==dest&&dest!=='chart')continue;
 if(shown(el)!==(id===dest))toggle.click();
}d.dispatchEvent(new CustomEvent('tradeit:portfolio-view',{detail:{open:dest==='portfolio'}}));if(dest==='explore')d.dispatchEvent(new CustomEvent('tradeit:explore'));sync()}
nav.addEventListener('click',e=>{let b=e.target.closest('[data-dest]');if(b)go(b.getAttribute('aria-pressed')!=='true'?b.dataset.dest:'chart')});
// Tool buttons arm their overlay in their own click handler. Bubble after it:
 // close the drawer only if the tool actually became active. The selecting tap
 // stays on its original button; only the user's next chart tap places a point.
tools.addEventListener('click',e=>{
 const btn=e.target.closest?.('button.tm-ico');
 if(!mq.matches||!shown(tools)||floating(tools)||!btn||!tools.contains(btn)||!btn.classList.contains('on'))return;
 go('chart');
});
d.addEventListener("tradeit:chart-selected",()=>{if(mq.matches)go("chart");});
more.onclick=()=>menu(!actions.classList.contains('mobile-open'));scrim.onclick=()=>{for(const [el,toggle] of Object.values(panels))if(shown(el)&&!floating(el))toggle.click();sync()};
d.addEventListener('pointerdown',e=>{if(!actions.contains(e.target)&&!more.contains(e.target))menu(false)});
d.addEventListener('keydown',e=>{if(e.key==='Escape'&&mq.matches&&!d.querySelector('dialog[open]'))go('chart')});
for(let el of [side,tools,settings,$('research'),document.body])new MutationObserver(sync).observe(el,{attributes:true,attributeFilter:['class','open','data-floating']});
settings.addEventListener('close',()=>{if(mq.matches)more.focus({preventScroll:true})});mq.addEventListener('change',()=>{menu(false);sync()});sync();
})();
