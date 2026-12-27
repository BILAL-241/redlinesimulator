'use strict';
/* ============================================================
   ENGINE: renderer + post, input, audio, particles, showroom/garage view
   ============================================================ */

const GL = { renderer: null, canvas: null, camera: null, q: 2, autoQ: 2, ready: false, fpsAcc: 0, fpsN: 0, goodSecs: 0, autoWait: 0, onRebuild: null, lost: false, exposure: 1, vig: 0.35, w: 1, h: 1, pr: 1 };

function showFatal(msg) {
  const el = document.getElementById('fatal');
  if (el) { el.querySelector('p').textContent = msg; el.hidden = false; }
}
function qualityLevel() {
  if (settings.quality === 'low') return 0;
  if (settings.quality === 'medium') return 1;
  if (settings.quality === 'high') return 2;
  return GL.autoQ;
}
function graphicsPixelRatio(q, width, height, deviceRatio) {
  const dpr = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  // Render fewer 3D pixels while leaving the HUD and menus at normal CSS resolution.
  return q === 0 ? Math.min(dpr, 0.7, Math.max(0.35, Math.min(1600 / width, 900 / height))) :
    Math.min(dpr, q === 1 ? 1.25 : 1.75);
}
function initialAutoQuality(w, nav) {
  const cores = nav.hardwareConcurrency, memory = nav.deviceMemory;
  if ((cores > 0 && cores <= 2) && (memory > 0 && memory <= 4)) return 0;
  return w < 760 || /Mobi|Android/i.test(nav.userAgent || '') || (cores > 0 && cores <= 4) || (memory > 0 && memory <= 4) ? 1 : 2;
}
function resetAutoQualitySamples() { GL.fpsAcc = 0; GL.fpsN = 0; GL.goodSecs = 0; }
function sizeGL() {
  if (!GL.renderer) return;
  const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight), q = GL.q, dpr = window.devicePixelRatio || 1;
  GL.pr = graphicsPixelRatio(q, w, h, dpr);
  GL.w = w; GL.h = h;
  GL.renderer.setPixelRatio(GL.pr); GL.renderer.setSize(w, h, false);
  if (Post.on) Post.resize(w, h, GL.pr);
  if (GL.camera) { GL.camera.aspect = w / h; GL.camera.updateProjectionMatrix(); }
}
function setPostMode(on) {
  const r = GL.renderer;
  if (on) { r.toneMapping = THREE.NoToneMapping; r.outputEncoding = THREE.LinearEncoding; }
  else { r.toneMapping = THREE.ACESFilmicToneMapping; r.outputEncoding = THREE.sRGBEncoding; Post.dispose(); }
}
function applyQuality(scene) {
  if (!GL.renderer) return;
  const q = qualityLevel(), was = GL.q; GL.q = q;
  GL.renderer.shadowMap.enabled = q > 0;
  const usePost = q >= 1;
  // Low needs tone mapping and sRGB even on a cold start, before Post has ever run.
  if (!usePost) setPostMode(false);
  else if (!Post.on || was !== q) {
    setPostMode(true);
    if (!Post.init(GL.renderer, new THREE.Scene(), GL.camera, GL.w, GL.h, GL.pr, q)) setPostMode(false);
  }
  if (Post.on && Post.bloom) Post.bloom.strength = q >= 2 ? .42 : .34;
  sizeGL();
  if (GL.onQuality) GL.onQuality(q);
}
function initGL() {
  GL.canvas = document.getElementById('gl');
  try { GL.renderer = new THREE.WebGLRenderer({ canvas: GL.canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { showFatal('Your browser could not start 3D graphics. Enable hardware acceleration or try another browser.'); return false; }
  const r = GL.renderer;
  r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMappingExposure = 1.0;
  GL.autoQ = initialAutoQuality(window.innerWidth, navigator);
  GL.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.35, 7000);
  GL.w = window.innerWidth; GL.h = window.innerHeight;
  window.addEventListener('resize', sizeGL);
  GL.canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); GL.lost = true; });
  GL.canvas.addEventListener('webglcontextrestored', function () { GL.lost = false; if (GL.onRebuild) GL.onRebuild(); });
  GL.ready = true; applyQuality();
  return true;
}
function glRender(scene, camera, exposure, dt, drivingCamera) {
  const r = GL.renderer;
  if (Post.on && Post.composer) {
    Post.setCamera(scene, camera); Post.fin.uniforms.uExp.value = exposure; Post.fin.uniforms.uVig.value = GL.vig;
    if (Post.motion) Post.motion.prepare(scene,camera,dt,drivingCamera);
    Post.composer.render();
    if (Post.motion) Post.motion.commit();
  } else { r.toneMappingExposure = exposure; r.render(scene, camera); }
}
function autoQualityTick(dt) {
  if (settings.quality !== 'auto' || !Number.isFinite(dt) || dt <= 0) return;
  // A suspended tab or load should not masquerade as sustained slow driving.
  if (dt > 1) { resetAutoQualitySamples(); return; }
  GL.fpsAcc += dt; GL.fpsN++;
  if (GL.fpsAcc >= 1.25 && GL.fpsN >= 8 && GL.fpsN / GL.fpsAcc < 24 && GL.autoQ > 0) {
    GL.autoQ = 0; resetAutoQualitySamples(); GL.autoWait = 30; applyQuality(); return;
  }
  if (GL.fpsAcc < 2.5) return;
  const span = GL.fpsAcc, fps = GL.fpsN / span; GL.fpsAcc = 0; GL.fpsN = 0;
  GL.autoWait = Math.max(0, GL.autoWait - span);
  if (fps < 34 && GL.autoQ > 0) {
    GL.autoQ--; GL.goodSecs = 0; GL.autoWait = 30; applyQuality();
  } else if (fps >= 55 && GL.autoWait === 0 && GL.autoQ < 2) {
    GL.goodSecs += span;
    if (GL.goodSecs >= 18) { GL.autoQ++; GL.goodSecs = 0; GL.autoWait = 12; applyQuality(); }
  } else GL.goodSecs = 0;
}

