import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';

const source=readFileSync(new URL('../dist/js/data-settings.js',import.meta.url),'utf8');
function fixture(initialMode='none') {
  const ids=new Map(), el=id=>{if(!ids.has(id))ids.set(id,{classList:{toggle(){}},showModal(){this.open=true},addEventListener(){},value:'',checked:false});return ids.get(id);};
  let saved, resolve, mode=initialMode;
  const TD={alphaKeyMode:()=>mode,alphaKeyReady:async()=>{},setAlphaKey:(key,options)=>{
    saved={key,remember:options.remember};
    return new Promise(done=>{resolve=result=>{mode=result;done()};});
  }};
  runInNewContext(source,{document:{getElementById:el},TD,window:{addEventListener(){}},navigator:{},matchMedia:()=>({matches:false})});
  return {el,get saved(){return saved;},finish:async result=>{resolve(result);await new Promise(done=>setImmediate(done));}};
}

test('key save snapshots the retention choice, locks form and confirms actual mode without reading a key', async()=>{
  const f=fixture();
  f.el('alpha-remember').checked=true;f.el('alpha-key').value='SYNTHETIC123';
  f.el('alpha-form').onsubmit({preventDefault(){}});
  assert.deepEqual(f.saved,{key:'SYNTHETIC123',remember:true});
  assert.equal(f.el('alpha-remember').disabled,true);
  f.el('alpha-remember').checked=false;
  await f.finish('device');
  assert.equal(f.el('alpha-state').textContent,'Key saved on this device.');
  assert.equal(f.el('alpha-remember').checked,true);
  assert.equal(f.el('alpha-key').value,'');
  assert.equal(f.el('alpha-remember').disabled,false);
});

test('key settings do not claim device persistence when storage did not confirm it', async()=>{
  const f=fixture();
  f.el('alpha-remember').checked=true;f.el('alpha-key').value='SYNTHETIC123';
  f.el('alpha-form').onsubmit({preventDefault(){}});
  await f.finish('session');
  assert.match(f.el('alpha-state').textContent,/could not confirm/);
  assert.equal(f.el('alpha-saved-badge').textContent,'Key active for this tab only');
});
