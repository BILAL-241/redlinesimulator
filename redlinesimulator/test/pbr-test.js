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
  const truck = new THREE.Group();
  for (const x of [-.8,.8]) for (const z of [-2,-1,2]) {
    const tyre = new THREE.Mesh(new THREE.BoxGeometry(.24,.68,.32));
    tyre.position.set(x,.34,z); truck.add(tyre);
  }
  CarModels.prepare('truckTest', truck);
  const contacts = CarModels.models.truckTest.contacts;
  assert.equal(contacts.length, 6);
  assert(contacts.every(p => Math.abs(Math.abs(p.x)-.8)<.001 && [-2,-1,2].includes(Math.round(p.z))));
  FINISHES.forEach((finish, i) => {
    const mods = defaultMods(car.id); mods.finish = i;
    const mats = makeCarMats(mods);
    const imported = CarModels.make(car, mods);
    assert.equal(imported.userData.api.contactShadow.geometry.index.count, 30);
    assert(imported.clone(true).getObjectByName('contact-shadow').isMesh);
    const [base, secondary, windowMesh, trim] = imported.userData.api.body.children[0].children;
    Garage.mods = mods; Garage.car = imported;
    base.material.roughness = 1;
    secondary.material.clearcoatRoughness = .6;
    secondary.material.clearcoat = 0;
    Garage.setPaintLive();
    for (const m of [mats.paint, base.material, secondary.material]) {
      assert.equal(m.roughness, .38); assert.equal(m.metalness, finish.metal);
      assert.equal(m.clearcoat, finish.clear);
      assert(m.clearcoat > 0);
      assert.equal(m.clearcoatRoughness, 0);
      const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
      m.onBeforeCompile(shader);
      assert(shader.fragmentShader.includes('clearcoatNormal = normalize(geometryNormal'));
      assert(shader.fragmentShader.includes('textureCube(uCoatStreet'));
      assert(shader.vertexShader.includes('vPanel = position'));
      assert(!shader.fragmentShader.includes('}#define'));
    }
    for (const m of [mats.glass, windowMesh.material, mats.head, mats.tail]) {
      assert.equal(m.roughness, .04); assert.equal(m.metalness, 0);
    }
    for (const m of [...Object.values(mats), trim.material]) {
      assert(m.isMeshStandardMaterial);
      for (const n of [m.roughness, m.metalness]) assert(n >= 0 && n <= 1);
    }
  });
  // Wrapped central differences must sum to zero around each row and column
  // (allowing for quantization when converting the normals to RGB8).
  for (const [seed, size, fine] of [[1729, 256, 1], [923, 128, .38]]) {
    const tex = noiseNormalMap(seed, size, fine), pixels = tex.image.data;
    assert.equal(tex.wrapS, THREE.RepeatWrapping);
    assert.equal(tex.wrapT, THREE.RepeatWrapping);
    assert.equal(tex.encoding, THREE.LinearEncoding);
    assert(tex.generateMipmaps);
    let energy = 0;
    for (let i = 0; i < size; i++) {
      let slopeX = 0, slopeY = 0;
      for (let j = 0; j < size; j++) {
        const a = 4 * (i * size + j), b = 4 * (j * size + i);
        const x = pixels[a] - 127.5, y = pixels[a + 1] - 127.5, z = pixels[a + 2] - 127.5;
        assert(z > 0 && Math.abs(Math.hypot(x, y, z) - 127.5) < .87);
        energy += x * x + y * y;
        slopeX += x / z;
        slopeY += (pixels[b + 1] - 127.5) / (pixels[b + 2] - 127.5);
      }
      assert(Math.abs(slopeX) < .3 && Math.abs(slopeY) < .3);
    }
    assert(energy > 100 * size * size);
  }
  const road = { ...THREE.ShaderLib.standard };
  roadNormals(road);
  assert(road.vertexShader.includes('transformed.xz'));
  assert(road.fragmentShader.includes('texture2D( normalMap, vDetailUV )'));
  assert(road.fragmentShader.includes('dFdx( vDetailUV.st )'));
  const shared = propMat('wall').normalMap;
  assert(shared && !propMat('std').normalMap);
  for (const kind of ['building','marketFront','coastalBuilding','divideBarn']) {
    const sh = { ...THREE.ShaderLib.standard, uniforms: {} };
    const mat = propMat(kind, shared);
    assert.equal(mat.normalMap, shared);
    mat.onBeforeCompile(sh);
    assert(sh.vertexShader.includes('dot(mvPosition.xyz, normalize(across))'));
    assert(sh.fragmentShader.includes('interior = roomInterior(roomUV, floor(roomGrid)'));
    assert(sh.fragmentShader.includes('totalEmissiveRadiance *= mix'));
    assert(!sh.fragmentShader.includes('}#define'));
    assert.equal(sh.uniforms.uNight, NIGHT);
    assert(sh.fragmentShader.includes('mix(normal, smoothNormal,'));
    assert(sh.fragmentShader.includes('mix(roughnessFactor, 0.04,'));
    assert(sh.fragmentShader.includes('mix(metalnessFactor, 0.00,'));
  }
`, ctx);
console.log('PBR paint, garage, imported materials, lenses, seamless normal maps and interior window shaders OK');
