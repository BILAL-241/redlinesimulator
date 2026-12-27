'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const stub=()=>new Proxy({}, {get:(_,k)=>k==='createImageData'?(w,h)=>({data:new Uint8ClampedArray(w*h*4)}):/Gradient/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:()=>true});
const v={assert,console,performance,document:{createElement:()=>({getContext:stub})},localStorage:{getItem(){return null},setItem(){}}};
v.window=v;v.self=v;vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const f of ['util','data','save','models','terrain','world'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),v);
vm.runInContext(`
  const W = buildWorld(0,2), {mist,lights} = W.atmosphere, g = lights.geometry;
  assert(g.isInstancedBufferGeometry && mist.material.depthTest && lights.material.depthTest);
  assert(!lights.material.depthWrite && !mist.material.depthWrite);
  const locations = () => Array.from({length:g.instanceCount},(_,i)=>({
    p:new THREE.Vector3().fromBufferAttribute(g.attributes.source,i),
    axis:new THREE.Vector3().fromBufferAttribute(g.attributes.halfAxis,i),
    color:new THREE.Vector3().fromBufferAttribute(g.attributes.radiance,i)
  }));
  const tick = (x,z) => { W.update(x,z,1/60,null,Math.PI/2); return locations(); };
  applyTimeOfDay(W,0);
  const harbor = tick(45,0);
  assert(harbor.some(e=>e.axis.y>3 && e.color.y>e.color.x));
  assert(harbor.some(e=>e.axis.z>6 && e.color.x>e.color.y));
  assert(harbor.some(e=>e.axis.x>5));
  assert.equal(mist.material.uniforms.uTime.value,W.time);
  assert.equal(mist.material.uniforms.uGround.value,W.heightAt(45,0));
  const pole = [...W.cols.values()].flat().find(c=>c.lamp);
  const slot = pole.lamp.lampHead, transform = new THREE.Matrix4();
  slot.mesh.getMatrixAt(slot.index,transform);
  const bulb = new THREE.Vector3(0,8.25,1.9).applyMatrix4(transform);
  const cone = e=>!e.axis.lengthSq() && e.p.distanceTo(bulb)<.001;
  const high = g.drawRange.count, fogHigh = mist.geometry.drawRange.count;
  for (const q of [2,1,0]) {
    W.quality = q;
    const active = tick(pole.x,pole.z);
    assert(active.some(cone));
    assert(active.length<=[24,48,72][q]);
    if (q<2) assert(g.drawRange.count<high && mist.geometry.drawRange.count<fogHigh);
  }
  applyTimeOfDay(W,12);
  assert(!tick(pole.x,pole.z).some(cone));
  applyTimeOfDay(W,0);
  assert(tick(pole.x,pole.z).some(cone));
  assert(W.knockLamp(pole,1,0,13));
  assert(!tick(pole.x,pole.z).some(cone));
  const trap = W.traps[0].mesh;
  const glow = () => tick(trap.position.x,trap.position.z).find(e=>Math.abs(e.axis.length()-11)<.001).color.x;
  const before = glow();
  trap.material.emissiveIntensity = 1.4;
  assert(glow()>before);
  assert.equal(tick(8000,8000).length,0);
  assert(!lights.visible);
  W.dispose();
`,v);
console.log('Volumetric lighting OK on Neon Harbor, including sign axes, gantries, day/night, broken lamps, quality and culling.');
