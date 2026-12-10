// TradeIt public research. No accounts, keys, paid services or automatic requests.
(function(root){
'use strict';
const SEC='https://www.sec.gov',FED='https://www.federalreserve.gov',BLS='https://www.bls.gov';
const fields={income:{revenue:'Revenue',operatingIncome:'Operating income',netIncome:'Net income',costOfSales:'Cost of sales',grossProfit:'Gross profit',researchDevelopment:'Research and development',sellingAdmin:'Selling, general and administrative',interestExpense:'Interest expense',incomeTax:'Income tax expense'},balance:{assets:'Assets',liabilities:'Liabilities',equity:'Equity',cash:'Cash and equivalents',currentAssets:'Current assets',receivables:'Receivables',inventories:'Inventories',ppe:'Property, plant and equipment',currentLiabilities:'Current liabilities',longTermDebt:'Long-term debt',retainedEarnings:'Retained earnings'},cash:{operations:'Operating cash flow',investing:'Investing cash flow',financing:'Financing cash flow',capex:'Purchases of property and equipment',dividendsPaid:'Cash dividends paid',buybacks:'Share repurchases'}};
const kinds={income:'Income statement',balance:'Balance sheet',cash:'Cash flow',filings:'Company filings',calendar:'US economic calendar',news:'Federal Reserve news'};
const safe=(url,host)=>{try{const u=new URL(url);return u.origin===host&&!u.username&&!u.password?u.href:null}catch{return null}};
function el(d,tag,txt,attrs={}){const n=d.createElement(tag);if(txt!=null)n.textContent=txt;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;}
function mount(host,hooks={}){
 if(!host)return;host.classList.add('research-public-data');const d=host.ownerDocument, fragment=d.createDocumentFragment();
 let disposed=false,seq=0,ctrl=null,uploaded=null;
 const status=el(d,'p',null,{role:'status','aria-live':'polite'}),out=el(d,'div'),links=el(d,'p'),form=el(d,'form'),controls=el(d,'div'),kind=el(d,'select',null,{'aria-label':'Research report'}),period=el(d,'select',null,{'aria-label':'Financial reporting period'}),symbol=el(d,'input',null,{'aria-label':'US ticker or SEC CIK',maxlength:'30',autocomplete:'off',placeholder:'US ticker or SEC CIK'}),run=el(d,'button','Load public data',{type:'submit'}),file=el(d,'input',null,{type:'file',accept:'.json,application/json','aria-label':'Open local SEC company facts or submissions JSON'});
 const addOption=(sel,val,name)=>{const n=el(d,'option',name,{value:val});sel.append(n)};
 Object.entries(kinds).forEach(([v,n])=>addOption(kind,v,n));addOption(period,'annual','Annual');addOption(period,'quarterly','Quarterly');
 const cls=String(hooks.chart?.()?.class||''),chartSymbol=String(hooks.chart?.()?.symbol||'');symbol.value=/^(crypto|forex)$/i.test(cls)?'':chartSymbol.replace(/^(NASDAQ|NYSE|AMEX|NYSEARCA):/i,'');
 const about=el(d,'p','Free primary sources. Only the company you request is sent to the public-data service; local SEC files never leave this device.');
 const labelFile=el(d,'label','Open local SEC JSON instead ');labelFile.append(file);
 const source=(title,url)=>{const a=el(d,'a',title,{href:url,target:'_blank',rel:'noopener noreferrer',referrerpolicy:'no-referrer'});return a};
 const clear=()=>{seq++;ctrl?.abort();ctrl=null;run.disabled=false;out.replaceChildren();status.textContent=''};
 function mode(){clear();const report=kind.value,financial=Boolean(fields[report]),company=financial||report==='filings';
   symbol.hidden=!company;period.hidden=!financial;labelFile.hidden=!company;links.replaceChildren();
   links.append(report==='news'?source('Official Fed press releases',FED+'/newsevents/pressreleases.htm'):report==='calendar'?source('Official BLS release calendar',BLS+'/schedule/'):source('Find this issuer on SEC EDGAR',SEC+'/edgar/search/#/q='+encodeURIComponent(symbol.value.trim())));
   if(company)links.append(' · ',source('Get SEC JSON files',SEC+'/search-filings/edgar-application-programming-interfaces'));
   if(uploaded&&company)renderLocal();
 }
 function financialView(doc){
   const rows=doc.rows||[];if(!rows.length){out.append(el(d,'p','No supported facts were reported for this statement and period. Open the original filing for the complete statement.'));return}
   out.append(el(d,'h4',doc.issuer+' · '+kinds[doc.kind]));
   const fmt=new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:2});
   const keys=Object.keys(fields[doc.kind]);
   const disclosure=el(d,'p','Selected reported line items, not every line of the filing. Dashes mean not reported; values are not converted between currencies.');out.append(disclosure);
   const unit=rows[0].unit;const field=keys.find(k=>rows.some(r=>Number.isFinite(r.values[k]?.value)));
   if(field){const series=rows.filter(r=>r.unit===unit&&Number.isFinite(r.values[field]?.value)).slice(0,8).reverse();
     if(series.length>=2){const ns='http://www.w3.org/2000/svg',svg=d.createElementNS(ns,'svg'),line=d.createElementNS(ns,'polyline'),values=series.map(r=>r.values[field].value),lo=Math.min(...values),hi=Math.max(...values);
       svg.setAttribute('viewBox','0 0 320 60');svg.setAttribute('role','img');svg.setAttribute('aria-label',fields[doc.kind][field]+' trend in '+unit+' from '+series[0].end+' to '+series.at(-1).end);svg.setAttribute('width','100%');svg.setAttribute('height','64');
       line.setAttribute('points',values.map((v,i)=>(4+i*312/(values.length-1))+','+(lo===hi?30:55-50*(v-lo)/(hi-lo))).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');svg.append(line);out.append(el(d,'p',fields[doc.kind][field]+' · '+unit),svg);
     }
   }
   for(const r of rows.slice(0,8)){const section=el(d,'details');section.open=out.querySelector('details')===null;section.append(el(d,'summary',r.end+' · '+r.unit));
     const dl=el(d,'dl');for(const k of keys){const v=r.values[k]?.value;dl.append(el(d,'dt',fields[doc.kind][k]),el(d,'dd',Number.isFinite(v)?fmt.format(v)+' '+r.unit:'—'))}section.append(dl,el(d,'small','Latest source filing for this row: '+r.filed));if(safe(r.link,SEC))section.append(' · ',source('Original filing',r.link));out.append(section)
   }
 }
 function present(doc,what){out.replaceChildren();if(fields[what])financialView(doc);else{
    const unit=what==='news'?FED:what==='calendar'?BLS:SEC, rows=doc.rows||[];
    if(!rows.length)out.append(el(d,'p','No records reported by this source.'));
    for(const r of rows){const u=safe(r.url,unit);if(!u||!r.title)continue;const article=el(d,'p');article.append(el(d,'small',String(r.date)+' · '),source(r.title,u));out.append(article)}
   }}
 async function renderLocal(){const ticket=++seq;try{const P=await import('./public-research-data.js');if(ticket!==seq||disposed)return;const k=kind.value;
   const doc=fields[k]?P.statements(uploaded,k,period.value):P.filings(uploaded,uploaded?.cik);present(doc,k);status.textContent='Local SEC file · '+String(doc.issuer||'')+'. No upload.';}catch{if(ticket===seq)status.textContent='This file does not match the selected report. Choose company facts for statements or submissions for filings.'}}
 async function request(path,signal){const res=await fetch('/public-research/'+path,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});const data=await res.json().catch(()=>({}));if(!res.ok||data.error)throw Error(data.error||'Public source unavailable. Use its official link.');return data}
 kind.addEventListener('change',mode);period.addEventListener('change',mode);symbol.addEventListener('input',()=>{uploaded=null;file.value='';mode()});
 file.addEventListener('change',async()=>{clear();const picked=file.files?.[0];if(!picked)return;const token=seq;try{if(picked.size>24*1024*1024)throw Error('Maximum local SEC file size is 24 MiB.');const raw=JSON.parse(await picked.text());if(token!==seq||disposed)return;uploaded=raw;out.replaceChildren();await renderLocal();}catch(e){if(token===seq)status.textContent=e.message==='Maximum local SEC file size is 24 MiB.'?e.message:'Could not read SEC JSON.'}});
 form.addEventListener('submit',async ev=>{ev.preventDefault();clear();const k=kind.value,token=seq;uploaded=null;file.value='';
   ctrl=new AbortController();const signal=ctrl.signal;run.disabled=true;status.textContent='Loading free public records…';
   try{let path=k;
     if(fields[k]||k==='filings'){const sym=symbol.value.trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(sym))throw Error('Enter a US ticker or SEC CIK for this report.');
       const issuer=await request('issuer?symbol='+encodeURIComponent(sym),signal);
       if(!/^\d{10}$/.test(issuer.cik))throw Error('Issuer lookup unavailable.');
       // Pause between the two voluntary SEC calls to respect its global access budget.
       await new Promise(r=>setTimeout(r,300));if(signal.aborted)return;
       path=(fields[k]?'financials':'filings')+'?cik='+issuer.cik+'&statement='+(fields[k]?k:'income')+'&period='+period.value;
     }
     const data=await request(path,signal);if(token!==seq||disposed)return;present(data,k);
     status.textContent=k==='news'?'Source: US Federal Reserve · publication times UTC.':k==='calendar'?'Source: US Bureau of Labor Statistics · dates and times as published.':'Source: SEC EDGAR · issuer filings, not forecasts.';
   }catch(e){if(token===seq&&!disposed)status.textContent=String(e.message||'Public source unavailable.').slice(0,180)}
   finally{if(token===seq)run.disabled=false}
 });
 controls.append(kind,symbol,period,run);controls.className='research-fin-controls';form.append(controls);
 fragment.append(about,form,status,out,links,labelFile);host.replaceChildren(fragment);mode();
 return ()=>{disposed=true;seq++;ctrl?.abort();host.classList.remove('research-public-data')};
}
root.TradeItFundamentals=Object.freeze({mount,safe});
})(typeof window==='undefined'?globalThis:window);
