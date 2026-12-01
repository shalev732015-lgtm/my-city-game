// נקודת הכניסה של המשחק – מחבר את כל החלקים יחד
import * as THREE from 'three';
import { CameraRig } from './camera.js';
import { Town } from './town.js';
import { Specials } from './specials.js';
import { Interior } from './interior.js';
import { Search } from './search.js';
import { Editor } from './editor.js';
import { Pins } from './pins.js';
import { Cars } from './cars.js';
import { OSMWorld, loadOSM } from './osm.js';
import { Walk } from './walk.js';
import { Life } from './life.js';
import { generateLayout, drawLayout, fitImage, detectFromImage } from './ground.js';
import { loadImage, loadFirstImage, toast, showModal, isMobile, clamp } from './util.js';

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
  version: 2, title: 'העיירה שלי', worldWidth: 720, seed: 7,
  specials: [
    { id: 'home', name: 'הבית', type: 'home', folder: 'assets/home', u: 0.5, v: 0.5, rot: 0, color: '#ff3b5c', icon: '🏠', aliases: ['איפה הבית שלי', 'הבית שלי', 'בית'] },
    { id: 'park-house', name: 'הבית בפארק', type: 'house', folder: 'assets/park-house', u: 0.47, v: 0.43, rot: 0, color: '#ff8a3d', icon: '🏡', aliases: ['פארק'] },
    { id: 'ramon', name: 'בית ספר רמון', type: 'school', folder: 'assets/ramon', u: 0.27, v: 0.68, rot: 0, color: '#e0503f', icon: '🏫', aliases: ['רמון', 'בית ספר'] },
    { id: 'yehuda', name: 'בית ספר יהודה', type: 'school', folder: 'assets/yehuda', u: 0.73, v: 0.3, rot: 90, color: '#3d7bd9', icon: '🏫', aliases: ['יהודה', 'בית ספר'] },
  ],
  spots: [], neighborhood: [], hiddenBuildings: [], houses: null, trees: null,
};

