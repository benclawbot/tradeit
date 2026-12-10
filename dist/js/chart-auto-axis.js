/* Tap a vertical scale to resume native autoscaling. Time zoom/scroll and the
 * other panes are left alone. Works with the bundled KLineChart native axes. */
(function(root){
  'use strict';
  const bound=new WeakMap();
  function fit(chart,id='candle_pane'){
    if(!chart || !chart.getDataList?.().length || id==='x_axis_pane')return false;
    const pane=chart.getDrawPaneById?.(id);
    if(!pane?.getYAxisWidget?.())return false;
    const axis=pane.getAxisComponent?.();
    if(!axis?.setAutoCalcTickFlag || !axis.buildTicks || !chart.updatePane)return false;
    // calcRange handles native log/percentage conversion, visible OHLC and indicator
    // min/max and configured gaps. Do not use resize/adjustPaneViewport: those
    // remeasure chart width and can change the visible time window by several bars.
    axis.setAutoCalcTickFlag(true);
    axis.buildTicks(true);
    chart.updatePane(4,id);
    return true;
  }
  function install(chart){
    const el=chart?.getContainer?.();
    if(!el?.addEventListener)return ()=>{};
    if(bound.has(chart))return bound.get(chart);
    let contact=null;
    const timeNode=chart.getXAxisPane?.()?.getMainWidget?.()?.getContainer?.();
    const caption='Fit visible candle highs and lows without changing the time range';
    const old=timeNode?.getAttribute?['title','role','aria-label','tabindex'].map(k=>[k,timeNode.getAttribute(k)]):[];
    if(timeNode?.setAttribute){timeNode.setAttribute('title',caption+' · drag to zoom time');
      timeNode.setAttribute('role','button');timeNode.setAttribute('aria-label',caption);timeNode.setAttribute('tabindex','0');}
    const within=(node,e)=>{if(!node||!node.contains(e.target))return false;
      const b=node.getBoundingClientRect();return e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom;};
    const hit=e=>{
      for(const pane of chart.getAllDrawPanes?.()||[]){
        const widget=pane.getYAxisWidget?.(),node=widget?.getContainer?.();
        if(within(node,e))return pane.getId();
      }
      return within(timeNode,e)?'candle_pane':null;
    };
    const down=e=>{
      if(contact || e.isPrimary===false || (e.button!=null&&e.button!==0)){contact=null;return;}
      const paneId=hit(e);
      if(paneId)contact={paneId,id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,slop:e.pointerType==='mouse'?4:8};
    };
    const moved=e=>contact && Math.hypot(e.clientX-contact.x,e.clientY-contact.y)>contact.slop;
    const move=e=>{if(contact?.id===e.pointerId && moved(e))contact=null;};
    const up=e=>{
      if(!contact || contact.id!==e.pointerId)return;
      const c=contact,valid=!moved(e)&&e.timeStamp-c.t<550&&hit(e)===c.paneId;
      contact=null;if(valid)fit(chart,c.paneId);
    };
    const cancel=()=>{contact=null;};
    // Native gestures stay untouched; cancellation is sticky (a drag that returns
    // to its starting point must not unexpectedly restore the scale).
    const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,pointerleave:cancel};
    for(const [k,fn]of Object.entries(handlers))el.addEventListener(k,fn,{capture:true,passive:true});
    const key=e=>{if(!e.repeat&&(e.key==='Enter'||e.key===' ')){e.preventDefault();fit(chart);}};
    timeNode?.addEventListener?.('keydown',key);
    const off=()=>{timeNode?.removeEventListener?.('keydown',key);for(const [k,v] of old){if(v==null)timeNode.removeAttribute(k);else timeNode.setAttribute(k,v);}for(const [k,fn]of Object.entries(handlers))el.removeEventListener(k,fn,true);bound.delete(chart);cancel();};
    bound.set(chart,off);return off;
  }
  root.TradeItChartAutoAxis=Object.freeze({fit,install});
})(window);
