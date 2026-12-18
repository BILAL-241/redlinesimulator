'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sb=vm.createContext({assert,console,document:{},localStorage:{getItem(){return null},setItem(){}},TERR:{r0:100000}});sb.window=sb;
for(const f of ['util','data','save','engine','vehicle','game'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),sb);
vm.runInContext(`
 const car=impactAudioFrame('car',15),wall=impactAudioFrame('wall',15),pole=impactAudioFrame('pole',15);
 assert(pole.band>car.band&&car.band>wall.band);
 assert(impactAudioFrame('car',20).body>impactAudioFrame('car',3).body);
 assert(impactAudioFrame('car',90).body<=.27);
 const calls=[],counters={nodes:0,starts:0};
 const node=()=>({gain:{setTargetAtTime(){}},frequency:{},Q:{},connect(){},disconnect(){},start(){counters.starts++;},stop(){}});
 Sound.ok=true;Sound.ctx={currentTime:1,createBufferSource(){counters.nodes++;return node();},createBiquadFilter:node,createGain:node};Sound.noise={buffer:{}};Sound.tone=(...args)=>calls.push(args);
 settings.sound=false;Sound.impact('car',18);
 settings.sound=true;Sound.impact('car',.4);assert.equal(counters.nodes,0);
 Sound.impact('pole',14);assert.equal(counters.starts,1);assert.equal(calls[0][1],'triangle');
 const out=[];Sound.impact=(kind,speed)=>out.push([kind,speed]);
 let c=null;
 const W={map:{theme:'city'},ground(x,z,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,surf:0,water:false});},
   colsAt(x,z,o){o.length=0;if(c)o.push(c);return o;},
   knockLamp(o){o.broken=true;return true;}};
 const v=new Vehicle(0,null,'player');
 Object.assign(Game,{W,player:v,traffic:[],parked:[],chasers:[],onFoot:false,ev:null,kmAcc:0,simT:1,lastImpactSound:-1,spark:{emit(){}},driftTick(){},checkTraps(){},nearMiss(){}});
 const hit=()=>{v.setPose(0,0,0);v.vz=18;Game.simStep(SIM_DT);};
 c={x:0,z:3,hx:1,hz:1,c:false};hit();assert.equal(out[0][0],'wall');
 hit();assert.equal(out.length,1); // sliding along the same object can't trigger a sound each tick
 c={x:0,z:2.4,hx:.3,hz:.3,c:true,lamp:{}};Game.simT+=.2;hit();assert.equal(out[1][0],'pole');assert(c.broken);
 c=null;Game.parked=[{x:0,z:4.4,h:0,vx:0,vz:0,halfL:2.2}];Game.simT+=.2;hit();assert.equal(out[2][0],'car');
 assert(out.every(([,speed])=>speed>11));
`,sb);
console.log('Collision audio: real collision routing for barrier, car and lamp; different voices, strength, mute, no scrape spam.');
