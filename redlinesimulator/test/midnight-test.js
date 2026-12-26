'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const controls = {}, stored = {};
const ctx = vm.createContext({console, assert,
  document:{getElementById(id){return controls[id] ||= {};}, addEventListener(){}},
  localStorage:{getItem(k){return stored[k] || null;},setItem(k,v){stored[k]=v;}},
  select(id,value){controls[id].onclick({target:{closest(){return {dataset:{v:String(value)}};}}});}
});
ctx.window = ctx;
for (const name of ['util','data','save','ui','game']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8'),ctx,{filename:name+'.js'});
}
vm.runInContext(`
  const map = MAPS[SAVE.map];
  SAVE.clock[map.id] = 14.75;
  assert.equal(mapClock(map),0);
  UI.renderSettings();
  select('s-day',1);
  assert.equal(Game.hours,14.75);
  Game.W = {map}; Game.player = {x:0,z:0,h:0};
  Game.hours = 17.5;
  select('s-day','midnight');
  assert.equal(Game.hours,0);
  Game.savePos();
  assert.equal(SAVE.clock[map.id],17.5);
  select('s-day',4);
  assert.equal(Game.hours,17.5);
  assert.equal(settings.daySpeed,4);
  select('s-day','midnight');
  select('s-time',12);
  assert.equal(mapClock(map),12);
  assert.equal(settings.midnight,false);
`,ctx);
console.log('Midnight default, manual presets, cycle controls and per-map clock restoration OK');
