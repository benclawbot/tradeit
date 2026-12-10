const SEC='https://www.sec.gov', FED='https://www.federalreserve.gov', BLS='https://www.bls.gov';
export const PERIODS=Object.freeze({
 income:{costOfSales:['CostOfRevenue','CostOfGoodsAndServicesSold','CostOfSales'],grossProfit:['GrossProfit'],researchDevelopment:['ResearchAndDevelopmentExpense'],sellingAdmin:['SellingGeneralAndAdministrativeExpense'],interestExpense:['InterestExpense','FinanceCosts'],incomeTax:['IncomeTaxExpenseBenefit','IncomeTaxExpenseContinuingOperations'],revenue:['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet','Revenue'],netIncome:['NetIncomeLoss','ProfitLoss'],operatingIncome:['OperatingIncomeLoss','ProfitLossFromOperatingActivities']},
 balance:{cash:['CashAndCashEquivalentsAtCarryingValue','CashAndCashEquivalents'],currentAssets:['AssetsCurrent','CurrentAssets'],receivables:['AccountsReceivableNetCurrent','TradeAndOtherCurrentReceivables'],inventories:['InventoryNet','Inventories'],ppe:['PropertyPlantAndEquipmentNet','PropertyPlantAndEquipment'],currentLiabilities:['LiabilitiesCurrent','CurrentLiabilities'],longTermDebt:['LongTermDebtNoncurrent','NoncurrentBorrowings'],retainedEarnings:['RetainedEarningsAccumulatedDeficit','RetainedEarnings'],assets:['Assets'],liabilities:['Liabilities'],equity:['StockholdersEquity','EquityAttributableToOwnersOfParent','Equity']},
 cash:{capex:['PaymentsToAcquirePropertyPlantAndEquipment','PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'],dividendsPaid:['PaymentsOfDividends','PaymentsOfDividendsCommonStock','DividendsPaidClassifiedAsFinancingActivities'],buybacks:['PaymentsForRepurchaseOfCommonStock'],operations:['NetCashProvidedByUsedInOperatingActivities','CashFlowsFromUsedInOperatingActivities'],investing:['NetCashProvidedByUsedInInvestingActivities','CashFlowsFromUsedInInvestingActivities'],financing:['NetCashProvidedByUsedInFinancingActivities','CashFlowsFromUsedInFinancingActivities']}
});
const day=/^\d{4}-\d{2}-\d{2}$/;
const compact=s=>String(s??'').replace(/\s+/g,' ').trim().slice(0,220);
function fail(status,m){throw Object.assign(Error(m),{status})}
function duration(f,mode){
 if(!day.test(f.end)||!day.test(f.filed)||!Number.isFinite(f.val))return false;
 if(!/^(10-K|10-Q|20-F|40-F|6-K)(\/A)?$/.test(f.form))return false;
 if(!f.start)return mode==='annual'?f.fp==='FY':f.fp&&/^Q[1-4]$/.test(f.fp);
 if(!day.test(f.start))return false;const days=(Date.parse(f.end)-Date.parse(f.start))/864e5;
 return mode==='annual'?days>=340&&days<=385:days>=72&&days<=104;
}
// Use each reported period's latest filing/amendment; never convert year-to-date values to quarters.
export function statements(doc,kind,period,expectedCik){
 if(!Object.hasOwn(PERIODS,kind)||!['annual','quarterly'].includes(period)||!doc?.facts||!doc.entityName)fail(422,'Not a supported SEC company facts file.');
 if(expectedCik&&Number(doc.cik)!==Number(expectedCik))fail(422,'The SEC issuer does not match the requested issuer.');
 const byEnd=new Map(),tags=PERIODS[kind];
 for(const [field,names] of Object.entries(tags)){
   // Fill gaps from alternate tags without mixing units or adding duplicate filings.
   for(const name of names)for(const ns of ['us-gaap','ifrs-full']){
     const units=doc.facts[ns]?.[name]?.units;
     if(!units)continue;
     for(const [unit,observations] of Object.entries(units)){
       if(!/^[A-Z]{3}$/.test(unit)||!Array.isArray(observations))continue;
       for(const f of observations){if(!duration(f,period))continue;
         const key=f.end+'|'+unit;const row=byEnd.get(key)||{end:f.end,unit,values:Object.create(null),filed:''};
         const saved=row.values[field];if(!saved||f.filed>saved.filed){row.values[field]={value:f.val,filed:f.filed};if(/^\d{10}-\d{2}-\d{6}$/.test(f.accn)&&(!row.filed||f.filed>=row.filed)){row.link=SEC+'/Archives/edgar/data/'+Number(doc.cik)+'/'+f.accn.replaceAll('-','')+'/'+f.accn+'-index.htm'};row.filed=row.filed>f.filed?row.filed:f.filed;byEnd.set(key,row)}
       }
     }
   }
 }
 return {issuer:compact(doc.entityName),cik:String(doc.cik).padStart(10,'0'),kind,period,rows:[...byEnd.values()].sort((a,b)=>b.end.localeCompare(a.end)||a.unit.localeCompare(b.unit)).slice(0,20)};
}
export function filings(doc,cik){
 const r=doc?.filings?.recent;if(!r||!Array.isArray(r.form)||!Array.isArray(r.filingDate)||Number(doc.cik)!==Number(cik))fail(422,'No SEC filing history for this issuer.');
 return {issuer:compact(doc.name),cik,rows:r.form.slice(0,1000).flatMap((form,i)=>{
 const date=r.filingDate[i],acc=r.accessionNumber?.[i],name=r.primaryDocument?.[i];
 if(!/^(8-K|6-K|10-Q|10-K|20-F|40-F)(\/A)?$/.test(form)||!day.test(date)||!/^\d{10}-\d{2}-\d{6}$/.test(acc)||!/^[-A-Za-z0-9_.]+\.(?:html?|txt)$/i.test(name))return [];
 return [{date,title:compact((r.primaryDocDescription?.[i]||form)+' · '+form),url:SEC+'/Archives/edgar/data/'+Number(cik)+'/'+acc.replaceAll('-','')+'/'+name}]}).slice(0,20)};
}
const xmlText=s=>compact(String(s??'').replace(/^<!\[CDATA\[|\]\]>$/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>'));
export function news(raw){
 const rows=[];
 for(const [,item]of raw.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
   const get=k=>xmlText(item.match(new RegExp('<'+k+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+k+'>','i'))?.[1]);
   const title=get('title'),date=get('pubDate')||get('dc:date');let u;
   try{u=new URL(get('link'));}catch{continue}
   if(!title||!date||!Number.isFinite(Date.parse(date))||u.origin!==FED||u.username||u.password)continue;
   rows.push({title,date:new Date(date).toISOString(),url:u.href});if(rows.length===20)break;
 }
 return {rows};
}
export function calendar(raw,asOf=Date.now()){
 const unfolded=raw.replace(/\r?\n[ \t]/g,'');const todayEt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(asOf));
 const rows=[];for(const [,s]of unfolded.matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)END:VEVENT/g)){
   const when=s.match(/^DTSTART(?:;[^:\r\n]+)?:([0-9]{8})(?:T(\d\d)(\d\d)\d\d(Z)?)?\r?$/m),txt=s.match(/^SUMMARY:([^\r\n]+)/m);if(!when||!txt)continue;
   const d=when[1].slice(0,4)+'-'+when[1].slice(4,6)+'-'+when[1].slice(6);
   if(d<todayEt)continue;
   const date=d+(when[2]?' '+when[2]+':'+when[3]+(when[4]?' UTC':' ET'):'');
   rows.push({date,title:compact(txt[1].replace(/\\n/ig,' ').replace(/\\([,;\\])/g,'$1')),url:BLS+'/schedule/'});
 }
 return {rows:rows.sort((a,b)=>a.date.localeCompare(b.date)).slice(0,20)};
}