/* ---------------- environment map (PMREM from a gradient sphere + softboxes) ---------------- */
function makeEnvTexture(renderer, topHex, botHex, boost) {
  const sc = new THREE.Scene(), geo = new THREE.SphereGeometry(50, 32, 18);
  const top = lin(topHex), bot = lin(botHex), pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { const h = clamp(pos.getY(i) / 50 * 0.5 + 0.5, 0, 1); c.copy(bot).lerp(top, Math.pow(h, 0.8)); cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  sc.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(boost || 4) });
  [[0, 30, 10, 30, 3], [-34, 12, -6, 3, 16], [34, 10, 8, 3, 14], [0, 8, -40, 36, 4]].forEach(function (p) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p[3], p[4], 1), light); m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); sc.add(m);
  });
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(sc, 0.03); pm.dispose();
  sc.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt.texture;
}
// Refresh one cube face at a time. Share the street capture across nearby
// cars, keeping the existing sky and showroom maps as the fallback.
function makePaintProbe(W) {
  let target, cube, face = 0, age = 0, filled = 0;
  const origin = new THREE.Vector3(), skyPos = new THREE.Vector3(), hidden = [];
  function hide(o) { if (o && o.visible) { hidden.push(o); o.visible = false; } }
  function render(renderer, focus, dt) {
    const q = W.quality;
    if (!q) {
      if (target) { target.dispose(); target = cube = null; }
      clear(); filled = 0; return;
    }
    const size = q === 2 ? 256 : 128;
    if (!target || target.width !== size) {
      if (target) target.dispose();
      target = new THREE.WebGLCubeRenderTarget(size, {
        generateMipmaps:false, minFilter:THREE.LinearFilter, magFilter:THREE.LinearFilter
      });
      cube = new THREE.CubeCamera(.2,7000,target);
      face = filled = 0;
    }
    if (Math.hypot(focus.x-origin.x, focus.z-origin.z) > 35) filled = 0;
    age += dt;
    if (filled < 6 || age >= (q === 2 ? .016 : .032)) {
      age = 0;
      origin.set(focus.x,focus.y+1.23,focus.z);
      cube.position.copy(origin); cube.updateMatrixWorld(true);
      const previous = renderer.getRenderTarget(), tone = renderer.toneMapping;
      const shadows = renderer.shadowMap.autoUpdate;
      const mirror = W.roadMirror.uniforms.uMirrorGain, previousGain = mirror.value;
      skyPos.copy(W.sky.position);
      try {
        // Don't sample the current target or reflect the car in itself.
        hide(W.weather.group); hide(GL.camera);
        // The asphalt still belongs in the probe, but its planar image was
        // projected for the driving camera, not a cubemap face.
        mirror.value = 0;
        for (const o of W.scene.children) {
          if (!o.visible) continue;
          if (o.userData.api || o.isPoints || o.isSprite) hide(o);
          else if (o.userData.cx !== undefined &&
            Math.hypot(o.userData.cx-origin.x,o.userData.cz-origin.z)>470) hide(o);
        }
        W.sky.position.copy(origin);
        renderer.shadowMap.autoUpdate = false;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.setRenderTarget(target,face);
        if (!renderer.autoClear) renderer.clear();
        renderer.render(W.scene,cube.children[face]);
        face = (face+1)%6; filled = Math.min(6,filled+1);
      } finally {
        renderer.setRenderTarget(previous);
        renderer.shadowMap.autoUpdate = shadows;
        renderer.toneMapping = tone;
        mirror.value = previousGain;
        W.sky.position.copy(skyPos);
        for (const o of hidden) o.visible = true;
        hidden.length = 0;
      }
    }
    if (filled === 6) {
      coatStreet.value = target.texture;
      coatStrength.value = 1;
    }
  }
  function clear() { coatStreet.value = null; coatStrength.value = 0; }
  return {render,clear,dispose(){clear(); if (target) target.dispose();}};
}

