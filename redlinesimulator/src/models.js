'use strict';
/* ============================================================
   MODELS: sculpted procedural cars + drivers (Three.js r128)
   Car forward = +Z, left = +X, up = +Y.
   Bodies are lofted cross-sections (smooth surfaces), merged per
   material so a car costs ~25 draw calls.
   ============================================================ */

const SHAPES = {
  hatch:    { L: 3.95, W: 1.74, g: 0.15, R: 0.31, wb: 2.45, top: [[-1.98,.74],[-1.88,.94],[-1.3,.97],[.4,.93],[1.2,.84],[1.8,.72],[1.98,.58]], gh: { zf0: .62, zf1: .05, zr1: -1.4, zr0: -1.9, roof: 1.46, belt: .95 } },
  sedan:    { L: 4.75, W: 1.84, g: 0.15, R: 0.33, wb: 2.78, top: [[-2.38,.80],[-2.25,.97],[-1.4,.98],[.7,.93],[1.45,.86],[2.1,.76],[2.38,.62]], gh: { zf0: .72, zf1: .18, zr1: -.85, zr0: -1.3, roof: 1.43, belt: .95 } },
  coupe:    { L: 4.6,  W: 1.87, g: 0.13, R: 0.34, wb: 2.7,  top: [[-2.3,.78],[-2.18,.94],[-1.4,.96],[.5,.92],[1.4,.82],[2.0,.70],[2.3,.56]], gh: { zf0: .55, zf1: -.1, zr1: -.78, zr0: -1.4, roof: 1.31, belt: .93 } },
  wedge:    { L: 4.55, W: 1.98, g: 0.11, R: 0.35, wb: 2.7,  top: [[-2.28,.76],[-2.1,.90],[-1.0,.94],[.35,.90],[1.2,.74],[1.95,.56],[2.28,.44]], gh: { zf0: .42, zf1: -.28, zr1: -.8, zr0: -1.5, roof: 1.14, belt: .88 } },
  roadster: { L: 4.25, W: 1.82, g: 0.13, R: 0.33, wb: 2.55, top: [[-2.12,.74],[-2.0,.90],[-1.0,.93],[.45,.9],[1.3,.8],[1.9,.68],[2.12,.56]], gh: { zf0: .45, zf1: .12, zr1: .1, zr0: .06, roof: 1.08, belt: .92 }, open: true },
  wagon:    { L: 4.9,  W: 1.84, g: 0.15, R: 0.33, wb: 2.85, top: [[-2.45,.82],[-2.3,.98],[-1.2,1.0],[.8,.95],[1.5,.88],[2.2,.77],[2.45,.62]], gh: { zf0: .85, zf1: .3, zr1: -1.8, zr0: -2.3, roof: 1.5, belt: .97 } },
  suv:      { L: 4.7,  W: 1.96, g: 0.24, R: 0.40, wb: 2.8,  top: [[-2.35,.98],[-2.25,1.18],[-1.5,1.2],[.9,1.12],[1.6,1.05],[2.2,.98],[2.35,.82]], gh: { zf0: .9, zf1: .45, zr1: -1.9, zr0: -2.25, roof: 1.78, belt: 1.18 } },
  truck:    { L: 5.3,  W: 2.0,  g: 0.26, R: 0.42, wb: 3.2,  top: [[-2.65,1.0],[-2.5,1.12],[-1.0,1.12],[.55,1.14],[1.9,1.05],[2.5,.98],[2.65,.82]], gh: { zf0: 1.15, zf1: .7, zr1: -.4, zr0: -.55, roof: 1.86, belt: 1.15 }, truck: true }
};

/* ------------------------- helpers ------------------------- */
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function T(x, y, z, rx, ry, rz, sx, sy, sz) {
  _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e); _p.set(x || 0, y || 0, z || 0);
  _s.set(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}
const PRIM = {};
function prim(k) {
  if (!PRIM[k]) {
    PRIM.box = new THREE.BoxGeometry(1, 1, 1); PRIM.sph = new THREE.SphereGeometry(1, 14, 10); PRIM.cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
    PRIM.cylLo = new THREE.CylinderGeometry(1, 1, 1, 8); PRIM.cir = new THREE.CircleGeometry(1, 18);
  }
  return PRIM[k];
}
// shared primitives are cloned into the bag so merging may dispose its inputs
class Bag {
  constructor() { this.m = {}; }
  add(k, g, mx, own) { (this.m[k] = this.m[k] || []).push({ g: g, m: mx || new THREE.Matrix4(), dispose: !!own }); }
  prim(k, pk, mx) { this.add(k, prim(pk), mx, false); }
  mesh(k, mat, shadow) {
    const a = this.m[k]; if (!a || !a.length) return null;
    const me = new THREE.Mesh(mergeGeos(a), mat); me.castShadow = shadow !== false; return me;
  }
}

