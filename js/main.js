// נקודת הכניסה של המשחק – מחבר את כל החלקים יחד
import * as THREE from 'three';
import { CameraRig } from './camera.js';
import { Town } from './town.js';
import { Specials } from './specials.js';
import { Interior } from './interior.js';
import { Search } from './search.js';
import { Editor } from './editor.js';
import { generateLayout, drawLayout, fitImage, detectFromImage } from './ground.js';
import { loadFirstImage, toast, showModal, isMobile, clamp } from './util.js';

// ---------- מסך טעינה ----------
const fill = document.getElementById('progress-fill');
const ltext = document.getElementById('loading-text');
const progress = async (p, text) => {
  fill.style.width = p + '%';
  if (text) ltext.textContent = text;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

// אם אין places.json (למשל פותחים את הקובץ ישירות) – ברירת מחדל
const DEFAULT_PLACES = {
  version: 1, title: 'העיירה שלי', worldWidth: 720, seed: 7,
  specials: [
    { id: 'park-house', name: 'הבית בפארק', type: 'house', folder: 'assets/park-house', u: 0.47, v: 0.43, rot: 0, color: '#ff8a3d', icon: '🏡', aliases: ['הבית שלי', 'בית', 'פארק'] },
    { id: 'ramon', name: 'בית ספר רמון', type: 'school', folder: 'assets/ramon', u: 0.27, v: 0.68, rot: 0, color: '#e0503f', icon: '🏫', aliases: ['רמון', 'בית ספר'] },
    { id: 'yehuda', name: 'בית ספר יהודה', type: 'school', folder: 'assets/yehuda', u: 0.73, v: 0.3, rot: 90, color: '#3d7bd9', icon: '🏫', aliases: ['יהודה', 'בית ספר'] },
  ],
  spots: [], houses: null, trees: null,
};

async function loadPlaces() {
  try {
    const r = await fetch('places.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const p = await r.json();
    return { ...DEFAULT_PLACES, ...p, spots: p.spots || [] };
  } catch (e) {
    console.warn('places.json לא נטען, משתמש בברירת מחדל', e);
    return structuredClone(DEFAULT_PLACES);
  }
}

const parseHouse = (h) => (Array.isArray(h) ? { u: h[0], v: h[1], rot: h[2], w: h[3], d: h[4], h: h[5], c: h[6], r: h[7], t: h[8] } : h);
const parseTree = (t) => (Array.isArray(t) ? { u: t[0], v: t[1], s: t[2], k: t[3], c: t[4] } : t);
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const r1 = (x) => Math.round(x * 10) / 10;

// ---------- העולם ----------
const app = {};
window.app = app; // נוח לבדיקות מהקונסול
const mobile = isMobile();

async function boot() {
  await progress(6, 'קורא את רשימת המקומות...');
  const places = await loadPlaces();
  app.places = places;
  document.title = places.title;
  document.getElementById('game-title').textContent = places.title;
  document.getElementById('loading-title').textContent = places.title;

  // מנוע תלת־ממד
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.75 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  app.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9fd8ff');
  scene.fog = new THREE.Fog('#bfe6ff', 600, 2000);
  app.scene = scene;

  const hemi = new THREE.HemisphereLight('#dff1ff', '#6fa85a', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3d6', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);
  app.sun = sun; app.hemi = hemi;
  app.sunDir = new THREE.Vector3(-0.55, 1, 0.4).normalize();

  // קרקע
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ color: '#86c866' }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.4;
  scene.add(outer);
  app.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  app.ground.rotation.x = -Math.PI / 2;
  app.ground.receiveShadow = true;
  scene.add(app.ground);

  app.rig = new CameraRig(renderer);
  app.town = new Town(scene);
  app.specials = new Specials(scene, app.town);

  app.W = places.worldWidth || 720;
  app.H = app.W;
  app.toUV = (x, z) => [x / app.W + 0.5, z / app.H + 0.5];

  await progress(18, 'מחפש תצלום לווין 🛰️...');
  const sat = await loadFirstImage('assets/satellite/map', ['jpg', 'png', 'jpeg', 'JPG', 'webp']);

  await progress(34, sat ? 'מניח את תצלום הלווין...' : 'מצייר את העיירה 🎨...');
  if (sat) setSatellite(sat.img, true);
  else drawProceduralGround();

  await progress(55, 'בונה אלפי בתים 🏠...');
  if (Array.isArray(places.houses)) {
    app.town.houses = places.houses.map(parseHouse);
    app.town.trees = (places.trees || []).map(parseTree);
  } else if (sat) {
    detectRoofs();
  } else {
    fillFromLayout();
  }
  app.town.rebuild();

  await progress(78, 'בונה את המבנים המיוחדים 🏫...');
  app.specials.build(places.specials);
  app.specials.onEnter = enterSpecial;

  await progress(90, 'שותל עצים 🌳...');
  app.interior = new Interior();
  app.interior.onExit = exitSpecial;
  app.search = new Search(searchItems);
  app.editor = new Editor(app);
  buildPin();
  bindInput();

  // מצלמה מלמעלה – ואז "צוללים" לעיירה
  app.rig.setState({ target: new THREE.Vector3(0, 0, 0), radius: 1400, phi: 0.25, theta: 0.5 });
  await progress(100, 'מוכן! 🎉');
  renderer.compile(scene, app.rig.camera);
  clearTimeout(window.__bootTimer);
  animate();
  setTimeout(() => {
    const ls = document.getElementById('loading');
    ls.classList.add('hide');
    setTimeout(() => (ls.style.display = 'none'), 900);
    app.rig.flyTo(new THREE.Vector3(0, 0, 0), { radius: homeRadius(), phi: 0.82, theta: 0.55, duration: 2.6, noArc: true });
    setTimeout(() => document.getElementById('hint').classList.add('hide'), 11000);
    if (!sat) setTimeout(() => toast('🛰️ עוד אין תצלום לווין – זו עיירה מצוירת. העלו את assets/satellite/map.jpg', 6000), 3000);
    if (sat && !Array.isArray(places.houses)) setTimeout(() => toast('🤖 הבתים מוקמו אוטומטית לפי התצלום – סדרו אותם בעורך ✏️', 6000), 3000);
    if (app.editor._readDraft()) setTimeout(() => toast('♻️ יש טיוטת עריכה שמורה במכשיר – אפשר לשחזר בעורך ✏️', 5000), 6000);
  }, 400);
}

// ---------- קרקע ----------
function setGroundTexture(source) {
  const old = app.ground.material.map;
  const tex = source.isTexture ? source : new THREE.CanvasTexture(source);
  if (!source.isTexture && !(source instanceof HTMLCanvasElement)) tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = app.renderer.capabilities.getMaxAnisotropy();
  app.ground.material.map = tex;
  app.ground.material.needsUpdate = true;
  if (old) old.dispose();
  app.ground.scale.set(app.W, app.H, 1);
  app.town.setWorldSize(app.W, app.H);
  app.rig.setBounds(app.W, app.H);
}

function drawProceduralGround() {
  app.H = app.W;
  app.satelliteImage = null;
  app.layout = generateLayout(app.W, app.H, app.places.seed || 7, app.places.specials);
  const size = Math.min(mobile ? 2048 : 4096, app.renderer.capabilities.maxTextureSize);
  setGroundTexture(drawLayout(app.layout, size));
}

function setSatellite(img, initial = false) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  app.satelliteImage = img;
  app.layout = null;
  app.H = app.W * (h / w);
  const max = Math.min(mobile ? 4096 : 8192, app.renderer.capabilities.maxTextureSize);
  setGroundTexture(fitImage(img, max));
  if (!initial) {
    app.town.rebuild();
    app.specials.placeAll();
  }
}
app.setSatellite = (img) => setSatellite(img);

function fillFromLayout() {
  const L = app.layout;
  app.town.houses = L.houses.map((h) => ({ ...h, u: h.x / app.W + 0.5, v: h.z / app.H + 0.5 }));
  app.town.trees = L.trees.map((t) => ({ ...t, u: t.x / app.W + 0.5, v: t.z / app.H + 0.5 }));
}

function detectRoofs() {
  const res = detectFromImage(app.satelliteImage, app.W, app.H, app.places.seed || 7);
  if (!res) return 0;
  // לא לשים בתים בתוך המבנים המיוחדים
  const clear = (o) => !app.places.specials.some((s) => {
    const r = s.type === 'school' ? 34 : 18;
    return Math.hypot(o.x - (s.u - 0.5) * app.W, o.z - (s.v - 0.5) * app.H) < r;
  });
  app.town.houses = res.houses.filter(clear).map((h) => ({ ...h, u: h.x / app.W + 0.5, v: h.z / app.H + 0.5 }));
  app.town.trees = res.trees.filter(clear).map((t) => ({ ...t, u: t.x / app.W + 0.5, v: t.z / app.H + 0.5 }));
  app.town.rebuild();
  return app.town.houses.length;
}
app.detectRoofs = detectRoofs;

app.regenerateProcedural = () => {
  drawProceduralGround();
  fillFromLayout();
  app.town.rebuild();
  app.specials.placeAll();
};

app.applyPlacesData = (d) => {
  if (Array.isArray(d.houses)) app.town.houses = d.houses.map(parseHouse);
  if (Array.isArray(d.trees)) app.town.trees = d.trees.map(parseTree);
  if (d.spots) app.places.spots = d.spots;
  for (const s of d.specials || []) {
    const mine = app.places.specials.find((x) => x.id === s.id);
    if (mine) Object.assign(mine, { u: s.u, v: s.v, rot: s.rot });
  }
  app.town.rebuild();
  app.specials.placeAll();
};

app.buildPlacesData = () => ({
  version: 1,
  title: app.places.title,
  worldWidth: app.W,
  seed: app.places.seed || 7,
  specials: app.places.specials,
  spots: app.places.spots,
  houses: app.town.houses.map((h) => [r5(h.u), r5(h.v), Math.round(h.rot), r1(h.w), r1(h.d), r1(h.h), h.c, h.r, h.t]),
  trees: app.town.trees.map((t) => [r5(t.u), r5(t.v), Math.round(t.s * 100) / 100, t.k, t.c]),
});

// ---------- נקודה על הקרקע מתוך לחיצה ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function setRay(e) {
  const r = app.renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, app.rig.camera);
}
app.groundPoint = (e) => {
  setRay(e);
  const p = new THREE.Vector3();
  return raycaster.ray.intersectPlane(groundPlane, p) ? p : null;
};

