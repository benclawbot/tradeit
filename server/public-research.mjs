// Keyless, read-only primary sources. Only fixed government hosts/paths can be requested.
const SEC='https://www.sec.gov', DATA='https://data.sec.gov', FED='https://www.federalreserve.gov', BLS='https://www.bls.gov';
const AGENT='TradeIt public filing research (+https://github.com/benclawbot/tradeit/issues)';
import {statements,filings,news,calendar,PERIODS} from '../dist/js/public-research-data.js';
function fail(status,m){throw Object.assign(Error(m),{status})}
const response=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':status===200?'public, max-age=300':'no-store','X-Content-Type-Options':'nosniff'}});
const cache=new Map(),flights=new Map();const set=(k,v,exp)=>{if(cache.size>=100)cache.delete(cache.keys().next().value);cache.set(k,{v,exp})};
let secAt=0;
async function get(url,max,env,fetcher,now){
 const sec=new URL(url).hostname.endsWith('sec.gov');
 if(sec){
   if(!env?.MARKET_BUDGET)fail(503,'SEC live lookup is unavailable on this host. Use the local file option.');
   // Global, not per-isolate. No visitor/symbol is stored. 4 SEC requests/s max.
   const t=now();if(t<secAt+250)fail(429,'SEC access is busy. Try again in a moment.');
   const got=await env.MARKET_BUDGET.prepare('INSERT INTO research_sec_gate(singleton,last_ms) VALUES(1,?1) ON CONFLICT(singleton) DO UPDATE SET last_ms=excluded.last_ms WHERE research_sec_gate.last_ms <= excluded.last_ms-250 RETURNING last_ms').bind(t).first();
   if(!got)fail(429,'SEC access is busy. Try again in a moment.');secAt=t;
 }
 const controller=new AbortController(), deadline=setTimeout(()=>controller.abort(),12000);
 try{
   let res;
   try{res=await fetcher(url,{headers:{'User-Agent':AGENT,'Accept':url.endsWith('.json')?'application/json':'*/*'},signal:controller.signal,redirect:'error',credentials:'omit'});}
   catch(err){console.warn('[TradeIt public research] fetch unavailable',new URL(url).hostname,err?.name||'Error');fail(503,'The app host could not reach this free public source. Open its official link or use the local SEC file option.');}
   if(!res.ok)fail(res.status===429?429:503,'Public source is unavailable or rate-limited. Try later or use the official source link.');
   if(Number(res.headers.get('Content-Length'))>max)fail(413,'Source file exceeds the live reader limit. Use the local file option.');
   const reader=res.body?.getReader();if(!reader)fail(503,'Source returned no content.');const chunks=[];let n=0;
   try{while(true){const z=await reader.read();if(z.done)break;n+=z.value.length;if(n>max){await reader.cancel();fail(413,'Public data file exceeds the size limit. Use the local file option.')}chunks.push(z.value);}}
   finally{reader.releaseLock();}
   const buf=new Uint8Array(n);let i=0;for(const x of chunks){buf.set(x,i);i+=x.length}
   return new TextDecoder().decode(buf);
 }finally{clearTimeout(deadline);}
}
async function memo(key,ttl,fn,now){const a=cache.get(key),t=now();if(a&&a.exp>t)return a.v;if(flights.has(key))return flights.get(key);if(flights.size>=8)fail(429,'Research requests are busy; try again shortly.');const p=Promise.resolve().then(fn).then(v=>(set(key,v,now()+ttl),v));flights.set(key,p);try{return await p}finally{flights.delete(key)}}
export async function publicResearch(req,env={},ctx={},fetcher=fetch,now=Date.now){
 const u=new URL(req.url);if(!u.pathname.startsWith('/public-research/'))return null;
 if(req.method!=='GET'&&req.method!=='HEAD')return response({error:'Read-only service.'},405);
 const id=u.pathname.slice(17);
 try{
   if(id==='news'||id==='calendar'){
     const url=id==='news'?FED+'/feeds/press_all.xml':BLS+'/schedule/news_release/bls.ics';
     const out=await memo(id,1800000,async()=>{const raw=await get(url,1024*1024,env,fetcher,now);const x=id==='news'?news(raw):calendar(raw,now());if(!x.rows.length)fail(503,'No current feed items available. Use the official source link.');return x},now);return response(out);
   }
   if(id==='issuer'){
     const sym=(u.searchParams.get('symbol')||'').toUpperCase();if(!/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(sym))fail(400,'Enter a US-listed stock ticker or numeric CIK.');
     if(/^\d{1,10}$/.test(sym)&&Number(sym)>0)return response({cik:sym.padStart(10,'0')});
     const directory=await memo('directory',86400000,async()=>{
       const hit=JSON.parse(await get(SEC+'/files/company_tickers_exchange.json',3e6,env,fetcher,now));const d=Object.create(null);
       const [a,b]=['ticker','cik'].map(k=>hit.fields.indexOf(k));if(a<0||b<0)fail(503,'Issuer directory unavailable.');
       for(const row of hit.data||[])if(typeof row[a]==='string'&&Number.isSafeInteger(row[b])&&row[b]>0)d[row[a]]=String(row[b]).padStart(10,'0');return d;
     },now);
     const cik=directory[sym]||directory[sym.replaceAll('.','-')];if(!cik)fail(404,'No SEC reporting issuer matched this ticker.');return response({cik});
   }
   if(id!=='financials'&&id!=='filings')fail(404,'Unknown research request.');
   const cik=u.searchParams.get('cik'),kind=u.searchParams.get('statement')||'income',period=u.searchParams.get('period')||'annual';
   if(!/^\d{10}$/.test(cik)||!Number(cik)||!Object.hasOwn(PERIODS,kind)||!['annual','quarterly'].includes(period))fail(400,'Invalid company or report.');
   const key=id+':'+cik+':'+kind+':'+period;
   // Cache compact results only; never retain a large decoded companyfacts payload.
   return response(await memo(key,21600000,async()=>{
     const url=id==='financials'?DATA+'/api/xbrl/companyfacts/CIK'+cik+'.json':DATA+'/submissions/CIK'+cik+'.json';
     const raw=JSON.parse(await get(url,id==='financials'?18e6:4e6,env,fetcher,now));
     return id==='financials'?statements(raw,kind,period,cik):filings(raw,cik);
   },now));
 }catch(e){return response({error:e.status?e.message:'Could not read the public source. Try the official source link.'},e.status||503)}
}