function interp(pts, z) {
  const n = pts.length; if (z <= pts[0][0]) return pts[0][1]; if (z >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0; while (z > pts[i + 1][0]) i++;
  return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (z - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
}
function smoothArr(a, passes) {
  for (let k = 0; k < passes; k++) { const b = a.slice(); for (let i = 1; i < a.length - 1; i++) a[i] = (b[i - 1] + 2 * b[i] + b[i + 1]) / 4; }
}

const ARRIVAL_SHAPES = {
  fastback:{L:4.83,W:1.98,g:.14,R:.36,wb:2.92,top:[[-2.415,.79],[-2.24,.96],[-1.4,1.00],[.6,.91],[1.4,.82],[2.18,.72],[2.415,.59]],gh:{zf0:.91,zf1:.17,zr1:-.47,zr0:-2.12,roof:1.42,belt:.93}},
  track:{L:4.65,W:2.03,g:.11,R:.355,wb:2.75,top:[[-2.325,.66],[-2.19,.85],[-1.38,.94],[.41,.86],[1.31,.69],[2.12,.53],[2.325,.44]],gh:{zf0:.66,zf1:-.08,zr1:-1.02,zr0:-1.82,roof:1.23,belt:.87}},
  street:{L:4.10,W:1.85,g:.16,R:.34,wb:2.53,top:[[-2.05,.70],[-1.88,.93],[-1.15,1.00],[.52,.95],[1.25,.84],[1.87,.72],[2.05,.56]],gh:{zf0:.72,zf1:.15,zr1:-1.47,zr0:-1.94,roof:1.5,belt:.97}},
  clubsport:{L:4.64,W:1.96,g:.105,R:.365,wb:2.55,flare:.058,section:4.0,
    top:[[-2.32,.69],[-2.19,.80],[-1.77,.86],[-1.31,.89],[-.35,.87],[.72,.84],[1.31,.83],[1.69,.81],[1.96,.76],[2.19,.65],[2.32,.59]],
    gh:{zf0:.89,zf1:.11,zr1:-.69,zr0:-1.91,roof:1.27,belt:.86}},
  tidal:{L:4.82,W:2.10,g:.092,R:.355,wb:2.78,flare:.080,section:4.55,
    top:[[-2.41,.63],[-2.26,.75],[-1.63,.86],[-1.08,.86],[-.42,.82],[.49,.78],[.87,.77],[1.25,.75],[1.63,.71],[1.98,.63],[2.24,.55],[2.41,.49]],
    gh:{zf0:.97,zf1:.17,zr1:-.79,zr0:-1.77,roof:1.16,belt:.80}},
  outrider:{L:4.89,W:2.02,g:.30,R:.435,wb:2.98,flare:.065,section:5.1,
    top:[[-2.445,1.04],[-2.32,1.22],[-1.6,1.28],[.18,1.27],[.88,1.21],[1.5,1.14],[2.25,1.09],[2.445,.93]],
    gh:{zf0:1.02,zf1:.68,zr1:-1.84,zr0:-2.21,roof:1.85,belt:1.19}},
  imperial:{L:5.50,W:1.98,g:.18,R:.355,wb:3.15,flare:.026,section:7.5,
    top:[[-2.75,.80],[-2.59,.88],[-1.67,.91],[-.70,.98],[.58,.99],[1.59,.95],[2.49,.93],[2.75,.88]],
    gh:{zf0:.66,zf1:.17,zr1:-1.13,zr0:-1.62,roof:1.49,belt:.975}},
  corsaire:{L:4.59,W:1.99,g:.105,R:.34,wb:2.53,flare:.052,section:4.65,
    top:[[-2.295,.75],[-2.07,.81],[-1.37,.85],[-.29,.81],[.52,.746],[1.24,.64],[1.76,.56],[2.15,.50],[2.295,.46]],
    gh:{zf0:.94,zf1:.02,zr1:-.73,zr0:-1.64,roof:1.16,belt:.805}},
  bayside:{L:4.43,W:1.82,g:.16,R:.325,wb:2.56,flare:.024,section:5.7,open:true,
    top:[[-2.215,.79],[-2.01,.83],[-1.35,.86],[-.20,.901],[.76,.89],[1.32,.82],[2.02,.75],[2.215,.68]],
    gh:{zf0:.83,zf1:.30,zr1:-.93,zr0:-1.25,roof:1.285,belt:.88}}
};
/* per-car silhouette: base shape plus a deterministic variation so no two cars match */
function carShape(car) {
  const S = ARRIVAL_SHAPES[car.edition] || SHAPES[car.body], r = mulberry32(car.id * 7919 + 13);
  const kL = 1 + (r() - 0.5) * 0.1, kW = 1 + (r() - 0.5) * 0.05, kH = 1 + (r() - 0.5) * 0.07;
  const wide = (car.cls === 'Hyper' || car.cls === 'Super') ? 0.05 : (car.cls === 'Muscle' ? 0.03 : 0);
  const low = car.cls === 'Hyper' ? 0.94 : (car.cls === 'Super' ? 0.96 : 1), k = kH * low;
  const sy = function (y) { return S.g + (y - S.g) * k; }, sz = function (z) { return z * kL; };
  return {
    L: S.L * kL, W: S.W * kW + wide, g: S.g, R: S.R, wb: S.wb * kL, open: !!S.open, truck: !!S.truck, body: car.body,
    top: S.top.map(function (p) { return [sz(p[0]), sy(p[1])]; }),
    gh: { zf0: sz(S.gh.zf0), zf1: sz(S.gh.zf1), zr1: sz(S.gh.zr1), zr0: sz(S.gh.zr0), roof: sy(S.gh.roof), belt: sy(S.gh.belt) },
    flare: S.flare || (wide > 0 ? .05 : .015), section: S.section || 3, edition:car.edition, rnd: r
  };
}

/* ------------------------- body loft ------------------------- */
const RING = 30;
function ringPoint(a, hw, yMid, hh, n, tumble) {
  const c = Math.cos(a), s = Math.sin(a);
  const fx = Math.sign(c) * Math.pow(Math.abs(c), 2 / n), fy = Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
  let x = hw * fx; if (fy > 0) x *= 1 - tumble * fy;
  return [x, yMid + hh * fy];
}
function loftGeometry(N, getRing) {
  const pos = new Float32Array(N * RING * 3), uv = new Float32Array(N * RING * 2), idx = [];
  for (let i = 0; i < N; i++) {
    const pts = getRing(i);
    for (let j = 0; j < RING; j++) {
      const o = (i * RING + j);
      pos[o * 3] = pts[j][0]; pos[o * 3 + 1] = pts[j][1]; pos[o * 3 + 2] = pts[j][2];
      uv[o * 2] = i / (N - 1); uv[o * 2 + 1] = j / RING;
    }
  }
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < RING; j++) {
    const a = i * RING + j, b = i * RING + (j + 1) % RING, c = (i + 1) * RING + j, d = (i + 1) * RING + (j + 1) % RING;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function modernBody(sh) { return sh.edition==='clubsport'||sh.edition==='tidal'; }
function sunsetBody(sh) { return sh.edition==='imperial'||sh.edition==='corsaire'||sh.edition==='bayside'; }

/* Continuous body skin for the two performance cars. The arches are cut into the
   side of the shell instead of shrinking the whole nose/fender into the tires. */
function buildModernShell(sh, bag, geo) {
  const L=sh.L, wide=sh.edition==='tidal', sunset=sunsetBody(sh), n=Math.ceil(L/.059), zs=Array.from({length:n+1},(_,i)=>L*(i/n-.5));
  const samples=zs.map(z=>interp(sh.top,z)); smoothArr(samples,3);
  const crown=zs.map((z,i)=>[z,samples[i]]);
  const hwAt=z=>{
    const axle = a=>Math.exp(-Math.pow((z-a)/.50,2));
    const taper=smoothstep(.34*L,.5*L,Math.abs(z));
    return sh.W*(.5-(sunset?(sh.edition==='corsaire'?.105:.036):.083)*taper) + sh.flare*(axle(sh.wb*.5)+axle(-sh.wb*.5));
  };
  const yBotAt=z=>sh.g+.049+.055*smoothstep(L*.34,L*.50,Math.abs(z));
  const yTopAt=z=>interp(crown,z);
  const shoulder=(x,z)=>{
    const u=Math.min(1,Math.abs(x)/hwAt(z)), concentration=Math.pow(u,2.5)*Math.pow(1-u,1.25)*12;
    if(sunset)return 0;
    const nearby=Math.exp(-Math.pow((z-sh.wb*.5)/.64,2))+(wide?.75:.48)*Math.exp(-Math.pow((z+sh.wb*.5)/.62,2));
    return (wide?.105:.077)*concentration*nearby;
  };
  const surface=(x,z)=>{
    const halfW=hwAt(z), u=clamp(Math.abs(x)/halfW,0,.9997);
    const d=(yTopAt(z)-yBotAt(z))*.5;
    return yBotAt(z)+d*(1+Math.pow(1-Math.pow(u,sh.section),1/sh.section))+shoulder(x,z);
  };
  const g=loftGeometry(zs.length,i=>{
    const z=zs[i], hw=hwAt(z), yb=yBotAt(z), yt=yTopAt(z), out=[];
    for(let j=0;j<RING;j++){
      const a=Math.PI/2+j/RING*Math.PI*2, v=ringPoint(a,hw,(yt+yb)*.5,(yt-yb)*.5,sh.section,0);
      let y=v[1]; if(Math.sin(a)>0)y+=shoulder(v[0],z)*Math.sin(a);
      // Give the front face sweep without a spike or an exposed slab.
      const delta=(sunset?(sh.edition==='corsaire'?.123:.041):.105)* smoothstep(L*.39,L*.5,z) * Math.pow(Math.abs(v[0])/hw,1.7);
      out.push([v[0],y,z-delta]);
    }
    return out;
  });
  const p=g.attributes.position, normals=g.attributes.normal, uv=g.attributes.uv;
  const old=g.index.array, out=[], norm=[], tex=[];
  const signed=(x,y,z)=>{
    const dz=Math.abs(Math.abs(z)-sh.wb/2);
    const wheel=Math.max(hwAt(z)*.65-Math.abs(x),Math.hypot(dz,(y-sh.R)*.97)-sh.R*(sunset?1.097:1.089));
    // The convertible is an actual open tub with a dropped floor, not
    // a roofless model that still has bodywork spanning the passenger area.
    if(sh.edition==='bayside'){
      const open=Math.max(Math.abs(x)-sh.W*.336,z-sh.gh.zf0+.16,sh.gh.zr0+.085-z,.52-y);
      return Math.min(wheel,open);
    }
    return wheel;
  };
  const sample=i=>[p.getX(i),p.getY(i),p.getZ(i),normals.getX(i),normals.getY(i),normals.getZ(i),uv.getX(i),uv.getY(i)];
  const signs=new Float32Array(p.count);
  for(let i=0;i<p.count;i++)signs[i]=signed(p.getX(i),p.getY(i),p.getZ(i));
  const end=(a,b,inside)=>{
    let t0=0,t1=1;
    for(let k=0;k<9;k++){
      const t=(t0+t1)*.5,x=lerp(a[0],b[0],t),y=lerp(a[1],b[1],t),z=lerp(a[2],b[2],t);
      if((signed(x,y,z)>=0)===inside)t0=t; else t1=t;
    }
    const t=(t0+t1)*.5;return a.map((v,i)=>lerp(v,b[i],t));
  };
  const push=v=>{
    out.push(v[0],v[1],v[2]);
    const h=Math.hypot(v[3],v[4],v[5])||1;norm.push(v[3]/h,v[4]/h,v[5]/h);
    tex.push(v[6],v[7]);
  };
  for(let i=0;i<old.length;i+=3){
    const face=[old[i],old[i+1],old[i+2]], poly=[];
    for(let j=0;j<3;j++){
      const a=face[j],b=face[(j+1)%3], ai=signs[a]>=0,bi=signs[b]>=0;
      if(ai)poly.push(sample(a));
      if(ai!==bi)poly.push(end(sample(a),sample(b),ai));
    }
    for(let j=1;j<poly.length-1;j++){push(poly[0]);push(poly[j]);push(poly[j+1]);}
  }
  // Smooth skins on the body; firm terminal normals behind the fascia.
  for(let j=1;j<RING-1;j++){
    const cap=(a,b,c,forward)=>{
      for(const id of [a,b,c]){const v=sample(id);v[3]=0;v[4]=0;v[5]=forward;push(v);}
    };
    cap(0,j+1,j,-1);const o=n*RING;cap(o,o+j,o+j+1,1);
  }
  const shell=new THREE.BufferGeometry();
  shell.setAttribute('position',new THREE.Float32BufferAttribute(out,3));
  shell.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));
  shell.setAttribute('uv',new THREE.Float32BufferAttribute(tex,2));
  g.dispose();geo.paintGeo=shell;bag.add('paint',shell,new THREE.Matrix4(),true);
  return {yTopAt,hwAt,yBotAt,surface};
}

function buildBodyLoft(sh, bag, geo) {
  if(modernBody(sh)||sunsetBody(sh))return buildModernShell(sh,bag,geo);
  const L = sh.L, zs = [], step = 0.1, n = Math.ceil(L / step);
  for (let i = 0; i <= n; i++) zs.push(-L / 2 + L * i / n);
  const yTopA = zs.map(function (z) { return interp(sh.top, z); }); smoothArr(yTopA, 6);
  const yTopAt = function (z) { return interp(zs.map(function (q, i) { return [q, yTopA[i]]; }), z); };
  const endR = function (z) { const e = 0.2, d = Math.abs(z) - (L / 2 - e); return d <= 0 ? 1 : Math.pow(Math.max(0, 1 - Math.pow(d / e, 3)), 1 / 3); };
  const hwAt = function (z) {
    const t = clamp((Math.abs(z) - 0.25 * L) / (0.25 * L), 0, 1);
    let hw = sh.W / 2 * (1 - 0.1 * t * t);
    const zw = [sh.wb / 2, -sh.wb / 2];
    zw.forEach(function (c) { hw += sh.flare * Math.exp(-Math.pow((z - c) / 0.55, 2)); });
    return hw;
  };
  const yBotAt = function (z) { return sh.g + 0.06 + 0.24 * Math.pow(smoothstep(0.3 * L, 0.5 * L, Math.abs(z)), 1.3); };
  const wheelsZ = [sh.wb / 2, -sh.wb / 2];
  const g = loftGeometry(zs.length, function (i) {
    const z = zs[i], e = endR(z), yb = yBotAt(z), yt = yTopA[i];
    const hh = Math.max(0.03, (yt - yb) / 2 * e), yMid = (yt + yb) / 2, hw = hwAt(z) * e;
    const out = [];
    for (let j = 0; j < RING; j++) {
      const a = Math.PI / 2 + j / RING * Math.PI * 2;
      const p = ringPoint(a, hw, yMid, hh, sh.section, sh.edition==='outrider'?.035:.08);
      let x = p[0], y = p[1];
      // wheel arches: dent the lower flank around each wheel so the tire sits in a well
      for (let w = 0; w < 2; w++) {
        const dz = z - wheelsZ[w], dy = y - sh.R, d = Math.sqrt(dz * dz + dy * dy), rr = sh.R * 1.18;
        if (d < rr && Math.abs(x) > hw * 0.35) { const f = Math.pow(1 - d / rr, 0.55); x -= Math.sign(x) * 0.34 * f; }
      }
      out.push([x, y, z]);
    }
    return out;
  });
  geo.paintGeo = g;
  bag.add('paint', g, new THREE.Matrix4(), true);
  return { yTopAt: yTopAt, hwAt: hwAt, yBotAt: yBotAt };
}

function buildGreenhouse(sh, bag, fn) {
  const gh = sh.gh, zr0 = gh.zr0, zf0 = gh.zf0, belt = gh.belt;
  const zs = [], n = Math.max(6, Math.ceil((zf0 - zr0) / 0.08));
  for (let i = 0; i <= n; i++) zs.push(zr0 + (zf0 - zr0) * i / n);
  const roofAt = function (z) {
    if (z >= gh.zf1) { const t = (z - gh.zf1) / Math.max(0.01, zf0 - gh.zf1); return gh.roof - (gh.roof - belt) * Math.pow(t, 1.35); }
    if (z <= gh.zr1) { const t = (gh.zr1 - z) / Math.max(0.01, gh.zr1 - zr0); return gh.roof - (gh.roof - belt) * Math.pow(t, 1.5); }
    const t = (z - gh.zr1) / Math.max(0.01, gh.zf1 - gh.zr1); return gh.roof + 0.025 * Math.sin(t * Math.PI);
  };
  const g = loftGeometry(zs.length, function (i) {
    const z = zs[i], top = roofAt(z), bot = belt - 0.04, hh = Math.max(0.005, (top - bot) / 2), yMid = (top + bot) / 2;
    const hw = fn.hwAt(z) * (sh.edition==='outrider'?.92:.87);
    const out = [];
    for (let j = 0; j < RING; j++) {
      const a = Math.PI / 2 + j / RING * Math.PI * 2, p = ringPoint(a, hw, yMid, hh, sh.edition==='outrider'?5.3:3.4, sh.edition==='outrider'?.095:.3);
      const tt = clamp((p[1] - bot) / (top - bot), 0, 1); // tumblehome: the glass leans inwards towards the roof
      out.push([p[0] * (1 - (sh.edition==='outrider'?.12:.3) * tt), p[1], z]);
    }
    return out;
  });
  // split faces into roof (paint), pillars (trim), glass by orientation and position
  const pos = g.attributes.position, nor = g.attributes.normal;
  const roof = [], glass = [], trim = [];
  const zB = (gh.zf1 + gh.zr1) / 2, Ns = zs.length;
  for (let i = 0; i < Ns - 1; i++) for (let j = 0; j < RING; j++) {
    const a = i * RING + j, b = i * RING + (j + 1) % RING, c = (i + 1) * RING + j, d = (i + 1) * RING + (j + 1) % RING;
    const cz = (zs[i] + zs[i + 1]) / 2;
    const ny = (nor.getY(a) + nor.getY(b) + nor.getY(c) + nor.getY(d)) / 4;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c) + pos.getY(d)) / 4;
    if (sh.open && cz < gh.zf1 - 0.01) continue;
    if (cy < belt - 0.02 && ny < 0.3) continue;
    let tgt;
    if (ny > 0.45 && cz <= gh.zf1 + 0.001 && cz >= gh.zr1 - 0.001 && !sh.open) tgt = roof;
    else if (Math.abs(ny) < 0.55 && (Math.abs(cz - zB) < 0.05 || cz > zf0 - 0.1 || cz < zr0 + 0.08)) tgt = trim;
    else tgt = glass;
    tgt.push(a, b, c, b, d, c);
  }
  const part = function (key, arr) {
    if (!arr.length) return;
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', pos); gg.setAttribute('normal', nor); gg.setAttribute('uv', g.attributes.uv);
    gg.setIndex(arr); bag.add(key, gg, new THREE.Matrix4(), false);
  };
  part('paint', roof); part('glass', glass); part('trim', trim);
  return { roofAt: roofAt };
}

