'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const c=vm.createContext({assert,console,document:{},localStorage:{getItem(){return null},setItem(){}},
 THREE:{SpotLight:class{constructor(){this.intensity=0;this.position={set(){}};this.target={position:{set(){}}};}}},
 profileFor(){return {};},buildCarMesh(){return {userData:{api:{dims:{L:4,W:2}}},traverse(){},add(){}};}});
c.window=c;
for(const f of ['util','data','save','vehicle','game','onfoot'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),c);
vm.runInContext(`
 Object.assign(Game,{parked:[],W:{scene:{add(){}},heightAt(){return 0;}},walkerInit(){return this.walk={mesh:{}};},toast(){},snapCamera(){}});
 Game.makePlayer();const v=Game.player,beam=Game.headL;beam.intensity=7;
 assert.equal(v.headL,beam);Game.getOut();assert.equal(beam.intensity,0);assert.equal(Game.headL,null);
 Game.getIn(v);assert.equal(Game.headL,beam);
`,c);
console.log('Owned headlight: switches off on exit and reconnects on re-entry.');
