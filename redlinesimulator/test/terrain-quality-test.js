'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const sizes=[];
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>(sizes.push([w,h]),{data:new Uint8ClampedArray(w*h*4)}):/Gradient/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:()=>true});
const v={console,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}},sizes};
v.window=v;v.self=v;vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const f of ['util','data','save','models','terrain','world','engine','game'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
const rows=vm.runInContext(`[0,2,6].map(i=>{
 const W=buildWorld(i,2), high=W.terrain.geometry, highCount=high.index.count/3;
 const samples=W.net.roads.flatMap(r=>r.route.p.filter((_,j)=>j%23===0).flatMap(p=>[[p.x,p.z],[p.x+12,p.z-7]]));
 const at=()=>samples.map(([x,z])=>{const t=W.ground(x,z,{});return [t.y,t.surf,t.water,t.nx,t.ny,t.nz,W.heightAt(x,z)];});
 const before=at(), p=W.spawn;
 W.update(p.x,p.z,.3,null);const highChunks=W.chunks.filter(c=>c.visible).length;
 const set=quality=>{settings.quality=quality;Game.W=W;Game.applyShadowFlags();};
 set('medium');const medium=W.terrain.geometry.index.count/3;
 set('low');const low=W.terrain.geometry, lowCount=low.index.count/3;
 W.update(p.x,p.z,.3,null);const lowChunks=W.chunks.filter(c=>c.visible).length;
 const parity=JSON.stringify(before)===JSON.stringify(at())&&before.every(q=>q[0]===q[6]);
 set('high'); const reused=W.terrain.geometry===high;
 const index16=high.index.array.BYTES_PER_ELEMENT===2&&low.index.array.BYTES_PER_ELEMENT===2;
 W.dispose();const L=buildWorld(i,0), lowStarted=L.terrain.geometry.index.count/3;L.dispose();
 return {highCount,medium,lowCount,highChunks,lowChunks,parity,reused,index16,lowStarted};
})`,v);
for(const r of rows){
 assert.equal(r.highCount,73728); assert.equal(r.medium,46208); assert.equal(r.lowCount,25088); assert.equal(r.lowStarted,r.lowCount);
 assert(r.lowChunks<r.highChunks&&r.parity&&r.reused&&r.index16,JSON.stringify(r));
}
assert(sizes.some(([w,h])=>w===96&&h===96)&&sizes.some(([w,h])=>w===160&&h===160));
console.log('Terrain budgets: 25,088 / 46,208 / 73,728 triangles; live scenery range and minimap quality scale; terrain physics and ground queries unchanged on three maps.');
