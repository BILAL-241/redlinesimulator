'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>({data:new Uint8ClampedArray(w*h*4)}):/Gradient/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:()=>true});
const v={assert,console,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}}};
v.window=v;v.self=v;vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const f of ['util','data','save','models','terrain','world'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
const rows=vm.runInContext(`[0,2,6].flatMap(i=>[0,2].map(q=>{
 const W=buildWorld(i,q), mat=W.roadMesh.material;
 W.environments = {day:{},midnight:{}};
 function at(hour){
  applyTimeOfDay(W,hour);
  const u=W.sky.material.uniforms;
  assert.equal(W.scene.environment, W.night>.5 ? W.environments.midnight : W.environments.day);
  if(hour===0){
    assert(W.horizon.intensity>0 && W.horizon.color.r>W.horizon.color.b);
    assert(W.moon.position.clone().normalize().distanceTo(u.uMoonDir.value)<1e-6);
    for (const heading of [0, Math.PI/2, -Math.PI]){
      W.update(0,0,.016,null,heading);
      const forward=new THREE.Vector3(Math.sin(heading),0,Math.cos(heading));
      assert(u.uAhead.value.distanceTo(forward)<1e-6);
      assert(Math.abs(W.horizon.position.dot(forward)-1)<1e-6);
    }
  } else if (hour===12) assert.equal(W.horizon.intensity,0);
  return {ambient:W.hemi.intensity,sun:W.sun.intensity,moon:W.moon.intensity,fill:mat.emissiveIntensity,
   density:W.scene.fog.density,exposure:W.exposure,night:W.night,sky:W.sky.material.uniforms.uTop.value.toArray()};
 }
 const result={noon:at(12),twilight:at(18),midnight:at(0),shared:mat.map===mat.emissiveMap,ambI:W.map.ambI,sunI:W.map.sunI,fog:W.map.fog};
 W.dispose();return result;
}))`,v);
for (const {noon,twilight,midnight,shared,ambI,sunI,fog} of rows) {
 assert.equal(noon.ambient,ambI); assert.equal(noon.sun,sunI); assert.equal(noon.fill,0); assert.equal(noon.moon,0);
 assert(midnight.ambient>=.72 && midnight.fill===.26 && midnight.night===1 && midnight.sun===0);
 assert(midnight.density < fog*1.14 && midnight.exposure>noon.exposure && midnight.sky[2]<.04);
 assert(twilight.fill>0 && twilight.fill<midnight.fill && shared);
}
for(let i=0;i<rows.length;i+=2) assert.equal(JSON.stringify(rows[i]),JSON.stringify(rows[i+1]));
console.log('Night lighting: stronger fill and clearer fog, intact daylight, continuous dusk and identical world lighting on Low/High in three maps.');
