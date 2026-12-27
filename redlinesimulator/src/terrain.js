'use strict';
/* ============================================================
   TERRAIN + SKY + TIME OF DAY + POST
   The terrain height function exists twice: in JS (physics, road
   placement) and in GLSL (rendering). Keep both in sync.
   ============================================================ */

const TERR = { A: 20, ox: 0, oz: 0, f0: 0, f1: 0, r0: 2400, r1: 3300, rh: 150, divide: false };

function terrSetup(map) {
  TERR.divide = map.theme === 'divide'; TERR.A = map.hill; TERR.ox = (map.seed * 137) % 1000; TERR.oz = (map.seed * 311) % 1000;
  TERR.f0 = map.flat[0]; TERR.f1 = map.flat[1]; TERR.r0 = map.rim[0]; TERR.r1 = map.rim[1]; TERR.rh = map.rim[2];
}
// The documented district names, minimap and biome dressing share these boundaries.
function divideZone(x) { return x < -810 ? 'coast' : x < 820 ? 'hills' : 'basin'; }
function divideShore(z) { return -2085 + 44 * Math.sin(z * 0.0042) + 29 * Math.sin(z * 0.009); }
function terrH(x, z) {
  const qx = x + TERR.ox, qz = z + TERR.oz;
  let h = 0.55 * Math.sin(qx * 0.0071 + 1.3) * Math.sin(qz * 0.0059 + 0.4) + 0.30 * Math.sin(qx * 0.0163 + qz * 0.0121 + 2.1) + 0.15 * Math.sin(qx * 0.0391 - qz * 0.0337 + 0.7);
  if (TERR.divide) {
    const shore = divideShore(z), shoreFade = smoothstep(shore - 180, shore + 74, x);
    const inland = smoothstep(-1020, -435, x), dry = smoothstep(490, 1140, x), hillCountry = inland * (1 - dry);
    const ridge = (0.53 + 0.47 * Math.sin(x * 0.0026 + z * 0.00145)) * (0.69 + 0.31 * Math.cos(z * 0.0034 - x * 0.002));
    const west = lerp(-34, 3.8, shoreFade);
    const dryBed = 24 + 7 * Math.sin(z * 0.0044 + x * 0.002) + 3 * Math.sin(x * 0.013);
    h = lerp(west, dryBed, dry) + hillCountry * (19 + 48 * ridge) + h * TERR.A * (0.04 + 0.33 * hillCountry + 0.14 * dry);
    const edge = smoothstep(TERR.r0, TERR.r1, Math.hypot(x, z));
    return h + TERR.rh * edge * edge * shoreFade;
  }
  h *= TERR.A;
  const d = Math.sqrt(x * x + z * z);
  if (TERR.f1 > 0) h *= smoothstep(TERR.f0, TERR.f1, d);
  const t = smoothstep(TERR.r0, TERR.r1, d); h += TERR.rh * t * t;
  return h;
}
function terrNormal(x, z, out) {
  const e = 1.5, hx = terrH(x + e, z) - terrH(x - e, z), hz = terrH(x, z + e) - terrH(x, z - e);
  const l = Math.sqrt(hx * hx + 4 * e * e + hz * hz);
  out.x = -hx / l; out.y = 2 * e / l; out.z = -hz / l; return out;
}

const NIGHT = { value: 0 }; // shared uniform: 0 day, 1 night (window lights, lamps)

