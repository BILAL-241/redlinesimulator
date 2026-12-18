'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const callbacks = [], deltas = [];
const sandbox = {
 console, performance: { now: () => 100 }, document: { addEventListener() {} },
 requestAnimationFrame(fn) { callbacks.push(fn); }, initGL: () => true,
 Input: { init() {} }, Garage: { init() {} }, softTexture: () => ({}),
 Particles: class {}, GL: {}, makeWorldEnv() {},
 SAVE: { clock: {}, map: 0 }, MAPS: [{ id: 'test', start: 12 }],
 clamp: (x,lo,hi) => Math.max(lo,Math.min(hi,x)), deltas
};
sandbox.window = sandbox; sandbox.addEventListener = () => {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../src/game.js'),'utf8'),sandbox);
vm.runInContext('Game.toMenu = function() {}; Game.frame = (dt) => deltas.push(dt); Game.init();', sandbox);
for (const t of [99, 115, 131, 164, 314, 330]) callbacks.shift()(t);
assert.equal(deltas.length, 6);
[0,.016,.016,.033,.1,.016].forEach((expected, i) => {
 assert(Math.abs(expected - deltas[i]) < 1e-8, 'frame '+i+' got '+deltas[i]+' instead of '+expected);
});
console.log('Frame timestamps: negative start, 60/30 fps, long stall and recovery OK');