/* ------------------------- wheels ------------------------- */
function tireGeo(R, w, seg) {
  const pts = [[.62, -.5], [.8, -.5], [.965, -.42], [1, -.2], [1, .2], [.965, .42], [.8, .5], [.62, .5]].map(function (p) { return new THREE.Vector2(R * p[0], w * p[1]); });
  const g = new THREE.LatheGeometry(pts, seg || 24); g.rotateZ(Math.PI / 2); return g;
}
function buildWheelParts(style, R, w, low, caliperHex, allTerrain) {
  const bag = new Bag();
  bag.add('rubber', tireGeo(R, w, low ? 14 : 28), null, true);
  if (allTerrain && !low) for (let i = 0; i < 20; i++) {
    const a=i/20*Math.PI*2;
    for(const lane of [-1,1])bag.prim('rubber','box',new THREE.Matrix4().makeRotationX(a+lane*.024).multiply(T(lane*w*.218,R-.004,0,0,lane*.36,0,w*.31,.036,.064)));
  }
  const fx = w * 0.34, rimR = R * (allTerrain ? .54 : .62);
  bag.prim('dark', 'cyl', T(w * 0.2, 0, 0, 0, 0, Math.PI / 2, rimR * 0.97, 0.03, rimR * 0.97));
  bag.add('rim', new THREE.TorusGeometry(rimR * 0.97, 0.022, 6, low ? 12 : 26), T(fx, 0, 0, 0, Math.PI / 2, 0), true);
  if (low) { bag.prim('rim', 'cyl', T(fx, 0, 0, 0, 0, Math.PI / 2, rimR * 0.8, 0.02, rimR * 0.8)); return bag; }
  bag.prim('rim', 'cyl', T(fx + 0.01, 0, 0, 0, 0, Math.PI / 2, R * 0.15, 0.04, R * 0.15));
  const sp = function (n, wid, twist, off) {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + (off || 0), len = rimR * 0.9;
      bag.prim('rim', 'box', new THREE.Matrix4().makeRotationX(a).multiply(T(fx, len / 2 + R * 0.05, 0, 0, twist || 0, 0, 0.03, len, wid)));
    }
  };
  const s = style % 5;
  if (s === 0) sp(5, 0.1);
  else if (s === 1) { sp(16, 0.028); bag.add('rim', new THREE.TorusGeometry(rimR * 0.55, 0.018, 6, 24), T(fx - 0.005, 0, 0, 0, Math.PI / 2, 0), true); }
  else if (s === 2) sp(11, 0.12, 0.6);
  else if (s === 3) bag.prim('rim', 'cyl', T(fx, 0, 0, 0, 0, Math.PI / 2, rimR * 0.9, 0.035, rimR * 0.9));
  else { sp(5, 0.05, 0, -0.1); sp(5, 0.05, 0, 0.1); }
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; bag.prim('chrome', 'cylLo', T(fx + 0.025, Math.cos(a) * R * 0.1, Math.sin(a) * R * 0.1, 0, 0, Math.PI / 2, 0.012, 0.02, 0.012)); }
  bag.prim('disc', 'cyl', T(w * 0.1, 0, 0, 0, 0, Math.PI / 2, R * 0.5, 0.022, R * 0.5));
  bag.prim('caliper', 'box', T(w * 0.1, R * 0.34, R * 0.1, 0, 0, 0, 0.07, R * 0.2, R * 0.34));
  return bag;
}

/* ------------------------- materials ------------------------- */
const CarMats = new Set();
function regMat(m) { CarMats.add(m); return m; }
// The base pigment keeps its original roughness. Beads bend only the outer
// dielectric coat, leaving metallic flakes and diffuse paint undisturbed.
const coatStreet = { value: null }, coatStrength = { value: 0 };

function wetPaintShader(sh) {
  sh.uniforms.uCoatStreet = coatStreet;
  sh.uniforms.uCoatStrength = coatStrength;
  sh.vertexShader = 'varying vec3 vPanel; varying vec3 vPanelN;\n' + sh.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vPanel = position * vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));
      vPanelN = normal;`);
  sh.fragmentShader = `
    varying vec3 vPanel;
    varying vec3 vPanelN;
    uniform samplerCube uCoatStreet;
    uniform float uCoatStrength;

    // Jittered spherical caps: xy is the local slope, z the coverage.
    vec3 coatDrops(vec2 p, float pixel) {
      vec2 id = floor(p);
      vec3 h = fract(id.xyx * vec3(.1031,.11369,.13787));
      h += dot(h,h.yzx+19.19);
      vec3 seed = fract((h.xxy+h.yzz)*h.zyx);
      float radius = .075 + .20*seed.z*seed.z;
      vec2 delta = fract(p) - (.30 + .40*seed.xy);
      float r = length(delta);
      float aa = max(.008,pixel*.48);
      float mask = (1.-smoothstep(radius-aa,radius+aa,r)) * smoothstep(.035,.31,seed.z);
      return vec3(delta/max(radius,r) * mask, mask);
    }
  ` + sh.fragmentShader
    .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
      #ifdef CLEARCOAT
        // Project on the dominant panel plane, including UV-less lofted cars.
        vec3 nPanel = abs(normalize(vPanelN));
        vec2 beadUV = (nPanel.y > max(nPanel.x,nPanel.z) ? vPanel.xz :
          (nPanel.x > nPanel.z ? vPanel.zy : vPanel.xy)) * 24.;
        vec2 uvX = dFdx(beadUV), uvY = dFdy(beadUV);
        vec3 dpX = -dFdx(vViewPosition), dpY = -dFdy(vViewPosition);
        float pixel = max(length(uvX),length(uvY));
        float visible = (1.-smoothstep(.20,.64,pixel)) * (1.-smoothstep(10.,23.,vViewPosition.z));
        float bead = 0.;
        if (visible > .001) {
          vec3 cap = coatDrops(beadUV,pixel);
          if (pixel < .2) {
            vec3 small = coatDrops(beadUV*2.67+7.3,pixel*2.67);
            cap += small*(1.-cap.z)*(1.-smoothstep(.06,.20,pixel));
          }
          cap *= visible * (.61+.39*nPanel.y);
          vec3 qx = cross(dpY,geometryNormal), qy = cross(geometryNormal,dpX);
          vec3 t = qx*uvX.x + qy*uvY.x;
          vec3 b = qx*uvX.y + qy*uvY.y;
          float norm = inversesqrt(max(1.e-12,max(dot(t,t),dot(b,b))));
          clearcoatNormal = normalize(geometryNormal + (t*cap.x+b*cap.y)*norm*1.32);
          bead = cap.z;
        }
      #endif`)
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined(CLEARCOAT) && defined(RE_IndirectSpecular)
        // Keep Three's antialiasing floor for direct GGX highlights, but
        // sample the unfiltered street for sharp reflections on smooth paint.
        vec3 ray = reflect(-geometry.viewDir,geometry.clearcoatNormal);
        vec3 worldRay = inverseTransformDirection(ray,viewMatrix);
        float nearby = 1.-smoothstep(9.,32.,length(vViewPosition));
        float local = uCoatStrength*nearby;
        if (local > .001) {
          vec3 street = textureCube(uCoatStreet,worldRay).rgb;
          clearcoatRadiance = mix(clearcoatRadiance, street*1.65, local*.85);
        }
        clearcoatRadiance *= 1.38 + bead*.9;
      #endif`);
}

function secondaryPaintHex(hex) {
  return '#' + new THREE.Color(hex).multiplyScalar(.55).getHexString();
}

function carPaint(hex, fin) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: lin(hex), metalness: fin.metal, roughness: PAINT_ROUGHNESS,
    clearcoat: fin.clear, clearcoatRoughness: 0, envMapIntensity: 0.9
  });
  mat.onBeforeCompile = wetPaintShader;
  return regMat(mat);
}

function carGlass(prof) {
  return regMat(new THREE.MeshPhysicalMaterial({
    ...GLASS_PBR, color: lin('#06090d'), transparent: true,
    opacity: 0.3 + TINTS[prof.tint][1] * 0.68, envMapIntensity: 1.6
  }));
}
function makeCarMats(prof) {
  const M = {};
  M.paint = carPaint(prof.customPaint || PAINTS[prof.paint][1], FINISHES[prof.finish]);
  M.glass = carGlass(prof);
  M.trim = regMat(new THREE.MeshStandardMaterial({ color: lin('#0c0d10'), roughness: 0.5, metalness: 0.3 }));
  M.chrome = regMat(new THREE.MeshStandardMaterial({ color: lin('#e4e7ec'), roughness: 0.12, metalness: 1.0, envMapIntensity: 1.4 }));
  M.rubber = regMat(new THREE.MeshStandardMaterial({ color: lin('#0b0b0d'), roughness: 0.9, metalness: 0 }));
  M.rim = regMat(new THREE.MeshStandardMaterial({ color: lin(WHEEL_COLORS[prof.wheelColor][1]), roughness: 0.22, metalness: 0.92, envMapIntensity: 1.3 }));
  M.dark = regMat(new THREE.MeshStandardMaterial({ color: lin('#121317'), roughness: 0.7, metalness: 0.4 }));
  M.disc = regMat(new THREE.MeshStandardMaterial({ color: lin('#8a8e96'), roughness: 0.4, metalness: 0.9 }));
  const brakeStage = prof.perf ? prof.perf.brakes : 0;
  M.caliper = regMat(new THREE.MeshStandardMaterial({ color: lin(['#2a2d33', '#d9202b', '#ffb020', '#27d3ff'][brakeStage]), roughness: PAINT_ROUGHNESS, metalness: 0.5 }));
  M.interior = regMat(new THREE.MeshStandardMaterial({ color: lin('#1d2027'), roughness: 0.85, metalness: 0 }));
  M.head = regMat(new THREE.MeshStandardMaterial({ color: lin('#fff6e0'), emissive: lin('#fff1d0'), emissiveIntensity: 1.2, ...GLASS_PBR }));
  M.tail = regMat(new THREE.MeshStandardMaterial({ color: lin('#3a0508'), emissive: lin('#ff1220'), emissiveIntensity: 0.9, ...GLASS_PBR }));
  M.stripe = regMat(new THREE.MeshStandardMaterial({ color: lin(STRIPE_COLORS[prof.stripeColor][1]), roughness: 0.35, metalness: 0.1 }));
  return M;
}