async function loadPlaces() {
  try {
    const r = await fetch('places.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const p = await r.json();
    return { ...DEFAULT_PLACES, ...p, spots: p.spots || [], neighborhood: p.neighborhood || [], hiddenBuildings: p.hiddenBuildings || [] };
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
  const [places, osmData] = await Promise.all([loadPlaces(), loadOSM()]);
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

  const hemi = new THREE.HemisphereLight('#dff1ff', '#b3ad98', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3d6', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);
  app.sun = sun; app.hemi = hemi;
  app.sunDir = new THREE.Vector3(-0.55, 1, 0.4).normalize();

  // קרקע (מצוירת) + שכבת תצלום לווין מעליה
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshLambertMaterial({ color: '#86c866' }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.4;
  scene.add(outer);
  app.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  app.ground.rotation.x = -Math.PI / 2;
  app.ground.receiveShadow = true;
  scene.add(app.ground);
  app.satMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({
    color: '#ffffff', transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  app.satMesh.position.y = 0.05;
  app.satMesh.receiveShadow = true;
  app.satMesh.visible = false;
  scene.add(app.satMesh);

  app.rig = new CameraRig(renderer);
  app.town = new Town(scene);
  app.specials = new Specials(scene, app.town, app);

  if (osmData) {
    await progress(14, 'בונה את השכונה האמיתית מ-OpenStreetMap 🗺️...');
    app.osm = new OSMWorld(osmData, scene);
    app.W = app.osm.W; app.H = app.osm.H;
    app.osm.hidden = new Set(places.hiddenBuildings);
    document.getElementById('osm-credit').hidden = false;
  } else {
    app.W = places.worldWidth || 720;
    app.H = app.W;
  }
  app.toUV = (x, z) => [x / app.W + 0.5, z / app.H + 0.5];

  await progress(22, 'מחפש תצלום לווין 🛰️...');
  let sat = null;
  if (places.satellite?.file) {
    const img = await loadImage(places.satellite.file);
    if (img) sat = { img };
  }
  if (!sat) sat = await loadFirstImage('assets/satellite/map', ['jpg', 'png', 'jpeg', 'JPG', 'webp']);

  await progress(34, 'מצייר את הקרקע 🎨...');
  if (app.osm) {
    const size = Math.min(mobile ? 4096 : 8192, renderer.capabilities.maxTextureSize);
    setGroundTexture(app.osm.drawGround(size));
  } else if (!sat) {
    drawProceduralGround();
  } else {
    app.H = app.W * ((sat.img.naturalHeight || 1) / (sat.img.naturalWidth || 1));
    setGroundTexture(null);
  }
  if (sat) setSatellite(sat.img);

  await progress(55, 'בונה את הבתים 🏠...');
  if (Array.isArray(places.houses)) app.town.houses = places.houses.map(parseHouse);
  if (Array.isArray(places.trees)) app.town.trees = places.trees.map(parseTree);
  if (app.osm) {
    // "הבית בפארק" – אם עוד לא הוזז ביד, מקבל מקום פנוי ליד השביל בפארק המרכזי
    const ph = places.specials.find((sp) => sp.id === 'park-house');
    if (ph && ph.autoPark && app.osm.park?.houseSpot) {
      [ph.u, ph.v] = app.toUV(...app.osm.park.houseSpot).map((v) => +v.toFixed(5));
    }
    places.neighborhood.forEach((n, i) => {
      if (n.autoPark && app.osm.park) [n.u, n.v] = app.toUV(...app.osm.park.P(-app.osm.park.t0 * 0.3 + i * 0, 0)).map((v) => +v.toFixed(5));
    });
    if (!Array.isArray(places.trees)) {
      // לא לשתול עצים בתוך מבנים מיוחדים מצוירים (בית בפארק, בית ספר)
      const avoid = places.specials.filter((sp) => !sp.buildings?.length).map((sp) => ({
        x: (sp.u - 0.5) * app.W, z: (sp.v - 0.5) * app.H, r: sp.type === 'school' ? 38 : 19,
      }));
      app.town.trees = toUVList(app.osm.makeTrees(places.seed || 7, avoid));
    }
  } else if (!Array.isArray(places.houses)) {
    if (sat) detectRoofs(); else fillFromLayout();
  }
  app.town.rebuild();

  await progress(75, 'בונה את המבנים המיוחדים 🏫...');
  app.specials.build(places.specials);
  if (app.osm && !app.osm.wallMesh) app.osm.rebuild();
  app.specials.onEnter = enterSpecial;

  await progress(88, 'מוציא את המכוניות לכביש 🚗...');
  if (app.osm) app.cars = new Cars(scene, app.osm.roadNodes, mobile ? 30 : 70);
  app.interior = new Interior();
  app.interior.onExit = exitSpecial;
  app.editor = new Editor(app);
  app.pins = new Pins(app);
  app.pins.build(places.neighborhood);
  app.search = new Search(searchItems);
  app.walk = new Walk(app);
  app.life = new Life(app);
  app.enterSpecial = enterSpecial;
  buildPin();
  bindInput();

  const big = Math.max(app.W, app.H);
  app.rig.controls.maxDistance = big * 1.4;
  app.rig.camera.far = big * 6;
  app.rig.camera.updateProjectionMatrix();
  app.rig.setState({ target: new THREE.Vector3(0, 0, 0), radius: big * 2, phi: 0.25, theta: 0.5 });
  await progress(100, 'מוכן! 🎉');
  renderer.compile(scene, app.rig.camera);
  clearTimeout(window.__bootTimer);
  animate();
  setTimeout(() => {
    const ls = document.getElementById('loading');
    ls.classList.add('hide');
    setTimeout(() => (ls.style.display = 'none'), 900);
    const home = app.specials.get('home');
    if (home && app.osm) app.rig.flyTo(home.center.clone(), { radius: big * 0.45, phi: 0.82, theta: 0.55, duration: 2.6, noArc: true });
    else app.rig.flyTo(new THREE.Vector3(0, 0, 0), { radius: homeRadius(), phi: 0.82, theta: 0.55, duration: 2.6, noArc: true });
    setTimeout(() => document.getElementById('hint').classList.add('hide'), 11000);
    if (!sat && !app.osm) setTimeout(() => toast('🛰️ עוד אין תצלום לווין – זו עיירה מצוירת. העלו את assets/satellite/map.jpg', 6000), 3000);
    if (sat && !app.osm && !Array.isArray(places.houses)) setTimeout(() => toast('🤖 הבתים מוקמו אוטומטית לפי התצלום – סדרו אותם בעורך ✏️', 6000), 3000);
    if (sat && app.osm && !places.satellite) setTimeout(() => toast('🛰️ תצלום הלווין נטען! ישרו אותו מתחת לבניינים בעורך ✏️ ← "יישור תצלום"', 6500), 3000);
    if (app.editor._readDraft()) setTimeout(() => toast('♻️ יש טיוטת עריכה שמורה במכשיר – אפשר לשחזר בעורך ✏️', 5000), 6500);
  }, 400);
}

const toUVList = (list) => list.map((o) => ({ ...o, u: o.x / app.W + 0.5, v: o.z / app.H + 0.5 }));

// ---------- קרקע ----------
function setGroundTexture(source) {
  const old = app.ground.material.map;
  if (source) {
    const tex = new THREE.CanvasTexture(source);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = app.renderer.capabilities.getMaxAnisotropy();
    app.ground.material.map = tex;
    app.ground.material.color.set('#ffffff');
  } else {
    app.ground.material.map = null;
    app.ground.material.color.set('#8fcf6a');
  }
  app.ground.material.needsUpdate = true;
  if (old) old.dispose();
  app.ground.scale.set(app.W, app.H, 1);
  app.town.setWorldSize(app.W, app.H);
  app.rig.setBounds(app.W, app.H);
}

function drawProceduralGround() {
  app.H = app.W;
  app.layout = generateLayout(app.W, app.H, app.places.seed || 7, app.places.specials);
  const size = Math.min(mobile ? 2048 : 4096, app.renderer.capabilities.maxTextureSize);
  setGroundTexture(drawLayout(app.layout, size));
}

// ---------- תצלום לווין (שכבה שאפשר להזיז, לסובב ולהגדיל) ----------
function setSatellite(img) {
  app.satelliteImage = img;
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  app.satAspect = h / w;
  const max = Math.min(mobile ? 4096 : 8192, app.renderer.capabilities.maxTextureSize);
  const tex = new THREE.CanvasTexture(fitImage(img, max));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = app.renderer.capabilities.getMaxAnisotropy();
  if (app.satMesh.material.map) app.satMesh.material.map.dispose();
  app.satMesh.material.map = tex;
  app.satMesh.material.needsUpdate = true;
  app.satMesh.visible = true;
  const s = app.places.satellite || {};
  app.satT = { x: s.x ?? 0, z: s.z ?? 0, w: s.w ?? app.W, rot: s.rot ?? 0, opacity: s.opacity ?? 1 };
  applySatellite();
}
function applySatellite() {
  if (!app.satT) return;
  const t = app.satT;
  app.satMesh.position.set(t.x, 0.05, t.z);
  app.satMesh.rotation.y = (-t.rot * Math.PI) / 180;
  app.satMesh.scale.set(t.w, 1, t.w * app.satAspect);
  app.satMesh.material.opacity = t.opacity;
}
app.setSatellite = (img) => {
  setSatellite(img);
  if (!app.osm) {
    app.layout = null;
    app.H = app.W * app.satAspect;
    setGroundTexture(null);
    app.town.rebuild();
    app.specials.placeAll();
  }
};
app.applySatellite = applySatellite;

function fillFromLayout() {
  app.town.houses = toUVList(app.layout.houses);
  app.town.trees = toUVList(app.layout.trees);
}

function detectRoofs() {
  const res = detectFromImage(app.satelliteImage, app.W, app.H, app.places.seed || 7);
  if (!res) return 0;
  const clear = (o) => !app.places.specials.some((s) => {
    const r = s.type === 'school' ? 34 : 18;
    return Math.hypot(o.x - (s.u - 0.5) * app.W, o.z - (s.v - 0.5) * app.H) < r;
  });
  app.town.houses = toUVList(res.houses.filter(clear));
  app.town.trees = toUVList(res.trees.filter(clear));
  app.town.rebuild();
  return app.town.houses.length;
}
app.detectRoofs = detectRoofs;

app.regenerateProcedural = () => {
  if (app.osm) {
    app.town.trees = toUVList(app.osm.makeTrees(Math.floor(Math.random() * 1e6)));
    app.town.rebuildTrees();
    return;
  }
  app.satMesh.visible = false;
  app.satelliteImage = null;
  drawProceduralGround();
  fillFromLayout();
  app.town.rebuild();
  app.specials.placeAll();
};

app.applyPlacesData = (d) => {
  if (Array.isArray(d.houses)) app.town.houses = d.houses.map(parseHouse);
  if (Array.isArray(d.trees)) app.town.trees = d.trees.map(parseTree);
  if (d.spots) app.places.spots = d.spots;
  if (d.neighborhood) {
    for (const n of d.neighborhood) {
      const mine = app.places.neighborhood.find((x) => x.file === n.file);
      if (mine) Object.assign(mine, { u: n.u, v: n.v });
    }
  }
  if (d.satellite && app.satT) { Object.assign(app.satT, d.satellite); applySatellite(); }
  if (d.hiddenBuildings && app.osm) app.osm.hidden = new Set(d.hiddenBuildings);
  for (const s of d.specials || []) {
    const mine = app.places.specials.find((x) => x.id === s.id);
    if (mine) {
      Object.assign(mine, { u: s.u, v: s.v, rot: s.rot, buildings: s.buildings });
      app.specials.rebuild(mine);
    }
  }
  app.town.rebuild();
  app.specials.placeAll();
  if (app.osm) app.osm.rebuild();
};

app.buildPlacesData = () => {
  const p = app.places;
  const data = {
    version: 2,
    title: p.title,
    worldWidth: p.worldWidth || app.W,
    seed: p.seed || 7,
    specials: p.specials,
    spots: p.spots,
    neighborhood: p.neighborhood,
  };
  if (app.satT) {
    const t = app.satT;
    data.satellite = { ...(p.satellite?.file ? { file: p.satellite.file } : {}), x: r1(t.x), z: r1(t.z), w: r1(t.w), rot: Math.round(t.rot * 10) / 10, opacity: t.opacity };
  } else if (p.satellite) data.satellite = p.satellite;
  if (app.osm) data.hiddenBuildings = [...app.osm.hidden];
  data.houses = app.osm && !app.town.houses.length ? [] : app.town.houses.map((h) => [r5(h.u), r5(h.v), Math.round(h.rot), r1(h.w), r1(h.d), r1(h.h), h.c, h.r, h.t]);
  data.trees = app.town.trees.map((t) => [r5(t.u), r5(t.v), Math.round(t.s * 100) / 100, t.k, t.c]);
  return data;
};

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
// איזה בניין אמיתי נמצא מתחת לאצבע/עכבר
app.pickBuilding = (e) => {
  if (!app.osm) return null;
  setRay(e);
  const b = app.osm.pick(raycaster);
  if (b) return b;
  const p = app.groundPoint(e);
  return p ? app.osm.buildingAt(p.x, p.z) : null;
};
app.raycaster = raycaster;
app.setRay = setRay;

// ---------- כניסה ויציאה ממבנה ----------
let busy = false;
let savedCam = null;
async function enterSpecial(item) {
  if (busy || app.interior.open || app.editor.active) return;
  if (app.walk?.active) {
    // בהליכה: נכנסים ישר פנימה, בלי מעוף
    document.getElementById('fade').classList.add('on');
    await new Promise((r) => setTimeout(r, 450));
    document.getElementById('labels').style.display = 'none';
    app.interior.enter(item.spec);
    setTimeout(() => document.getElementById('fade').classList.remove('on'), 150);
    return;
  }
  busy = true;
  app.specials.setHover(item);
  savedCam = app.rig.getState();
  const pos = item.center.clone();
  pos.y = item.model.height * 0.3;
  const theta = item.model.fixed ? app.rig.getState().theta : item.group.rotation.y;
  await app.rig.flyTo(pos, { radius: Math.max(item.model.radius * 2.6, 45), phi: 1.0, theta, duration: 1.5 });
  document.getElementById('fade').classList.add('on');
  await app.rig.flyTo(pos, { radius: Math.max(item.model.radius * 0.45, 8), phi: 1.32, theta, duration: 0.75, noArc: true, ease: (t) => t * t });
  app.specials.setHover(null);
  document.getElementById('labels').style.display = 'none';
  app.interior.enter(item.spec);
  setTimeout(() => document.getElementById('fade').classList.remove('on'), 150);
  busy = false;
}

async function exitSpecial() {
  if (app.walk?.active) { document.getElementById('labels').style.display = ''; return; }
  busy = true;
  document.getElementById('labels').style.display = '';
  const st = savedCam || { target: new THREE.Vector3(), radius: homeRadius(), phi: 0.82, theta: 0.5 };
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
      name: it.spec.name, icon: it.spec.icon, kind: 'מבנה מיוחד', aliases: it.spec.aliases, priority: it.spec.id === 'home' ? 20 : 10,
      go: async () => {
        await goTo(it.center.clone(), { radius: Math.max(it.model.radius * 4, 170), phi: 0.75 });
        app.specials.setHover(it);
        setTimeout(() => { if (app.specials.hovered === it) app.specials.setHover(null); }, 3500);
      },
    });
  }
  for (const n of app.places.neighborhood) {
    items.push({
      name: n.name, icon: '📷', kind: 'מקום בשכונה', priority: 8,
      go: async () => {
        await goTo(new THREE.Vector3((n.u - 0.5) * app.W, 0, (n.v - 0.5) * app.H), { radius: 110, phi: 0.9 });
        app.pins.pulse(n);
      },
    });
  }
  for (const s of app.places.spots) {
    items.push({
      name: s.name, icon: s.icon || '📍', kind: 'נקודה', aliases: s.aliases, priority: 5,
      go: async () => {
        const x = (s.u - 0.5) * app.W, z = (s.v - 0.5) * app.H;
        showPin(x, z, s.name);
        await goTo(new THREE.Vector3(x, 0, z), { radius: 80, phi: 0.9 });
      },
    });
  }
  const streets = app.osm ? app.osm.streets : app.layout ? app.layout.streets : [];
  for (const st of streets) {
    const name = app.osm && !/^(רחוב|שדרות|שד'|דרך|סמטת|כיכר)/.test(st.name) ? 'רחוב ' + st.name : st.name;
    items.push({
      name, icon: '🛣️', kind: 'רחוב', aliases: [st.name],
      go: async () => {
        showPin(st.x, st.z, name);
        await goTo(new THREE.Vector3(st.x, 0, st.z), { radius: 130, phi: 0.85 });
      },
    });
  }
  if (app.osm) {
    for (const p of app.osm.places()) {
      if (Math.abs(p.x) > app.W / 2 || Math.abs(p.z) > app.H / 2) continue;
      items.push({
        name: p.name, icon: '📌', kind: 'מקום',
        go: async () => {
          showPin(p.x, p.z, p.name);
          await goTo(new THREE.Vector3(p.x, 0, p.z), { radius: 100, phi: 0.9 });
        },
      });
    }
  }
  items.push({
    name: 'מבט על', icon: '🏘️', kind: 'כל השכונה', aliases: ['מרכז', 'הכל', 'מרכז העיירה'],
    go: () => goHome(),
  });
  return items;
}

// מרחק "מבט על" – בטלפון לאורך צריך להתרחק יותר
// בהליכה – קופצים למקום במקום לעוף אליו
function goTo(target, opts) {
  if (app.walk?.active) { app.walk.teleport(target.x, target.z, target.x, target.z); return Promise.resolve(); }
  return app.rig.flyTo(target, opts);
}

function homeRadius() {
  return Math.max(app.W, app.H) * 0.7 * (innerWidth < innerHeight ? 1.5 : 1);
}
function goHome() {
  if (app.walk?.active) app.walk.stop();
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
    if (!hoverPending || busy || app.editor.active || app.walk.active) return;
    setRay(hoverPending);
    const item = app.specials.pick(raycaster);
    if (item !== app.specials.hovered) app.specials.setHover(item);
    c.style.cursor = item ? 'pointer' : '';
    hoverPending = null;
  };
  c.addEventListener('contextmenu', (e) => e.preventDefault());

  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-edit').addEventListener('click', () => { if (!app.walk.active) app.editor.toggle(); });
  document.getElementById('btn-help').addEventListener('click', showHelp);
  document.getElementById('btn-night').addEventListener('click', () => setNight(!app.night));
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || app.interior.open) return;
    if ((e.key === 'e' || e.key === 'E' || e.key === 'ק') && !app.walk.active) app.editor.toggle();
    if (e.key === 'Escape' && app.editor.active) app.editor.toggle(false);
    if (e.key === 'h' || e.key === 'H' || e.key === 'י') goHome();
    if (e.key === 'n' || e.key === 'N' || e.key === 'מ') setNight(!app.night);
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
    📷 <b>לחיצה על סיכה</b> – תמונה של המקום<br>
    🔎 <b>חיפוש</b> – כתבו שם של מקום או רחוב<br>
    ✏️ <b>עורך (E)</b> – בתים, עצים, מבנים ויישור תצלום הלווין</p>
    <p>📷 תמונות מעלים לתיקיות <code>assets/</code> במאגר (יש שם הסבר בכל תיקייה).</p>
    ${app.osm ? '<p>🗺️ מפת הבניינים והרחובות: © OpenStreetMap contributors</p>' : ''}`);
}

// ---------- יום ולילה ----------
const DAY = { bg: new THREE.Color('#9fd8ff'), fog: new THREE.Color('#bfe6ff'), sky: new THREE.Color('#dff1ff'), sun: new THREE.Color('#fff3d6') };
const NIGHT = { bg: new THREE.Color('#141d36'), fog: new THREE.Color('#1b2645'), sky: new THREE.Color('#5d72ad'), sun: new THREE.Color('#9db4ff') };
app.nightT = 0;
function setNight(on) {
  app.night = on;
  document.getElementById('btn-night').textContent = on ? '☀️' : '🌙';
  toast(on ? '🌙 לילה טוב! החלונות נדלקים' : '☀️ בוקר טוב!', 1800);
}
function updateDayNight(dt) {
  const target = app.night ? 1 : 0;
  if (app.nightT === target) return;
  app.nightT += Math.sign(target - app.nightT) * Math.min(Math.abs(target - app.nightT), dt * 0.6);
  const n = app.nightT;
  app.scene.background.copy(DAY.bg).lerp(NIGHT.bg, n);
  app.scene.fog.color.copy(DAY.fog).lerp(NIGHT.fog, n);
  app.hemi.color.copy(DAY.sky).lerp(NIGHT.sky, n);
  app.hemi.intensity = 1.5 - 1.05 * n;
  app.sun.color.copy(DAY.sun).lerp(NIGHT.sun, n);
  app.sun.intensity = 2.4 - 2.05 * n;
  const glow = Math.max(0, n * 1.6 - 0.4);
  app.windowGlow = glow;
  if (app.osm) app.osm.setWindowGlow(glow);
  app.town.setWindowGlow(glow);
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
  if (app.walk.active) app.walk.update(dt); else app.rig.update(dt);
  updateDayNight(dt);
  app.checkHover();
  app.specials.update(dt, t, app.rig.camera, innerWidth, innerHeight);
  if (app.cars) app.cars.update(dt);
  app.life.update(dt, t);

  const walking = app.walk.active;
  const target = walking ? app.walk.pos.clone().setY(0) : app.rig.controls.target;
  const radius = walking ? 60 : app.rig.camera.position.distanceTo(target);
  app.pins.update(app.rig.camera, innerWidth, innerHeight, radius);

  // הצל עוקב אחרי המצלמה, כדי שיהיה חד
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
  app.scene.fog.near = walking ? 150 : radius * 1.3;
  app.scene.fog.far = walking ? 900 : radius * 4 + 400;

  // סיכה קופצת
  const p = app.pin;
  if (p.g.visible) {
    p.g.position.y = Math.abs(Math.sin(t * 4)) * 3;
    p.g.rotation.y += dt * 2;
    const v = p.g.position.clone(); v.y = 13;
    v.project(app.rig.camera);
    p.label.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px)`;
    if (performance.now() / 1000 > p.until) { p.g.visible = false; p.label.hidden = true; }
  }

  app.renderer.render(app.scene, app.rig.camera);
}

boot().catch((err) => {
  console.error(err);
  ltext.textContent = 'אופס! משהו השתבש: ' + err.message;
});