const GLSL_H = '\
uniform vec2 uCenter; uniform float uA; uniform vec2 uOff; uniform vec2 uFlat; uniform vec3 uRim; uniform float uRange; uniform float uDivide;\n\
float terrH(vec2 p){\n\
  vec2 q = p + uOff;\n\
  float h = 0.55*sin(q.x*0.0071+1.3)*sin(q.y*0.0059+0.4) + 0.30*sin(q.x*0.0163+q.y*0.0121+2.1) + 0.15*sin(q.x*0.0391-q.y*0.0337+0.7);\n\
  if (uDivide > 0.5) {\n\
    float shore = -2085.0 + 44.0*sin(p.y*0.0042) + 29.0*sin(p.y*0.009);\n\
    float ss = smoothstep(shore-180.0, shore+74.0, p.x);\n\
    float inland = smoothstep(-1020.0,-435.0,p.x), dry = smoothstep(490.0,1140.0,p.x), hills = inland*(1.0-dry);\n\
    float ridge = (0.53+0.47*sin(p.x*0.0026+p.y*0.00145))*(0.69+0.31*cos(p.y*0.0034-p.x*0.002));\n\
    float dryBed = 24.0+7.0*sin(p.y*0.0044+p.x*0.002)+3.0*sin(p.x*0.013);\n\
    h = mix(mix(-34.0,3.8,ss),dryBed,dry)+hills*(19.0+48.0*ridge)+h*uA*(0.04+0.33*hills+0.14*dry);\n\
    float edge = smoothstep(uRim.x,uRim.y,length(p)); return h+uRim.z*edge*edge*ss;\n\
  }\n\
  h *= uA;\n\
  float d = length(p);\n\
  if (uFlat.y > 0.0) h *= smoothstep(uFlat.x, uFlat.y, d);\n\
  float t = smoothstep(uRim.x, uRim.y, d); h += uRim.z*t*t;\n\
  return h;\n\
}\n\
vec2 terrWarp(vec2 uv){ vec2 a = abs(uv); vec2 f = a*(0.12+0.88*a*a); return sign(uv)*f*uRange; }\n';

const GLSL_NOISE = '\
float th(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }\n\
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(th(i),th(i+vec2(1.,0.)),f.x), mix(th(i+vec2(0.,1.)),th(i+vec2(1.,1.)),f.x), f.y); }\n';

function terrainGeometry(quality) {
  const N = quality === 0 ? 112 : quality === 1 ? 152 : 192, nv = (N + 1) * (N + 1), pos = new Float32Array(nv * 3), idx = new Uint16Array(N * N * 6);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const k = (j * (N + 1) + i) * 3; pos[k] = i / N * 2 - 1; pos[k + 1] = j / N * 2 - 1; pos[k + 2] = 0; }
  let q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function makeTerrain(map, quality) {
  const geometries = [];
  function geometryFor(q) { q = q === 0 || q === 1 ? q : 2; return geometries[q] || (geometries[q] = terrainGeometry(q)); }
  const P = map.pal;
  const U = {
    uCenter: { value: new THREE.Vector2() }, uA: { value: TERR.A }, uOff: { value: new THREE.Vector2(TERR.ox, TERR.oz) }, uFlat: { value: new THREE.Vector2(TERR.f0, TERR.f1) },
    uRim: { value: new THREE.Vector3(TERR.r0, TERR.r1, TERR.rh) }, uRange: { value: 3300 },
    uColA: { value: lin(P.gA) }, uColB: { value: lin(P.gB) }, uRock: { value: lin(P.rock) }, uSnow: { value: lin(P.snow) }, uSnowLine: { value: P.snowLine },
    uSand: { value: map.theme === 'desert' ? 1 : 0 }, uDivide: { value: TERR.divide ? 1 : 0 },
    uDivideCoast: { value: lin('#af9e81') }, uDivideBeach: { value: lin('#e6cda5') }, uDivideBasin: { value: lin('#c59765') }
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, metalness: 0 });
  mat.onBeforeCompile = function (sh) {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_H + 'varying vec3 vTW; varying vec3 vTN;')
      .replace('#include <beginnormal_vertex>',
        'vec2 tOff = terrWarp(position.xy); vec2 tW = tOff + uCenter; float tH = terrH(tW);\n' +
        'float te = 2.0; float thx = terrH(tW+vec2(te,0.))-terrH(tW-vec2(te,0.)); float thz = terrH(tW+vec2(0.,te))-terrH(tW-vec2(0.,te));\n' +
        'vec3 objectNormal = normalize(vec3(-thx/(2.*te), 1.0, -thz/(2.*te))); vTW = vec3(tW.x, tH, tW.y); vTN = objectNormal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(tW.x, tH, tW.y);'); // world-space vertices: heights and positions use the same point
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_NOISE + 'varying vec3 vTW; varying vec3 vTN; uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uRock; uniform vec3 uSnow; uniform float uSnowLine; uniform float uSand; uniform float uDivide; uniform vec3 uDivideCoast; uniform vec3 uDivideBeach; uniform vec3 uDivideBasin;')
      .replace('#include <color_fragment>',
        'vec3 tnn = normalize(vTN); vec2 tp = vTW.xz;\n' +
        'float n1 = tn(tp*0.011), n2 = tn(tp*0.085), n3 = tn(tp*0.7), n4 = tn(tp*2.6);\n' +
        'vec3 tc = mix(uColA, uColB, smoothstep(0.3,0.7,n1)); tc *= 0.86 + 0.26*n2 + 0.1*(n3-0.5) + 0.12*(n4-0.5);\n' +
        'if (uDivide > 0.5) { float shore = -2085.0+44.0*sin(tp.y*0.0042)+29.0*sin(tp.y*0.009); float beach = 1.0-smoothstep(shore+88.0,shore+142.0,tp.x); float town = 1.0-smoothstep(-1070.0,-700.0,tp.x); float dry = smoothstep(540.0,1090.0,tp.x+(n1-0.5)*160.0); vec3 coast = mix(uDivideCoast,uDivideBeach,beach); tc = mix(tc,coast*(0.86+0.27*n2),town); tc = mix(tc,uDivideBasin*(0.79+0.34*n2+0.08*sin(tp.x*0.52+tp.y*0.2+n1*10.0)),dry); float pan = 1.0-smoothstep(0.72,1.1,length((tp-vec2(1885.0,-595.0))/vec2(213.0,207.0))+(n1-0.5)*0.23); tc = mix(tc,uDivideBeach*(1.11+0.13*n2),pan*0.86); }\n' +
        'if (uSand > 0.5) { float rip = sin((tp.x*0.9 + tp.y*0.35) + n1*12.0)*0.5+0.5; tc *= 0.93 + 0.1*rip; }\n' +
        'float slope = 1.0 - tnn.y; float rockM = smoothstep(0.14, 0.34, slope + (n2-0.5)*0.12);\n' +
        'tc = mix(tc, uRock*(0.75+0.4*n2), rockM);\n' +
        'float snowM = smoothstep(uSnowLine, uSnowLine+22.0, vTW.y + (n2-0.5)*9.0) * (1.0 - smoothstep(0.3, 0.55, slope));\n' +
        'tc = mix(tc, uSnow, snowM);\n' +
        'diffuseColor.rgb = tc;');
  };
  const mesh = new THREE.Mesh(geometryFor(quality), mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  mesh.userData.update = function (x, z) { U.uCenter.value.set(Math.round(x / 25) * 25, Math.round(z / 25) * 25); };
  mesh.userData.setQuality = function (q) { mesh.geometry = geometryFor(q); };
  mesh.userData.dispose = function () { geometries.forEach(function (g) { g.dispose(); }); mat.dispose(); };
  return mesh;
}