// ---------- כניסה ויציאה ממבנה ----------
let busy = false;
let savedCam = null;
async function enterSpecial(item) {
  if (busy || app.interior.open || app.editor.active) return;
  busy = true;
  app.specials.setHover(item);
  savedCam = app.rig.getState();
  const pos = item.group.position.clone();
  pos.y = item.model.height * 0.3;
  const theta = item.group.rotation.y;
  await app.rig.flyTo(pos, { radius: item.model.radius * 2.6, phi: 1.0, theta, duration: 1.5 });
  document.getElementById('fade').classList.add('on');
  await app.rig.flyTo(pos, { radius: item.model.radius * 0.45, phi: 1.32, theta, duration: 0.75, noArc: true, ease: (t) => t * t });
  app.specials.setHover(null);
  document.getElementById('labels').style.display = 'none';
  app.interior.enter(item.spec);
  setTimeout(() => document.getElementById('fade').classList.remove('on'), 150);
  busy = false;
}

async function exitSpecial() {
  busy = true;
  document.getElementById('labels').style.display = '';
  const st = savedCam || { target: new THREE.Vector3(), radius: 430, phi: 0.82, theta: 0.5 };
  await app.rig.flyTo(st.target, { radius: st.radius, phi: st.phi, theta: st.theta, duration: 1.6, noArc: true });
  busy = false;
}

