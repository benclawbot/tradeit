import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const dist=new URL('../dist/',import.meta.url);
const read=p=>readFileSync(new URL(p,dist),'utf8');
const version=read('sw.js').match(/u\.search!=='.(build=[a-z0-9]+)'/i)?.[1];
assert.ok(version,'The worker declares its current asset tag');

test('TradeIt shell precaches every CSS and JavaScript asset referenced by the release',()=>{
  const files=JSON.parse(read('sw.js').match(/^const PATHS=(\[.*?\]);/m)[1]);
  const refs=[...read('index.html').matchAll(/(?:href|src)="(?:\.\/)?((?:js|css)\/[^"?]+)(?:\?([^"]*))?"/g)];
  for(const [_,path,tag] of refs){
    assert.ok(files.includes(path),path+' is not precached');
    assert.equal(tag,version,path+' can mix with a cached older release');
  }
  for(const path of files)assert.ok(existsSync(new URL(path,dist)),path+' does not exist');
});

test('old release asset tags and remote requests bypass the new release cache',async()=>{
  const handlers={};
  const cached=new Map();
  runInNewContext(read('sw.js'),{self:{registration:{scope:'https://tradeit.example/'},addEventListener:(n,fn)=>handlers[n]=fn},URL,
    caches:{open:async()=>({match:async u=>cached.get(u)})},fetch:async()=>{throw Error('unexpected network')}});
  function request(url){
    let response;
    handlers.fetch({request:{url,method:'GET',headers:new Headers()},respondWith:p=>response=p});
    return response;
  }
  cached.set('https://tradeit.example/js/app.js','new app');
  assert.equal(await request('https://tradeit.example/js/app.js?'+version),'new app');
  assert.equal(request('https://tradeit.example/js/app.js?build=clean23'),undefined);
  assert.equal(request('https://external.example/js/app.js?'+version),undefined);
  assert.equal(request('https://tradeit.example/api/market?'+version),undefined);
});
