'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const els=new Map(),stored=new Map(),listeners={},garage={show(id,mods){this.id=id;this.mods=mods;this.refresh();},refresh(){this.refreshes=(this.refreshes||0)+1;}};
const ctx={console,Math,Game:{},Garage:garage,Sound:{cash(){}},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)}};
ctx.$=id=>{if(!els.has(id))els.set(id,{innerHTML:'',scrollTop:0});return els.get(id);};
ctx.document={addEventListener(key,f){listeners[key]=f;},getElementById:ctx.$};ctx.window=ctx;ctx.self=ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.THREE_PATH,'utf8'),ctx);
for(const file of ['util','data','save','models','onfoot','ui'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),ctx,{filename:file+'.js'});
function run(s){return vm.runInContext(s,ctx);}
assert.equal(run('DRIVER_OUTFITS.length'),6);
assert.deepEqual(Array.from(run(`
[3,4,5].map(outfit=>{
  const d=Object.assign(defaultDriver(),{outfit,accessory:outfit-2,helmet:0});
  const mesh=buildDriver(d,{seated:false});
  const marker=['bomber-baffle','folded-hood','varsity-badge'][outfit-3];
  const accessory=['sling-bag','neck-headphones','clear-frame-glasses'][outfit-3];
  return !!mesh.getObjectByName(marker) && !!mesh.getObjectByName(accessory) && mesh.userData.legs.length===2 && mesh.userData.arms.length===2;
})
`)),[true,true,true]);
assert(run(`
Object.assign(SAVE.driver,{outfit:4,accessory:2,helmet:0});persist();
SAVE.driver=JSON.parse(localStorage.getItem(SAVE_KEY)).driver;sanitizeSave();
Game.W={scene:new THREE.Scene()};
const first=Game.walkerInit();first.x=12;first.mesh.position.x=12;first.mesh.visible=true;
const firstMesh=first.mesh, unchanged=Game.walkerInit().mesh===firstMesh;
const firstHasOutfit=!!firstMesh.getObjectByName('folded-hood');
Object.assign(SAVE.driver,{outfit:5,accessory:3});
const next=Game.walkerInit();
unchanged && firstHasOutfit && !firstMesh.parent && next.x===12 && next.mesh.position.x===12 && next.mesh.visible &&
 next.mesh.getObjectByName('varsity-badge') && next.mesh.getObjectByName('clear-frame-glasses') && Game.W.scene.children.length===1
`));
assert(run(`
const id=STARTER_CAR; UI.g.id=id; UI.g.tab='paint'; UI.g.draft=defaultMods(id);
UI.g.draft.perf.engine=2;UI.g.draft.spoiler=3;
const wallet=SAVE.money, prev=JSON.stringify(SAVE.owned[id]);
UI.renderBody(); const shown=$('g-body').innerHTML.includes('Midnight Circuit');
UI.garageAct('look',null,'0');const price=modsCost(id,SAVE.owned[id],UI.g.draft);
const previews=shown && Garage.refreshes===1 && UI.g.draft.paint===9 && UI.g.draft.wheelStyle===4 &&
 UI.g.draft.perf.engine===2 && UI.g.draft.spoiler===3 && SAVE.money===wallet &&
 JSON.stringify(SAVE.owned[id])===prev && $('g-body').innerHTML.includes(cr(price)+' total to apply') &&
 $('g-foot').innerHTML.includes('Apply');
SAVE.money=price-1;
!applyDraft(id,UI.g.draft) && previews;
`));
run('SAVE.money=price+5');
listeners.click({target:{closest:()=>({dataset:{a:'apply'}})}});
assert(run('SAVE.money===5 && SAVE.owned[id].paint===9 && Garage.mods===UI.g.draft'));
assert(run("UI.garageAct('look',null,'1'); SAVE.owned[id].paint===9 && Garage.mods.paint===18 && SAVE.money===5"));
console.log('Streetwear: distinct original rigs, persisted accessories, cached on-foot swap; Style Lab: preview, quoted credits, explicit apply OK');