/* ------------------------------- SKY ------------------------------- */
const SKY_FRAG = `
uniform vec3 uAhead; uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uMoonDir; uniform float uNight; uniform float uCloud; uniform float uTime; uniform vec3 uCloudCol;
varying vec3 vDir;
float sh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float sn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(sh(i),sh(i+vec2(1.,0.)),f.x), mix(sh(i+vec2(0.,1.)),sh(i+vec2(1.,1.)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*sn(p); p*=2.03; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uBot, uTop, pow(h, 0.5));
  col = mix(uBot, col, smoothstep(-0.04, 0.12, d.y));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (pow(sd, 1100.0) * 6.0 + pow(sd, 18.0) * 0.35 + pow(sd, 4.0) * 0.08);
  float md = max(dot(d, uMoonDir), 0.0); col += vec3(0.75,0.85,1.0) * pow(md, 1500.0) * 2.2 * uNight;
  // Two low lobes: diffuse amber skyglow and a narrower bright horizon.
  float forward = max(0., dot(d, uAhead));
  float band = (d.y - .034);
  float haze = exp(-band*band*58.) * pow(forward, 4.);
  float core = exp(-band*band*460.) * pow(forward, 16.);
  vec3 amber = (vec3(.205,.056,.012)*haze + vec3(.51,.198,.043)*core)*uNight;
  col += amber;
  vec2 cp = d.xz / (max(d.y,0.) + 0.22) * 1.1 + vec2(uTime*0.006, uTime*0.002);
  float cl = smoothstep(0.48, 0.82, fbm(cp)) * smoothstep(0.02, 0.2, d.y) * uCloud;
  vec3 cc = mix(uCloudCol, uCloudCol*vec3(1.0,0.95,0.9) + uSunCol*0.25*pow(sd,3.0), 1.0-uNight);
  col = mix(col, cc + amber*.68, cl*.9);
  vec2 sp = floor(vec2(atan(d.z, d.x)*210.0, d.y*210.0)); float star = step(0.9975, sh(sp)) * uNight * smoothstep(0.08, 0.4, d.y) * (1.0 - cl);
  col += vec3(star);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`;

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uAhead: { value: new THREE.Vector3(0,0,1) },
      uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uCloud: { value: 0.5 }, uTime: { value: 0 }, uCloudCol: { value: new THREE.Color() }
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: SKY_FRAG
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(4500, 32, 16), mat);
  m.renderOrder = -10; m.frustumCulled = false; return m;
}

