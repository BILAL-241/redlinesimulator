'use strict';
// THREE_PATH=/path/to/three.min.js node test/spill-test.js
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const assert = require('node:assert/strict');
const ctx = {console, assert, Game:{}, localStorage:{getItem(){return null},setItem(){}}};
ctx.window = ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for (const file of ['util','data','save','models','terrain','world','npc']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),ctx);
}
vm.runInContext(`
  const scene = new THREE.Scene(), pool = createSpillLights(scene);
  const p = {x:0,z:0}, car = CARS[0], mods = defaultMods(car.id);
  const mesh = buildCarMesh(car,mods,{low:true,noDriver:true});
  const lead = mesh.clone(true);
  lead.position.set(0,0,7);
  const t = {mesh:lead, active:true, tailMat:cloneTrafficTail(lead,mesh.userData.api.tailMat)};
  const game = {player:{mesh},traffic:[t],parked:[],rivals:[],chasers:[]};
  const tick = (q=0,night=1) => {
    for(let i=0;i<30;i++) pool.update(p,1/60,q,night,game,{});
    return scene.children.filter(l=>l.isPointLight);
  };
  pool.register('neon',-6,3,0,9,.12,.2,0,lin('#43e7cf'));
  pool.register('marketFront',0,0,10,12,4,4,0,lin('#fff'));
  const lights=tick(), tail=lights.find(l=>l.color.r>.9 && l.color.g<.02);
  assert.equal(lights.length,3);
  assert(lights.every(l=>l.intensity>0 && l.position.distanceTo(mesh.position)<l.distance && !l.castShadow));
  assert(tail.position.z>2 && tail.position.z<7);
  const base=tail.intensity;
  t.tailMat.emissiveIntensity=3.6;
  tick();
  assert(tail.intensity>base*3.9);
  assert.equal(mesh.userData.api.tailMat.emissiveIntensity,.9);
  lead.rotation.y=Math.PI/2; tick();
  assert(tail.position.x < -1.5 && Math.abs(tail.position.z-7)<.01);
  assert.equal(tick(2).length,6);
  assert.equal(tick(1).length,4);
  t.active=false; mesh.visible=false;
  assert.equal(tick(0,0).filter(l=>l.intensity>0).length,1);
  p.x=140; p.z=-90;
  assert(tick().every(l=>l.intensity===0));
  const gantry=trapGantry({x:p.x,z:p.z,tx:0,tz:1});
  pool.gantry(gantry);
  const amber=tick().find(l=>l.intensity>0);
  const before=amber.intensity;
  gantry.material.emissiveIntensity=1.4;
  tick();
  assert(amber.intensity>before);
`,ctx);
console.log('Sign and window spill, traffic braking and orientation, distance, quality limits and gantry brightness OK');