// Pre-filter both skies once for base paint and the low-quality fallback.
function makeWorldEnvironments(renderer) {
  return { day: makeWorldEnv(renderer, false), midnight: makeWorldEnv(renderer, true) };
}
function makeWorldEnv(renderer, midnight) {
  const sc = new THREE.Scene(), geo = new THREE.SphereGeometry(50, 32, 18);
  const top = lin(midnight ? '#04091c' : '#6fa4e0');
  const hor = lin(midnight ? '#344d78' : '#dfe9f4');
  const bot = lin(midnight ? '#0d1120' : '#4a4f58');
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.copy(hor).lerp(top, Math.pow(y, .6));
    else c.copy(hor).lerp(bot, Math.min(1, -y * 3));
    c.multiplyScalar(1.2).toArray(cols, i*3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  sc.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const key = new THREE.Mesh(new THREE.BoxGeometry(midnight ? 6 : 14, midnight ? 6 : 14, 1),
    new THREE.MeshBasicMaterial({color: midnight ? lin('#aecaff').multiplyScalar(3.2) : new THREE.Color(1,.95,.85).multiplyScalar(9)}));
  if (midnight) key.position.set(-16.5,30,12.6);
  else key.position.set(30,30,18);
  key.lookAt(0,0,0); sc.add(key);
  const soft = new THREE.Mesh(new THREE.BoxGeometry(40, 6, 1),
    new THREE.MeshBasicMaterial({color: midnight ? lin('#5676b9') : new THREE.Color(1,1,1).multiplyScalar(2.2)}));
  soft.position.set(-25,18,-20); soft.lookAt(0,0,0); sc.add(soft);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(sc, 0.02); pm.dispose();
  sc.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt.texture;
}

/* ------------------------------ INPUT ------------------------------ */
const Input = {
  keys: {}, touch: { left: false, right: false, gas: false, brake: false, rev: false, hand: false, nitro: false },
  steer: 0, throttle: 0, brake: 0, hand: false, nitro: false, usingTouch: false, pressed: {},
  init: function () {
    const self = this;
    window.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.code !== 'Escape') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
      if (!self.keys[e.code]) self.pressed[e.code] = true;
      self.keys[e.code] = true;
    });
    window.addEventListener('keyup', function (e) { self.keys[e.code] = false; });
    window.addEventListener('blur', function () { self.keys = {}; const t = self.touch; t.left = t.right = t.gas = t.brake = t.rev = t.hand = t.nitro = false; });
  },
  was: function (code) { const v = !!this.pressed[code]; this.pressed[code] = false; return v; },
  clearPressed: function () { this.pressed = {}; },
  poll: function (dt) {
    const k = this.keys, t = this.touch;
    let left = k.KeyA || k.ArrowLeft || t.left, right = k.KeyD || k.ArrowRight || t.right;
    let th = (k.KeyW || k.ArrowUp || t.gas) ? 1 : 0, br = (k.KeyS || k.ArrowDown || t.brake || t.rev) ? 1 : 0;
    let hand = !!(k.Space || t.hand), nitro = !!(k.ShiftLeft || k.ShiftRight || t.nitro);
    let target = (left ? 1 : 0) - (right ? 1 : 0);
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i]; if (!p || !p.connected) continue;
        const ax = p.axes[0] || 0; if (Math.abs(ax) > 0.12) target = -ax;
        const rt = p.buttons[7] ? p.buttons[7].value : 0, lt = p.buttons[6] ? p.buttons[6].value : 0;
        if (rt > 0.05) th = Math.max(th, rt); if (lt > 0.05) br = Math.max(br, lt);
        if (p.buttons[0] && p.buttons[0].pressed) hand = true; if (p.buttons[2] && p.buttons[2].pressed) nitro = true;
        break;
      }
    } catch (e) { /* ignore */ }
    const rate = Math.abs(target) > 0.01 ? 7 : 11;
    this.steer += (target - this.steer) * Math.min(1, dt * rate);
    this.throttle = th; this.brake = br; this.hand = hand; this.nitro = nitro;
  }
};

/* ------------------------------ AUDIO ------------------------------ */
const ENGINE_VOICE = {
  Electric: { idle: 74, span: 190, harmonic: 2.38, cut: 410, level: .58, undertone: .22 },
  Muscle:   { idle: 34, span: 77, harmonic: .50, cut: 250, level: 1.15, undertone: .85 },
  Classic:  { idle: 36, span: 71, harmonic: .50, cut: 215, level: .96, undertone: .81 },
  Utility:  { idle: 31, span: 70, harmonic: .50, cut: 200, level: 1.04, undertone: .90 },
  Super:    { idle: 48, span: 108, harmonic: 1.51, cut: 375, level: .93, undertone: .46 },
  Hyper:    { idle: 51, span: 126, harmonic: 1.66, cut: 405, level: 1, undertone: .43 }
};
const ENGINE_STANDARD = { idle: 42, span: 85, harmonic: .50, cut: 275, level: 1, undertone: .70 };

function drivingAudioFrame(voice, v, throttle, driving) {
  const rpm = clamp(v.rpm || 0, 0, 1), load = clamp(throttle || 0, 0, 1);
  const k = clamp(Math.abs(v.vf || 0) / 54, 0, 1);
  const off = !v.onRoad, electric = voice === ENGINE_VOICE.Electric;
  const f = voice.idle + voice.span * (electric ? .92 * k + .08 * load : rpm);
  const engine = driving ? (electric ? .018 + .035*k + .024*load : .025 + .043*load + .018*rpm) * voice.level : 0;
  const skid = driving ? clamp(v.slip || 0, 0, 1) * Math.min(1, k * 4.5) * (off ? .038 : .061) : 0;
  const road = driving ? Math.pow(k, .8) * (off ? .061 : .024) : 0;
  return { f: f, overtone: f * voice.harmonic, engine: engine, second: engine * voice.undertone,
    cut: voice.cut + (electric ? k * 510 : rpm * 780) + load * 345 + (v.boosting ? 215 : 0),
    skid: skid, skidHz: off ? 510 : 1200 + 800*k, road: road, roadHz: off ? 290 + 360*k : 515 + 950*k };
}