/* -------------------------- TIME OF DAY -------------------------- */
const _sd = new THREE.Vector3();
function applyTimeOfDay(w, hours, camPos) {
  const map = w.map, P = map.pal, ang = (hours - 6) / 12 * Math.PI;
  _sd.set(Math.cos(ang) * 0.85, Math.sin(ang), 0.4).normalize();
  const elev = _sd.y, day = smoothstep(-0.1, 0.3, elev), tw = Math.exp(-Math.pow((elev - 0.03) / 0.17, 2));
  const harbor = map.id === 'harbor';
  const dayTop = lin(P.dayTop), dayBot = lin(P.dayBot), nTop = lin('#04091c'), nBot = lin(harbor?'#24365a':'#1c2b4c'), tTop = lin(harbor?'#514a89':'#34346e'), tBot = lin(harbor?'#ff8e9c':'#ff8a55');
  const top = nTop.clone().lerp(dayTop, day).lerp(tTop, tw * 0.55);
  const bot = nBot.clone().lerp(dayBot, day).lerp(tBot, tw * 0.75);
  const su = w.sky.material.uniforms;
  su.uTop.value.copy(top); su.uBot.value.copy(bot); su.uSunDir.value.copy(_sd);
  const sunCol = lin('#fff3e0').lerp(lin('#ff8f45'), clamp(tw * 1.2, 0, 1)); su.uSunCol.value.copy(sunCol).multiplyScalar(smoothstep(-0.08, 0.05, elev));
  su.uMoonDir.value.set(-.55 - _sd.x * .6, Math.max(.35, -_sd.y), .42).normalize();
  w.moon.position.copy(su.uMoonDir.value).multiplyScalar(300);
  su.uNight.value = 1 - day; su.uCloud.value = map.cloud;
  su.uCloudCol.value.copy(lin('#253861')).lerp(lin('#ffffff'), day).lerp(bot, .25);
  w.sun.color.copy(sunCol); w.sun.intensity = map.sunI * smoothstep(-0.02, 0.38, elev);
  w.sunDir = _sd.clone();
  const night = 1 - day;
  w.hemi.color.copy(top).lerp(lin('#ffffff'), 0.35).lerp(lin('#92acdf'), night * .8);
  w.hemi.groundColor.copy(lin(P.gA)).multiplyScalar(0.5).lerp(lin('#414b67'), night * .84);
  w.hemi.intensity = lerp(harbor ? .80 : .72, map.ambI, day);
  w.moon.intensity = .68 * night;
  w.horizon.intensity = .46 * night;
  if (w.environments) w.scene.environment = night > .5 ? w.environments.midnight : w.environments.day;
  if (w.roadMesh) w.roadMesh.material.emissiveIntensity = 0.26 * night * night;
  w.night = 1 - day; NIGHT.value = clamp((1 - day) * 1.15 - 0.08, 0, 1);
  w.scene.fog.color.copy(bot).multiplyScalar(0.92 + 0.08 * day);
  w.scene.fog.density = map.fog * (1 + night * 0.12 + tw * 0.2);
  w.exposure = lerp(1.55, 1.0, day) * (1 + tw * 0.1);
  w.envScale = lerp(.86, 1.0, day);
  (w.envMats || []).forEach(function (m) { m.envMapIntensity = 0.4 * w.envScale; });
  CarMats.forEach(function (m) { if (m.userData.carEnv !== false) m.envMapIntensity = (m.userData.envBase || (m.userData.envBase = m.envMapIntensity)) * w.envScale; });
}

