'use strict';
// Deterministic geography regression. THREE_PATH=/path/to/three.min.js node test/pacific-divide-test.js
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const makeCtx = () => new Proxy({}, {
  get: (_, key) => key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w*h*4) }) :
    /Gradient/.test(String(key)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true
});
const local = new Map();
const sandbox = { console, assert, performance, document: { createElement: () => ({ getContext: makeCtx }) }, localStorage: { getItem(k) { return local.get(k) || null; }, setItem(k,v) { local.set(k,v); } } };
sandbox.window = sandbox; sandbox.self = sandbox; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH, 'utf8'), sandbox);
for (const f of ['util.js','data.js','save.js','terrain.js','world.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f),'utf8'),sandbox,{filename:f});
console.log(vm.runInContext(`
(function () {
  assert.equal(MAPS.map(m=>m.id).join(','),'harbor,dunes,alpine,sakura,salt,port,divide');
  const validate = function (idx) { SAVE.map = idx; sanitizeSave(); assert.equal(SAVE.map,idx); };
  validate(5); validate(6);
  const w = buildWorld(6,2), outer = w.F.outer.route;
  assert.equal(w.map.name,'Pacific Divide');
  assert.equal(w.districts.map(d=>d.name).join(','),'Tideglass Bay,Switchback Hills,Ember Basin');
  assert.equal(w.ground(w.spawn.x,w.spawn.z,{}).surf,0);
  assert.equal(divideZone(w.spawn.x),'coast');
  assert(Math.sin(w.spawn.h)>0.95);
  assert(w.ground(-2220,-300,{}).water,'not a real shoreline');
  assert(Math.abs(terrH(-1700,0) - terrH(-1700,200)) < 2,'town should stay flat');
  assert(terrH(-200,550) > terrH(-1700,0)+20,'foothills should rise above town');
  const zones = new Set(), counts = {}, path = [], near = {}, elevation = {};
  let maxGrade = 0, offRoad = 0, maxCurv = 0;
  for (let s=0; s<outer.len; s+=5) {
    const o=outer.at(s), zone=divideZone(o.x);
    if(path[path.length-1]!==zone) path.push(zone);
    zones.add(zone); counts[zone]=(counts[zone]||0)+5;
    maxGrade=Math.max(maxGrade,Math.abs(terrH(o.x,o.z)-terrH(o.x+o.tx*5,o.z+o.tz*5))/5);
    maxCurv=Math.max(maxCurv,o.k);
    for (const side of [-3,0,3]) {
      const x=o.x-o.tz*side,z=o.z+o.tx*side,g=w.ground(x,z,elevation);
      if(g.surf!==0||g.water) offRoad++;
      assert(Number.isFinite(g.y)&&g.y>w.waterY,'submerged or nonfinite driving surface');
      assert(!w.colsAt(x,z,[]).some(c=>c.c ? Math.hypot(c.x-x,c.z-z)<c.hx : Math.abs(c.x-x)<c.hx && Math.abs(c.z-z)<c.hz),'a collider intersects a travel lane');
    }
  }
  assert.equal(path.join(','),'coast,hills,basin,hills,coast');
  assert.equal(zones.size,3);
  assert(Object.values(counts).every(m=>m>1000),'each district gets >1 km of open road');
  assert.equal(offRoad,0);
  assert(maxGrade<0.16,'main road grade too steep: '+maxGrade);
  assert(maxCurv<1/55,'main loop has an unexpectedly harsh corner');
  // Every link has both endpoints physically on another road, not merely pointing near the map.
  function connected(r, point) {
    return w.net.roads.some(other => other!==r && other.route.nearest(point.x,point.z,-1,near).d < (other.w/2+1.25));
  }
  w.F.links.forEach(function (link) {
    assert(connected(link,link.route.p[0]));
    assert(connected(link,link.route.p[link.route.n-1]));
  });
  assert(w.F.inner.route.p.some(p=>outer.nearest(p.x,p.z,-1,near).d<4),'no continuous junction from town to the main road');
  w.events.forEach(e=>{ assert(e.id.startsWith('divide:')); assert(w.onRoad(e.x,e.z)); });
  assert.equal(w.events.length,8); assert.equal(w.traps.length,8);
  const instanced = w.chunks.reduce((n, c)=>n+c.children.reduce((m, a)=>m+a.count,0),0);
  assert(instanced>1500 && instanced<9000,'district dressing missing or excessive');
  w.dispose();
  const port=buildWorld(5,2);
  assert.equal(TERR.divide,false); assert.equal(port.map.id,'port');
  assert(Math.abs(terrH(0,0))<1e-7,'previous map height should reset correctly');
  port.dispose();
  return 'Pacific Divide: '+(outer.len/1000).toFixed(1)+' km continuous main loop; '+path.join(' → ')+'; grade '+Math.round(maxGrade*100)+'%; '+instanced+' instances; 8 events and 8 traps; travel saves retain indices 5 and 6.';
})()`,sandbox));
