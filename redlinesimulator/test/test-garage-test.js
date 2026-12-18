'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
let upload=0;const bank=new Map();
function context(enabled,search){
 const v={console,URLSearchParams,location:{search},TEST_GARAGE_PREVIEW:enabled,Account:{scheduleUpload(){upload++;}},localStorage:{getItem(k){return bank.get(k)||null;},setItem(k,x){bank.set(k,x);}}};
 v.window=v;vm.createContext(v);
 for(const f of ['util','data','save'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
 return v;
}
const run=(v,s)=>vm.runInContext(s,v);
const prod=context(false,'?garage=test');assert.equal(run(prod,'SAVE.money'),12000);
run(prod,'SAVE.money=15750;persist()');assert.equal(upload,1);
const q=context(true,'?garage=test');assert.equal(run(q,'SAVE.money'),10000000);
const r=JSON.parse(run(q,`JSON.stringify(CARS.reduce((x,c)=>{if(!SAVE.owned[c.id]){x.total+=c.price;x.bought+=Number(buyCar(c.id));}return x},{total:0,bought:0}))`));
assert.equal(r.bought,68);assert.equal(run(q,'Object.keys(SAVE.owned).length'),69);assert.equal(run(q,'SAVE.money'),10000000-r.total);assert.equal(upload,1);
assert.equal(run(context(true,'?garage=test'),'Object.keys(SAVE.owned).length'),69);
const ordinary=context(true,'');assert.equal(run(ordinary,'SAVE.money'),15750);assert.equal(run(ordinary,'Object.keys(SAVE.owned).length'),1);
console.log('Test Garage: bought all 68 purchasable cars for '+r.total.toLocaleString('en-US')+' CR; test wallet persists locally, live save and upload path stay untouched.');
