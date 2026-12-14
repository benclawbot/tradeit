import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function handlers(file, names, ctx) {
  const source=fs.readFileSync(new URL("../dist/js/"+file+".js",import.meta.url),"utf8");
  const code=names.map(name=>{
    const i=source.indexOf("  function "+name+"("),j=source.indexOf("\n  }",i);
    assert(i>=0 && j>i,name);
    return source.slice(i,j+4);
  }).join("\n");
  vm.runInNewContext(code,ctx);
  return ctx;
}

class Element {
  classes=new Set();
  classList={
    add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),
    toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)
  };
  children=[];
  attrs={};
  append(...elements){this.children.push(...elements);}
  remove(){this.removed=true;}
  setAttribute(k,v){this.attrs[k]=v;}
}

test("drawing actions follow the focused native pane and cannot affect a hidden chart",()=>{
  const panes={A:{fallback:new Element()},B:{}};
  const menuRefs={cols:new Element(),actions:new Element(),notice:new Element(),title:new Element(),
    help:new Element(),selBox:new Element(),toolBtns:{line:new Element(),rect:new Element()}};
  const active={A:{activeTool:"line",selId:"hidden"},B:{activeTool:"rect"}};
  const d=handlers("drawings",["focus","renderMenuState","deleteSelected","deleteLast","clearAll","activate","showStylePopup"],
    {menuRefs,pane:id=>panes[id],st:id=>active[id],focusPane:"A",onFocusChangeCb:null});
  const assertBlocked=()=>{
    assert(menuRefs.cols.classes.has("hidden"));
    assert(menuRefs.actions.classes.has("hidden"));
    assert(menuRefs.selBox.classes.has("hidden"));
    assert(!menuRefs.notice.classes.has("hidden"));
    for(const b of Object.values(menuRefs.toolBtns)){
      assert(b.disabled);assert.equal(b.attrs["aria-pressed"],"false");
    }
    d.activate("A","rect");d.deleteSelected("A");d.deleteLast("A");d.clearAll("A");
    assert.equal(d.showStylePopup("A",1,2),false);
    assert.equal(active.A.selId,"hidden");
  };
  d.renderMenuState();assertBlocked();
  assert.match(menuRefs.help.textContent,/Yahoo Finance.*aren’t saved/);
  d.focus("B");
  assert(!menuRefs.cols.classes.has("hidden"));
  assert(!menuRefs.actions.classes.has("hidden"));
  assert(menuRefs.notice.classes.has("hidden"));
  assert.equal(menuRefs.toolBtns.rect.disabled,false);
  assert.equal(menuRefs.toolBtns.rect.attrs["aria-pressed"],"true");
  panes.A.fallback=null;panes.A.issue=new Element();d.focus("A");
  assertBlocked();assert.match(menuRefs.help.textContent,/Retry/);
});

test("an unavailable chart leaves an actionable status and recovers on the same pane",()=>{
  const host=new Element(),wrapper=new Element(),oldWidget=new Element(),p={el:{parentElement:wrapper},fallback:oldWidget};
  const calls=[];
  const a=handlers("app",["syncChartTools","showChartIssue"],{
    state:{panes:{B:p}},document:{createElement:()=>new Element()},$:id=>{assert.equal(id,"#paneB");return host;},
    TDRAW:{cancel:id=>calls.push("cancel "+id),getFocus:()=>"B",hideStylePopup:()=>calls.push("hide"),refreshAvailability:()=>calls.push("refresh")},
    loadPane:id=>calls.push("load "+id),updateIndicatorLegend(){},scheduleGeometry(){}
  });
  a.showChartIssue("B","Disconnected");
  assert(oldWidget.removed);assert.equal(p.fallback,null);assert(p.el.inert);
  assert(host.classes.has("no-native-chart"));
  assert.deepEqual(calls,["cancel B","hide","refresh"]);
  const [status,retry]=p.issue.children;
  assert.equal(status.attrs.role,"status");assert.equal(status.textContent,"Disconnected");
  assert.equal(retry.textContent,"Retry chart");
  p.loading=true;retry.onclick();assert(!calls.includes("load B"));
  p.loading=false;retry.onclick();assert.equal(calls.at(-1),"load B");
  p.issue=null;a.syncChartTools("B");
  assert.equal(p.el.inert,false);assert(!host.classes.has("no-native-chart"));
  assert.equal(calls.at(-1),"refresh");
});
