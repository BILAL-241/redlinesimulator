'use strict';
/* Camera-mounted, original interiors. No real manufacturer meshes or badges. */
const Cockpit = (() => {
 const presets={
   city:{label:'STREET',accent:'#6ccfff',dash:0x24282c,wheel:0x14181b,offset:-.19},
   track:{label:'TRACK',accent:'#ff665c',dash:0x202227,wheel:0x17181c,offset:-.22},
   touring:{label:'TOURING',accent:'#77edce',dash:0x323536,wheel:0x181c1a,offset:-.20}
 };
 const styleFor=car=>car.edition==='track'||car.body==='wedge'||car.body==='coupe'?'track':car.edition==='fastback'||car.body==='sedan'||car.body==='wagon'?'touring':'city';
 const numbers=(vehicle,mph)=>({
   speed:Math.round(Math.abs(vehicle.vf)*(mph?2.23694:3.6)),unit:mph?'MPH':'KM/H',
   gear:vehicle.gear<0?'R':vehicle.gear===0?'N':String(vehicle.gear),
   rpm:Math.max(0,Math.min(1,vehicle.rpm)),steer:Math.max(-1,Math.min(1,(vehicle.steer||0)/.65))
 });
 function build(name){
  const data=presets[name],root=new THREE.Group();
  const surface=(color,roughness,metalness)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const dark=surface(data.dash,.78,0),soft=surface(data.wheel,.86,0);
  const seam=surface(0x4e545a,.6,0),trim=surface(data.accent,.32,.7);
  const add=(parent,geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);return m;};
  const box=(parent,mat,x,y,z,w,h,d)=>add(parent,new THREE.BoxGeometry(w,h,d),mat,x,y,z);
  box(root,dark,.11,-.60,-.98,2.60,.55,.64);
  box(root,seam,.11,-.322,-1.10,2.45,.023,.37);
  box(root,soft,.27,-.445,-.70,.28,.27,.20);
  box(root,dark,.27,-.349,-.775,.43,.10,.12);
  box(root,trim,.31,-.358,-.704,.29,.013,.017);
  for(let i=0;i<5;i++)box(root,seam,.27,-.477+i*.019,-.592,.22,.007,.014);
  // The unit is separate from the wheel; its numbers stay readable while turning.
  const dash=box(root,soft,data.offset,-.175,-.80,.42,.22,.085);
  const c=document.createElement('canvas'); c.width=512;c.height=252;const g=c.getContext('2d');
  const tex=new THREE.CanvasTexture(c);tex.encoding=THREE.sRGBEncoding;
  const display=new THREE.MeshStandardMaterial({color:0,emissive:0xffffff,emissiveMap:tex,roughness:.04,metalness:0,envMapIntensity:.08,toneMapped:false});
  add(root,new THREE.PlaneGeometry(.38,.184),display,dash.position.x,dash.position.y,dash.position.z+.046);
  const wheel=new THREE.Group();wheel.position.set(data.offset,-.355,-.57);root.add(wheel);
  add(wheel,new THREE.TorusGeometry(.155,.019,13,42),soft,0,0,0);
  add(wheel,new THREE.TorusGeometry(.148,.004,8,40),seam,0,0,.009);
  box(wheel,dark,0,0,0,.15,.074,.048);
  box(wheel,seam,0,-.084,-.009,.036,.111,.028);
  box(wheel,seam,-.113,-.017,-.008,.082,.025,.028);
  box(wheel,seam,.113,-.017,-.008,.082,.025,.028);
  box(wheel,trim,0,.154,.015,.025,.018,.017);
  const pillarLeft=box(root,soft,-.96,-.034,-1.28,.059,.9,.095);pillarLeft.rotation.z=-.25;
  const pillarRight=box(root,soft,.91,-.034,-1.28,.059,.9,.095);pillarRight.rotation.z=.25;
  root.name='redline-cockpit';root.visible=false;
  return {root,wheel,g,tex,data,style:name,last:'',screenT:0};
 }
 function update(c,v,mph,dt){
  const s=numbers(v,mph);c.wheel.rotation.z+=(s.steer*-1.14-c.wheel.rotation.z)*(1-Math.exp(-dt*15));
  c.screenT-=dt;if(c.screenT>0)return;c.screenT=.055;
  const key=[s.speed,s.unit,s.gear,Math.round(s.rpm*30)].join(':');if(key===c.last)return;c.last=key;
  const g=c.g;if(!g)return;
  g.fillStyle='#101a23';g.fillRect(0,0,512,252);
  g.fillStyle=c.data.accent;g.fillRect(28,24,456,4);g.font='bold 27px system-ui';g.textAlign='left';g.fillText(c.data.label,32,65);
  g.fillStyle='#f6fbff';g.font='bold 99px system-ui';g.fillText(String(s.speed).padStart(2,'0'),30,162);
  g.fillStyle='#b9c7d0';g.font='bold 25px system-ui';g.fillText(s.unit,37,197);
  g.fillStyle=c.data.accent;g.textAlign='right';g.font='bold 72px system-ui';g.fillText(s.gear,470,152);
  g.fillStyle='#263846';g.fillRect(31,214,451,12);g.fillStyle=s.rpm>.84?'#ff665c':c.data.accent;g.fillRect(31,214,451*s.rpm,12);
  c.tex.needsUpdate=true;
 }
 return {styleFor,numbers,build,update};
})();
if(typeof module==='object'&&module.exports)module.exports=Cockpit;
if(typeof Game!=='undefined') Object.assign(Game,{
 cockpitClear:function(){
   const c=this.cockpit;if(!c)return;if(c.root.parent)c.root.parent.remove(c.root);c.tex.dispose();disposeTree(c.root);this.cockpit=null;
 },
 cockpitSync:function(dt){
   const on=!!(this.mode==='roam'&&this.player&&!this.onFoot&&settings.camera===2);
   const b=$('h-btn-camera');if(b){b.setAttribute('aria-pressed',String(on));}
   const hud=$('scr-hud');if(hud)hud.classList.toggle('cockpit-active',on);
   if(!on){if(this.cockpit)this.cockpit.root.visible=false;return false;}
   const key=Cockpit.styleFor(this.player.car);
   if(!this.cockpit||this.cockpit.style!==key){this.cockpitClear();this.cockpit=Cockpit.build(key);GL.camera.add(this.cockpit.root);}
   if(GL.camera.parent!==this.W.scene)this.W.scene.add(GL.camera);
   this.cockpit.root.visible=true;
   Cockpit.update(this.cockpit,this.player,settings.units==='mph',dt);
   return true;
 },
 cycleDrivingCamera:function(){
   settings.camera=(settings.camera+1)%3;saveSettings();
   this.toast(['Chase camera','Close camera','Cockpit camera'][settings.camera],false);
 }
});
