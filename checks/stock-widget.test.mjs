import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import worker from "../dist/server/index.js";
const scope={window:{},location:{hostname:"tradeit.example"}};
vm.runInNewContext(await fs.readFile("dist/js/stock-widget.js","utf8"),scope);
const cfg=scope.window.TradeItStockWidget;
test("stocks use the isolated, allowlisted widget origin",async()=>{
  const pairs=[["AAPL","NASDAQ:AAPL"],["VOO","AMEX:VOO"],["NESN.SW","SIX:NESN"],["MC.PA","EURONEXT:MC"]];
  for(const [raw,expected] of pairs){
    const c=cfg.config(raw,"4h",false);
    const u=new URL(c.embed);
    assert.equal(u.origin,"https://www.tradingview-widget.com");
    assert.equal(JSON.parse(decodeURIComponent(u.hash.slice(1))).symbol,expected);
    assert.equal(JSON.parse(decodeURIComponent(u.hash.slice(1))).interval,"240");
    assert.equal(new URL(c.link).origin,"https://www.tradingview.com");
  }
  for(const bad of ["javascript:alert(1)","<script>","AAPL%22","https://example.com/"])assert.equal(cfg.config(bad,"1d",false),null);
  const r=await worker.fetch(new Request("https://tradeit.example/"),{},{});
  const csp=r.headers.get("content-security-policy");
  assert.match(csp,/frame-src https:\/\/www\.tradingview-widget\.com;/);
  assert.match(csp,/script-src 'self';/);
  assert.match(csp,/https:\/\/api\.frankfurter\.dev/);
  assert.equal((await worker.fetch(new Request("https://tradeit.example/stock-chart.html"),{},{})).status,404);
});