/* ------------------------------ POST ------------------------------ */
const FinalShader = {
  uniforms: {
    tDiffuse:{value:null}, uExp:{value:1}, uVig:{value:.35}, uSat:{value:1.08},
    tDepth:{value:null}, tCars:{value:null}, uToPrevious:{value:null},
    uShutter:{value:0}, uPixel:{value:null}
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uExp, uVig, uSat;
    varying vec2 vUv;
    #ifdef CAMERA_MOTION
      uniform highp sampler2D tDepth;
      uniform sampler2D tCars;
      uniform mat4 uToPrevious;
      uniform float uShutter;
      uniform vec2 uPixel;
      vec3 cameraBlur(vec3 center) {
        if (uShutter<=0. || texture2D(tCars,vUv).r>.01) return center;
        float depth = texture2D(tDepth,vUv).x;
        // Current device depth reconstructs this pixel's 3D position. Project
        // it into the previous frame without sampling any previous colors.
        vec4 prev = uToPrevious * vec4(vec3(vUv,depth)*2.-1.,1.);
        if (prev.w<=.001) return center;
        vec2 motion = (.5*prev.xy/prev.w+.5-vUv)*uShutter;
        float pixels = length(motion/uPixel);
        if (pixels<.55) return center;
        motion *= min(1.,24./pixels);
        vec3 sum = center;
        float weight = 1.;
        // Stop the trail at silhouettes. A difference in reciprocal depth
        // catches foreground crossings even for distant, near-white Z values.
        for (int i=1;i<=8;i++) {
          float t = float(i)/8.;
          vec2 uv = vUv+motion*t;
          if (any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) break;
          if (texture2D(tCars,uv).r>.01) break;
          float other = texture2D(tDepth,uv).x;
          float delta = abs(other-depth)/max(.00005,1.-depth);
          if (delta>.22) break;
          float w = (1.-.55*t)*(1.-smoothstep(.075,.22,delta));
          sum += texture2D(tDiffuse,uv).rgb*w;
          weight += w;
        }
        return mix(center,sum/weight,smoothstep(.55,1.6,pixels));
      }
    #endif
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec3 col = texture2D(tDiffuse,vUv).rgb;
      #ifdef CAMERA_MOTION
        col = cameraBlur(col);
      #endif
      col = aces(col*uExp);
      float l = dot(col,vec3(.2126,.7152,.0722));
      col = mix(vec3(l),col,uSat);
      float r = length(vUv-.5);
      col = pow(max(col,vec3(0.)),vec3(1./2.2))*(1.-uVig*r*r*1.5);
      gl_FragColor = vec4(col,1.);
    }`
};

// The only extra draw pass is the visible vehicle silhouettes. The world
// depth already resolved by RenderPass supplies both occlusion and velocity.
function makeCameraMotion(composer, fin, gl2) {
  const u = fin.uniforms, target = composer.readBuffer;
  target.depthTexture = new THREE.DepthTexture(target.width,target.height,THREE.UnsignedIntType);
  u.tDepth.value = target.depthTexture;
  const mask = new THREE.WebGLRenderTarget(1,1,{
    format:gl2 ? THREE.RedFormat : THREE.RGBAFormat, depthBuffer:false, stencilBuffer:false
  });
  u.tCars.value = mask.texture;
  u.uPixel.value = new THREE.Vector2();
  u.uToPrevious.value = new THREE.Matrix4();
  fin.material.defines.CAMERA_MOTION = 1;
  const silhouette = new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,side:THREE.DoubleSide, toneMapped:false,
    uniforms:{tDepth:u.tDepth,uPixel:u.uPixel},
    vertexShader:`void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`
      uniform highp sampler2D tDepth;
      uniform vec2 uPixel;
      void main(){
        float z = texture2D(tDepth,gl_FragCoord.xy*uPixel).x;
        if (gl_FragCoord.z > z+.000004) discard;
        gl_FragColor = vec4(1.);
      }`
  });
  const layer = 29, tagged = new WeakSet(), clear = new THREE.Color();
  function tag(root) {
    if (tagged.has(root)) return;
    root.traverse(o=>{
      if (o.isMesh && o.material.depthWrite!==false) o.layers.enable(layer);
    });
    tagged.add(root);
  }
  const current = new THREE.Matrix4(), previous = new THREE.Matrix4();
  const lastEye = new THREE.Vector3(), lastRotation = new THREE.Quaternion();
  let scene, camera, lastScene, lastCamera, lastMode, lastFov, valid = false;
  const pass = {
    enabled:false, needsSwap:false,
    setSize(w,h) {
      mask.setSize(Math.max(1,Math.floor(w)),Math.max(1,Math.floor(h)));
      u.uPixel.value.set(1/mask.width,1/mask.height);
      valid = false;
    },
    prepare(sc,cam,dt,mode) {
      scene = sc; camera = cam;
      pass.enabled = false;
      u.uShutter.value = 0;
      if (mode==null || !(dt>0 && dt<.1)) { lastMode=null; valid=false; return; }
      cam.updateMatrixWorld(true);
      current.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
      const travel = lastEye.distanceToSquared(cam.position);
      const rotation = Math.abs(lastRotation.dot(cam.quaternion));
      if (valid && lastScene===sc && lastCamera===cam && lastMode===mode &&
          travel<144 && rotation>.965 && Math.abs(lastFov-cam.fov)<8 && !previous.equals(current)) {
        // Compose in JS double precision before converting to GPU floats.
        u.uToPrevious.value.copy(current).invert().premultiply(previous);
        u.uShutter.value = Math.min(1,1/(110*dt));
        pass.enabled = true;
      }
      valid = false; // commit history only after a successful main render
      lastScene = sc; lastCamera = cam; lastMode = mode;
    },
    commit() {
      if (lastMode==null || !camera) return;
      previous.copy(current);
      lastEye.copy(camera.position); lastRotation.copy(camera.quaternion); lastFov = camera.fov;
      valid = true;
    },
    render(renderer) {
      for (const o of scene.children) if (o.visible && o.userData.api && o.userData.api.dims) tag(o);
      for (const o of camera.children) if (o.visible && o.name==='redline-cockpit') tag(o);
      const saved = renderer.getRenderTarget(), layers = camera.layers.mask;
      const background = scene.background, override = scene.overrideMaterial;
      const shadows = renderer.shadowMap.autoUpdate, auto = renderer.autoClear, alpha = renderer.getClearAlpha();
      renderer.getClearColor(clear);
      try {
        renderer.shadowMap.autoUpdate = false;
        camera.layers.set(layer);
        scene.background = null; scene.overrideMaterial = silhouette;
        renderer.setRenderTarget(mask);
        renderer.autoClear = false;
        renderer.setClearColor(0,0); renderer.clear(true,false,false);
        renderer.render(scene,camera);
      } finally {
        renderer.setClearColor(clear,alpha); renderer.autoClear = auto;
        renderer.setRenderTarget(saved);
        scene.background = background; scene.overrideMaterial = override;
        camera.layers.mask = layers;
        renderer.shadowMap.autoUpdate = shadows;
      }
    },
    dispose(){ mask.dispose(); silhouette.dispose(); }
  };
  return pass;
}

