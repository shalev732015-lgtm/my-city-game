// השכונה האמיתית מ-OpenStreetMap: בניינים בתלת־ממד, רחובות, פארקים ועצים
// הנתונים נמצאים בקובץ data/osm.json (נוצר ע"י tools/fetch_osm.py) – © OpenStreetMap contributors
import * as THREE from 'three';
import { makeRng } from './util.js';
import { WALL_COLORS, ROOF_COLORS } from './town.js';

// צבעים של השכונה האמיתית: אבן בהירה לבנה-אפורה, גגות אפורים בהירים
const STONE = ['#f3f2ee', '#ebeae5', '#f0eee8', '#e6e5e0', '#eeece4'];
const FLAT_ROOFS = ['#d9d8d3', '#cfd0cc', '#dedcd5', '#d3d5d6'];
const BAY = 12.8; // רוחב האריח של החזית (4 עמודות חלונות)
const FLOOR = 3.1;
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
// הנקודה בתוך המצולע שהכי רחוקה מהשוליים (חיפוש ברשת של 4 מ')
export function deepestPoint(p) {
  const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
  let best = null, bestD = -1;
  for (let x = Math.min(...xs) + 2; x < Math.max(...xs); x += 4) {
    for (let z = Math.min(...zs) + 2; z < Math.max(...zs); z += 4) {
      if (!pointInPoly(x, z, p)) continue;
      let d = Infinity;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L));
        d = Math.min(d, Math.hypot(a[0] + t * dx - x, a[1] + t * dz - z));
      }
      if (d > bestD + 1e-9) { bestD = d; best = [x, z]; }
    }
  }
  return best || [xs[0], zs[0]];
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

