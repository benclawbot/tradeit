/* Section metadata is a sidecar; legacy watchlists remain arrays of ticker objects.
 * Operations return new values and never mutate preferences, ticker entries or inputs. */
(function(root){
  "use strict";
  const MAX_SECTIONS=60, MAX_NAME=48;
  const str=v=>typeof v==="string"?v:"";
  const label=v=>Array.from(str(v).normalize("NFC").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim()).slice(0,MAX_NAME).join("");
  const sid=v=>/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(str(v))?v:"";
  const tick=v=>/^[A-Za-z0-9^][A-Za-z0-9.!_=^:/-]{0,63}$/.test(str(v))&&v!=="constructor"&&v!=="prototype"?v:"";
  function normalize(meta,tickers){
    const sections=[],ids=new Set(),labels=new Set();
    if(Array.isArray(meta?.sections))for(const s of meta.sections){
      const id=sid(s?.id),name=label(s?.name),lower=name.toLowerCase();
      if(id&&name&&!ids.has(id)&&!labels.has(lower)){
        sections.push({id,name});ids.add(id);labels.add(lower);if(sections.length>=MAX_SECTIONS)break;
      }
    }
    const byTicker=Object.create(null),allowed=Array.isArray(tickers)?new Set(tickers.map(t=>t?.id)):null;
    if(meta?.byTicker&&typeof meta.byTicker==="object"&&!Array.isArray(meta.byTicker)){
      for(const [k,v] of Object.entries(meta.byTicker))if(tick(k)&&ids.has(v)&&(!allowed||allowed.has(k)))byTicker[k]=v;
    }
    return {sections,byTicker};
  }
  function create(meta,value){
    const m=normalize(meta),name=label(value);
    if(!name||m.sections.length>=MAX_SECTIONS||m.sections.some(s=>s.name.toLowerCase()===name.toLowerCase()))return m;
    let n=1;const used=new Set(m.sections.map(s=>s.id));while(used.has('sec-'+n))n++;
    m.sections.push({id:'sec-'+n,name});return m;
  }
  function rename(meta,id,value){
    const m=normalize(meta),name=label(value),s=m.sections.find(s=>s.id===id);
    if(s&&name&&!m.sections.some(s=>s.id!==id&&s.name.toLowerCase()===name.toLowerCase()))s.name=name;
    return m;
  }
  function remove(meta,id){
    const m=normalize(meta);m.sections=m.sections.filter(s=>s.id!==id);
    for(const k of Object.keys(m.byTicker))if(m.byTicker[k]===id)delete m.byTicker[k];
    return m;
  }
  function assign(meta,tickerId,sectionId){
    const m=normalize(meta);if(!tick(tickerId))return m;
    if(sectionId==="")delete m.byTicker[tickerId];
    else if(m.sections.some(s=>s.id===sectionId))m.byTicker[tickerId]=sectionId;
    return m;
  }
  const forget=(meta,tickerId)=>assign(meta,tickerId,"");
  function moveSection(meta,id,delta){
    const m=normalize(meta),i=m.sections.findIndex(s=>s.id===id),j=i+Math.sign(delta);
    if(i>=0&&Number.isInteger(j)&&j>=0&&j<m.sections.length)[m.sections[i],m.sections[j]]=[m.sections[j],m.sections[i]];
    return m;
  }
  function moveTicker(tickers,meta,tickerId,delta){
    const a=Array.isArray(tickers)?tickers.slice():[],dir=Math.sign(delta),i=a.findIndex(t=>t?.id===tickerId);
    if(i<0||(dir!==1&&dir!==-1))return a;
    const {byTicker}=normalize(meta,a),id=byTicker[tickerId]||"";
    for(let j=i+dir;j>=0&&j<a.length;j+=dir)if((byTicker[a[j]?.id]||"")===id){[a[i],a[j]]=[a[j],a[i]];break;}
    return a;
  }
  function groups(tickers,meta){
    const a=Array.isArray(tickers)?tickers:[],m=normalize(meta,a);
    const list=[{id:"",name:"Ungrouped",tickers:[]},...m.sections.map(s=>({...s,tickers:[]}))],byId=new Map(list.map(g=>[g.id,g]));
    for(const t of a)if(t&&typeof t.id==="string")byId.get(m.byTicker[t.id]||"").tickers.push(t);
    return list;
  }
  root.TradeItWatchlistModel=Object.freeze({normalize,create,rename,remove,assign,forget,moveSection,moveTicker,groups,MAX_SECTIONS,MAX_NAME});
})(typeof window!=="undefined"?window:globalThis);
