/* Offline issuer/ticker lookup. No market data, user credentials or network calls. */
(function(root){'use strict';
const etfs=[
 ['VOO','Vanguard S&P 500 ETF'],['SPY','SPDR S&P 500 ETF Trust'],['IVV','iShares Core S&P 500 ETF'],['QQQ','Invesco QQQ Trust','Nasdaq'],['QQQM','Invesco NASDAQ 100 ETF','Nasdaq'],['VTI','Vanguard Total Stock Market ETF'],['VT','Vanguard Total World Stock ETF'],['VXUS','Vanguard Total International Stock ETF','Nasdaq'],['BND','Vanguard Total Bond Market ETF','Nasdaq'],['AGG','iShares Core U.S. Aggregate Bond ETF'],['IWM','iShares Russell 2000 ETF'],['DIA','SPDR Dow Jones Industrial Average ETF'],['GLD','SPDR Gold Shares'],['SLV','iShares Silver Trust'],['TLT','iShares 20+ Year Treasury Bond ETF','Nasdaq'],['EEM','iShares MSCI Emerging Markets ETF'],['EFA','iShares MSCI EAFE ETF'],['XLK','Technology Select Sector SPDR Fund'],['XLF','Financial Select Sector SPDR Fund'],['XLE','Energy Select Sector SPDR Fund'],['SCHD','Schwab U.S. Dividend Equity ETF'],['VUSA.L','Vanguard S&P 500 UCITS ETF','LSE'],['CSPX.L','iShares Core S&P 500 UCITS ETF','LSE'],['VWCE.DE','Vanguard FTSE All-World UCITS ETF','Xetra'],['IWDA.AS','iShares Core MSCI World UCITS ETF','Euronext Amsterdam'],['CHSPI.SW','iShares Core SPI ETF (CH)','SIX']];
const intl={
 SIX:['NESN.SW:Nestlé','NOVN.SW:Novartis','ROG.SW:Roche Holding','RO.SW:Roche Holding','UBSG.SW:UBS Group','ABBN.SW:ABB','ZURN.SW:Zurich Insurance Group','SREN.SW:Swiss Re','CFR.SW:Compagnie Financière Richemont','SIKA.SW:Sika','GIVN.SW:Givaudan','LONN.SW:Lonza Group','HOLN.SW:Holcim','SCMN.SW:Swisscom','ALC.SW:Alcon','SLHN.SW:Swiss Life Holding','PGHN.SW:Partners Group','GEBN.SW:Geberit','SGSN.SW:SGS','LOGN.SW:Logitech International','SIKA.SW:Sika','SOON.SW:Sonova Holding','LISN.SW:Chocoladefabriken Lindt & Sprüngli','UHR.SW:Swatch Group'],
 'Euronext Paris':['MC.PA:LVMH Moët Hennessy Louis Vuitton','OR.PA:L’Oréal','AI.PA:Air Liquide','AIR.PA:Airbus','TTE.PA:TotalEnergies','SAN.PA:Sanofi','SU.PA:Schneider Electric','BNP.PA:BNP Paribas','RMS.PA:Hermès International','SAF.PA:Safran','DSY.PA:Dassault Systèmes','BN.PA:Danone','CAP.PA:Capgemini','CS.PA:AXA','DG.PA:Vinci','KER.PA:Kering','ORA.PA:Orange','LR.PA:Legrand','SGO.PA:Saint-Gobain'],
 Xetra:['SAP.DE:SAP','SIE.DE:Siemens','ALV.DE:Allianz','DTE.DE:Deutsche Telekom','BMW.DE:BMW Bayerische Motoren Werke','VOW3.DE:Volkswagen','BAS.DE:BASF','RHM.DE:Rheinmetall','ADS.DE:Adidas','DHL.DE:DHL Group'],
 'Euronext Amsterdam':['ASML.AS:ASML Holding','INGA.AS:ING Groep','AD.AS:Ahold Delhaize','HEIA.AS:Heineken','PHIA.AS:Philips'],
 LSE:['SHEL.L:Shell','AZN.L:AstraZeneca','HSBA.L:HSBC Holdings','ULVR.L:Unilever','BP.L:BP','GSK.L:GSK','VOD.L:Vodafone'],
 Milan:['ENEL.MI:Enel','ENI.MI:Eni','ISP.MI:Intesa Sanpaolo','UCG.MI:UniCredit','RACE.MI:Ferrari'],
 Madrid:['ITX.MC:Inditex','SAN.MC:Banco Santander','IBE.MC:Iberdrola','BBVA.MC:Banco Bilbao Vizcaya Argentaria'],
 Tokyo:['7203.T:Toyota Motor','6758.T:Sony Group','7974.T:Nintendo'], HKEX:['0700.HK:Tencent Holdings','9988.HK:Alibaba Group']
};
const aliases={GOOGL:'google',GOOG:'google',META:'facebook instagram',BRK_B:'buffett berkshire hathaway class b',TSLA:'tesla motors',AMZN:'amazon',NVDA:'nvidia',AAPL:'apple iphone',MSFT:'microsoft','NESN.SW':'nestle suisse', 'MC.PA':'lvmh louis vuitton', 'OR.PA':'loreal', 'ROG.SW':'roche suisse'};
const fold=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
let index;
function build(){const map=new Map();function add(s,n,e,t='Equity',priority=1){if(!s||map.has(s))return;const name=fold(n),alias=fold(aliases[s]||aliases[s.replace('-','_')]);map.set(s,{s,n,e,t,name,base:fold(s),alias,priority});}
 for(const [s,n,e] of etfs)add(s,n,e||'NYSE Arca','ETF',0);
 for(const [e,rows] of Object.entries(intl))for(const row of rows){const [s,n]=row.split(':');add(s,n,e,'Equity',0);}
 for(const [s,n,e] of root.TradeItStockDirectory||[])add(s,n,e,'Equity',e==='OTC'?3:1);
 return map;}
function find(q){q=String(q||'').trim().slice(0,80);if(!q)return[];index||=build();const upper=q.toUpperCase(),normal=fold(q),words=normal.split(' ');if(!normal)return [];
 const cand=[];for(const r of index.values()){let score;if(r.s===upper||r.s===upper.replace(/\.([AB])$/,'-$1'))score=0;
 else if(r.name===normal||r.alias===normal)score=1;
 else if(r.name.startsWith(normal+' ')||r.alias.startsWith(normal+' '))score=2;
 else if(r.s.split('.')[0]===upper)score=3;
 else if(r.s.startsWith(upper))score=4;
 else if(r.name.startsWith(normal)||r.alias.startsWith(normal))score=5;
 else if(words.every(w=>(r.name+' '+r.alias).split(' ').some(v=>v.startsWith(w))))score=6;
 else if(normal.length>=3&&(r.name.includes(normal)||r.alias.includes(normal)))score=7;
 else continue;cand.push([score,r]);}
 cand.sort((a,b)=>a[0]-b[0]||a[1].priority-b[1].priority||a[1].s.length-b[1].s.length||a[1].s.localeCompare(b[1].s));
 const out=cand.slice(0,14).map(([,r])=>({s:r.s,n:r.n,t:r.t,e:r.e}));
 // An exact, syntactically plausible symbol absent from the directory is not a verified listing.
 if(!out.length&&/^(?:[A-Z][A-Z0-9-]{0,6}|[0-9]{3,5})\.[A-Z]{1,3}$|^[A-Z][A-Z0-9-]{0,5}$/.test(upper))out.push({s:upper,n:'Try ticker '+upper+' · unverified listing',t:'Equity',e:''});
 return out;}
root.TradeItStockSearch=Object.freeze({find});
})(window);
