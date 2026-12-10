import test from 'node:test';import assert from 'node:assert/strict';import {createRelayGuard} from '../server/relay-guard.mjs';
const req=(p,id='one',method='GET')=>new Request('https://tradeit.invalid'+p,{method,headers:{'CF-Connecting-IP':id,'Authorization':'not forwarded'}});
test('duplicate public reads share one upstream result, HEAD body is empty, identities are not forwarded',async()=>{
 let n=0,release;const gate=new Promise(r=>release=r);const serve=createRelayGuard(async r=>{n++;await gate;assert.equal(r.headers.has('Authorization'),false);return Response.json({n});});
 const a=serve(req('/wl?x=BTC&s=AAPL')),b=serve(req('/wl?s=AAPL&x=BTC','two')),h=serve(req('/wl?s=AAPL&x=BTC','two','HEAD'));release();
 assert.deepEqual(await(await a).json(),{n:1});assert.deepEqual(await(await b).json(),{n:1});assert.equal(await(await h).text(),'');assert.equal(n,1);await serve(req('/wl?s=AAPL&x=BTC'));assert.equal(n,2);
});
test('per-client, aggregate, concurrency and optional external binding all bound relay work',async()=>{
 let clock=100;const serve=createRelayGuard(()=>Response.json({ok:true}),{perClient:1,total:2,period:100,now:()=>clock});
 assert.equal((await serve(req('/q/AAPL'))).status,200);assert.equal((await serve(req('/q/AAPL'))).status,429);assert.equal((await serve(req('/q/AAPL','two'))).status,200);assert.equal((await serve(req('/q/AAPL','three'))).status,429);
 clock+=110;assert.equal((await serve(req('/q/AAPL'))).status,200);const denied=await serve(req('/q/B','four'),{MARKET_RATE_LIMITER:{limit:async()=>({success:false})}});assert.equal(denied.status,429);assert(denied.headers.get('Retry-After'));
 let finish;const wait=createRelayGuard(()=>new Promise(r=>finish=r),{maxFlights:1});const pending=wait(req('/q/A'));await Promise.resolve();assert.equal((await wait(req('/q/B'))).status,429);finish(Response.json({}));await pending;
});
test('D1 atomically limits across two Worker isolates; duplicate waiters spend once; migration stores only a counter',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const fs=await import('node:fs/promises');const db=new DatabaseSync(':memory:');
 db.exec(await fs.readFile('drizzle/0000_tradeit_market_budget.sql','utf8'));
 let writes=0,calls=0,clock=60000;const env={MARKET_BUDGET:{prepare(sql){return {bind(...values){return {async first(){writes++;return db.prepare(sql).get(...values)??null;}}}}}}};
 const options={now:()=>clock,deploymentUnits:2},handler=()=>{calls++;return Response.json({ok:true});},a=createRelayGuard(handler,options),b=createRelayGuard(handler,options);
 assert.deepEqual((await Promise.all([a(req('/q/A'),env),a(req('/q/A'),env),b(req('/q/B'),env)])).map(r=>r.status),[200,200,200]);assert.equal(writes,2);
 assert.equal((await b(req('/q/C'),env)).status,429);assert.equal(calls,2);clock+=60000;assert.equal((await a(req('/q/C'),env)).status,200);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tradeit_market_minute_budget').get().n,1);
 assert.deepEqual(db.prepare('PRAGMA table_info(tradeit_market_minute_budget)').all().map(c=>c.name),['singleton','minute','used_units']);
 assert.equal((await a(req('/q/Z'),{MARKET_BUDGET:{prepare(){throw Error('unavailable')}}})).status,429);assert.equal(calls,3);db.close();
});
