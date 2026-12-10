import test from 'node:test';
import assert from 'node:assert/strict';
import {statements,filings,news,calendar} from '../dist/js/public-research-data.js';
import {publicResearch} from '../server/public-research.mjs';
const unit=(s,e,n,filed,form='10-K',fp='FY')=>({start:s,end:e,val:n,filed,form,fp});
const facts={cik:42,entityName:'Acme test',facts:{'us-gaap':{
 RevenueFromContractWithCustomerExcludingAssessedTax:{units:{USD:[unit('2023-01-01','2023-12-31',0,'2024-02-15'),unit('2023-01-01','2023-12-31',3,'2024-02-16','10-K/A'),unit('2024-01-01','2024-03-31',1,'2024-05-05','10-Q','Q1'),unit('2024-01-01','2024-06-30',5,'2024-08-05','10-Q','Q2')],EUR:[unit('2023-01-01','2023-12-31',2,'2024-02-15')]}},
 Assets:{units:{USD:[unit(undefined,'2024-12-31',8,'2025-02-20')]}},NetCashProvidedByUsedInOperatingActivities:{units:{USD:[unit('2024-01-01','2024-12-31',-10,'2025-02-20')]}}
}}};
const submissions={cik:'42',name:'Business',filings:{recent:{form:['8-K','8-K','4'],filingDate:['2025-03-01','2025-04-01','2025-03-02'],accessionNumber:['0000000042-25-123456','0000000042-25-123457','0000000042-25-123458'],primaryDocument:['news-release.htm','../outside.htm','form4.htm'],primaryDocDescription:['Earnings release','bad','ownership']}}};
const rss='<rss><channel><item><title>Meeting &amp; minutes</title><pubDate>Mon, 10 Mar 2025 10:00:00 GMT</pubDate><link>https://www.federalreserve.gov/newsevents/a.htm</link></item><item><title>Fake</title><pubDate>2025-03-10</pubDate><link>https://www.federalreserve.gov.other.invalid/a</link></item></channel></rss>';
test('financial statement families, periods, negative/zero values, amended figures, per-unit grouping and source dates',()=>{
 const a=statements(facts,'income','annual','0000000042');assert.equal(a.rows.length,2);assert.equal(a.rows.find(r=>r.unit==='USD').values.revenue.value,3);assert.equal(a.rows.find(r=>r.unit==='USD').filed,'2024-02-16');
 assert.deepEqual(statements(facts,'income','quarterly').rows.map(r=>r.end),['2024-03-31']);assert.equal(statements(facts,'cash','annual').rows[0].values.operations.value,-10);
 assert.equal(statements(facts,'balance','annual').rows[0].values.assets.value,8);assert.throws(()=>statements(facts,'income','annual','0000000456'));
});
test('filings and Fed press titles use allowed HTTPS origins and publication timestamps only',()=>{
 const f=filings(submissions,'0000000042');assert.equal(f.rows.length,1);assert.equal(f.rows[0].url,'https://www.sec.gov/Archives/edgar/data/42/000000004225123456/news-release.htm');assert.equal(news(rss).rows[0].title,'Meeting & minutes');assert.equal(news(rss).rows.length,1);assert.throws(()=>filings(submissions,43));
});
test('economic schedule parses unfolded iCal, preserves ET / UTC, excludes past items',()=>{
 const input='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=America/New_York:20250110T083000\r\nSUMMARY:Consumer\r\n  Price Index\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20250210T133000Z\r\nSUMMARY:Jobs\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20230101\r\nSUMMARY:Past\r\nEND:VEVENT\r\nEND:VCALENDAR';
 const {rows}=calendar(input,Date.UTC(2025,0,1));assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.date),['2025-01-10 08:30 ET','2025-02-10 13:30 UTC']);assert.equal(rows[0].title,'Consumer Price Index');
});
test('relay only fetches fixed hosts; D1 fail-closed and rate/size limits',async()=>{
 let used=0,t=1800000000000;const okDb={prepare:()=>({bind:()=>({first:async()=>({last_ms:t})})})},env={MARKET_BUDGET:okDb};
 const urls=[];const request=p=>new Request('https://tradeit.test/public-research/'+p),clock=()=>t;
 const fetcher=async(u,options)=>{++used;urls.push([u,options.credentials,options.headers['User-Agent']]);return new Response(JSON.stringify(u.includes('company_tickers')?{fields:['cik','ticker'],data:[[42,'TEST']]}:facts))};
 assert.equal((await publicResearch(request('issuer?symbol=invalid%2Fpath'),env,{},fetcher,clock)).status,400);assert.equal(used,0);
 assert.equal((await publicResearch(request('financials?cik=0000000042'),{}, {},fetcher,clock)).status,503);assert.equal(used,0);
 assert.equal((await (await publicResearch(request('issuer?symbol=TEST'),env,{},fetcher,clock)).json()).cik,'0000000042');assert.equal(used,1);
 assert.equal((await publicResearch(request('financials?cik=0000000042'),env,{},fetcher,clock)).status,429);
 t+=400;const result=await publicResearch(request('financials?cik=0000000042'),env,{},fetcher,clock);assert.equal(result.status,200);assert.equal((await result.json()).issuer,'Acme test');assert.equal(used,2);assert.ok(urls.every(([u,cr,ua])=>u.startsWith('https://')&&cr==='omit'&&ua.includes('TradeIt')));
 const again=await publicResearch(request('financials?cik=0000000042'),env,{},fetcher,clock);assert.equal(again.status,200);assert.equal(used,2);
 t+=500;assert.equal((await publicResearch(request('filings?cik=0000000042'),env,{},async()=>new Response('no',{status:403}),clock)).status,503);
 t+=500;assert.equal((await publicResearch(request('financials?cik=0000000044'),env,{},async()=>new Response('{}',{headers:{'content-length':'20000000'}}),clock)).status,413);
 assert.equal((await publicResearch(request('news'),env,{},async()=>new Response(rss),clock)).status,200);
});
