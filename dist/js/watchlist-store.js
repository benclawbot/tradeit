/* Device-local list collection; the legacy lists/grouping payload still loads. */
(function(root){
  "use strict";
  const MAX_LISTS=120;
  const sanitize=name=>String(name||"").normalize("NFC").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
  const cleanName=(name,fallback)=>Array.from(sanitize(name)).slice(0,72).join("")||fallback;
  function reserve(name,names){
    const picked=cleanName(name,"Imported watchlist"), base=Array.from(picked), taken=new Set(names.map(n=>n.toLocaleLowerCase()));
    let next=picked,n=2;
    while(taken.has(next.toLocaleLowerCase())){const end=" ("+n+")";n++;next=base.slice(0,72-end.length).join("")+end;}
    return next;
  }
  function restore(saved,defaults,model){
    const valid=Array.isArray(saved?.lists);
    const lists=valid&&saved.lists.length?saved.lists.map(a=>Array.isArray(a)?a.filter(w=>w&&typeof w.id==="string"):[])
      :valid?[[]]:Array.isArray(saved?.symbols)?[saved.symbols.filter(w=>w&&typeof w.id==="string"),[],[]]:[defaults.slice(),[],[]];
    const names=lists.map((_,i)=>cleanName(saved?.listNames?.[i],"Watchlist "+(i+1)));
    const grouping=lists.map((a,i)=>model.normalize(saved?.grouping?.[i],a));
    const active=Number.isInteger(saved?.active)&&saved.active>=0&&saved.active<lists.length?saved.active:0;
    return {lists,listNames:names,grouping,active};
  }
  function append(current,parsed,selectedIndex,model){
    if(!Array.isArray(parsed)||!parsed.length)throw Error("Choose at least one valid watchlist file.");
    if(current.lists.length+parsed.length>MAX_LISTS)throw Error("This device can hold up to "+MAX_LISTS+" watchlists. Delete a list before importing more.");
    const group={lists:current.lists.slice(),listNames:current.listNames.slice(),grouping:current.grouping.slice()};
    for(const item of parsed){
      if(!Array.isArray(item?.symbols)||!item.symbols.length)throw Error("A file has no valid tickers.");
      group.lists.push(item.symbols.slice());
      group.listNames.push(reserve(item.name,group.listNames));
      group.grouping.push(model.normalize(item.meta,item.symbols));
    }
    group.active=current.lists.length+(Number.isInteger(selectedIndex)&&selectedIndex>=0&&selectedIndex<parsed.length?selectedIndex:0);
    return group;
  }
  function renameAt(current,index,newName){
    if(!Number.isInteger(index)||index<0||index>=current.lists.length)throw Error("That watchlist no longer exists.");
    const name=typeof newName==="string"?sanitize(newName):"";
    if(!name)throw Error("Enter a watchlist name.");
    if(Array.from(name).length>72)throw Error("Use at most 72 characters for the watchlist name.");
    if(current.listNames.some((n,i)=>i!==index&&sanitize(n).toLowerCase()===name.toLowerCase()))throw Error("A watchlist with that name already exists.");
    const listNames=current.listNames.slice();listNames[index]=name;
    return {...current,listNames};
  }
  function deleteAt(current,idx,model){
    if(!Number.isInteger(idx)||idx<0||idx>=current.lists.length)throw Error("That watchlist no longer exists.");
    const remaining={lists:current.lists.filter((_,i)=>i!==idx),listNames:current.listNames.filter((_,i)=>i!==idx),grouping:current.grouping.filter((_,i)=>i!==idx)};
    if(!remaining.lists.length){remaining.lists=[[]];remaining.listNames=["Watchlist 1"];remaining.grouping=[model.normalize(null,[])];}
    remaining.active=current.active===idx?Math.min(idx,remaining.lists.length-1):current.active>idx?current.active-1:current.active;
    return remaining;
  }
  root.TradeItWatchlistStore=Object.freeze({restore,append,renameAt,deleteAt,MAX_LISTS});
})(window);