// ---------- סיכה שמסמנת מקום שחיפשנו ----------
function buildPin() {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: '#ff3b5c', emissive: '#ff3b5c', emissiveIntensity: 0.3 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), mat);
  head.position.y = 7;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5, 12).rotateX(Math.PI), mat);
  tip.position.y = 3.6;
  g.add(head, tip);
  g.visible = false;
  app.scene.add(g);
  const label = document.createElement('div');
  label.className = 'pin-label';
  label.hidden = true;
  document.getElementById('labels').appendChild(label);
  app.pin = { g, label, until: 0 };
}
function showPin(x, z, name) {
  const p = app.pin;
  p.g.position.set(x, 0, z);
  p.g.visible = true;
  p.label.textContent = name;
  p.label.hidden = false;
  p.until = performance.now() / 1000 + 7;
}

// ---------- חיפוש ----------
function searchItems() {
  const items = [];
  for (const it of app.specials.items) {
    items.push({
      name: it.spec.name, icon: it.spec.icon, kind: 'מבנה מיוחד', aliases: it.spec.aliases, priority: 10,
      go: async () => {
        const pos = it.group.position.clone();
        await app.rig.flyTo(pos, { radius: it.model.radius * 3.6, phi: 0.95 });
        app.specials.setHover(it);
        setTimeout(() => { if (app.specials.hovered === it) app.specials.setHover(null); }, 3500);
      },
    });
  }
  for (const s of app.places.spots) {
    items.push({
      name: s.name, icon: s.icon || '📍', kind: 'נקודה', aliases: s.aliases, priority: 5,
      go: async () => {
        const x = (s.u - 0.5) * app.W, z = (s.v - 0.5) * app.H;
        showPin(x, z, s.name);
        await app.rig.flyTo(new THREE.Vector3(x, 0, z), { radius: 80, phi: 0.9 });
      },
    });
  }
  if (app.layout) {
    for (const st of app.layout.streets) {
      items.push({
        name: st.name, icon: '🛣️', kind: 'רחוב',
        go: async () => {
          showPin(st.x, st.z, st.name);
          await app.rig.flyTo(new THREE.Vector3(st.x, 0, st.z), { radius: 110, phi: 0.85 });
        },
      });
    }
  }
  items.push({
    name: 'מרכז העיירה', icon: '🏘️', kind: 'מבט על', aliases: ['מרכז', 'הכל', 'מבט על'],
    go: () => goHome(),
  });
  return items;
}