// אריח חזית: קומה אחת, 4 עמודות – אבן לבנה, לוחות אפורים כהים וחלונות כהים (כמו המגדלים בשכונה)
function facadeTile(glow) {
  const Wd = 256, Hd = 64;
  const cv = document.createElement('canvas');
  cv.width = Wd; cv.height = Hd;
  const ctx = cv.getContext('2d');
  const bw = Wd / 4;
  if (glow) {
    // 8 עמודות × 4 קומות של חלונות מוארים באקראי, כדי שלא כל הקומות ייראו אותו דבר
    cv.width = 512; cv.height = 256;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 512, 256);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let f = 0; f < 4; f++) {
      for (let i = 0; i < 8; i++) {
        if (rnd() > 0.55) continue;
        ctx.fillStyle = rnd() < 0.8 ? '#ffcf73' : '#bfe3ff';
        const w = i % 2 ? 22 : 40;
        ctx.fillRect(i * bw + (bw - w) / 2, f * 64 + 12, w, 38);
      }
    }
  } else {
    // אבן לבנה עם פוגות
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, Wd, Hd);
    ctx.strokeStyle = 'rgba(150,150,145,0.35)'; ctx.lineWidth = 1;
    for (let y = 16; y < Hd; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(Wd, y); ctx.stroke(); }
    // לוחות אפורים כהים בעמודות 1 ו-3
    ctx.fillStyle = '#6a6f76';
    ctx.fillRect(bw + 6, 0, bw - 12, Hd);
    ctx.fillRect(3 * bw + 10, 0, bw - 20, Hd);
    ctx.strokeStyle = 'rgba(40,44,50,0.5)';
    for (let y = 21; y < Hd; y += 21) { ctx.beginPath(); ctx.moveTo(bw + 6, y); ctx.lineTo(2 * bw - 6, y); ctx.stroke(); }
    // חלונות כהים עם השתקפות
    for (let i = 0; i < 4; i++) {
      const w = i % 2 ? 22 : 40;
      const x = i * bw + (bw - w) / 2;
      ctx.fillStyle = '#2c3947'; ctx.fillRect(x, 12, w, 38);
      ctx.fillStyle = 'rgba(160,195,225,0.45)'; ctx.fillRect(x, 12, w * 0.4, 16);
      ctx.fillStyle = '#d9d9d4'; ctx.fillRect(x + w / 2 - 1, 12, 2, 38);
    }
    // פס לבן של רצפת הקומה
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, Hd - 5, Wd, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, Hd - 6, Wd, 1);
  }
  // פינה ריקה (לחלקים בלי חלונות: מעקה הגג, משולשי גמלון)
  ctx.fillStyle = glow ? '#000' : '#ffffff';
  ctx.fillRect(0, 0, 4, 4);
  if (glow) ctx.fillRect(0, cv.height - 8, 8, 8);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (glow) t.repeat.set(0.5, 0.25);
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
      vertexColors: true, map: facadeTile(false), emissiveMap: facadeTile(true),
      emissive: new THREE.Color('#ffcf6e'), emissiveIntensity: 0,
    });
    this.roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this._prepBuildings();
    this._prepRoads();
    this._prepPark();
    scene.add(this.parkDecor());
  }

  // ---------- הפארק המרכזי (כמו בהדמיה של השכונה) ----------
  _prepPark() {
    const parks = this.data.areas.filter((a) => a.t === 'park').sort((a, b) => Math.abs(signedArea(b.p)) - Math.abs(signedArea(a.p)));
    if (!parks.length) return;
    const poly = parks[0].p;
    let cx = 0, cz = 0; // eslint-disable-line prefer-const
    for (const q of poly) { cx += q[0]; cz += q[1]; }
    cx /= poly.length; cz /= poly.length;
    let sxx = 0, szz = 0, sxz = 0;
    for (const q of poly) { const dx = q[0] - cx, dz = q[1] - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    // הנקודה הכי "עמוקה" בתוך הפארק (הפארק לא תמיד קמור)
    [cx, cz] = deepestPoint(poly);
    const ax = [Math.cos(ang), Math.sin(ang)], pp = [-Math.sin(ang), Math.cos(ang)];
    const inside = (x, z) => pointInPoly(x, z, poly);
    const P0 = (a, b) => [cx + ax[0] * a + pp[0] * b, cz + ax[1] * a + pp[1] * b];
    // השביל הארוך: הקו הכי ארוך בכיוון הפארק שכולו בתוך הפארק
    let best = { len: 0, b: 0, a0: 0, a1: 0 };
    for (let b = -160; b <= 160; b += 4) {
      let st = null;
      for (let a = -500; a <= 500; a += 2) {
        const [x, z] = P0(a, b);
        if (inside(x, z) && inside(...P0(a, b - 5)) && inside(...P0(a, b + 5))) {
          if (st === null) st = a;
          if (a - st > best.len) best = { len: a - st, b, a0: st, a1: a };
        } else st = null;
      }
    }
    const mid = (best.a0 + best.a1) / 2;
    [cx, cz] = P0(mid, best.b);
    const half = best.len / 2;
    const P = (a, b) => [cx + ax[0] * a + pp[0] * b, cz + ax[1] * a + pp[1] * b];
    const fits = (x, z, r) => {
      for (let i = 0; i < 12; i++) if (!inside(x + Math.cos(i * 0.5236) * r, z + Math.sin(i * 0.5236) * r)) return false;
      return inside(x, z);
    };
    // השביל העגול מעץ – ליד השביל הארוך, רק אם נכנס כולו לפארק
    let ring = null, side = 1;
    for (const f of [0.3, 0.7, 0.5, 0.2, 0.8]) {
      for (const sd of [1, -1]) {
        const [x, z] = P(-half + best.len * f, 27 * sd);
        if (!ring && fits(x, z, 22)) { ring = { c: [x, z], r: 17, w: 3.6 }; side = sd; }
      }
    }
    // מקום פנוי ל"הבית בפארק" (מודל ברוחב ~34 מ')
    let houseSpot = null;
    for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      for (const off of [32, 42, 52]) {
        const [x, z] = P(-half + best.len * f, -off * side);
        const clearRing = !ring || Math.hypot(x - ring.c[0], z - ring.c[1]) > ring.r + 24;
        if (!houseSpot && clearRing && fits(x, z, 19)) houseSpot = [x, z];
      }
    }
    this.park = {
      poly, cx, cz, ax, pp, t0: half, t1: half, P, side, ring, houseSpot,
      path: [P(-half + 2, 0), P(half - 2, 0)],
    };
  }

  inPark(x, z) { return this.park && pointInPoly(x, z, this.park.poly); }

  // מפרשי צל שחורים על עמודים, כמו בהדמיה
  parkDecor() {
    const g = new THREE.Group();
    if (!this.park) return g;
    const { P, t0, t1, side } = this.park;
    const sailMat = new THREE.MeshLambertMaterial({ color: '#2f3539', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
    const poleMat = new THREE.MeshLambertMaterial({ color: '#555b60' });
    const spots = [[-t0 * 0.55, 15 * side], [t1 * 0.6, -15 * side]];
    for (const [a, b] of spots) {
      const [x, z] = P(a, b);
      if (!this.inPark(x, z)) continue;
      const geo = new THREE.PlaneGeometry(16, 11, 6, 4).rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) / 8, v = pos.getZ(i) / 5.5;
        pos.setY(i, 4.2 - 1.4 * (1 - u * u) * (1 - v * v) + (u > 0 ? 0.8 : 0)); // שקוע באמצע
      }
      geo.computeVertexNormals();
      const sail = new THREE.Mesh(geo, sailMat);
      sail.position.set(x, 0, z);
      sail.rotation.y = -Math.atan2(this.park.ax[1], this.park.ax[0]);
      sail.castShadow = true;
      g.add(sail);
      for (const [px, pz] of [[-8, -5.5], [8, -5.5], [8, 5.5], [-8, 5.5]]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, px > 0 ? 5 : 4.2, 6), poleMat);
        const v = new THREE.Vector3(px, (px > 0 ? 5 : 4.2) / 2, pz).applyAxisAngle(new THREE.Vector3(0, 1, 0), sail.rotation.y);
        pole.position.set(x + v.x, v.y, z + v.z);
        g.add(pole);
      }
    }
    return g;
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
      // גובה: לפי OSM אם יש; אחרת – מגדלי מגורים של 10–14 קומות כמו בשכונה
      const small = ['garage', 'garages', 'shed', 'roof', 'carport', 'hut', 'kiosk', 'service', 'transformer_tower'].includes(b.k);
      const civic = ['school', 'kindergarten', 'commercial', 'retail', 'public', 'industrial', 'synagogue', 'civic'].includes(b.k);
      let levels = b.lv || (b.h ? b.h / FLOOR : 0);
      if (!levels) {
        if (small || area < 60) levels = 1;
        else if (civic) levels = rng.int(2, 3);
        else if (area < 150) levels = rng.int(2, 4);
        else if (area < 280) levels = rng.int(7, 10);
        else levels = rng.int(10, 14);
      }
      levels = Math.max(1, Math.round(levels));
      const h = b.h || levels * FLOOR + 0.4;
      const tower = levels >= 5 && !civic;
      const gable = p.length === 4 && isConvex(p) && area < 160 && levels <= 2 && !civic && b.k !== 'roof' && rng() < 0.7;
      const info = {
        id: b.id, p, A, area, cx, cz, h, levels, gable, tower, name: b.n,
        wall: new THREE.Color(gable ? WALL_COLORS[rng.int(0, WALL_COLORS.length - 1)] : civic ? '#efe6d4' : STONE[rng.int(0, STONE.length - 1)]),
        roof: new THREE.Color(gable ? ROOF_COLORS[rng.int(0, ROOF_COLORS.length - 1)] : FLAT_ROOFS[rng.int(0, FLAT_ROOFS.length - 1)]),
        solar: !gable && !tower && area > 40 && area < 1200 && rng() < 0.6,
        penthouse: tower && area > 150,
        minX: Math.min(...p.map((q) => q[0])), maxX: Math.max(...p.map((q) => q[0])),
        minZ: Math.min(...p.map((q) => q[1])), maxZ: Math.max(...p.map((q) => q[1])),
      };
      info.top = h + (info.penthouse ? FLOOR : gable ? 4 : 1);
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
      const outward = (dx, dz) => {
        const L = Math.hypot(dx, dz) || 1;
        return b.A > 0 ? [dz / L, 0, -dx / L] : [-dz / L, 0, dx / L];
      };
      // קירות
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const a = p[i], c = p[(i + 1) % n];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const want = outward(dx, dz);
        const A0 = [a[0], 0, a[1]], B0 = [c[0], 0, c[1]], A1 = [a[0], h, a[1]], B1 = [c[0], h, c[1]];
        const u0 = acc / BAY, u1 = (acc + len) / BAY, vv = h / FLOOR;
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
        // מעקה בגג (קיר נמוך, משני הצדדים)
        const ph = 1.0;
        for (let i = 0; i < n; i++) {
          const a = p[i], c = p[(i + 1) % n];
          const o = outward(c[0] - a[0], c[1] - a[1]);
          const A1 = [a[0], h, a[1]], B1 = [c[0], h, c[1]], A2 = [a[0], h + ph, a[1]], B2 = [c[0], h + ph, c[1]];
          for (const want of [o, [-o[0], 0, -o[2]]]) {
            tri(W, A1, B1, B2, want, b.wall, b.index);
            tri(W, A1, B2, A2, want, b.wall, b.index);
          }
        }
        // קומת גג נסוגה (פנטהאוז)
        if (b.penthouse) {
          const q = p.map((v) => [b.cx + (v[0] - b.cx) * 0.68, b.cz + (v[1] - b.cz) * 0.68]);
          const top = h + FLOOR;
          let acc2 = 0;
          for (let i = 0; i < n; i++) {
            const a = q[i], c = q[(i + 1) % n];
            const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
            if (len < 0.01) continue;
            const want = outward(dx, dz);
            const u0 = acc2 / BAY, u1 = (acc2 + len) / BAY;
            const A0 = [a[0], h, a[1]], B0 = [c[0], h, c[1]], A1 = [a[0], top, a[1]], B1 = [c[0], top, c[1]];
            tri(W, A0, B0, B1, want, b.wall, b.index, [[u0, 0], [u1, 0], [u1, 1]]);
            tri(W, A0, B1, A1, want, b.wall, b.index, [[u0, 0], [u1, 1], [u0, 1]]);
            acc2 += len;
          }
          for (const [i0, i1, i2] of faces) {
            tri(R, [q[i0][0], top, q[i0][1]], [q[i1][0], top, q[i1][1]], [q[i2][0], top, q[i2][1]], [0, 1, 0], b.roof, b.index);
          }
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
    for (const m of [...this.group.children]) {
      this.group.remove(m);
      m.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry && o !== m.parent) o.geometry.dispose?.(); });
    }
    const list = this.buildings.filter((b) => !this.hidden.has(b.id) && !this.special.has(b.id));
    const { walls, roofs } = this.buildGeometry(list);
    this.wallMesh = new THREE.Mesh(walls, this.wallMat);
    this.roofMesh = new THREE.Mesh(roofs, this.roofMat);
    for (const m of [this.wallMesh, this.roofMesh]) {
      m.castShadow = true; m.receiveShadow = true;
      m.userData.list = list;
      this.group.add(m);
    }
    this.group.add(this.buildDetails(list));
  }

  // פרטים קטנים: מרפסות עם מעקה זכוכית, פרגולות על הגג ודודי שמש – הכל ב-InstancedMesh
  buildDetails(list) {
    if (!this.detailMats) {
      this.detailMats = {
        slab: new THREE.MeshLambertMaterial({ color: '#f4f3ef' }),
        glass: new THREE.MeshLambertMaterial({ color: '#7fb0d6', transparent: true, opacity: 0.55, depthWrite: false }),
        dark: new THREE.MeshLambertMaterial({ color: '#4d5359' }),
        tank: new THREE.MeshLambertMaterial({ color: '#f6f6f6' }),
        panel: new THREE.MeshLambertMaterial({ color: '#2b4a7a' }),
      };
      this.detailGeo = {
        box: new THREE.BoxGeometry(1, 1, 1),
        tank: new THREE.CylinderGeometry(0.4, 0.4, 1.6, 8).rotateZ(Math.PI / 2).translate(0, 0.4, 0),
        panel: new THREE.BoxGeometry(1.8, 0.08, 1.2).rotateX(-0.6).translate(0, 0.55, 1.0),
      };
    }
    const M = this.detailMats, G = this.detailGeo;
    const lists = { slab: [], glass: [], dark: [], tank: [], panel: [] };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    const put = (key, x, y, z, ang, sx, sy, sz) => {
      q.setFromEuler(e.set(0, ang, 0));
      lists[key].push(m4.compose(pos.set(x, y, z), q, sc.set(sx, sy, sz)).clone());
    };
    for (const b of list) {
      const p = b.p, n = p.length;
      if (b.tower) {
        // מרפסות: על הצלעות הארוכות, עד 3 טורים בצלע, בכל קומה חוץ מהקרקע
        for (let i = 0; i < n; i++) {
          const a = p[i], c = p[(i + 1) % n];
          const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
          if (len < 9) continue;
          const ux = dx / len, uz = dz / len;
          const ox = b.A > 0 ? uz : -uz, oz = b.A > 0 ? -ux : ux; // כיוון החוצה
          const ang = Math.atan2(-uz, ux);
          const stacks = Math.min(3, Math.floor(len / 8));
          for (let k = 0; k < stacks; k++) {
            const t = (k + 0.5) / stacks;
            const bx = a[0] + dx * t, bz = a[1] + dz * t;
            const bwid = Math.min(4.6, len / stacks - 1.2);
            for (let f = 1; f < b.levels; f++) {
              const y = f * FLOOR;
              put('slab', bx + ox * 0.85, y + 0.11, bz + oz * 0.85, ang, bwid, 0.22, 1.7);
              put('glass', bx + ox * 1.66, y + 0.72, bz + oz * 1.66, ang, bwid, 1.0, 0.06);
            }
          }
        }
        // פרגולה על הגג ליד קומת הגג
        let li = 0, best = 0;
        for (let i = 0; i < n; i++) {
          const L = Math.hypot(p[(i + 1) % n][0] - p[i][0], p[(i + 1) % n][1] - p[i][1]);
          if (L > best) { best = L; li = i; }
        }
        const a = p[li], c = p[(li + 1) % n];
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        const ux = (c[0] - a[0]) / best, uz = (c[1] - a[1]) / best;
        const ang = Math.atan2(-uz, ux);
        // נקודה בין שפת הגג לבין קומת הגג
        const px = mx + (b.cx - mx) * 0.16, pz = mz + (b.cz - mz) * 0.16;
        const plen = Math.min(best * 0.5, 9);
        for (let k = -3; k <= 3; k++) {
          const ix = px + (b.cx - mx) * 0.03 * k, iz = pz + (b.cz - mz) * 0.03 * k;
          put('dark', ix, b.h + 2.7, iz, ang, plen, 0.12, 0.18);
        }
        for (const sgn of [-1, 1]) put('dark', px + ux * plen / 2 * sgn, b.h + 1.35, pz + uz * plen / 2 * sgn, ang, 0.2, 2.7, 0.2);
      } else if (b.solar) {
        const ang = Math.atan2(-(p[1][1] - p[0][1]), p[1][0] - p[0][0]);
        put('tank', b.cx, b.h, b.cz, ang, 1, 1, 1);
        put('panel', b.cx, b.h, b.cz, ang, 1, 1, 1);
      }
    }
    const group = new THREE.Group();
    for (const [key, mats] of Object.entries(lists)) {
      if (!mats.length) continue;
      const geo = key === 'tank' ? G.tank : key === 'panel' ? G.panel : G.box;
      const mesh = new THREE.InstancedMesh(geo, M[key], mats.length);
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = key === 'slab' || key === 'dark';
      mesh.receiveShadow = key === 'slab';
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    return group;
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
  makeTrees(seed = 5, avoid = []) {
    const rng = makeRng(seed);
    const trees = [];
    const ok = (x, z) => Math.abs(x) < this.W / 2 && Math.abs(z) < this.H / 2 && !this.buildingAt(x, z) &&
      !avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r);
    const add = (x, z, k) => {
      if (!ok(x, z)) return;
      trees.push({ x, z, s: rng.range(0.85, 1.4), k: k ?? (rng() < 0.6 ? 0 : rng() < 0.5 ? 1 : 2), c: rng.int(0, 4) });
    };
    for (const t of this.data.trees || []) add(t[0], t[1]);
    for (const a of this.data.areas) {
      if (this.park && a.p === this.park.poly) continue;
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
    // הפארק המרכזי: שדרת עצים משני צדי השביל הארוך, ועוד הרבה עצים על הדשא
    if (this.park) {
      const { P, t0, t1, ring, poly } = this.park;
      const ringC = ring ? ring.c : [1e9, 1e9], ringR = ring ? ring.r : 0;
      for (let a = -t0 + 6; a < t1 - 6; a += 8) {
        for (const b of [-5.5, 5.5]) { const [x, z] = P(a, b); if (pointInPoly(x, z, poly)) add(x, z, 0); }
      }
      const n = Math.floor(Math.abs(signedArea(poly)) / 70);
      const xs = poly.map((q) => q[0]), zs = poly.map((q) => q[1]);
      for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
        const x = rng.range(Math.min(...xs), Math.max(...xs)), z = rng.range(Math.min(...zs), Math.max(...zs));
        if (!pointInPoly(x, z, poly)) continue;
        const along = (x - this.park.cx) * this.park.ax[0] + (z - this.park.cz) * this.park.ax[1];
        const across = (x - this.park.cx) * this.park.pp[0] + (z - this.park.cz) * this.park.pp[1];
        if (Math.abs(across) < 9 && along > -t0 && along < t1) continue; // השביל והשדרה
        const dr = Math.hypot(x - ringC[0], z - ringC[1]);
        if (Math.abs(dr - ringR) < 4.5) continue; // השביל העגול
        add(x, z, rng() < 0.75 ? 0 : 1);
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
    const poly_ = (pts) => poly(pts);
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
    // הפארק המרכזי: דשא ירוק, שביל אפור ארוך באמצע, שביל עגול מעץ וערוגות פרחים
    if (this.park) {
      const { poly, path, ring, P, t1 } = this.park;
      ctx.fillStyle = '#86d65c'; poly_(poly); ctx.fill();
      ctx.save(); poly_(poly); ctx.clip();
      // פסי כיסוח בדשא
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 6 * k;
      for (let a = -400; a < 400; a += 14) {
        const p1 = P(a, -400), p2 = P(a, 400);
        ctx.beginPath(); ctx.moveTo(X(p1[0]), Z(p1[1])); ctx.lineTo(X(p2[0]), Z(p2[1])); ctx.stroke();
      }
      // ערוגות פרחים בקצה השביל
      const cols = ['#ff7aa2', '#ffd23f', '#c77dff', '#ff8a3d', '#ff5a5f', '#f6f6f6'];
      for (let i = 0; i < 6; i++) {
        const a = t1 - 30 + i * 3.2;
        const q1 = P(a, 4), q2 = P(a, 18), q3 = P(a + 2.4, 18), q4 = P(a + 2.4, 4);
        ctx.fillStyle = cols[i];
        poly_([q1, q2, q3, q4]); ctx.fill();
      }
      ctx.restore();
      // השביל הארוך
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#a9adb0'; ctx.lineWidth = 7.2 * k;
      ctx.beginPath(); ctx.moveTo(X(path[0][0]), Z(path[0][1])); ctx.lineTo(X(path[1][0]), Z(path[1][1])); ctx.stroke();
      ctx.strokeStyle = '#d7d9da'; ctx.lineWidth = 6.2 * k; ctx.stroke();
      // השביל העגול מעץ, עם קרשים
      if (ring) {
      const [rx, rz] = ring.c;
      ctx.strokeStyle = '#8a5a35'; ctx.lineWidth = (ring.w + 0.8) * k;
      ctx.beginPath(); ctx.arc(X(rx), Z(rz), ring.r * k, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#b07a4f'; ctx.lineWidth = ring.w * k; ctx.stroke();
      ctx.strokeStyle = 'rgba(90,55,30,0.55)'; ctx.lineWidth = 0.18 * k;
      for (let i = 0; i < 160; i++) {
        const t = (i / 160) * Math.PI * 2;
        const r1 = ring.r - ring.w / 2, r2 = ring.r + ring.w / 2;
        ctx.beginPath();
        ctx.moveTo(X(rx + Math.cos(t) * r1), Z(rz + Math.sin(t) * r1));
        ctx.lineTo(X(rx + Math.cos(t) * r2), Z(rz + Math.sin(t) * r2));
        ctx.stroke();
      }
      // שביל מחבר מהשביל העגול לשביל הארוך
      const near = P(((rx - this.park.cx) * this.park.ax[0] + (rz - this.park.cz) * this.park.ax[1]), 0);
      ctx.strokeStyle = '#d7d9da'; ctx.lineWidth = 3 * k;
      ctx.beginPath(); ctx.moveTo(X(near[0]), Z(near[1])); ctx.lineTo(X(rx), Z(rz)); ctx.stroke();
      ctx.strokeStyle = '#86d65c'; ctx.lineWidth = 0;
      ctx.fillStyle = '#86d65c';
      ctx.beginPath(); ctx.arc(X(rx), Z(rz), (ring.r - ring.w / 2) * k, 0, Math.PI * 2); ctx.fill();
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
