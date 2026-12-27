'use strict';
// THREE_PATH=/path/to/three.min.js node test/motion-blur-test.js
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const v={console,assert};
v.window=v.self=v;
vm.createContext(v);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),v);
for(const file of ['util','terrain']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),v);
}
vm.runInContext(`
  const readBuffer = new THREE.WebGLRenderTarget(800,450);
  const fin={uniforms:THREE.UniformsUtils.clone(FinalShader.uniforms),material:{defines:{}}};
  const motion=makeCameraMotion({readBuffer},fin,true), u=fin.uniforms;
  assert.equal(u.tDepth.value,readBuffer.depthTexture);
  assert(readBuffer.depthTexture.isDepthTexture);
  motion.setSize(800,450);
  const camera=new THREE.PerspectiveCamera(62,800/450,.35,7000);
  const scene=new THREE.Scene();
  scene.add(camera);
  const frame=(mode=0,dt=1/60)=>{
    motion.prepare(scene,camera,dt,mode);
    const active=motion.enabled;
    motion.commit();
    return active;
  };
  camera.position.set(1080,3,1200);
  assert(!frame()&&!frame());
  const previous=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  camera.position.x+=.45;
  assert(frame());
  function velocity(z){
    const point=new THREE.Vector3(1080,3,1200-z);
    const current=point.clone().project(camera);
    const expected=point.applyMatrix4(previous), actual=current.clone().applyMatrix4(u.uToPrevious.value);
    assert(actual.distanceTo(expected)<1e-9);
    return actual.x-current.x;
  }
  assert(Math.abs(velocity(5)/velocity(50)-10)<1e-7);
  camera.rotation.y=.018;
  assert(frame() && u.uShutter.value>0);
  camera.position.z+=.1;
  assert(!frame(1));
  camera.position.x+=50;
  assert(!frame(1));
  camera.position.z++;
  assert(!frame(1,.1));
  assert(!frame(1));
  camera.position.z++;
  assert(frame(1));
  assert(!frame(null));
  camera.position.z++;
  assert(!frame(1));
  motion.setSize(600,338);
  camera.position.z++;
  assert(!frame(1) && u.uPixel.value.x===1/600);
  const car=new THREE.Group(), body=new THREE.Mesh(), shadow=new THREE.Mesh();
  shadow.material.depthWrite=false;
  car.userData.api={dims:{L:4}}; car.add(body,shadow);
  const traffic=car.clone(true), road=new THREE.Mesh(), dash=new THREE.Mesh();
  dash.name='redline-cockpit';
  scene.add(car,traffic,road); camera.add(dash);
  camera.position.z+=.3;
  assert(frame(2)===false);
  camera.position.z+=.3;
  assert(frame(2));
  const old=new THREE.Color(.4,.2,.1), background=new THREE.Color(.2,.8,.2);
  scene.background=background;
  const renderer={
    shadowMap:{autoUpdate:true},autoClear:true, target:readBuffer,
    getRenderTarget(){return this.target;}, setRenderTarget(t){this.target=t;},
    getClearColor(c){return c.copy(old);},getClearAlpha(){return .7;},
    setClearColor(c,a){this.color=c;this.alpha=a;}, clear(){},
    render(s,cam){
      assert(s.overrideMaterial && s.background===null);
      assert.equal(s.overrideMaterial.uniforms.tDepth.value,readBuffer.depthTexture);
      assert.equal(this.target.texture,u.tCars.value);
      assert(cam.layers.test(body.layers) && cam.layers.test(traffic.children[0].layers));
      assert(cam.layers.test(dash.layers));
      assert(!cam.layers.test(shadow.layers) && !cam.layers.test(road.layers));
      throw Error('simulated mask draw failure');
    }
  };
  assert.throws(()=>motion.render(renderer),/simulated mask/);
  assert.equal(camera.layers.mask,1);
  assert.equal(scene.overrideMaterial,null);
  assert.equal(scene.background,background);
  assert.equal(renderer.target,readBuffer);
  assert(renderer.autoClear && renderer.shadowMap.autoUpdate && renderer.color.equals(old));
  assert.equal(renderer.alpha,.7);
  motion.dispose();readBuffer.dispose();
`,v);
console.log('Camera blur: parallax, rotation, history resets, vehicle and dashboard masking, occlusion inputs and state restoration OK');
