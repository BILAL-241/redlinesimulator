'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const f=path.join(__dirname,'../src/cockpit.js'),nodeApi=require(f);
assert.equal(nodeApi.styleFor({body:'hatch',edition:'street'}),'city');
assert.equal(nodeApi.styleFor({body:'sedan',edition:'fastback'}),'touring');
assert.equal(nodeApi.styleFor({body:'coupe',edition:'track'}),'track');
assert.deepEqual(nodeApi.numbers({vf:-10,gear:-1,rpm:1.4,steer:2},true),{speed:22,unit:'MPH',gear:'R',rpm:1,steer:1});
const canvas={getContext:()=>({fills:[],fillRect(){},fillText(value){this.fills.push(value)}})};
const ctx={console,document:{createElement:()=>canvas},module:{exports:{}}};ctx.window=ctx;ctx.self=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
const a=ctx.module.exports;for(const name of ['city','touring','track']){
 const c=a.build(name);assert(c.root.getObjectById(c.wheel.id));assert(!c.root.visible);
 a.update(c,{vf:25,rpm:.8,gear:3,steer:.4},false,.12);
 assert(c.g.fills.includes('90'));assert(c.g.fills.includes('3'));assert(c.wheel.rotation.z<0);
}
console.log('Cockpit: three layouts, 3D geometry, live speed and gear, steering, reverse and units OK');
