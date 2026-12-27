'use strict';
/* ============================================================
   WORLD: road network, routes, props, colliders, events, minimap
   buildWorld(mapIndex, quality) -> W
   ============================================================ */

/* ---------- small helpers ---------- */
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), sx), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), sx), sz);
}
const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _e4 = new THREE.Euler(), _p3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
function mat4(x, y, z, sx, sy, sz, ry) {
  _e4.set(0, ry || 0, 0); _q4.setFromEuler(_e4); _p3.set(x, y, z); _s3.set(sx, sy, sz); return new THREE.Matrix4().compose(_p3, _q4, _s3);
}
function cg(g, hex, m) { return { g: g, m: m || new THREE.Matrix4(), c: lin(hex) }; }
function mergeC(items) {
  const geo = mergeGeos(items.map(function (i) { return { g: i.g, m: i.m }; }));
  const col = new Float32Array(geo.attributes.position.count * 3); let o = 0;
  items.forEach(function (i) { const n = i.g.attributes.position.count; for (let k = 0; k < n; k++) { col[(o + k) * 3] = i.c.r; col[(o + k) * 3 + 1] = i.c.g; col[(o + k) * 3 + 2] = i.c.b; } o += n; i.g.dispose(); });
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); return geo;
}
function resample(pts, step, closed) {
  const src = closed ? pts.concat([pts[0]]) : pts, out = [src[0]];
  let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    let d = step - carry;
    while (d <= L) { out.push({ x: a.x + dx * d / L, z: a.z + dz * d / L }); d += step; }
    carry = L - (d - step);
  }
  if (closed) { const l = out[out.length - 1], f = out[0]; if (Math.hypot(l.x - f.x, l.z - f.z) < step * 0.5) out.pop(); }
  else { const l = out[out.length - 1], b = src[src.length - 1]; if (Math.hypot(l.x - b.x, l.z - b.z) > 1) out.push({ x: b.x, z: b.z }); }
  return out;
}

/* ---------- Route: polyline with arc length, tangents and curvature ---------- */
class Route {
  constructor(pts, closed, step) {
    this.closed = !!closed; this.p = resample(pts, step || 6, this.closed); const n = this.n = this.p.length;
    this.cum = new Float32Array(n + 1); this.tx = new Float32Array(n); this.tz = new Float32Array(n); this.k = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.p[i], b = this.p[this.closed ? (i + 1) % n : Math.min(i + 1, n - 1)], d = Math.hypot(b.x - a.x, b.z - a.z);
      this.cum[i + 1] = this.cum[i] + (i === n - 1 && !this.closed ? 0 : d);
      this.tx[i] = d > 0.01 ? (b.x - a.x) / d : (i ? this.tx[i - 1] : 1); this.tz[i] = d > 0.01 ? (b.z - a.z) / d : (i ? this.tz[i - 1] : 0);
    }
    this.len = this.cum[n];
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = this.closed ? (i + 1) % n : Math.min(i + 1, n - 1); raw[i] = Math.abs(wrapPi(Math.atan2(this.tx[j], this.tz[j]) - Math.atan2(this.tx[i], this.tz[i]))) / (step || 6); }
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let d = -4; d <= 4; d++) { let j = i + d; if (this.closed) j = (j + n) % n; else if (j < 0 || j >= n) continue; s += raw[j]; c++; } this.k[i] = s / c; }
  }
  nearest(x, z, hint, out) {
    const n = this.n, p = this.p; let best = 1e18, bi = 0;
    const test = (i) => { const dx = p[i].x - x, dz = p[i].z - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } };
    if (hint >= 0) { for (let d = -30; d <= 30; d++) { let i = hint + d; if (this.closed) i = (i % n + n) % n; else if (i < 0 || i >= n) continue; test(i); } if (best > 90 * 90) { best = 1e18; for (let i = 0; i < n; i++) test(i); } }
    else for (let i = 0; i < n; i++) test(i);
    const o = out || {}; o.i = bi; o.d = Math.sqrt(best);
    const a = p[bi], tx = this.tx[bi], tz = this.tz[bi], t = clamp((x - a.x) * tx + (z - a.z) * tz, -6, 6);
    o.s = this.cum[bi] + t; o.side = (x - a.x) * -tz + (z - a.z) * tx; // +side = left of travel direction (x,z plane, left is -z·tx.. see note)
    return o;
  }
  at(s, out) {
    const o = out || {}; let L = this.len;
    if (this.closed) s = ((s % L) + L) % L; else s = clamp(s, 0, L);
    let lo = 0, hi = this.n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const i = lo, nx = this.closed ? (i + 1) % this.n : Math.min(i + 1, this.n - 1), seg = this.cum[i + 1] - this.cum[i] || 1, f = clamp((s - this.cum[i]) / seg, 0, 1);
    o.x = lerp(this.p[i].x, this.p[nx].x, f); o.z = lerp(this.p[i].z, this.p[nx].z, f); o.tx = this.tx[i]; o.tz = this.tz[i]; o.i = i; o.k = this.k[i]; return o;
  }
  reversed() { return new Route(this.p.slice().reverse(), this.closed, 6); }
}

/* ---------- RoadNet: all roads, spatial hash ---------- */
class RoadNet {
  constructor() { this.roads = []; this.cell = 64; this.h = new Map(); }
  add(pts, w, kind, closed, lift) {
    const r = { id: this.roads.length, w: w, kind: kind, closed: !!closed, lift: lift, route: new Route(pts, closed, 10) };
    this.roads.push(r); return r;
  }
  index() {
    const C = this.cell; this.h.clear();
    this.roads.forEach((r) => {
      const p = r.route.p, n = p.length, m = r.closed ? n : n - 1;
      for (let i = 0; i < m; i++) {
        const a = p[i], b = p[(i + 1) % n], seg = { x0: a.x, z0: a.z, x1: b.x, z1: b.z, r: r, i: i };
        const x0 = Math.floor(Math.min(a.x, b.x) / C), x1 = Math.floor(Math.max(a.x, b.x) / C), z0 = Math.floor(Math.min(a.z, b.z) / C), z1 = Math.floor(Math.max(a.z, b.z) / C);
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = (cx + 512) * 1024 + (cz + 512); let l = this.h.get(k); if (!l) this.h.set(k, l = []); l.push(seg); }
      }
    });
  }
  query(x, z, out) {
    const C = this.cell, cx = Math.floor(x / C), cz = Math.floor(z / C), o = out || {}; let best = 1e18, bs = null, bt = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.h.get((cx + i + 512) * 1024 + (cz + j + 512)); if (!l) continue;
      for (let k = 0; k < l.length; k++) {
        const s = l[k], dx = s.x1 - s.x0, dz = s.z1 - s.z0, L2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - s.x0) * dx + (z - s.z0) * dz) / L2, 0, 1), px = s.x0 + dx * t - x, pz = s.z0 + dz * t - z, d = px * px + pz * pz;
        if (d < best) { best = d; bs = s; bt = t; }
      }
    }
    if (!bs) { o.d = 1e9; o.road = null; return o; }
    o.d = Math.sqrt(best); o.road = bs.r; o.seg = bs.i; o.t = bt;
    o.px = bs.x0 + (bs.x1 - bs.x0) * bt; o.pz = bs.z0 + (bs.z1 - bs.z0) * bt; return o;
  }
}

/* ---------- theme setup ---------- */
const THEMES = {
  city: { wig: 0.55, links: 5, grid: 160, chords: 0, spokes: 0, wiggle: [0, 300], wl: -3.4 },
  desert: { wig: 1.0, links: 4, grid: 0, chords: 2, spokes: 3, wiggle: [26, 700], wl: null },
  alpine: { wig: 1.35, links: 6, grid: 0, chords: 0, spokes: 3, wiggle: [48, 250], wl: null },
  sakura: { wig: 1.1, links: 5, grid: 0, chords: 0, spokes: 4, wiggle: [36, 300], wl: -12 },
  salt: { wig: 0.35, links: 4, grid: 0, chords: 3, spokes: 4, wiggle: [0, 300], wl: null },
  port: { wig: 0.6, links: 5, grid: 220, chords: 0, spokes: 0, wiggle: [10, 400], wl: -3.0 },
  divide: { grid: 0, wl: -2.0 }
};

function ringFn(R, wig, rnd) {
  const ks = [2, 3, 5, 7, 9], am = [0.06, 0.05, 0.025, 0.015, 0.01], ph = ks.map(function () { return rnd() * 6.283; });
  return function (t) { let s = 0; for (let i = 0; i < 5; i++) s += am[i] * wig * Math.sin(ks[i] * t + ph[i]); return R * (1 + s); };
}
function ringPts(fn, step) {
  const n = Math.ceil(6.283 * fn(0) / step), pts = [];
  for (let i = 0; i < n; i++) { const t = i / n * 6.283185, r = fn(t); pts.push({ x: Math.cos(t) * r, z: Math.sin(t) * r }); }
  return pts;
}
function wigglePath(a, b, A, lam, ph) {
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), n = Math.max(2, Math.ceil(L / 12)), nx = -dz / L, nz = dx / L, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, off = A * Math.sin(t * L / lam * 6.283 + ph) * Math.sin(Math.PI * t);
    pts.push({ x: a.x + dx * t + nx * off, z: a.z + dz * t + nz * off });
  }
  return pts;
}

const DIVIDE_DISTRICTS = [
  { id: 'coast', name: 'Tideglass Bay', x: -1550, z: -680, color: '#aee2ea' },
  { id: 'hills', name: 'Switchback Hills', x: 50, z: 50, color: '#e6f0be' },
  { id: 'basin', name: 'Ember Basin', x: 1630, z: 30, color: '#ffe0a2' }
];

function generateDivideRoads() {
  const net = new RoadNet(), F = { net: net, links: [], fo: () => 2400, fi: () => 600 };
  const p = function (xz) { return { x: xz[0], z: xz[1] }; };
  const line = function (pts, w, kind, lift) { return net.add(pts.map(p), w, kind, false, lift); };
  const bend = function (pts, w, kind, closed, lift) {
    const curve = new THREE.CatmullRomCurve3(pts.map(function (xz) { return new THREE.Vector3(xz[0], 0, xz[1]); }), closed);
    return net.add(curve.getPoints(pts.length * 70), w, kind, closed, lift);
  };
  // An asymmetric county road: shoreline junction, rolling northern ridge, a long dry-lake straight, southern return.
  F.outer = bend([[-1260,220],[-920,220],[-635,65],[-530,-270],[-735,-540],[-570,-880],
    [-240,-1040],[110,-940],[330,-1110],[740,-1170],[1160,-1120],[1560,-1080],[1900,-1010],
    [2080,-800],[2110,-290],[2090,250],[2070,680],[1880,995],[1540,1040],[1150,820],
    [800,570],[400,690],[150,970],[-215,1110],[-605,995],[-890,810],[-1120,565],[-1320,375]], 16, 'ring', true, 0.23);
  const curb = [], corners = [[-1780,-440,Math.PI],[-1260,-440,-Math.PI/2],[-1260,160,0],[-1780,160,Math.PI/2]];
  corners.forEach(function (c) {
    for (let j = 0; j <= 18; j++) { const a = c[2] + j * Math.PI / 36; curb.push({ x: c[0] + 60 * Math.cos(a), z: c[1] + 60 * Math.sin(a) }); }
  });
  F.inner = net.add(curb, 13, 'ring', true, 0.21);
  [-320,-140,40].forEach(function (z) { line([[-1840,z],[-1200,z]], 12, 'gridH', 0.25); });
  [-1680,-1520,-1360].forEach(function (x) { line([[x,-500],[x,220]], 12, 'gridV', 0.26); });
  // Endpoints coincide with control points of the loop; the route graph stays physically connected.
  F.links.push(bend([[-1200,-320],[-1060,-320],[-885,-390],[-812,-630],[-780,-785],[-570,-880]], 12, 'link', false, 0.32));
  F.links.push(bend([[-530,-270],[-300,-294],[-96,-475],[180,-480],[452,-300],[560,-32],[447,195],[333,432],[400,690]], 12, 'link', false, 0.33));
  F.links.push(bend([[1560,-1080],[1510,-880],[1510,-530],[1510,-160],[1510,225],[1510,550],[1460,710],[1150,820]], 14, 'link', false, 0.34));
  F.spawn = { x: -1600, z: 220, h: Math.PI / 2 };
  net.index(); return F;
}

function generateRoads(map) {
  if (map.theme === 'divide') return generateDivideRoads();
  const th = THEMES[map.theme], rnd = mulberry32(map.seed * 977 + 5), net = new RoadNet(), F = {};
  const fo = ringFn(map.R, th.wig, rnd), fi = ringFn(map.Rin, th.wig * 0.8, rnd);
  F.fo = fo; F.fi = fi;
  F.outer = net.add(ringPts(fo, 12), 14, 'ring', true, 0.20);
  F.inner = net.add(ringPts(fi, 12), 14, 'ring', true, 0.22);
  F.links = [];
  const nl = th.links, t0 = rnd() * 6.283;
  for (let i = 0; i < nl; i++) {
    const ti = t0 + i / nl * 6.283 + (rnd() - 0.5) * 0.25, to = ti + (rnd() - 0.5) * 0.35;
    const a = { x: Math.cos(ti) * fi(ti), z: Math.sin(ti) * fi(ti) }, b = { x: Math.cos(to) * fo(to), z: Math.sin(to) * fo(to) };
    F.links.push(net.add(wigglePath(a, b, th.wiggle[0], th.wiggle[1], rnd() * 6.283), 11, 'link', false, 0.26 + i * 0.004));
  }
  for (let i = 0; i < th.chords; i++) {
    const ta = i / th.chords * 3.1416 + rnd() * 0.4, tb = ta + 3.1416 + (rnd() - 0.5) * 0.5;
    const a = { x: Math.cos(ta) * fo(ta), z: Math.sin(ta) * fo(ta) }, b = { x: Math.cos(tb) * fo(tb), z: Math.sin(tb) * fo(tb) };
    net.add(wigglePath(a, b, th.wiggle[0] * 0.5, th.wiggle[1] * 1.5, rnd() * 6.283), 12, 'chord', false, 0.34 + i * 0.004);
  }
  for (let i = 0; i < th.spokes; i++) {
    const t = i / th.spokes * 6.283 + rnd() * 0.5, r = fi(t);
    net.add(wigglePath({ x: 0, z: 0 }, { x: Math.cos(t) * r, z: Math.sin(t) * r }, th.wiggle[0] * 0.4, 260, rnd() * 6.283), 10, 'spoke', false, 0.30 + i * 0.004);
  }
  if (th.grid) {
    const g = th.grid, cnt = Math.floor(map.Rin * 0.85 / g);
    for (let k = -cnt; k <= cnt; k++) {
      [0, 1].forEach(function (dir) {
        const line = k * g, pts = [];
        // march outwards both ways until the inner ring is reached
        const hit = function (sign) {
          let u = 0; const out = [];
          while (u < 1800) { u += 10; const x = dir ? line : sign * u, z = dir ? sign * u : line, r = Math.hypot(x, z), t = Math.atan2(z, x); out.push({ x: x, z: z }); if (r >= fi(t < 0 ? t + 6.283185 : t) - 2) break; }
          return out;
        };
        const a = hit(-1).reverse(), b = hit(1);
        if (a.length + b.length < 6) return;
        net.add(a.concat(b), 12, dir ? 'gridV' : 'gridH', false, dir ? 0.12 : 0.16);
      });
    }
  }
  net.index(); F.net = net;
  return F;
}