/* ------------------------- lights / details ------------------------- */
function addLights(bag, sh, fn, make) {
  const st = MAKE_STYLE[make] || ['bar', 'bar'], L = sh.L, W = sh.W;
  const zf = L / 2 - 0.32, yf = fn.yTopAt(zf) - 0.1, xf = fn.hwAt(zf) * 0.6;
  [-1, 1].forEach(function (s) {
    bag.prim('trim', 'box', T(s * xf, yf, zf - 0.02, 0, s * 0.3, 0, 0.5, 0.12, 0.14));
    if (st[0] === 'bar') { bag.prim('head', 'box', T(s * xf, yf + 0.01, zf + 0.04, 0, s * 0.3, 0, 0.44, 0.045, 0.06)); bag.prim('head', 'box', T(s * xf * 0.96, yf - 0.045, zf + 0.04, 0, s * 0.3, 0, 0.3, 0.02, 0.05)); }
    if (st[0] === 'twin') { bag.prim('head', 'sph', T(s * (xf + 0.12), yf, zf + 0.05, 0, 0, 0, 0.075, 0.075, 0.035)); bag.prim('head', 'sph', T(s * (xf - 0.1), yf, zf + 0.05, 0, 0, 0, 0.065, 0.065, 0.035)); }
    if (st[0] === 'wedge') { bag.prim('head', 'box', T(s * xf, yf + 0.005, zf + 0.04, 0, s * 0.42, s * -0.22, 0.5, 0.05, 0.06)); bag.prim('head', 'box', T(s * (xf - 0.2), yf - 0.035, zf + 0.06, 0, s * 0.3, 0, 0.12, 0.05, 0.05)); }
    if (st[0] === 'round') { bag.prim('head', 'sph', T(s * xf, yf, zf + 0.05, 0, 0, 0, 0.13, 0.13, 0.04)); bag.prim('chrome', 'cyl', T(s * xf, yf, zf + 0.03, Math.PI / 2, 0, 0, 0.14, 0.01, 0.14)); }
  });
  const zr = -L / 2 + 0.28, yr = fn.yTopAt(zr) - 0.1;
  if (st[1] === 'bar') { bag.prim('tail', 'box', T(0, yr, zr - 0.02, 0, 0, 0, W * 0.74, 0.05, 0.06)); bag.prim('trim', 'box', T(0, yr, zr - 0.01, 0, 0, 0, W * 0.78, 0.09, 0.05)); }
  else [-1, 1].forEach(function (s) {
    const xr = fn.hwAt(zr) * 0.66;
    bag.prim('trim', 'box', T(s * xr, yr, zr, 0, 0, 0, 0.42, 0.11, 0.07));
    if (st[1] === 'twin') { bag.prim('tail', 'cyl', T(s * (xr + 0.1), yr, zr - 0.04, Math.PI / 2, 0, 0, 0.07, 0.03, 0.07)); bag.prim('tail', 'cyl', T(s * (xr - 0.1), yr, zr - 0.04, Math.PI / 2, 0, 0, 0.07, 0.03, 0.07)); }
    else { bag.prim('tail', 'box', T(s * xr, yr + 0.02, zr - 0.04, 0, 0, 0, 0.38, 0.04, 0.04)); bag.prim('tail', 'box', T(s * xr, yr - 0.03, zr - 0.04, 0, 0, 0, 0.26, 0.03, 0.04)); }
  });
  // grille, intakes, splitter, diffuser, plate
  bag.prim('trim', 'box', T(0, fn.yBotAt(zf) + 0.2, L / 2 - 0.14, 0, 0, 0, W * 0.42, 0.14, 0.06));
  bag.prim('trim', 'box', T(0, fn.yBotAt(zf) + 0.05, L / 2 - 0.3, 0, 0, 0, W * 0.62, 0.03, 0.14));
  bag.prim('trim', 'box', T(0, fn.yBotAt(zr) + 0.1, -L / 2 + 0.3, 0, 0, 0, W * 0.6, 0.08, 0.16));
  bag.prim('chrome', 'box', T(0, fn.yBotAt(zr) + 0.28, -L / 2 + 0.02, 0, 0, 0, 0.36, 0.1, 0.02));
}

function addExhaust(bag, sh, fn, stage) {
  const zr = -sh.L / 2 + 0.06, y = fn.yBotAt(zr) + 0.1, r = 0.045 + stage * 0.008;
  [-1, 1].forEach(function (s) { bag.prim('chrome', 'cyl', T(s * sh.W * 0.28, y, zr - 0.02, Math.PI / 2, 0, 0, r, 0.14, r)); bag.prim('dark', 'cyl', T(s * sh.W * 0.28, y, zr - 0.09, Math.PI / 2, 0, 0, r * 0.7, 0.02, r * 0.7)); });
  return {x:sh.W*.28,y,z:zr-.10,r};
}

function addSpoiler(bag, sh, fn, sp) {
  if (!sp) return;
  const zt = -sh.L / 2 + 0.3, yt = fn.yTopAt(zt), W = sh.W;
  if (sp === 1) bag.prim('paint', 'box', T(0, yt + 0.03, -sh.L / 2 + 0.2, 0, 0, 0, W * 0.78, 0.04, 0.2));
  if (sp === 2) bag.prim('paint', 'box', T(0, yt + 0.06, zt - 0.02, -0.25, 0, 0, W * 0.8, 0.05, 0.4));
  if (sp === 3) { [-1, 1].forEach(function (s) { bag.prim('trim', 'box', T(s * W * 0.3, yt + 0.14, zt, 0, 0, 0, 0.05, 0.3, 0.07)); }); bag.prim('paint', 'box', T(0, yt + 0.3, zt, -0.1, 0, 0, W * 0.92, 0.04, 0.36)); }
  if (sp === 4) {
    [-1, 1].forEach(function (s) { bag.prim('trim', 'box', T(s * W * 0.28, yt + 0.24, zt, 0, 0, 0, 0.06, 0.48, 0.08)); bag.prim('paint', 'box', T(s * W * 0.49, yt + 0.5, zt, 0, 0, 0, 0.03, 0.22, 0.52)); });
    bag.prim('trim', 'box', T(0, yt + 0.5, zt, -0.14, 0, 0, W * 0.98, 0.05, 0.46));
  }
}

function addMisc(bag, sh, fn, gh, drv) {
  const belt = sh.gh.belt;
  // mirrors
  [-1, 1].forEach(function (s) {
    const z = sh.gh.zf0 - 0.14, x = fn.hwAt(z) * 0.98 + 0.07;
    const signed = ['clubsport', 'tidal', 'outrider'].includes(sh.edition);
    if (signed) {
      const wing = sh.edition==='outrider', stemX = x - (wing ? .135 : .12);
      bag.prim('trim','box',T(s*stemX,belt-.018,z,0,0,s*.30,.25,.065,.072));
      bag.prim('paint',wing?'box':'sph',T(s*x,belt+.025,z,0,s*.24,s*.09,wing?.17:.102,wing?.113:.046,wing?.119:.071));
      bag.prim('chrome','box',T(s*x,belt+.029,z-.060,0,s*.22,0,wing?.127:.124,.056,.015));
    } else {
      bag.prim('paint', 'box', T(s * x, belt + 0.07, z, 0, s * 0.2, 0, 0.14, 0.08, 0.1));
      bag.prim('trim', 'box', T(s * (x - 0.05), belt + 0.02, z, 0, 0, 0, 0.1, 0.03, 0.04));
    }
  });
  // side skirts
  [-1, 1].forEach(function (s) { bag.prim('trim', 'box', T(s * (fn.hwAt(0) - 0.045), fn.yBotAt(0) + 0.07, -0.1, 0, 0, 0, 0.04, 0.07, sh.wb * 0.5)); });
  if (sh.open) {
    const zc = -0.05; bag.prim('interior', 'box', T(0, fn.yTopAt(zc) + 0.012, zc - 0.1, 0, 0, 0, sh.W * 0.62, 0.02, 1.35));
    [-1, 1].forEach(function (s) { bag.prim('interior', 'box', T(s * sh.W * 0.2, fn.yTopAt(zc) + 0.1, zc - 0.42, 0.2, 0, 0, 0.42, 0.22, 0.12)); bag.prim('interior', 'box', T(s * sh.W * 0.2, fn.yTopAt(zc) + 0.05, zc - 0.18, 0, 0, 0, 0.4, 0.1, 0.36)); });
  }
  if (sh.truck) {
    bag.prim('interior', 'box', T(0, fn.yTopAt(-1.5) + 0.012, -1.6, 0, 0, 0, sh.W * 0.8, 0.02, 2.1));
    [-1, 1].forEach(function (s) { bag.prim('paint', 'box', T(s * sh.W * 0.47, fn.yTopAt(-1.5) + 0.12, -1.6, 0, 0, 0, 0.07, 0.24, 2.2)); });
    bag.prim('paint', 'box', T(0, fn.yTopAt(-2.5) + 0.12, -2.55, 0, 0, 0, sh.W * 0.96, 0.24, 0.07));
  }
}

function addStripes(bag, sh, fn, prof) {
  if (!prof.stripe) return;
  const s = prof.stripe, W = sh.W, zs = [];
  for (let z = -sh.L / 2 + 0.3; z <= sh.L / 2 - 0.3; z += 0.15) zs.push(z);
  const lay = function (x, w) {
    zs.forEach(function (z) {
      if (z > sh.gh.zr0 - 0.05 && z < sh.gh.zf0 + 0.05 && !sh.open) return; // greenhouse region is glass
      bag.prim('stripe', 'box', T(x, fn.yTopAt(z) + 0.006, z, 0, 0, 0, w, 0.012, 0.16));
    });
  };
  if (s === 1) lay(0, W * 0.2);
  if (s === 2) { lay(-W * 0.13, W * 0.08); lay(W * 0.13, W * 0.08); }
  if (s === 3) [-1, 1].forEach(function (sg) { bag.prim('stripe', 'box', T(sg * (fn.hwAt(0) + 0.002), fn.yBotAt(0) + 0.26, 0, 0, 0, 0, 0.012, 0.1, sh.L * 0.62)); });
  if (s === 4) { zs.filter(function (z) { return z > sh.gh.zf0; }).forEach(function (z) { [-1, 1].forEach(function (sg) { bag.prim('stripe', 'box', T(sg * W * 0.09, fn.yTopAt(z) + 0.006, z, 0, 0, 0, W * 0.1, 0.012, 0.16)); }); }); }
}

/* Closed, beveled panels mapped onto the live body surface. Distinct mesh
   skins keep the optics, seams and cooling openings from looking like blocks. */
