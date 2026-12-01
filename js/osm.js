// השכונה האמיתית מ-OpenStreetMap: בניינים בתלת־ממד, רחובות, פארקים ועצים
// הנתונים נמצאים בקובץ data/osm.json (נוצר ע"י tools/fetch_osm.py) – © OpenStreetMap contributors
import * as THREE from 'three';
import { makeRng } from './util.js';
import { WALL_COLORS, ROOF_COLORS } from './town.js';

const FLAT_ROOFS = ['#f3efe4', '#e6e1d6', '#dfe6ea', '#ffe3b8', '#d9f2cf', '#ffd6cc', '#d8e8ff', '#f6e7ff', '#fff3b0', '#ececec'];
const ROAD_W = {
  motorway: 16, trunk: 14, primary: 12, secondary: 11, tertiary: 9, unclassified: 7, residential: 7,
  living_street: 6, service: 4.5, pedestrian: 5, track: 3, footway: 2, path: 2, cycleway: 2, steps: 2,
};
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track']);
const AREA_COLORS = {
  park: '#7fd36b', grass: '#93d67a', wood: '#5fb84f', playground: '#ffcf6b', pitch: '#3aa76d', water: '#4aa8e0',
  parking: '#a7acb4', school: '#f1e3c2', commercial: '#e6d9cf', industrial: '#d6d2cc', farm: '#c9e29a',
};
const AREA_ORDER = ['farm', 'industrial', 'commercial', 'school', 'grass', 'park', 'wood', 'parking', 'pitch', 'playground', 'water'];

export async function loadOSM() {
  try {
    const r = await fetch('data/osm.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const d = await r.json();
    return d && d.buildings ? d : null;
  } catch (e) {
    return null;
  }
}

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}
function isConvex(p) {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-6) continue;
    const s = Math.sign(cr);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}
export function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function polyLength(p) {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return L;
}
function pointAlong(p, t) {
  const L = polyLength(p) * t;
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (acc + d >= L) {
      const f = d ? (L - acc) / d : 0;
      return {
        x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f,
        z: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f,
        ang: Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]),
      };
    }
    acc += d;
  }
  const n = p.length - 1;
  return { x: p[n][0], z: p[n][1], ang: 0 };
}

