// Fresh origin per test; only provider transport is replaced. The built worker,
// production client and production service worker all run unmodified.
import http from 'node:http';
import {once} from 'node:events';
let originSerial=0;
const timestamps=Array.from({length:72},(_,i)=>1704067200+i*86400);
const closes=timestamps.map((_,i)=>110+i*.25);
export const lastClose=closes.at(-1);
export async function syntheticProvider(input){
  const url=new URL(input),tag=url.pathname,symbol=decodeURIComponent(tag.split('/').at(-1));
  const ok=x=>Response.json(x);
  if(tag.startsWith('/v8/finance/chart/'))return ok({chart:{result:[{timestamp:timestamps,meta:{symbol,currency:'USD',instrumentType:'EQUITY',exchangeName:'NMS',shortName:symbol+' fixture'},indicators:{quote:[{open:closes.map(n=>n-.1),high:closes.map(n=>n+.7),low:closes.map(n=>n-.8),close:closes,volume:closes.map(()=>12000)}]}}]}});
  if(tag.includes('/klines'))return ok(timestamps.map((t,i)=>[t*1000,closes[i]-.1,closes[i]+.7,closes[i]-.8,closes[i],12000]));
  if(tag.includes('/ohlc/'))return ok({data:{ohlc:timestamps.map((t,i)=>({timestamp:t,open:closes[i]-.1,high:closes[i]+.7,low:closes[i]-.8,close:closes[i],volume:12000}))}});
  if(tag.includes('/finance/search'))return ok({quotes:[]});
  // No fallback to the internet, even if the production worker adds a provider.
  return new Response('No synthetic provider for this endpoint',{status:404});
}
export async function originFixture({publicResearchFixture}={}){
  // Each browser test models a separate app/Worker isolate. Sharing the entry
  // module would also share its per-client budget across unrelated origins.
  const {default:worker}=await import('../dist/server/index.js?fixture='+String(++originSerial));
  const realFetch=globalThis.fetch;globalThis.fetch=syntheticProvider;
  let previous=false,shellUnavailable=false;
  const server=http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://127.0.0.1:'+server.address().port);let response;
      if(publicResearchFixture&&url.pathname.startsWith('/public-research/'))response=await publicResearchFixture(url);
      else if(previous && url.pathname==='/sw.js'){
        // A pre-existing installed release: must be replaced by the actual built SW.
        response=new Response("self.addEventListener('install',e=>e.waitUntil(caches.open('tradeit-shell:/:legacy-smoke').then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));",{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store','Service-Worker-Allowed':'/'}});
      }else if(shellUnavailable)response=new Response('Synthetic outage',{status:503});
      else response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers}),{}, {waitUntil(){}});
      const headers=Object.fromEntries(response.headers);
      // Second independent CSP keeps browser-side providers and frames off the
      // public network, including fetches initiated by a service worker.
      if((headers['content-type']||'').startsWith('text/html'))headers['content-security-policy']=[headers['content-security-policy']||"default-src 'self'","connect-src 'self'; frame-src 'none'"];
      res.writeHead(response.status,headers);res.end(Buffer.from(await response.arrayBuffer()));
    }catch(e){res.writeHead(500);res.end(String(e.message))}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {url:'http://127.0.0.1:'+server.address().port,previous:b=>previous=b,outage:b=>shellUnavailable=b,close:async()=>{globalThis.fetch=realFetch;const done=once(server,'close');server.close();server.closeAllConnections();await done}};
}
