'use strict';
// THREE_PATH=/path/to/three.min.js node test/rain-test.js
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={assert,console,localStorage:{getItem(){return null},setItem(){}}};
ctx.window=ctx.self=ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for(const name of ['util','data','save','models','terrain','world','engine']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8'),ctx,{filename:name+'.js'});
}
vm.runInContext(`
  const W={sky:makeSky(),scene:new THREE.Scene(),quality:0,night:1};
  const weather=makeStreetWeather(W,new THREE.Texture());
  const rain=weather.group.getObjectByName('rain-streaks');
  const mist=weather.group.getObjectByName('wheel-mist');
  assert.equal(rain.geometry.instanceCount,5200);
  const seeds=rain.geometry.attributes.dropSeed;
  assert(seeds.isInstancedBufferAttribute && seeds.count===5200 && seeds.itemSize===4);
  assert(!rain.material.depthWrite && rain.material.depthTest);
  const mirror=makeRoadMirror(W), shader={...THREE.ShaderLib.standard,uniforms:{}};
  wetRoadShader(shader,mirror);
  assert.equal(shader.uniforms.uRainTime,rain.material.uniforms.uRainTime);
  assert.equal(shader.uniforms.uRainTime,W.sky.material.uniforms.uTime);
  assert(shader.fragmentShader.includes('rainRing(rainPos'));
  assert(!shader.fragmentShader.includes('}#define'));
  const car=CARS[0], mesh=buildCarMesh(car,defaultMods(car.id),{noDriver:true});
  const player={mesh,x:0,z:0,vx:0,vz:0};
  const game={player,traffic:[],rivals:[],chasers:[]};
  const attr=mist.geometry.attributes;
  const live=()=>Array.from(attr.aAlpha.array).filter(a=>a>0).length;
  const tick=(n,remote={})=>{for(let i=0;i<n;i++) weather.update(1/60,game,remote,720);};
  tick(30);assert.equal(live(),0);
  for(const direction of [1,-1]){
    player.vz=direction*30;
    tick(2);
    assert.equal(live(),4);
    const patches=mesh.userData.tyreContacts;
    for(const wheel of patches){
      assert(attr.aAlpha.array.some((alpha,i)=>{
        const trail=direction*(wheel.z-attr.position.getZ(i));
        return alpha>0 && Math.abs(wheel.x-attr.position.getX(i))<.01 && trail>0 && trail<.55;
      }));
    }
    player.vz=0;tick(40);assert.equal(live(),0);
  }
  const traffic={mesh:mesh.clone(true),vx:28,vz:0,active:true};
  game.traffic.push(traffic);tick(4);assert(live()>0);
  traffic.mesh.visible=false;tick(40);assert.equal(live(),0);
  traffic.mesh.visible=true;traffic.mesh.position.x=100;tick(30);assert.equal(live(),0);
  traffic.mesh.position.x=5;game.traffic=[];traffic.seen=true;
  tick(8,{other:traffic});assert(live()>0);
  assert.equal(seeds.version,0);
  disposeTree(W.scene);mirror.dispose();
`,ctx);
console.log('Rain: 5200 static GPU seeds, shared ripple clock, moving tyres, reverse, idle, traffic, distance and remote spray OK');
