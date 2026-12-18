'use strict';
// Deterministic browser-independent verification of display scale and gameplay-clock parity.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const env = { assert, console, document: {}, innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 2,
  THREE: { NoToneMapping: 0, LinearEncoding: 1, ACESFilmicToneMapping: 2, sRGBEncoding: 3, Scene: class {} },
  settings: { quality: 'auto' }, SIM_DT: 1 / 120 };
env.window = env;
vm.createContext(env);
for (const f of ['engine.js','game.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f),'utf8'),env,{filename:f});
vm.runInContext(`
const renderCalls = { size: [], compositions: 0, disposals: 0 };
const Post = { on: false, resize() {}, dispose() { this.on = false; renderCalls.disposals++; },
  init() { this.on = true; this.bloom = {}; renderCalls.compositions++; return true; } };
GL.renderer = { shadowMap: {}, setPixelRatio(n) { this.pr = n; }, setSize(w, h) { renderCalls.size.push([w,h]); } };
assert.equal(initialAutoQuality(1920, { hardwareConcurrency: 2, deviceMemory: 4 }),0);
assert.equal(initialAutoQuality(1920, { hardwareConcurrency: 4 }),1);
assert.equal(initialAutoQuality(1920, { hardwareConcurrency: 12, deviceMemory: 16 }),2);
assert.equal(graphicsPixelRatio(0,1280,720,2),0.7);
assert.equal(graphicsPixelRatio(0,3840,2160,2),900/2160);
assert.equal(graphicsPixelRatio(0,1280,720,.5),.5);
assert.equal(graphicsPixelRatio(1,1280,720,2),1.25);
assert.equal(graphicsPixelRatio(2,1280,720,2),1.75);
settings.quality = 'low'; applyQuality();
assert.equal(GL.renderer.pr,0.7);
assert.equal(GL.renderer.shadowMap.enabled,false); assert.equal(Post.on,false);
assert.equal(GL.renderer.toneMapping,THREE.ACESFilmicToneMapping); assert.equal(GL.renderer.outputEncoding,THREE.sRGBEncoding);
assert.equal(renderCalls.compositions,0);
settings.quality = 'medium'; applyQuality();
assert.equal(GL.renderer.shadowMap.enabled,true); assert.equal(Post.on,true);
settings.quality = 'high'; applyQuality();
assert.equal(GL.renderer.pr,1.75); assert.equal(Post.on,true);
settings.quality = 'low'; applyQuality();
assert.equal(Post.on,false); assert.equal(GL.renderer.shadowMap.enabled,false);
assert(renderCalls.disposals>0);
const cadence = {};
let mini = 0, big = 0;
for(let i=0;i<120;i++) {
  if(mapRedrawDue(cadence,'mini',1/60,1/12)) mini++;
  if(mapRedrawDue(cadence,'big',1/60,1/8)) big++;
}
assert.equal(mini,25); assert.equal(big,17); // one immediate paint, then frames at the preset rates
GL.q = 2;
for (let i=0;i<120;i++) assert(mapRedrawDue(cadence,'mini',1/60,1/12));
settings.quality = 'auto'; GL.autoQ = 2; resetAutoQualitySamples();
const tick = function (fps,s) { for(let i=0;i<fps*s;i++) autoQualityTick(1/fps); };
resetAutoQualitySamples(); tick(30,3); assert.equal(GL.autoQ,1);
tick(30,3); assert.equal(GL.autoQ,0);
autoQualityTick(7); assert.equal(GL.autoQ,0); // never infer slow gameplay from a suspended tab
tick(60,30); assert.equal(GL.autoQ,0); // cooldown and new good streak
tick(60,24); assert.equal(GL.autoQ,1); // can recover
tick(60,35); assert.equal(GL.autoQ,2);
resetAutoQualitySamples(); tick(30,3); assert.equal(GL.autoQ,1);
tick(60,53); assert.equal(GL.autoQ,2); // can recover again, unlike the old one-shot limiter
resetAutoQualitySamples(); tick(18,1.4); assert.equal(GL.autoQ,0); // sustained severe lag skips Medium
const steps = [];
for (const q of ['low','high']) {
  settings.quality = q; applyQuality(); Game.W = {}; Game.mode = 'roam'; Game.acc = 0; Game.simT = 0;
  let n = 0; Game.simStep = () => n++; Game.worldFrame = Game.render = Game.camera = () => {};
  Input.poll = () => {}; Input.was = () => false;
  for(let i=0;i<120;i++) Game.frame(1/60);
  steps.push(n);
}
assert.equal(steps[0],240);
assert.equal(steps[0],steps[1]);
`,env);
console.log('Graphics: low render scaling, shadow/bloom bypass, map cadence, Auto downgrade/recovery and unchanged fixed-step simulation OK');