const IMPACT_VOICE = {
  car: { bass: 106, end: 49, band: 1050, q: .9, body: .27, debris: .23, life: .19 },
  wall: { bass: 71, end: 34, band: 530, q: .6, body: .32, debris: .29, life: .23 },
  pole: { bass: 208, end: 94, band: 1920, q: 2.4, body: .19, debris: .30, life: .30 }
};
function impactAudioFrame(kind, speed) {
  const v = IMPACT_VOICE[kind] || IMPACT_VOICE.wall, power = Math.pow(clamp(speed / 24, 0, 1), .72);
  return { bass: v.bass, end: v.end, band: v.band * (.76 + .24 * power), q: v.q,
    body: v.body * power, debris: v.debris * power, life: v.life * (.60 + .40 * power) };
}

const Sound = {
  ctx: null, ok: false, mixAt: -1, mixActive: false, mixClass: null,
  init: function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = settings.sound ? 0.3 : 0; this.master.connect(c.destination);
      this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 400; this.filter.Q.value = 0.3; this.filter.connect(this.master);
      this.o1 = c.createOscillator(); this.o1.type = 'triangle'; this.o2 = c.createOscillator(); this.o2.type = 'sine';
      this.g1 = c.createGain(); this.g1.gain.value = 0; this.g2 = c.createGain(); this.g2.gain.value = 0;
      this.o1.connect(this.g1); this.o2.connect(this.g2); this.g1.connect(this.filter); this.g2.connect(this.filter); this.o1.start(); this.o2.start();
      const buf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = c.createBufferSource(); this.noise.buffer = buf; this.noise.loop = true;
      this.nf = c.createBiquadFilter(); this.nf.type = 'bandpass'; this.nf.frequency.value = 700; this.nf.Q.value = 0.6;
      this.ng = c.createGain(); this.ng.gain.value = 0; this.noise.connect(this.nf); this.nf.connect(this.ng); this.ng.connect(this.master);
      this.roadFilter = c.createBiquadFilter(); this.roadFilter.type = 'bandpass'; this.roadFilter.frequency.value = 400; this.roadFilter.Q.value = .75;
      this.roadGain = c.createGain(); this.roadGain.gain.value = 0;
      this.noise.connect(this.roadFilter); this.roadFilter.connect(this.roadGain); this.roadGain.connect(this.master); this.noise.start();
      this.ok = true;
    } catch (e) { this.ok = false; }
  },
  setMuted: function (m) { if (this.ok) this.master.gain.setTargetAtTime(m ? 0 : 0.3, this.ctx.currentTime, 0.05); },
  update: function (vehicle, throttle, driving) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, cls = vehicle.car.cls;
    if (t < this.mixAt && this.mixClass === cls && this.mixActive === driving) return;
    this.mixAt = t + 1 / 40; this.mixClass = cls; this.mixActive = driving;
    const m = drivingAudioFrame(ENGINE_VOICE[cls] || ENGINE_STANDARD, vehicle, throttle, driving);
    this.o1.frequency.setTargetAtTime(m.f, t, .035);
    this.o2.frequency.setTargetAtTime(m.overtone, t, .04);
    this.g1.gain.setTargetAtTime(m.engine, t, .05);
    this.g2.gain.setTargetAtTime(m.second, t, .05);
    this.filter.frequency.setTargetAtTime(m.cut, t, .055);
    this.nf.frequency.setTargetAtTime(m.skidHz, t, .045);
    this.ng.gain.setTargetAtTime(m.skid, t, .06);
    this.roadFilter.frequency.setTargetAtTime(m.roadHz, t, .07);
    this.roadGain.gain.setTargetAtTime(m.road, t, .08);
  },
  silence: function () {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    [this.g1, this.g2, this.ng, this.roadGain].forEach(node => node.gain.setTargetAtTime(0, t, .05));
    this.mixAt = -1;
  },
  tone: function (f, type, vol, dur, f2) {
    if (!this.ok) return;
    try {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; if (f2) o.frequency.linearRampToValueAtTime(f2, c.currentTime + dur);
      g.gain.value = vol; g.gain.setTargetAtTime(0, c.currentTime + dur * 0.5, dur * 0.3); o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + dur * 2);
    } catch (e) { /* ignore */ }
  },
  impact: function (kind, speed) {
    if (!this.ok || !settings.sound || !Number.isFinite(speed) || speed < 1.2) return;
    const c = this.ctx, t = c.currentTime, m = impactAudioFrame(kind, speed);
    this.tone(m.bass, kind === 'pole' ? 'triangle' : 'sine', m.body, m.life * .67, m.end);
    const crack = c.createBufferSource(), filter = c.createBiquadFilter(), volume = c.createGain();
    crack.buffer = this.noise.buffer;
    filter.type = 'bandpass'; filter.frequency.value = m.band; filter.Q.value = m.q;
    volume.gain.value = m.debris; volume.gain.setTargetAtTime(0, t + .009, m.life * .21);
    crack.connect(filter); filter.connect(volume); volume.connect(this.master);
    crack.onended = function () { crack.disconnect(); filter.disconnect(); volume.disconnect(); };
    crack.start(t, .08 + Math.random() * .38); crack.stop(t + m.life);
  },
  beep: function (hi) { this.tone(hi ? 880 : 560, 'sine', 0.08, 0.2); },
  cash: function () { this.tone(880, 'triangle', 0.12, 0.12); setTimeout(() => this.tone(1320, 'triangle', 0.12, 0.2), 90); },
  win: function () { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 'triangle', 0.14, 0.25), i * 110)); }
};