// r128's bloom pass defaults to normalized 8-bit intermediates, even when
// the composer is half-float. Keep the highlights linear until FinalShader.
function configureHDRBloom(pass) {
  const targets = [pass.renderTargetBright, ...pass.renderTargetsHorizontal, ...pass.renderTargetsVertical];
  for (const target of targets) {
    target.texture.type = THREE.HalfFloatType;
    target.texture.encoding = THREE.LinearEncoding;
    target.depthBuffer = false;
  }
  // Include saturated lights without letting ordinary white surfaces bloom.
  // Extract only the excess energy, with a soft knee to avoid popping.
  pass.threshold = 1.12;
  pass.highPassUniforms.smoothWidth.value = .24;
  pass.materialHighPassFilter.fragmentShader = `
    uniform sampler2D tDiffuse;
    uniform float luminosityThreshold, smoothWidth;
    varying vec2 vUv;
    void main() {
      vec3 c = max(texture2D(tDiffuse,vUv).rgb,vec3(0.));
      float peak = max(max(c.r,c.g),c.b);
      float brightness = mix(dot(c,vec3(.2126,.7152,.0722)),peak,.63);
      float excess = brightness-luminosityThreshold;
      float knee = clamp(excess+smoothWidth,0.,2.*smoothWidth);
      float energy = max(excess,knee*knee/(4.*smoothWidth));
      gl_FragColor = vec4(c*(energy/max(brightness,.0001)),1.);
    }`;
  // The pass sums five weighted mip levels. Ignore the accumulated alpha
  // so that the strength scales the blurred radiance exactly once.
  pass.materialCopy.blending = THREE.CustomBlending;
  pass.materialCopy.blendSrc = THREE.OneFactor;
  pass.materialCopy.blendDst = THREE.OneFactor;
  pass.materialCopy.blendSrcAlpha = THREE.ZeroFactor;
  pass.materialCopy.blendDstAlpha = THREE.OneFactor;
}