// Bake a periodic height field once, including the neighbours across each tile edge.
function noiseNormalMap(seed, size, fineWeight) {
  const random = mulberry32(seed), height = new Float32Array(size * size);
  const pixels = new Uint8Array(size * size * 4);
  for (const [step, weight] of [[1, fineWeight], [2, .6], [8, 1.1]]) {
    const cells = size / step;
    const grid = Float32Array.from({ length: cells * cells }, random);
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / step) * cells, next = (row + cells) % grid.length;
      const fy = (y % step) / step;
      for (let x = 0; x < size; x++) {
        const a = Math.floor(x / step), b = (a + 1) % cells, fx = (x % step) / step;
        height[y * size + x] += weight * lerp(
          lerp(grid[row + a], grid[row + b], fx),
          lerp(grid[next + a], grid[next + b], fx), fy);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const dx = height[row + (x + size - 1) % size] - height[row + (x + 1) % size];
      const dy = height[(row + height.length - size) % height.length + x] - height[(row + size) % height.length + x];
      const k = 127.5 / Math.sqrt(1 + dx * dx + dy * dy), i = (row + x) * 4;
      pixels[i] = Math.round(127.5 + dx * k);
      pixels[i + 1] = Math.round(127.5 + dy * k);
      pixels[i + 2] = Math.round(127.5 + k);
      pixels[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// Three r128 shares UVs across maps. Use the same independent coordinates for
// the normal sample and its tangent basis, leaving paint and emission intact.
function detailUV(sh, coordinates) {
  const varying = 'varying vec2 vDetailUV;\n';
  sh.vertexShader = varying + sh.vertexShader.replace('#include <project_vertex>',
    coordinates + '\n#include <project_vertex>');
  sh.fragmentShader = varying + sh.fragmentShader;
  for (const chunk of ['normalmap_pars_fragment', 'normal_fragment_maps']) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <' + chunk + '>',
      THREE.ShaderChunk[chunk].replace(/\bvUv\b/g, 'vDetailUV'));
  }
}

function roadNormals(sh) {
  // Continuous at junctions and closed loops, regardless of lane width.
  detailUV(sh, 'vDetailUV = transformed.xz / 3.0;');
}

function wallNormals(sh, glassMask) {
  // Project in local metres after the coastal alternate geometry has been selected.
  sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `
    vec3 wallP = transformed;
    #ifdef USE_INSTANCING
      wallP *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    #endif
    vec3 axis = abs(normal);
    vUv = (axis.y > .5 ? wallP.xz : (axis.x > axis.z ? wallP.zy : wallP.xy)) / 2.0;
    #include <project_vertex>`);
  if (glassMask) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `
      vec3 smoothNormal = normal;
      #include <normal_fragment_maps>
      normal = normalize(mix(normal, smoothNormal, ${glassMask}));`);
  }
}

/* ---------- road mesh ---------- */
function roadTexture(map) {
  // 256x512 asphalt: seeded grain, wear tracks, patches and cracks so the road reads as a surface, not a flat colour.
  return canvasTex(256, 512, function (c, w, h) {
    const rnd = mulberry32(map.seed * 17 + 3);
    c.fillStyle = map.road; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { c.fillStyle = 'rgba(' + (rnd() < 0.5 ? '255,255,255' : '0,0,0') + ',' + (0.02 + rnd() * 0.06).toFixed(3) + ')'; c.fillRect(rnd() * w, rnd() * h, 1, 1 + rnd() * 2); }
    for (let i = 0; i < 260; i++) { c.fillStyle = 'rgba(' + (rnd() < 0.6 ? '0,0,0' : '255,255,255') + ',' + (0.04 + rnd() * 0.06).toFixed(3) + ')'; const r = 1 + rnd() * 3; c.beginPath(); c.arc(rnd() * w, rnd() * h, r, 0, 6.283); c.fill(); }
    // tyre wear: darker, polished bands where cars drive
    [0.3, 0.7].forEach(function (x0) {
      const g = c.createLinearGradient(w * (x0 - 0.12), 0, w * (x0 + 0.12), 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.13)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(w * (x0 - 0.12), 0, w * 0.24, h);
    });
    // patched repairs and oil stains
    for (let i = 0; i < 14; i++) { c.fillStyle = 'rgba(' + (rnd() < 0.5 ? '40,40,46' : '120,118,112') + ',' + (0.12 + rnd() * 0.12).toFixed(3) + ')'; const pw = w * (0.08 + rnd() * 0.22), ph = h * (0.03 + rnd() * 0.08); c.fillRect(rnd() * (w - pw), rnd() * (h - ph), pw, ph); }
    // hairline cracks
    c.strokeStyle = 'rgba(0,0,0,0.28)'; c.lineWidth = 0.8;
    for (let i = 0; i < 12; i++) { let x = rnd() * w, y = rnd() * h; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 22; y += 6 + rnd() * 14; c.lineTo(x, y); } c.stroke(); }
    const sg = c.createLinearGradient(0, 0, w, 0); sg.addColorStop(0, 'rgba(60,55,45,0.55)'); sg.addColorStop(0.1, 'rgba(60,55,45,0)'); sg.addColorStop(0.9, 'rgba(60,55,45,0)'); sg.addColorStop(1, 'rgba(60,55,45,0.55)');
    c.fillStyle = sg; c.fillRect(0, 0, w, h);
    c.fillStyle = map.line; c.fillRect(w * 0.135, 0, w * 0.018, h); c.fillRect(w * 0.847, 0, w * 0.018, h);
    c.fillRect(w * 0.492, 0, w * 0.016, h * 0.42);
  }, null, true);
}

// A local tangent plane is exact on city streets. On hills the shader fades
// the reflection as the road departs from this plane.
function makeRoadMirror(W) {
  const camera = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(1,1,{
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    generateMipmaps: false, stencilBuffer: false, encoding: THREE.LinearEncoding
  });
  const uniforms = {
    uRainTime: W.sky.material.uniforms.uTime,
    uStreet: { value: target.texture }, uStreetVP: { value: new THREE.Matrix4() },
    uRoadPlane: { value: new THREE.Vector4() }, uMirrorGain: { value: 0 }
  };
  const point = new THREE.Vector3(), direction = new THREE.Vector3(), normal = new THREE.Vector3();
  const plane = new THREE.Plane(), viewPlane = new THREE.Plane();
  const clip = new THREE.Vector4(), corner = new THREE.Vector4();
  const lastEye = new THREE.Vector3(), lastRotation = new THREE.Quaternion();
  const size = new THREE.Vector2(), oldSky = new THREE.Vector3(), ground = {}, hidden = [];
  let elapsed = 0, lastFov = 0;
  function hide(o) { if (o && o.visible) { hidden.push(o); o.visible = false; } }
  function render(renderer, eye, focus, dt) {
    const q = W.quality;
    renderer.getDrawingBufferSize(size);
    const scale = Math.min(.65, [288,480,768][q] / Math.max(1,size.x,size.y));
    const width = Math.max(1,Math.round(size.x*scale)), height = Math.max(1,Math.round(size.y*scale));
    elapsed += dt;
    // Reproject the previous capture between refreshes. Force a new one on
    // sharp turns, camera switches, teleports and display resizes.
    if (uniforms.uMirrorGain.value && width === target.width && height === target.height &&
        elapsed < [1/20,1/30,1/60][q] - .001 && lastEye.distanceToSquared(eye.position) < 4 &&
        Math.abs(lastRotation.dot(eye.quaternion)) > .999 && Math.abs(lastFov-eye.fov) < 2) return;
    W.ground(focus.x,focus.z,ground);
    normal.set(ground.nx,ground.ny,ground.nz).normalize();
    point.set(focus.x,ground.y,focus.z);
    plane.setFromNormalAndCoplanarPoint(normal,point);
    const above = plane.distanceToPoint(eye.position);
    if (above < .08) { uniforms.uMirrorGain.value = 0; return; }
    target.setSize(width,height);
    eye.updateMatrixWorld();
    camera.position.copy(eye.position).addScaledVector(normal,-2*above);
    eye.getWorldDirection(direction).reflect(normal);
    camera.up.set(0,1,0).applyQuaternion(eye.quaternion).reflect(normal);
    camera.lookAt(point.copy(camera.position).add(direction));
    camera.updateMatrixWorld();
    camera.projectionMatrix.copy(eye.projectionMatrix);
    // Replace the near plane with the street so geometry below it is clipped.
    viewPlane.copy(plane).applyMatrix4(camera.matrixWorldInverse);
    clip.set(viewPlane.normal.x,viewPlane.normal.y,viewPlane.normal.z,viewPlane.constant);
    const m = camera.projectionMatrix.elements;
    corner.set((Math.sign(clip.x)+m[8])/m[0], (Math.sign(clip.y)+m[9])/m[5], -1, (1+m[10])/m[14]);
    clip.multiplyScalar(2/clip.dot(corner));
    m[2]=clip.x; m[6]=clip.y; m[10]=clip.z+1; m[14]=clip.w;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const previous = renderer.getRenderTarget(), tone = renderer.toneMapping;
    const shadows = renderer.shadowMap.autoUpdate;
    oldSky.copy(W.sky.position);
    try {
      // Never sample the texture currently being drawn. Skip the underground
      // terrain, cockpit, water and distant chunks that cannot contribute.
      if (W.weather) hide(W.weather.group);
      hide(W.roadMesh); hide(W.terrain); hide(W.water); hide(eye);
      const range = q === 0 ? 435 : 575;
      for (const chunk of W.chunks) {
        const dx = chunk.userData.cx-focus.x, dz = chunk.userData.cz-focus.z;
        if (dx*dx+dz*dz > range*range) hide(chunk);
      }
      // Omit distant vehicle draw calls and screen-facing multiplayer labels.
      const carRange = [62,96,145][q];
      for (const o of W.scene.children) {
        if (!o.visible || !o.userData.api || !o.userData.api.dims) continue;
        const dx = o.position.x-focus.x, dz = o.position.z-focus.z;
        if (dx*dx+dz*dz > carRange*carRange) hide(o);
        else for (const child of o.children) if (child.isSprite) hide(child);
      }
      W.sky.position.copy(camera.position);
      renderer.shadowMap.autoUpdate = false;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(target);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(W.scene,camera);
      uniforms.uStreetVP.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      uniforms.uRoadPlane.value.set(normal.x,normal.y,normal.z,plane.constant);
      uniforms.uMirrorGain.value = 1;
      lastEye.copy(eye.position); lastRotation.copy(eye.quaternion); lastFov = eye.fov; elapsed = 0;
    } finally {
      W.sky.position.copy(oldSky);
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.toneMapping = tone;
      renderer.setRenderTarget(previous);
    }
  }
  return { uniforms, render, dispose: () => target.dispose() };
}

// Two offset cell layers keep rings away from tile seams. Their gradients
// perturb the PBR normal before the same normal distorts the street reflection.
const ROAD_RAIN_GLSL = `
uniform float uRainTime;
vec2 rainRing(vec2 p, float pixel) {
  vec2 cell = floor(p);
  vec3 h = fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
  h += dot(h,h.yzx+33.33);
  vec3 seed = fract((h.xxy+h.yzz)*h.zyx);
  float age = fract(uRainTime*(.78+.62*seed.z)+seed.y);
  vec2 v = fract(p)-(.30+.40*seed.xy);
  float r = length(v);
  float width = .019 + min(pixel,.055)*.65;
  float d = (r-.26*age)/width;
  float wave = d*exp(-d*d) - .48*(d+2.1)*exp(-(d+2.1)*(d+2.1));
  return v/max(r,.001) * wave * smoothstep(0.,.12,age)
       * (1.-smoothstep(.4,1.,age)) * (1.-smoothstep(.265,.3,r));
}
`;

function wetRoadShader(sh, mirror) {
  sh.fragmentShader = ROAD_RAIN_GLSL + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    vec2 rainPos = vDetailUV*3.;
    vec2 footprint = fwidth(rainPos);
    float pixel = max(footprint.x,footprint.y);
    float crest = 0.;
    float ringFade = (1.-smoothstep(.04,.16,pixel)) * (1.-smoothstep(14.,34.,vViewPosition.z));
    if (ringFade > .001) {
      vec2 slope = rainRing(rainPos,pixel) + rainRing(rainPos+vec2(17.5,32.5),pixel);
      crest = length(slope)*ringFade;
      normal = normalize(normal + mat3(viewMatrix)*vec3(slope.x,0.,slope.y)*(.64*ringFade));
    }`);
  roadNormals(sh);
  Object.assign(sh.uniforms,mirror.uniforms);
  sh.vertexShader = `uniform mat4 uStreetVP;
    uniform vec4 uRoadPlane;
    varying vec4 vStreet;
    varying float vRoadHeight;
  ` + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    vec4 roadPoint = modelMatrix * vec4(transformed,1.);
    vRoadHeight = dot(roadPoint,uRoadPlane);
    vStreet = uStreetVP * roadPoint;`);
  sh.fragmentShader = `uniform sampler2D uStreet;
    uniform float uMirrorGain;
    varying vec4 vStreet;
    varying float vRoadHeight;
  ` + sh.fragmentShader.replace('#include <tonemapping_fragment>', `
    // Perspective projection produces the upside-down image; preserve the
    // original asphalt UVs for the painted lines and tyre wear.
    vec2 streetUV = vStreet.xy / max(vStreet.w,.001) * .5 + .5;
    vec2 edge = min(streetUV, 1.-streetUV);
    float valid = smoothstep(.0,.045,min(edge.x,edge.y)) * step(.01,vStreet.w);
    valid *= (1.-smoothstep(.12,1.25,abs(vRoadHeight))) * (1.-smoothstep(72.,150.,vViewPosition.z));
    float grazing = 1.-clamp(dot(normalize(vViewPosition),geometryNormal),0.,1.);
    float wet = .22 + .42*grazing*grazing;
    float paint = smoothstep(.13,.52,max(diffuseColor.r,diffuseColor.g));
    vec2 ripple = (normal.xy-geometryNormal.xy)*vec2(.017,.033);
    vec2 coord = clamp(streetUV+ripple,.005,.995);
    vec2 smear = vec2(0.,.0018+.003*abs(ripple.y)*75.);
    vec3 street = texture2D(uStreet,coord).rgb*.5;
    street += (texture2D(uStreet,coord+smear).rgb + texture2D(uStreet,coord-smear).rgb)*.25;
    street += crest * (vec3(.13,.19,.26) + .34*street);
    gl_FragColor.rgb = mix(gl_FragColor.rgb,street,wet * valid * (1.-.82*paint) * uMirrorGain);
    #include <tonemapping_fragment>`);
}

