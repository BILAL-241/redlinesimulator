'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const src=n=>fs.readFileSync(path.join(__dirname,'../src',n),'utf8');
const map=[{name:'Neon Harbor'},{name:'Dune Run'},{name:'Alpine Pass'},{name:'Sakura Valley'},{name:'Salt Flats'},{name:'Iron Port'},{name:'Pacific Divide'}];
let writes=0,sockets=[],travels=[],starts=0,closes=0,disabled=false;
const game={W:{},mapIdx:5,mode:'roam',start(){starts++;},travel(m){travels.push(m);},toast(){}};
const context=vm.createContext({MAPS:map,TEST_GARAGE:false,Game:game,SAVE:{map:5,driver:{name:'Tester'},current:0,owned:[{}]},window:{location:{host:'example.org',protocol:'https:'}},store:{set(){writes++;}},Sound:{init(){}},UI:{goLandscape(){},showModal(){closes++;}},$:()=>({textContent:'',classList:{toggle(){}},setAttribute(){}}),setTimeout,clearTimeout,WebSocket:class {
 constructor(url){this.url=url;this.sent=[];this.readyState=0;sockets.push(this);} send(m){this.sent.push(JSON.parse(m));} close(){} activate(){this.readyState=1;this.onopen();}
}});
vm.runInContext(src('net.js')+src('live-sessions.js').replace(/^'use strict';/,'')+'\nNet.clearRemotes=function(){};Net.badge=function(){};Net.setStatus=function(s){this.status=s;};globalThis.ns=Net;globalThis.ls=LiveSessions;',context);
const {ns,ls}=context;
const sample={id:'ea39b96e-2562-4f32-82ea-3db32649a795',map:6,room:'friends',server:'wss://redline-demo.trycloudflare.com',expiresAt:Date.now()+60000};
assert.ok(ls.parse(sample));
assert.equal(ls.parse({...sample,server:'wss://untrusted.example'}).server,'wss://example.org','only same-origin relay');
assert.equal(ls.parse({...sample,map:7}),null);
assert.equal(ls.parse({...sample,room:'NON MATCH'}),null);
assert.equal(ls.parse({...sample,expiresAt:Date.now()-1}),null);
ns.url='wss://manual.example.org';ns.room='manual';ls.session=ls.parse(sample);
game.mission={job:{}};ls.join();assert.equal(sockets.length,0);
game.mission=null;ls.join();assert.deepEqual(travels,[6]);assert.equal(writes,0);
sockets[0].activate();assert.equal(sockets[0].sent.length,0,'old map blocked');
game.mapIdx=6;ns.joinWorld();assert.equal(sockets[0].sent[0].map,6);assert.equal(sockets[0].sent[0].room,'friends');
ns.disconnect(true);assert.equal(ns.url,'wss://manual.example.org');assert.equal(ns.room,'manual');assert.equal(writes,0);
context.TEST_GARAGE=true;ls.join();assert.equal(sockets.length,1);
console.log('Live Sessions client: strict endpoint/expiry, active mission guard, map-safe join, transient config and Test Garage isolation passed.');
