'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sb=vm.createContext({console,document:{},localStorage:{getItem(){return null},setItem(){}},TERR:{r0:100000}});sb.window=sb;
for(const f of ['util','data','save','engine','vehicle','game','npc'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),sb);
const x=vm.runInContext(`(()=>{
 const route={len:1200,n:1,closed:false,at(s,o){return Object.assign(o,{x:0,z:s,tx:0,tz:1});}},road={w:0,route};
 const W={night:.5,map:{theme:'city'},ground(x,z,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,surf:0,water:false});},colsAt(x,z,o){o.length=0;return o;}};
 const make=(s,speed)=>({x:0,y:0,z:s,h:0,s,dir:1,speed,cruise:speed,vx:0,vz:speed,halfL:2.2,halfW:.95,knock:0,wreckAge:null,mass:1,
 route,road,active:true,tailMat:{emissiveIntensity:1.35},mesh:{visible:true,position:{set(x,y,z){Object.assign(this,{x,y,z});}},rotation:{set(x,y,z){Object.assign(this,{x,y,z});}}}});
 const t=make(20,23.8),p=new Vehicle(0,null,'player');p.setPose(0,115,0);
 Object.assign(Game,{W,player:p,onFoot:false,ev:null,traffic:[t],parked:[],chasers:[],kmAcc:0,spark:{emit(){}},driftTick(){},checkTraps(){},nearMiss(){}});
 const tick=()=>Game.simStep(SIM_DT);
 let closest=Infinity,peak=0,brakesOn=false,lightOn=false;
 for(let i=0;i<2700;i++){const before=t.speed;tick();closest=Math.min(closest,p.z-t.z-4.4);peak=Math.max(peak,(before-t.speed)/SIM_DT);brakesOn=brakesOn||t.braking;lightOn=lightOn||t.tailMat.emissiveIntensity===3.6;}
 const stopped=t.speed===0&&t.mesh.visible&&t.active&&t.braking&&t.tailMat.emissiveIntensity===3.6;
 p.setPose(100,115,0);for(let i=0;i<180;i++)tick();
 const resumed=t.speed>4&&t.speed<5.5&&!t.braking&&Math.abs(t.tailMat.emissiveIntensity-1.35)<1e-6;
 const follow=make(20,23.8),lead=make(100,12);Game.traffic=[follow,lead];
 for(let i=0;i<2700;i++)tick();
 const movingGap=lead.z-follow.z-4.4,movingSpeed=follow.speed;
 const shared={...route,closed:true},around=make(1160,23.8),ahead=make(10,12);
 around.route=ahead.route=shared;ahead.x=55;Game.traffic=[around,ahead];Game.trafficFollow(around,SIM_DT);
 const curve=around.speed<23.8;
 const adjacent=make(20,23.8);Game.traffic=[adjacent];p.setPose(4,45,0);Game.trafficFollow(adjacent,SIM_DT);
 const ignoresOtherLane=adjacent.speed===23.8;
 const paint={},source={emissiveIntensity:.9,clone(){return {...this};}};
 function instance(){const mesh={isMesh:true,material:[paint,source]},mesh2={isMesh:true,material:source};return {mesh,mesh2,traverse(fn){fn(mesh);fn(mesh2);}};}
 const a=instance(),b=instance(),ap=cloneTrafficTail(a,source),bp=cloneTrafficTail(b,source);
 ap.emissiveIntensity=3.6;const isolated=ap===a.mesh.material[1]&&ap===a.mesh2.material&&a.mesh.material[0]===paint&&bp.emissiveIntensity===.9&&source.emissiveIntensity===.9;
 return {closest,peak,brakesOn,lightOn,stopped,resumed,movingGap,movingSpeed,curve,ignoresOtherLane,isolated};
})()`,sb);
assert(x.closest>3.2&&x.closest<3.8&&x.peak>3.5&&x.peak<9,JSON.stringify(x));
assert(x.brakesOn&&x.lightOn&&x.stopped&&x.resumed,JSON.stringify(x));
assert(x.movingGap>14&&x.movingGap<19&&Math.abs(x.movingSpeed-12)<.25,JSON.stringify(x));
assert(x.curve&&x.ignoresOtherLane&&x.isolated,JSON.stringify(x));
console.log('Traffic: comfortable stop, no nearby queue pop, individual brake lights, moving headway, curved routes and lane separation OK');
