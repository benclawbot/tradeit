// Offline discovery for the currencies published by the ECB through Frankfurter.
// Include only current fixings, not retired currencies, commodities or crypto.
(function(host){
'use strict';
const rows=[
['EUR','Euro','euros'],['USD','US dollar','dollar|dollars|us dollars|american dollar|united states dollar|dollar americain'],['CHF','Swiss franc','swiss francs|franc|francs|frank|swiss frank|franc suisse|francs suisses|schweizer franken'],['GBP','British pound','pound|pounds|pound sterling|sterling|uk pound|uk pounds|british pounds|livre sterling'],['JPY','Japanese yen','yen|yen japonais'],['CAD','Canadian dollar','canadian dollars|dollar canadien'],['AUD','Australian dollar','australian dollars|aussie dollar'],['NZD','New Zealand dollar','kiwi dollar'],['CNY','Chinese yuan','yuan|renminbi|rmb'],['SEK','Swedish krona','swedish kronor'],['NOK','Norwegian krone','norwegian kroner'],['DKK','Danish krone','danish kroner'],['PLN','Polish zloty','zloty'],['BRL','Brazilian real','brazilian reais'],['CZK','Czech koruna','czech crown'],['HKD','Hong Kong dollar','hongkong dollar'],['HUF','Hungarian forint','forint'],['IDR','Indonesian rupiah','rupiah'],['ILS','Israeli new shekel','israeli shekel|shekel'],['INR','Indian rupee','rupee'],['ISK','Icelandic krona','icelandic króna'],['KRW','South Korean won','korean won'],['MXN','Mexican peso','mexican pesos'],['MYR','Malaysian ringgit','ringgit'],['PHP','Philippine peso','philippine pesos'],['RON','Romanian leu','romanian lei'],['SGD','Singapore dollar','singaporean dollar'],['THB','Thai baht','baht'],['TRY','Turkish lira','turkish lire'],['ZAR','South African rand','rand']
];
const clean=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\./g,'').trim().replace(/\s+/g,' ');
const names=new Map(),aliases=new Map();for(const [code,name,more] of rows){names.set(code,name);for(const a of [code,name,...more.split('|')])aliases.set(clean(a),code)}
const favorites=['EURCHF','USDCHF','EURUSD','GBPUSD','USDJPY','EURGBP','GBPCHF','EURJPY','USDCAD','AUDUSD','NZDUSD','USDJPY','CHFJPY'];
function result(a,b){return {s:a+b+'=X',n:names.get(a)+' / '+names.get(b),t:'CURRENCY',e:'CCY'}}
function suggest(code){const pairs=new Set(favorites.filter(p=>p.slice(0,3)===code||p.slice(3)===code));for(const other of ['EUR','USD','CHF','GBP','JPY','CAD','AUD'])if(code!==other){pairs.add(other+code);pairs.add(code+other)}return [...pairs].slice(0,8).map(p=>result(p.slice(0,3),p.slice(3)))}
function find(q){
 if(typeof q!=='string'||q.length>100)return [];let s=clean(q);if(!s)return [];
 const yahoo=s.endsWith('=x');if(yahoo)s=s.slice(0,-2).trim();const pair=(a,b)=>a&&b&&a!==b?[result(a,b)]:[];
 if(/^[a-z]{6}$/.test(s)&&names.has(s.slice(0,3).toUpperCase())&&names.has(s.slice(3).toUpperCase()))return pair(s.slice(0,3).toUpperCase(),s.slice(3).toUpperCase());
 if(yahoo)return /^[a-z]{3}$/.test(s)&&aliases.has(s)?pair('USD',aliases.get(s)):[];
 const both=s.split(/\s*(?:[\/\-:→]|\bto\b|\bvers\b|\bcontre\b)\s*/);if(both.length===2)return pair(aliases.get(both[0]),aliases.get(both[1]));
 if(both.length>2)return [];
 if(aliases.has(s))return suggest(aliases.get(s));const words=s.split(' ');for(let i=1;i<words.length;i++){let a=aliases.get(words.slice(0,i).join(' ')),b=aliases.get(words.slice(i).join(' '));if(a&&b)return pair(a,b)}
 if(['forex','currency','currencies','devises','fx'].includes(s))return [...new Set(favorites)].slice(0,8).map(p=>result(p.slice(0,3),p.slice(3)));
 // Avoid broad prefix matches on stock tickers such as EURT or crypto tickers e.g. USDT.
 if(s.length>=4&&/^[a-z ]+$/.test(s)){for(const [alias,c] of aliases){if(alias.includes(' ')&&alias.startsWith(s))return suggest(c)}}
 return []
}
host.TradeItForexSearch=Object.freeze({find});
})(window);
