'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sb=vm.createContext({console,document:{},localStorage:{getItem(){return null;},setItem(){}}});sb.window=sb;
for(const f of ['util','data','save','vehicle'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),sb);
const r=vm.runInContext(`(()=>{
 const input={throttle:0,brake:0,steer:0,nitro:false,hand:false};
 const world=sample=>({map:{theme:'alpine'},calls:0,ground(x,z,o){this.calls++;return Object.assign(o,{y:0,nx:0,ny:1,nz:0,surf:0,water:false},sample(x,z));},colsAt(x,z,o){o.length=0;return o;}});
 const tick=(v,n,i,W)=>{for(let j=0;j<n;j++)v.step(SIM_DT,{...input,...i},W);};
 const car=()=>new Vehicle(CARS.find(c=>c.body==='hatch').id,null,'player');
 settings.handling='weighted';
 let surf=0;
 const shoulder=world(()=>({surf})),v=car();v.vz=27;
 tick(v,20,{throttle:.2,steer:.5},shoulder);surf=1;
 tick(v,1,{throttle:.2,steer:.5},shoulder);const firstDirt=v.chassis.surface,rawOff=!v.onRoad;
 tick(v,45,{throttle:.2,steer:.5},shoulder);const settledDirt=v.chassis.surface;surf=0;
 tick(v,1,{throttle:.2,steer:.5},shoulder);const firstRoad=v.chassis.surface;
 tick(v,85,{throttle:.2,steer:.5},shoulder);const settledRoad=v.chassis.surface;
 const bump=world((_x,z)=>({y:.24*(smoothstep(2,3.5,z)-smoothstep(7,8.5,z)),surf:1})),b=car();b.vz=19;
 const mock={body:{position:{y:-.07},rotation:{x:0,z:0}},wheels:[{pivot:{position:{y:.33}}}],dims:{wheelR:.33},roll(){},setSteer(){},setBrake(){}};
 b.mesh={rotation:{set(){}},position:{set(){}}};b.api=mock;
 let min=0,max=0,minBody=0,maxBody=0;
 for(let f=0;f<260;f++){tick(b,1,{},bump);b.applyMesh(1/60,b.x,b.z,b.h);min=Math.min(min,b.chassis.heave);max=Math.max(max,b.chassis.heave);minBody=Math.min(minBody,mock.body.position.y+.07);maxBody=Math.max(maxBody,mock.body.position.y+.07);}
 const settled=b.chassis.heave,wheels=mock.wheels[0].pivot.position.y;
 settings.handling='arcade';tick(b,1,{},bump);b.applyMesh(1/60,b.x,b.z,b.h);const arcadeBase=mock.body.position.y;
 settings.handling='weighted';b.setPose(0,6,0);tick(b,1,{},bump);const teleport=b.chassis.heave;
 const smooth=.12,ramp=world((_x,z)=>({y:z*smooth,ny:1/Math.hypot(1,smooth),nz:-smooth/Math.hypot(1,smooth)})),s=car();s.vz=20;
 let maxRamp=0;for(let f=0;f<160;f++){tick(s,1,{throttle:.35},ramp);maxRamp=Math.max(maxRamp,Math.abs(s.chassis.heave));}
 return {firstDirt,rawOff,settledDirt,firstRoad,settledRoad,min,max,minBody,maxBody,settled,wheels,arcadeBase,teleport,maxRamp,groundCalls:shoulder.calls+bump.calls+ramp.calls};
})()`,sb);
assert(r.rawOff&&r.firstDirt>.92&&r.firstDirt<1&&r.settledDirt<.605);
assert(r.firstRoad>r.settledDirt&&r.firstRoad<.65&&r.settledRoad>.997);
assert(r.min<-.025&&r.min>-.16&&r.max>.025&&r.max<.12&&Math.abs(r.settled)<.002);
assert(Math.abs(r.min-r.minBody)<1e-9&&Math.abs(r.max-r.maxBody)<1e-9);
assert(r.wheels===.33&&r.arcadeBase===-.07&&r.teleport===0&&r.maxRamp<.018);
assert.equal(r.groundCalls,574);
console.log('Weighted terrain: eased shoulder grip, body compression and rebound, grade filtering, stance, reset, and one ground query per step OK');
