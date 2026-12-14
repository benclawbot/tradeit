import test from "node:test";
import assert from "node:assert/strict";
import {deflateRawSync} from "node:zlib";
import "../dist/js/euronext-local.js";
const E=globalThis.TradeItEuronextLocal;
const cols="TradingDateTime,PublicationDateTime,MifidInstrumentID,MifidPrice,MifidQuantity,MifidPriceNotation,MifidCurrency,MmtMarketMechanism,MmtNegotiationIndicator,MmtModificationIndicator,MmtBenchMarkIndicator,MmtContributionToPrice,MmtAlgorithmicIndicator,MmtPublicationMode,Venue,ThirdCountryTradingVenueExecution,TradeUniqueIdentifier";
const rec=(at,price,qty,id,opts={})=>[at,at,opts.isin||"FR0000121014",price,qty,"MONE",opts.currency||"EUR",opts.market||"1","-",opts.mod||"-","-","-","-","-",opts.venue||"XPAR","",id].map(x=>'"'+x+'"').join(",");
const rows=[rec("2026-01-05T12:03:00.000001Z",101,4,"B"),rec("2026-01-05T08:04:01.123999Z",96,2,"A"),rec("2026-01-05T08:04:01.123100Z",100,3,"C"),
 rec("2026-01-05T08:55:00Z",220,1,"D",{market:"4"}),rec("2026-01-05T08:56:00Z",220,1,"E",{venue:"XAMS"}),
 rec("2026-01-05T08:58:00Z",225,1,"F",{isin:"FR0000000000"}),rec("2026-01-05T08:57:00Z",225,1,"G",{currency:"USD"}),rec("2026-01-05T08:04:01.123100Z",100,3,"C")];
const csv=rows=>["(c) Euronext test-only synthetic fixture",cols,...rows].join("\r\n");
function zip(data,name="Trades_Equities.csv"){
 const fn=Buffer.from(name),raw=Buffer.from(data),packed=deflateRawSync(raw);
 const loc=Buffer.alloc(30);loc.writeUInt32LE(0x04034b50);loc.writeUInt16LE(8,8);loc.writeUInt16LE(fn.length,26);
 const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(8,10);dir.writeUInt32LE(packed.length,20);dir.writeUInt32LE(raw.length,24);dir.writeUInt16LE(fn.length,28);
 const e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(dir.length+fn.length,12);e.writeUInt32LE(loc.length+fn.length+packed.length,16);
 return new Blob([loc,fn,packed,dir,fn,e]);
}
test("LVMH 4H OHLC reflects only matched Paris order-book rows, with stable submillisecond ordering",async()=>{
 const got=await E.load(new Blob([csv(rows)]),"MC.PA","4h");
 assert.equal(got.count,3);
 assert.deepEqual(got.series["4h"].bars.map(({open,high,low,close,volume})=>[open,high,low,close,volume]),[[100,100,96,96,5],[101,101,101,101,4]]);
 assert.equal(got.series["1h"].bars.length,2);
 assert.equal(got.series["4h"].meta.currency,"EUR");
});
test("Euronext's single deflated ZIP works, wrong instruments and malformed files fail closed",async()=>{
 assert.equal((await E.load(zip(csv(rows)),"EURONEXT:MC","1h")).count,3);
 await assert.rejects(E.load(zip(csv(rows),"different.csv"),"MC.PA","4h"),/Expected/);
 await assert.rejects(E.load(new Blob([csv([])]),"MC.PA","1h"),/No LVMH/);
 await assert.rejects(E.load(zip(csv(rows)),"LVMUY","4h"),/currently supports LVMH/);
});
test("no market fill where there were no genuine trades; cancellation does not remain in the bucket",async()=>{
 const result=await E.load(zip(csv([...rows,rec("2026-01-05T08:45:00Z",100,3,"C",{mod:"CANC"})])),"MC.PA","1h");
 assert.equal(result.count,2);
 assert.deepEqual(result.series["1h"].bars.map(b=>b.open),[96,101]);
 assert.equal(result.series["1h"].bars[1].timestamp-result.series["1h"].bars[0].timestamp,4*3600000);
});
