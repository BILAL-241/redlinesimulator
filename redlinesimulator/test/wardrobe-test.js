'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const wx={console,Math}; wx.window=wx;wx.self=wx;vm.createContext(wx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),wx);
for(const file of ['util','data','models']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),wx);
const data=vm.runInContext(`
[0,1,2].map(outfit=>{
 const a=buildDriver(Object.assign(defaultDriver(),{outfit,helmet:0,hair:4,suit:5}));
 const box=new THREE.Box3().setFromObject(a), h=box.max.y-box.min.y;
 const colors=a.children.filter(n=>n.isMesh).map(n=>n.material.color.getHexString());
 return {outfit,n:a.children.length,h,colors,arms:a.userData.arms.length,legs:a.userData.legs.length};
})`,wx);
for(const x of data){assert.equal(x.arms,2);assert.equal(x.legs,2);assert(x.h>1.6&&x.h<2.2);assert(x.colors.length>5)}
assert(data[2].n>data[1].n);
console.log('Character wardrobe: three rigs, animated pivots and outfit-specific detail OK');
