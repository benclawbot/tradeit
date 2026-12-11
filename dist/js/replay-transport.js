// Inline transport for the focused native chart. Only prefixes are sent to
// applyReplay; the existing simulation engine owns candle normalization/step.
(function(root){
'use strict';
const speeds=[.5,1,2,4],mounted=new WeakMap();
const identity=c=>[c?.paneId??'',c?.symbol??'',c?.interval??''].join('|');
function floorIndex(times,t){if(!Number.isFinite(t))return -1;let lo=0,hi=times.length;while(lo<hi){let mid=(lo+hi)>>1;if(times[mid]<=t)lo=mid+1;else hi=mid}return lo-1}
function open(host,hooks){
 mounted.get(host)?.dispose();
 const d=host.ownerDocument,b=(tag,text)=>{const n=d.createElement(tag);if(text)n.textContent=text;return n};
 let closed=false,pickGen=0,picking=null,timer=null,running=false,speed=1,engine=null,snapshot=null,source='',times=[],count=1,phase='choose';
 const clock=hooks.clock||root;const stop=()=>{if(timer!==null)clock.clearInterval(timer);timer=null;running=false};
 function unpick(){pickGen++;if(picking){let cancel=picking;picking=null;cancel()}}
 function dispose(){if(closed)return;closed=true;stop();unpick();if(engine){hooks.applyReplay(null);engine=null}host.hidden=true;host.replaceChildren();d.removeEventListener('visibilitychange',visibility);mounted.delete(host);hooks.onReplayClose?.()}
 function pause(){
   if(closed||!running)return;
   stop();readout();announce('Replay paused while the chart is hidden.');
 }
 let api={dispose,pause};mounted.set(host,api);host.replaceChildren();host.hidden=false;host.classList.add('tradeit-replay');
 const intro=b('div');intro.className='tr-replay-heading';const label=b('strong','Bar replay'),status=b('span');status.className='tr-replay-readout';intro.append(label,status);
 const actions=b('div');actions.className='tr-replay-actions';host.append(intro,actions);let live=b('span');live.className='tr-replay-sr';live.setAttribute('role','status');host.append(live);const announce=t=>live.textContent=t;
 const button=(label,fn)=>{let el=b('button',label);el.type='button';el.onclick=()=>{if(!closed)fn()};return el};
 const chooseBar=b('div');chooseBar.className='tr-replay-choose';let slider=b('input');slider.type='range';slider.min='1';slider.step='1';slider.setAttribute('aria-label','Historical starting candle');let begin=button('Start here',()=>start(count)),pick=button('Pick on chart',()=>activatePick()),latest=button('Return to latest',dispose);
 let change=button('Change start',()=>chooseAgain()),step=button('Step',()=>advance(true)),play=button('Play',()=>toggle()),rate=b('select');rate.setAttribute('aria-label','Replay playback speed');for(let n of speeds){let o=b('option',n+'×');o.value=String(n);rate.append(o)}rate.value='1';
 function showTime(t){let iso=new Date(t).toISOString();return iso.slice(0,10)+' '+iso.slice(11,16)+' UTC'}
 function describe(t){return snapshot.symbol+' · '+snapshot.interval+' · '+showTime(t)}
 function same(){if(identity(hooks.chart())===source)return true;dispose();return false}
 function readout(){if(!times.length)return;let i=engine?engine.index:count;status.textContent=describe(times[i-1])+' · '+i+'/'+times.length;slider.setAttribute('aria-valuetext',showTime(times[i-1]));play.textContent=running?'Pause':'Play';play.setAttribute('aria-pressed',String(running));play.disabled=step.disabled=!!engine&&engine.index===engine.total}
 function draw(){actions.replaceChildren();if(phase==='choose'){chooseBar.replaceChildren(slider,begin);actions.append(chooseBar);if(hooks.pickReplayStart)actions.append(pick)}else if(phase==='active'){actions.append(play,step,rate,change)}actions.append(latest);readout()}
 function start(n){if(!same())return;unpick();stop();count=Math.max(1,Math.min(times.length,Math.trunc(n)));engine=root.TradeItSimulation.createReplay(snapshot.bars,count);phase='active';hooks.applyReplay(engine.visible());draw();announce('Replay paused at '+showTime(times[count-1]));(play.disabled?change:play).focus?.({preventScroll:true})}
 function chooseAgain(){if(!same())return;stop();unpick();count=engine?.index||count;if(engine){hooks.applyReplay(null);engine=null}phase='choose';slider.value=String(count);draw();slider.focus?.({preventScroll:true});announce('Choose another starting candle.')}
 function advance(manual=false){if(!engine||!same())return;if(engine.step())hooks.applyReplay(engine.visible());if(engine.index===engine.total){stop();announce('End of loaded history. Return to latest to exit replay.')}else if(manual)announce(showTime(times[engine.index-1]));readout()}
 function run(){stop();if(!engine||engine.index>=engine.total)return;running=true;timer=clock.setInterval(()=>{if(running)advance()},1000/speed)}
 function toggle(){if(!same())return;if(running)stop();else run();readout();announce(running?'Replay playing.':'Replay paused.')}
 function activatePick(){if(!same())return;if(picking){unpick();pick.textContent='Pick on chart';announce('Candle selection cancelled.');return}pick.textContent='Cancel chart pick';announce('Tap a historical candle in the price chart.');let done=false,gen=++pickGen;
 let cleanup=hooks.pickReplayStart(t=>{if(closed||done||gen!==pickGen||phase!=='choose')return;let i=floorIndex(times,t);if(i<0){announce('Choose a candle within the loaded history.');return}done=true;pick.textContent='Pick on chart';start(i+1)});if(done)cleanup?.();else if(typeof cleanup==='function')picking=cleanup;else{pick.textContent='Pick on chart';announce('Use the starting candle slider instead.')}}
 function visibility(){if(d.hidden)pause()}
 rate.onchange=()=>{speed=speeds.includes(Number(rate.value))?Number(rate.value):1;if(running)run();readout()};
 slider.oninput=()=>{count=Math.max(1,Math.min(times.length,Number(slider.value)||1));readout()};
 try{let c=hooks.chart();let all=root.TradeItSimulation.createReplay(c?.bars,Number.MAX_SAFE_INTEGER).visible();if(all.length<2)throw Error();snapshot={symbol:c.symbol,interval:c.interval,bars:all};source=identity(c);times=all.map(b=>b.timestamp);count=Math.max(1,Math.floor(times.length*.5));slider.max=String(times.length);slider.value=String(count);draw();d.addEventListener('visibilitychange',visibility);slider.focus?.({preventScroll:true});if(hooks.autoPick&&hooks.pickReplayStart)activatePick()}
 catch{phase='unavailable';status.textContent='Load at least two native candles to replay.';latest.textContent='Close';draw();latest.focus?.({preventScroll:true})}return api;
}
root.TradeItReplayTransport=Object.freeze({open,floorIndex});
})(typeof window==='undefined'?globalThis:window);