// מרחק "מבט על" – בטלפון לאורך צריך להתרחק יותר
function homeRadius() {
  return Math.max(app.W, app.H) * 0.7 * (innerWidth < innerHeight ? 1.5 : 1);
}
function goHome() {
  app.rig.flyTo(new THREE.Vector3(0, 0, 0), { radius: homeRadius(), phi: 0.82 });
}

// ---------- קלט ----------
function bindInput() {
  const c = app.renderer.domElement;
  let down = null;
  let hoverPending = null;
  c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  c.addEventListener('pointerup', (e) => {
    if (!down || app.editor.active || busy) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved < 8 && performance.now() - down.t < 500) {
      setRay(e);
      const item = app.specials.pick(raycaster);
      if (item) {
        app.specials.setHover(item);
        setTimeout(() => enterSpecial(item), e.pointerType === 'touch' ? 350 : 80);
      } else if (e.pointerType === 'touch') {
        app.specials.setHover(null);
      }
    }
    down = null;
  });
  c.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') hoverPending = e; });
  app.checkHover = () => {
    if (!hoverPending || busy || app.editor.active) return;
    setRay(hoverPending);
    const item = app.specials.pick(raycaster);
    if (item !== app.specials.hovered) app.specials.setHover(item);
    c.style.cursor = item ? 'pointer' : '';
    hoverPending = null;
  };
  c.addEventListener('contextmenu', (e) => e.preventDefault());

  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-edit').addEventListener('click', () => app.editor.toggle());
  document.getElementById('btn-help').addEventListener('click', showHelp);
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || app.interior.open) return;
    if (e.key === 'e' || e.key === 'E' || e.key === 'ק') app.editor.toggle();
    if (e.key === 'Escape' && app.editor.active) app.editor.toggle(false);
    if (e.key === 'h' || e.key === 'H' || e.key === 'י') goHome();
  });
  addEventListener('resize', () => {
    app.renderer.setSize(innerWidth, innerHeight);
    app.rig.resize();
  });
}

function showHelp() {
  showModal(`
    <h2>🏘️ איך משחקים?</h2>
    <p>🖱️ <b>גרירה</b> – הזזת המפה<br>
    🔍 <b>גלגלת / צביטה</b> – זום<br>
    🔄 <b>קליק ימני / שתי אצבעות</b> – סיבוב<br>
    🏫 <b>לחיצה על מבנה מיוחד</b> – נכנסים פנימה!<br>
    🔎 <b>חיפוש</b> – כתבו שם של מקום או רחוב<br>
    ✏️ <b>עורך (E)</b> – הוספה ומחיקה של בתים ועצים</p>
    <p>📷 תמונות מעלים לתיקיות <code>assets/</code> במאגר (יש שם הסבר בכל תיקייה).</p>`);
}

// ---------- לולאת ציור ----------
const clock = new THREE.Clock();
let shadowR = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;

  if (app.interior.open && !busy) {
    app.interior.update(dt);
    return;
  }
  app.rig.update(dt);
  app.checkHover();
  app.specials.update(dt, t, app.rig.camera, innerWidth, innerHeight);

  // הצל עוקב אחרי המצלמה, כדי שיהיה חד
  const target = app.rig.controls.target;
  const radius = app.rig.camera.position.distanceTo(target);
  const R = clamp(radius * 0.55, 50, 420);
  if (Math.abs(R - shadowR) > 4) {
    shadowR = R;
    const cam = app.sun.shadow.camera;
    cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R;
    cam.near = 1; cam.far = 1600;
    cam.updateProjectionMatrix();
  }
  app.sun.position.copy(target).addScaledVector(app.sunDir, 600);
  app.sun.target.position.copy(target);
  app.scene.fog.near = radius * 1.3;
  app.scene.fog.far = radius * 4 + 400;

  // סיכה קופצת
  const p = app.pin;
  if (p.g.visible) {
    p.g.position.y = Math.abs(Math.sin(t * 4)) * 3;
    p.g.rotation.y += dt * 2;
    const v = p.g.position.clone(); v.y = 13;
    v.project(app.rig.camera);
    p.label.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px)`;
    if (t > 0 && performance.now() / 1000 > p.until) { p.g.visible = false; p.label.hidden = true; }
  }

  app.renderer.render(app.scene, app.rig.camera);
}

boot().catch((err) => {
  console.error(err);
  ltext.textContent = 'אופס! משהו השתבש: ' + err.message;
});
