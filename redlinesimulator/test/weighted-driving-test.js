'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const sb=vm.createContext({console,document:{},localStorage:{getItem(){return null},setItem(){}}});
sb.window=sb;
for(const f of ['util','data','save','vehicle'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),sb);
const x=vm.runInContext(`(()=>{
const W={map:{theme:'city'},ground(_x,_z,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,surf:0,water:false});},colsAt(_x,_z,o){o.length=0;return o;}};
const plain={throttle:0,brake:0,steer:0,nitro:false,hand:false}, tick=(v,n,inp)=>{for(let i=0;i<n;i++)v.step(SIM_DT,{...plain,...inp},W);};
const phys=v=>['x','z','h','vx','vz','vf','vl','yaw','steer','rpm','gear','slip','nitro'].map(k=>v[k]);
const mode=settings.handling,ai=new Vehicle(0,null,'ai'),player=new Vehicle(0,null,'player'),ai2=new Vehicle(0,null,'ai');
// Player-only reverse tuning is covered separately. Compare Arcade/AI while moving forward.
for(const [n,inp] of [[180,{throttle:1,steer:.2}],[20,{brake:.7,steer:-.25}],[60,{throttle:.3,hand:true,steer:.3}]]){
settings.handling='arcade';tick(ai,n,inp);tick(player,n,inp);
settings.handling='weighted';tick(ai2,n,inp);}
const simulate=()=>{const v=new Vehicle(0,null,'player');tick(v,85,{throttle:1});const accel=v.chassis.pitch;
tick(v,180,{throttle:1});tick(v,28,{brake:.75});const brake=v.chassis.pitch;tick(v,48,{throttle:.38,steer:.8});const roll=v.chassis.roll;
tick(v,55,{throttle:.6,steer:.9,hand:true});const slip=v.chassis.breakaway;tick(v,220,{});
const recovery=v.chassis.breakaway,settled=Math.abs(v.chassis.roll),physics=phys(v);v.setPose(0,0,0);
return {accel,brake,roll,slip,recovery,settled,physics,reset:[v.chassis.pitch,v.chassis.roll,v.chassis.breakaway]}};
const steer=s=>{const v=new Vehicle(0,null,'player');v.vz=s;tick(v,30,{throttle:.3,steer:.7});return Math.abs(v.steer);};
const make=t=>new Vehicle(CARS.find(c=>c.body===t).id,null,'player'),track=make('wedge'),utility=make('suv');
track.vz=utility.vz=23;tick(track,90,{throttle:.25,steer:.7});tick(utility,90,{throttle:.25,steer:.7});
return {mode,arcade:JSON.stringify(phys(ai))===JSON.stringify(phys(player)),ai:JSON.stringify(phys(ai))===JSON.stringify(phys(ai2)),first:simulate(),second:simulate(),slow:steer(8),fast:steer(36),track:Math.abs(track.chassis.roll),utility:Math.abs(utility.chassis.roll)};
})()`,sb);
const q=x.first;assert.equal(x.mode,'arcade');assert(x.arcade&&x.ai);
assert.equal(JSON.stringify(q),JSON.stringify(x.second));assert(q.physics.every(Number.isFinite));
assert(q.accel<-.012&&q.brake>.025&&q.roll>.025&&q.roll<.19);
assert(q.slip>.25&&q.recovery<.04&&q.settled<.012);assert.equal(JSON.stringify(q.reset),'[0,0,0]');
assert(x.fast<x.slow*.55&&x.utility>x.track*1.2);
console.log('Weighted handling: Arcade/AI parity, repeatability, pitch, roll, slip recovery, steering, class differences and reset OK');
