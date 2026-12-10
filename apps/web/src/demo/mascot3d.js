/*
 * QEEP mascot in Three.js, extracted from qeep-v2x1.html (script lines 3324-3964).
 *
 * Geometry is built in code from the turnaround reference: a thick ring with a rounded section, an
 * oval-section shackle, an amber tail fixed to the front face, and two eyes. A small "director"
 * decides where the mascot is; while the hero opens into the vault chapter the canvas covers the
 * viewport and the mascot is zoomed until its hole fills the screen.
 *
 * Optional by design: if the import, WebGL, or anything here fails, the inline SVG mascots stay on
 * screen and the rest of the page is unaffected (DESIGN_SYSTEM.md section 8).
 */
let started = false;

export function startMascot() {
if (started) return;
started = true;
const Q = window.QEEP;
const canvas = document.getElementById('mascotCanvas'), fxLayer = document.getElementById('fxLayer');
const scene = document.getElementById('scene'), vault = document.getElementById('drip');
if (!Q || !Q.stage || !canvas || !fxLayer || !scene) return;

const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
const FINE = window.matchMedia('(hover: hover) and (pointer: fine)');

/* Camera: a world window 3.2 units tall at zoom 1 (body radius = 1 unit). */
const WORLD_H = 3.2, FOV = 22, ELEV = 0.14;
const DIST = WORLD_H / (2 * Math.tan(FOV * Math.PI / 360));
const WATCH_YAW = -0.33, ZOOM_END = 0.8;
const POSE = { hero: { yaw: -0.49, shadow: 1 }, dial: { yaw: -0.14, shadow: 0 }, guard: { yaw: -0.3, shadow: 1 }, outro: { yaw: -0.2, shadow: 0 } };
const GUARD = [{ yaw: -0.3, gx: 0.95, gy: 0.18 }, { yaw: -0.1, gx: 0.95, gy: -0.35 }, { yaw: 0.26, gx: 0.9, gy: -0.45 }];

function webglOk() {
  try { const c = document.createElement('canvas'); return !!(window.WebGL2RenderingContext && c.getContext('webgl2')); } catch (e) { return false; }
}
function withTimeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]); }
/* three@0.164.1 is self-hosted from npm (DR-03) and loaded as its own chunk, so the page never waits for it. */
async function loadThree() {
  const m = await withTimeout(import('three'), 15000);
  Q.threeLoaded = true;
  return m;
}
const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const backOut = v => { const c = 1.55, t = Math.max(0, Math.min(1, v)) - 1; return 1 + (c + 1) * t * t * t + c * t * t; };
const damp = (cur, to, lambda, dt) => cur + (to - cur) * (1 - Math.exp(-lambda * dt));

