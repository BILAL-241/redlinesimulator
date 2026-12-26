'use strict';
// THREE_PATH=/path/to/three.min.js node test/clearcoat-test.js
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const ctx={assert,console};ctx.window=ctx.self=ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for (const f of ['util','data','models','engine']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),ctx);
}
vm.runInContext(`
  const scene = new THREE.Scene(), focus = {x:0,y:0,z:0}, car = new THREE.Group();
  car.userData.api = {};
  const gain = {value:1}, W = {scene,quality:2,sky:new THREE.Group(),
    weather:{group:new THREE.Group()},roadMirror:{uniforms:{uMirrorGain:gain}}};
  GL.camera = new THREE.PerspectiveCamera();
  scene.add(GL.camera,car,W.weather.group,W.sky);
  const probe = makePaintProbe(W), faces = [], previous = {};
  let fail = false;
  const renderer = {target:previous,autoClear:true,shadowMap:{autoUpdate:true},toneMapping:THREE.ACESFilmicToneMapping,
    getRenderTarget(){return this.target;},
    setRenderTarget(t,face){this.target=t;if(t!==previous) faces.push(face);},
    render(sc,camera){
      assert.equal(sc,scene);
      assert.equal(gain.value,0);
      assert(!car.visible && !GL.camera.visible && !W.weather.group.visible);
      assert.equal(this.target.width,W.quality===2 ? 256 : 128);
      assert(camera.getWorldPosition(new THREE.Vector3()).equals(W.sky.position));
      assert.equal(coatStreet.value,null);
      if (fail) throw Error('capture failed');
    }
  };
  function capture(){
    probe.render(renderer,focus,1/30);
    const ready = coatStrength.value;
    assert.equal(!!coatStreet.value,!!ready);
    probe.clear();
    return ready;
  }
  for(let i=0;i<5;i++) assert.equal(capture(),0);
  assert.equal(capture(),1);
  assert.deepEqual(faces,[0,1,2,3,4,5]);
  assert.equal(coatStreet.value,null);
  focus.x=100;assert.equal(capture(),0);
  W.quality=1;assert.equal(capture(),0);
  fail=true;assert.throws(capture,/capture failed/);
  assert.equal(renderer.target,previous);
  assert.equal(renderer.toneMapping,THREE.ACESFilmicToneMapping);
  assert(renderer.shadowMap.autoUpdate && car.visible && GL.camera.visible && W.weather.group.visible);
  assert.equal(gain.value,1);
  W.quality=0;assert.equal(capture(),0);
  probe.dispose();
`,ctx);
console.log('Clearcoat capture: six faces, fallback, teleport, quality settings and state restoration OK');
