import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const source=fs.readFileSync(new URL('../dist/js/mobile-nav.js',import.meta.url),'utf8');
function boot(matches=true){
 class El{constructor(){this.l={};this.attrs={};this.dataset={};this.c=new Set();this.classList={contains:k=>this.c.has(k),toggle:(k,v)=>v?this.c.add(k):this.c.delete(k)}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]}querySelectorAll(){return []}contains(x){return x===this.child}addEventListener(k,f){this.l[k]=f}append(){}insertBefore(){}click(){this.onclick?.()}}
 const ids={},get=id=>ids[id]??=new El();const doc={getElementById:get,createElement:()=>new El(),addEventListener(){}}, mq={matches,addEventListener(){}};
 const tools=get('toolsmenu'),side=get('side');side.c.add('collapsed');
 get('btn-tools').onclick=()=>tools.c.add('collapsed');
 vm.runInNewContext(source,{document:doc,matchMedia:()=>mq,MutationObserver:class{observe(){}}});
 const btn=new El();tools.child=btn;const click=selected=>{btn.classList.toggle('on',selected);tools.l.click({target:{closest:q=>q==='button.tm-ico'?btn:null}})};
 return {tools,scrim:get('mob-scrim'),click,btn}}
test('arming a native tool on mobile dismisses sheet and backdrop without disarming tool',()=>{let f=boot();f.click(true);assert.ok(f.tools.c.has('collapsed'));assert.equal(f.scrim.hidden,true);assert.ok(f.btn.c.has('on'))});
test('cancellation and desktop tool selection keep drawer open',()=>{let f=boot();f.click(false);assert.ok(!f.tools.c.has('collapsed'));f=boot(false);f.click(true);assert.ok(!f.tools.c.has('collapsed'))});
