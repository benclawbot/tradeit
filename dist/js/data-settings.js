(() => {
  "use strict";
  const el=id=>document.getElementById(id);
  const dlg=el("data-settings"), input=el("alpha-key"), status=el("alpha-state"), badge=el("alpha-saved-badge");
  const save=el("alpha-save"), test=el("alpha-test"), remove=el("alpha-remove");
  let busy=false;
  const standalone=()=>navigator.standalone===true || matchMedia("(display-mode: standalone)").matches;
  function paint() {
    const saved=Boolean(TD.alphaKey());
    badge.textContent=saved?(standalone()?"Key saved in this installed app":"Key saved in this browser"):"No key saved in this copy of TradeIt";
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
    try{navigator.storage?.persist?.().catch(()=>{});}catch{}
    run(async()=>{
      status.textContent="Saving…";
      await TD.setAlphaKey(key);
      input.value="";status.textContent="Saved. The key is hidden for privacy.";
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
  dlg.addEventListener("close",()=>{input.value="";});
})();