function sculptPerformanceTrim(bag,sh,fn) {
  const wide=sh.edition==='tidal', L=sh.L, W=sh.W, nose=L*.5, rear=-nose;
  // Subdivided triangular surface: small inset outlines follow the curvature.
  const skin=(material,outline,project)=>{
    const ring=outline.map(p=>new THREE.Vector2(p[0],p[1]));
    const raw=THREE.ShapeUtils.triangulateShape(ring,[]), verts=[];
    const emit=(a,b,c,depth)=>{
      if(depth){
        const ab=[(a[0]+b[0])*.5,(a[1]+b[1])*.5],bc=[(b[0]+c[0])*.5,(b[1]+c[1])*.5],ca=[(c[0]+a[0])*.5,(c[1]+a[1])*.5];
        emit(a,ab,ca,depth-1); emit(ab,b,bc,depth-1); emit(ca,bc,c,depth-1); emit(ab,bc,ca,depth-1);return;
      }
      verts.push(...project(a),...project(b),...project(c));
    };
    for(const t of raw) emit(outline[t[0]],outline[t[1]],outline[t[2]],2);
    if(!verts.length)return;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts,3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(verts.length/3*2),2)); geo.computeVertexNormals();
    // Shape coordinates lie in xy; correct winding after a projected panel.
    const p=geo.attributes.position,n=geo.attributes.normal;
    const expect=project.normal;
    for(let i=0;i<n.count;i+=3)if(n.getX(i)*expect[0]+n.getY(i)*expect[1]+n.getZ(i)*expect[2]<0){
      const a=p.getX(i+1),b=p.getY(i+1),c=p.getZ(i+1);
      p.setXYZ(i+1,p.getX(i+2),p.getY(i+2),p.getZ(i+2));p.setXYZ(i+2,a,b,c);
    }
    geo.computeVertexNormals(); bag.add(material,geo,new THREE.Matrix4(),true);
  };
  const hood=lift=>Object.assign(p=>[p[0],fn.surface(p[0],p[1])+lift,p[1]],{normal:[0,1,0]});
  const face=(lift,isRear)=>Object.assign(p=>[p[0],p[1],(isRear?rear:nose)+(isRear?-1:1)*(lift-.137*Math.pow(Math.abs(p[0])/(W*.49),2.35))],{normal:[0,0,isRear?-1:1]});
  const ellipse=(x,z,rx,rz,count=18)=>Array.from({length:count},(_,i)=>{const a=i/count*Math.PI*2;return [x+rx*Math.cos(a),z+rz*Math.sin(a)];});
  const offsetPoly=(poly,s)=>poly.map(p=>[s*p[0],p[1]]);
  const scaled=(poly,k)=>{const c=poly.reduce((a,p)=>[a[0]+p[0]/poly.length,a[1]+p[1]/poly.length],[0,0]);return poly.map(p=>[c[0]+k*(p[0]-c[0]),c[1]+k*(p[1]-c[1])]);};
  const visor=(mat,p,s,l)=>skin(mat,offsetPoly(p,s),hood(l));
  const aspect=wide?.92:.88;
  const y0=fn.yBotAt(nose),top=fn.yTopAt(nose);
  const valance=[[-W*.46,y0-.027],[-W*.483,y0+.073],[-W*.478,top-.087],[-W*.403,top-.027],[-W*.19,top+.001],[W*.19,top+.001],[W*.403,top-.027],[W*.478,top-.087],[W*.483,y0+.073],[W*.46,y0-.027],[W*.27,y0-.048],[-W*.27,y0-.048]];
  skin('paint',valance,face(.084,false));
  const mouth=[[-W*.25,y0+.013],[-W*.288,y0+.109],[-W*.271,y0+.178],[-W*.221,y0+.20],[W*.221,y0+.20],[W*.271,y0+.178],[W*.288,y0+.109],[W*.25,y0+.013],[W*.19,y0-.007],[-W*.19,y0-.007]];
  skin('trim',mouth,face(.087,false));skin('dark',scaled(mouth,.86),face(.091,false));
  for(let i=1;i<4;i++){
    const y=y0+.021+i*.036,x=W*(.226+i*.004);
    skin('trim',[[-x,y],[x,y],[x-.009,y+.008],[-x+.009,y+.008]],face(.094,false));
  }
  for(const side of [-1,1]){
    const outer=[[W*.305,y0+.027],[W*.305,y0+.127],[W*.452,y0+.169],[W*.462,y0+.116],[W*.433,y0+.043]];
    skin('trim',offsetPoly(outer,side),face(.088,false));
    skin('dark',offsetPoly(scaled(outer,.80),side),face(.092,false));
    for(let i=0;i<(wide?4:2);i++){
      const x=W*(.332+i*.024);
      skin('trim',offsetPoly([[x,y0+.053],[x+.010,y0+.05],[x+.016,y0+.12],[x+.007,y0+.123]],side),face(.094,false));
    }
    // A continuous recessed side opening in the hypercar, not a protruding door box.
    if(wide){
      const sideSkin=Object.assign(p=>[side*(fn.hwAt(p[0])-.018),p[1],p[0]],{normal:[side,0,0]});
      const scoop=[[-.49,.33],[-.11,.33],[.12,.43],[-.14,.45],[-.42,.49],[-.63,.45]];
      skin('trim',scoop,sideSkin);
      skin('dark',scaled(scoop,.79),Object.assign(p=>[side*(fn.hwAt(p[0])-.013),p[1],p[0]],{normal:[side,0,0]}));
    }
    const z0=nose-(wide?.38:.42),x0=W*(wide?.297:.341);
    if(wide){
      const lamp=[[x0-.20,z0+.166],[x0-.12,z0+.183],[x0+.17,z0+.135],[x0+.258,z0+.030],[x0+.249,z0-.123],[x0+.186,z0-.152],[x0-.057,z0+.010]];
      visor('trim',lamp,side,.015);
      visor('dark',scaled(lamp,.86),side,.020);
      const running=[[x0-.15,z0+.137],[x0+.132,z0+.114],[x0+.211,z0+.037],[x0+.189,z0+.034],[x0+.122,z0+.083],[x0-.15,z0+.121]];
      visor('head',running,side,.0215);
      for(let k=0;k<4;k++){
        const x=x0-.098+k*.074,z=z0+.076-k*.027;
        visor('head',ellipse(x,z,.023,.036,10),side,.023);
      }
    }else{
      const drop=ellipse(x0,z0,.149,.236,22).map(([x,z])=>[x+(z-z0)*-.24,z]);
      visor('trim',drop,side,.014); visor('chrome',scaled(drop,.89),side,.017);
      visor('dark',scaled(drop,.80),side,.021);
      visor('head',ellipse(x0+.005,z0+.042,.071,.083),side,.0215);
      const running=Array.from({length:11},(_,i)=>{
        const t=Math.PI*.10+i*Math.PI*.73/10;return [x0+.096*Math.cos(t),z0+.01+.149*Math.sin(t)];
      });
      const band=running.concat(running.slice().reverse().map(p=>[x0+(p[0]-x0)*.87,z0+.01+(p[1]-z0-.01)*.86]));
      visor('head',band,side,.023);
      const x1=W*.32;
      skin('head',offsetPoly([[x1-.074,y0+.199],[x1+.062,y0+.213],[x1+.067,y0+.229],[x1-.072,y0+.213]],side),face(.091,false));
    }
    const split=[[-W*.03,nose-.31],[W*.12,nose-.32],[W*.466,nose-.23],[W*.49,nose-.095],[W*.40,nose+.057],[W*.17,nose+.152],[-W*.03,nose+.149]];
    skin('trim',offsetPoly(split,side),Object.assign(p=>[p[0],y0-.035+.035*Math.pow(Math.abs(p[0])/W,1.2),p[1]],{normal:[0,1,0]}));
    const a=(wide?.22:.24)*W, b=(wide?.443:.448)*W;
    const tail=offsetPoly([[a,top-.07],[b,top-.069],[b+.009,top-.037],[a-.013,top-.046]],side);
    skin('tail',tail,face(.049,true));
    const seam=[[W*.08,nose-.55],[W*(wide?.152:.127),nose-.60],[W*(wide?.193:.159),nose-.96],[W*.168,nose-1.16],[W*.161,nose-1.15],[W*(wide?.184:.150),nose-.96],[W*(wide?.143:.118),nose-.605]];
    visor('trim',seam,side,.004);
  }
  const rearPanel=[[-W*.42,y0],[-W*.428,y0+.12],[-W*.27,y0+.152],[W*.27,y0+.152],[W*.428,y0+.12],[W*.42,y0]];
  skin('trim',rearPanel,face(.047,true));
  for(const x of (wide?[-.56,-.34,-.12,.12,.34,.56]:[-.44,-.19,.19,.44])){
    bag.prim('trim','box',T(x,y0+.058,rear+.037,0,0,0,.019,.11,wide?.31:.23));
  }
}

/* Period coaches use squared glass, small brightwork, stocky bumpers and
   narrow tires. Keep the Signature Series geometry paths wholly separate. */
