'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const state={starts:0,calls:0}, param=()=>({value:0,setTargetAtTime(x){assert(Number.isFinite(x));this.value=x;state.calls++;},linearRampToValueAtTime(){}});
const node=()=>({gain:param(),frequency:param(),Q:param(),connect(){},start(){state.starts++;},stop(){}});
class AudioContext {
 constructor(){this.sampleRate=4000;this.currentTime=0;this.destination={};this.state='running';}
 createGain(){return node();} createOscillator(){return node();} createBiquadFilter(){return node();}
 createBufferSource(){return node();} createBuffer(_channels,n){return {getChannelData(){return new Float32Array(n);}};}
}
const c=vm.createContext({assert,state,AudioContext,document:{},settings:{sound:true}});c.window=c;
for(const f of ['util','engine'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f+'.js'),'utf8'),c);
vm.runInContext(`
 const v={car:{cls:'Muscle'},rpm:.22,vf:15,onRoad:true,slip:.1,boosting:false};
 const slow=drivingAudioFrame(ENGINE_VOICE.Muscle,v,.1,true);
 const fast=drivingAudioFrame(ENGINE_VOICE.Muscle,{...v,vf:38,rpm:.75},.95,true);
 assert(fast.f>slow.f&&fast.engine>slow.engine&&fast.road>slow.road);
 const gravel=drivingAudioFrame(ENGINE_VOICE.Muscle,{...v,vf:38,rpm:.75,onRoad:false},.95,true);
 assert(gravel.road>fast.road&&gravel.roadHz<fast.roadHz);
 const ev=drivingAudioFrame(ENGINE_VOICE.Electric,v,0,true),sport=drivingAudioFrame(ENGINE_VOICE.Hyper,v,0,true);
 assert(ev.f>slow.f&&ev.second<slow.second&&sport.overtone>sport.f&&slow.overtone<slow.f);
 assert.equal(drivingAudioFrame(ENGINE_VOICE.Electric,{...v,rpm:.92},0,true).f,ev.f);
 assert.equal(drivingAudioFrame(ENGINE_VOICE.Muscle,v,0,false).engine,0);
 Sound.init();assert(Sound.ok&&state.starts===3);
 Sound.update(v,1,true); const gain=Sound.g1.gain.value, road=Sound.roadGain.gain.value, first=state.calls;assert(gain>0&&road>0);
 Sound.update(v,1,true);assert.equal(state.calls,first);
 Sound.update(v,0,false);assert.equal(Sound.g1.gain.value,0);assert.equal(Sound.roadGain.gain.value,0);
 Sound.ctx.currentTime=.10;Sound.update(v,1,true);assert.equal(Sound.g1.gain.value,gain);
 Sound.setMuted(true);assert.equal(Sound.master.gain.value,0);Sound.setMuted(false);assert.equal(Sound.master.gain.value,.3);
 Sound.silence();assert([Sound.g1,Sound.g2,Sound.ng,Sound.roadGain].every(n=>n.gain.value===0));
 Sound.init();assert.equal(state.starts,3);
`,c);
console.log('Driving audio: distinct motor voices, load and surface response, no sound on foot, mute and pause, one shared noise source.');