function build(THREE) {
  const renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping || THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 40);
  camera.position.set(0, DIST * Math.sin(ELEV), DIST * Math.cos(ELEV));
  camera.lookAt(0, 0, 0);

  /* ----- procedural textures (no external files) ----- */
  function grainTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), img = g.createImageData(256, 256);
    let s = 1234567;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const v = 96 + ((s >>> 16) & 127);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return t;
  }
  function blobTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.55)'); grd.addColorStop(0.7, 'rgba(255,255,255,.14)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  /* ----- geometry ----- */
  // Ring with a superellipse cross-section and analytic normals: no seam on the front or the back.
  function ringGeometry(M, a, b, n, U, V) {
    const pos = [], nor = [], uv = [], idx = [], e = 2 / n;
    for (let i = 0; i <= U; i++) {
      const ph = i / U * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
      for (let j = 0; j <= V; j++) {
        const t = j / V * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), ac = Math.abs(c), as = Math.abs(s);
        const sx = a * Math.sign(c) * Math.pow(ac, e), sz = b * Math.sign(s) * Math.pow(as, e);
        let nx = Math.sign(c) * Math.pow(ac, 2 - e) / a, nz = Math.sign(s) * Math.pow(as, 2 - e) / b;
        const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        const r = M + sx;
        pos.push(r * cp, r * sp, sz); nor.push(nx * cp, nx * sp, nz); uv.push(i / U, j / V);
      }
    }
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const A = i * (V + 1) + j, B = (i + 1) * (V + 1) + j, C = B + 1, D = A + 1;
      idx.push(A, B, D, B, C, D);
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(idx);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }
  // Box with rounded edges and smooth normals.
  function roundedBox(w, h, d, r, sw, sh, sd) {
    const g = new THREE.BoxGeometry(w, h, d, sw, sh, sd), p = g.attributes.position, n = g.attributes.normal;
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, v = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      q.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
      v.sub(q).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, q.x + v.x * r, q.y + v.y * r, q.z + v.z * r);
    }
    return g;
  }
  class ShackleCurve extends THREE.Curve {
    constructor(hw, y0, y1) { super(); this.hw = hw; this.y0 = y0; this.y1 = y1; this.leg = y1 - y0; this.total = 2 * this.leg + Math.PI * hw; }
    getPoint(t, target) {
      const o = target || new THREE.Vector3(), s = t * this.total;
      if (s <= this.leg) return o.set(-this.hw, this.y0 + s, 0);
      if (s >= this.total - this.leg) return o.set(this.hw, this.y1 - (s - (this.total - this.leg)), 0);
      const a = Math.PI - (s - this.leg) / this.hw;
      return o.set(Math.cos(a) * this.hw, this.y1 + Math.sin(a) * this.hw, 0);
    }
  }

  /* ----- materials ----- */
  const grain = grainTexture();
  const grainBody = grain; grainBody.repeat.set(2, 1);
  const grainShackle = grain.clone(); grainShackle.repeat.set(1.5, 0.5); grainShackle.needsUpdate = true;
  const navy = { color: 0x111f35, roughness: 0.64, metalness: 0, bumpScale: 0.55, sheen: 0.45, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x4f6289), envMapIntensity: 0.6 };
  const bodyMat = new THREE.MeshPhysicalMaterial(Object.assign({ bumpMap: grainBody }, navy));
  const shackleMat = new THREE.MeshPhysicalMaterial(Object.assign({ bumpMap: grainShackle }, navy));
  const tailMat = new THREE.MeshPhysicalMaterial({ color: 0xf4b23e, roughness: 0.4, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.7 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xfbf6ea, roughness: 0.6, metalness: 0, envMapIntensity: 0.3, emissive: 0xfbf6ea, emissiveIntensity: 0.16 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x101d32, roughness: 0.38, metalness: 0, envMapIntensity: 0.5 });

  /* ----- the character ----- */
  const M = 0.665, A = 0.335, B = 0.33;
  const rig = new THREE.Group();          // pose: yaw, nod, settle
  const body = new THREE.Mesh(ringGeometry(M, A, B, 2.2, 128, 64), bodyMat);
  body.castShadow = true; body.receiveShadow = true; rig.add(body);

  const shackleGeo = new THREE.TubeGeometry(new ShackleCurve(0.44, 0.6, 1.07), 96, 0.133, 28, false);
  shackleGeo.scale(1, 1, 1.39);          // oval section, deeper than wide, as in the side views
  const shackle = new THREE.Mesh(shackleGeo, shackleMat);
  shackle.castShadow = true; shackle.receiveShadow = true; rig.add(shackle);

  const tail = new THREE.Mesh(roundedBox(0.8, 0.3, 0.26, 0.08, 40, 16, 14), tailMat);
  tail.position.set(0.476, -0.557, 0.265); tail.rotation.z = -0.86;   // fixed to the lower right of the front face
  tail.castShadow = true; tail.receiveShadow = true; rig.add(tail);

  const EX = 0.093, EY = 0.165, EZ = 0.034, EYE_Y = 0.59, EYE_Z = B - 0.012;
  const ball = new THREE.SphereGeometry(1, 40, 28);
  function makeEye(x) {
    const g = new THREE.Group(); g.position.set(x, EYE_Y, EYE_Z);
    const white = new THREE.Mesh(ball, eyeMat); white.scale.set(EX, EY, EZ); white.receiveShadow = true; g.add(white);
    const pupil = new THREE.Mesh(ball, pupilMat); pupil.scale.set(0.045, 0.056, 0.012); g.add(pupil);
    const cheek = new THREE.Mesh(ball, eyeMat); g.add(cheek);
    rig.add(g);
    return { g: g, pupil: pupil, cheek: cheek, gx: 0.28, gy: 0 };
  }
  const eyes = [makeEye(-0.2), makeEye(0.2)];
  function placeEye(e, smile, lid) {
    const px = e.gx * 0.034, py = 0.012 + e.gy * 0.06;
    const z = EZ * Math.sqrt(Math.max(0.08, 1 - (px / EX) * (px / EX) - (py / EY) * (py / EY)));
    e.pupil.position.set(px, py, z - 0.004);
    e.cheek.visible = smile > 0.03;
    e.cheek.scale.set(0.058, 0.056 * (0.5 + 0.5 * smile), 0.015);
    e.cheek.position.set(px * 0.6, py - (0.1 - 0.056 * smile), z);
    e.g.scale.y = lid;
  }
  world.add(rig);

  /* ----- ground: soft contact shadow, no visible plane ----- */
  const blob = blobTexture(), blobs = [];
  function shadowBlob(w, d, opacity, x, z) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blob, color: 0x4a3410, transparent: true, opacity: opacity, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, -1.0, z); m.renderOrder = -1; m.userData.base = opacity; world.add(m); blobs.push(m);
  }
  shadowBlob(2.5, 1.2, 0.34, 0.1, 0.05);
  shadowBlob(1.5, 0.46, 0.5, 0.02, 0.02);

  /* ----- hero card: a clay slab that leans on the mascot -----
     The slab is real geometry, lit like the mascot. Its flat face is drawn as a hole in the
     canvas, and the live HTML card shows through it, warped onto the face every frame. The
     text stays sharp and the buttons stay real buttons. Without WebGL the card is plain CSS. */
  const cardEl = document.getElementById('heroCard'), stageEl = cardEl ? cardEl.parentNode : null;
  const CARD = { x: 0.6, z: 0.9, t: 0.2, r: 0.085, inset: 0.055, lean: 0.15, fore: 0.44, fall: 0.52, end: 1.55, thunk: 0.157 };
  const cardMat = new THREE.MeshPhysicalMaterial({ color: 0xbfc6d3, roughness: 0.62, metalness: 0, envMapIntensity: 0.5, transparent: true, toneMapped: false });
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: THREE.NoBlending, toneMapped: false });
  const cardRoot = new THREE.Group(), cardTilt = new THREE.Group(), cardShade = new THREE.Group();
  cardTilt.rotation.order = 'YXZ'; cardRoot.add(cardTilt); cardRoot.visible = false; world.add(cardRoot);
  const slab = new THREE.Mesh(new THREE.BufferGeometry(), [cardMat, holeMat]); cardTilt.add(slab);
  const cardBlobs = [[1.5, 1.0, 0.36], [1.1, 0.34, 0.5]].map(function (b) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob, color: 0x4a3410, transparent: true, opacity: b[2], depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = -1; m.userData = { w: b[0], d: b[1], base: b[2] }; cardShade.add(m); return m;
  });
  cardShade.visible = false; world.add(cardShade);
  const card = { W: 0, H: 0, w: 0, h: 0, yaw: -0.3, dirty: true, tint: false, t0: -1, arm: 0, last: '', cy: 0, kick: 0, hit: false, lift: 0, lean: CARD.lean, roll: 0 };

  // Rounded box with most of its segments in the rounded rim. Group 0 is the rim, group 1 the flat front face.
  function slabGeometry(w, h) {
    const m = 7, N = 2 * m + 2, d = CARD.t, r = CARD.r;
    const g = new THREE.BoxGeometry(w, h, d, N, N, N), p = g.attributes.position, n = g.attributes.normal;
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, v = new THREE.Vector3(), q = new THREE.Vector3();
    const remap = function (c, half) {
      const i = Math.round((half - Math.abs(c)) / (2 * half / N)), s = c < 0 ? -1 : 1;
      return i <= m ? s * (half - r * i / m) : 0;
    };
    for (let i = 0; i < p.count; i++) {
      v.set(remap(p.getX(i), w / 2), remap(p.getY(i), h / 2), remap(p.getZ(i), d / 2));
      q.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
      v.sub(q);
      if (v.lengthSq() < 1e-12) v.set(0, 0, 1); else v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, q.x + v.x * r, q.y + v.y * r, q.z + v.z * r);
    }
    const idx = g.index.array, rim = [], face = [];
    for (let i = 0; i < idx.length; i += 3) {
      const flat = n.getZ(idx[i]) > 0.9999 && n.getZ(idx[i + 1]) > 0.9999 && n.getZ(idx[i + 2]) > 0.9999;
      (flat ? face : rim).push(idx[i], idx[i + 1], idx[i + 2]);
    }
    g.setIndex(rim.concat(face)); g.clearGroups(); g.addGroup(0, rim.length, 0); g.addGroup(rim.length, face.length, 1);
    return g;
  }

  /* ----- lighting: soft key from upper left, gentle fill, rim from behind right ----- */
  const key = new THREE.DirectionalLight(0xfff3df, 2.7);
  key.position.set(-3.4, 5.2, 5.0); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -2; key.shadow.camera.right = 2; key.shadow.camera.top = 2.4; key.shadow.camera.bottom = -1.6;
  key.shadow.camera.near = 2; key.shadow.camera.far = 16; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03; key.shadow.radius = 5;
  world.add(key);
  world.add(new THREE.HemisphereLight(0xfff9ee, 0xcfc3ad, 0.85));
  const rim = new THREE.DirectionalLight(0xe4ecff, 1.9); rim.position.set(3.6, 3.4, -4.2); world.add(rim);
  const kick = new THREE.DirectionalLight(0xfff0d8, 0.4); kick.position.set(4, -0.5, 4); world.add(kick);

  // Studio environment rendered once into a PMREM map for soft, broad reflections.
  (function () {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 12), new THREE.MeshBasicMaterial({ color: 0x8f8778, side: THREE.BackSide })));
    function panel(w, h, hexColor, power, x, y, z) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hexColor).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    }
    panel(12, 10, 0xfff2dc, 4.5, -8, 9, 7);
    panel(4, 14, 0xe6eeff, 3, 10, 4, -6);
    panel(18, 8, 0xfff7e8, 1.1, 0, -8, 6);
    const pm = new THREE.PMREMGenerator(renderer);
    world.environment = pm.fromScene(env, 0.035).texture;
    pm.dispose();
  })();

  /* ----- director: where the mascot is, and how big ----- */
  const anchors = {};
  document.querySelectorAll('[data-anchor]').forEach(function (el) { anchors[el.dataset.anchor] = { name: el.dataset.anchor, el: el, mx: 0.5, my: 0.57, wh: WORLD_H }; });
  function readVars() {
    Object.keys(anchors).forEach(function (k) {
      const a = anchors[k], cs = getComputedStyle(a.el);
      a.mx = parseFloat(cs.getPropertyValue('--mx')) || 0.5; a.my = parseFloat(cs.getPropertyValue('--my')) || 0.57; a.wh = parseFloat(cs.getPropertyValue('--wh')) || WORLD_H;
    });
    CARD.x = parseFloat(getComputedStyle(scene).getPropertyValue('--cx')) || 0.6; card.dirty = true;      // how far right of the mascot's centre the card starts
  }
  function where(a) {      // viewport position of the body origin and pixels per unit for an anchor
    if (!a) return null;
    const r = a.el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    return { x: r.left + a.mx * r.width, y: r.top + a.my * r.height, k: r.height / a.wh, top: r.top, bottom: r.bottom, h: r.height };
  }
  let mounted = '', cw = 0, ch = 0, sizeDirty = true;
  function mount(a) {
    const keyName = a ? a.name : 'fixed';
    if (keyName === mounted) return;
    (a ? a.el : fxLayer).appendChild(canvas);
    canvas.dataset.mode = a ? 'local' : 'fixed';
    mounted = keyName; sizeDirty = true;
  }
  function fit() {
    if (!sizeDirty) return cw > 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, FINE.matches ? 2 : 1.75));
    renderer.setSize(w, h, false);
    cw = w; ch = h; sizeDirty = false;
    return true;
  }
  function setClip(x, y, r) {
    vault.style.setProperty('--kx', x.toFixed(1) + 'px');
    vault.style.setProperty('--ky', y.toFixed(1) + 'px');
    vault.style.setProperty('--kr', Math.max(0, r).toFixed(1) + 'px');
  }
  function direct() {
    const sc = Q.scroll ? Q.scroll.S : null, flat = !sc || sc.flat, p = sc ? sc.p : 0;
    const vw = window.innerWidth, vh = window.innerHeight;
    const b = Q.boot;
    if (b && b.phase !== 'done' && b.k > 0) {      // loading screen: wait in the dial, then jump to the hero
      mount(null); if (!fit()) return null;
      bootSeen = true;
      const wait = { ctx: 'boot', x: b.x, y: b.y, sx: b.x, sy: b.y, k: b.k, yaw: 0, shadow: 0 };
      const h = where(anchors.hero);
      if (b.phase === 'load' || !h) return wait;
      const u = Math.max(0, Math.min(1, (performance.now() - b.at) / b.dur)), U1 = 0.13, U2 = 0.6, dir = h.x >= b.x ? 1 : -1;
      if (u < U1) {      // crouch
        const v = u / U1;
        return { ctx: 'jump', x: b.x, y: b.y, sx: b.x, sy: b.y, k: b.k, yaw: 0, roll: 0, shadow: 0, rigid: true, squash: 1 - 0.16 * Math.sin(v * Math.PI / 2) };
      }
      if (u < U2) {      // leap along an arc
        const v = (u - U1) / (U2 - U1), e = v * v * (3 - 2 * v), lift = Math.max(70, vh * 0.1) * 4 * v * (1 - v);
        const x = b.x + (h.x - b.x) * e, y = b.y + (h.y - b.y) * e - lift;
        return { ctx: 'jump', x: x, y: y, sx: x, sy: y, k: b.k + (h.k - b.k) * e, yaw: POSE.hero.yaw * e, roll: -dir * 0.2 * Math.sin(Math.PI * v), shadow: 0, rigid: true,
          squash: 0.84 + 0.16 * sm(0, 0.16, v) + 0.12 * Math.sin(Math.PI * v) };
      }
      const v = (u - U2) / (1 - U2);      // land: squash, then settle
      return { ctx: 'jump', x: h.x, y: h.y, sx: h.x, sy: h.y, k: h.k, yaw: POSE.hero.yaw, roll: 0, shadow: sm(0, 0.35, v), rigid: true, squash: 1 - 0.17 * Math.exp(-3.4 * v) * Math.sin(8.4 * v) * (1 - sm(0.8, 1, v)) };
    }
    if (!flat && p > 0.0006 && p < 0.9994) {
      const h = where(anchors.hero), d = where(anchors.dial);
      if (!h || !d) return null;
      mount(null); if (!fit()) return null;
      if (p < ZOOM_END) {      // zoom until the hole of the Q covers the viewport
        const u = p / ZOOM_END, m = sm(0, 0.5, u);
        const kEnd = Math.hypot(vw, vh) / 2 / 0.29;
        const k = h.k * Math.pow(kEnd / h.k, Math.pow(u, 1.5));
        const x = h.x + (vw / 2 - h.x) * m, y = h.y + (vh / 2 - h.y) * m;
        setClip(x, y, 0.6 * k * sm(0, 0.16, u));
        return { ctx: 'portal', x: x, y: y, sx: x, sy: y, k: k, yaw: POSE.hero.yaw * (1 - sm(0, 0.45, u)), shadow: 1 - sm(0, 0.2, u), rigid: true, grain: h.k / k };
      }
      const v = (p - ZOOM_END) / (1 - ZOOM_END);      // then it reappears, small, in the middle of the dial
      setClip(vw / 2, vh / 2, Math.hypot(vw, vh));
      return { ctx: 'dial', x: d.x, y: d.y, sx: d.x, sy: d.y, k: Math.max(1, d.k * backOut(v)), yaw: POSE.dial.yaw, shadow: 0 };
    }
    const names = flat ? ['hero', 'dial', 'guard', 'outro'] : p <= 0.0006 ? ['hero', 'guard', 'outro'] : ['dial', 'guard', 'outro'];
    let best = null, bestW = null, bestV = 0;
    names.forEach(function (n) {
      const w = where(anchors[n]); if (!w) return;
      const vis = Math.min(vh, w.bottom + w.h * 0.25) - Math.max(0, w.top - w.h * 0.25);
      if (vis > bestV) { bestV = vis; best = anchors[n]; bestW = w; }
    });
    if (!best) return null;
    if (best.name === 'hero' && card.t0 >= 0) {      // the card is still in the air: keep the full-viewport canvas until it has landed
      mount(null); if (!fit()) return null;
      return { ctx: 'hero', x: bestW.x, y: bestW.y, sx: bestW.x, sy: bestW.y, k: bestW.k, yaw: POSE.hero.yaw, shadow: POSE.hero.shadow };
    }
    mount(best); if (!fit()) return null;
    const cr = canvas.getBoundingClientRect();
    return { ctx: best.name, x: bestW.x - cr.left, y: bestW.y - cr.top, sx: bestW.x, sy: bestW.y, k: bestW.k, yaw: POSE[best.name].yaw, shadow: POSE[best.name].shadow };
  }
  function aim(x, y, k) {      // lens shift and zoom: body origin at canvas pixel (x, y), k pixels per unit
    camera.aspect = cw / ch;
    camera.zoom = Math.max(0.002, k * WORLD_H / ch);
    camera.setViewOffset(cw, ch, cw / 2 - x, ch / 2 - y, cw, ch);
    camera.updateProjectionMatrix();
  }

  /* ----- hero card: size, pose, entrance, and the HTML face ----- */
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3();
  const quad = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const toPx = function (v) { v.project(camera); v.x = (v.x * 0.5 + 0.5) * cw; v.y = (0.5 - v.y * 0.5) * ch; return v; };
  function poseCard(lean, roll, lift) {      // pivot: the bottom-left corner of the back, resting on the ground
    cardRoot.position.set(CARD.x, -1 + lift, CARD.z);
    cardTilt.rotation.set(-lean, card.yaw, roll);
    slab.position.set(card.W / 2, card.H / 2, CARD.t / 2);
    cardRoot.updateMatrixWorld(true);
    card.lift = lift; card.lean = lean; card.roll = roll; card.cy = -1 + lift + card.H / 2;
  }
  function sizeCard() {      // the slab is as large as the HTML card is on screen, so the text is drawn 1:1
    const w = cardEl.offsetWidth, h = cardEl.offsetHeight;
    if (!w || !h) return false;
    const span = function (axis) {
      v0.set(0, 0, CARD.t / 2); v1.copy(v0); v0[axis] -= 0.5; v1[axis] += 0.5;
      toPx(slab.localToWorld(v0)); toPx(slab.localToWorld(v1));
      return Math.max(1, Math.hypot(v1.x - v0.x, v1.y - v0.y));
    };
    let W = card.W || 1.6, H = card.H || 1.2;
    for (let i = 0; i < 3; i++) {
      card.W = W; card.H = H; card.yaw = -Math.asin(Math.min(0.42, CARD.fore / W));
      poseCard(CARD.lean, 0, 0);
      W = Math.max(0.6, Math.min(3.4, w / span('x') + 2 * CARD.inset)); H = Math.max(0.5, Math.min(3, h / span('y') + 2 * CARD.inset));
    }
    card.W = W; card.H = H; card.w = w; card.h = h; card.yaw = -Math.asin(Math.min(0.42, CARD.fore / W));
    slab.geometry.dispose(); slab.geometry = slabGeometry(W, H);
    cardBlobs.forEach(function (m) { m.scale.set(W * m.userData.w, m.userData.d, 1); });
    return true;
  }
  function tintFace() {      // the HTML face takes the colour of the lit slab, so the hole has no visible edge
    const gl = renderer.getContext(), px = new Uint8Array(4), pr = renderer.getPixelRatio();
    poseCard(CARD.lean, 0, 0);
    cardRoot.visible = true; cardMat.opacity = 1; slab.material = [cardMat, cardMat];
    renderer.render(world, camera);
    v0.set(0, 0, CARD.t / 2); toPx(slab.localToWorld(v0));
    gl.readPixels(Math.round(v0.x * pr), Math.round((ch - v0.y) * pr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    slab.material = [cardMat, holeMat];
    if (px[3] < 250 || px[0] < 150) return;      // off the canvas or covered: try again on a later frame
    card.tint = true; card.rgb = [px[0], px[1], px[2]];
    cardEl.style.setProperty('--slab', 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')');
  }
  function glue() {      // a four-point warp that puts the HTML card exactly on the face of the slab
    const hx = card.W / 2 - CARD.inset, hy = card.H / 2 - CARD.inset, z = CARD.t / 2;
    quad[0].set(-hx, hy, z); quad[1].set(hx, hy, z); quad[2].set(hx, -hy, z); quad[3].set(-hx, -hy, z);
    const cr = canvas.getBoundingClientRect(), sr = stageEl.getBoundingClientRect(), ox = cr.left - sr.left, oy = cr.top - sr.top;
    for (let i = 0; i < 4; i++) { toPx(slab.localToWorld(quad[i])); quad[i].x += ox; quad[i].y += oy; }
    const a = quad[0], b = quad[1], c = quad[2], d = quad[3], w = card.w, h = card.h;
    const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-6) return;
    const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
    const m = [(b.x - a.x + g * b.x) / w, (b.y - a.y + g * b.y) / w, 0, g / w, (d.x - a.x + k * d.x) / h, (d.y - a.y + k * d.y) / h, 0, k / h, 0, 0, 1, 0, a.x, a.y, 0, 1];
    const s = 'matrix3d(' + m.map(function (n) { return +n.toPrecision(7); }).join(',') + ')';
    if (s !== card.last) { cardEl.style.transform = s; card.last = s; }
    card.box = [a.x + sr.left, a.y + sr.top, b.x + sr.left, b.y + sr.top, c.x + sr.left, c.y + sr.top, d.x + sr.left, d.y + sr.top];
  }
  function dropPose(tau, top, rest) {      // falls from above, lands on its left corner, rocks flat, then tips back against the mascot
    if (tau < CARD.fall) { const u = tau / CARD.fall; return { lift: top * (1 - u * u), roll: 0.34 - 0.2 * u, lean: -0.1 }; }
    const s = tau - CARD.fall, b1 = s / 0.24, b2 = (s - 0.24) / 0.14;
    return {
      lift: b1 < 1 ? 0.13 * 4 * b1 * (1 - b1) : b2 < 1 ? 0.03 * 4 * b2 * (1 - b2) : 0,
      roll: 0.14 * Math.exp(-9 * s) * Math.abs(Math.cos(15 * s)),
      lean: rest - (rest + 0.1) * Math.exp(-6.5 * s) * Math.abs(Math.cos(10 * s))
    };
  }
  function slabMode(on) {
    if (on) { if (cardEl.dataset.slab !== '3d') cardEl.dataset.slab = '3d'; return; }
    if (cardEl.dataset.slab === '3d') { cardEl.dataset.slab = 'css'; cardEl.style.transform = ''; card.last = ''; card.box = null; }
  }
  function updateCard(pl, t, now) {
    if (!cardEl) return;
    const c = pl.ctx, quiet = still();
    if (card.arm && now >= card.arm) {      // the mascot has touched down: the card follows from above
      card.arm = 0;
      if (!quiet && c === 'jump' && cardEl.dataset.slab !== 'css') { card.t0 = t; card.hit = false; document.documentElement.classList.add('card-drop'); }
    }
    if (card.t0 >= 0 && (quiet || t - card.t0 >= CARD.end)) card.t0 = -1;
    card.kick = 0;
    const here = c === 'hero' || c === 'portal' || (c === 'jump' && card.t0 >= 0);
    if (!here) {
      cardRoot.visible = false; cardShade.visible = false;
      if (c !== 'boot' && c !== 'jump') slabMode(false);
      return;
    }
    if (card.dirty && c !== 'portal') { if (!sizeCard()) return; card.dirty = false; card.tint = false; }
    if (!card.W) return;
    if (!card.tint && c !== 'portal') tintFace();
    let lean = Math.max(0.08, Math.min(0.26, CARD.lean + 0.3 * (P.yaw - POSE.hero.yaw))), roll = 0, lift = 0;      // it rests on the mascot, so it tips a little when the mascot turns
    if (card.t0 >= 0) {
      const tau = t - card.t0, f = dropPose(tau, pl.sy / pl.k + 1.3, lean), s = tau - CARD.fall - CARD.thunk;
      lean = f.lean; roll = f.roll; lift = f.lift;
      if (s >= 0) { card.kick = 0.05 * Math.exp(-7 * s) * Math.sin(13 * s); if (!card.hit) { card.hit = true; blinkAt = t; } }
    }
    poseCard(lean, roll, lift);
    const o = c === 'portal' ? Math.max(0, 1 - ((Q.scroll && Q.scroll.S.p) || 0) * 4) : 1, near = Math.max(0, 1 - lift / 2.2);
    cardRoot.visible = o > 0.004; cardMat.opacity = o;
    cardShade.visible = cardRoot.visible && near > 0.01;
    cardShade.position.set(CARD.x, -1, CARD.z); cardShade.rotation.y = card.yaw;
    cardBlobs.forEach(function (m, i) { m.position.set(card.W * (0.6 - i * 0.06), 0.001 + i * 0.001, i ? 0.08 : -0.12); m.material.opacity = m.userData.base * o * near * near; });      // the light comes from the upper left, so the shadow falls to the right and behind
    slabMode(true);
    glue();
  }

  /* ----- motion ----- */
  const P = { yaw: POSE.hero.yaw, pitch: 0, roll: 0, smile: 0, lid: 1, shadow: 1, squash: 1, bob: 0 };
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const sac = { x: 0, y: 0, until: 0, next: 2.5 };
  let mode = Q.stage.mood, modeAt = performance.now() / 1000, nextBlink = 2.2, blinkAt = -1, debug = null, introAt = -1, lastCtx = '', bootSeen = false, settleAt = 0;
  const still = () => RM.matches || document.body.dataset.motion === 'paused';

  function lookAt(T, el, pl) {
    if (!el) return;
    const r = el.getBoundingClientRect(), dx = r.left + r.width / 2 - pl.sx, dy = r.top + r.height / 2 - (pl.sy - 0.59 * pl.k), len = Math.hypot(dx, dy) || 1;
    T.gx = dx / len * 0.95; T.gy = -dy / len * 0.8; T.yaw = pl.yaw + dx / len * 0.14;
  }
  function targets(t, pl) {
    const mt = t - modeAt, c = pl.ctx, T = { yaw: pl.yaw, pitch: 0, roll: 0, gx: c === 'hero' ? 0.28 : 0.08, gy: 0, smile: 0 };
    const cl = v => Math.max(-1, Math.min(1, v));
    if (c === 'portal') { T.gx = 0; return T; }
    if (c === 'boot') { const a = ((Q.boot && Q.boot.progress) || 0) * Math.PI * 2; T.gx = Math.sin(a) * 0.9; T.gy = Math.cos(a) * 0.8; T.yaw = Math.sin(a) * 0.12; return T; }
    if (c === 'jump') {
      T.gx = 0.4; T.gy = -0.25; T.roll = pl.roll || 0; T.smile = 1; settleAt = t + 0.9;
      if (card.t0 >= 0) { T.gx = 0.92; T.gy = cl((card.cy - 0.5) / 1.6); }      // it watches the card come down
      return T;
    }
    if (c === 'guard') {      // the stage owns the pose, the pointer only nudges it
      const g = GUARD[(Q.scroll && Q.scroll.S.guardStep) || 0];
      T.yaw = g.yaw + ptr.x * 0.1; T.roll = -ptr.x * 0.02; T.gx = cl(g.gx + ptr.x * 0.35); T.gy = cl(g.gy - ptr.y * 0.3); return T;
    }
    if (c === 'outro') { T.yaw = pl.yaw + ptr.x * 0.15; T.pitch = ptr.y * 0.06; T.roll = -ptr.x * 0.03; T.gx = cl(-0.5 + ptr.x * 0.95); T.gy = cl(0.1 - ptr.y * 0.75); return T; }
    if (mode === 'idle') {      // follow the pointer: eyes first, then the head, then a small lean of the body
      T.yaw += ptr.x * 0.26; T.pitch += ptr.y * 0.09; T.roll = -ptr.x * 0.05;
      T.gx = cl(T.gx + ptr.x * 1.05 + sac.x); T.gy = cl(-ptr.y * 0.85 + sac.y);
    } else if (mode === 'watching') {
      if (c === 'dial') { const a = (Q.stage.pv || 0) * Math.PI * 2; T.gx = Math.sin(a) * 0.95; T.gy = Math.cos(a) * 0.85; T.yaw = pl.yaw + Math.sin(a) * 0.15; }
      else { T.yaw = WATCH_YAW + ptr.x * 0.02; T.gx = 0.96; T.gy = -0.64; }
    } else if (mode === 'ready') {
      if (c === 'dial') lookAt(T, document.querySelector('#dripPanel [data-primary]'), pl);
      else { T.yaw = WATCH_YAW; T.gx = 0.96; T.gy = -0.64; }
    } else if (mode === 'cancelled') {
      T.gy = 0.1; T.smile = 1;
      T.pitch = mt < 0.6 ? 0.075 * Math.sin(Math.PI * mt / 0.6) : 0;
    } else if (mode === 'executed') {
      if (c === 'dial') { T.gx = 0.9; T.gy = 0.5; } else { T.yaw = WATCH_YAW; T.gx = 1; T.gy = -0.25; }
    }
    if (card.t0 >= 0 && c === 'hero') { T.gx = 0.92; T.gy = cl((card.cy - 0.5) / 1.6); if (card.hit) T.smile = 1; }
    return T;
  }
  function pose(t, bob) {
    const kick = debug ? 0 : card.kick;      // a small shove when the card comes to rest against it
    rig.rotation.set(debug ? debug.pitch : P.pitch, debug ? debug.yaw : P.yaw, (debug ? 0 : P.roll) + kick + Math.sin(t * 0.55 + 1) * 0.005 * bob);
    rig.position.x = debug ? 0 : -(P.roll + kick) * 0.5;
    const q = debug ? 1 : P.squash, w = 1 / Math.sqrt(q);      // squash and stretch about the base, keeping the volume
    rig.scale.set(w, q, w);
    rig.position.y = Math.sin(t * 0.85) * 0.008 * bob - (1 - q);
    placeEye(eyes[0], P.smile, P.lid); placeEye(eyes[1], P.smile, P.lid);
    blobs.forEach(function (m) { m.material.opacity = m.userData.base * P.shadow; m.visible = P.shadow > 0.01; });
  }
  function step(dt, t, pl) {
    const moved = pl.ctx !== lastCtx && pl.ctx !== 'boot' && lastCtx !== 'boot' && lastCtx !== 'jump';
    const quiet = still(), snap = quiet || moved;
    P.squash = pl.squash || 1;      // a new section or reduced motion: no easing between poses
    lastCtx = pl.ctx;
    if (quiet) { ptr.x = ptr.y = 0; sac.x = sac.y = 0; }
    else {
      const live = t > settleAt ? 1 : 0;      // right after landing the pointer is ignored for a moment
      ptr.x = damp(ptr.x, ptr.tx * live, 9, dt); ptr.y = damp(ptr.y, ptr.ty * live, 9, dt);
      if (mode === 'idle' && pl.ctx !== 'portal') {
        if (t > sac.next) { sac.x = (Math.random() - 0.5) * 0.34; sac.y = (Math.random() - 0.5) * 0.22; sac.until = t + 0.9 + Math.random() * 0.9; sac.next = t + 3.5 + Math.random() * 3.5; }
        if (t > sac.until) { sac.x = 0; sac.y = 0; }
      } else { sac.x = 0; sac.y = 0; }
    }
    const T = targets(quiet ? modeAt + 10 : t, pl);
    if (snap || pl.rigid) {
      P.yaw = T.yaw; P.pitch = quiet ? 0 : T.pitch; P.roll = quiet ? 0 : T.roll; P.smile = T.smile; P.shadow = pl.shadow;
      eyes[0].gx = eyes[1].gx = T.gx; eyes[0].gy = eyes[1].gy = T.gy;
    } else {
      P.yaw = damp(P.yaw, T.yaw, 5.5, dt);
      P.pitch = damp(P.pitch, T.pitch, 7, dt);
      P.roll = damp(P.roll, T.roll, 4.5, dt);
      P.smile = damp(P.smile, T.smile, 9, dt);
      P.shadow = damp(P.shadow, pl.shadow, 8, dt);
      eyes[0].gx = damp(eyes[0].gx, T.gx - 0.03, 15, dt); eyes[0].gy = damp(eyes[0].gy, T.gy, 15, dt);
      eyes[1].gx = damp(eyes[1].gx, T.gx + 0.03, 12, dt); eyes[1].gy = damp(eyes[1].gy, T.gy, 12, dt);
    }
    if (quiet) P.lid = 1;
    else {
      if (blinkAt < 0 && t > nextBlink) blinkAt = t;
      if (blinkAt >= 0) {
        const u = (t - blinkAt) / 0.17;
        if (u >= 1) { P.lid = 1; blinkAt = -1; nextBlink = t + 3.2 + Math.random() * 3.6; } else P.lid = 1 - 0.9 * Math.sin(Math.PI * u);
      }
    }
    bodyMat.bumpScale = shackleMat.bumpScale = 0.55 * Math.min(1, pl.grain || 1);
    P.bob = damp(P.bob, !quiet && pl.ctx !== 'portal' && pl.ctx !== 'jump' && pl.ctx !== 'boot' ? 1 : 0, 2.2, dt);      // the idle sway fades in, it never pops
    pose(t, P.bob);
    if (trace) trace.push({ t: t, ctx: pl.ctx, x: pl.sx, y: pl.sy, k: pl.k, squash: P.squash, yaw: P.yaw, roll: P.roll, shadow: P.shadow });
  }

  /* ----- render loop: only while a mascot is on screen, the tab is active, and the app is closed ----- */
  let raf = 0, last = 0, alive = true, shown = false, drawn = false, dirtyUntil = 0, seen = null, trace = window.__qeepTrace ? [] : null;
  function frame(now) {
    raf = 0;
    if (!alive || document.hidden || document.body.dataset.mode === 'app') return;
    const pl = direct();
    if (!pl) { if (drawn) { renderer.clear(); drawn = false; } return; }
    const t = now / 1000, dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
    seen = pl.ctx === 'portal' ? null : { x: pl.sx, y: pl.sy, k: pl.k };
    step(dt, t, pl);
    let k = pl.k, y = pl.y;
    if (introAt < 0 && document.documentElement.classList.contains('booted')) introAt = t;      // the entrance waits for the loading screen
    const it = introAt < 0 ? 0 : (t - introAt) / 1.15;
    const late = it < 1 && pl.ctx === 'hero' && !RM.matches && !bootSeen;
    if (late) { k *= 0.86 + 0.14 * backOut(it); y -= (1 - sm(0, 1, it)) * 30; }      // only when the 3D arrived after the loading screen
    aim(pl.x, y, k);
    updateCard(pl, t, now);
    if (late) card.dirty = true;
    renderer.render(world, camera);
    drawn = true;
    if (!shown) { shown = true; requestAnimationFrame(function () { if (alive) { document.body.dataset.three = 'ready'; scene.dataset.three = 'ready'; if (Q.scroll) Q.scroll.request(); } }); }
    if (RM.matches && now > dirtyUntil) return;
    raf = requestAnimationFrame(frame);
  }
  function wake() {
    dirtyUntil = performance.now() + 280;
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  Q.stage.subs.push(function (mood) { mode = mood; modeAt = performance.now() / 1000; wake(); });
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', function () { readVars(); sizeDirty = true; card.dirty = true; wake(); });
  if ('ResizeObserver' in window) {
    new ResizeObserver(function () { sizeDirty = true; wake(); }).observe(canvas);
    if (cardEl) new ResizeObserver(function () { if (cardEl.offsetWidth !== card.w || cardEl.offsetHeight !== card.h) { card.dirty = true; wake(); } }).observe(cardEl);
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('qeep:mode', function () { requestAnimationFrame(function () { readVars(); sizeDirty = true; card.dirty = true; wake(); }); });
  window.addEventListener('qeep:motion', wake);
  window.addEventListener('qeep:booted', wake);
  window.addEventListener('qeep:boot', function () { const b = Q.boot; if (b && cardEl) card.arm = b.at + b.dur * 0.6 + 140; wake(); });      // the card drops once the mascot has touched down
  RM.addEventListener('change', wake);
  window.addEventListener('pointermove', function (e) {
    if (!FINE.matches || still() || e.pointerType === 'touch') { ptr.tx = 0; ptr.ty = 0; return; }
    if (!seen) return;      // measured from where the mascot actually is on screen
    const range = Math.max(220, Math.min(window.innerWidth * 0.34, 520));
    ptr.tx = Math.max(-1, Math.min(1, (e.clientX - seen.x) / range));
    ptr.ty = Math.max(-1, Math.min(1, (e.clientY - (seen.y - seen.k * 0.4)) / (window.innerHeight * 0.42)));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', function () { ptr.tx = 0; ptr.ty = 0; });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); alive = false; cancelAnimationFrame(raf); raf = 0; document.body.dataset.three = 'lost'; scene.dataset.three = 'lost'; if (cardEl) slabMode(false); });
  canvas.addEventListener('webglcontextrestored', function () { alive = true; shown = false; sizeDirty = true; card.dirty = true; wake(); });

  readVars();
  wake();

  // Test hook: view the model from any angle without adding controls to the page.
  Q.mascot3d = {
    view: function (yaw, pitch) { debug = (yaw == null) ? null : { yaw: yaw, pitch: pitch || 0 }; pose(0, 0); renderer.render(world, camera); },
    trace: function (on) { if (on) trace = []; else { const t = trace; trace = null; return t; } return trace; },
    info: function () { return { version: THREE.REVISION, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, running: !!raf, mounted: mounted, ctx: lastCtx, size: [cw, ch] }; },
    tint: function (rgb, glow) { if (rgb) cardMat.color.setRGB(rgb[0], rgb[1], rgb[2]); if (glow) cardMat.emissive.setRGB(glow[0], glow[1], glow[2]); card.tint = false; wake(); return cardMat.color.getHexString() + ' ' + cardMat.emissive.getHexString(); },
    card: function () { return { shown: cardRoot.visible, W: card.W, H: card.H, w: card.w, h: card.h, yaw: card.yaw, lift: card.lift, lean: card.lean, roll: card.roll, dropping: card.t0 >= 0, rgb: card.rgb || null, box: card.box || null, opacity: cardMat.opacity }; }
  };
}

function start() {
  if (!webglOk()) { scene.dataset.three = 'unsupported'; document.body.dataset.three = 'unsupported'; return; }
  loadThree().then(function (THREE) {
    try { build(THREE); } catch (e) { scene.dataset.three = 'failed'; document.body.dataset.three = 'failed'; if (window.console) console.warn('QEEP mascot: 3D setup failed, SVG fallback stays.', e); }
  }).catch(function () { scene.dataset.three = 'offline'; document.body.dataset.three = 'offline'; });
}
if (document.readyState === 'complete') setTimeout(start, 0);
else window.addEventListener('load', function () { setTimeout(start, 0); });
}
