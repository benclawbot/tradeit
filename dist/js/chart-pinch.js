// KLineCharts 9.8.12 also has a touch recognizer. Own two-finger *moves*
// in capture phase, before it handles touchmove. Leave end events alone:
// the library's document-level cleanup must still release the first touch.
(function(host){
  'use strict';
  const attached=new WeakMap();
  function attach({chart,el}){
    if(!el||!chart||typeof chart.zoomAtCoordinate!=='function'||typeof chart.getBarSpace!=='function')return ()=>{};
    if(attached.has(el))return attached.get(el);
    const opt={capture:true,passive:false};let pair=null,last=0,hold=false;
    const stop=e=>{if(e.cancelable)e.preventDefault();e.stopImmediatePropagation()};
    function touches(e){const t=Array.from(e.touches);return t.length===2&&t.every(f=>el.contains(f.target))?t:null}
    function geometry(t){return {ids:t.map(f=>f.identifier).sort((a,b)=>a-b).join('/'),dist:Math.hypot(t[1].clientX-t[0].clientX,t[1].clientY-t[0].clientY)}}
    function start(e){
      const t=touches(e);if(!t){if(hold)pair=null;return}
      const {ids,dist}=geometry(t);pair=ids;last=dist;hold=true;
      // Allow vendor pinch-start and single-touch bookkeeping; only move events perform zoom.
      if(e.cancelable)e.preventDefault()
    }
    function move(e){
      const t=touches(e);
      if(!t){if(hold){stop(e);pair=null}return}
      if(!hold){start(e);stop(e);return}
      const {ids,dist}=geometry(t);stop(e);
      if(ids!==pair||last<2||dist<2){pair=ids;last=dist;return}
      const old=Number(chart.getBarSpace()),prev=last;last=dist;
      if(!(old>0&&Number.isFinite(old))||chart.isZoomEnabled?.()===false)return;
      const next=Math.max(1,Math.min(50,old*(dist/prev)));
      if(Math.abs(next-old)<1e-9)return;
      const rect=el.getBoundingClientRect(),x=(t[0].clientX+t[1].clientX)/2-rect.left,y=(t[0].clientY+t[1].clientY)/2-rect.top;
      chart.zoomAtCoordinate(next/old,{x,y},0)
    }
    function end(e){if(!hold)return;pair=null;last=0;if(e.touches.length===0)hold=false}
    function gesture(e){if(hold&&e.cancelable)e.preventDefault()}
    const ev={touchstart:start,touchmove:move,touchend:end,touchcancel:end,gesturestart:gesture,gesturechange:gesture};
    Object.entries(ev).forEach(([k,fn])=>el.addEventListener(k,fn,opt));
    const detach=()=>{Object.entries(ev).forEach(([k,fn])=>el.removeEventListener(k,fn,opt));attached.delete(el)};
    attached.set(el,detach);return detach
  }
  host.TradeItPinch={attach};
})(window);