/* ---------------------------- PARTICLES ---------------------------- */
function softTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// Integrate a small emissive plume inside each exhaust's local bounding box.
// The jets stay three-dimensional in chase, side views and the road mirror.
function makeNitroJets(api) {
  const d = api.dims;
  const tip = api.exhaust || {x:d.W*.28,y:Math.max(.22,d.wheelR*.94),z:-d.L*.5-.035,r:.054};
  const group = new THREE.Group();
  group.name = 'nitro-jets';
  // Imported bodies can be scaled from arbitrary model units to metres.
  group.scale.setScalar(1/api.body.scale.x);
  const geometry = new THREE.BoxGeometry(.46,.46,2.2).translate(0,0,-1.1);
  const uniforms = {uJetTime:{value:0}, uPower:{value:0}, uRadius:{value:tip.r}, uLength:{value:1}};
  const material = new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, fog:false,
    vertexShader:`
      varying vec3 vEntry, vRay;
      void main(){
        vec4 eye = modelViewMatrix*vec4(position,1.);
        vec3 axis = vec3(1.,1.,-1.);
        vEntry = position*axis;
        vRay = (eye.xyz*mat3(modelViewMatrix))*axis;
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform float uJetTime, uPower, uRadius, uLength;
      varying vec3 vEntry, vRay;
      void main(){
        vec3 ray = normalize(vRay);
        vec3 lo = vec3(-.23,-.23,0.), hi = vec3(.23,.23,2.2);
        vec3 face = mix(lo,hi,step(vec3(0.),ray));
        vec3 exitDist = abs(face-vEntry)/max(abs(ray),vec3(.00001));
        float stepLen = min(exitDist.x,min(exitDist.y,exitDist.z))/16.;
        vec3 p = vEntry + ray*(.5*stepLen), light = vec3(0.);
        float time = uJetTime;
        float reach = uLength*(.94+.04*sin(41.*time)+.02*sin(91.*time));
        for (int i=0;i<16;i++){
          float t = p.z/reach;
          if(t<1.){
            float wave = t*26.-time*33.;
            vec2 drift = vec2(sin(wave),cos(wave*1.31))*.038*t*t;
            float shock = .5+.5*cos(32.*t-time*6.);
            float width = uRadius*(1.+.18*shock)+.052*sin(3.14159*t);
            width *= 1.-.78*t*t;
            vec2 offset = (p.xy-drift)/width;
            float r2 = dot(offset,offset);
            float hot = exp2(-4.6*r2)*(1.-smoothstep(.02,.63,t));
            float flame = exp2(-1.45*r2)*(.57+.43*shock);
            vec3 fringe = mix(vec3(.035,.73,3.1),vec3(.58,.10,1.85),t);
            light += (vec3(5.,6.,7.)*hot+fringe*flame)*(1.-smoothstep(.16,1.,t));
          }
          p += stepLen*ray;
        }
        gl_FragColor = vec4(light*(uPower*stepLen*9.),1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  for (const side of [-1,1]) {
    const plume = new THREE.Mesh(geometry,material);
    plume.position.set(side*tip.x,tip.y,tip.z);
    plume.renderOrder = 3;
    group.add(plume);
  }
  api.body.add(group);
  return {group,uniforms,tip};
}

function updateNitroJets(v,driving,time,dt) {
  const active = driving && v.boosting && !v.water && !v.parked;
  if (!v.jets) {
    if (!active) return 0;
    v.jets = makeNitroJets(v.api);
  }
  const {group,uniforms} = v.jets;
  const power = uniforms.uPower;
  power.value = !driving || v.water || v.parked ? 0 :
    lerp(power.value,active?1:0,1-Math.exp(-dt*(active?38:26)));
  group.visible = power.value>.012;
  if (!group.visible) return 0;
  uniforms.uJetTime.value = time;
  uniforms.uLength.value = (.43+1.63*power.value)*(.68+.32*clamp(Math.abs(v.vf)/60,0,1));
  return power.value;
}

class Particles {
  constructor(max, additive, tex) {
    this.max = max; this.ptr = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.grow = new Float32Array(max); this.a0 = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false,
      uniforms: { map: { value: tex }, uScale: { value: 800 } },
      vertexShader: 'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC; void main(){ vA = aAlpha; vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying float vA; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, vA * t.a); }'
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, r, g, b, a) {
    const i = this.ptr; this.ptr = (this.ptr + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life; this.size[i] = size; this.grow[i] = grow; this.a0[i] = a; this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b; this.alpha[i] = a;
  }
  update(dt, h) {
    this.mat.uniforms.uScale.value = h * 0.8;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt; const k = i * 3, d = Math.pow(0.4, dt);
      this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d + 0.4 * dt; this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] += this.grow[i] * dt; this.alpha[i] = this.life[i] > 0 ? this.a0[i] * (this.life[i] / this.maxLife[i]) : 0;
    }
    const A = this.geo.attributes; A.position.needsUpdate = A.aSize.needsUpdate = A.aAlpha.needsUpdate = A.aColor.needsUpdate = true;
  }
  clear() { this.life.fill(0); }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

// Static per-drop seeds. The GPU advances the entire rain volume in one draw.
function makeRainStreaks(clock) {
  const count = 5200, random = mulberry32(725103), seeds = new Float32Array(count*4);
  for (let i=0; i<seeds.length; i++) seeds[i] = random();
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -1,-1,0, 1,-1,0, 1,1,0, -1,1,0
  ],3));
  geo.setIndex([0,1,2,0,2,3]);
  geo.setAttribute('dropSeed',new THREE.InstancedBufferAttribute(seeds,4));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uRainTime: clock, uMotion: {value:new THREE.Vector2()},
      uRainHeight: {value:720}, uDark: {value:1}
    },
    transparent:true, depthWrite:false, side:THREE.DoubleSide, fog:false,
    vertexShader: `
      attribute vec4 dropSeed;
      uniform float uRainTime, uRainHeight;
      uniform vec2 uMotion;
      varying vec2 vDrop;
      varying float vAlpha;
      void main() {
        vec3 velocity = vec3(1.65 + dropSeed.x, -mix(13.,22.,dropSeed.w), -.95);
        // Wrap in world space so a moving camera passes through the rain.
        vec3 box = vec3(52.,16.,52.);
        vec3 delta = mod(dropSeed.xyz*box + velocity*uRainTime - cameraPosition,box)
                     - vec3(26.,6.,26.);
        vec3 p = mat3(viewMatrix)*delta;
        vec3 relative = velocity - vec3(uMotion.x,0.,uMotion.y);
        vec3 trail = mat3(viewMatrix)*relative;
        vec2 tangent = trail.xy - p.xy * (trail.z/min(-.35,p.z));
        vec2 side = normalize(vec2(-tangent.y,tangent.x)+vec2(.0001,0.));
        float halfWidth = max(.006, -1.34*p.z/(uRainHeight*projectionMatrix[1][1]));
        float exposure = min(.011, .38/max(length(trail),.01));
        vAlpha = (.20+.29*dropSeed.w) * smoothstep(1.15,3.2,-p.z)
               * (1.-smoothstep(12.,25.,length(delta.xz)))
               * (1.-smoothstep(4.,6.,abs(delta.y-2.)));
        vDrop = position.xy;
        p += trail * (position.y*exposure);
        p.xy += side * position.x * halfWidth;
        gl_Position = projectionMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float uDark;
      varying vec2 vDrop;
      varying float vAlpha;
      void main() {
        float edge = (1.-vDrop.x*vDrop.x) * (1.-abs(vDrop.y));
        vec3 tint = mix(vec3(.72,.85,.98),vec3(.32,.49,.74),uDark);
        gl_FragColor = vec4(tint,edge*vAlpha);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  const rain = new THREE.Mesh(geo,mat);
  rain.frustumCulled = false; rain.renderOrder = 6; rain.name = 'rain-streaks';
  return rain;
}

function makeStreetWeather(W, texture) {
  const group = new THREE.Group(), rain = makeRainStreaks(W.sky.material.uniforms.uTime);
  const mist = new Particles(720,false,texture), carry = new WeakMap();
  const point = new THREE.Vector3(), axle = new THREE.Vector3(), random = mulberry32(10472);
  const u = rain.material.uniforms;
  mist.points.name = 'wheel-mist';
  group.add(rain,mist.points);
  W.scene.add(group);

  // Emit from the same local contact centres used by the tyre shadows.
  function spray(car,focus,dt) {
    const mesh = car.mesh;
    if (!mesh || !mesh.visible || car.active === false || car.water) return;
    const contacts = mesh.userData.tyreContacts;
    if (!contacts) return;
    const dx = mesh.position.x-focus.x, dz = mesh.position.z-focus.z;
    const range = [28,44,60][W.quality], d2 = dx*dx+dz*dz;
    if (d2 >= range*range) return;
    const vx = car.vx || 0, vz = car.vz || 0, speed = Math.hypot(vx,vz);
    if (speed < 2) { carry.delete(mesh); return; }
    const pressure = smoothstep(2,27,speed);
    const fade = 1-smoothstep(.4,1,d2/(range*range));
    const ticks = (carry.get(mesh)||0) + dt*(9+35*pressure)*fade;
    carry.set(mesh,ticks%1);
    const bursts = Math.min(4,Math.floor(ticks));
    if (!bursts) return;
    const ux = vx/speed, uz = vz/speed;
    axle.set(1,0,0).applyQuaternion(mesh.quaternion);
    for (const wheel of contacts) {
      point.set(wheel.x,.07,wheel.z).applyQuaternion(mesh.quaternion).add(mesh.position);
      const sign = Math.sign(wheel.x);
      for (let i=0;i<bursts;i++) {
        // Spread bursts along the last step, even at low frame rates.
        const behind = .13 + speed*dt*(i+random()*.55)/bursts;
        const fan = sign*(.45+random()*1.6);
        const back = 1.2+random()*2.1;
        mist.emit(point.x-ux*behind,point.y,point.z-uz*behind,
          axle.x*fan-ux*back,.35+random()*(.55+pressure),axle.z*fan-uz*back,
          .22+random()*.22,.24+pressure*.26,1.4+pressure*1.6,
          .42,.54,.70,fade*pressure*(.13+random()*.13));
      }
    }
  }

  function update(dt,game,remotes,height) {
    const focus = game.onFoot ? game.walk : game.player;
    u.uRainHeight.value = Math.max(height,1);
    u.uDark.value = W.night;
    u.uMotion.value.set(focus.vx||0,focus.vz||0);
    mist.update(dt,height);
    if (!game.onFoot) spray(game.player,focus,dt);
    for (const cars of [game.traffic,game.rivals,game.chasers]) {
      for (const car of cars) spray(car,focus,dt);
    }
    for (const id in remotes) if (remotes[id].seen) spray(remotes[id],focus,dt);
  }
  return {group,update};
}

/* ------------------------------ SHOWROOM ------------------------------ */
function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }
function buildShowroom(renderer) {
  const root = new THREE.Group(), env = makeEnvTexture(renderer, '#13234b', '#06091a', 3.4);
  const bgTex = canvasTex(512, 256, function (g, w, h) {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#070910'); gr.addColorStop(0.55, '#10172a'); gr.addColorStop(1, '#1b2742'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const rg = g.createRadialGradient(w / 2, h * 0.78, 4, w / 2, h * 0.78, w * 0.4); rg.addColorStop(0, 'rgba(255,176,32,0.20)'); rg.addColorStop(1, 'rgba(255,176,32,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  bgTex.wrapS = bgTex.wrapT = THREE.ClampToEdgeWrapping;
  const wallMat = new THREE.MeshStandardMaterial({
    roughness: 0.88, metalness: 0, map: bgTex, side: THREE.BackSide,
    normalMap: noiseNormalMap(923, 128, .38), normalScale: new THREE.Vector2(.22, .22)
  });
  wallMat.onBeforeCompile = function (sh) { detailUV(sh, 'vDetailUV = uv * vec2(107., 13.);'); };
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 26, 40, 1, true), wallMat);
  wall.position.y = 12; root.add(wall);
  const floorTex = canvasTex(256, 256, function (g, w, h) { const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2); gr.addColorStop(0, '#222a3d'); gr.addColorStop(0.6, '#10141f'); gr.addColorStop(1, '#090b11'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  floorTex.wrapS = floorTex.wrapT = THREE.ClampToEdgeWrapping;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(34, 48), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62, metalness: 0.12, envMapIntensity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const tt = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.3, 0.18, 56), new THREE.MeshStandardMaterial({ color: lin('#232a3b'), roughness: 0.4, metalness: 0.5 })); base.position.y = 0.09; base.receiveShadow = true; tt.add(base);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.04, 8, 72), new THREE.MeshStandardMaterial({ color: 0x241609, roughness: 0.24, metalness: 0, emissive: new THREE.Color(0.95, 0.6, 0.12) })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.19; tt.add(ring); root.add(tt);
  const strip = new THREE.MeshStandardMaterial({ color: 0x16171b, roughness: 0.24, metalness: 0, emissive: new THREE.Color(1.4, 1.5, 1.9) });
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, s = box(0.25, 0.1, 9, strip, Math.cos(a) * 11, 14, Math.sin(a) * 11); s.rotation.y = -a; root.add(s); }
  const key = new THREE.SpotLight(lin('#c3d7ff'), 1.55, 70, 0.6, 0.6, 1); key.position.set(8, 14, 9); key.target.position.set(0, 0.6, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0003;
  const rim = new THREE.SpotLight(lin('#ffab61'), 1.25, 70, 0.7, 0.6, 1); rim.position.set(-9, 5, 10); rim.target.position.set(0, 0.8, 0);
  const fill = new THREE.SpotLight(lin('#5aa8ff'), 1.0, 70, 0.8, 0.8, 1); fill.position.set(-10, 7, 8); fill.target.position.set(0, 0.6, 0);
  [key, rim, fill].forEach(function (l) { root.add(l); root.add(l.target); });
  root.add(new THREE.AmbientLight(0x8794b8, 0.3));
  return { root: root, env: env, turntable: tt };
}

