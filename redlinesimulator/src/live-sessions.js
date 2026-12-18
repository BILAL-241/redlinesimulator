'use strict';
const LiveSessions = {
  session: null, available: true, checking: false, seen: null, openedFrom: null,
  parse: function (value, now=Date.now()) {
    if (!value || typeof value.id!=='string' || !/^[a-f0-9-]{36}$/.test(value.id) ||
        !Number.isInteger(value.map) || !MAPS[value.map] || !Number.isFinite(value.expiresAt) ||
        value.expiresAt<=now || value.expiresAt>now+4*60*60*1000 ||
        typeof value.room!=='string' || !/^[a-z0-9_-]{1,16}$/.test(value.room)) return null;
    const loc=window.location;
    if (!loc?.host || !['https:','http:'].includes(loc.protocol)) return null;
    const server=(loc.protocol==='https:'?'wss://':'ws://')+loc.host;
    return {id:value.id,map:value.map,expiresAt:value.expiresAt,room:value.room,server};
  },
  current: function () { return this.session && this.session.expiresAt>Date.now()?this.session:null; },
  bind: function () {
    const endpoint=window.LIVE_SESSIONS_URL;
    if (TEST_GARAGE || !endpoint) return;
    for (const id of ['m-live-bell','h-live-bell']) {
      const node=$(id); if (!node) continue;
      node.hidden=false; node.addEventListener('click',()=>{this.openedFrom=node;this.seen=this.current()?.id||null;UI.showModal('md-live-sessions',true);this.render();$('live-close').focus();this.refresh();});
    }
    $('live-close').addEventListener('click',()=>this.close());
    $('live-join').addEventListener('click',()=>this.join());
    $('md-live-sessions').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();}});
    document.addEventListener('visibilitychange',()=>{ if(!document.hidden) this.refresh(); });
    setInterval(()=>{if(!document.hidden)this.refresh();},8000);
    setInterval(()=>{if(this.session&&!this.current()){this.session=null;this.render();}},1000);
    this.refresh();
  },
  refresh: async function () {
    if(this.checking || TEST_GARAGE || !window.LIVE_SESSIONS_URL) return;
    this.checking=true;
    try {
      const response=await fetch(window.LIVE_SESSIONS_URL,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)});
      if(!response.ok) throw new Error('Offline');
      const data=await response.json();
      const before=this.current()?.id;
      this.session=this.parse(data.session);this.available=true;
      if(this.session && before!==this.session.id && this.announced!==this.session.id && Game.W && Game.mode==='roam'){
        this.announced=this.session.id;Game.toast('Multiplayer session live. Open the bell to join.',false);
      }
    } catch { this.session=null;this.available=false; }
    finally {this.checking=false;this.render();}
  },
  render: function () {
    const session=this.current(), live=Boolean(session);
    for (const id of ['m-live-bell','h-live-bell']) {
      const node=$(id); if(!node) continue;
      node.classList.toggle('new-session',Boolean(session&&session.id!==this.seen));
      node.setAttribute('aria-label',live?'Live sessions: a session is open':'Live sessions');
    }
    $('live-state').textContent=live?(this.available?'Multiplayer is live':'Last checked: an announcement was active'):(this.available?'No multiplayer session right now.':'Could not check for sessions. Try again shortly.');
    $('live-details').hidden=!live;
    $('live-join').hidden=!live;
    if(!live) return;
    $('live-map').textContent=MAPS[session.map].name;
    $('live-room').textContent=session.room;
    $('live-server').textContent=session.server;
    $('live-expiry').textContent=new Date(session.expiresAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
  },
  close: function () {UI.showModal('md-live-sessions',false);if(this.openedFrom)this.openedFrom.focus();},
  join: function () {
    const session=this.current();
    if(TEST_GARAGE || !session) {this.render();return;}
    if(Game.ev || Game.mission?.job) {$('live-state').textContent='Finish or leave your current event before joining.';return;}
    this.seen=session.id;this.close();
    Net.connect(session.server,session.room,{temporary:true,map:session.map,expiresAt:session.expiresAt});
    Sound.init();UI.goLandscape();
    if((Game.W?Game.mapIdx:SAVE.map)!==session.map) Game.travel(session.map);
    else if(Game.mode!=='roam') Game.start();
    this.render();
  }
};
