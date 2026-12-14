// Bounded device-local history, never a source for watchlist quotes or orders.
(function(root){
  "use strict";
  const prefix="tradeit.chart-history.v1:", limit=2800;
  const daily={"1d":1,"1wk":7,"1mo":31};
  const key=(sym,tf,imported=false)=>prefix+encodeURIComponent(sym)+"|"+tf+(imported?"|csv":"");
  const validBar=b=>b&&[b.timestamp,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)&&
    b.timestamp>0&&b.open>0&&b.close>0&&b.low>0&&b.high>=Math.max(b.open,b.close)&&
    b.low<=Math.min(b.open,b.close)&&b.volume>=0;
  function read(sym,tf,imported=false){
    try{const value=JSON.parse(root.localStorage.getItem(key(sym,tf,imported))||"null");
      if(!!value?.meta?.imported!==imported||value?.meta?.symbol!==sym||value.meta.interval!==tf||!Array.isArray(value.bars)||!value.bars.length||
        value.bars.length>limit||!value.bars.every(validBar))return null;
      return value;
    }catch{return null;}
  }
  function remember(sym,tf,data,imported=false){
    if(!data?.bars?.length||!data.bars.every(validBar)||data.meta?.symbol!==sym)return false;
    const bars=data.bars.slice(-limit);
    // Reconstruct metadata from the chart record only; no credential/workspace keys.
    const meta={symbol:sym,interval:tf,currency:String(data.meta.currency||"").slice(0,5),
      source:String(data.meta.source||"").slice(0,100),asOf:bars.at(-1).timestamp/1000,
      imported:!!imported,listing:imported?null:data.meta.listing||null};
    try{
      const store=root.localStorage;const own=Array.from({length:store.length},(_,i)=>store.key(i)).filter(k=>k?.startsWith(prefix)&&k.endsWith("|csv")===imported&&k!==key(sym,tf,imported));
      const value=JSON.stringify({meta,bars});
      for(const k of own.slice(0,Math.max(0,own.length-7)))store.removeItem(k);
      store.setItem(key(sym,tf,imported),value);return true;
    }catch{return false;}
  }
  function get(sym,tf){
    const v=read(sym,tf,true)||read(sym,tf);
    if(v){v.meta.cached=!v.meta.imported;return v;}
    if(tf==="1d"||!daily[tf])return null;
    const d=read(sym,"1d",true);
    if(!d?.meta.imported)return null;
    const groups=new Map();
    for(const b of d.bars){
      const dt=new Date(b.timestamp);
      const start=tf==="1wk"?b.timestamp-((dt.getUTCDay()+6)%7)*86400000:Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),1);
      const a=groups.get(start);
      if(!a)groups.set(start,{...b,timestamp:start});
      else{a.high=Math.max(a.high,b.high);a.low=Math.min(a.low,b.low);a.close=b.close;a.volume+=b.volume;}
    }
    const bars=[...groups.values()];
    return {meta:{...d.meta,interval:tf,asOf:bars.at(-1).timestamp/1000},bars};
  }
  function csv(contents,sym,currency){
    if(!/^[A-Z]{3}$/.test(currency)||typeof contents!=="string"||contents.length>800000)throw Error("Choose a smaller CSV and enter a three-letter quote currency.");
    const lines=contents.replace(/^\ufeff/,"").trim().split(/\r?\n/);
    const split=line=>line.split(",").map(cell=>cell.trim().replace(/^"([^"]*)"$/,"$1"));
    const header=split(lines.shift()||"").map(h=>h.toLowerCase());
    const required=["date","open","high","low","close","volume"].map(h=>header.indexOf(h));
    if(required.slice(0,5).includes(-1))throw Error("CSV needs Date, Open, High, Low and Close columns. Volume is optional.");
    const byDate=new Map();
    for(const line of lines){
      if(!line.trim())continue;
      const row=split(line),[date,o,h,l,c,v]=required.map(i=>row[i]??"");
      const timestamp=/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+"T00:00:00Z"):NaN;
      if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date||
         ![o,h,l,c].every(n=>n!==""))throw Error("An invalid date or price was found. No data was saved.");
      const bar={timestamp,open:Number(o),high:Number(h),low:Number(l),close:Number(c),volume:v===""?0:Number(v)};
      if(!validBar(bar)||byDate.has(timestamp))throw Error("The CSV has invalid OHLC values or duplicate dates. No data was saved.");
      byDate.set(timestamp,bar);
    }
    const bars=[...byDate.values()].sort((a,b)=>a.timestamp-b.timestamp).slice(-limit);
    if(bars.length<2)throw Error("At least two valid daily rows are needed.");
    return {meta:{symbol:sym,currency,interval:"1d",source:"Device CSV",imported:true,asOf:bars.at(-1).timestamp/1000},bars};
  }
  root.TradeItLocalHistory=Object.freeze({get,remember,csv});
})(typeof window==="undefined"?globalThis:window);
