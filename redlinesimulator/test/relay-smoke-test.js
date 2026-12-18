'use strict';
const {spawn}=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const port=18173, base='127.0.0.1:'+port;
const p=spawn(process.execPath,[path.join(__dirname,'../server/server.js')],{env:{...process.env,PORT:String(port)},stdio:'ignore'});
const sleep=(m)=>new Promise(r=>setTimeout(r,m));
const sessions=[];
async function until(fn){for(let n=0;n<120;n++){const x=fn();if(x)return x;await sleep(30)}throw Error('Expected local relay data not received');}
async function client(name,outfit,map=0,room='harbor-test'){
 const ws=new WebSocket('ws://'+base),log=[]; sessions.push(ws);
 ws.addEventListener('message',e=>log.push(JSON.parse(e.data)));
 await new Promise((y,n)=>{ws.addEventListener('open',y,{once:true});ws.addEventListener('error',n,{once:true});});
 ws.send(JSON.stringify({t:'join',room,map,name,car:name==='One'?68:0,mods:{paint:name==='One'?18:0},driver:{outfit,accessory:name==='One'?2:0}}));
 const welcome=await until(()=>log.find(x=>x.t==='welcome'));return {ws,log,welcome};
}
(async()=>{let healthy=false;for(let i=0;i<80;i++){try{if((await fetch('http://'+base+'/health')).ok){healthy=true;break}}catch{}await sleep(30);}assert(healthy);
 const a=await client('One',4),b=await client('Two',1);
 assert(b.welcome.players.some(x=>x.name==='One'&&x.driver.outfit===4&&x.driver.accessory===2&&x.car===68&&x.mods.paint===18));
 assert(await until(()=>a.log.find(x=>x.t==='join'&&x.p.name==='Two')));
 for(const car of [65,66,67,68]){
  a.ws.send(JSON.stringify({t:'car',car,mods:{paint:car>=66?car-50:1},driver:{outfit:5,accessory:3}}));
  assert(await until(()=>b.log.find(x=>x.t==='car'&&x.p.car===car&&x.p.driver.outfit===5&&x.p.driver.accessory===3&&x.p.mods.paint===(car>=66?car-50:1))));
 }
 a.ws.send(JSON.stringify({t:'s',x:25,z:10,h:0,vf:12}));
 assert(await until(()=>b.log.find(m=>m.t==='S'&&m.p.some(x=>x[0]===a.welcome.id&&x[1]===25))));
 b.ws.send(JSON.stringify({t:'chat',m:'See you at the market'}));
 assert(await until(()=>a.log.find(m=>m.t==='chat'&&m.m==='See you at the market')));
 const coastA=await client('CoastA',0,6,'divide-test'), coastB=await client('CoastB',0,6,'divide-test');
 const portClient=await client('PortOnly',0,5,'divide-test');
 assert.equal(coastA.welcome.map,6); assert.equal(coastB.welcome.map,6); assert.equal(portClient.welcome.map,5);
 assert(coastB.welcome.players.some(x=>x.name==='CoastA'));
 assert(!portClient.welcome.players.some(x=>x.name==='CoastA'));
 coastA.ws.send(JSON.stringify({t:'s',x:1817,z:210,h:0,vf:18}));
 assert(await until(()=>coastB.log.find(m=>m.t==='S'&&m.p.some(x=>x[0]===coastA.welcome.id&&x[1]===1817))));
 assert(!portClient.log.some(m=>m.t==='S'&&m.p.some(x=>x[0]===coastA.welcome.id)));
 console.log('Local multiplayer relay: room join, appearance, car positions and chat OK; Pacific Divide (6) relays separately from Iron Port (5)');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{sessions.forEach(ws=>ws.close());p.kill()});
