'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>({data:new Uint8ClampedArray(w*h*4)}):/Gradient/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:()=>true});
const v={console,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}}};
v.window=v;v.self=v;vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const f of ['util','data','save','terrain','world','vehicle'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
const rows=vm.runInContext(`[0,6].flatMap(i=>[0,2].map(q=>{
 const W=buildWorld(i,q), all=[...new Set([...W.cols.values()].flat())];
 const pole=all.find(c=>c.lamp&&all.every(o=>o===c||Math.abs(o.x-c.x)>o.hx+3||Math.abs(o.z-c.z)>o.hz+5));
 const m=slot=>{const a=new THREE.Matrix4();slot.mesh.getMatrixAt(slot.index,a);return a;};
 const upright=m(pole.lamp.lamp), headUp=m(pole.lamp.lampHead);
 const car=new Vehicle(0,null,'player');
 const strike=s=>{car.setPose(pole.x,pole.z-2.4,0);car.vz=s;car.collide(W);return car.vz;};
 const tap=strike(4), intact=!pole.broken;
 const hit=strike(16), removed=pole.broken&&!W.colsAt(pole.x,pole.z,[]).includes(pole);
 const through=strike(16), repeat=W.knockLamp(pole,0,1,16);
 for(let t=0;t<90;t++) W.update(pole.x,pole.z,1/60,null);
 const down=m(pole.lamp.lamp), headDown=m(pole.lamp.lampHead);
 const unchanged=down.equals(headDown)&&!down.equals(upright)&&!headDown.equals(headUp);
 W.update(pole.x,pole.z,1/60,null);
 const settled=m(pole.lamp.lamp).equals(down), ss=all.find(c=>!c.lamp&&!c.c&&c.hz>1&&c.hx>1);
 const solid={colsAt(_x,_z,out){out.length=0;out.push(ss);return out;}};
 car.setPose(ss.x,ss.z-ss.hz-2.03,0);car.vz=16;car.collide(solid);
 const blocked=car.hit>8&&car.vz<0;
 W.dispose(); return {tap,intact,hit,removed,through,repeat,unchanged,settled,blocked};
}))`,v);
for(const o of rows){
 assert(o.tap<0&&o.intact);
 assert(o.hit>12&&o.hit<16&&o.removed);
 assert.equal(o.through,16); assert.equal(o.repeat,false);
 assert(o.unchanged&&o.settled&&o.blocked);
}
assert.equal(JSON.stringify(rows[0]),JSON.stringify(rows[1]));
assert.equal(JSON.stringify(rows[2]),JSON.stringify(rows[3]));
console.log('Streetlights: verified tap vs impact, synchronized falling mesh and lamp head, one-shot collision, clear road, ordinary barriers, and Low/High parity on two real maps.');
