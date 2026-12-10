(() => {
  "use strict";
  const el=id=>document.getElementById(id);
  const dlg=el("data-settings"), input=el("alpha-key"), status=el("alpha-state"), badge=el("alpha-saved-badge");
  const save=el("alpha-save"), test=el("alpha-test"), remove=el("alpha-remove");
  const remember=el("alpha-remember");
  let busy=false;
  const standalone=()=>navigator.standalone===true || matchMedia("(display-mode: standalone)").matches;
  function paint() {
    const saved=Boolean(TD.alphaKey());
    badge.textContent=saved&&TD.alphaKeyMode?.()==="session"?"Key active for this tab only":saved?(standalone()?"Key saved in this installed app":"Key saved in this browser"):"No key saved in this copy of TradeIt";
    badge.classList.toggle("has-key",saved);
    input.placeholder=saved?"Enter a replacement key":"Paste your key";
    save.disabled=busy;test.disabled=busy;remove.disabled=busy;
    test.hidden=remove.hidden=!saved;
  }
  async function run(work){
    if(busy)return;
    busy=true;paint();
    try{await work();}
    catch(e){status.textContent=e.message||"That action did not complete.";}
    finally{busy=false;paint();}
  }
  el("btn-data-settings").onclick=()=>{
    input.value="";status.textContent="";
    if(remember)remember.checked=TD.alphaKeyMode?.()==="device";
    dlg.showModal();
    TD.alphaKeyReady().then(paint);
  };
  el("data-close").onclick=()=>dlg.close();
  el("alpha-form").onsubmit=e=>{
    e.preventDefault();
    if(busy)return;
    const key=input.value.trim();
    if(!key){status.textContent="Paste a key first.";return;}
    // Best effort: browsers decide whether to protect this app's stored data.
    try{if(remember?.checked)navigator.storage?.persist?.().catch(()=>{});}catch{}
    run(async()=>{
      status.textContent="Saving…";
      await TD.setAlphaKey(key,{remember:!!remember?.checked});
      input.value="";status.textContent=remember?.checked?"Key saved on this device.":"Key active in this tab until you reload or close it.";
    });
  };
  remove.onclick=()=>run(async()=>{
    status.textContent="Removing…";
    await TD.setAlphaKey("");
    input.value="";status.textContent="Key removed from this copy of TradeIt.";
  });
  test.onclick=()=>run(async()=>{
    status.textContent="Checking one daily stock request with Alpha Vantage…";
    await TD.testAlphaKey();
    status.textContent="Alpha Vantage accepted the saved key for daily stock data.";
  });
  window.addEventListener("tradeit-key-invalidated",()=>{if(dlg.open)TD.alphaKeyReady().then(paint);});
  dlg.addEventListener("close",()=>{input.value="";});
})();
