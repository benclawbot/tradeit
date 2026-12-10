import test from 'node:test';import assert from 'node:assert/strict';import '../dist/js/swipe-dismiss.js';
const {gesture,sample}=globalThis.TradeItSwipeDismiss;
test('intentional vertical pull locks and dismisses only at threshold',()=>{let g=gesture(10,10,0);assert.equal(sample(g,11,19,30),false);assert.equal(sample(g,11,31,60),true);assert.equal(sample(g,11,60,90,true),false);assert.equal(sample(g,15,80,110,true),true)});
test('short, sideways, upward, reversed and long presses do not dismiss',()=>{for(let [p,q]of [[[-15,1,15],[-16,90,80]],[[0,-14,15],[0,90,200]],[[0,99,140],[1,64,250]],[[0,10,300],[0,90,400]]]){let g=gesture(0,0,0,true);sample(g,...p);assert.equal(sample(g,...q,true),false)}assert.equal(sample(gesture(0,0,0),1,44,190,true),false)});
test('watchlist row permits quick pull, not long-press reorder',()=>{assert.equal(sample(gesture(0,0,0,true),2,80,160,true),true);assert.equal(sample(gesture(0,0,0,true),2,80,340,true),false)});
