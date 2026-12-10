import {handleMarket} from "./market.mjs";
import {createRelayGuard} from "./relay-guard.mjs";
const guardedMarket=createRelayGuard(handleMarket);
import {publicResearch} from "./public-research.mjs";
const guardedResearch=createRelayGuard(publicResearch,{perClient:20,total:180,maxFlights:6,deploymentUnits:480});
import {assets} from "./assets.mjs";

const media = {
  html:"text/html; charset=utf-8", css:"text/css; charset=utf-8", js:"text/javascript; charset=utf-8",
  svg:"image/svg+xml", png:"image/png", json:"application/json; charset=utf-8",
  webmanifest:"application/manifest+json; charset=utf-8", pine:"text/plain; charset=utf-8"
};
const security = {
  "X-Content-Type-Options":"nosniff",
  "Referrer-Policy":"no-referrer",
  "X-Frame-Options":"SAMEORIGIN",
  "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://www.alphavantage.co https://data-api.binance.vision https://www.bitstamp.net https://api.exchange.coinbase.com https://scanner.tradingview.com https://api.frankfurter.dev wss://ws.kraken.com https://www.deribit.com; frame-src https://www.tradingview-widget.com; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'"
};
export default {
  async fetch(request, env, ctx) {
    const {pathname} = new URL(request.url);
    if (!["GET", "HEAD"].includes(request.method))
      return new Response("Method not allowed", {status:405, headers:{Allow:"GET, HEAD", ...security}});
    const path = pathname === "/" ? "/index.html" : pathname;
    const body = assets[path];
    if (typeof body === "string") {
      const ext = path.split(".").at(-1);
      return new Response(request.method === "HEAD" ? null : Uint8Array.from(atob(body), c => c.charCodeAt(0)), {
        headers:{...security, "Content-Type":media[ext], "Cache-Control":"public, max-age=0, must-revalidate",
          ...(path === "/sw.js" ? {"Service-Worker-Allowed":"/"} : {})}
      });
    }
    if (/^\/(s|wl|tv|q\/[^/]+|b\/[^/]+)$/.test(pathname)) {
      try {
        const market = await guardedMarket(request, env, ctx);
        if (market) return market;
      } catch (_) {
        return Response.json({ok:false,error:"Market data is temporarily unavailable"}, {status:502});
      }
    }
    if (/^\/public-research\/(issuer|financials|filings|calendar|news)$/.test(pathname)) {
      try {const result=await guardedResearch(request,env,ctx); if(result)return result;}
      catch {return Response.json({error:"The public research source is temporarily unavailable."},{status:502,headers:{"Cache-Control":"no-store"}});}
    }
    return new Response("Not found", {status:404,headers:security});
  }
};
