/* Shared, deliberately small front door for advanced local TradeIt tools. */
(function(root){
'use strict';
const sections=[
 ['Study','Screeners, chart exports and device transfer','TradeItResearchTools'],
 ['Chart tools','Comparisons, layouts and drawings','TradeItAdvancedCharts'],
 ['Replay & practice','Historical replay, testing and simulated trades','TradeItSimulation'],
 ['Alerts','Price and technical conditions','TradeItAdvancedAlerts'],
 ['Company research','Statements and market events','TradeItFundamentals'],
 ['Market data','Free feeds, supported intervals and coverage','TradeItMarketTools'],
 ['Indicator editor','Write a supported Pine-style indicator on this device','TradeItLocalPine'],
];
function init(hooks) {
 const d=root.document, dlg=d.getElementById('research'), launch=d.getElementById('btn-research'),
 home=d.getElementById('research-home'), pane=d.getElementById('research-tool'), back=d.getElementById('research-back'),
 close=d.getElementById('research-close'), title=d.getElementById('research-title'), caption=d.getElementById('research-symbol');
 let active=null, focusBack=null;
 function reset(){try{if(typeof active==="function")active();else active?.dispose?.()}catch{}active=null;pane.replaceChildren();}
 function showHome(){reset();pane.hidden=true;back.hidden=true;home.hidden=false;title.textContent='Research';}
 function clear(){if(dlg.open)dlg.close();}
 launch.onclick=()=>{
  d.getElementById('chart-actions').classList.remove('mobile-open');d.getElementById('mob-more').setAttribute('aria-expanded','false');
  showHome();
  caption.textContent=hooks.chart()?.symbol||'Choose a chart symbol';
  if(!dlg.open)dlg.showModal();
  close.focus();
 };
 close.onclick=clear;
 back.onclick=()=>{showHome();focusBack?.focus();};
 dlg.addEventListener('close',()=>{showHome();if(!d.querySelector('dialog[open]')){const mobile=d.getElementById('mob-more');(mobile.getClientRects().length?mobile:launch).focus();}});
 const add=(label,desc,id)=>{
  const b=d.createElement('button');b.type='button';b.dataset.tool=id;
  const headline=d.createElement('strong'),note=d.createElement('span');headline.textContent=label;note.textContent=desc;b.append(headline,note);
  b.onclick=()=>{
   const mod=root[id];if(!mod?.mount)return;focusBack=b; reset();
   home.hidden=true;back.hidden=false;pane.hidden=false;title.textContent=label;
   try{active=mod.mount(pane,{...hooks, closeHub:clear});}catch(e){const p=d.createElement('p');p.textContent='This tool could not start. Return to Research and try again.';p.role='status';pane.append(p);}
   back.focus();
  };
  home.append(b);
 };
 for(const [label,detail,id] of sections)if(root[id]?.mount)add(label,detail,id);
 launch.disabled = home.childElementCount === 0;
}
root.TradeItResearchHub=Object.freeze({init});
})(window);