/* ------------------------------ GARAGE ------------------------------ */
const Garage = {
  showroom: null, scene: null, camera: null, car: null, driver: null, active: false, idle: 0, carId: 0, mods: null,
  o: { theta: 0.75, phi: 0.2, r: 8.6, tx: 0, ty: 0.75, tz: 0, gr: 8.6, gtx: 0, gty: 0.75, gtz: 0, gphi: 0.2 },
  pointers: {},
  focus: { car: [8.6, 0, 0.75, 0, 0.2], paint: [8.6, 0, 0.75, 0, 0.2], wheels: [5.6, 0, 0.5, 1.2, 0.1], body: [8.2, 0, 0.9, -0.8, 0.25], perf: [7.4, 0, 0.8, 0.5, 0.15], driver: [4.4, -3.4, 1.15, 1.0, 0.08] },
  init: function () {
    this.showroom = buildShowroom(GL.renderer);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x07090f); this.scene.environment = this.showroom.env; this.scene.add(this.showroom.root);
    this.camera = new THREE.PerspectiveCamera(40, GL.w / GL.h, 0.2, 200);
    const self = this, cv = GL.canvas;
    cv.addEventListener('pointerdown', function (e) { if (!self.active) return; self.pointers[e.pointerId] = { x: e.clientX, y: e.clientY }; self.idle = 0; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } });
    cv.addEventListener('pointermove', function (e) {
      const p = self.pointers[e.pointerId]; if (!p || !self.active) return; const ids = Object.keys(self.pointers);
      if (ids.length >= 2) { const a = self.pointers[ids[0]], b = self.pointers[ids[1]], before = Math.hypot(a.x - b.x, a.y - b.y); p.x = e.clientX; p.y = e.clientY; const after = Math.hypot(a.x - b.x, a.y - b.y); self.o.gr = clamp(self.o.gr * (before / (after || 1)), 3, 13); }
      else { self.o.theta -= (e.clientX - p.x) * 0.006; self.o.gphi = clamp(self.o.gphi + (e.clientY - p.y) * 0.004, 0.02, 1.2); p.x = e.clientX; p.y = e.clientY; }
      self.idle = 0;
    });
    const up = function (e) { delete self.pointers[e.pointerId]; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (e) { if (!self.active) return; e.preventDefault(); self.o.gr = clamp(self.o.gr + e.deltaY * 0.005, 3, 13); self.idle = 0; }, { passive: false });
  },
  setFocus: function (name) {
    const f = this.focus[name] || this.focus.car;
    this.o.gr = f[0]; this.o.gtx = f[1]; this.o.gty = f[2]; this.o.gtz = f[3]; this.o.gphi = f[4];
    if (name === 'driver') this.o.theta = 0.45; if (name === 'wheels') this.o.theta = 1.35; this.idle = 0;
  },
  enter: function () { this.active = true; this.refresh(); },
  leave: function () {
    this.active = false;
    if (this.car) { this.showroom.root.remove(this.car); disposeTree(this.car); this.car = null; }
    if (this.driver) { this.showroom.root.remove(this.driver); disposeTree(this.driver); this.driver = null; }
  },
  show: function (carId, mods) { this.carId = carId; this.mods = mods; this.refresh(); },
  refresh: function () {
    if (!this.active || !this.mods) return;
    const root = this.showroom.root;
    if (this.car) { root.remove(this.car); disposeTree(this.car); }
    if (this.driver) { root.remove(this.driver); disposeTree(this.driver); }
    this.car = buildCarMesh(CARS[this.carId], profileFor(this.carId, this.mods), {});
    const api = this.car.userData.api;
    const rear = new THREE.PointLight(api.tailMat.emissive, api.tailMat.emissiveIntensity*.61, 9, 2);
    rearLightPosition(rear.position, api.dims);
    this.car.add(rear);
    this.car.position.y = 0.18; root.add(this.car); this.car.traverse(function (o) { if (o.isMesh && o.name !== 'contact-shadow') o.castShadow = true; });
    const fig = buildDriver(SAVE.driver, { seated: false }); fig.position.set(-3.4, 0.18, 1.0); fig.rotation.y = 0.9; fig.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    this.driver = fig; root.add(fig);
  },
  setPaintLive: function () {
    if (!this.car || !this.mods) return;
    const hex = this.mods.customPaint || PAINTS[this.mods.paint][1], f = FINISHES[this.mods.finish];
    const api = this.car.userData.api;
    for (const m of [api.bodyMat,api.secondaryPaint]) {
      if (!m) continue;
      m.color.copy(lin(m === api.secondaryPaint ? secondaryPaintHex(hex) : hex));
      m.metalness = f.metal; m.roughness = PAINT_ROUGHNESS;
      m.clearcoat = f.clear; m.clearcoatRoughness = 0;
    }
  },
  update: function (dt) {
    const o = this.o, cam = this.camera; this.idle += dt;
    if (this.idle > 2.5 && Object.keys(this.pointers).length === 0) o.theta += dt * 0.28;
    const k = 1 - Math.exp(-dt * 5);
    o.r += (o.gr - o.r) * k; o.tx += (o.gtx - o.tx) * k; o.ty += (o.gty - o.ty) * k; o.tz += (o.gtz - o.tz) * k; o.phi += (o.gphi - o.phi) * k;
    const cp = Math.cos(o.phi), sp = Math.sin(o.phi);
    cam.position.set(o.tx + Math.sin(o.theta) * cp * o.r, o.ty + sp * o.r, o.tz + Math.cos(o.theta) * cp * o.r); cam.lookAt(o.tx, o.ty, o.tz);
    cam.aspect = GL.w / GL.h; cam.fov = 40;
    const iw = GL.w, ih = GL.h;
    if (iw <= 820 && ih > iw * 0.8) cam.setViewOffset(iw, ih, 0, ih * 0.2, iw, ih); else if (iw > 820) cam.setViewOffset(iw, ih, iw * 0.09, 0, iw, ih); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    if (this.car) this.car.userData.api.roll(dt * 0.4);
  }
};
