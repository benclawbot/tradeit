// Guard the read-only market relay, not static assets. These bounded budgets are
// per Worker isolate. MARKET_BUDGET enforces a deployment-wide fixed-minute counter.
// Configure MARKET_RATE_LIMITER for an additional platform-backed client budget;
// platform binding scope depends on the hosting provider and its configuration.
export const deploymentBudgetSQL=`INSERT INTO tradeit_market_minute_budget(singleton,minute,used_units)
VALUES(1,?1,?2) ON CONFLICT(singleton) DO UPDATE SET
 minute=MAX(minute,excluded.minute),
 used_units=CASE WHEN excluded.minute>minute THEN excluded.used_units ELSE used_units+excluded.used_units END
 WHERE CASE WHEN excluded.minute>minute THEN excluded.used_units ELSE used_units+excluded.used_units END<=?3
 RETURNING used_units`;
export function createRelayGuard(handler,{now=Date.now,perClient=60,total=480,maxFlights=12,period=60000,deploymentUnits=480}={}){
 const clients=new Map(), flights=new Map();let global={t:0,n:0};
 const deny=()=>Response.json({ok:false,error:'Market data is busy. Please try again in a minute.'},{status:429,headers:{'Retry-After':'60','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 function use(counter,cap,t,weight){if(t>=counter.t+period){counter.t=t;counter.n=0;}counter.n+=weight;return counter.n<=cap;}
 return async function guarded(request,env,ctx){
  const u=new URL(request.url),id=request.headers.get('CF-Connecting-IP')||'unknown',t=now();let c=clients.get(id);
  if(!c){if(clients.size>=2048)for(const [k,v]of clients){if(t>=v.t+period)clients.delete(k);}if(clients.size>=2048)return deny();clients.set(id,c={t,n:0});}
  // Broad watchlists and long historical crypto reads cost more than a single-symbol request.
  const symbols=['s','x'].reduce((n,k)=>n+(u.searchParams.get(k)||'').split(',').filter(Boolean).length,0);
  const weight=u.pathname==='/wl'?Math.max(1,Math.min(8,Math.ceil(symbols/8))):u.pathname.startsWith('/b/')?Math.max(1,Math.min(6,Math.ceil((Number(u.searchParams.get('limit'))||0)/1000))):1;
  if(!use(c,perClient,t,weight)||!use(global,total,t,weight))return deny();
  if(env?.MARKET_RATE_LIMITER){try{if(!(await env.MARKET_RATE_LIMITER.limit({key:id})).success)return deny();}catch{return deny();}}
  // Only public GET/HEAD market payloads are coalesced. Keep the *entire* query,
  // including first-value semantics for duplicate parameters; never share credentials.
  u.searchParams.sort();const key=u.pathname+u.search;
  let pending=flights.get(key);
  if(!pending){if(flights.size>=maxFlights)return deny();
    // No incoming cookies, auth headers or client identity enter the public data handler.
    pending=Promise.resolve().then(async()=>{
      if(env?.MARKET_BUDGET){
        // D1 writes go to the shared primary; the conflict predicate makes checking
        // and spending one operation. Never move the bucket backwards on clock skew.
        if(weight>deploymentUnits)return deny();
        try{const got=await env.MARKET_BUDGET.prepare(deploymentBudgetSQL).bind(Math.floor(now()/60000),weight,deploymentUnits).first();
          if(!got)return deny();
        }catch{return deny();} // Never fan out if the configured counter cannot be reached.
      }
      return handler(new Request(u,{method:'GET'}),env,ctx);
    }).then(async r=>r?{body:await r.arrayBuffer(),status:r.status,headers:[...r.headers]}:null);
    flights.set(key,pending);pending.finally(()=>{if(flights.get(key)===pending)flights.delete(key);}).catch(()=>{});
  }
  const r=await pending;return r?new Response(request.method==='HEAD'?null:r.body,{status:r.status,headers:r.headers}):null;
 };
}
