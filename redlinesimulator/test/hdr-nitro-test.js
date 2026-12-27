'use strict';
// THREE_PATH=/path/to/three.min.js node test/hdr-nitro-test.js
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={assert,console,localStorage:{getItem(){return null},setItem(){}}};
ctx.window=ctx.self=ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for(const name of ['util','data','save','models','terrain','world','engine']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8'),ctx,{filename:name+'.js'});
}
vm.runInContext(`
  const gl={getInternalformatParameter:()=>[4,2]};
  const renderer={capabilities:{isWebGL2:true},extensions:{has:n=>n==='EXT_color_buffer_float'},getContext:()=>gl};
  for(const q of [1,2]){
    const target=hdrSceneTarget(renderer,q);
    assert.equal(target.texture.type,THREE.HalfFloatType);
    assert.equal(target.texture.encoding,THREE.LinearEncoding);
    assert.equal(target.samples,q===2?4:2);
  }
  gl.getInternalformatParameter=()=>[];
  assert(!hdrSceneTarget(renderer,2).isWebGLMultisampleRenderTarget);
  renderer.extensions.has=()=>false;
  assert.equal(hdrSceneTarget(renderer,2),null);
  const rt=()=>new THREE.WebGLRenderTarget(8,8);
  const pass={renderTargetBright:rt(),renderTargetsHorizontal:[rt()],renderTargetsVertical:[rt()],
    highPassUniforms:{smoothWidth:{}},materialHighPassFilter:{},materialCopy:{}};
  configureHDRBloom(pass);
  for (const t of [pass.renderTargetBright,...pass.renderTargetsHorizontal,...pass.renderTargetsVertical]) {
    assert.equal(t.texture.type,THREE.HalfFloatType);
    assert.equal(t.depthBuffer,false);
  }
  assert(pass.threshold>1 && pass.highPassUniforms.smoothWidth.value>0);
  assert.equal(pass.materialCopy.blendSrc,THREE.OneFactor);
  function check(api) {
    const v={api,boosting:false,vf:50};
    const tick=(driving=true)=>updateNitroJets(v,driving,1.5,1/60);
    assert.equal(tick(),0);
    assert(!v.jets);
    v.boosting=true;
    assert(tick()>0);
    const {group,tip,uniforms}=v.jets;
    assert.equal(group.parent,api.body);
    assert.equal(group.children.length,2);
    assert(group.children.every(p=>p.material.depthTest&&!p.material.depthWrite&&!p.castShadow));
    assert.equal(group.children[0].position.x,-group.children[1].position.x);
    assert.equal(group.children[1].position.z,tip.z);
    assert(Math.abs(group.scale.x*api.body.scale.x-1)<1e-6);
    for(let i=0;i<20;i++) tick();
    assert(uniforms.uPower.value>.99 && uniforms.uLength.value>1.5);
    v.boosting=false;
    assert(tick()>.1);
    for(let i=0;i<20;i++) tick();
    assert(!group.visible);
    v.boosting=true;
    assert(tick()>0 && group.visible && v.jets.group===group);
    assert.equal(tick(false),0);
    v.water=true;
    assert.equal(tick(),0);
    v.water=false;v.parked=true;
    assert.equal(tick(),0);
  }
  const car=CARS[0], mesh=buildCarMesh(car,defaultMods(car.id),{low:true,noDriver:true});
  check(mesh.userData.api);
  const body=new THREE.Group();
  body.scale.setScalar(.012);
  check({body,dims:{L:4,W:2,wheelR:.32}});
`,ctx);
console.log('HDR targets, highlight extraction settings, fallback and twin jet placement, scaling, boost and shutoff OK.');
