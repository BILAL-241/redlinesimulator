'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>({data:new Uint8ClampedArray(w*h*4)}):/Gradient/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:()=>true});
const v={console,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}}};
v.window=v;v.self=v;vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const f of ['util','data','save','terrain','world'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
const r=vm.runInContext(`[0,2,6].map(i=>[0,1,2].map(q=>{
 const W=buildWorld(i,q);
 const unique=[...new Set([...W.cols.values()].flat())].map(x=>[x.x,x.z,x.hx,x.hz,x.c]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
 const data={name:W.map.name,c:unique,events:W.events.map(e=>[e.id,e.x,e.z]),spawn:W.spawn};W.dispose();return data;
}))`,v);
for(const group of r){assert(group[0].c.length>0); assert.equal(JSON.stringify(group[0]),JSON.stringify(group[1]));assert.equal(JSON.stringify(group[1]),JSON.stringify(group[2]));}
console.log('Graphics parity: identical colliders, spawns, and events in Low, Medium and High on Neon Harbor, Alpine Pass and Pacific Divide.');