function sunsetDetails(bag,sh,fn) {
  const formal=sh.edition==='imperial', wedge=sh.edition==='corsaire';
  const W=sh.W,L=sh.L,f=L/2,r=-f, gh=sh.gh;
  const box=(m,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>bag.prim(m,'box',T(x,y,z,rx,ry,rz,w,h,d));
  const rod=(m,a,b,w,d=w)=>{
    const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),dir=vb.clone().sub(va);
    bag.prim(m,'box',new THREE.Matrix4().compose(va.clone().addScaledVector(dir,.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.clone().normalize()),
      new THREE.Vector3(w,dir.length(),d)));
  };
  const patch=(m,list,normal)=>{
    const verts=[];
    for(let i=1;i<list.length-1;i++){
      const a=new THREE.Vector3(...list[0]),b=new THREE.Vector3(...list[i]),c=new THREE.Vector3(...list[i+1]);
      const along=b.clone().sub(a).cross(c.clone().sub(a)).dot(new THREE.Vector3(...normal));
      verts.push(...list[0],...(along>0?list[i]:list[i+1]),...(along>0?list[i+1]:list[i]));
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(verts.length/3*2),2));
    geo.computeVertexNormals();bag.add(m,geo,new THREE.Matrix4(),true);
  };
  const corners=(w,y,z)=>[[-W*w,y,z],[W*w,y,z]];
  const bot=fn.yTopAt(gh.zf0)-.023;
  const frontBase=corners(formal?.422:.385,bot,gh.zf0);
  const frontTop=corners(formal?.342:wedge?.269:.325,gh.roof,gh.zf1);
  const belt=fn.yTopAt(gh.zr0)-.023;
  const rearBase=corners(formal?.416:.36,belt,gh.zr0);
  const rearTop=corners(formal?.341:.282,gh.roof-.027,gh.zr1);
  const frame=(a,b,w=.031)=>rod(formal||sh.open?'chrome':'trim',a,b,w,w);
  patch('glass',[...frontBase,frontTop[1],frontTop[0]],[0,.45,1]);
  frame(...frontBase); frame(...frontTop);
  if(!sh.open){
    patch(formal?'trim':'paint',[...frontTop,rearTop[1],rearTop[0]],[0,1,0]);
    patch('glass',[...rearBase,rearTop[1],rearTop[0]],[0,.3,-1]);
    frame(...rearBase);frame(...rearTop);
  }
  for(let i=0;i<=1;i++){
    const side=i?1:-1;
    frame(frontBase[i],frontTop[i],formal?.050:.033);
    if(!sh.open){
      patch('glass',[frontBase[i],frontTop[i],rearTop[i],rearBase[i]],[side,0,0]);
      frame(frontTop[i],rearTop[i]); frame(frontBase[i],rearBase[i],.030);
      frame(rearBase[i],rearTop[i],formal?.071:.051);
      const mix=(a,b,t)=>a.map((p,j)=>lerp(p,b[j],t));
      if(formal){
        rod('trim',mix(frontBase[i],rearBase[i],.56),mix(frontTop[i],rearTop[i],.56),.060,.065);
        rod('chrome',mix(frontBase[i],rearBase[i],.83),mix(frontTop[i],rearTop[i],.83),.014,.025);
      }else{
        // Ribbed rear-quarter intake sweeping up to the flying buttress.
        const sidePanel=[[-1.19,.59],[-.47,.59],[-.42,.72],[-.82,.79],[-1.11,.75]];
        patch('trim',sidePanel.map(([z,y])=>[side*(fn.hwAt(z)+.008),y,z]),[side,0,0]);
        for(let k=0;k<4;k++){
          const z=-.58-k*.127;
          rod('paint',[side*(fn.hwAt(z)+.014),.605,z],[side*(fn.hwAt(z-.09)+.020),.72,z-.09],.020,.025);
        }
      }
    }
    const mz=gh.zf0-.14, mx=fn.hwAt(mz), my=bot+.037;
    rod('trim',[side*(mx-.09),my-.069,mz],[side*(mx+.079),my,mz],.050,.066);
    box(wedge?'paint':'chrome',side*(mx+.087),my+.010,mz,.151,.075,.103,0,side*.12);
    box('dark',side*(mx+.090),my+.012,mz-.054,.113,.048,.010);
    if(!wedge){
      // Bright body moulding mounted on the actual tapered side profile.
      for(let j=0;j<14;j++){
        const z1=lerp(r+.105,f-.12,j/14),z2=lerp(r+.105,f-.12,(j+1)/14);
        const point=(z,dy=0)=>[side*(fn.hwAt(z)-.002),fn.yTopAt(z)-(formal?.125:.137)+dy,z];
        rod('chrome',point(z1),point(z2),.018,.015);
        if(formal)rod('trim',point(z1,-.038),point(z2,-.038),.020,.028);
      }
      for(const z of formal?[-.37,-1.28]:[-.47]) {
        const x=side*fn.hwAt(z), y=fn.yTopAt(z)-.11;
        box('chrome',x,y,z,.022,.027,.145);
      }
    }else box('trim',side*(W*.468),.304,-.17,.073,.074,1.47);
  }
  if(sh.open){
    const z1=gh.zr0+.085,z2=gh.zf0-.16,x=W*.335,y=.545;
    patch('interior',[[-x,y,z1],[-x,y,z2],[x,y,z2],[x,y,z1]],[0,1,0]);
    for(const [z,sg] of [[z1,1],[z2,-1]])patch('interior',[
      [-x,y,z],[x,y,z],[x,fn.surface(x,z),z],[-x,fn.surface(x,z),z]
    ],[0,0,sg]);
    for(const side of [-1,1]){
      patch('interior',[[side*x,y,z1],[side*x,y,z2],[side*x,fn.surface(x,z2),z2],[side*x,fn.surface(x,z1),z1]],[-side,0,0]);
      rod('trim',[side*x,fn.surface(x,z1)+.005,z1],[side*x,fn.surface(x,z2)+.005,z2],.035,.036);
      box('interior',side*W*.198,.742,-.46,.415,.12,.43);
      box('upholstery',side*W*.198,.914,-.55,.395,.385,.107,.20);
      box('upholstery',side*W*.198,1.11,-.63,.225,.105,.105,.16);
    }
    box('upholstery',0,.829,-.92,W*.53,.203,.265);
    box('trim',0,fn.yTopAt(.48)+.023,.56,W*.64,.088,.195,-.12);
  }
  const frontY=fn.yTopAt(f),rearY=fn.yTopAt(r);
  if(wedge){
    // Deep, distinct 1980s pop-up headlamp pods; fixed raised in this model.
    for(const side of [-1,1]){
      const x=side*W*.324,z=f-.61,y=fn.yTopAt(z);
      const hw=W*.107, nose=z+.217, tail=z-.195, high=y+.195;
      const prism=[ [x-hw,y-.018,tail],[x+hw,y-.018,tail],[x+hw,high,nose],[x-hw,high,nose] ];
      patch('paint',prism,[0,1,0]);
      patch('paint',[prism[0],prism[3],[x-hw,y-.091,nose]],[-1,0,0]);
      patch('paint',[prism[1],prism[2],[x+hw,y-.091,nose]],[1,0,0]);
      box('trim',x,high-.071,nose,W*.213,.149,.051);
      // Modern twin projectors with a thin perimeter DRL within each pop-up.
      for(const k of [-1,1]){
        const px=x+k*W*.042;
        bag.prim('chrome','cyl',T(px,high-.063,nose+.029,Math.PI/2,0,0,.043,.018,.043));
        bag.prim('head','cyl',T(px,high-.063,nose+.041,Math.PI/2,0,0,.029,.014,.029));
      }
      box('head',x,high-.119,nose+.030,W*.168,.014,.012);
      box('head',side*W*.348,frontY-.109,f+.021,W*.184,.031,.022);
    }
    box('trim',0,frontY-.128,f+.026,W*.90,.087,.128);
    box('dark',0,frontY-.112,f+.096,W*.65,.040,.016);
    box('trim',0,rearY-.121,r-.026,W*.874,.159,.126);
    for(const side of [-1,1])for(let j=0;j<3;j++)box('tail',side*W*(.235+j*.065),rearY-.105,r-.094,W*.049,.065,.022);
    for(let j=0;j<7;j++)box('trim',0,fn.yTopAt(r+.28+j*.067)+.006,r+.28+j*.067,W*(.46-j*.011),.028,.030);
    for(const side of [-1,1])box('paint',side*W*.383,rearY+.028,r+.177,.110,.092,.217);
    box('paint',0,rearY+.083,r+.074,W*.838,.043,.236,-.08);
  }else{
    const noseY=frontY-(formal?.246:.174);
    const grilleY=frontY-(formal?.119:.085);
    const width=W*(formal?.353:.285);
    box('chrome',0,grilleY,f+.019,width+.047,formal?.190:.109,.072);
    box('dark',0,grilleY,f+.061,width,formal?.146:.077,.018);
    for(let i=0;i<(formal?13:8);i++){
      const n=formal?13:8, x=lerp(-width*.46,width*.46,i/(n-1));
      box('chrome',x,grilleY,f+.073,.009,formal?.143:.074,.01);
    }
    box('paint',0,noseY,f+.007,W*.951,formal?.112:.084,.157);
    box('chrome',0,noseY+.018,f+.087,W*.913,.027,.022);
    box('trim',0,noseY-.042,f+.069,W*.856,.036,.069);
    box('paint',0,rearY-.193,r-.021,W*.944,.089,.136);
    box('chrome',0,rearY-.191,r-.093,W*.898,.022,.021);
    box('trim',0,rearY-.219,r-.079,W*.856,.033,.053);
    for(const side of [-1,1]){
      const y=frontY-(formal?.089:.068);
      const panelX=side*W*.338;
      box('chrome',panelX,y,f-.002,W*.276,formal?.141:.116,.114,0,side*.05);
      box('trim',panelX,y,f+.058,W*.247,.096,.021);
      for(let i=0;i<2;i++){
        const x=panelX+side*(i-.5)*W*.117;
        box('head',x,y+.026,f+.072,W*.103,formal?.026:.019,.024);
        bag.prim('head','cyl',T(x+side*.021,y-.014,f+.073,Math.PI/2,0,0,.020,.012,.020));
      }
      if(formal)box('trim',side*W*.386,noseY-.012,f+.089,.046,.062,.043);
      const tx=side*W*.360, ty=rearY-.085;
      box('chrome',tx,ty,r-.034,W*(formal?.237:.211),.125,.085);
      if(formal)for(let j=0;j<3;j++)box('tail',tx+W*.067*(j-1),ty,r-.083,W*.052,.090,.018);
      else for(let j=0;j<2;j++)box('tail',tx,ty-.027+j*.055,r-.083,W*.180,.040,.022);
    }
    box('chrome',0,rearY-.122,r-.049,.289,.078,.036);
    if(formal){
      box('trim',0,frontY+.018,f-.135,.035,.060,.032);
      box('chrome',0,frontY+.057,f-.135,.034,.025,.018);
    }
  }
}

/* Original styling for the new arrival bodies, not borrowed vehicle assets. */
function arrivalDetails(bag,sh,fn,edition){
  const L=sh.L,W=sh.W,zf=L/2-.18,zr=-L/2+.14;
  const yf=fn.yTopAt(zf)-.10,yr=fn.yTopAt(zr)-.085;
  const panel=(m,x,y,z,w,h,d,rot)=>bag.prim(m,'box',T(x,y,z,0,0,rot||0,w,h,d));
  if(modernBody(sh)){
    sculptPerformanceTrim(bag,sh,fn); return;
  }else if(edition==='outrider'){
    // Tall rally-raid truck: wide guarded nose, big tyres, scaffold rack and rally spots.
    const tube=(m,a,b,r) => {
      const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),dir=to.clone().sub(from);
      const mtx=new THREE.Matrix4().compose(from.clone().addScaledVector(dir,.5),new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.clone().normalize()),new THREE.Vector3(r,dir.length(),r));
      bag.prim(m,'cyl',mtx);
    };
    const face=L/2+.018,bumper=L/2+.10;
    panel('trim',0,.61,bumper,W*.86,.23,.25);
    panel('chrome',0,.48,bumper+.06,.74,.067,.21);
    panel('trim',0,.93,face,W*.77,.40,.14);
    panel('dark',0,.95,face+.083,W*.38,.20,.02);
    for(let i=0;i<5;i++)panel('chrome',(i-2)*.126,.95,face+.095,.01,.158,.012);
    for(const sign of [-1,1]){
      const x=sign*W*.335;
      panel('dark',x,.99,face+.067,.29,.256,.06);
      bag.prim('head','cyl',T(x,.986,face+.114,Math.PI/2,0,0,.102,.030,.102));
      bag.prim('trim','cyl',T(x,.986,face+.134,Math.PI/2,0,0,.073,.016,.073));
      bag.prim('head','cyl',T(x+sign*.019,.980,face+.147,Math.PI/2,0,0,.057,.007,.052));
      panel('tail',x,yr+.01,zr-.21,.13,.23,.045);
      tube('trim',[sign*.76,.58,bumper+.14],[sign*.65,1.13,bumper+.16],.035);
      tube('trim',[sign*.65,1.13,bumper+.16],[sign*.48,1.17,bumper+.16],.034);
      panel('trim',sign*W*.48,.445,0,.14,.094,2.20);
      for(const ax of [-sh.wb/2,sh.wb/2])for(let k=0;k<8;k++){
        const a=.14+k*(Math.PI-.28)/7;
        bag.prim('trim','box',T(sign*(fn.hwAt(ax)+.026),sh.R+Math.sin(a)*(sh.R+.078),ax+Math.cos(a)*(sh.R+.078),a-Math.PI/2,0,0,.105,.068,.214));
      }
      const railY=sh.gh.roof+.13;
      tube('trim',[sign*.52,railY,-1.50],[sign*.52,railY,.32],.036);
      for(const z of [-1.39,-.85,-.22,.25])tube('trim',[sign*.52,railY-.16,z],[sign*.52,railY,z],.031);
    }
    tube('trim',[-.48,1.17,bumper+.16],[.48,1.17,bumper+.16],.034);
    tube('trim',[-.67,.785,bumper+.155],[.67,.785,bumper+.155],.041);
    const railY=sh.gh.roof+.13;
    for(const z of [-1.45,-1.06,-.67,-.28,.11,.30])tube('trim',[-.55,railY,z],[.55,railY,z],.027);
    for(const x of [-.42,-.14,.14,.42]){
      tube('trim',[x,railY,.30],[x,railY+.098,.30],.026);
      bag.prim('trim','cyl',T(x,railY+.135,.33,Math.PI/2,0,0,.092,.088,.092));
      bag.prim('head','cyl',T(x,railY+.135,.38,Math.PI/2,0,0,.069,.026,.069));
    }
    panel('trim',0,1.185,1.37,.82,.045,.65);
  }else if(edition==='fastback'){
    panel('trim',0,yf,zf,W*.82,.105,.15);
    panel('head',0,yf+.02,zf+.088,W*.75,.025,.03);
    panel('trim',0,yr,zr,W*.83,.11,.16);
    panel('tail',0,yr+.014,zr-.092,W*.78,.032,.026);
    panel('glass',0,sh.gh.roof-.03,-.31,W*.47,.055,.91);
  }else if(edition==='track'){
    panel('trim',0,yf-.11,zf,W*.74,.085,.21);
    panel('trim',0,yr-.18,zr,W*.77,.14,.20);
    for(const i of [-1,1]){
      for(let k=0;k<3;k++)panel('head',i*(.34+k*.14),yf-k*.016,zf+.052-k*.014,.11,.031,.06,i*.11);
      panel('tail',i*W*.31,yr,zr-.095,.33,.053,.045,i*-.18);
      for(let k=0;k<3;k++) panel('trim',i*.36,fn.yTopAt(1.24+k*.14)+.023,1.24+k*.14,.145,.032,.075,i*.16);
    }
    for(let i=-2;i<=2;i++)panel('dark',i*.17,yr-.22,zr-.03,.022,.12,.23);
  }else {
    for(const i of [-1,1]){
      panel('trim',i*.54,yf,zf,.45,.15,.16);
      panel('head',i*.54,yf+.036,zf+.095,.37,.024,.024);
      panel('head',i*.70,yf-.005,zf+.096,.024,.09,.025);
      panel('tail',i*.65,yr+.04,zr-.095,.10,.21,.038);
      panel('tail',i*.51,yr-.042,zr-.09,.26,.025,.035);
    }
    panel('trim',0,yf-.15,zf-.04,W*.58,.12,.13);
  }
  panel('chrome',0,yr-.18,zr-.13,.30,.075,.018);
}