// אריח חלון אחד לכל קומה – חוזר על עצמו לאורך הקירות
function windowTile(glow) {
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = glow ? '#000' : '#fff';
  ctx.fillRect(0, 0, S, S);
  if (glow) {
    ctx.fillStyle = '#ffd27a';
    ctx.fillRect(20, 18, 24, 26);
  } else {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(17, 15, 30, 32);
    ctx.fillStyle = '#6f9ac2'; ctx.fillRect(20, 18, 24, 26);
    ctx.fillStyle = '#a9cbe8'; ctx.fillRect(20, 18, 10, 11);
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fillRect(16, 47, 32, 4);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class OSMWorld {
  constructor(data, scene) {
    this.data = data;
    this.scene = scene;
    this.W = data.size[0];
    this.H = data.size[1];
    this.group = new THREE.Group();
    scene.add(this.group);
    this.hidden = new Set();
    this.special = new Set(); // בניינים ששייכים למבנה מיוחד – מצוירים בנפרד

    this.wallMat = new THREE.MeshLambertMaterial({
      vertexColors: true, map: windowTile(false), emissiveMap: windowTile(true),
      emissive: new THREE.Color('#ffcf6e'), emissiveIntensity: 0,
    });
    this.roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this._prepBuildings();
    this._prepRoads();
  }

  // ---------- הכנת הבניינים ----------
  _prepBuildings() {
    this.buildings = [];
    this.byId = new Map();
    for (const b of this.data.buildings) {
      const p = b.p;
      if (p.length < 3) continue;
      const A = signedArea(p);
      const area = Math.abs(A);
      if (area < 6) continue;
      const rng = makeRng((b.id % 2147483647) * 7 + 13);
      let cx = 0, cz = 0;
      for (const q of p) { cx += q[0]; cz += q[1]; }
      cx /= p.length; cz /= p.length;
      let levels = b.lv || (b.h ? b.h / 3.1 : 0);
      if (!levels) {
        if (['garage', 'garages', 'shed', 'roof', 'carport', 'hut', 'kiosk', 'service'].includes(b.k)) levels = 1;
        else if (b.k === 'school') levels = rng.int(2, 3);
        else if (area < 90) levels = rng.int(1, 2);
        else if (area < 260) levels = rng.int(1, 3);
        else if (area < 700) levels = rng.int(3, 6);
        else levels = rng.int(4, 8);
      }
      const h = b.h || levels * 3.1 + 0.4;
      const gable = p.length === 4 && isConvex(p) && area < 260 && levels <= 3 && b.k !== 'roof' && rng() < 0.8;
      const info = {
        id: b.id, p, A, area, cx, cz, h, levels, gable, name: b.n,
        wall: new THREE.Color(WALL_COLORS[rng.int(0, WALL_COLORS.length - 1)]),
        roof: new THREE.Color(gable ? ROOF_COLORS[rng.int(0, ROOF_COLORS.length - 1)] : FLAT_ROOFS[rng.int(0, FLAT_ROOFS.length - 1)]),
        solar: !gable && area > 40 && area < 1200 && rng() < 0.65,
        minX: Math.min(...p.map((q) => q[0])), maxX: Math.max(...p.map((q) => q[0])),
        minZ: Math.min(...p.map((q) => q[1])), maxZ: Math.max(...p.map((q) => q[1])),
      };
      info.index = this.buildings.length;
      this.buildings.push(info);
      this.byId.set(b.id, info);
    }
    // רשת חיפוש מהירה: איזה בניין נמצא בנקודה
    this.cell = 25;
    this.grid = new Map();
    for (const b of this.buildings) {
      for (let gx = Math.floor(b.minX / this.cell); gx <= Math.floor(b.maxX / this.cell); gx++) {
        for (let gz = Math.floor(b.minZ / this.cell); gz <= Math.floor(b.maxZ / this.cell); gz++) {
          const k = gx + ',' + gz;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(b);
        }
      }
    }
  }

  buildingAt(x, z) {
    const list = this.grid.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell)) || [];
    return list.find((b) => !this.hidden.has(b.id) && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInPoly(x, z, b.p)) || null;
  }

  // ---------- גאומטריה של בניינים ----------
  // מחזיר {walls, roofs} – גאומטריה ממוזגת אחת לכל רשימת בניינים (קריאת ציור אחת!)
  buildGeometry(list) {
    const W = { pos: [], nor: [], col: [], uv: [], tri: [] };
    const R = { pos: [], nor: [], col: [], tri: [] };
    const v = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const tri = (G, p0, p1, p2, want, color, idx, uvs) => {
      let n = cross(v(p0, p1), v(p0, p2));
      if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) {
        [p1, p2] = [p2, p1];
        if (uvs) uvs = [uvs[0], uvs[2], uvs[1]];
        n = [-n[0], -n[1], -n[2]];
      }
      const L = Math.hypot(n[0], n[1], n[2]) || 1;
      for (const p of [p0, p1, p2]) {
        G.pos.push(p[0], p[1], p[2]);
        G.nor.push(n[0] / L, n[1] / L, n[2] / L);
        G.col.push(color.r, color.g, color.b);
      }
      if (G.uv) G.uv.push(...(uvs ? uvs.flat() : [0.02, 0.02, 0.02, 0.02, 0.02, 0.02]));
      G.tri.push(idx);
    };

    for (const b of list) {
      const p = b.p, n = p.length, h = b.h;
      const outward = (dx, dz) => (b.A > 0 ? [dz, 0, -dx] : [-dz, 0, dx]);
      // קירות
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const a = p[i], c = p[(i + 1) % n];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const want = outward(dx, dz);
        const A0 = [a[0], 0, a[1]], B0 = [c[0], 0, c[1]], A1 = [a[0], h, a[1]], B1 = [c[0], h, c[1]];
        const u0 = acc / 3.2, u1 = (acc + len) / 3.2, vv = h / 3.1;
        tri(W, A0, B0, B1, want, b.wall, b.index, [[u0, 0], [u1, 0], [u1, vv]]);
        tri(W, A0, B1, A1, want, b.wall, b.index, [[u0, 0], [u1, vv], [u0, vv]]);
        acc += len;
      }
      // גג
      if (b.gable) {
        const L = (i) => Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][1] - p[i][1]);
        const s = L(0) + L(2) <= L(1) + L(3) ? 0 : 1; // הצלעות הקצרות: s, s+2
        const P = (i) => p[(s + i) % 4];
        const [A, B, C, D] = [P(0), P(1), P(2), P(3)];
        const short = Math.min(L(s), L((s + 2) % 4));
        const rise = Math.min(short * 0.42, 4.5);
        const m1 = [(A[0] + B[0]) / 2, h + rise, (A[1] + B[1]) / 2];
        const m2 = [(C[0] + D[0]) / 2, h + rise, (C[1] + D[1]) / 2];
        const a3 = [A[0], h, A[1]], b3 = [B[0], h, B[1]], c3 = [C[0], h, C[1]], d3 = [D[0], h, D[1]];
        const up = [0, 1, 0];
        // שני שיפועים
        tri(R, b3, c3, m2, up, b.roof, b.index); tri(R, b3, m2, m1, up, b.roof, b.index);
        tri(R, d3, a3, m1, up, b.roof, b.index); tri(R, d3, m1, m2, up, b.roof, b.index);
        // משולשי קצה בצבע הקיר
        tri(W, a3, b3, m1, outward(B[0] - A[0], B[1] - A[1]), b.wall, b.index);
        tri(W, c3, d3, m2, outward(D[0] - C[0], D[1] - C[1]), b.wall, b.index);
      } else {
        const faces = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
        for (const [i0, i1, i2] of faces) {
          tri(R, [p[i0][0], h, p[i0][1]], [p[i1][0], h, p[i1][1]], [p[i2][0], h, p[i2][1]], [0, 1, 0], b.roof, b.index);
        }
      }
    }
    const make = (G) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
      if (G.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      g.computeBoundingSphere();
      g.userData.tri = Int32Array.from(G.tri);
      return g;
    };
    return { walls: make(W), roofs: make(R) };
  }

  // בונה מחדש את כל הבניינים (חוץ מנסתרים ומיוחדים)
  rebuild() {
    for (const m of [...this.group.children]) { this.group.remove(m); m.geometry.dispose(); }
    const list = this.buildings.filter((b) => !this.hidden.has(b.id) && !this.special.has(b.id));
    const { walls, roofs } = this.buildGeometry(list);
    this.wallMesh = new THREE.Mesh(walls, this.wallMat);
    this.roofMesh = new THREE.Mesh(roofs, this.roofMat);
    for (const m of [this.wallMesh, this.roofMesh]) {
      m.castShadow = true; m.receiveShadow = true;
      m.userData.list = list;
      this.group.add(m);
    }
    // דודי שמש על גגות שטוחים 😄
    const solar = list.filter((b) => b.solar);
    const tanks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.4, 1.6, 8).rotateZ(Math.PI / 2).translate(0, 0.4, 0), new THREE.MeshLambertMaterial({ color: '#f6f6f6' }), Math.max(1, solar.length));
    const panels = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.08, 1.2).rotateX(-0.6).translate(0, 0.55, 1.0), new THREE.MeshLambertMaterial({ color: '#2b4a7a' }), Math.max(1, solar.length));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
    solar.forEach((b, i) => {
      const ang = Math.atan2(b.p[1][1] - b.p[0][1], b.p[1][0] - b.p[0][0]);
      q.setFromEuler(e.set(0, -ang, 0));
      m4.compose(pos.set(b.cx, b.h, b.cz), q, one);
      tanks.setMatrixAt(i, m4); panels.setMatrixAt(i, m4);
    });
    tanks.count = panels.count = solar.length;
    for (const m of [tanks, panels]) { m.frustumCulled = false; this.group.add(m); }
  }

  // לחיצה על בניין → איזה בניין?
  pick(raycaster) {
    if (!this.wallMesh) return null;
    const hit = raycaster.intersectObjects([this.wallMesh, this.roofMesh], false)[0];
    if (!hit) return null;
    const idx = hit.object.geometry.userData.tri[hit.faceIndex];
    return this.buildings[idx] || null;
  }

  setWindowGlow(v) { this.wallMat.emissiveIntensity = v; }

  // ---------- רחובות ----------
  _prepRoads() {
    const byName = new Map();
    for (const r of this.data.roads) {
      if (!r.n || FOOT.has(r.t)) continue;
      const len = polyLength(r.p);
      const cur = byName.get(r.n);
      if (!cur || len > cur.len) byName.set(r.n, { r, len });
    }
    this.streets = [...byName.entries()].map(([name, { r }]) => {
      const m = pointAlong(r.p, 0.5);
      return { name, x: m.x, z: m.z };
    });

    // רשת כבישים למכוניות: צמתים לפי קואורדינטה משותפת
    const nodes = new Map();
    const key = (q) => q[0].toFixed(1) + ',' + q[1].toFixed(1);
    const node = (q) => {
      const k = key(q);
      if (!nodes.has(k)) nodes.set(k, { x: q[0], z: q[1], out: [], k });
      return nodes.get(k);
    };
    for (const r of this.data.roads) {
      if (!DRIVABLE.has(r.t)) continue;
      const lane = (ROAD_W[r.t.replace('_link', '')] || 7) / 4;
      for (let i = 1; i < r.p.length; i++) {
        const a = node(r.p[i - 1]), b = node(r.p[i]);
        if (a === b) continue;
        a.out.push({ to: b, lane });
        if (!r.o) b.out.push({ to: a, lane });
      }
    }
    this.roadNodes = [...nodes.values()].filter((n) => n.out.length);
  }

  // ---------- עצים ----------
  makeTrees(seed = 5) {
    const rng = makeRng(seed);
    const trees = [];
    const ok = (x, z) => Math.abs(x) < this.W / 2 && Math.abs(z) < this.H / 2 && !this.buildingAt(x, z);
    const add = (x, z, k) => {
      if (!ok(x, z)) return;
      trees.push({ x, z, s: rng.range(0.85, 1.4), k: k ?? (rng() < 0.6 ? 0 : rng() < 0.5 ? 1 : 2), c: rng.int(0, 4) });
    };
    for (const t of this.data.trees || []) add(t[0], t[1]);
    for (const a of this.data.areas) {
      const dens = { park: 110, wood: 35, grass: 450, playground: 300, school: 600 }[a.t];
      if (!dens) continue;
      const area = Math.abs(signedArea(a.p));
      const n = Math.min(400, Math.floor(area / dens));
      const xs = a.p.map((q) => q[0]), zs = a.p.map((q) => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
        const x = rng.range(x0, x1), z = rng.range(z0, z1);
        if (!pointInPoly(x, z, a.p)) continue;
        add(x, z, a.t === 'wood' ? (rng() < 0.5 ? 1 : 0) : undefined);
        i++;
      }
    }
    // עצים לאורך רחובות מגורים
    for (const r of this.data.roads) {
      if (!['residential', 'living_street', 'tertiary', 'secondary', 'unclassified'].includes(r.t)) continue;
      const off = (ROAD_W[r.t] || 7) / 2 + 2.2;
      const L = polyLength(r.p);
      for (let s = 8; s < L - 8; s += rng.range(12, 20)) {
        if (rng() < 0.35) continue;
        const m = pointAlong(r.p, s / L);
        const side = rng() < 0.5 ? 1 : -1;
        add(m.x - Math.sin(m.ang) * off * side, m.z + Math.cos(m.ang) * off * side, rng() < 0.3 ? 2 : 0);
      }
    }
    return trees;
  }

  // ---------- ציור הקרקע ----------
  drawGround(size) {
    const { W, H } = this;
    const cv = document.createElement('canvas');
    const s = size / Math.max(W, H);
    cv.width = Math.round(W * s); cv.height = Math.round(H * s);
    const ctx = cv.getContext('2d');
    const k = s;
    const X = (x) => (x + W / 2) * k, Z = (z) => (z + H / 2) * k;
    const rng = makeRng(99);
    ctx.fillStyle = '#a6d98a';
    ctx.fillRect(0, 0, cv.width, cv.height);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(130,195,95,0.22)' : 'rgba(185,228,140,0.22)';
      ctx.beginPath(); ctx.arc(rng() * cv.width, rng() * cv.height, rng.range(4, 25) * k, 0, Math.PI * 2); ctx.fill();
    }
    const poly = (p) => {
      ctx.beginPath();
      p.forEach((q, i) => (i ? ctx.lineTo(X(q[0]), Z(q[1])) : ctx.moveTo(X(q[0]), Z(q[1]))));
      ctx.closePath();
    };
    const areas = [...this.data.areas].sort((a, b) => AREA_ORDER.indexOf(a.t) - AREA_ORDER.indexOf(b.t) || Math.abs(signedArea(b.p)) - Math.abs(signedArea(a.p)));
    for (const a of areas) {
      ctx.fillStyle = AREA_COLORS[a.t] || '#9fd47e';
      poly(a.p); ctx.fill();
      if (a.t === 'pitch' || a.t === 'playground') { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.5 * k; ctx.stroke(); }
      if (a.t === 'water') { ctx.strokeStyle = '#e9d9a3'; ctx.lineWidth = 1.5 * k; ctx.stroke(); }
      if (a.t === 'parking') {
        ctx.save(); poly(a.p); ctx.clip();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.25 * k;
        const xs = a.p.map((q) => q[0]);
        for (let x = Math.min(...xs); x < Math.max(...xs); x += 2.6) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), cv.height); ctx.stroke(); }
        ctx.restore();
      }
    }
    // מדרכה מתחת לכל בניין (חצר מרוצפת קטנה)
    ctx.fillStyle = 'rgba(225,220,205,0.85)';
    for (const b of this.buildings) {
      ctx.save();
      ctx.translate(X(b.cx), Z(b.cz)); ctx.scale(1.18, 1.18); ctx.translate(-X(b.cx), -Z(b.cz));
      poly(b.p); ctx.fill();
      ctx.restore();
    }
    const line = (p) => {
      ctx.beginPath();
      p.forEach((q, i) => (i ? ctx.lineTo(X(q[0]), Z(q[1])) : ctx.moveTo(X(q[0]), Z(q[1]))));
    };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const roads = this.data.roads;
    // שבילים
    for (const r of roads) {
      if (!FOOT.has(r.t)) continue;
      ctx.strokeStyle = r.t === 'pedestrian' ? '#e8e2d4' : '#efe0b5';
      ctx.lineWidth = (ROAD_W[r.t] || 2) * k; line(r.p); ctx.stroke();
    }
    const car = roads.filter((r) => !FOOT.has(r.t));
    const width = (r) => ROAD_W[r.t.replace('_link', '')] || 6;
    for (const r of car) { ctx.strokeStyle = '#dcdfe4'; ctx.lineWidth = (width(r) + 3.5) * k; line(r.p); ctx.stroke(); }
    for (const r of car) { ctx.strokeStyle = r.t === 'service' ? '#7b818c' : '#626977'; ctx.lineWidth = width(r) * k; line(r.p); ctx.stroke(); }
    for (const r of car) {
      if (r.t === 'service') continue;
      const major = ['primary', 'secondary', 'trunk', 'motorway'].includes(r.t);
      ctx.setLineDash(major ? [] : [3 * k, 3 * k]);
      ctx.strokeStyle = major ? '#ffd23f' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 0.35 * k; ctx.lineCap = 'butt';
      line(r.p); ctx.stroke();
    }
    ctx.setLineDash([]);
    // שמות רחובות
    ctx.font = `700 ${3 * k}px Rubik, Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
    const count = new Map();
    for (const r of [...car].sort((a, b) => polyLength(b.p) - polyLength(a.p))) {
      if (!r.n || polyLength(r.p) < 50) continue;
      const c = count.get(r.n) || 0;
      if (c >= 3) continue;
      count.set(r.n, c + 1);
      const m = pointAlong(r.p, 0.5);
      let ang = m.ang;
      if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      ctx.save();
      ctx.translate(X(m.x), Z(m.z)); ctx.rotate(ang);
      ctx.lineWidth = 0.6 * k; ctx.strokeStyle = 'rgba(40,45,60,0.9)';
      ctx.strokeText(r.n, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillText(r.n, 0, 0);
      ctx.restore();
    }
    return cv;
  }

  // מקומות עם שם (לחיפוש ולמיקום סיכות)
  places() {
    const seen = new Set(), out = [];
    for (const p of this.data.pois || []) {
      if (seen.has(p.n)) continue;
      seen.add(p.n);
      out.push({ name: p.n, x: p.p[0], z: p.p[1], t: p.t });
    }
    return out;
  }
}
