'use strict';
const crypto = require('node:crypto');
const noCache = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const adminClient = `
const form=document.querySelector('form'), out=document.querySelector('#result'), end=document.querySelector('#end');
async function send(close) {
 const data=new FormData(form), key=data.get('key').trim();
 if (key.length<32) { out.textContent='Enter your host key.'; return; }
 const body=close?null:JSON.stringify({room:data.get('room'),map:Number(data.get('map')),minutes:Number(data.get('minutes'))});
 const controls=[form.querySelector('button[type=submit]'),end]; controls.forEach(b=>b.disabled=true);
 out.textContent=close?'Ending session…':'Publishing…';
 try {
  const response=await fetch('/api/admin/session',{method:close?'DELETE':'PUT',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body});
  const value=await response.json();
  if (!response.ok) throw new Error(value.error||'Could not update the session.');
  out.textContent=close?'Session ended. The announcement will clear in open games.':'Published. Players can join room '+value.session.room+' until '+new Date(value.session.expiresAt).toLocaleTimeString()+'.';
 } catch (error) {out.textContent=error.message;} finally {controls.forEach(b=>b.disabled=false);}
}
form.addEventListener('submit',event=>{event.preventDefault();send(false);});
end.addEventListener('click',()=>send(true));
`;
function admin() {
 const nonce=crypto.randomBytes(18).toString('base64');
 const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Red Line | Session Control</title><style nonce="${nonce}">*{box-sizing:border-box}body{background:#121417;color:#f3f4f6;font:16px system-ui;margin:0;padding:32px 20px;display:grid;place-items:start center}main{width:min(100%,528px);background:#1a1e23;border:1px solid #3c4148;padding:24px;border-radius:14px}h1{margin:0;color:#ff837b}p,label{line-height:1.5}small,p{color:#cbd5e1}label{display:block;margin:10px 0}input,select{display:block;width:100%;margin-top:5px;padding:10px;font:inherit;background:#111419;color:#fff;border:1px solid #68717c;border-radius:6px}button{background:#ff837b;border:0;color:#160606;font:700 15px system-ui;padding:12px;border-radius:6px;cursor:pointer;margin:8px 8px 3px 0}button#end{background:#39424d;color:#fff}#result{min-height:1.5em}</style>
 <main><h1>Live Session Control</h1><p>Create a room and announce it to players on this game link.</p>
 <form><label>Host key<input name="key" type="password" autocomplete="off" required></label>
 <label>Room code<input name="room" maxlength="16" pattern="[A-Za-z0-9_-]+" value="public" required></label>
 <label>Map<select name="map"><option value="0">Neon Harbor</option><option value="1">Dune Run</option><option value="2">Alpine Pass</option><option value="3">Sakura Valley</option><option value="4">Salt Flats</option><option value="5">Iron Port</option><option value="6">Pacific Divide</option></select></label>
 <label>Session length (minutes)<input name="minutes" type="number" min="15" max="240" step="1" value="60" required></label>
 <button type="submit">Create room &amp; notify players</button><button type="button" id="end">End session</button></form>
 <p id="result" role="status"></p><small>The host key is not saved. Only share the game link with players.</small></main>
 <script nonce="${nonce}">${adminClient}</script></html>`;
 return {html,headers:{...noCache,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}};
}

function reply(res, status, data) {
  res.writeHead(status,{...noCache,'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
function makeLiveSessions(key) {
 let active=null;
 const enabled=typeof key==='string'&&key.length>=32&&key.length<=256;
 const expected=enabled?crypto.createHash('sha256').update('Bearer '+key).digest():null;
 function authorized(req) {
   const auth=req.headers.authorization;
   if(!expected||typeof auth!=='string'||auth.length>263)return false;
   const origin=req.headers.origin;
   if(origin){
     try {const url=new URL(origin);if(!['http:','https:'].includes(url.protocol)||url.host.toLowerCase()!==String(req.headers.host||'').toLowerCase())return false;}catch{return false;}
   }
   return crypto.timingSafeEqual(expected,crypto.createHash('sha256').update(auth).digest());
 }
 function handle(req,res,path) {
   if(!enabled || !['/admin','/api/session','/api/admin/session'].includes(path)) return false;
   if(path==='/admin'&&req.method==='GET') { const p=admin();res.writeHead(200,p.headers);res.end(p.html);return true; }
   if(path==='/api/session'&&req.method==='GET') {
     if(active&&active.expiresAt<=Date.now())active=null;
     reply(res,200,{session:active});return true;
   }
   if(path!=='/api/admin/session'||!['PUT','DELETE'].includes(req.method)){reply(res,405,{error:'Method not allowed.'});return true;}
   if(!authorized(req)){reply(res,403,{error:'Host key is missing or invalid.'});return true;}
   if(req.method==='DELETE'){active=null;reply(res,200,{session:null});return true;}
   let body='',tooLarge=false;
   req.setEncoding('utf8');
   req.on('data', chunk=>{
     if(tooLarge)return;
     if(body.length+chunk.length>1024){tooLarge=true;body='';reply(res,413,{error:'Announcement is too long.'});return;}
     body+=chunk;
   });
   req.on('error',()=>{if(!res.headersSent)reply(res,400,{error:'Invalid announcement.'});});
   req.on('end',()=>{
     if(tooLarge||res.headersSent)return;
     let data;try{data=JSON.parse(body);}catch{reply(res,400,{error:'Invalid announcement.'});return;}
     const room=typeof data?.room==='string'?data.room.trim().toLowerCase():'';
     if(!/^[a-z0-9_-]{1,16}$/.test(room)||!Number.isInteger(data?.map)||data.map<0||data.map>6||
        !Number.isInteger(data?.minutes)||data.minutes<15||data.minutes>240){
       reply(res,400,{error:'Choose a valid room code, map, and duration (15–240 minutes).'});return;
     }
     active={id:crypto.randomUUID(),room,map:data.map,expiresAt:Date.now()+data.minutes*60000};
     reply(res,200,{session:active});
   });
   return true;
 }
 return {enabled,handle};
}
module.exports={makeLiveSessions};