// One transparent draw per vehicle: broad chassis occlusion plus denser
// tyre patches. Keep it on the ground rig, independent of body roll and spin.
function addContactShadow(group, api, contacts, tyreWidth) {
  const pos = [], uv = [], patch = [], indices = [];
  function quad(x, z, halfX, halfZ, kind) {
    const base = pos.length / 3;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pos.push(x + sx * halfX, .025, z + sz * halfZ);
      uv.push(sx, sz);
      patch.push(kind, x, z);
    }
    indices.push(base, base+1, base+2, base+2, base+1, base+3);
  }
  const d = api.dims;
  quad(0, 0, d.W * .78, d.L * .61, 0);
  for (const p of contacts) quad(p.x, p.z, tyreWidth * 1.25, d.wheelR * 1.35, p.front ? 2 : 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('contactPatch', new THREE.Float32BufferAttribute(patch, 3));
  geo.setIndex(indices);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: { steer: { value: 0 } },
    vertexShader: `
      uniform float steer;
      attribute vec3 contactPatch;
      varying vec2 vPoint;
      varying float vTyre;
      varying float vFade;
      void main() {
        vec3 p = position;
        if (contactPatch.x > 1.5) {
          float c = cos(steer), s = sin(steer);
          p.xz = contactPatch.yz + mat2(c,-s,s,c) * (p.xz-contactPatch.yz);
        }
        vPoint = uv;
        vTyre = step(.5,contactPatch.x);
        vec4 mv = modelViewMatrix * vec4(p,1.);
        vFade = 1. - smoothstep(65.,125.,length(mv.xyz));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vPoint;
      varying float vTyre;
      varying float vFade;
      void main() {
        vec2 q = vPoint*vPoint;
        float body = .53 * (1. - smoothstep(.025,1.,sqrt(dot(q,q))));
        float tyre = .82 * (1. - smoothstep(.015,.94,dot(q,vec2(1.))));
        gl_FragColor = vec4(0.,0.,0.,mix(body,tyre,vTyre)*vFade);
      }`
  });
  const shadow = new THREE.Mesh(geo, mat);
  shadow.name = 'contact-shadow';
  shadow.renderOrder = -2; // darken the surface before additive underglow
  group.add(shadow);
  group.userData.tyreContacts = contacts;
  api.contactShadow = shadow;
  const up = new THREE.Vector3(0,1,0), local = new THREE.Vector3(), inverse = new THREE.Quaternion();
  api.alignShadow = function (nx, ny, nz) {
    local.set(nx,ny,nz).normalize().applyQuaternion(inverse.copy(group.quaternion).invert());
    shadow.quaternion.setFromUnitVectors(up, local);
  };
}

/* ------------------------- public: build a car ------------------------- */
function buildCarMesh(car, prof, opts) {
  opts = opts || {};
  if (!car.edition && !opts.procedural && typeof CarModels !== 'undefined' && CarModels.ready && CarModels.has(car)) return CarModels.make(car, prof, opts);
  const low = !!opts.low;
  const sh = carShape(car);
  // stance lowers or raises the whole body relative to wheels
  const stanceOff = STANCES[prof.stance || 0][1];
  const group = new THREE.Group(), body = new THREE.Group(); body.name = 'body'; group.add(body);
  const M = makeCarMats(prof), bag = new Bag(), holder = {};
  const fn = buildBodyLoft(sh, bag, holder);
  if(sunsetBody(sh)) {
    M.chrome.roughness = .29; M.chrome.metalness = .82;
    M.upholstery = regMat(new THREE.MeshStandardMaterial({ color: lin('#e5cda7'), roughness: .72, metalness: 0 }));
    sunsetDetails(bag, sh, fn);
  } else {
    buildGreenhouse(sh, bag, fn);
    if(car.edition) arrivalDetails(bag, sh, fn, car.edition); else addLights(bag, sh, fn, car.make);
  }
  const exhaust = car.edition==='fastback' ? null : addExhaust(bag, sh, fn, prof.perf ? prof.perf.engine : 0);
  if(modernBody(sh) && prof.spoiler){
    const p=prof.spoiler, L=sh.L,W=sh.W,z=-L*.5+.34, y=fn.yTopAt(z);
    const h=p>=3?(sh.edition==='clubsport'?.19:.13):p===2?.087:.041;
    if(p>=3)for(const sg of [-1,1]){
      bag.prim('trim','box',T(sg*W*.277,y+h*.46,z+.01,-.22,sg*.12,sg*.08,.032,h*1.15,.061));
      bag.prim('trim','box',T(sg*W*.427,y+h+.008,z-.058,-.09,0,0,.018,.077,.203));
    }
    bag.prim('trim','box',T(0,y+h,z-.055,-.045,0,0,W*(p>=3?.86:.77),.033,p>=3?.223:.141));
  }else addSpoiler(bag, sh, fn, prof.spoiler || 0);
  if(!sunsetBody(sh)) addMisc(bag, sh, fn, holder, null);
  if (!low) addStripes(bag, sh, fn, prof);
  ['paint', 'glass', 'trim', 'chrome', 'dark', 'interior', 'head', 'tail', 'stripe', 'upholstery'].forEach(function (k) {
    const me = bag.mesh(k, M[k], k !== 'glass' && k !== 'head' && k !== 'tail'); if (me) { me.name = 'm_' + k; body.add(me); }
  });
  body.position.y = stanceOff;

  // driver (visible through glass, or in open cars)
  if (!low && !opts.noDriver) {
    const drv = buildDriver(prof.driver || defaultDriver(), { seated: true });
    const zc = sh.open ? -0.12 : (sh.gh.zf1 + sh.gh.zr1) / 2 - 0.1;
    drv.position.set(sh.W * 0.2, sh.gh.belt - 0.52, zc); drv.scale.setScalar(0.92); body.add(drv);
  }

  // wheels
  const tyreWidth = car.edition==='outrider'?.335:car.edition==='tidal'?.302:sunsetBody(sh)&&car.edition!=='corsaire'?.215:.26;
  const wBag = buildWheelParts(prof.wheelStyle || 0, sh.R, tyreWidth, low, null, car.edition==='outrider');
  const wMeshes = [['rubber', M.rubber], ['rim', M.rim], ['dark', M.dark], ['chrome', M.chrome], ['disc', M.disc], ['caliper', M.caliper]].map(function (p) { return wBag.mesh(p[0], p[1], p[0] === 'rubber'); }).filter(Boolean);
  const wheels = [];
  const wx = function (z) { return fn.hwAt(z) * 0.98 - (modernBody(sh) ? .188 : sunsetBody(sh) ? .139 : .12); };
  [[1, sh.wb / 2, true], [-1, sh.wb / 2, true], [1, -sh.wb / 2, false], [-1, -sh.wb / 2, false]].forEach(function (d) {
    const pivot = new THREE.Group(), flip = new THREE.Group(), spin = new THREE.Group();
    pivot.position.set(d[0] * wx(d[1]), sh.R + stanceOff * 0.4, d[1]);
    if (d[0] < 0) flip.rotation.y = Math.PI;
    wMeshes.forEach(function (m) { const c = new THREE.Mesh(m.geometry, m.material); c.castShadow = m === wMeshes[0]; spin.add(c); });
    flip.add(spin); pivot.add(flip); group.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, front: d[2], dir: d[0] });
  });
  // wheel well liners
  const linerGeo = new THREE.CircleGeometry(sh.R * 1.1, 16), liner = new THREE.Mesh(linerGeo, M.dark);
  [[1, sh.wb / 2], [-1, sh.wb / 2], [1, -sh.wb / 2], [-1, -sh.wb / 2]].forEach(function (d) {
    const l = liner.clone(); l.position.set(d[0] * (wx(d[1]) - 0.2), sh.R + stanceOff, d[1]); l.rotation.y = d[0] * Math.PI / 2; body.add(l);
  });

  // underglow
  let glow = null; const ug = UNDERGLOWS[prof.underglow || 0][1];
  if (ug && !low) {
    glow = new THREE.Mesh(new THREE.PlaneGeometry(sh.W * 2.3, sh.L * 1.4), new THREE.MeshBasicMaterial({ map: glowTexture(), color: lin(ug), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.95 }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.04; group.add(glow);
  }

  group.traverse(function (o) { if (o.isMesh && opts.noShadow) o.castShadow = false; });
  const api = {
    exhaust, wheels: wheels, bodyMat: M.paint, tailMat: M.tail, headMat: M.head, glow: glow, body: body,
    dims: { L: sh.L, W: sh.W, roof: sh.gh.roof, wheelR: sh.R, belt: sh.gh.belt, wb: sh.wb },
    setBrake: function (on) { M.tail.emissiveIntensity = on ? 3.6 : api.tailBase; },
    setNight: function (n) { api.tailBase = 0.9 + n * 0.9; M.head.emissiveIntensity = 0.9 + n * 3.4; },
    setSteer: function (a) { api.contactShadow.material.uniforms.steer.value = a; wheels.forEach(function (w) { if (w.front) w.pivot.rotation.y = a; }); },
    roll: function (d) { wheels.forEach(function (w) { w.spin.rotation.x += d * w.dir; }); },
    tailBase: 0.9
  };
  addContactShadow(group, api, wheels.map(w => ({
    x: w.pivot.position.x, z: w.pivot.position.z, front: w.front
  })), tyreWidth);
  group.userData.api = api;
  return group;
}

let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c); return _glowTex;
}

