// Chart studies, native replay and local workspace transfer.
(function(root){
'use strict';
const studies=[
 ['Strategy Tester','Test a strategy against this chart’s available candles','TradeItSimulation'],
 ['Chart studies','Compare symbols, manage layouts and drawing objects','TradeItAdvancedCharts'],
 ['Alerts','Manage watchlist price alerts and technical rules','TradeItAdvancedAlerts'],
 ['Indicator editor','Write and plot a local Pine-style indicator','TradeItLocalPine']
];
function init(hooks) {
 const d=root.document, $=id=>d.getElementById(id), dlg=$('research'), study=$('chart-study'),
 replay=$('chart-replay'),transport=$('chart-replay-transport'),transfer=$('workspace-transfer'),
 home=$('research-home'),pane=$('research-tool'),back=$('research-back'),
 close=$('research-close'),title=$('research-title'),caption=$('research-symbol');
 let active=null,entry=null,focusBack=null,replaying=null,replayPane=null,openedAs=null;
 function reset(){try{if(typeof active==='function')active();else active?.dispose?.()}catch{}active=null;pane.replaceChildren();}
 function closePanel(){if(dlg.open)dlg.close();}
 function resetScroll(){dlg.scrollTop=0;}
 function showStudies(returnFocus){reset();pane.hidden=true;back.hidden=true;home.hidden=false;title.textContent='Studies';resetScroll();if(returnFocus)focusBack?.focus({preventScroll:true});}
 function mount(item){const [label,,id]=item;reset();home.hidden=true;pane.hidden=false;
  back.hidden=openedAs!=='studies';title.textContent=label;resetScroll();
  try{active=root[id].mount(pane,{...hooks, closeHub:closePanel});}
  catch{const p=d.createElement('p');p.textContent='This tool could not start. Close the panel and try again.';p.role='status';pane.append(p);}
 }
 function open(kind,trigger,item){
  if(dlg.open)return;
  replaying?.pause();
  d.getElementById('chart-actions').classList.remove('mobile-open');$('mob-more').setAttribute('aria-expanded','false');
  entry=trigger;openedAs=kind;dlg.dataset.surface=kind;
  caption.textContent=kind==='transfer'?'On this device':hooks.chart()?.symbol||'Choose a chart symbol';
  if(kind==='studies')showStudies(false);
  else mount(item);
  dlg.showModal();close.focus({preventScroll:true});
 }
 function button(label,fn,parent){const b=d.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);return b;}
 studies.forEach(item=>{const [label,desc,id]=item;if(!root[id]?.mount)return;
  const b=button('',()=>{focusBack=b;mount(item);back.focus({preventScroll:true});},home);b.dataset.tool=id;
  const headline=d.createElement('strong'),note=d.createElement('span');headline.textContent=label;note.textContent=desc;b.append(headline,note);
 });
 close.onclick=closePanel;back.onclick=()=>showStudies(true);
 dlg.addEventListener('close',()=>{if(dlg.open)return;reset();home.hidden=true;pane.hidden=true;
  if(!d.querySelector('dialog[open]'))(entry?.getClientRects().length?entry:$('mob-more')).focus({preventScroll:true});entry=null;
 });
 study.disabled=!home.childElementCount;study.onclick=()=>open('studies',study);
 transfer.disabled=false;transfer.onclick=()=>{$('data-settings').close();open('transfer',transfer,['Workspace export & transfer','','TradeItResearchTools']);};
 function stopReplay(focus=false){if(!replaying)return;const handle=replaying;replaying=null;replayPane=null;handle.dispose();transport.hidden=true;replay.setAttribute('aria-expanded','false');if(focus)replay.focus({preventScroll:true});}
 replay.disabled=!root.TradeItReplayTransport?.open;
 replay.onclick=()=>{
  if(replaying){stopReplay(true);return;}
  const chart=hooks.chart();if(!chart?.bars||chart.bars.length<2){hooks.announce('Load a native chart with at least two candles to replay.');return;}
  replayPane=chart.paneId;transport.hidden=false;
  replay.setAttribute('aria-expanded','true');
  replaying=root.TradeItReplayTransport.open(transport,{...hooks,autoPick:true,onReplayClose:()=>stopReplay(true)});
 };
 d.addEventListener('tradeit:pause-replay',()=>replaying?.pause());
 $('btn-data-settings')?.addEventListener('click',()=>replaying?.pause());
 d.addEventListener('tradeit:replay-invalidated',()=>stopReplay());
 d.addEventListener('tradeit:replay-feed',e=>{if(e.detail?.paneId===replayPane)stopReplay();});
}
root.TradeItResearchHub=Object.freeze({init});
})(window);
