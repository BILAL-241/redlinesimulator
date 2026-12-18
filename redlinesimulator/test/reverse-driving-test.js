'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const ctx=vm.createContext({console,document:{},localStorage:{getItem(){return null},setItem(){}},TERR:{r0:100000}}); ctx.window=ctx;
for(const file of ['util','data','save','engine','vehicle','game']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),ctx);
const rows=vm.runInContext(`(()=>{
function world(theme,surf){return {map:{theme},ground(_x,_z,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,surf,water:false});},colsAt(_x,_z,o){o.length=0;return o;}};}
function stage(v,W,key,countdown=false){
 Object.assign(Game,{player:v,W,ev:countdown?{state:'countdown'}:null,onFoot:false,traffic:[],parked:[],chasers:[],kmAcc:0,outT:0,waterT:0,driftTick(){},checkTraps(){},nearMiss(){},updateEvent(){}});
 Input.keys=key?{[key]:true}:{}; Input.poll(SIM_DT);
 return n=>{for(let i=0;i<n;i++)Game.simStep(SIM_DT);return v.vf;};
}
const rows=[];
for(const handling of ['arcade','weighted']) {
 settings.handling=handling;
 for(const car of [CARS[0],CARS.find(c=>c.cls==='Hyper')]) for(const theme of ['city','alpine']){
  const measure=surf=>{const v=new Vehicle(car.id,null,'player'),tick=stage(v,world(theme,surf),'KeyS');
   const at2=-tick(180)*3.6,at20=-tick(1620)*3.6,gear=v.gear; Input.keys={};Input.poll(SIM_DT);
   return {at2,at20,gear,released:-tick(180)*3.6};};
  const grass=measure(1),paved=measure(0),forward=stage(new Vehicle(car.id,null,'player'),world(theme,1),'KeyW')(1800)*3.6;
  const countdown=stage(new Vehicle(car.id,null,'player'),world(theme,0),'KeyS',true)(270);
  const v=new Vehicle(car.id,null,'player');v.vz=15;const braking=stage(v,world(theme,1),'KeyS')(18);
  rows.push({handling,theme,car:car.name,grass,paved,forward,countdown,braking,brakeLights:v.braking});
 }
}
return rows;
})()`,ctx);
for(const row of rows){
 const {grass,paved,forward,countdown,braking,brakeLights,car,theme}=row;
 const label=row.handling+'/'+theme+'/'+car;
 assert(grass.at2>19,label+': takes too long to back up on grass');
 assert(grass.at20>26&&grass.at20<38,label+': grass reverse should be useful but limited');
 assert(paved.at2>grass.at2&&paved.at20>grass.at20&&paved.at20<51,label+': preserve better pavement traction');
 assert(forward>paved.at20&&grass.gear===-1&&Math.abs(grass.released)<grass.at20/2,label+': reverse slower than forward and coasts when released');
 assert.equal(countdown,0,label+': no powered race-grid creep');
 assert(braking>0&&braking<15&&brakeLights,label+': S slows a traveling car before reverse');
}
console.log('Reverse: keyboard-to-physics grass launch and speed, road grip, forward braking, gear, release and countdown all OK');
