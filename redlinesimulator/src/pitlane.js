'use strict';
/* The practice lane is independent of the full simulator, and never touches garage saves. */
const PitLane = (() => {
 const goal=500, laneWidth=1/3, traffic=[{z:65,l:1},{z:129,l:0},{z:192,l:2},{z:239,l:1},{z:293,l:0},{z:340,l:2},{z:406,l:1},{z:456,l:0}];
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const initial=()=>({x:.5,v:0,z:0,time:0,hit:0,done:false,started:false,passed:new Set()});
 function step(s,i,dt) {
  if(s.done)return s;
  dt=clamp(dt,0,.04);
  if(i.go)s.started=true;
  if(!s.started)return s;
  s.time+=dt;s.hit=Math.max(0,s.hit-dt);
  s.v=clamp(s.v+((i.go?12.8:-3.2)-(i.brake?24:0))*dt,0,34);
  s.x=clamp(s.x+((i.right?1:0)-(i.left?1:0))*dt*(.38+s.v*.012),.075,.925);
  const last=s.z;s.z=Math.min(goal,last+s.v*dt);
  for(const [n,c] of traffic.entries())if(!s.passed.has(n)&&last<=c.z+3&&s.z>=c.z-3&&Math.abs(s.x-(c.l+.5)*laneWidth)<.124&&s.v>1){
    s.passed.add(n);s.v*=.38;s.hit=.65;
  }
  if(s.z===goal)s.done=true;
  return s;
 }
 function mount(){
  const wrap=document.getElementById('pitlane'),canvas=document.getElementById('pit-canvas');
  if(!wrap||!canvas)return;
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const open=document.getElementById('pit-open'), close=document.getElementById('pit-close'), restart=document.getElementById('pit-restart');
  const speed=document.getElementById('pit-speed'),dist=document.getElementById('pit-dist'),time=document.getElementById('pit-time'),result=document.getElementById('pit-result');
  const keys=new Set(), touches=new Map(), map={w:'go',arrowup:'go',s:'brake',arrowdown:'brake',a:'left',arrowleft:'left',d:'right',arrowright:'right'};
  let state=initial(),handle=0,last=0;
  function reset(){state=initial();last=0;keys.clear();touches.clear();update();draw();}
  function update(){
   speed.textContent=Math.round(state.v*3.6)+' km/h';dist.textContent=Math.floor(state.z)+' / '+goal+' m';time.textContent=state.time.toFixed(1)+' s';
   const text=state.done?'Finish · '+state.time.toFixed(1)+' s':state.hit?'Traffic contact':state.started?'Sprint active':'Ready';
   if(result.textContent!==text)result.textContent=text;
  }
  function draw(){
   const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
   const d=Math.min(2,window.devicePixelRatio||1);
   const cw=Math.round(w*d),ch=Math.round(h*d);
   if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch}
   ctx.setTransform(d,0,0,d,0,0);
   const road=Math.min(w*.76,520),left=(w-road)/2,shell=left*.54, base=h*.78, scale=Math.max(2.2,h/105);
   ctx.fillStyle='#181e24';ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#252e35';ctx.fillRect(shell,0,w-shell*2,h);
   ctx.fillStyle='#23262c';ctx.fillRect(left,0,road,h);
   ctx.fillStyle='#d75551'; ctx.fillRect(left-5,0,5,h);ctx.fillRect(left+road,0,5,h);
   for(let y=(state.z*scale) % 62-62;y<h;y+=62){
    ctx.fillStyle='#e9e7e2';ctx.fillRect(left-5,y,5,29);ctx.fillRect(left+road,y,5,29);
    ctx.fillStyle='#a9adb3';ctx.fillRect(left+road/3-1,y,2,23);ctx.fillRect(left+road*2/3-1,y,2,23);
   }
   const finish=base-(goal-state.z)*scale;
   if(finish>0&&finish<h)for(let j=0;j<10;j++)for(let k=0;k<2;k++){
    ctx.fillStyle=(j+k)%2?'#191a1e':'#f7f4ed';ctx.fillRect(left+j*road/10,finish+k*12,road/10+1,12);}
   const carW=clamp(road*.14,25,53),carH=carW*1.62;
   function car(x,y,color,player){
    ctx.fillStyle='#0b0d11';ctx.fillRect(x-carW*.58,y-carH*.35,carW*1.16,carH*.69);
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x-carW*.5,y-carH*.5,carW,carH,carW*.19);ctx.fill();
    ctx.fillStyle='#15232d';ctx.beginPath();ctx.roundRect(x-carW*.35,y-carH*.16,carW*.7,carH*.42,carW*.1);ctx.fill();
    ctx.fillStyle='#f8ead8';ctx.fillRect(x-carW*.38,y-carH*.44,carW*.22,3);ctx.fillRect(x+carW*.16,y-carH*.44,carW*.22,3);
    ctx.fillStyle=player?'#ffd0a5':'#ea6766';ctx.fillRect(x-carW*.34,y+carH*.37,carW*.68,3);
   }
   for(const c of traffic){const y=base-(c.z-state.z)*scale;if(y>-carH&&y<h+carH)car(left+road*(c.l+.5)*laneWidth,y,'#9cacc1',false)}
   car(left+road*state.x,base,state.hit?'#ffb15b':'#ff554f',true);
  }
  function frame(t){
   handle=0;if(wrap.hidden)return;
   const pressed=k=>keys.has(k)||[...touches.values()].includes(k);
   step(state,{go:pressed('go'),brake:pressed('brake'),left:pressed('left'),right:pressed('right')},last?(t-last)/1000:0);
   last=t;update();draw();handle=requestAnimationFrame(frame);
  }
  const fatal=document.getElementById('fatal');
  function start(){fatal.inert=true;wrap.hidden=false;reset();close.focus();if(!handle)handle=requestAnimationFrame(frame);}
  function stop(){wrap.hidden=true;fatal.inert=false;keys.clear();touches.clear();if(handle)cancelAnimationFrame(handle);handle=0;open.focus();}
  open.addEventListener('click',start);close.addEventListener('click',stop);restart.addEventListener('click',reset);
  document.getElementById('pit-retry').addEventListener('click',()=>location.reload());
  window.addEventListener('keydown',e=>{
   if(wrap.hidden)return;const k=map[e.key.toLowerCase()];if(k){e.preventDefault();keys.add(k)}
   if(e.key==='Escape'){e.preventDefault();stop()}
  });
  window.addEventListener('keyup',e=>{if(!wrap.hidden)keys.delete(map[e.key.toLowerCase()]);});
  window.addEventListener('blur',()=>{keys.clear();touches.clear();last=0;});
  for(const b of wrap.querySelectorAll('[data-pit]')){
   b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);touches.set(e.pointerId,b.dataset.pit)});
   for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,e=>touches.delete(e.pointerId));
   b.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();keys.add(b.dataset.pit)}});
   b.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();keys.delete(b.dataset.pit)}});
   b.addEventListener('blur',()=>keys.delete(b.dataset.pit));
  }
 }
 return {mount,initial,step,goal};
})();
if(typeof module==='object'&&module.exports)module.exports=PitLane;
if(typeof document!=='undefined')PitLane.mount();
