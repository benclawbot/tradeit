import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import worker from "../dist/server/index.js";
const scope={window:{}};
vm.runInNewContext(await fs.readFile("dist/js/stock-widget.js","utf8"),scope);
const {config}=scope.window.TradeItYahooChart;
test("external links target Yahoo Finance's interactive chart for stocks, indices, forex and crypto",()=>{
  for(const [raw,cls,expected,approximate=false] of [
    ["AAPL","stock","AAPL"],["NASDAQ:AAPL","stock","AAPL"],["AMEX:VOO","etf","VOO"],
    ["NESN.SW","stock","NESN.SW"],["SIX:NESN","stock","NESN.SW"],["MC.PA","stock","MC.PA"],
    ["NYSE:BRK.B","stock","BRK-B"],["SP:SPX","index","^GSPC"],["HKEX:700","stock","0700.HK"],
    ["EURUSD=X","forex","EURUSD=X"],["FX_IDC:EURUSD","forex","EURUSD=X",true],
    ["BTCUSD","crypto","BTC-USD"],["KRAKEN:BTCEUR","crypto","BTC-EUR",true]
  ]){
    const c=config(raw,cls),u=new URL(c.link);
    assert.equal(u.origin,"https://finance.yahoo.com");
    assert.equal(u.pathname,"/quote/"+encodeURIComponent(expected)+"/chart/");
    assert.equal(c.approximate,approximate);
  }
});
test("unknown venues, unmatched quote currencies, and unsafe paths are not substituted",()=>{
  for(const [raw,cls] of [["javascript:alert(1)"],["<script>"],["AAPL%22"],["https://example.com/"],["CME_MINI:ES1!"],["BINANCE:BTCUSDT","crypto"]])assert.equal(config(raw,cls),null);
});
test("no third-party chart iframe or script is trusted by TradeIt",async()=>{
  const r=await worker.fetch(new Request("https://tradeit.example/"),{},{});
  const csp=r.headers.get("content-security-policy");
  assert.match(csp,/frame-src 'none';/);
  assert.match(csp,/script-src 'self';/);
  assert.match(csp,/https:\/\/api\.frankfurter\.dev/);
  assert.equal((await worker.fetch(new Request("https://tradeit.example/stock-chart.html"),{},{})).status,404);
});
