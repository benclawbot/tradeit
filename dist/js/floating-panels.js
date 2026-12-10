(function(root){
  "use strict";
  const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
  const unit=x=>Number.isFinite(x)?clamp(x,0,1):0;
  function eligible({agent="",platform="",touches=0,screenShort=0,fine=false}={}){
    if(/iPhone|iPod|Android|Windows Phone/i.test(agent))return false;
    if(/iPad/i.test(agent))return true;
    if(/MacIntel|Macintosh|macOS/i.test(platform+" "+agent)&&touches>1)return screenShort>=600;
    if(/Mobile/i.test(agent))return false;
    return fine||/Windows|Win32|MacIntel|Macintosh|Linux x86|X11|CrOS/i.test(platform+" "+agent);
  }
  function measure(v,preferred,head=0,nav=0){
    const margin=8, left=v.x+margin, top=v.y+head+margin;
    const areaW=Math.max(40,v.width-2*margin),areaH=Math.max(40,v.height-head-nav-2*margin);
    const width=Math.min(areaW,clamp(preferred.width,210,420)),height=Math.min(areaH,clamp(preferred.height,180,510));
    return {left,top,width,height,dx:Math.max(0,areaW-width),dy:Math.max(0,areaH-height)};
  }
  const locate=(a,p)=>({x:a.left+unit(p.x)*a.dx,y:a.top+unit(p.y)*a.dy});
  const fraction=(a,x,y)=>({x:a.dx?unit((x-a.left)/a.dx):0,y:a.dy?unit((y-a.top)/a.dy):0});
  let active=false;
  const prefKey=id=>"tradeit.floating-panel."+id+".v1";
  function get(id){
    try{
      const p=JSON.parse(root.localStorage.getItem(prefKey(id)));
      if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.width)&&Number.isFinite(p.height))
        return {x:unit(p.x),y:unit(p.y),width:clamp(p.width,210,420),height:clamp(p.height,180,510)};
    }catch{}
    return null;
  }
  function put(id,p){
    try{if(p)root.localStorage.setItem(prefKey(id),JSON.stringify(p));else root.localStorage.removeItem(prefKey(id));}catch{}
  }
  function mount(onLayout=()=>{}){
    if(active)return;
    active=true;
    const fine=root.matchMedia("(any-pointer:fine)"), d=root.document;
    const definitions=[{id:"side",head:".side-head",label:"Watchlist",maxHeight:480},{id:"toolsmenu",head:".tm-head",label:"Draw",maxHeight:420}];
    const stage=[];
    for(const item of definitions){
      const panel=d.getElementById(item.id), header=panel?.querySelector(item.head);
      if(!header)continue;
      const handle=d.createElement("button");
      handle.type="button";handle.className="panel-grip";handle.hidden=true;
      handle.textContent="⠿";
      header.append(handle);
      stage.push({...item,panel,header,handle,pref:null,press:null,noClick:false,enabled:false});
    }
    const isEnabled=()=>eligible({agent:root.navigator.userAgent,platform:root.navigator.platform,
      touches:root.navigator.maxTouchPoints,screenShort:Math.min(root.screen.width,root.screen.height),fine:fine.matches});
    const getViewport=()=>{
      const v=root.visualViewport;
      return {x:v?.offsetLeft||0,y:v?.offsetTop||0,width:v?.width||root.innerWidth,height:v?.height||root.innerHeight};
    };
    function box(c,p){
      const view=getViewport(), header=d.querySelector(".topbar")?.getBoundingClientRect();
      return measure(view,p,Math.max(0,(header?.bottom||0)-view.y),d.getElementById("mob-nav")?.offsetHeight||0);
    }
    function label(c){
      c.handle.title=c.pref?"Drag to move · Click to dock":"Drag to move · Click to float";
      c.handle.setAttribute("aria-label",c.pref?"Move "+c.label+" panel; click to dock":"Move "+c.label+" panel; click to float");
      c.handle.setAttribute("aria-pressed",String(!!c.pref));
    }
    function draw(c){
      if(!c.pref)return;
      const a=box(c,c.pref),p=locate(a,c.pref),style=c.panel.style;
      style.setProperty("--panel-x",p.x+"px");style.setProperty("--panel-y",p.y+"px");
      style.setProperty("--panel-w",a.width+"px");style.setProperty("--panel-h",a.height+"px");
    }
    function foreground(c){
      for(const other of stage)other.panel.classList.toggle("panel-in-front",other===c&&!!c.pref);
    }
    function attach(c,p){
      c.pref=p;c.panel.setAttribute("data-floating","true");draw(c);label(c);onLayout();
    }
    function dock(c,save){
      c.pref=null;c.panel.removeAttribute("data-floating");c.panel.classList.remove("panel-in-front");
      if(save)put(c.id,null);label(c);onLayout();
    }
    function float(c){
      if(c.pref)return;
      const r=c.panel.getBoundingClientRect(), desired={width:r.width,height:Math.min(r.height,c.maxHeight)};
      const a=box(c,desired);attach(c,{...desired,...fraction(a,r.left,r.top)});foreground(c);
    }
    function place(c,x,y) {
      if(!c.pref)return;
      const a=box(c,c.pref);Object.assign(c.pref,fraction(a,x,y));draw(c);
    }
    for(const c of stage){
      c.header.addEventListener("pointerdown",e=>{
        if(!c.enabled||c.panel.classList.contains("collapsed")||e.isPrimary===false||e.button!==0)return;
        const control=e.target.closest?.("button,select,input,textarea,a,[role=button]");
        if(control&&control!==c.handle)return;
        const r=c.panel.getBoundingClientRect(), capture=control===c.handle?c.handle:c.header;
        c.noClick=false;
        c.press={id:e.pointerId,startX:e.clientX,startY:e.clientY,ox:e.clientX-r.left,oy:e.clientY-r.top,moving:false,capture};
        try{capture.setPointerCapture(e.pointerId);}catch{}
      });
      c.header.addEventListener("pointermove",e=>{
        const p=c.press;if(!p||e.pointerId!==p.id)return;
        if(!p.moving&&Math.hypot(e.clientX-p.startX,e.clientY-p.startY)<5)return;
        if(e.cancelable)e.preventDefault();
        if(!p.moving){
          float(c);foreground(c);c.panel.classList.add("panel-moving");p.moving=true;
          p.ox=clamp(p.ox,0,Math.max(0,box(c,c.pref).width-8));
        }
        place(c,e.clientX-p.ox,e.clientY-p.oy);
      });
      function end(e){
        const p=c.press;if(!p||e.pointerId!==p.id)return;
        c.press=null;c.panel.classList.remove("panel-moving");
        if(p.moving){
          c.noClick=true;put(c.id,c.pref);onLayout();
          root.setTimeout(()=>{c.noClick=false;},240);
        }
        try{p.capture.releasePointerCapture(e.pointerId);}catch{}
      }
      c.header.addEventListener("pointerup",end);
      c.header.addEventListener("pointercancel",end);
      c.header.addEventListener("lostpointercapture",end);
      c.handle.addEventListener("click",()=>{
        if(!c.enabled||c.noClick)return;
        if(c.pref)dock(c,true);else{float(c);put(c.id,c.pref);}
      });
      c.handle.addEventListener("keydown",e=>{
        if(!c.enabled)return;
        if(e.key==="Escape"&&c.pref){e.stopPropagation();dock(c,true);return;}
        const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!dir)return;
        e.preventDefault();e.stopPropagation();float(c);foreground(c);
        const a=box(c,c.pref),p=locate(a,c.pref),n=e.shiftKey?40:12;
        place(c,p.x+dir[0]*n,p.y+dir[1]*n);put(c.id,c.pref);
      });
      c.panel.addEventListener("pointerdown",()=>{if(c.pref)foreground(c);},{capture:true,passive:true});
    }
    function sync(){
      const enabled=isEnabled();
      for(const c of stage){
        if(c.enabled!==enabled){
          c.enabled=enabled;c.handle.hidden=!enabled;c.panel.classList.toggle("panel-movable-ready",enabled);
          if(enabled){const p=get(c.id);if(p)attach(c,p);else label(c);}
          else{c.press=null;c.panel.classList.remove("panel-moving");dock(c,false);}
        }else if(enabled)draw(c);
      }
    }
    fine.addEventListener?.("change",sync);
    root.addEventListener("resize",sync,{passive:true});
    root.visualViewport?.addEventListener("resize",sync,{passive:true});
    root.visualViewport?.addEventListener("scroll",sync,{passive:true});
    sync();
  }
  root.TradeItFloatingPanels=Object.freeze({mount,eligible,measure,locate,fraction});
})(window);