function buildRoadMesh(W) {
  const roads = W.net.roads, pos = [], uv = [], idx = [], wl = W.waterY, hasW = wl > -1e8;
  roads.forEach(function (r) {
    const rt = r.route, n = rt.n, m = r.closed ? n + 1 : n, base = pos.length / 3, hw = r.w / 2, sh = 1.6;
    for (let i = 0; i < m; i++) {
      const j = i % n, p = rt.p[j], tx = rt.tx[j], tz = rt.tz[j], nx = -tz, nz = tx, s = (r.closed && i === n) ? rt.len : rt.cum[j];
      const offs = [-hw - sh, -hw, hw, hw + sh], us = [0, 0.1, 0.9, 1];
      for (let c = 0; c < 4; c++) {
        const x = p.x + nx * offs[c], z = p.z + nz * offs[c];
        let y = terrH(x, z); if (hasW) y = Math.max(y, wl + 0.55);
        y += r.lift - ((c === 0 || c === 3) ? 0.1 : 0);
        pos.push(x, y, z); uv.push(us[c], s / 12);
      }
    }
    for (let i = 0; i < m - 1; i++) for (let c = 0; c < 3; c++) { const a = base + i * 4 + c, b = a + 4; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.attributes.normal; for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
  const surface = roadTexture(W.map);
  const mat = new THREE.MeshStandardMaterial({ map: surface, emissiveMap: surface, emissive: lin('#aebfdb'), emissiveIntensity: 0,
    normalMap: noiseNormalMap(1729, 256, 1), normalScale: new THREE.Vector2(.26, .26),
    roughness: 0.32, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  W.roadMirror = makeRoadMirror(W);
  mat.onBeforeCompile = function (sh) { wetRoadShader(sh,W.roadMirror); };
  const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'roads';
  return mesh;
}

/* ---------- prop kits ---------- */
// Original, modular waterfront architecture. Each column has a different solid silhouette
// but the same topology, so all three families share the same instanced draw within a chunk.
function coastalBuildingGeo() {
  // x, y, z, width, height, depth; part class (0 glazing, 1 structure, 2 rooftop plant).
  const choices = [
    [ // Glass needle: narrow full-height curtain wall, oversailing top and a blade on the east side.
      [0,.055,0,1,.11,1,1], [0,.120,0,.85,.104,.80,0], [0,.186,0,.89,.028,.86,1],
      [-.065,.545,.045,.46,.728,.60,0], [-.073,.535,.048,.028,.69,.638,1],
      [-.065,.918,.045,.53,.037,.64,1], [.055,.941,.12,.285,.028,.34,0],
      [-.275,.579,.040,.016,.798,.64,1], [.097,.973,.118,.16,.054,.21,2]
    ], [ // Stacked volumes: two shifted glass boxes, pale structural trays and a recessed glass joint.
      [0,.050,0,1,.100,1,1], [.055,.127,0,.83,.095,.81,0], [.030,.183,0,.94,.028,.89,1],
      [-.080,.333,.045,.71,.288,.76,0], [-.080,.489,.045,.83,.034,.80,1],
      [.035,.546,.045,.50,.091,.47,0], [.129,.735,-.075,.66,.294,.74,0],
      [.128,.895,-.075,.744,.034,.84,1], [.218,.933,-.131,.28,.074,.31,2]
    ], [ // Low shoreline terraces: a deep first slab and two stepped, open-to-sea upper levels.
      [0,.047,0,1,.094,1,1], [0,.134,.034,.92,.107,.93,0], [0,.205,.025,.98,.034,.95,1],
      [.025,.327,-.059,.84,.218,.77,0], [.025,.457,-.070,.925,.044,.79,1],
      [.085,.554,-.133,.65,.153,.61,0], [.083,.649,-.141,.74,.034,.67,1],
      [.155,.721,-.219,.47,.11,.44,0], [.155,.782,-.219,.48,.017,.465,1]
    ]
  ];
  const make = function (spec) {
    const parts = spec.map(function (p) {
      return cg(new THREE.BoxGeometry(1,1,1),'#ffffff',mat4(p[0],p[1],p[2],p[3],p[4],p[5]));
    });
    const tags = [];
    parts.forEach(function (p,i) { for(let k=0;k<p.g.attributes.position.count;k++) tags.push(spec[i][6]); });
    return [mergeC(parts),new THREE.Float32BufferAttribute(tags,1)];
  };
  const a = make(choices[0]), b = make(choices[1]), c = make(choices[2]), geo = a[0];
  geo.setAttribute('coastalClass',a[1]);
  geo.setAttribute('coastalAlt1',b[0].attributes.position);
  geo.setAttribute('coastalAlt2',c[0].attributes.position);
  const packed = [];
  for(let i=0;i<a[1].count;i++) packed.push(b[1].getX(i),c[1].getX(i));
  geo.setAttribute('coastalAltClass',new THREE.Float32BufferAttribute(packed,2));
  b[0].dispose(); c[0].dispose();
  return geo;
}

function marketFrontGeo() {
  const B = THREE.BoxGeometry, parts = [], glow = [], glass = [];
  const panel = function (w,h,d,x,y,z,c,light,isGlass) {
    const g = new B(w,h,d);
    for(let i=0;i<g.attributes.position.count;i++) { glow.push(light || 0); glass.push(isGlass ? 1 : 0); }
    parts.push(cg(g,c,mat4(x,y,z,1,1,1)));
  };
  panel(.94,.86,.90,0,.49,0,'#223847');
  panel(1,.065,1,0,.041,0,'#d9e4e7');
  panel(1,.11,1,0,.945,0,'#eef4f3');
  for (const side of [-1,1]) {
    // Wide modern glass bays, bright interior panels and fine steel rails.
    panel(.965,.72,.018,0,.443,side*.475,'#456b82',0,true);
    for (let i=0;i<5;i++) {
      const x = (i-2)*.188;
      panel(.174,.681,.008,x,.443,side*.487,i===2?'#80bfd1':'#a9d9da',.30,true);
      panel(.164,.13,.006,x,.280,side*.493,i%2?'#f6d399':'#c6eaf0',.83);
      panel(.008,.70,.017,x+.092,.444,side*.482,'#233c4b');
    }
    panel(.98,.025,.044,0,.790,side*.478,'#e9f5f7');
    panel(.98,.038,.045,0,.099,side*.477,'#c5d8dd');
    panel(.98,.014,.021,0,.693,side*.488,'#f3faf4',1);
  }
  const g = mergeC(parts);
  g.setAttribute('marketGlass',new THREE.Float32BufferAttribute(glass,1));
  g.setAttribute('marketGlow',new THREE.Float32BufferAttribute(glow,1));
  return g;
}

function makeKits(map) {
  const K = {}, B = THREE.BoxGeometry, C = THREE.CylinderGeometry, Co = THREE.ConeGeometry, I = THREE.IcosahedronGeometry;
  K.pine = mergeC([
    cg(new C(0.22, 0.34, 2.6, 6), '#4a3626', mat4(0, 1.3, 0, 1, 1, 1)),
    cg(new Co(2.7, 4.4, 8), '#1f4a2c', mat4(0, 4.2, 0, 1, 1, 1)), cg(new Co(2.1, 3.8, 8), '#245533', mat4(0, 6.4, 0, 1, 1, 1)), cg(new Co(1.4, 3.2, 8), '#2b6139', mat4(0, 8.6, 0, 1, 1, 1))]);
  K.oak = mergeC([cg(new C(0.28, 0.4, 3, 6), '#4d3b2a', mat4(0, 1.5, 0, 1, 1, 1)), cg(new I(2.6, 1), '#3f7a3c', mat4(0, 4.6, 0, 1, 0.9, 1)), cg(new I(1.8, 1), '#4b8a44', mat4(1.2, 3.8, 0.7, 1, 1, 1))]);
  K.blossom = mergeC([cg(new C(0.25, 0.38, 3, 6), '#4a3228', mat4(0, 1.5, 0, 1, 1, 1)), cg(new I(2.5, 1), '#f3a9c6', mat4(0, 4.6, 0, 1, 0.85, 1)), cg(new I(1.8, 1), '#f9c9da', mat4(1.4, 3.9, 0.5, 1, 1, 1)), cg(new I(1.6, 1), '#ea92b3', mat4(-1.2, 4.2, -0.8, 1, 1, 1))]);
  K.rock = mergeC([cg(new I(1, 1), '#8a8479', mat4(0, 0.4, 0, 1.2, 0.8, 1))]);
  K.cactus = mergeC([cg(new C(0.35, 0.4, 4, 7), '#4f7f46', mat4(0, 2, 0, 1, 1, 1)), cg(new C(0.22, 0.22, 1.6, 6), '#4f7f46', mat4(0.9, 2.4, 0, 1, 1, 1)), cg(new C(0.22, 0.22, 1.2, 6), '#4f7f46', mat4(0.9, 3.0, 0, 1, 0.8, 1)), cg(new C(0.22, 0.22, 1.2, 6), '#4f7f46', mat4(-0.8, 2.6, 0, 1, 1, 1))]);
  K.mesa = mergeC([cg(new C(0.85, 1, 1, 10), '#b5703f', mat4(0, 0.5, 0, 1, 1, 1)), cg(new C(0.88, 0.85, 0.12, 10), '#cc8a52', mat4(0, 1.0, 0, 1, 1, 1))]);
  K.house = mergeC([cg(new B(1, 1, 1), '#e8e2d6', mat4(0, 0.5, 0, 1, 1, 1)), cg(new Co(0.78, 0.5, 4), '#8c4a3a', mat4(0, 1.25, 0, 1, 1, 1, Math.PI / 4))]);
  K.container = mergeC([cg(new B(1, 1, 1), '#ffffff', mat4(0, 0.5, 0, 1, 1, 1))]);
  K.tank = mergeC([cg(new C(1, 1, 1, 18), '#d9dde2', mat4(0, 0.5, 0, 1, 1, 1)), cg(new C(0.96, 0.96, 0.06, 18), '#9aa1a8', mat4(0, 1.02, 0, 1, 1, 1))]);
  K.crane = mergeC([
    cg(new B(2, 52, 2), '#e0a21a', mat4(-14, 26, -9, 1, 1, 1)), cg(new B(2, 52, 2), '#e0a21a', mat4(-14, 26, 9, 1, 1, 1)), cg(new B(2, 52, 2), '#e0a21a', mat4(14, 26, -9, 1, 1, 1)), cg(new B(2, 52, 2), '#e0a21a', mat4(14, 26, 9, 1, 1, 1)),
    cg(new B(34, 3, 22), '#e0a21a', mat4(0, 52, 0, 1, 1, 1)), cg(new B(4, 4, 90), '#d28f12', mat4(0, 56, 34, 1, 1, 1)), cg(new B(30, 1.2, 1.2), '#cfd3d8', mat4(0, 20, -9, 1, 1, 1))]);
  K.turbine = mergeC([cg(new C(0.9, 1.6, 70, 8), '#eceff2', mat4(0, 35, 0, 1, 1, 1)), cg(new B(2.4, 2.4, 6), '#dfe3e8', mat4(0, 71, 0, 1, 1, 1)),
    cg(new B(1.2, 38, 0.5), '#f4f6f8', mat4(0, 90, 2.6, 1, 1, 1)), cg(new B(33, 1.2, 0.5), '#f4f6f8', mat4(-16, 66, 2.6, 1, 1, 1)), cg(new B(33, 1.2, 0.5), '#f4f6f8', mat4(16, 66, 2.6, 1, 1, 1))]);
  K.torii = mergeC([cg(new C(0.45, 0.55, 9, 8), '#c8321f', mat4(-7.2, 4.5, 0, 1, 1, 1)), cg(new C(0.45, 0.55, 9, 8), '#c8321f', mat4(7.2, 4.5, 0, 1, 1, 1)),
    cg(new B(18.5, 0.9, 1.1), '#c8321f', mat4(0, 8.8, 0, 1, 1, 1)), cg(new B(16, 0.7, 0.8), '#1d1a1a', mat4(0, 7.2, 0, 1, 1, 1)), cg(new B(20, 0.5, 1.5), '#161313', mat4(0, 9.5, 0, 1, 1, 1))]);
  K.lamp = mergeC([cg(new C(0.12, 0.18, 8.5, 6), '#3a3e46', mat4(0, 4.25, 0, 1, 1, 1)), cg(new B(0.2, 0.2, 2.2), '#3a3e46', mat4(0, 8.4, 1.0, 1, 1, 1))]);
  K.lampHead = mergeC([cg(new B(0.5, 0.16, 0.9), '#ffffff', mat4(0, 8.25, 1.9, 1, 1, 1))]);
  if (map.id === 'harbor' || map.theme === 'divide') {
    const palm=Array.from({length:7},(_,i)=>cg(new C(.17-i*.012,.18-i*.012,1.38,7),'#8d6759',mat4(.027*i*i,.67+i*1.26,0,1,1,1)));
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,bend=i%2?1:.82;
      palm.push(cg(new I(1,1),i%2?'#35a17e':'#28816a',mat4(.97+Math.sin(a)*1.45,8.75+(i%3)*.22,Math.cos(a)*1.45,.4,.18,2.0*bend,a)));
    }
    K.palm=mergeC(palm);
  }
  if (map.id === 'harbor' || map.theme === 'divide') K.coastalBuilding = coastalBuildingGeo();
  if (map.id === 'harbor') K.marketFront = marketFrontGeo();
  if (map.theme === 'divide') {
    K.divideBeacon = mergeC([
      cg(new C(3.4,5.5,4,12),'#c9c2ab',mat4(0,2,0,1,1,1)), cg(new C(1.9,3.4,22,12),'#eee0c6',mat4(0,15,0,1,1,1)),
      cg(new C(2.2,2.55,4,12),'#cd624d',mat4(0,21,0,1,1,1)), cg(new C(3.7,3.7,1.3,12),'#354a54',mat4(0,26,0,1,1,1)),
      cg(new C(2.9,2.9,3.6,12),'#72c1ca',mat4(0,28.2,0,1,1,1)), cg(new Co(4,3,12),'#d46b4d',mat4(0,31.5,0,1,1,1))
    ]);
    K.divideArray = mergeC([
      cg(new C(.45,.8,8,10),'#7d888e',mat4(0,4,0,1,1,1)), cg(new B(1.8,1,1.1),'#a0a9ac',mat4(0,7.7,0,1,1,1)),
      cg(new B(8,.36,4),'#354d6e',new THREE.Matrix4().makeRotationX(-.3).setPosition(0,8.25,0)),
      cg(new B(7.8,.40,.09),'#8fa9b8',mat4(0,8.28,0,1,1,1))
    ]);
    K.divideBarn = mergeC([
      cg(new B(14,5.3,8),'#e4d8a3',mat4(0,2.65,0,1,1,1)), cg(new Co(6,3.8,4),'#a04f3e',mat4(0,6.85,0,1.77,1,1,Math.PI/4)),
      cg(new B(3,3.6,.18),'#835849',mat4(-1.8,1.8,4.06,1,1,1)), cg(new B(1.3,1,.18),'#43655e',mat4(2.9,3.1,4.06,1,1,1))
    ]);
  }
  K.box = mergeC([cg(new B(1, 1, 1), '#ffffff', mat4(0, 0.5, 0, 1, 1, 1))]);
  return K;
}

// Horizontal structural bands and thin curtain-wall mullions, not masonry with punched windows.
// Both daylight sheen and lit interiors are part of this one opaque material; no glass passes/lights.
function coastalFacade(mat) {
  mat.roughness = 0.66; mat.metalness = 0.07;
  mat.extensions = { derivatives: true };
  mat.onBeforeCompile = function (sh) {
    sh.uniforms.uNight = NIGHT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float coastalClass; attribute vec3 coastalAlt1; attribute vec3 coastalAlt2;
        attribute vec2 coastalAltClass; varying vec3 vCFp; varying vec3 vCFn; varying vec3 vCFstyle;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 cfSize = vec3(1.);
        float cfSeed = 0.0;
        #ifdef USE_INSTANCING
          cfSize = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
          cfSeed = fract(sin(dot(instanceMatrix[3].xz,vec2(0.0171,0.0137))) * 427.37);
        #endif
        float cfFamily = floor(cfSeed * 3.);
        float cfType = coastalClass;
        if (cfFamily > 1.5) { transformed = coastalAlt2; cfType = coastalAltClass.y; }
        else if (cfFamily > .5) { transformed = coastalAlt1; cfType = coastalAltClass.x; }
        vCFp = transformed * cfSize;
        vCFn = normal;
        vCFstyle = vec3(cfSeed,cfType,cfSize.y);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCFp; varying vec3 vCFn; varying vec3 vCFstyle; uniform float uNight;
        float cfHash(vec2 p) { return fract(sin(dot(p,vec2(93.17,27.11)))*4527.71); }
        float cfLine(float x,float halfWidth,float feather) {
          return 1.-smoothstep(halfWidth,halfWidth+feather,min(x,1.-x));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cfFace = abs(vCFn);
        float cfLit = 0.;
        float cfRail = 1.;
        float cfGlazedFace = 0.;
        vec2 cfGrid = vec2(0.);
        vec3 cfTrim = mix(vec3(.62,.70,.75),clamp(diffuseColor.rgb*1.45,0.,1.),.39);
        if (vCFstyle.y < .5 && cfFace.y < .5) {
          float cfU = cfFace.x > cfFace.z ? vCFp.z : vCFp.x;
          cfGrid = vec2(cfU/(2.50+vCFstyle.x*.62), vCFp.y/(3.15+vCFstyle.x*.44));
          vec2 cfUV = fract(cfGrid);
          float cfFade = 1.-smoothstep(.095,.4,max(fwidth(cfGrid.x),fwidth(cfGrid.y)));
          float cfVertical = cfLine(cfUV.x,.018,.018);
          float cfHorizontal = cfLine(cfUV.y,.049,.032);
          cfRail = max(cfVertical,cfHorizontal)*cfFade;
          cfGlazedFace = 1.-cfRail;
          float cfElevation = clamp(vCFp.y/max(vCFstyle.z,1.),0.,1.);
          float cfReflect = .34 + .40*cfElevation + .18*cfFace.x + .08*sin(cfU*.13+vCFp.y*.095);
          vec3 cfGlass = mix(vec3(.036,.097,.145),vec3(.26,.52,.62),cfReflect);
          cfGlass = mix(cfGlass,vec3(.065,.145,.224),uNight*.64);
          vec3 cfSteel = mix(vec3(.23,.30,.37),cfTrim,.65*cfHorizontal);
          diffuseColor.rgb = mix(cfGlass,cfSteel,cfRail);
          float cfRoom = step(.40,cfHash(floor(cfGrid)+vec2(vCFstyle.x*23.,cfFace.x*51.)));
          float cfLobby = 1.-smoothstep(3.8,4.7,vCFp.y);
          cfLit = (cfRoom*.62+.23+.43*cfLobby)*cfGlazedFace*(.75+.25*cfUV.y);
        } else if (vCFstyle.y > 1.5) diffuseColor.rgb = cfTrim * .37;
        else diffuseColor.rgb = cfTrim * (cfFace.y > .5 ? .69 : .97);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += mix(vec3(.84,.55,.31),vec3(.42,.67,.80),step(.57,vRoomRay.w)) * cfLit * uNight * .68;');
    mapInteriors(sh, 'cfGlazedFace', 'cfGrid', 'vec2(.964,.902)', 'vec2(1.26,1.04)');
    glazeWindows(sh, 'cfGlazedFace');
  };
}

// Preserve instanced colours (including broken lamps) in the emissive channel.
function fixtureMat(neon) {
  const mat = new THREE.MeshStandardMaterial({ ...GLASS_PBR, toneMapped: !neon });
  mat.onBeforeCompile = function (sh) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb; diffuseColor.rgb *= .08;');
  };
  return mat;
}

// Cast the eye ray through the pane into a unit room. No room meshes, textures
// or per-window uniforms: the window cell and instance determine the decor.
const ROOM_GLSL = `
varying vec4 vRoomRay;

float roomRect(vec2 p, vec2 center, vec2 halfSize) {
  vec2 d = abs(p - center) - halfSize;
  return 1. - smoothstep(-.008, .008, max(d.x, d.y));
}

vec3 roomInterior(vec2 pane, vec2 cell, vec2 depthRatio) {
  float seed = fract(dot(cell, vec2(.75487766, .56984029)) + vRoomRay.w);
  vec2 slope = vRoomRay.xy * depthRatio / max(vRoomRay.z, .001);
  // Distance in normalized room depths to the first side, floor, ceiling or back.
  vec2 edge = mix(pane, 1. - pane, step(vec2(0.), slope));
  vec2 t = edge / max(abs(slope), vec2(.00001));
  float depth = min(1., min(t.x, t.y));
  vec2 hit = pane + slope * depth;
  vec3 plaster = mix(vec3(.94,.76,.54), vec3(.52,.72,.86), smoothstep(.24,.76,seed));
  vec3 room = plaster;
  if (depth >= 1.) {
    // Framed print and a low cabinet on the back wall.
    vec2 center = vec2(.32 + .36*seed, .62);
    room = mix(room, vec3(.09,.07,.06), roomRect(hit,center,vec2(.19,.165)));
    room = mix(room, plaster.bgr*.67, roomRect(hit,center,vec2(.169,.144)));
    if (seed > .64) {
      // Tall bookcase instead of the framed print.
      vec2 shelf = fract(hit*vec2(14.,5.));
      float books = step(.12,shelf.x)*step(.08,shelf.y)*step(shelf.y,.65+.22*fract(floor(hit.x*14.)*.71));
      vec3 spine = mix(vec3(.34,.13,.06),vec3(.15,.32,.37),fract(dot(floor(hit*vec2(14.,5.)),vec2(.37,.58))));
      room = mix(plaster, mix(vec3(.10,.065,.04),spine,books),roomRect(hit,vec2(.5,.42),vec2(.36,.4)));
    } else {
      room = mix(room, vec3(.28,.16,.09), roomRect(hit,vec2(.5,.13),vec2(.42,.13)));
    }
    room *= .68 + .32*smoothstep(.0,.24,min(hit.x,1.-hit.x));
  } else if (t.x < t.y) {
    room *= slope.x > 0. ? .62 : .78;
    room *= .68 + .32*smoothstep(0.,.32,hit.y);
    room *= 1. - .62*roomRect(vec2(depth,hit.y),vec2(.59,.57),vec2(.15,.18));
  } else if (slope.y < 0.) {
    room = vec3(.33,.22,.15) * (.8 + .2*hit.x);
    room *= 1. - .47*roomRect(vec2(hit.x,depth),vec2(.5,.56),vec2(.33,.27));
  } else {
    room = plaster*.78 + vec3(1.6)*roomRect(vec2(hit.x,depth),vec2(.5,.49),vec2(.18,.11));
  }
  vec2 lightOffset = vec2(hit.x-.5,depth-.49);
  room *= .72 + .48/(1. + 6.*dot(lightOffset,lightOffset)) - .26*depth;
  // A separate plane gives the desk and lamp parallax against the back wall.
  float deskZ = .38 + .23*seed;
  if (depth > deskZ) {
    vec2 p = pane + slope*deskZ;
    if (seed < .5) p.x = 1. - p.x;
    if (seed > .64) {
      vec3 fabric = vec3(.13,.23,.24);
      room = mix(room, fabric, roomRect(p,vec2(.5,.23),vec2(.34,.17)));
      room = mix(room, fabric*.61, roomRect(p,vec2(.5,.135),vec2(.39,.095)));
      room = mix(room, vec3(.72,.38,.15), roomRect(p,vec2(.3,.29),vec2(.077,.072)));
      return room;
    }
    float desk = roomRect(p, vec2(.58,.29), vec2(.32,.022));
    desk += roomRect(vec2(abs(p.x-.58),p.y),vec2(.27,.14),vec2(.018,.14));
    desk += roomRect(p,vec2(.74,.39),vec2(.011,.09));
    room = mix(room,vec3(.105,.071,.046),min(desk,1.));
    room += vec3(1.5,1.15,.71)*roomRect(p,vec2(.74,.49),vec2(.077,.057));
  }
  return room;
}
`;

function mapInteriors(sh, mask, grid, aperture, depthRatio) {
  // Use the actual transformed vertex, including non-uniform scale, rotation
  // and alternate coastal silhouettes. Interpolate the ray before division.
  sh.vertexShader = 'varying vec4 vRoomRay;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    mat3 roomAxes = mat3(modelViewMatrix);
    float roomSeed = 0.;
    #ifdef USE_INSTANCING
      roomAxes = roomAxes * mat3(instanceMatrix);
      roomSeed = fract(dot(instanceMatrix[3].xz, vec2(.0731,.1477)));
    #endif
    vec3 across = abs(normal.x) > .5 ? roomAxes[2] : roomAxes[0];
    vRoomRay = vec4(dot(mvPosition.xyz, normalize(across)),
                    dot(mvPosition.xyz, normalize(roomAxes[1])),
                    -dot(mvPosition.xyz, normalize(transformedNormal)), roomSeed);`);
  sh.fragmentShader = ROOM_GLSL + sh.fragmentShader
    .replace('#include <roughnessmap_fragment>', `
      vec2 roomGrid = ${grid};
      vec2 roomUV = clamp((fract(roomGrid)-.5) / ${aperture} + .5, 0., 1.);
      float roomWeight = ${mask} * (1. - smoothstep(85., 175., length(vRoomRay.xyz)));
      vec3 interior = vec3(1.);
      if (roomWeight > .001) {
        interior = roomInterior(roomUV, floor(roomGrid), ${depthRatio});
        diffuseColor.rgb = mix(diffuseColor.rgb, interior * vec3(.19,.24,.29), roomWeight*.83);
      }
      #include <roughnessmap_fragment>`)
    .replace('#include <lights_physical_fragment>', `
      totalEmissiveRadiance *= mix(vec3(1.), interior*1.48, roomWeight);
      totalEmissiveRadiance += interior * roomWeight * mix(.048,.006,uNight);
      #include <lights_physical_fragment>`);
}

// Window masks keep glass and surrounding walls in one draw call.
function glazeWindows(sh, mask) {
  wallNormals(sh, mask);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, ${GLASS_PBR.roughness.toFixed(2)}, ${mask});`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor, ${GLASS_PBR.metalness.toFixed(2)}, ${mask});`);
}

function propMat(kind, wallMap) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 });
  if (kind !== 'std') {
    m.normalMap = wallMap || noiseNormalMap(923, 128, .38);
    m.normalScale.set(.32, .32);
  }
  if (kind === 'wall') m.onBeforeCompile = function (sh) { wallNormals(sh); };
  if (kind === 'divideBarn') {
    m.onBeforeCompile = function (sh) {
      sh.uniforms.uNight = NIGHT;
      // Only the projecting pane on the front of the barn, never the door.
      sh.vertexShader = 'varying vec3 vBarn;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vBarn = vec3(uv, step(4.14,position.z)*step(2.,position.x)*step(.99,normal.z));`);
      sh.fragmentShader = 'varying vec3 vBarn; uniform float uNight;\n' + sh.fragmentShader
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(.65,.38,.17)*vBarn.z*uNight;`);
      mapInteriors(sh, 'vBarn.z', 'vBarn.xy', 'vec2(1.)', 'vec2(1.65,2.15)');
      glazeWindows(sh, 'vBarn.z');
    };
  }
  if (kind === 'coastalBuilding') coastalFacade(m);
  if (kind === 'marketFront') {
    m.roughness = .50;
    m.onBeforeCompile = function(sh) {
      sh.uniforms.uNight = NIGHT;
      sh.vertexShader = sh.vertexShader.replace('#include <common>','#include <common>\nattribute float marketGlass; attribute float marketGlow; varying vec2 vMarketPos; varying float vMarketGlass; varying float vMarketGlow;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\n vMarketPos = position.xy; vMarketGlass = marketGlass * abs(normal.z); vMarketGlow = marketGlow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>','#include <common>\n varying vec2 vMarketPos; varying float vMarketGlass; varying float vMarketGlow; uniform float uNight;')
        .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vMarketGlow * uNight * 1.28;');
      // Five storefront bays, each .188 of the local building width.
      mapInteriors(sh, 'vMarketGlass', 'vec2(vMarketPos.x/.188+.5, (vMarketPos.y-.443)/.72+.5)',
        'vec2(.926,.946)', 'vec2(1.3,.96)');
      glazeWindows(sh, 'vMarketGlass');
    };
  }
  if (kind === 'building') {
    m.roughness = 0.7; m.metalness = 0.1;
    m.onBeforeCompile = function (sh) {
      sh.uniforms.uNight = NIGHT;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN; varying float vSeed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n vBP = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vSeed = instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.291;\n#else\n vBP = position; vSeed = 0.0;\n#endif\n vBN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN; varying float vSeed; uniform float uNight; float bh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }')
        .replace('#include <color_fragment>', '#include <color_fragment>\n vec2 g = vec2(0.0); float bwin = 0.0; float blit = 0.0; vec3 ban = abs(vBN);\n if (ban.y < 0.5) { float u = ban.x > ban.z ? vBP.z : vBP.x; g = vec2(u/3.4, vBP.y/3.8); vec2 id = floor(g); vec2 f = fract(g); bwin = step(0.2,f.x)*step(f.x,0.8)*step(0.24,f.y)*step(f.y,0.76)*step(3.0, vBP.y); blit = step(.5, fract(dot(id,vec2(.381966,.618034))+vSeed)) * bwin; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15,0.21,0.29) * (0.9 + 0.2*bh(vec2(floor(vBP.y/3.8), vSeed))), bwin * 0.8); }\n diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 6.0, vBP.y)) * (0.93 + 0.14 * bh(vec2(floor(vBP.y / 3.8), vSeed + 7.0)));')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0,0.7,0.38) * blit * uNight * 1.15;');
      mapInteriors(sh, 'bwin', 'g', 'vec2(.60,.52)', 'vec2(1.5,1.55)');
      glazeWindows(sh, 'bwin');
    };
  }
  return m;
}

/* ---------- water ---------- */
function makeWater(map, y) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), new THREE.MeshStandardMaterial({ color: lin(map.theme === 'sakura' ? '#2f7f9a' : '#1d4a6a'), roughness: 0.14, metalness: 0, transparent: true, opacity: 0.88 }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.frustumCulled = false; m.renderOrder = 1; return m;
}

/* ---------- events ---------- */
function buildEvents(W) {
  const map = W.map, F = W.F, ev = [], diff = map.difficulty, rewardOf = function (len, laps) { return Math.round(len * laps / 1000 * 900 * (0.8 + 0.12 * diff) / 50) * 50; };
  const startOf = function (route, s) { const o = route.at(s); return { x: o.x, z: o.z, h: Math.atan2(o.tx, o.tz) }; };
  const mk = function (e) { const st = startOf(e.route, e.s0 || 0); e.x = st.x; e.z = st.z; e.h = st.h; e.map = map.id; e.id = map.id + ':' + e.id; ev.push(e); };
  mk({ id: 'c-in', type: 'circuit', name: map.theme === 'divide' ? 'Tideglass Street Circuit' : map.theme === 'city' ? 'Downtown Circuit' : 'Inner Ring Circuit', route: F.inner.route, laps: 2, s0: F.inner.route.len * 0.25, rivals: 5, diff: 0.55 + diff * 0.05, reward: rewardOf(F.inner.route.len, 2) });
  mk({ id: 'c-out', type: 'circuit', name: map.theme === 'divide' ? 'Pacific Divide Grand Tour' : 'Grand Loop', route: F.outer.route, laps: 1, s0: F.outer.route.len * 0.6, rivals: 5, diff: 0.62 + diff * 0.05, reward: rewardOf(F.outer.route.len, 1) });
  F.links.forEach(function (l, i) {
    const rt = l.route, nm = map.theme === 'divide' ? ['Coastal Connector','Orchard Switchback','Ember Flats'][i] : ['Ridge', 'Skyline', 'Harbor', 'Summit', 'Canyon', 'Overpass', 'Back Road', 'Crown'][i % 8];
    mk({ id: 's' + i, type: 'sprint', name: nm + ' Sprint', route: rt, s0: 24, laps: 1, rivals: 3, diff: 0.5 + i * 0.04 + diff * 0.04, reward: rewardOf(rt.len, 1) });
    const rv = rt.reversed();
    mk({ id: 'a' + i, type: 'attack', name: nm + ' Time Attack', route: rv, s0: 24, laps: 1, rivals: 0, diff: 0, reward: Math.round(rv.len / 1000 * 1100 * (0.8 + 0.12 * diff) / 50) * 50, par: [rv.len / 40, rv.len / 32, rv.len / 26] });
  });
  // speed traps: straight stretches, spread out
  const rnd = mulberry32(map.seed * 31 + 7), traps = [], cand = [W.F.outer].concat(W.net.roads.filter(function (r) { return r.kind === 'chord' || r.kind === 'link'; }));
  for (let tries = 0; tries < 400 && traps.length < 8; tries++) {
    const r = cand[Math.floor(rnd() * cand.length)], rt = r.route, i = Math.floor(rnd() * rt.n);
    let kmax = 0; for (let d = -12; d <= 12; d++) { const j = r.closed ? (i + d + rt.n) % rt.n : clamp(i + d, 0, rt.n - 1); kmax = Math.max(kmax, rt.k[j]); }
    if (kmax > (map.theme === 'divide' ? 0.0014 : 0.0012) || (!r.closed && (i < 40 || i > rt.n - 40))) continue;
    const p = rt.p[i]; if (traps.some(function (t) { return Math.hypot(t.x - p.x, t.z - p.z) < (map.theme === 'divide' ? 430 : 500); })) continue;
    traps.push({ id: map.id + ':t' + traps.length, x: p.x, z: p.z, tx: rt.tx[i], tz: rt.tz[i], need: Math.round((150 + diff * 14 + rnd() * 40) / 10) * 10, reward: Math.round((500 + diff * 160 + rnd() * 300) / 50) * 50 });
  }
  return { events: ev, traps: traps };
}

function rearLightPosition(target, dims) {
  return target.set(0, Math.max(.55,dims.belt*.85), -dims.L*.5-.24);
}

// Camera-facing slices accumulate scattering only in front of opaque surfaces.
// Shared depth testing also works with the mirrored street and paint cameras.
function makeStreetAtmosphere(W) {
  const sky = W.sky.material.uniforms;
  const uniforms = {uNight:NIGHT, uTime:sky.uTime, uAhead:sky.uAhead,
    uGround:{value:0}, uLayers:{value:1}, uSlices:{value:1}};
  function slices(count, instanced, nx=1, ny=1) {
    const geo = instanced ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
    const verts = [], indices = [];
    for (let i=0; i<count; i++) {
      for (let y=0;y<=ny;y++) for (let x=0;x<=nx;x++) {
        const j = verts.length/3;
        verts.push(2*x/nx-1,2*y/ny-1,i);
        if (x<nx && y<ny) indices.push(j,j+1,j+nx+2, j,j+nx+2,j+nx+1);
      }
    }
    geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    geo.setIndex(indices);
    return geo;
  }
  function batch(name,geo,blending,vertexShader,fragmentShader) {
    const m = new THREE.Mesh(geo,new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, fog:false, blending, uniforms, vertexShader, fragmentShader
    }));
    m.name = name;
    m.frustumCulled = false;
    W.scene.add(m);
    return m;
  }
  // Integrate a low bank of drifting mist from far to near. Increasing step
  // lengths keep the densest sampling near the car and leave the sky clear.
  // Evaluate slow-changing density on a grid instead of repeating the wind
  // and phase calculations at full display resolution on every layer.
  const cols = 40, rows = 32;
  const mist = batch('street-mist',slices(12,false,cols,rows),THREE.NormalBlending,`
    uniform float uLayers, uTime, uNight, uGround;
    uniform vec3 uAhead;
    varying vec4 vFog;
    void main(){
      float t = 1. - position.z/uLayers, prev = t-1./uLayers;
      float a = 3.+185.*prev*prev, b = 3.+185.*t*t;
      float stepSize = b-a;
      vec3 eye = vec3(position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.) * (.5*(a+b));
      vec3 ray = eye * mat3(viewMatrix);
      gl_Position = projectionMatrix * vec4(eye,1.);
      vec3 p = cameraPosition + ray;
      float h = (p.y-uGround)*.112;
      float bank = exp2(-h*h);
      vec2 wind = p.xz * .085 + uTime * vec2(.065,-.023);
      float vapor = .78 + .32*sin(wind.x+wind.y)*sin(wind.y*1.6-wind.x*.51);
      float opticalDepth = bank * vapor * stepSize * (.00042+.00165*uNight);
      float forward = max(0.,dot(normalize(ray),uAhead));
      vec3 glow = vec3(.29,.112,.033) * pow(forward,8.);
      vec3 tint = mix(vec3(.55,.65,.8), vec3(.094,.15,.27)+glow, uNight);
      vFog = vec4(tint,1.-exp(-opticalDepth));
    }`,`
    varying vec4 vFog;
    void main(){
      gl_FragColor = vFog;
      #include <tonemapping_fragment>
      #include <encodings_fragment>
    }`);
  mist.renderOrder = 1;

  // Each neon strip is a line segment surrounded by scattering air. A zero
  // half-axis denotes a streetlamp, with its origin at the actual bulb.
  const capacity = 72, geo = slices(17,true);
  for (const key of ['source','halfAxis','radiance']) {
    geo.setAttribute(key,new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3)
      .setUsage(THREE.DynamicDrawUsage));
  }
  geo.instanceCount = 0;
  const lights = batch('street-light-volumes',geo,THREE.AdditiveBlending,`
    attribute vec3 source, halfAxis, radiance;
    uniform float uSlices, uTime;
    varying vec3 vOffset, vAxis, vLight;
    varying float vThickness;
    void main(){
      bool lamp = dot(halfAxis,halfAxis)<.001;
      mat3 view = mat3(viewMatrix);
      vec3 center = lamp ? vec3(0.,-4.,0.) : vec3(0.);
      vec3 extent = lamp ? vec3(5.8) : abs(view*halfAxis)+vec3(2.6);
      float z = (2.*position.z+1.)/uSlices-1.;
      vec3 local = vec3(position.xy,z)*extent;
      vec3 eye = (viewMatrix*vec4(source+center,1.)).xyz + local;
      vOffset = center + local*view;
      vAxis = halfAxis;
      vec2 wind = (source.xz+vOffset.xz)*.085 + uTime*vec2(.065,-.023);
      vLight = radiance * (1.+.16*sin(wind.x+wind.y)*sin(wind.y*1.6-wind.x*.51));
      vThickness = 2.*extent.z/uSlices;
      gl_Position = projectionMatrix * vec4(eye,1.);
    }`,`
    varying vec3 vOffset, vAxis, vLight;
    varying float vThickness;
    void main(){
      float len2 = dot(vAxis,vAxis);
      float scatter;
      if (len2<.001) {
        float down = -vOffset.y;
        float radius = .39 + .412*max(down,0.);
        float r2 = dot(vOffset.xz,vOffset.xz);
        float cone = 1.-smoothstep(.16,1.,r2/(radius*radius));
        cone *= smoothstep(-.1,.28,down)*(1.-smoothstep(8.35,9.55,down));
        scatter = (.215+.008*max(0.,down))*cone/(1.+.59*max(0.,down));
        scatter += .36*exp2(-3.1*(r2+down*down));
      } else {
        vec3 delta = vOffset-vAxis*clamp(dot(vAxis,vOffset)/len2,-1.,1.);
        float d2 = dot(delta,delta);
        scatter = .168*exp2(-4.4*d2)+.034*exp2(-.97*d2);
      }
      gl_FragColor = vec4(vLight, min(.75,scatter*vThickness));
      #include <tonemapping_fragment>
      #include <encodings_fragment>
    }`);
  lights.renderOrder = 2;

  const sources = [], nearby = [], warm = new THREE.Color(1,.76,.39);
  function add(x,y,z,ax,ay,az,color,lamp,material) {
    sources.push({x,y,z,ax,ay,az,color,lamp,material});
  }
  function neon(x,y,z,w,h,d,color) {
    const span = Math.max(w,h,d);
    add(x,y+h*.5,z,w===span?w*.5:0,h===span?h*.5:0,d===span?d*.5:0,color);
  }
  function lampHead(x,y,z,lamp) {
    add(x,y,z,0,0,0,warm,lamp);
  }
  function gantry(mesh) {
    const p = mesh.position, a = mesh.rotation.y;
    add(p.x,p.y+7.2,p.z,11*Math.cos(a),0,-11*Math.sin(a),mesh.material.emissive,null,mesh.material);
  }
  function update(px,pz,ground) {
    const q = W.quality, night = NIGHT.value, range = [84,120,160][q];
    uniforms.uGround.value = ground;
    uniforms.uLayers.value = [6,9,12][q];
    uniforms.uSlices.value = [9,13,17][q];
    mist.geometry.setDrawRange(0,6*cols*rows*uniforms.uLayers.value);
    geo.setDrawRange(0,6*uniforms.uSlices.value);
    nearby.length = 0;
    for (const s of sources) {
      if (s.lamp && (s.lamp.broken || !night)) continue;
      const dx = px-s.x, dz = pz-s.z;
      s.distance2 = dx*dx+dz*dz;
      if (s.distance2<range*range) nearby.push(s);
    }
    const limit = [24,48,capacity][q];
    if (nearby.length>limit) nearby.sort((a,b)=>a.distance2-b.distance2);
    geo.instanceCount = Math.min(nearby.length,limit);
    lights.visible = geo.instanceCount>0;
    const a = geo.attributes;
    for (let i=0;i<geo.instanceCount;i++) {
      const s = nearby[i], c = s.color;
      const power = s.lamp ? night : (.1+.9*night)*(s.material?s.material.emissiveIntensity:1);
      const gain = power*(1-smoothstep(.48,1,s.distance2/(range*range)));
      a.source.setXYZ(i,s.x,s.y,s.z);
      a.halfAxis.setXYZ(i,s.ax,s.ay,s.az);
      a.radiance.setXYZ(i,c.r*gain,c.g*gain,c.b*gain);
    }
    a.source.needsUpdate = a.halfAxis.needsUpdate = a.radiance.needsUpdate = true;
  }
  return {mist,lights,neon,lampHead,gantry,update};
}

// Visible emission lives in the source materials. A small, fixed light budget
// supplies diffuse and specular light to nearby PBR surfaces without compiling
// a new shader every time a vehicle arrives or a storefront leaves view.
function createSpillLights(scene, atmosphere) {
  const cells = new Map(), size = 40, key = (i,j) => i*65536+j;
  const slots = [], candidates = [], tails = new WeakMap(), chosen = new Set();
  const amber = lin('#ffb360'), room = lin('#ffd29b'), cool = lin('#9cdcff');
  const red = lin('#ff1220'), market = lin('#8ceaff');
  const position = new THREE.Vector3();
  function add(kind, x, y, z, color, power, range, nx=0, nz=0, material=null, lamp=null) {
    const id = key(Math.floor(x/size), Math.floor(z/size));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push({kind,x,y,z,color,power,range,nx,nz,material,lamp});
  }
  function register(kind,x,y,z,w,h,d,angle,color,lamp) {
    if (kind === 'lampHead') {
      const hx = x+1.9*Math.sin(angle), hz = z+1.9*Math.cos(angle);
      if (atmosphere) atmosphere.lampHead(hx,y+8.25,hz,lamp);
      add('lamp',hx,y+6.7,hz,room,3.1,14,0,0,null,lamp);
      return;
    }
    if (kind === 'neon') {
      if (atmosphere) atmosphere.neon(x,y,z,w,h,d,color);
      add('sign', x, y+h*.5, z, color, w>6 || d>6 ? 3.6 : 2.1, w>6 || d>6 ? 23 : 15);
      return;
    }
    if (!['building','house','coastalBuilding','marketFront','divideBarn'].includes(kind)) return;
    const c = Math.cos(angle), s = Math.sin(angle);
    function pane(u,v,height,nx,nz,tint,power) {
      add('window',x+c*u+s*v,y+height,z-s*u+c*v,tint,power,25,c*nx+s*nz,c*nz-s*nx);
    }
    if (kind === 'divideBarn') {
      pane(2.9*w,4.2*d,3.1*h,0,1,room,1.25);
      return;
    }
    if (kind === 'marketFront') {
      for (const side of [-1,1]) pane(0,side*(d*.5+.1),h*.48,0,side,market,2.1);
      return;
    }
    // Represent each group of ground-facing windows by one spill source.
    const coastal = kind === 'coastalBuilding', seed = x*.137 + z*.291;
    if (!coastal && h < 4.72) return;
    // Use the same instance seed as vRoomRay.w for warm and cool facades.
    const facadeSeed = x*.0731 + z*.1477;
    const tint = coastal && facadeSeed-Math.floor(facadeSeed) >= .57 ? cool : room;
    for (const axis of [0,1]) {
      const span = axis ? d : w, offset = (axis ? w : d)*.5+.15;
      const count = Math.max(1, Math.ceil(span/12));
      for (let i=0; i<count; i++) {
        let u = span*((i+.5)/count-.5), height = Math.min(h*.6,4.2);
        if (!coastal) {
          // Match the first occupied row in the building shader.
          const bay = Math.floor(u/3.4);
          const lit = k => { const f = k*.381966 + .618034 + seed; return f-Math.floor(f)>=.5; };
          const k = [bay,bay-1,bay+1].find(k => Math.abs((k+.5)*3.4)<span*.5 && lit(k));
          if (k === undefined) continue;
          u = (k+.5)*3.4; height = Math.min(5.7,h-.1);
        }
        for (const side of [-1,1]) {
          if (axis) pane(side*offset,u,height,side,0,tint,1.65);
          else pane(u,side*offset,height,0,side,tint,1.65);
        }
      }
    }
  }
  function gantry(mesh) {
    if (atmosphere) atmosphere.gantry(mesh);
    add('sign',mesh.position.x,mesh.position.y+6.9,mesh.position.z,amber,2.8,23,0,0,mesh.material);
  }
  function update(p,dt,quality,night,game,remotes) {
    const limit = [3,4,6][quality] || 3;
    while (slots.length < limit) {
      const light = new THREE.PointLight(0xffffff,0,1,2);
      scene.add(light); slots.push({light,source:null});
    }
    while (slots.length > limit) scene.remove(slots.pop().light);
    candidates.length = 0;
    const cx = Math.floor(p.x/size), cz = Math.floor(p.z/size);
    for (let i=cx-1;i<=cx+1;i++) for(let j=cz-1;j<=cz+1;j++) {
      const list = cells.get(key(i,j));
      if (!list) continue;
      for (const a of list) {
        const dx = p.x-a.x, dz = p.z-a.z, d2 = dx*dx+dz*dz;
        if ((a.lamp && a.lamp.broken) || d2>35*35 || dx*a.nx+dz*a.nz < -.1) continue;
        const brightness = a.material ? a.material.emissiveIntensity :
          a.kind === 'window' || a.lamp ? night : .18+.82*night;
        a.intensity = a.power * brightness;
        if (a.intensity <= 0) continue;
        a.score = a.intensity/(30+d2);
        candidates.push(a);
      }
    }
    // Traffic clones share geometry, but each has an independent brake material.
    function tail(car) {
      if (!car || !car.mesh || !car.mesh.visible || car.active === false) return;
      const mesh = car.mesh, api = mesh.userData.api;
      const mat = car.tailMat || (api && api.tailMat);
      if (!mat || !api || !mat.emissiveIntensity) return;
      rearLightPosition(position, api.dims)
        .applyQuaternion(mesh.quaternion).add(mesh.position);
      const dx = p.x-position.x, dz = p.z-position.z, d2 = dx*dx+dz*dz;
      if (d2>30*30) return;
      let a = tails.get(mesh);
      if (!a) { a = {kind:'tail',color:red,range:9}; tails.set(mesh,a); }
      a.x = position.x; a.y = position.y; a.z = position.z;
      a.intensity = mat.emissiveIntensity * .61;
      // Give a lead car's tail lights priority over our own on low settings.
      a.score = a.intensity/(30+d2) * (car === game.player ? .27 : 1);
      candidates.push(a);
    }
    tail(game.player);
    for (const v of game.parked) if (v !== game.player) tail(v);
    game.traffic.forEach(tail); game.rivals.forEach(tail); game.chasers.forEach(tail);
    for (const id in remotes) tail(remotes[id]);
    // Reserve one slot per category, then fill spare slots by proximity.
    // Retain close scores across frames to avoid flickering between neighbours.
    for (const slot of slots) if (slot.source) slot.source.score *= 1.18;
    candidates.sort((a,b) => b.score-a.score);
    chosen.clear();
    for (const kind of ['sign','window','tail']) {
      const first = candidates.find(a => a.kind===kind);
      if (first) chosen.add(first);
    }
    for (const a of candidates) { if (chosen.size >= limit) break; chosen.add(a); }
    for (const slot of slots) if (!chosen.delete(slot.source)) slot.source = null;
    const gain = 1-Math.exp(-dt*22);
    for (const slot of slots) {
      const light = slot.light;
      if (!slot.source && chosen.size && light.intensity < .055) {
        slot.source = chosen.values().next().value;
        chosen.delete(slot.source);
      }
      const a = slot.source;
      if (a) {
        light.position.set(a.x,a.y,a.z);
        light.color.copy(a.color); light.distance = a.range;
      }
      light.intensity += ((a ? a.intensity : 0)-light.intensity)*gain;
      if (!a && light.intensity < .005) light.intensity = 0;
    }
  }
  return {register,gantry,update};
}

function trapGantry(t) {
  const items = [], ang = Math.atan2(t.tx, t.tz), cs = Math.cos(ang), sn = Math.sin(ang), w = 12;
  const at = function (lx, ly, sx, sy, sz, hex) { return cg(new THREE.BoxGeometry(1, 1, 1), hex, mat4(0, 0, 0, 1, 1, 1).premultiply(new THREE.Matrix4().makeTranslation(lx, ly, 0)).multiply(new THREE.Matrix4().makeScale(sx, sy, sz))); };
  items.push(at(-w, 3.5, 0.5, 7, 0.5, '#2b2f38'), at(w, 3.5, 0.5, 7, 0.5, '#2b2f38'), at(0, 7.2, 2 * w + 1, 1.5, 0.7, '#1b1e25'), at(0, 7.2, 2 * w - 2, 1.1, 0.8, '#ffb13b'));
  const geo = mergeC(items);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, emissive: lin('#ff9a1f'), emissiveIntensity: .8 }));
  // Only the amber display emits; the gantry legs remain dark steel.
  m.material.onBeforeCompile = function (sh) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance *= step(.55, diffuseColor.r);');
  };
  m.rotation.y = ang; m.position.set(t.x, terrH(t.x, t.z) + 0.2, t.z); return m;
}

/* ---------- minimap bake ---------- */
function bakeMap(W, S) {
  const map = W.map, ext = 3000, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const c = cv.getContext('2d'), G = W.quality === 0 ? 96 : W.quality === 1 ? 128 : 160, img = c.createImageData(G, G), P = map.pal, A = new THREE.Color(P.gA), B = new THREE.Color(P.gB), R = new THREE.Color(P.rock);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = (i / (G - 1) * 2 - 1) * ext, z = (j / (G - 1) * 2 - 1) * ext, h = terrH(x, z), hx = terrH(x + 30, z) - terrH(x - 30, z), sh = clamp(0.5 + hx * 0.012 * (TERR.A > 15 ? 0.5 : 1.5), 0.25, 0.85);
    let col; if (h < W.waterY) col = [30, 70, 100]; else { const t = clamp(h / Math.max(40, TERR.A * 1.6), 0, 1), cc = A.clone().lerp(R, t * 0.9).lerp(B, 0.2); col = [cc.r * 255, cc.g * 255, cc.b * 255]; }
    if (map.theme === 'divide' && h >= W.waterY) {
      const shore = divideShore(z), coast = 1 - smoothstep(-1080,-700,x), dry = smoothstep(540,1090,x), beach = 1 - smoothstep(shore+88,shore+142,x);
      const coastal = [lerp(167,233,beach),lerp(158,210,beach),lerp(137,167,beach)];
      const basin = [194,139,95];
      const pan = 1 - smoothstep(0.72,1.1,Math.hypot((x-1885)/213,(z+595)/207));
      const salt = [228,212,181];
      col = col.map(function (v,i) { return lerp(lerp(lerp(v,coastal[i],coast),basin[i],dry),salt[i],pan*.86); });
    }
    const k = (j * G + i) * 4, d = Math.hypot(x, z), edge = 1 - smoothstep(2600, 3000, d);
    img.data[k] = col[0] * sh * 1.25 * edge; img.data[k + 1] = col[1] * sh * 1.25 * edge; img.data[k + 2] = col[2] * sh * 1.25 * edge; img.data[k + 3] = 255;
  }
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = G; tmp.getContext('2d').putImageData(img, 0, 0);
  c.fillStyle = '#0b0e13'; c.fillRect(0, 0, S, S); c.imageSmoothingEnabled = true; c.drawImage(tmp, 0, 0, S, S);
  const k = S / (ext * 2), tx = function (v) { return (v + ext) * k; };
  W.net.roads.forEach(function (r) {
    const p = r.route.p; c.beginPath(); c.moveTo(tx(p[0].x), tx(p[0].z)); for (let i = 1; i < p.length; i++) c.lineTo(tx(p[i].x), tx(p[i].z)); if (r.closed) c.closePath();
    c.lineJoin = 'round'; c.strokeStyle = 'rgba(0,0,0,0.65)'; c.lineWidth = r.w * k * 1.9 + 1.5; c.stroke();
    c.strokeStyle = r.kind === 'ring' ? '#e9edf5' : '#b8c0cf'; c.lineWidth = r.w * k * 1.2 + 0.5; c.stroke();
  });
  if (W.districts) {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '600 13px system-ui, sans-serif';
    W.districts.forEach(function (d) { c.lineWidth = 4; c.strokeStyle = '#0e1620'; c.strokeText(d.name,tx(d.x),tx(d.z)); c.fillStyle = d.color; c.fillText(d.name,tx(d.x),tx(d.z)); });
  }
  W.mapScale = k; W.mapExt = ext; return cv;
}

/* ---------- main builder ---------- */
function buildWorld(mapIdx, quality) {
  const map = MAPS[mapIdx], th = THEMES[map.theme], q = quality == null ? 2 : quality; terrSetup(map);
  const W = { map: map, idx: mapIdx, th: th, quality: q, scene: new THREE.Scene(), chunks: [], cols: new Map(), colCell: 48, lampHeads: null, night: 0, exposure: 1, envScale: 1, time: 0, markers: [], disposables: [] };
  W.waterY = th.wl === null ? -1e9 : th.wl;
  const F = generateRoads(map); W.F = F; W.net = F.net;
  const sc = W.scene; sc.fog = new THREE.FogExp2(0xaabbcc, map.fog);
  W.sky = makeSky(); sc.add(W.sky);
  W.atmosphere = makeStreetAtmosphere(W);
  W.spill = createSpillLights(sc,W.atmosphere);
  W.hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 0.8); sc.add(W.hemi);
  W.sun = new THREE.DirectionalLight(0xffffff, 2); W.sun.castShadow = q >= 1;
  const sm = q >= 2 ? 2048 : 1024; W.sun.shadow.mapSize.set(sm, sm);
  const sh = W.sun.shadow.camera; sh.left = sh.bottom = -60; sh.right = sh.top = 60; sh.near = 10; sh.far = 500; W.sun.shadow.bias = -0.0004; W.sun.shadow.normalBias = 0.5;
  sc.add(W.sun); sc.add(W.sun.target);
  W.moon = new THREE.DirectionalLight(lin('#adc6ff'), 0.4); W.moon.position.set(-200, 300, 100); sc.add(W.moon);
  W.horizon = new THREE.DirectionalLight(lin('#ffab61'), 0);
  sc.add(W.horizon);
  W.terrain = makeTerrain(map, q); sc.add(W.terrain);
  W.roadMesh = buildRoadMesh(W); sc.add(W.roadMesh);
  if (th.wl !== null) { W.water = makeWater(map, th.wl); sc.add(W.water); }

  /* colliders */
  const addCol = function (x, z, hx, hz, circ, lamp) {
    const C = W.colCell, col = { x: x, z: z, hx: hx, hz: hz, c: !!circ };
    // Include neighboring bins for a car's collision circle approaching a lamp.
    const pad = lamp ? 1.5 : 0;
    if (lamp) col.lamp = lamp;
    const x0 = Math.floor((x - hx - pad) / C), x1 = Math.floor((x + hx + pad) / C), z0 = Math.floor((z - hz - pad) / C), z1 = Math.floor((z + hz + pad) / C);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = (i + 512) * 1024 + (j + 512); let l = W.cols.get(k); if (!l) W.cols.set(k, l = []); l.push(col); }
  };
  W.colsAt = function (x, z, out) {
    const C = W.colCell, i = Math.floor(x / C), j = Math.floor(z / C); out.length = 0;
    const l = W.cols.get((i + 512) * 1024 + (j + 512)); if (l) for (let k = 0; k < l.length; k++) if (!l[k].broken) out.push(l[k]); return out;
  };

  /* instancing store: per chunk, per kind */
  const CH = 400, store = new Map(), kits = makeKits(map), mats = {}, rndG = mulberry32(map.seed * 4421 + 3);
  let wallMap;
  const matFor = function (kind) {
    if (kind === 'house') kind = 'building';
    else if (kind !== 'building' && kind !== 'coastalBuilding' && kind !== 'marketFront' && kind !== 'divideBarn') kind = 'std';
    if (kind !== 'std' && !wallMap) wallMap = noiseNormalMap(923, 128, .38);
    return mats[kind] || (mats[kind] = propMat(kind, wallMap));
  };
  const put = function (kind, x, y, z, sx, sy, sz, ry, col, lamp) {
    W.spill.register(kind,x,y,z,sx,sy,sz,ry,col,lamp);
    const cx = Math.floor(x / CH), cz = Math.floor(z / CH), key = cx * 4096 + cz;
    let ch = store.get(key); if (!ch) store.set(key, ch = { cx: cx, cz: cz, kinds: {} });
    (ch.kinds[kind] || (ch.kinds[kind] = [])).push({ m: mat4(x, y, z, sx, sy, sz, ry), c: col, lamp: lamp });
  };
  const white = new THREE.Color(1, 1, 1), tint = function (base, v) { const k = 1 + (rndG() - 0.5) * v; return new THREE.Color(base.r * k, base.g * k, base.b * k); };
  const roadClear = function (x, z, extra) { const o = W._rq || (W._rq = {}); W.net.query(x, z, o); return o.d - (o.road ? o.road.w / 2 : 0) > extra; };
  const slopeAt = function (x, z) { const e = 3; const hx = terrH(x + e, z) - terrH(x - e, z), hz = terrH(x, z + e) - terrH(x, z - e); return Math.hypot(hx, hz) / (2 * e); };

  const scatter = function (kind, geoKey, o) {
    const rr = mulberry32(map.seed * 17 + kind.length * 131 + (o.salt || 0)), maxR = o.maxD || 3200, att = Math.round(o.att * (o.collide || q >= 2 ? 1 : q === 1 ? 0.65 : 0.4));
    const n = Math.ceil(maxR / CH);
    for (let cx = -n; cx < n; cx++) for (let cz = -n; cz < n; cz++) {
      if (Math.hypot((cx + 0.5) * CH, (cz + 0.5) * CH) > maxR + 280) continue;
      for (let a = 0; a < att; a++) {
        const x = (cx + rr()) * CH, z = (cz + rr()) * CH, d = Math.hypot(x, z); if (d < (o.minD || 0) || d > maxR) continue;
        if (o.noise && vnoise(x * o.noise[0], z * o.noise[0]) < o.noise[1] + rr() * 0.12) continue;
        const h = terrH(x, z); if (h < W.waterY + 0.8) continue;
        if (o.maxH !== undefined && h > o.maxH) continue;
        if (slopeAt(x, z) > (o.slope || 0.5)) continue;
        const s = lerp(o.s[0], o.s[1], rr()), sy = s * lerp(o.sy ? o.sy[0] : 1, o.sy ? o.sy[1] : 1, rr());
        if (!roadClear(x, z, (o.clear === undefined ? 5 : o.clear) + (o.collide || 0.5) * s)) continue;
        if (o.test && !o.test(x, z, d)) continue;
        put(geoKey, x, h - (o.sink || 0.15), z, o.sx ? s * lerp(o.sx[0], o.sx[1], rr()) : s, sy, o.sz ? s * lerp(o.sz[0], o.sz[1], rr()) : s, rr() * 6.283, tint(o.col || white, o.tintV === undefined ? 0.3 : o.tintV));
        if (o.col2) { /* unused */ }
        if (o.collide) addCol(x, z, o.collide * s, o.collide * s, true);
      }
    }
  };
  const inCity = function (x, z) { const t = Math.atan2(z, x); return Math.hypot(x, z) < F.fi(t < 0 ? t + 6.283185 : t) + 40; };
  const ringIn = function (t) { return F.fi(t < 0 ? t + 6.283185 : t); };

  const sandy = map.theme === 'desert', theme = map.theme;
  if (theme === 'alpine') {
    scatter('pine', 'pine', { att: 640, noise: [0.0035, 0.38], s: [0.9, 2.0], sy: [0.9, 1.4], collide: 0.45, clear: 6, slope: 0.62, maxH: 62, minD: 80, salt: 1 });
    scatter('rock', 'rock', { att: 60, s: [1.5, 6], sy: [0.7, 1.5], col: new THREE.Color(0.5, 0.5, 0.55), clear: 7, slope: 1.2, sink: 0.4, collide: 0.8, salt: 2 });
    scatter('house', 'house', { att: 1, s: [6, 8], sy: [0.8, 1.1], collide: 0.55, clear: 14, minD: 120, maxD: 1900, slope: 0.12, salt: 3, tintV: 0.5 });
  } else if (theme === 'divide') {
    const zone = function (id) { return function (x) { return divideZone(x) === id; }; };
    scatter('divide-oak', 'oak', { att: 37, s: [1.4,2.4], noise: [0.004,0.37], maxD: 2630, collide: 0.7, clear: 9, test: zone('hills') });
    scatter('divide-pine', 'pine', { att: 20, s: [1.2,2.1], noise: [0.0032,0.41], maxD: 2650, collide: 0.6, clear: 9, test: zone('hills') });
    scatter('divide-granite', 'rock', { att: 7, s: [2.5,8], maxD: 2700, collide: 0.95, clear: 10, slope: 0.7, test: zone('hills') });
    scatter('divide-scrub', 'cactus', { att: 27, s: [0.7,1.7], noise: [0.006,0.36], maxD: 2650, collide: 0.6, clear: 10, test: zone('basin') });
    scatter('divide-boulders', 'rock', { att: 12, s: [2.3,9], maxD: 2740, collide: 0.9, clear: 12, col: lin('#f3a472'), slope: 0.7, test: function (x,z) { return divideZone(x) === 'basin' && Math.hypot((x-1885)/213,(z+595)/207)>1.05; } });
    scatter('divide-mesas', 'mesa', { att: 2, s: [27,63], sy: [0.6,1.3], maxD: 2740, minD: 1750, collide: 1, clear: 24, col: lin('#ffc89c'), test: zone('basin') });
    const putLand = function (kind, x, z, sx, sy, sz, ry, col, hx, hz) {
      put(kind, x, terrH(x,z) - 0.25, z, sx, sy, sz, ry, col);
      if (hx) addCol(x,z,hx,hz,false);
    };
    const hotels = ['#b0c4cf','#93c6ce','#e6e7df','#b9d3d7','#f0ede3','#8dABB9'];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const cx = -1760 + i * 160, cz = -410 + j * 180;
      if (i === 1 && j === 2) {
        // Town square, with a plaza, palms and a low fountain surrounded by clear streets.
        putLand('box',cx,cz,124,0.7,140,0,lin('#acaba1'));
        putLand('tank',cx,cz,8,1.2,8,0,lin('#7abec5'),8,8);
        [[-29,-41],[29,-41],[-29,41],[29,41]].forEach(function (a) { putLand('palm',cx+a[0],cz+a[1],1.4,1.4,1.4,0,white,0.6,0.6); });
        continue;
      }
      putLand('box',cx,cz,140,0.65,159,0,lin('#c9bdac'));
      for (let n = 0; n < 4; n++) {
        const x = cx + (n % 2 ? 35 : -35), z = cz + (n < 2 ? -40 : 40), w = 27 + rndG() * 28, d = 28 + rndG() * 29;
        const h = 12 + rndG() * (i < 2 ? 25 : 52);
        putLand('coastalBuilding',x,z,w,h,d,0,lin(hotels[(i*3+j+n) % hotels.length]),w*.54,d*.55);
      }
    }
    // A continuous waterfront promenade, Tideglass lighthouse and wooden jetty.
    for (let z = -475; z <= 205; z += 33) {
      const x = -1880 + 4 * Math.cos(z * 0.011);
      putLand('palm',x,z,1.4,1.4,1.4,z*.17,white,0.65,0.65);
      putLand('box',x-16,z,15,0.55,34,0,lin('#cfc5b1'));
    }
    putLand('divideBeacon',-1935,-295,1.35,1.35,1.35,0,white,7,7);
    const pierZ = -365;
    for (let x = -2170; x < -1960; x += 24) {
      put('box',x,W.waterY+2,pierZ,25,1,9,0,lin('#a37655'));
      put('box',x,W.waterY-4,pierZ-3,0.65,7,0.65,0,lin('#755749'));
      put('box',x,W.waterY-4,pierZ+3,0.65,7,0.65,0,lin('#755749'));
    }
    // A terraced orchard at the foothills, plus a utility-scale solar field in the dry basin.
    for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) {
      const x = -270 + i * 24, z = 390 + j * 26;
      if (roadClear(x,z,15)) putLand('oak',x,z,1.15,1.05,1.15,0,white,0.52,0.52);
    }
    [[-298,483],[-281,502],[287,-644]].forEach(function (p) { if (roadClear(p[0],p[1],13)) putLand('divideBarn',p[0],p[1],1.2,1.2,1.2,0,white,8.5,5); });
    for (let i = 0; i < 8; i++) for (let j = 0; j < 15; j++) {
      const x = 1690 + i * 29, z = -289 + j * 25;
      putLand('divideArray',x,z,2,1,2,-0.12,white,1,1);
    }
    [1600,1680,1770].forEach(function (x, i) { putLand('turbine',x,470+i*48,0.86,0.86,0.86,0.4,white,1.6,1.6); });
    W.districts = DIVIDE_DISTRICTS;
  } else if (theme === 'sakura') {
    scatter('blossom', 'blossom', { att: 320, noise: [0.004, 0.42], s: [0.9, 1.7], collide: 0.45, clear: 6, slope: 0.5, minD: 300, salt: 1, tintV: 0.2 });
    scatter('oak', 'oak', { att: 280, noise: [0.0045, 0.35], s: [0.9, 1.8], collide: 0.5, clear: 6, slope: 0.55, salt: 2, tintV: 0.35 });
    scatter('rock', 'rock', { att: 20, s: [1.2, 4], sy: [0.6, 1.2], col: new THREE.Color(0.55, 0.52, 0.5), clear: 7, slope: 1, sink: 0.3, collide: 0.8, salt: 3 });
    scatter('house', 'house', { att: 14, s: [7, 10], sy: [0.7, 1.0], collide: 0.55, clear: 14, maxD: 330, slope: 0.1, salt: 4, tintV: 0.5, sink: 0.1 });
  } else if (theme === 'desert') {
    scatter('rock', 'rock', { att: 55, s: [1.5, 8], sy: [0.6, 1.4], col: new THREE.Color(0.8, 0.55, 0.4), clear: 8, slope: 1, sink: 0.4, collide: 0.85, salt: 1 });
    scatter('cactus', 'cactus', { att: 120, noise: [0.006, 0.45], s: [0.9, 2.2], collide: 0.5, clear: 6, salt: 2, tintV: 0.3 });
    scatter('mesa', 'mesa', { att: 3, s: [30, 75], sy: [0.5, 1.3], col: new THREE.Color(1, 0.85, 0.7), minD: 1300, maxD: 3000, clear: 70, slope: 0.4, collide: 0.8, sink: 2, salt: 3 });
  } else if (theme === 'salt') {
    scatter('rock', 'rock', { att: 9, s: [2, 9], sy: [0.6, 1.2], col: new THREE.Color(0.8, 0.75, 0.7), clear: 12, slope: 1, sink: 0.5, collide: 0.85, salt: 1 });
    scatter('turbine', 'turbine', { att: 1, s: [0.9, 1.1], minD: 1100, maxD: 2600, clear: 60, slope: 0.3, sink: 0.2, collide: 1.4, salt: 2, tintV: 0.05 });
  } else if (theme === 'city') {
    scatter('oak', 'oak', { att: 140, noise: [0.005, 0.4], s: [0.8, 1.5], collide: 0.5, clear: 6, minD: 300, salt: 1 });
    scatter('house', 'house', { att: 60, s: [8, 13], sy: [0.7, 1.3], collide: 0.55, clear: 14, minD: 740, maxD: 1500, slope: 0.1, salt: 2, tintV: 0.5, sink: 0.05, test: function (x, z) { return !inCity(x, z); } });
    scatter('pine', 'pine', { att: 80, noise: [0.004, 0.4], s: [0.8, 1.3], collide: 0.45, clear: 6, minD: 1500, salt: 3 });
  } else if (theme === 'port') {
    scatter('oak', 'oak', { att: 40, noise: [0.005, 0.5], s: [0.7, 1.2], collide: 0.5, clear: 6, minD: 800, salt: 1 });
    scatter('rock', 'rock', { att: 30, s: [1.5, 6], sy: [0.6, 1.2], col: new THREE.Color(0.5, 0.5, 0.52), clear: 8, slope: 1, sink: 0.4, collide: 0.8, minD: 1000, salt: 2 });
    scatter('tank', 'tank', { att: 2, s: [14, 22], sy: [0.8, 1.6], collide: 0.5, clear: 24, minD: 1500, maxD: 2000, slope: 0.1, sink: 0.1, salt: 3, tintV: 0.2 });
    scatter('crane', 'crane', { att: 1, s: [1, 1.2], minD: 800, maxD: 1500, clear: 40, slope: 0.1, sink: 0.1, salt: 4, tintV: 0.2 });
  }
  scatter('tree', 'oak', { att: 0, s: [1, 1] });

  /* city buildings */
  if (theme === 'city') {
    const g = th.grid, cnt = Math.floor(map.Rin * 0.85 / g), rb = mulberry32(map.seed * 555 + 9), pal = ['#dce6e8', '#8eabbc', '#b6c3cc', '#8a9fb6', '#c6c7c7', '#add4ce', '#8497b2'].map(function (h) { return lin(h); });
    for (let i = -cnt - 1; i <= cnt; i++) for (let j = -cnt - 1; j <= cnt; j++) {
      const cx = (i + 0.5) * g, cz = (j + 0.5) * g, rr = Math.hypot(cx, cz), t = Math.atan2(cz, cx);
      if (Math.hypot(Math.abs(cx) + g / 2, Math.abs(cz) + g / 2) > ringIn(t) - 6) continue;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        if (rb() < 0.08) continue;
        const lw = g / 2 - 9, lx = cx + (a - 0.5) * (g / 2), lz = cz + (b - 0.5) * (g / 2), w = lw * (0.78 + rb() * 0.2), dd = lw * (0.78 + rb() * 0.2);
        const hh = 14 + rb() * 22 + 95 * Math.exp(-Math.pow(rr / 300, 2)) * (0.3 + rb() * 0.9) + (rb() < 0.15 ? 40 : 0);
        const iColor = Math.floor(rb() * pal.length);
        put(map.id === 'harbor' ? 'coastalBuilding' : 'building', lx, z0(lx, lz), lz, w, hh, dd, 0, pal[iColor]);
        addCol(lx, lz, w / 2, dd / 2, false);
      }
    }
    function z0() { return 0; }
    // Night Market: a deliberately composed first street, not random countryside.
    if (map.id === 'harbor') {
      const mint=lin('#43e7cf'),coral=lin('#ff557f'),teal=lin('#26556b'),pearl=lin('#eef4f3'),slate=lin('#a9c6d8'),navy=lin('#293247');
      const rnd=mulberry32(map.seed*151+45);
      for(let i=0;i<14;i++){
        const x=34+i*38;
        for(const side of [-1,1]){
          const z=side*(11.3+rnd()*1.1);
          if (!roadClear(x,z,.6)) continue;
          const y=terrH(x,z)+.04;
          put('palm',x,y,z,.85, .83+rnd()*.22,.85,rnd()*6.28,white);
          put('box',x,y,z,2.2,.34,2.2,Math.PI/4,i%2?teal:navy);
          addCol(x,z,.3,.3,true);
        }
      }
      for(const side of [-1,1]) {
        const z=side*7.35;
        for(let i=0;i<17;i++){
          const x=21+i*28;
          if(!roadClear(x,z,.05))continue;
          const y=terrH(x,z)+.04;
          put('neon',x,y,z,4.3,.085,.24,0,i%3?mint:coral);
        }
      }
      // Flat steel canopies and slim LED signs over glass-fronted pavilions.
      for(const side of [-1,1]) for(let i=0;i<4;i++){
        const x=34+43*i,z=side*16,y=terrH(x,z),a=(i+side)%2?mint:coral;
        put('marketFront',x,y,z,12,4.2,3.5,0,i%2?pearl:slate);
        put('box',x,y+3.45,z-side*.8,13.5,.19,5,0,slate);
        put('neon',x,y+3.51,z-side*3.02,11.9,.12,.16,0,a);
        put('neon',x,y+2.88,z-side*1.78,8.7,.085,.09,0,a);
        addCol(x,z,6,1.8,false);
      }
      // An overhead landmark frames the avenue and leaves the road fully drivable.
      const ax=45, ay=terrH(ax,0)+.15;
      for(const z of [-7,7]) {
        put('box',ax,ay,z,1.15,8.6,1,0,teal);
        put('neon',ax-.6,ay+.6,z,.09,7.75,.29,0,z>0?mint:coral);
        addCol(ax,z,.55,.55,false);
      }
      put('box',ax,ay+7.32,0,1.8,1.27,15.25,0,navy);
      put('neon',ax-.94,ay+7.58,0,.15,.19,14.5,0,mint);
      put('neon',ax+.94,ay+8.12,0,.15,.15,14.5,0,coral);
      W.marketLandmark={x:ax,z:0};
    }
  }
  /* port yards */
  if (theme === 'port') {
    const g = th.grid, cnt = Math.floor(map.Rin * 0.85 / g), rb = mulberry32(map.seed * 321 + 4), cols = ['#c0392b', '#2e6fb5', '#e0a21a', '#2f9a62', '#8e5ab0', '#d9d9d9', '#e0703a', '#3b4a5c'].map(function (h) { return lin(h); });
    for (let i = -cnt - 1; i <= cnt; i++) for (let j = -cnt - 1; j <= cnt; j++) {
      const cx = (i + 0.5) * g, cz = (j + 0.5) * g, t = Math.atan2(cz, cx);
      if (Math.hypot(Math.abs(cx) + g / 2, Math.abs(cz) + g / 2) > ringIn(t) - 6) continue;
      const kind = rb();
      if (kind < 0.2) { // warehouse
        const w = g * 0.6, d = g * 0.5; put('building', cx, 0, cz, w, 11 + rb() * 5, d, 0, lin('#8d96a2')); addCol(cx, cz, w / 2, d / 2, false); continue;
      }
      const half = g / 2 - 10;
      for (let rx = -half + 6; rx < half - 6; rx += 15) for (let rz = -half + 3; rz < half - 3; rz += 4.2) {
        if (rb() < 0.34) continue;
        const lv = rb() < 0.6 ? 1 : (rb() < 0.6 ? 2 : 3), col = cols[Math.floor(rb() * cols.length)];
        for (let L = 0; L < lv; L++) put('container', cx + rx, L * 2.7, cz + rz, 12, 2.6, 2.4, 0, col);
        addCol(cx + rx, cz + rz, 6, 1.2, false);
      }
    }
  }

  /* torii gates over roads (sakura) */
  if (theme === 'sakura') {
    const rb = mulberry32(map.seed + 99), cand = W.net.roads.filter(function (r) { return r.kind === 'link' || r.kind === 'spoke'; });
    for (let i = 0; i < 7; i++) {
      const r = cand[i % cand.length], rt = r.route, k = 8 + Math.floor(rb() * (rt.n - 16)), p = rt.p[k];
      put('torii', p.x, terrH(p.x, p.z) + 0.2, p.z, 1, 1, 1, Math.atan2(rt.tx[k], rt.tz[k]) + Math.PI / 2 * 0, white);
      // pillars sit at the road edges, drive through
      W.markers.push({ torii: true });
    }
  }

  /* street lamps */
  if (theme === 'city' || theme === 'port' || theme === 'divide') {
    W.net.roads.forEach(function (r) {
      if (r.kind !== 'gridH' && r.kind !== 'gridV' && r.kind !== 'ring') return;
      const rt = r.route; let s = 20, side = 1;
      while (s < rt.len) {
        const o = rt.at(s), px = o.x + -o.tz * side * (r.w / 2 + 2.6), pz = o.z + o.tx * side * (r.w / 2 + 2.6);
        if ((theme !== 'divide' || divideZone(px) === 'coast') && roadClear(px, pz, 0.6)) {
          const ry = Math.atan2(o.tz * side, -o.tx * side); // arm points toward the lane
          const lamp = { y: terrH(px, pz) + 0.05, ry: ry };
          addCol(px, pz, 0.3, 0.3, true, lamp);
          put('lamp', px, lamp.y, pz, 1, 1, 1, ry, white, lamp);
          put('lampHead', px, lamp.y, pz, 1, 1, 1, ry, white, lamp);
        }
        s += 48; side = -side;
      }
    });
  }

  /* realize instanced meshes per chunk */
  store.forEach(function (ch) {
    const grp = new THREE.Group(); grp.userData.cx = (ch.cx + 0.5) * CH; grp.userData.cz = (ch.cz + 0.5) * CH;
    Object.keys(ch.kinds).forEach(function (kind) {
      const list = ch.kinds[kind], geoKey = kind === 'building' ? 'box' : kind, g = kits[geoKey] || kits.box;
      const mat = kind === 'neon' ? (W.neonMat || (W.neonMat = fixtureMat(true))) : kind === 'lampHead' ? (W.lampMat || (W.lampMat = fixtureMat(false))) : matFor(kind);
      const im = new THREE.InstancedMesh(g, mat, list.length); im.frustumCulled = false;
      list.forEach(function (it, i) {
        im.setMatrixAt(i, it.m); im.setColorAt(i, it.c);
        if (it.lamp) it.lamp[kind] = { mesh: im, index: i };
      });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      grp.add(im);
    });
    grp.visible = false; W.chunks.push(grp); sc.add(grp);
  });
  W.kits = kits; W.propMats = mats;
  W.envMats = [W.terrain.material, W.roadMesh.material].concat(W.water ? [W.water.material] : [], Object.keys(mats).map(function (k) { return mats[k]; }));

  // Reuse the upright instances: only lamps currently falling need matrix updates.
  const fallingLamps = [], lampAxis = new THREE.Vector3(), lampPos = new THREE.Vector3(),
    lampTilt = new THREE.Quaternion(), lampYaw = new THREE.Quaternion(), lampMatrix = new THREE.Matrix4(),
    lampUp = new THREE.Vector3(0, 1, 0), lampScale = new THREE.Vector3(1, 1, 1), lampDark = new THREE.Color(0x333333);
  W.knockLamp = function (col, dx, dz, impact) {
    if (!col.lamp || col.broken) return false;
    const lamp = col.lamp;
    col.broken = lamp.broken = true;
    lamp.x = col.x; lamp.z = col.z; lamp.dx = dx; lamp.dz = dz; lamp.t = 0;
    lamp.duration = clamp(1.12 - impact * 0.019, 0.56, 0.97);
    const endRise = terrH(lamp.x + dx * 7.5, lamp.z + dz * 7.5) - lamp.y;
    lamp.angle = Math.acos(clamp((endRise + 0.22) / 8.4, -0.1, 0.38));
    lamp.lampHead.mesh.setColorAt(lamp.lampHead.index, lampDark);
    lamp.lampHead.mesh.instanceColor.needsUpdate = true;
    fallingLamps.push(lamp);
    return true;
  };
  function updateLamps(dt) {
    for (let i = fallingLamps.length - 1; i >= 0; i--) {
      const lamp = fallingLamps[i], t = Math.min(1, (lamp.t += dt) / lamp.duration);
      const fall = t * t * (3 - 2 * t) + Math.sin(Math.PI * t * 2) * t * t * 0.035;
      lampAxis.set(lamp.dz, 0, -lamp.dx);
      lampTilt.setFromAxisAngle(lampAxis, lamp.angle * fall);
      lampYaw.setFromAxisAngle(lampUp, lamp.ry);
      lampPos.set(lamp.x, lamp.y + 0.10 * t, lamp.z);
      lampMatrix.compose(lampPos, lampTilt.multiply(lampYaw), lampScale);
      for (const slot of [lamp.lamp, lamp.lampHead]) {
        slot.mesh.setMatrixAt(slot.index, lampMatrix);
        slot.mesh.instanceMatrix.needsUpdate = true;
      }
      if (t === 1) fallingLamps.splice(i, 1);
    }
  }

  /* events and markers */
  const E = buildEvents(W); W.events = E.events; W.traps = E.traps;
  W.traps.forEach(function (t) { t.mesh = trapGantry(t); sc.add(t.mesh); W.spill.gantry(t.mesh); });
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { uCol: { value: new THREE.Color(1, 0.7, 0.2) }, uT: { value: 0 }, uCam: { value: new THREE.Vector3() } },
    vertexShader: 'varying float vY; varying vec3 vW; void main(){ vY = position.y; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uCol; uniform float uT; uniform vec3 uCam; varying float vY; varying vec3 vW; void main(){ float a = (1.0 - vY/70.0) * (0.4 + 0.2*sin(vY*0.25 - uT*3.0)); a *= smoothstep(30.0, 90.0, distance(vW, uCam)); gl_FragColor = vec4(uCol * a, a); }'
  });
  W.beamMat = beamMat;
  const beamGeo = new THREE.CylinderGeometry(2.4, 2.4, 70, 16, 1, true); beamGeo.translate(0, 35, 0);
  W.events.forEach(function (e) {
    const m = new THREE.Mesh(beamGeo, beamMat); m.position.set(e.x, terrH(e.x, e.z), e.z); m.visible = false; m.frustumCulled = false; sc.add(m); e.marker = m;
  });
  W.beamGeo = beamGeo;

  /* spawn */
  if (F.spawn) W.spawn = F.spawn;
  else if (th.grid) { W.spawn = { x: 0, z: 0, h: Math.PI / 2 }; }
  else { const rt = F.inner.route, o = rt.at(0); W.spawn = { x: o.x, z: o.z, h: Math.atan2(o.tx, o.tz) }; }
  W.mapCanvas = bakeMap(W, 640);

  /* queries */
  const rq = {}, nrm = { x: 0, y: 1, z: 0 };
  W.onRoad = function (x, z) { W.net.query(x, z, rq); return rq.road && rq.d < rq.road.w / 2 + 1.0 ? rq.road : null; };
  W.ground = function (x, z, out, skipNormal) {
    let y = terrH(x, z); W.net.query(x, z, rq); let surf = 1, lift = 0;
    if (rq.road) {
      const hw = rq.road.w / 2;
      if (rq.d < hw + 1.6) { if (W.waterY > -1e8) y = Math.max(y, W.waterY + 0.55); lift = rq.road.lift * (1 - smoothstep(hw, hw + 1.6, rq.d)); if (rq.d < hw + 0.4) surf = 0; }
    }
    out.y = y + lift; out.surf = surf; out.road = surf === 0 ? rq.road : null; if (!skipNormal) { terrNormal(x, z, nrm); out.nx = nrm.x; out.ny = nrm.y; out.nz = nrm.z; } out.water = y < W.waterY - 0.2 && surf !== 0; return out;
  };
  W.heightAt = function (x, z) { const o = W._ho || (W._ho = {}); return W.ground(x, z, o, true).y; };

  /* per-frame */
  let vt = 0;
  W.update = function (px, pz, dt, camPos, heading) {
    W.time += dt; updateLamps(dt); W.terrain.userData.update(px, pz);
    if (camPos) W.sky.position.copy(camPos);
    const sky = W.sky.material.uniforms;
    sky.uTime.value = W.time;
    if (Number.isFinite(heading)) {
      sky.uAhead.value.set(Math.sin(heading), 0, Math.cos(heading));
      W.horizon.position.copy(sky.uAhead.value);
      W.horizon.position.y = .21;
    }
    const groundY = W.heightAt(px, pz);
    W.atmosphere.update(px,pz,groundY);
    W.sun.position.set(px + W.sunDir.x * 250, groundY + W.sunDir.y * 250, pz + W.sunDir.z * 250); W.sun.target.position.set(px, 0, pz); W.sun.target.updateMatrixWorld();
    if (W.water) W.water.position.set(px, W.waterY, pz);
    beamMat.uniforms.uT.value = W.time; if (camPos) beamMat.uniforms.uCam.value.copy(camPos);
    if (W.neonMat) W.neonMat.color.setScalar(0.55 + 1.65 * NIGHT.value);
    if (W.lampMat) W.lampMat.color.setRGB(1, 0.85, 0.5).multiplyScalar(0.08 + 3.2 * NIGHT.value);
    vt -= dt; if (vt <= 0) {
      const tier = W.quality; vt = 0.25; const vd = (tier >= 2 ? 1250 : tier === 1 ? 1000 : 750) + 280;
      for (let i = 0; i < W.chunks.length; i++) { const g = W.chunks[i]; g.visible = Math.hypot(g.userData.cx - px, g.userData.cz - pz) < vd; }
      W.events.forEach(function (e) { e.marker.visible = Math.hypot(e.x - px, e.z - pz) < 1600; });
    }
  };
  W.dispose = function () {
    W.roadMirror.dispose();
    W.roadMesh.material.normalMap.dispose();
    if (wallMap) wallMap.dispose();
    disposeTree(sc); W.terrain.userData.dispose(); Object.keys(mats).forEach(function (k) { mats[k].dispose(); });
    if (W.mapCanvas) W.mapCanvas = null;
  };
  W.sunDir = new THREE.Vector3(0.5, 0.8, 0.3).normalize();
  return W;
}