/* ------------------------------ DRIVER ------------------------------ */
function stdMat(color, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: lin(color), roughness: 0.6, metalness: 0 }, o || {})); }
function buildDriver(d, o) {
  o = o || {};
  const g = new THREE.Group();
  const skin = stdMat(SKIN_TONES[d.skin], { roughness: 0.7 }), suit = stdMat(SUIT_COLORS[d.suit], { roughness: 0.65 });
  const dark = stdMat('#15161a'), hairMat = stdMat(HAIR_COLORS[d.hairColor], { roughness: 0.8 });
  const base = o.seated ? 0.0 : 0.9, arms = [], legs = [];
  const outfit = d.outfit || 0, streetwear=outfit>=3, bomber=outfit===3, shell=outfit===4, varsity=outfit===5;
  const accent = stdMat(outfit===2?'#f5b962':outfit===1?'#edf5fc':bomber?'#e7af7f':shell?'#71e7d4':varsity?'#f6e5bf':'#9bb5c8');
  const secondary = streetwear ? stdMat(bomber?'#252930':shell?'#283a43':'#eee7d9',{roughness:.88}) : dark;
  const cyl = function (rt, rb, h, mat, x, y, z) { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 14), mat); m.position.set(x, y, z); return m; };
  const sph = function (r, mat, x, y, z) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), mat); m.position.set(x, y, z); return m; };
  const bx = function (w, h, dd, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat); m.position.set(x, y, z); return m; };
  const torso=cyl(bomber?.212:shell?.19:.20,bomber?.148:shell?.182:varsity?.166:.17,varsity?.462:.52,suit,0,base+(varsity?.287:.26),0);
  if(streetwear)torso.name='streetwear-' + outfit;
  g.add(torso);
  const sh = sph(0.2, suit, 0, base + 0.5, 0); sh.scale.set(bomber?1.28:1.15, bomber?.65:.5, bomber?.86:.75); g.add(sh);
  g.add(cyl(0.05, 0.055, 0.1, skin, 0, base + 0.6, 0));
  if (!o.seated) {
    // Chest panels and stitching read well from the third-person camera.
    if (outfit===0) {
      g.add(bx(.016,.42,.015,accent,0,base+.27,.172));
      g.add(bx(.11,.055,.013,dark,.09,base+.27,.157));
    } else if (outfit===1) {
      g.add(bx(.06,.43,.015,accent,.085,base+.26,.167));
    } else if (outfit===2) {
      g.add(bx(.31,.052,.015,accent,0,base+.36,.175));
      for(const x of [-.085,.085])g.add(bx(.12,.09,.027,dark,x,base+.20,.161));
      g.add(bx(.3,.31,.09,suit,0,base+.28,-.18));
      g.add(bx(.26,.035,.014,accent,0,base+.28,-.232));
    } else if(bomber){
      // Rounded puffer baffles and a recessed zipper, front and back.
      for(const y of [.125,.231,.337,.443]){
        const band=cyl(.179+y*.074,.167+y*.075,.082,suit,0,base+y,0);
        band.scale.z=.995;band.name='bomber-baffle';g.add(band);
      }
      g.add(bx(.014,.446,.018,secondary,0,base+.287,.197));
      for(const side of [-1,1]){
        const zip=bx(.017,.101,.026,accent,side*.133,base+.212,.140);zip.rotation.z=-side*.32;g.add(zip);
      }
      g.add(cyl(.071,.097,.069,secondary,0,base+.573,0));
    } else if(shell) {
      // Long weatherproof tail, high front collar and a folded hood on the back.
      const hem=cyl(.183,.179,.171,suit,0,base-.039,-.022);hem.scale.z=.89;hem.name='storm-shell-hem';g.add(hem);
      const hood=sph(.143,secondary,0,base+.497,-.117);hood.scale.set(.95,.98,.70);hood.name='folded-hood';g.add(hood);
      g.add(cyl(.073,.094,.095,suit,0,base+.568,.012));
      for(const x of [-.065,.065])g.add(bx(.015,.093,.020,accent,x,base+.509,.147));
      g.add(bx(.013,.49,.023,secondary,0,base+.235,.180));
      const backTab=bx(.185,.022,.020,accent,0,base+.276,-.186);g.add(backTab);
    } else if(varsity) {
      // Cropped jacket, ribbed stripe hem, contrast sleeves and stitched letterless badge.
      g.add(cyl(.164,.168,.065,secondary,0,base+.06,0));
      g.add(cyl(.169,.170,.013,accent,0,base+.064,0));
      g.add(cyl(.073,.103,.062,secondary,0,base+.553,.007));
      const badge=bx(.078,.079,.018,accent,-.09,base+.409,.162);badge.rotation.z=.118;badge.name='varsity-badge';g.add(badge);
      for(let j=0;j<5;j++)g.add(sph(.013,secondary,0,base+.156+j*.066,.178+j*.006));
    }
    if(!streetwear) g.add(bx(.34,.045,.25,dark,0,base+.025,0));
  }
  [-1,1].forEach(function (sign) {
    if (o.seated) {
      const arm=cyl(.058,.05,.5,varsity?secondary:suit,sign*.27,base+.32,.17);arm.rotation.x=-1.1;
      g.add(arm);g.add(sph(.055,dark,sign*.27,base+.2,.4));return;
    }
    const arm = new THREE.Group(); arm.position.set(sign*.255,1.39,0);
    arm.add(cyl(bomber?.087:varsity?.074:.068,bomber?.075:.05,.44,varsity?secondary:suit,0,-.219,0));
    arm.add(cyl(bomber?.078:.051,bomber?.067:.051,.048,streetwear?secondary:accent,0,-.435,0));
    if(varsity || bomber) arm.add(cyl(bomber?.074:.056,bomber?.074:.056,.014,accent,0,-.417,0));
    if(shell) arm.add(bx(.096,.048,.018,accent,0,-.26,.056));
    arm.add(sph(.047,skin,0,-.477,.004));
    arms.push(arm);g.add(arm);
    const leg = new THREE.Group();leg.position.set(sign*.103,.91,0);
    leg.add(cyl(shell?.102:.088,bomber?.061:varsity?.081:.073,.78,outfit===1?suit:dark,0,-.38,0));
    leg.add(bx(.145,.11,.24,dark,0,-.843,.042));
    leg.add(bx(.148,.024,.244,accent,0,-.889,.043));
    if(outfit===2 || shell)leg.add(bx(shell?.042:.025,shell?.184:.12,shell?.14:.125,suit,sign*.071,-.22,0));
    if(streetwear)leg.add(bx(.108,.022,.077,accent,0,-.781,.086));
    legs.push(leg);g.add(leg);
  });
  g.userData.arms=arms;g.userData.legs=legs;
  const hy = base + 0.77;
  g.add(sph(0.125, skin, 0, hy, 0)); g.add(sph(0.013, dark, -0.045, hy + 0.01, 0.115)); g.add(sph(0.013, dark, 0.045, hy + 0.01, 0.115));
  const helm = d.helmet, hs = d.hair;
  if (helm === 0 || helm === 3) {
    const cap = function (r, tl) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12, 0, Math.PI * 2, 0, tl), hairMat); m.position.set(0, hy + 0.005, -0.005); return m; };
    if (hs === 0) g.add(cap(0.134, Math.PI * 0.55)); if (hs === 1) g.add(cap(0.129, Math.PI * 0.4));
    if (hs === 2) { g.add(cap(0.136, Math.PI * 0.55)); g.add(bx(0.26, 0.28, 0.08, hairMat, 0, hy - 0.1, -0.09)); }
    if (hs === 3) { g.add(cap(0.134, Math.PI * 0.55)); const t = cyl(0.03, 0.02, 0.26, hairMat, 0, hy - 0.08, -0.17); t.rotation.x = 0.35; g.add(t); }
    if (hs === 4) { for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.add(sph(0.05, hairMat, Math.cos(a) * 0.09, hy + 0.1 + (i % 2) * 0.02, Math.sin(a) * 0.09)); } g.add(sph(0.07, hairMat, 0, hy + 0.14, 0)); }
  }
  if (helm > 0) {
    const hm = stdMat(HELMET_COLORS[d.helmetColor], { roughness: 0.25, metalness: 0.3 });
    if (helm === 1) { g.add(sph(0.17, hm, 0, hy + 0.01, -0.005)); g.add(bx(0.26, 0.09, 0.1, stdMat('#0a1118', GLASS_PBR), 0, hy + 0.02, 0.12)); }
    else if (helm === 2) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.165, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hm); m.position.set(0, hy + 0.01, -0.005); g.add(m); }
    else { const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), hm); m.position.set(0, hy + 0.025, -0.005); g.add(m); g.add(bx(0.2, 0.015, 0.12, hm, 0, hy + 0.045, 0.14)); }
  }
  const accessory=d.accessory || 0;
  if(accessory===1 && !o.seated){
    const pack=sph(.155,dark,-.087,base+.301,-.153);pack.scale.set(.91,1.22,.5);
    pack.rotation.z=-.30;pack.name='sling-bag';g.add(pack);
    const zip=bx(.16,.018,.014,accent,-.099,base+.32,-.226);zip.rotation.z=.23;g.add(zip);
    for(const side of [-1,1]){
      const strap=bx(.044,.488,.027,dark,.018,base+.253,side*.184);strap.rotation.z=-.57;g.add(strap);
    }
  } else if(accessory===2){
    const band=new THREE.Mesh(new THREE.TorusGeometry(.102,.013,8,20),dark);
    band.rotation.x=Math.PI/2;band.position.set(0,base+.619,.014);band.name='neck-headphones';g.add(band);
    for(const side of [-1,1]){
      const pad=sph(.052,accent,side*.098,base+.602,.058);pad.scale.set(.77,.93,.71);g.add(pad);
    }
  } else if(accessory===3 && (helm===0 || helm===3)){
    const glasses=new THREE.Group();glasses.name='clear-frame-glasses';g.add(glasses);
    const frame=stdMat('#d4eef2',{metalness:.19,roughness:.26});
    for(const side of [-1,1]){
      const lens=new THREE.Mesh(new THREE.TorusGeometry(.034,.0055,8,18),frame);
      lens.position.set(side*.047,hy+.009,.122);lens.scale.y=.76;glasses.add(lens);
      const stem=bx(.012,.008,.075,frame,side*.088,hy+.013,.087);stem.rotation.y=-side*.21;glasses.add(stem);
    }
    glasses.add(bx(.032,.006,.008,frame,0,hy+.012,.133));
  }
  return g;
}
