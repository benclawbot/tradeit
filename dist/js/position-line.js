// Private, transient portfolio marker. A passive paint layer in the native candle
// pane, deliberately NOT a drawing object, study-menu entry, or persisted series.
(function(root){
'use strict';
const name='TRADEIT_SYSTEM_AVERAGE_COST',pane='candle_pane',live=new WeakMap(),registered=new WeakSet();
const upper=x=>typeof x==='string'?x.trim().toUpperCase():'';
function draw({ctx,bounding,yAxis,indicator}){
 const d=indicator.extendData,w=Number(bounding.width),h=Number(bounding.height);
 if(!d||!(w>0&&h>0))return true;
 const y=yAxis.convertToPixel(d.price);if(!Number.isFinite(y)||y<0||y>h)return true;
 ctx.save();try{
  const py=Math.round(y)+.5;
  ctx.beginPath();ctx.strokeStyle='#21a76a';ctx.lineWidth=1.5;ctx.setLineDash([6,3]);ctx.moveTo(0,py);ctx.lineTo(w,py);ctx.stroke();
  const label='Avg entry '+new Intl.NumberFormat('en',{maximumSignificantDigits:8}).format(d.price)+(d.currency?' '+d.currency:'');
  ctx.font='600 11px system-ui, sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';let width=Math.ceil(ctx.measureText(label).width)+12;
  if(w>=width+8&&h>=17){let top=Math.max(0,Math.min(h-17,py-18));ctx.fillStyle='#09623f';ctx.fillRect(4,top,width,17);ctx.fillStyle='#fff';ctx.fillText(label,10,top+8.5)}
 }finally{ctx.restore()}return true;
}
function register(k){if(!k?.registerIndicator)return false;if(!registered.has(k)){
 k.registerIndicator({name,shortName:'',series:'price',figures:[],calc:()=>[],draw,createTooltipDataSource:()=>({name:'',calcParamsText:'',icons:[],values:[]})});registered.add(k)}return true}
function remove(chart){if(!chart||!live.has(chart))return false;chart.removeIndicator(pane,name);live.delete(chart);return true}
function apply(chart,position,options={}){
 if(!chart||typeof chart.createIndicator!=='function')return false;
 const symbol=upper(position?.symbol),target=upper(options.symbol)||symbol,currency=upper(position?.currency),axis=upper(options.currency),price=position?.average;
 if(options.fallback||!symbol||symbol!==target||!Number.isFinite(price)||price<=0||!Number.isFinite(position.qty)||position.qty<=0||(axis&&currency&&axis!==currency)){remove(chart);return false}
 const d={symbol,price,currency:currency||axis};let previous=live.get(chart);
 if(previous&&previous.symbol===symbol&&previous.price===price&&previous.currency===d.currency)return true;
 if(!register(root.klinecharts))return false;
 if(previous)chart.overrideIndicator({name,extendData:d},pane);else if(!chart.createIndicator({name,extendData:d},true,{id:pane}))return false;
 live.set(chart,d);return true;
}
root.TradeItPositionLine=Object.freeze({apply,remove});
})(typeof window==='undefined'?globalThis:window);
