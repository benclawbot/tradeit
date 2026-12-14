import test from 'node:test';
import assert from 'node:assert/strict';
import '../dist/js/portfolio.js';
import '../dist/js/portfolio-chart-position.js';

const P=globalThis.TradeItPortfolio;
const buy={id:'b',kind:'buy',symbol:'NASDAQ:AAPL',date:'2024-01-02',qty:2,amount:123.45,quoteCurrency:'USD',fxRate:.8654};
const fmt=n=>n.toLocaleString(undefined,{maximumFractionDigits:8});
class Element {
 constructor(tag,ownerDocument){Object.assign(this,{tag,ownerDocument,children:[],attrs:{}})}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 setAttribute(k,v){this.attrs[k]=v}
 all(){return [this,...this.children.flatMap(n=>n.all())]}
 remove(){}
}
async function openAsset(base,entries,symbol=buy.symbol){
 const raw=JSON.stringify({version:1,base,entries});
 const doc={createElement:t=>new Element(t,doc)},host=new Element('main',doc);
 const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 let writes=0;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:k=>k==='tradeit.personal-portfolio.v1'?raw:null,setItem(){writes++}
 }});
 try{
  const ui=P.mount(host,{});
  const row=host.all().find(n=>n.attrs['aria-label']==='View and edit '+symbol+' transactions');
  assert.ok(row,'holding is visible on the overview');
  const amount=row.children[1].textContent;
  await row.onclick();
  const paragraphs=host.all().filter(n=>n.tag==='p').map(n=>n.textContent||'');
  const note=paragraphs.find(s=>s.startsWith('Average cost'));
  assert.ok(note,'open holding shows cost and valuation');
  ui.dispose();
  assert.equal(writes,0,'viewing a holding never changes saved records');
  return {amount,note};
 }finally{
  if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;
 }
}

test('ticker unit prices remain in USD with different portfolio currencies',async()=>{
 for(const [base,fxRate] of [['CHF',.8654],['EUR',.7],['USD',1]]){
  const {note,amount}=await openAsset(base,[{...buy,fxRate}]);
  assert.equal(amount,(2*buy.amount*fxRate).toLocaleString(undefined,{maximumFractionDigits:2})+' '+base);
  assert.ok(note.includes('Average cost '+fmt(123.45)+' USD'),note);
  assert.ok(note.includes('Last valuation per unit '+fmt(123.45)+' USD'),note);
  assert.match(note,/Trade price 2024-01-02/);
  if(base!=='USD')assert.ok(!note.includes(base));
 }
});

test('native basis includes buy fees once across historical FX, aliases, partial sales and dated marks',async()=>{
 const rows=[
  {...buy,amount:100,fee:2,fxRate:.8,listing:'NASDAQ:AAPL'},
  {...buy,id:'b2',symbol:'AAPL',date:'2024-01-03',amount:120,fxRate:.9},
  {...buy,id:'s',kind:'sell',date:'2024-01-04',qty:1,amount:140,fee:9,fxRate:.85},
  {id:'m',kind:'mark',symbol:'AAPL',date:'2024-01-05',amount:149,quoteCurrency:'USD',fxRate:.9},
  {id:'m2',kind:'mark',symbol:'AAPL',date:'2024-01-05',amount:151.25,quoteCurrency:'USD',fxRate:.9,quoteSource:'Fixture close',quoteDate:'2024-01-04'},
  {id:'div',kind:'dividend',symbol:'AAPL',date:'2024-01-06',amount:4},
  {...buy,id:'future',amount:220,date:'9999-12-30'}
 ];
 const {note,amount}=await openAsset('CHF',rows);
 assert.equal(amount,fmt(408.38)+' CHF');
 assert.ok(note.includes('Average cost '+fmt(110.5)+' USD'),note);
 assert.ok(note.includes('Last valuation per unit '+fmt(151.25)+' USD'),note);
 assert.match(note,/Fixture close 2024-01-04/);
});

test('a differently denominated mark never relabels the average or its own recorded price',async()=>{
 const {note}=await openAsset('CHF',[buy,{id:'m',symbol:buy.symbol,date:'2024-01-03',kind:'mark',amount:104,quoteDate:null,quoteSource:'Manual mark'}]);
 assert.ok(note.includes('Average cost '+fmt(123.45)+' USD'),note);
 assert.match(note,/Last valuation per unit 104 CHF/);
 assert.match(note,/Manual mark date unknown/);
});

test('mixed open purchases never fabricate an average, and closing and rebuying clears that ambiguity',async()=>{
 const rows=[buy,{...buy,id:'b2',quoteCurrency:'EUR',fxRate:.92,amount:98}];
 const mixed=await openAsset('CHF',rows);
 assert.match(mixed.note,/Average cost unavailable/);
 assert.match(mixed.note,/Last valuation per unit 98 EUR/);
 rows.push({...buy,id:'s',kind:'sell',qty:4},{...buy,id:'b3',amount:142});
 const reopened=await openAsset('CHF',rows);
 assert.match(reopened.note,/Average cost 142 USD/);
 assert.match(reopened.note,/Last valuation per unit 142 USD/);
});

test('legacy currency and fine-grained quotes are not rounded away in the asset detail',async()=>{
 const row={...buy,symbol:'ABCUSDT',quoteCurrency:undefined,currency:'USDT',fxRate:1.01,amount:.00004213};
 const {note}=await openAsset('EUR',[row],row.symbol);
 assert.ok(note.includes('Average cost '+fmt(row.amount)+' USDT'),note);
 assert.ok(note.includes('Last valuation per unit '+fmt(row.amount)+' USDT'),note);
});
