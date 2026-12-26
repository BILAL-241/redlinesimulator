'use strict';
// THREE_PATH=/path/to/three.min.js node test/road-reflection-test.js
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
const ctx = {assert,console}; ctx.window = ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for (const name of ['util','data','terrain','world']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8'),ctx);
}
vm.runInContext(`
  const scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(62,16/9,.35,7000);
  const up = new THREE.Vector3(0,1,0), focus = {x:0,z:0};
  const W = {scene,quality:2,sky:makeSky(),roadMesh:new THREE.Group(),terrain:new THREE.Group(),
    water:new THREE.Group(),chunks:[],ground(x,z,g){Object.assign(g,{y:0,nx:up.x,ny:up.y,nz:up.z});}};
  scene.add(eye,W.sky,W.roadMesh,W.terrain,W.water);
  W.water.visible=false;
  const far=new THREE.Group(), near=new THREE.Group(), label=new THREE.Sprite();
  far.userData.api=near.userData.api={dims:{L:4}};
  near.add(label); far.position.x=200; scene.add(near,far);
  W.sky.position.set(1,3,4);
  const mirror=makeRoadMirror(W), u=mirror.uniforms;
  const sh={...THREE.ShaderLib.standard,uniforms:{}};
  wetRoadShader(sh,mirror);
  assert.equal(sh.uniforms.uStreet,u.uStreet);
  assert(sh.fragmentShader.includes('texture2D(uStreet,coord)'));
  const previous={}, renderer={
    target:previous,toneMapping:THREE.ACESFilmicToneMapping,shadowMap:{autoUpdate:true},
    getDrawingBufferSize(size){return size.set(1920,1080);},
    getRenderTarget(){return this.target;}, setRenderTarget(t){this.target=t;},clear(){},
    render(sc,camera){
      count++;
      assert.equal(sc,scene);
      assert(!eye.visible && !W.roadMesh.visible && !W.terrain.visible && !W.water.visible);
      assert(!label.visible && !far.visible && near.visible);
      assert.equal(this.target.texture,u.uStreet.value);
      assert.equal(this.toneMapping,THREE.NoToneMapping);
      assert(!this.shadowMap.autoUpdate);
      assert(W.sky.position.equals(camera.position));
      assert(Math.abs(camera.position.dot(up)+eye.position.dot(up))<1e-5);
      if (fail) throw Error('mirror failed');
    }
  };
  let count=0,fail=false;
  function checkState(){
    assert(eye.visible && W.roadMesh.visible && W.terrain.visible && !W.water.visible);
    assert(W.sky.position.equals(new THREE.Vector3(1,3,4)));
    assert(label.visible && far.visible && near.visible);
    assert(renderer.shadowMap.autoUpdate);
    assert.equal(renderer.target,previous);
    assert.equal(renderer.toneMapping,THREE.ACESFilmicToneMapping);
  }
  for (const slope of [0,.08,-.12]) {
    up.set(0,1,slope).normalize();
    eye.position.set(0,2.5,7); eye.lookAt(0,1,-6);
    mirror.render(renderer,eye,focus,.1); checkState();
    const vp=u.uStreetVP.value, plane=new THREE.Plane(up,0);
    const base=new THREE.Vector3(1.4,0,0), top=base.clone().addScaledVector(up,1.8);
    const reflected=plane.projectPoint(top,new THREE.Vector3()).multiplyScalar(2).sub(top);
    const hit=new THREE.Line3(eye.position,reflected);
    const onRoad=plane.intersectLine(hit,new THREE.Vector3());
    const uv=onRoad.clone().applyMatrix4(vp), street=top.clone().applyMatrix4(vp);
    assert(Math.hypot(uv.x-street.x,uv.y-street.y)<1e-5);
    assert(street.z > -1 && street.z < 1);
    assert(reflected.clone().applyMatrix4(vp).z < -1);
    assert(onRoad.clone().project(eye).y < base.clone().project(eye).y);
    assert(top.clone().project(eye).y > base.clone().project(eye).y);
  }
  assert.equal(u.uStreet.value.image.width,768);
  W.quality=0; mirror.render(renderer,eye,focus,.01);
  assert.equal(u.uStreet.value.image.width,288);
  const n=count; mirror.render(renderer,eye,focus,.01);assert.equal(count,n);
  fail=true; eye.position.x+=10;
  assert.throws(()=>mirror.render(renderer,eye,focus,.01),/mirror failed/);checkState();
  mirror.dispose();
`,ctx);
console.log('Road mirror: inverted projection and clipping on flat and sloped roads, resize, cadence and state restoration OK');
