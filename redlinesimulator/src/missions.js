'use strict';
/* Contacts and missions are local career objectives. Existing races and Net stay independent. */
const HarborJobs = (() => {
  const jobs = [
    { id: 'first-shift', title: 'First Shift', cargo: 'shop parts', stops: [180,455], reward: 550 },
    { id: 'night-dispatch', title: 'Night Dispatch', cargo: 'dock paperwork', stops: [260,400,590], reward: 900 }
  ];
  const next = completed => jobs.find(j => !completed[j.id]);
  function plan(world) {
    if (!world || world.map.id !== 'harbor') return null;
    const q={}; world.net.query(world.spawn.x,world.spawn.z,q);
    if (!q.road) return null;
    const route=q.road.route, near={};
    route.nearest(world.spawn.x,world.spawn.z,-1,near);
    if (!Number.isFinite(near.s)) return null;
    const routePose=(offset)=>route.at(near.s+offset,{});
    const f=routePose(30), side=q.road.w/2+3;
    const a={x:f.x+f.tz*side,z:f.z-f.tx*side};
    const b={x:f.x-f.tz*side,z:f.z+f.tx*side};
    const bank=[a,b].find(p=>!world.ground(p.x,p.z,{}).water&&!world.onRoad(p.x,p.z));
    if (!bank) return null;
    const max=Math.max(...jobs.flatMap(j=>j.stops));
    if(!route.closed && route.len-near.s<max) return null;
    return {contact:bank, stopsFor:job=>job.stops.map(d=>{const p=routePose(d);return {x:p.x,z:p.z};})};
  }
  function advance(job,index,stops,pose,speed,onFoot) {
    const p=stops[index];
    return job&&p&&!onFoot&&Math.abs(speed)<=4&&Math.hypot(p.x-pose.x,p.z-pose.z)<=17?index+1:index;
  }
  return {jobs,next,plan,advance};
})();
if (typeof module==='object' && module.exports) module.exports=HarborJobs;
if (typeof Game!=='undefined') Object.assign(Game,{
  missionBuild: function(){
    const plan=HarborJobs.plan(this.W);
    if(!plan)return;
    const contact=buildDriver(Object.assign(defaultDriver(),{suit:4,skin:3,hair:3,hairColor:1,helmet:0,outfit:2}),{seated:false});
    const marker=new THREE.Mesh(new THREE.OctahedronGeometry(.85),new THREE.MeshBasicMaterial({color:0x5ee6d4}));
    const p=plan.contact; contact.position.set(p.x,this.W.ground(p.x,p.z,{}).y,p.z);
    this.W.scene.add(contact);this.W.scene.add(marker);
    this.mission={plan,contact,marker,job:null,index:0,stops:[]};
  },
  missionReset: function(){
    const m=this.mission;
    if(m&&this.W){
      for(const entity of [m.contact,m.marker]){this.W.scene.remove(entity);disposeTree(entity);}
    }
    this.mission=null;showEl('h-mission',false);
  },
  missionTarget: function(){
    const m=this.mission;
    return m&&(m.job?m.stops[m.index]:HarborJobs.next(SAVE.missions || {})?m.plan.contact:null);
  },
  missionHint: function(){
    const m=this.mission,p=this.missionTarget();
    if(!m||!p||this.ev)return '';
    const pos=this.targetPos(),dist=Math.hypot(p.x-pos.x,p.z-pos.z);
    if(m.job){
      if(dist>17||this.onFoot)return '';
      return Math.abs(this.player.vf)<=4?'<kbd>E</kbd> Confirm '+(m.index+1===m.stops.length?'delivery':'checkpoint'):'Slow down to confirm this stop';
    }
    if(dist>11||(!this.onFoot&&Math.abs(this.player.vf)>2))return '';
    return '<kbd>E</kbd> Meet Mara · '+HarborJobs.next(SAVE.missions || {}).title;
  },
  missionInteract: function(){
    const m=this.mission,hint=this.missionHint();
    if(!m||!hint)return false;
    if(!m.job){
      m.job=HarborJobs.next(SAVE.missions || {}); m.stops=m.plan.stopsFor(m.job);m.index=0;
      this.toast(m.job.title+' started. Collect '+m.job.cargo+'.',false);return true;
    }
    const after=HarborJobs.advance(m.job,m.index,m.stops,this.targetPos(),this.player.vf,this.onFoot);
    if(after===m.index){this.toast('Stop at the marker to check in.',true);return true;}
    m.index=after;
    if(after<m.stops.length){this.toast(after===1?'Cargo collected. Follow the teal marker.':'Checkpoint confirmed.',false);return true;}
    const job=m.job; if(!SAVE.missions)SAVE.missions={};
    if(!SAVE.missions[job.id]){SAVE.missions[job.id]=true;addMoney(job.reward,'mission');persist();}
    m.job=null;m.stops=[];m.index=0;this.toast(job.title+' complete · +'+fmtMoney(job.reward)+' CR',false);
    return true;
  },
  missionFrame: function(dt,pose){
    const m=this.mission,p=this.missionTarget(),visible=!!(p&&!this.ev);
    showEl('h-mission',visible);
    if(!m||!p){if(m){m.marker.visible=false;m.contact.visible=false;}return;}
    const d=Math.hypot(p.x-pose.x,p.z-pose.z);
    m.contact.visible=visible&&Math.hypot(m.plan.contact.x-pose.x,m.plan.contact.z-pose.z)<220;
    if(m.contact.visible){m.contact.rotation.y=Math.atan2(pose.x-m.plan.contact.x,pose.z-m.plan.contact.z);m.contact.userData.arms[0].rotation.x=0.11*Math.sin(this.simT*2.4);}
    m.marker.visible=visible&&d<370;
    if(m.marker.visible){
      m.marker.rotation.y+=dt;
      m.marker.position.set(p.x,this.W.ground(p.x,p.z,{}).y+2.8+.35*Math.sin(this.simT*2.7),p.z);
    }
    if(!visible)return;
    setText('mission-title',m.job?m.job.title:'Mara · Harbor Dispatch');
    const stage=!m.job?'Meet your contact':m.index===0?'Pick up '+m.job.cargo:m.index===m.stops.length-1?'Deliver '+m.job.cargo:'Check in at the next stop';
    setText('mission-detail',stage+' · '+Math.round(d)+' m');
  }
});
