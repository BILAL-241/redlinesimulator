'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const jobs=require('../src/missions');
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>({data:new Uint8ClampedArray(w*h*4)}):k==='createLinearGradient'||k==='createRadialGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true});
const sandbox={console,Math,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}}};
sandbox.window=sandbox;sandbox.self=sandbox;vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),sandbox);
for(const name of ['util','data','save','models','terrain','world'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8'),sandbox,{filename:name+'.js'});
const world=vm.runInContext('buildWorld(0,0)',sandbox);
assert.equal(world.map.id,'harbor');
const plan=jobs.plan(world);assert(plan,'Neon Harbor has a valid contact near the spawn');
assert(Math.hypot(plan.contact.x-world.spawn.x,plan.contact.z-world.spawn.z)<50);
const completed={};
for(const expected of jobs.jobs){
 const j=jobs.next(completed);assert.equal(j,expected);
 const ps=plan.stopsFor(j);assert.equal(ps.length,j.stops.length);
 let i=0;
 for(const p of ps){
  assert(world.onRoad(p.x,p.z),'Stop lies on drivable road');
  assert.equal(jobs.advance(j,i,ps,p,5,false),i,'Cannot check in while speeding');
  assert.equal(jobs.advance(j,i,ps,p,0,true),i,'Delivery checkpoints require the car');
  assert.equal(jobs.advance(j,i,ps,{x:p.x+18,z:p.z},0,false),i,'Cannot check in from out of range');
  assert.equal(jobs.advance(j,i,ps,p,0,false),++i);
 }
 completed[j.id]=true;
}
assert.equal(jobs.next(completed),undefined);
assert.equal(jobs.plan({map:{id:'other'}}),null);
console.log('Neon Harbor missions: real road geometry, stages, check-in rules and progression OK');
