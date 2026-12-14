/* TradeIt Sites: same-origin market relay; workspace saved on this device. */
window.TD = (() => {
  "use strict";

  const TF_STOCK = ["15m", "30m", "1h", "4h", "1d", "1wk", "1mo"];
  const TF_FOREX = ["1h","4h","1d","1wk","1mo"];
  const TF_CRYPTO = ["15m", "30m", "1h", "4h", "1d", "1w", "1M"];
  const DATA_PREFIX = "tradeit.workspace.v1:";
  function dataRoot() { return ""; }

  async function fetchJson(url, ms = 12000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, {signal: ctrl.signal, cache:"no-store"});
      const data = await res.json();
      if (!res.ok || !data) throw new Error(data?.error || "Market data is unavailable");
      return data;
    } finally { clearTimeout(timer); }
  }

  // A quote suffix alone does not make a fiat pair crypto. Keep venue
  // qualifiers, including when a provider spells a pair BTC-EUR or BTC/EUR.
  const coinVenue=/^(?:BINANCE|BITSTAMP|COINBASE|KRAKEN|BYBIT|OKX|GEMINI|BITFINEX|MEXC|KUCOIN)$/;
  const coinPair=/^([A-Z0-9]{2,12}?)[/-]?(USDT|USDC|BUSD|USD|BTC|ETH|BNB|EUR|GBP|CHF|JPY)$/;
  const fiatBase=new Set("EUR USD CHF GBP JPY CAD AUD NZD CNY SEK NOK DKK PLN BRL CZK HKD HUF IDR ILS INR ISK KRW MXN MYR PHP RON SGD THB TRY ZAR".split(" "));
  const liquid=[["BTC","Bitcoin"],["ETH","Ethereum"],["SOL","Solana"],["XRP","XRP"],["ADA","Cardano"],["DOGE","Dogecoin"],["LTC","Litecoin"],["LINK","Chainlink"],["AVAX","Avalanche"],["BCH","Bitcoin Cash"]];
  function cryptoListing(sym) {
    const parts=String(sym||"").toUpperCase().split(":");
    if(parts.length>2||(parts.length===2&&!coinVenue.test(parts[0])))return null;
    const venue=parts.length===2?parts[0]:"",pair=coinPair.exec(parts.at(-1));
    if(!pair||pair[1]===pair[2]||(!venue&&fiatBase.has(pair[1])&&fiatBase.has(pair[2])))return null;
    return {venue,base:pair[1],quote:pair[2],id:(venue?venue+":":"")+pair[1]+pair[2]};
  }
  // Former search/import versions recorded some spot pairs as stocks. Fix
  // the display class only; IDs key local drawings, flags and group membership.
  let verifiedEquities;
  function restoredClass(sym, cls) {
    if(cls&&cls!=="stock")return cls;
    const pair=cryptoListing(sym);
    if(!pair)return cls;
    if(pair.venue)return "crypto";
    if(!liquid.some(([code])=>code===pair.base))return cls;
    verifiedEquities ||= new Set((window.TradeItStockDirectory||[]).map(([code])=>code));
    return verifiedEquities.has(sym)?cls:"crypto";
  }
  function isCrypto(sym, cls) {
    if(cls)return cls==="crypto";
    return !!cryptoListing(sym)|| (String(sym||"").includes(":")&&coinVenue.test(sym.split(":")[0]));
  }
  // Compare, saved layouts, widgets and native feeds use different spellings
  // for the same interval. Translate at the feed boundary, never downsample to D.
  function marketInterval(cls, interval) {
    if(interval==="1wk"||interval==="1w")return cls==="crypto"?"1w":"1wk";
    if(interval==="1mo"||interval==="1M")return cls==="crypto"?"1M":"1mo";
    return interval;
  }

  /** Indice Yahoo : symbole préfixé « ^ » (^GSPC, ^FCHI, ^GDAXI…). */
  function isIndex(sym) {
    return /^\^/.test(sym || "");
  }

  /** Paire de change Yahoo : suffixe « =X » (EURCHF=X, USDCHF=X). */
  function isForex(sym, cls) {
    return cls === "forex" || /^[A-Z]{3,6}=X$/.test(sym || "");
  }

  /** Yahoo note USD/CHF « CHF=X » (3 lettres) : on normalise en « USDCHF=X »
      pour que le symbole affiché soit explicite. Les paires à 6 lettres
      (EURCHF=X) sont déjà au bon format. */
  function mapForex(sym) {
    const m = /^([A-Z]{3})=X$/.exec(sym || "");
    return m ? "USD" + m[1] + "=X" : sym;
  }

  /** Paires servies par Bitstamp (toutes les …USD et …BTC, historique 2012)
      — les autres restent sur Binance. */
  function isBitstamp(sym) {
    return /^[A-Z]{3,10}(USD|BTC)$/.test(sym || "") &&
      !["EURUSD", "GBPUSD", "SGDUSD", "USDUSD"].includes(sym);
  }

  function mapCrypto(sym) { return cryptoListing(sym)?.id || String(sym||""); }

  /** Recherche de symboles (Yahoo v1/finance/search, relayée /s). */
  function search(q) {
    const value=String(q||"").trim().slice(0,80);
    const t=value.toUpperCase();
    const currencies=window.TradeItForexSearch?.find(value)||[];
    const equities=window.TradeItStockSearch?.find(value)||[];
    const crypto=liquid.flatMap(([code,name])=>[code,code+"USDT",code+"USD",name.toUpperCase()].includes(t)?
      [{s:code+(t===code+"USD"?"USD":"USDT"),n:name+" / "+(t===code+"USD"?"USD":"Tether"),t:"CRYPTO",e:t===code+"USD"?"Bitstamp":"Binance"}]:[]);
    const fiatExact=currencies.find(r=>r.s===t || r.s.replace("=X","")===t.replace(/[ /-]/g,""));
    const pair=cryptoListing(t);
    const verifiedStock=equities.some(r=>r.s===t&&r.e);
    // Do not let the stock directory's synthetic "try ticker" result
    // shadow a supported pair, or turn a confirmed equity into a token.
    if(pair&&!fiatExact&&(!verifiedStock||pair.venue)){
      const name=liquid.find(([code])=>code===pair.base)?.[1]||pair.base;
      if(!crypto.some(row=>row.s===pair.id))
        crypto.unshift({s:pair.id,n:name+" / "+pair.quote,t:"CRYPTO",e:pair.venue||""});
    }
    const filteredEquities=pair?equities.filter(r=>r.s!==t||r.e):equities;
    const local=fiatExact?[fiatExact,...currencies.filter(r=>r!==fiatExact),...filteredEquities,...crypto]:[...crypto,...currencies,...filteredEquities];
    const unique=rows=>{const seen=new Set();return rows.filter(r=>r?.s&&!seen.has(r.s)&&(seen.add(r.s),true)).slice(0,12);};
    if(local.length)return Promise.resolve({ok:true,results:unique(local)});
    const direct=/^(?:[A-Z0-9]{2,14}:)?[A-Z][A-Z0-9.-]{0,19}$/.test(t)&&!/\.$/.test(t);
    const ticker={s:t,n:"Try ticker "+t+" · unverified listing",t:isCrypto(t)?"CRYPTO":"EQUITY",e:""};
    return fetchJson(dataRoot()+"/s?q="+encodeURIComponent(value),2000)
      .then(res=>({ok:true,results:unique([...(res.results||[]),...(direct?[ticker]:[])])}))
      .catch(()=>({ok:true,results:direct?[ticker]:[]}));
  }

  /** Bougies Yahoo (actions/ETF/indices) — /q/<SYM>?interval=[&range=].
      La période max est clampée côté serveur selon l'intervalle. */
  function yahoo(sym, interval, ms) {
    return fetchJson(dataRoot() + "/q/" + encodeURIComponent(sym) + "?interval=" + interval, ms || 30000);
  }

  /** Bougies Binance (crypto) — /b/<SYM>?interval=&limit= (1000 max). */
  function binance(sym, interval, limit, ms) {
    return fetchJson(dataRoot() + "/b/" + encodeURIComponent(sym)
      + "?interval=" + interval + "&limit=" + (limit || 1000), ms || 30000);
  }

  const alphaVault = window.TradeItKeyVault.open();
  const ALPHA_FUNCTION = {"1d":"TIME_SERIES_DAILY","1wk":"TIME_SERIES_WEEKLY","1mo":"TIME_SERIES_MONTHLY"};
  const alphaKeyReady = alphaVault.ready;
  const alphaKey = alphaVault.get;
  const setAlphaKey = alphaVault.set;
  async function testAlphaKey() {
    await alphaKeyReady();
    const key=alphaKey();
    if(!key)throw Error("Save a key before testing.");
    await alphaCandles("IBM","1d",key);
  }
  async function alphaCandles(sym, interval, key) {
    const query = new URL("https://www.alphavantage.co/query");
    query.search = new URLSearchParams({function:ALPHA_FUNCTION[interval],symbol:sym,apikey:key});
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    let j;
    try {
      const response = await fetch(query,{signal:ctrl.signal,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});
      if (!response.ok) throw new Error("Alpha Vantage is unavailable");
      j = await response.json();
    } catch {
      throw new Error("Alpha Vantage is unavailable");
    } finally { clearTimeout(timer); }
    const series = Object.entries(j || {}).find(([label,value])=>/time series/i.test(label)&&typeof value==="object")?.[1];
    if (!series) throw new Error("Alpha Vantage returned no data. Check the key, symbol or usage limit.");
    const bars = Object.entries(series).flatMap(([day,b])=>{
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !b) return [];
      const [t,o,h,l,c,v] = [Date.parse(day+"T00:00:00Z")/1000, ...["1. open","2. high","3. low","4. close","5. volume"].map(k=>Number(b[k]))];
      return [t,o,h,l,c,v].every(Number.isFinite) && v>=0 && h>=Math.max(o,c) && l<=Math.min(o,c) ? [{t,o,h,l,c,v}] : [];
    }).sort((a,b)=>a.t-b.t).slice(-2500);
    if (!bars.length) throw new Error("Alpha Vantage returned no chart data");
    return {ok:true,symbol:sym,interval,source:"Alpha Vantage",asOf:bars.at(-1).t,bars};
  }
  function marketBars(j,requested=j.symbol) {
    if (!j.ok || !Array.isArray(j.bars) || !j.bars.length) throw new Error(j.error || "Market data is unavailable");
    return {
      meta:{symbol:requested,listing:window.TradeItPortfolioChartPosition?.identity(j)||null,currency:j.currency || "",interval:j.interval,range:j.range,source:j.source,asOf:j.asOf,referenceOnly:j.referenceOnly===true},
      bars:j.bars.map(b=>({timestamp:b.t*1000,open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v}))
    };
  }
  async function loadCandles(sym, cls, interval, {keylessOnly=false}={}) {
    const crypto = isCrypto(sym,cls);
    interval=marketInterval(crypto?"crypto":cls,interval);
    if (isForex(sym,cls) && !sym.includes(":") && window.TradeItForex) return marketBars(await window.TradeItForex.candles(sym,interval,yahoo),sym);
    if(sym.includes(":")){
      if(crypto&&window.TradeItBrowserMarket)return marketBars(await window.TradeItBrowserMarket.crypto(mapCrypto(sym),interval,1000),sym);
      if(cls==="stock"||cls==="etf"){
        const listings=window.TradeItPortfolioChartPosition,candidate=listings?.candidate(sym);
        if(candidate){
          const j=await yahoo(candidate,interval,3500);
          if(listings.identity(j)?.qualified===sym)return marketBars(j,sym);
        }
      }
      throw new Error("Chart history is unavailable for this exact venue. Its quote may still be available.");
    }
    if(!crypto&&!keylessOnly)await alphaKeyReady();
    const s = crypto ? mapCrypto(sym) : sym;
    try {
      return marketBars(await (crypto ? binance(s,interval,isBitstamp(s)?6000:1000,45000) : yahoo(sym,interval,3500)),sym);
    } catch (primaryError) {
      if (crypto && window.TradeItBrowserMarket) return marketBars(await window.TradeItBrowserMarket.crypto(s,interval,1000),sym);
      if (keylessOnly) throw primaryError;
      const key = alphaKey();
      if (!key || crypto || isIndex(sym) || isForex(sym,cls) || !Object.hasOwn(ALPHA_FUNCTION,interval) || !/^[a-z0-9.\-]{1,25}$/i.test(sym)) throw primaryError;
      return marketBars(await alphaCandles(sym,interval,key));
    }
  }

  /** Cotations en lot pour la watchlist — /wl?s=<actions,ETF>&x=<crypto>.
      Renvoie {ok, quotes: {SYM: {p, chg, t} | null}} (null = indisponible) :
      p = dernière clôture, chg = variation vs clôture précédente (1j). */
  async function loadQuotes(stocks=[],crypto=[]) {
    const quotes=Object.create(null), jobs=[], seen=new Set(), api=window.TradeItBrowserMarket;
    for(const [items,isCoin] of [[stocks||[],false],[crypto||[],true]])for(const id of items){
      if(typeof id!=="string"||seen.has(id))continue;seen.add(id);quotes[id]=null;
      if(!/^(?:[A-Z0-9][A-Z0-9_]{1,15}:)?\^?[A-Z0-9][A-Z0-9._=!-]{0,24}$/.test(id))continue;
      jobs.push({id,key:isCoin?mapCrypto(id):id,isCoin});
    }
    const sec=v=>Number.isFinite(+v)&&+v>0&&+v<1e11?Math.floor(+v):null;
    const keep=(id,q,source)=>{if(Number.isFinite(q?.p)&&q.p>0)quotes[id]={p:q.p,chg:Number.isFinite(q.chg)?q.chg:null,t:sec(q.t),source:q.source||source,...(q.currency?{currency:q.currency}:{}),...(q.candle?{candle:true}:{}),...(source==="ECB via Frankfurter · reference rate"?{referenceOnly:true}:{}),...(!sec(q.t)?{timeNote:"Provider did not report a quote timestamp"}:{})};};
    const relayJobs=jobs.filter(j=>j.key.includes(':')||!isForex(j.key));
    for(let off=0;off<relayJobs.length;off+=15){
      const page=relayJobs.slice(off,off+15),params=["s","x"].map((v,i)=>v+"="+encodeURIComponent(page.filter(j=>+j.isCoin===i).map(j=>j.key).join(","))).join("&");
      try{const result=await fetchJson(dataRoot()+"/wl?"+params,12000);for(const j of page)keep(j.id,result.quotes?.[j.key],"market relay");}catch{}
    }
    const missing=jobs.filter(j=>!quotes[j.id]);let head=0;
    await Promise.all(Array.from({length:Math.min(5,missing.length)},async()=>{while(head<missing.length){
      const {id,key,isCoin}=missing[head++];
      try{
        if(!key.includes(":")&&isForex(key)&&window.TradeItForex){keep(id,await window.TradeItForex.quote(key),"ECB via Frankfurter · reference rate");continue;}
        if(isCoin&&api){try{
          if(api.cryptoQuote){keep(id,await api.cryptoQuote(key),"exchange");if(quotes[id])continue;}
        }catch{}
        try{const {bars,source}=await api.crypto(key,"1d",2), a=bars.at(-1),b=bars.at(-2);if(a){keep(id,{p:a.c,t:a.t,candle:true,chg:b?.c?a.c/b.c-1:null},source);continue;}}catch{}}
        if(api){const q=await api.info(key);if(q?.ok)keep(id,{p:q.price,chg:q.change,t:q.t,currency:q.currency},q.tv?q.source+":"+q.tv.split(":")[0]:q.source);}
      }catch{}
    }}));return {ok:true,quotes};
  }

  // No accounts or private data on the public host.
  const workspace=window.TradeItWorkspaceStore?.open();
  function store(){if(!workspace)throw new Error("Workspace storage unavailable");return workspace;}
  async function postSave(file,content,guard){return store().write(file,content,guard);}
  async function getSave(file){return store().read(file);}
  function exportWorkspace(options){return store().backup(options);}

  // ── fichier « valeur » : UN FICHIER PAR SYMBOLE ───────────────
  // data/drawings/<SYM>.json →
  //   { "symbol": "AAPL", "notes": "…",
  //     "tf": { "1d": [dessins], "4h": [dessins], … } }
  // Dessins du symbole (par timeframe) + autres infos (notes…).
  // Remplace l'ancien format <SYM>__<TF>.json (migration one-shot
  // via migrateValueFile si le nouveau fichier n'existe pas).
  function emptyValueFile(sym) {
    return { symbol: sym, notes: "", tf: {} };
  }
  /** Charge le fichier valeur d'un symbole (null si absent). */
  function loadValueFile(sym) {
    return getSave("drawings/" + sym + ".json");
  }
  /** Enregistre le fichier valeur entier (moteur 8805). */
  function saveValueFile(sym, obj) {
    return postSave("drawings/" + sym + ".json", JSON.stringify(obj, null, 2));
  }
  /** Migration one-shot : anciens fichiers <SYM>__<TF>.json →
      nouveau fichier par valeur (si celui-ci n'existe pas). */
  function migrateValueFile(sym, cls) {
    const tfs = isCrypto(sym, cls) ? TF_CRYPTO : TF_STOCK;
    const obj = emptyValueFile(sym);
    return Promise.all(tfs.map(tf =>
      getSave("drawings/" + sym + "__" + tf + ".json")
        .then(j => {
          // fichiers legacy (par TF) → dessins partagés (clé « * »,
          // 12/11/2026) — fusion dédupliée par id
          if (Array.isArray(j) && j.length) {
            obj.tf["*"] = obj.tf["*"] || [];
            j.forEach(d => {
              if (d && d.id && !obj.tf["*"].some(x => x.id === d.id)) obj.tf["*"].push(d);
            });
          }
        })
    )).then(() => {
      // Merely opening a chart must not create an empty persistent file.
      // A real deletion still writes an empty canonical file as a tombstone.
      if (obj.tf["*"]?.length) return saveValueFile(sym, obj);
    }).then(() => obj);
  }

  /** Temps local lisible (ts en secondes epoch). */
  function tsFr(tsSec) {
    if (!tsSec) return "";
    const d = new Date(tsSec * 1000);
    const p = n => String(n).padStart(2, "0");
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + String(d.getFullYear()).slice(2)
      + " " + p(d.getHours()) + "h" + p(d.getMinutes());
  }

  return {
    TF_STOCK, TF_CRYPTO, TF_FOREX,
    dataRoot, fetchJson,
    cryptoListing, restoredClass, marketInterval, isCrypto, isIndex, isForex, isBitstamp, mapCrypto, mapForex,
    search, yahoo, binance,
    loadCandles, loadQuotes, alphaKeyReady, alphaKeyMode:alphaVault.mode, setAlphaKey, testAlphaKey, postSave, getSave, exportWorkspace, applyWorkspaceRestore:changes=>store().applyRestore(changes),
    legacyWatchlistBackup:()=>store().legacyWatchlistBackup(), recoverInvalidLegacyWatchlist:preview=>store().recoverInvalidLegacyWatchlist(preview), tsFr,
    emptyValueFile, loadValueFile, saveValueFile, migrateValueFile
  };
})();
