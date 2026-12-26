'use strict';
// THREE_PATH=/path/to/three.min.js node test/pbr-test.js
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const assert = require('node:assert/strict');
const ctx = { console, assert, localStorage: { getItem() { return null; }, setItem() {} } };
ctx.window = ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH, 'utf8'), ctx);
for (const name of ['util','data','save','models','carmodels','terrain','world','engine']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', name + '.js'), 'utf8'), ctx);
}
vm.runInContext(`
  const car = CARS[0], root = new THREE.Group();
  for (const name of ['Paint 1','Paint 2','windscreen','Trim']) {
    const m = new THREE.MeshBasicMaterial(); m.name = name;
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
  }
  CarModels.tpl[car.id] = { root, s: 1, cx: 0, minY: 0, cz: 0, W: 2, H: 1.5, L: 4 };
  FINISHES.forEach((finish, i) => {
    const mods = defaultMods(car.id); mods.finish = i;
    const mats = makeCarMats(mods);
    const imported = CarModels.make(car, mods);
    const [base, secondary, windowMesh, trim] = imported.userData.api.body.children[0].children;
    Garage.mods = mods; Garage.car = imported;
    base.material.roughness = 1;
    Garage.setPaintLive();
    for (const m of [mats.paint, base.material, secondary.material]) {
      assert.equal(m.roughness, .38); assert.equal(m.metalness, finish.metal);
      assert.equal(m.clearcoat, finish.clear);
    }
    for (const m of [mats.glass, windowMesh.material, mats.head, mats.tail]) {
      assert.equal(m.roughness, .04); assert.equal(m.metalness, 0);
    }
    for (const m of [...Object.values(mats), trim.material]) {
      assert(m.isMeshStandardMaterial);
      for (const n of [m.roughness, m.metalness]) assert(n >= 0 && n <= 1);
    }
  });
  for (const kind of ['building','marketFront','coastalBuilding']) {
    const sh = { ...THREE.ShaderLib.standard, uniforms: {} };
    propMat(kind).onBeforeCompile(sh);
    assert(sh.fragmentShader.includes('mix(roughnessFactor, 0.04,'));
    assert(sh.fragmentShader.includes('mix(metalnessFactor, 0.00,'));
  }
`, ctx);
console.log('PBR paint, garage, imported materials, lenses and window shaders OK');
