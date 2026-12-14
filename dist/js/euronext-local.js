/* Euronext's delayed trade download. Parses one opted-in, exact Paris listing locally.
   Source and terms: https://marketdata.euronext.com/data-reporting-service/trades-file */
(function(root){
 "use strict";
 const listing=Object.freeze({isin:"FR0000121014",mic:"XPAR",currency:"EUR"});
 const capacity=160*1024*1024, compressedCap=22*1024*1024;
 const step={"1h":3600000,"4h":14400000};
 function supports(sym,interval){return (sym==="MC.PA"||sym==="EURONEXT:MC"||sym==="XPAR:MC")&&Object.hasOwn(step,interval);}
 const fail=msg=>{throw Error(msg)};
 async function contents(file){
  if(!file||!Number.isFinite(file.size)||file.size<1||file.size>capacity)fail("Choose an Euronext trade file under 160 MB.");
  const magic=new Uint8Array(await file.slice(0,4).arrayBuffer());
  if(magic[0]!==80||magic[1]!==75)return {stream:file.stream(),size:file.size};
  if(file.size>compressedCap)fail("Choose a shorter Euronext ZIP (up to 22 MB).");
  const tailOffset=Math.max(0,file.size-65557);
  const tail=new DataView(await file.slice(tailOffset).arrayBuffer());
  let pos=tail.byteLength-22;
  while(pos>=0&&(tail.getUint32(pos,true)!==0x06054b50||pos+22+tail.getUint16(pos+20,true)!==tail.byteLength))pos--;
  if(pos<0||tail.getUint16(pos+4,true)||tail.getUint16(pos+6,true)||tail.getUint16(pos+8,true)!==1||tail.getUint16(pos+10,true)!==1)
    fail("Use the original Euronext ZIP containing one trade CSV.");
  const cd=tail.getUint32(pos+16,true),dirLen=tail.getUint32(pos+12,true);
  if(dirLen<46||dirLen>65536||cd+dirLen>tailOffset+pos)fail("Invalid ZIP directory.");
  const directory=new DataView(await file.slice(cd,cd+dirLen).arrayBuffer());
  if(directory.getUint32(0,true)!==0x02014b50||directory.getUint16(8,true)&1)fail("Unsupported or encrypted ZIP file.");
  const method=directory.getUint16(10,true),packed=directory.getUint32(20,true),size=directory.getUint32(24,true),n=directory.getUint16(28,true);
  const name=46+n<=dirLen?new TextDecoder().decode(new Uint8Array(directory.buffer,46,n)):"";
  if(!/^Trades_Equities\.csv$/i.test(name)||size<1||size>capacity||!packed||(method!==0&&method!==8))
    fail("Expected an Euronext Equities ZIP. Try the latest trading session.");
  const offset=directory.getUint32(42,true);
  if(offset+30>cd)fail("Invalid ZIP file header.");
  const local=new DataView(await file.slice(offset,offset+30).arrayBuffer());
  if(local.getUint32(0,true)!==0x04034b50||local.getUint16(8,true)!==method||local.getUint16(6,true)&1)fail("Invalid ZIP file header.");
  const start=offset+30+local.getUint16(26,true)+local.getUint16(28,true);
  if(start+packed>cd||(method===0&&packed!==size))fail("Invalid ZIP contents.");
  let stream=file.slice(start,start+packed).stream();
  if(method===8){
   try{stream=stream.pipeThrough(new DecompressionStream("deflate-raw"));}
   catch{fail("This browser cannot open ZIPs. Unzip the file and choose Trades_Equities.csv instead.");}
  }
  return {stream,size};
 }
 const split=row=>row.split(",").map(x=>x.trim().replace(/^"([^"]*)"$/,"$1"));
 const cols=["TradingDateTime","MifidInstrumentID","MifidPrice","MifidQuantity","MifidPriceNotation","MifidCurrency","MmtMarketMechanism","MmtModificationIndicator","Venue","TradeUniqueIdentifier"];
 async function load(file,sym,interval){
  if(!supports(sym,interval))fail("This exchange import currently supports LVMH (MC.PA) on 1H and 4H.");
  const {stream,size}=await contents(file),reader=stream.getReader(),decode=new TextDecoder(),trades=new Map();
  let pending="",bytes=0,head,lines=0;
  const row=line=>{
   if(!head){
    if(++lines>8)fail("This is not a Euronext trade CSV.");
    if(!line.trim().startsWith("TradingDateTime,"))return;
    head=cols.map(k=>split(line).indexOf(k));
    if(head.some(i=>i<0))fail("The Euronext trade CSV is missing required fields.");
    return;
   }
   if(!line.includes(listing.isin))return;
   const rec=split(line),[date,isin,price,qty,notation,currency,market,change,venue,id]=head.map(i=>rec[i]);
   if(isin!==listing.isin||currency!==listing.currency||venue!==listing.mic||market!=="1"||notation!=="MONE"||!id)return;
   if(change&&change!=="-"){trades.delete(id);return;}
   if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(date))return;
   const t=Date.parse(date),p=Number(price),v=Number(qty);
   if(!Number.isFinite(t)||t<=0||t>Date.now()||!(p>0&&v>0&&Number.isFinite(p)&&Number.isFinite(v)))return;
   trades.set(id,{t,date,p,v});
   if(trades.size>200000)fail("Use an export covering at most two recent sessions.");
  };
  try{while(true){
   const next=await reader.read(); if(next.done)break;
   if((bytes+=next.value.byteLength)>size||bytes>capacity)fail("This trade file is larger than its declared size.");
   pending+=decode.decode(next.value,{stream:true});
   let j=0,k;while((k=pending.indexOf("\n",j))!==-1){row(pending.slice(j,k));j=k+1;}
   pending=pending.slice(j);if(pending.length>8192)fail("An exchange-file line is too long.");
  }
  if(bytes!==size)fail("The exchange file appears incomplete.");
  pending+=decode.decode();if(pending.trim())row(pending);
  }finally{await reader.cancel().catch(()=>{});}
  const data=[...trades.values()].sort((a,b)=>a.t-b.t||(a.date<b.date?-1:a.date>b.date?1:0));
  if(!data.length)fail("No LVMH Paris order-book trades in this file. Choose Equities · Paris on Euronext.");
  const series={};
  for(const [tf,span] of Object.entries(step)){
   const bars=[];
   for(const {t,p,v} of data){
    const bucket=Math.floor(t/span)*span,bar=bars.at(-1);
    if(!bar||bar.timestamp!==bucket)bars.push({timestamp:bucket,open:p,high:p,low:p,close:p,volume:v});
    else{bar.high=Math.max(bar.high,p);bar.low=Math.min(bar.low,p);bar.close=p;bar.volume+=v;}
   }
   series[tf]={meta:{symbol:sym,interval:tf,source:"Euronext Paris · delayed local file",currency:listing.currency,asOf:bars.at(-1).timestamp/1000,imported:true},bars};
  }
  return {series,count:data.length};
 }
 root.TradeItEuronextLocal=Object.freeze({supports,load});
 if(typeof window==="undefined"&&typeof root.addEventListener==="function")root.addEventListener("message",async ({data})=>{
  try{root.postMessage({ok:true,...await load(data.file,data.sym,data.interval)});}
  catch(e){root.postMessage({ok:false,error:e.message||"Couldn’t read the trade file."});}
 });
})(typeof window==="undefined"?globalThis:window);