function hdrSceneTarget(renderer,q) {
  const gl2 = renderer.capabilities.isWebGL2;
  const has = name => renderer.extensions.has(name);
  if (gl2 ? !has('EXT_color_buffer_float') && !has('EXT_color_buffer_half_float') :
      !has('OES_texture_half_float') || !has('OES_texture_half_float_linear') || !has('EXT_color_buffer_half_float')) return null;
  const opts = {type:THREE.HalfFloatType,format:THREE.RGBAFormat,encoding:THREE.LinearEncoding};
  if (gl2) {
    const gl = renderer.getContext();
    const counts = gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES) || [];
    const samples = Array.from(counts).find(n=>n>1 && n<=(q>=2?4:2));
    if (samples) {
      const target = new THREE.WebGLMultisampleRenderTarget(4,4,opts);
      target.samples = samples;
      return target;
    }
  }
  return new THREE.WebGLRenderTarget(4,4,opts);
}

const Post = {
  on: false, composer: null, bloom: null, fin: null, rp: null, motion: null,
  init: function (renderer, scene, camera, w, h, pr, q) {
    this.dispose();
    try {
      if (!THREE.EffectComposer || !THREE.UnrealBloomPass || !THREE.RenderPass || !THREE.ShaderPass) return false;
      const rt = hdrSceneTarget(renderer,q);
      if (!rt) return false;
      const c = this.composer = new THREE.EffectComposer(renderer, rt);
      c.setPixelRatio(pr); c.setSize(w, h);
      this.rp = new THREE.RenderPass(scene, camera); c.addPass(this.rp);
      this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(Math.max(64, w >> 1), Math.max(64, h >> 1)), 0.5, 0.65, 1.0);
      configureHDRBloom(this.bloom);
      c.addPass(this.bloom);
      this.fin = new THREE.ShaderPass(FinalShader);
      this.fin.renderToScreen = true;
      // No intermediate swaps. The scene, bloom and final resolve always
      // share the same HDR read buffer and its matching depth attachment.
      this.fin.needsSwap = false;
      if (q>=2 && (renderer.capabilities.isWebGL2 || renderer.extensions.has('WEBGL_depth_texture'))) {
        this.motion = makeCameraMotion(c,this.fin,renderer.capabilities.isWebGL2);
        c.addPass(this.motion);
      }
      c.addPass(this.fin);
      this.on = true; return true;
    } catch (e) { this.dispose(); if (window.console) console.error('post init failed', e); return false; }
  },
  resize: function (w, h, pr) { if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); if (this.bloom) this.bloom.setSize(Math.max(64, w >> 1), Math.max(64, h >> 1)); } },
  setCamera: function (scene, camera) { if (this.rp) { this.rp.scene = scene; this.rp.camera = camera; } },
  dispose: function () {
    this.on = false;
    const c = this.composer, b = this.bloom;
    if (b) {
      b.dispose();
      for (const m of [b.materialHighPassFilter,b.compositeMaterial,b.materialCopy,b.basic,...b.separableBlurMaterials]) m.dispose();
    }
    if (this.motion) this.motion.dispose();
    if (this.fin) this.fin.material.dispose();
    if (c) {
      c.renderTarget1.dispose(); c.renderTarget2.dispose();
      c.copyPass.material.dispose();
    }
    this.composer = this.bloom = this.fin = this.rp = this.motion = null;
  }
};
