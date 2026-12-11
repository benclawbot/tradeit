// Separate market discovery from chart work and local workspace administration.
(function(root){
'use strict';
const markets=[
 ['Screener','Filters the active watchlist','TradeItResearchTools',{surface:'screen'}],
 ['Companies & events','Statements, filings and calendar','TradeItFundamentals'],
 ['Market data','Free feeds, coverage and market panels','TradeItMarketTools']
];
const studies=[
 ['Strategy Tester','Test a strategy against this chart’s available candles','TradeItSimulation',{mode:'test'}],
 ['Chart studies','Compare symbols, manage layouts and drawing objects','TradeItAdvancedCharts'],
 ['Alerts','Price and technical conditions','TradeItAdvancedAlerts'],
 ['Indicator editor','Write and plot a local Pine-style indicator','TradeItLocalPine']
];
function init(hooks) {
 const d=root.document, $=id=>d.getElementById(id), dlg=$('research'), launch=$('btn-research'),
 explore=d.querySelector('#mob-nav [data-dest="explore"]'), study=$('chart-study'),paper=$('chart-paper'),
 replay=$('chart-replay'),transport=$('chart-replay-transport'),transfer=$('workspace-transfer'),
 home=$('research-home'),tabs=$('research-context-tabs'),pane=$('research-tool'),back=$('research-back'),
 close=$('research-close'),title=$('research-title'),caption=$('research-symbol');
 let active=null,entry=null,focusBack=null,replaying=null,replayPane=null,openedAs=null;
 function reset(){try{if(typeof active==='function')active();else active?.dispose?.()}catch{}active=null;pane.replaceChildren();}
 function closePanel(){if(dlg.open)dlg.close();}
 function resetScroll(){dlg.scrollTop=0;}
 function showStudies(returnFocus){reset();pane.hidden=true;tabs.hidden=true;back.hidden=true;home.hidden=false;title.textContent='Studies';resetScroll();if(returnFocus)focusBack?.focus({preventScroll:true});}
 function mount(item){const [label,,id,options]=item;reset();home.hidden=true;pane.hidden=false;
  back.hidden=openedAs!=='studies';title.textContent=openedAs==='explore'?'Explore':label;resetScroll();
  try{active=root[id].mount(pane,{...hooks, closeHub:closePanel,...options});}
  catch{const p=d.createElement('p');p.textContent='This tool could not start. Close the panel and try again.';p.role='status';pane.append(p);}
 }
 function open(kind,trigger,item){
  if(dlg.open)return;
  d.getElementById('chart-actions').classList.remove('mobile-open');$('mob-more').setAttribute('aria-expanded','false');
  entry=trigger;openedAs=kind;dlg.dataset.surface=kind;
  caption.textContent=kind==='explore'?'Markets and your watchlist':kind==='transfer'?'On this device':hooks.chart()?.symbol||'Choose a chart symbol';
  if(kind==='studies')showStudies(false);
  else if(kind==='explore'){tabs.hidden=false;selectMarket(0,false);explore.setAttribute('aria-pressed','true');}
  else{tabs.hidden=true;mount(item);}
  dlg.showModal();close.focus({preventScroll:true});
 }
 function selectMarket(i,focus){
  [...tabs.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  mount(markets[i]);if(focus)tabs.children[i]?.focus({preventScroll:true});
 }
 function button(label,fn,parent){const b=d.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);return b;}
 markets.forEach(([label],i)=>button(label,()=>selectMarket(i,true),tabs));
 studies.forEach(item=>{const [label,desc,id]=item;if(!root[id]?.mount)return;
  const b=button('',()=>{focusBack=b;mount(item);back.focus({preventScroll:true});},home);b.dataset.tool=id;
  const headline=d.createElement('strong'),note=d.createElement('span');headline.textContent=label;note.textContent=desc;b.append(headline,note);
 });
 close.onclick=closePanel;back.onclick=()=>showStudies(true);
 dlg.addEventListener('close',()=>{if(dlg.open)return;reset();home.hidden=true;tabs.hidden=true;pane.hidden=true;
  explore.setAttribute('aria-pressed','false');
  if(!d.querySelector('dialog[open]'))(entry?.getClientRects().length?entry:$('mob-more')).focus({preventScroll:true});entry=null;
 });
 launch.disabled=explore.disabled=!root.TradeItResearchTools?.mount;
 launch.onclick=()=>open('explore',launch);
 d.addEventListener('tradeit:explore',()=>open('explore',explore));
 study.disabled=!home.childElementCount;study.onclick=()=>open('studies',study);
 paper.disabled=!root.TradeItSimulation?.mount;paper.onclick=()=>open('paper',paper,['Paper trading','','TradeItSimulation',{mode:'paper'}]);
 transfer.disabled=false;transfer.onclick=()=>{$('data-settings').close();open('transfer',transfer,['Workspace export & transfer','','TradeItResearchTools',{surface:'transfer'}]);};
 function stopReplay(focus=false){if(!replaying)return;const handle=replaying;replaying=null;replayPane=null;handle.dispose();transport.hidden=true;replay.setAttribute('aria-expanded','false');if(focus)replay.focus({preventScroll:true});}
 replay.disabled=!root.TradeItReplayTransport?.open;
 replay.onclick=()=>{
  if(replaying){stopReplay(true);return;}
  const chart=hooks.chart();if(!chart?.bars||chart.bars.length<2){hooks.announce('Load a native chart with at least two candles to replay.');return;}
  replayPane=chart.paneId;transport.hidden=false;
  replay.setAttribute('aria-expanded','true');
  replaying=root.TradeItReplayTransport.open(transport,{...hooks,autoPick:true,onReplayClose:()=>stopReplay(true)});
 };
 d.addEventListener('tradeit:replay-invalidated',()=>stopReplay());
 d.addEventListener('tradeit:replay-feed',e=>{if(e.detail?.paneId===replayPane)stopReplay();});
}
root.TradeItResearchHub=Object.freeze({init});
})(window);
