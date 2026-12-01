// בתים ועצים – הכל ב-InstancedMesh כדי שאלפי בתים ירוצו חלק גם בטלפון
import * as THREE from 'three';

export const WALL_COLORS = [
  '#fff4e0', '#ffe3c2', '#ffd6d6', '#d9f0ff', '#e6ffd9', '#fff7b3', '#f3e1ff',
  '#ffe8a8', '#ffffff', '#ffd1a1', '#cdeee6', '#f9d5e5', '#e8e0d0', '#c9e4ff',
];
export const ROOF_COLORS = [
  '#e4572e', '#d1495b', '#c75b39', '#ff7f50', '#8e5a3c', '#4f6d7a', '#3d5a80',
  '#b23a48', '#f29e4c', '#6a994e', '#7b6d8d', '#ef6f6c',
];
const FLAT_ROOF_COLORS = ['#e9e9e4', '#d6d6d0', '#f2efe6', '#cfd4d8', '#e0d9cc'];
const TREE_COLORS = ['#4caf50', '#3e9b43', '#66bb44', '#2e8b57', '#7cc242'];

// ---------- טקסטורות לקירות (חלונות + דלת) ----------
function wallTexture(floors, cols, door, glow) {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = glow ? '#000' : '#fff';
  ctx.fillRect(0, 0, S, S);
  const fh = S / floors;
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      if (door && f === floors - 1 && c === Math.floor(cols / 2)) continue;
      const cw = S / cols;
      const x = c * cw + cw * 0.25, y = f * fh + fh * 0.22;
      const w = cw * 0.5, h = fh * 0.45;
      if (glow) {
        ctx.fillStyle = Math.random() < 0.7 ? '#ffd27a' : '#000';
        ctx.fillRect(x, y, w, h);
      } else {
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
        ctx.fillStyle = '#6f9ac2'; ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#a9cbe8'; ctx.fillRect(x, y, w * 0.45, h * 0.45);
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x - 2, y + h + 2, w + 4, 3);
      }
    }
  }
  if (door) {
    const cw = S / cols;
    const x = Math.floor(cols / 2) * cw + cw * 0.28, w = cw * 0.44;
    const y = S - fh * 0.62;
    ctx.fillStyle = glow ? '#000' : '#9b5e3b';
    ctx.fillRect(x, y, w, S - y);
    if (!glow) { ctx.fillStyle = '#ffd23f'; ctx.fillRect(x + w * 0.75, y + (S - y) * 0.5, 3, 3); }
  }
  // פינה שמאלית עליונה נקייה – משמשת לגג/רצפה של הקופסה
  ctx.fillStyle = glow ? '#000' : '#fff';
  ctx.fillRect(0, 0, 6, 6);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// קופסה שהבסיס שלה ב-y=0, והפאות העליונה/תחתונה משתמשות בפינה הנקייה של הטקסטורה
function wallGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const uv = g.attributes.uv;
  // סדר הפאות: +x, -x, +y, -y, +z, -z (4 קודקודים לכל אחת)
  for (const face of [2, 3]) {
    for (let i = 0; i < 4; i++) uv.setXY(face * 4 + i, 0.01, 0.99);
  }
  return g;
}

// גג משופע (מנסרה משולשת) – רוחב 1, עומק 1, גובה 1, רכס לאורך ציר x
function gableGeometry() {
  const a = [-0.5, 0, -0.5], b = [0.5, 0, -0.5], c = [0.5, 0, 0.5], d = [-0.5, 0, 0.5];
  const e = [-0.5, 1, 0], f = [0.5, 1, 0];
  const tri = [
    a, e, f, a, f, b, // שיפוע צפוני
    d, c, f, d, f, e, // שיפוע דרומי
    a, d, e,          // משולש מערבי
    b, f, c,          // משולש מזרחי
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  return g;
}

function makeInstanced(geo, mat, count) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.castShadow = true;
  m.receiveShadow = true;
  m.frustumCulled = false;
  m.count = 0;
  return m;
}

export class Town {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.houses = []; // {u,v,rot,w,d,h,c,r,t}
    this.trees = [];  // {u,v,s,k,c}
    this.W = 600; this.H = 600;
    this.capacity = 0;
    this.treeCapacity = 0;

    this.houseWallMat = new THREE.MeshLambertMaterial({
      map: wallTexture(1, 2, true, false),
      emissiveMap: wallTexture(1, 2, true, true),
      emissive: new THREE.Color('#ffcf6e'), emissiveIntensity: 0,
    });
    this.aptWallMat = new THREE.MeshLambertMaterial({
      map: wallTexture(4, 3, true, false),
      emissiveMap: wallTexture(4, 3, true, true),
      emissive: new THREE.Color('#ffcf6e'), emissiveIntensity: 0,
    });
    this.roofMat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.flatRoofMat = new THREE.MeshLambertMaterial();
    this.tankMat = new THREE.MeshLambertMaterial({ color: '#f4f4f4' });
    this.panelMat = new THREE.MeshLambertMaterial({ color: '#2b4a7a' });
    this.trunkMat = new THREE.MeshLambertMaterial({ color: '#8b5a2b', flatShading: true });
    this.crownMat = new THREE.MeshLambertMaterial({ flatShading: true });

    this.geo = {
      wall: wallGeometry(),
      gable: gableGeometry(),
      slab: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      tank: new THREE.CylinderGeometry(0.35, 0.35, 1.4, 8).rotateZ(Math.PI / 2).translate(0, 0.35, 0),
      panel: new THREE.BoxGeometry(1.6, 0.08, 1.1).rotateX(-0.6).translate(0, 0.5, 0.9),
      trunk: new THREE.CylinderGeometry(0.22, 0.32, 1, 5).translate(0, 0.5, 0),
      round: new THREE.IcosahedronGeometry(1, 0),
      pine: new THREE.ConeGeometry(1.25, 3.2, 6).translate(0, 1.6, 0),
      palm: new THREE.ConeGeometry(1.9, 0.9, 7).rotateX(Math.PI).translate(0, 0.2, 0),
    };
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
    this._c = new THREE.Color();
    this.wallColors = WALL_COLORS.map((c) => new THREE.Color(c));
    this.roofColors = ROOF_COLORS.map((c) => new THREE.Color(c));
    this.flatColors = FLAT_ROOF_COLORS.map((c) => new THREE.Color(c));
    this.treeColors = TREE_COLORS.map((c) => new THREE.Color(c));
  }

  setWorldSize(W, H) { this.W = W; this.H = H; }
  toWorld(u, v) { return [(u - 0.5) * this.W, (v - 0.5) * this.H]; }

  _ensureHouseMeshes(n) {
    if (n <= this.capacity && this.meshes) return;
    if (this.meshes) Object.values(this.meshes).forEach((m) => { this.group.remove(m); m.dispose(); });
    const cap = Math.ceil(Math.max(n, 500) * 1.4);
    this.capacity = cap;
    this.meshes = {
      houseWalls: makeInstanced(this.geo.wall, this.houseWallMat, cap),
      aptWalls: makeInstanced(this.geo.wall, this.aptWallMat, cap),
      gables: makeInstanced(this.geo.gable, this.roofMat, cap),
      slabs: makeInstanced(this.geo.slab, this.flatRoofMat, cap),
      tanks: makeInstanced(this.geo.tank, this.tankMat, cap),
      panels: makeInstanced(this.geo.panel, this.panelMat, cap),
    };
    this.meshes.tanks.castShadow = false;
    this.meshes.panels.castShadow = false;
    Object.values(this.meshes).forEach((m) => this.group.add(m));
  }

  _ensureTreeMeshes(n) {
    if (n <= this.treeCapacity && this.treeMeshes) return;
    if (this.treeMeshes) Object.values(this.treeMeshes).forEach((m) => { this.group.remove(m); m.dispose(); });
    const cap = Math.ceil(Math.max(n, 500) * 1.4);
    this.treeCapacity = cap;
    this.treeMeshes = {
      trunks: makeInstanced(this.geo.trunk, this.trunkMat, cap),
      round: makeInstanced(this.geo.round, this.crownMat, cap),
      pine: makeInstanced(this.geo.pine, this.crownMat, cap),
      palm: makeInstanced(this.geo.palm, this.crownMat, cap),
    };
    this.treeMeshes.trunks.castShadow = false;
    Object.values(this.treeMeshes).forEach((m) => this.group.add(m));
  }

  _set(mesh, x, y, z, rotY, sx, sy, sz, color) {
    const i = mesh.count++;
    this._p.set(x, y, z);
    this._q.setFromEuler(this._e.set(0, rotY, 0));
    this._s.set(sx, sy, sz);
    this._m.compose(this._p, this._q, this._s);
    mesh.setMatrixAt(i, this._m);
    if (color) mesh.setColorAt(i, color);
  }

  rebuild() {
    this.rebuildHouses();
    this.rebuildTrees();
  }

  rebuildHouses() {
    this._ensureHouseMeshes(this.houses.length);
    const M = this.meshes;
    Object.values(M).forEach((m) => (m.count = 0));
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i];
      const [x, z] = this.toWorld(h.u, h.v);
      const rot = (h.rot * Math.PI) / 180;
      const wallCol = this.wallColors[h.c % this.wallColors.length];
      if (h.t === 1) {
        this._set(M.aptWalls, x, 0, z, rot, h.w, h.h, h.d, wallCol);
        this._set(M.slabs, x, h.h, z, rot, h.w + 0.4, 0.45, h.d + 0.4, this.flatColors[(h.c + h.r) % this.flatColors.length]);
        // דוד שמש על חלק מהגגות – כי זה ישראל 😄
        if ((h.c + h.r) % 3 !== 0) {
          const ox = Math.cos(rot) * h.w * 0.2, oz = -Math.sin(rot) * h.w * 0.2;
          this._set(M.tanks, x + ox, h.h + 0.45, z + oz, rot, 1, 1, 1);
          this._set(M.panels, x + ox, h.h + 0.45, z + oz, rot, 1, 1, 1);
        }
      } else {
        this._set(M.houseWalls, x, 0, z, rot, h.w, h.h, h.d, wallCol);
        this._set(M.gables, x, h.h, z, rot, h.w + 0.6, Math.min(h.w, h.d) * 0.55, h.d + 0.7, this.roofColors[h.r % this.roofColors.length]);
      }
    }
    Object.values(M).forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }

  rebuildTrees() {
    this._ensureTreeMeshes(this.trees.length);
    const M = this.treeMeshes;
    Object.values(M).forEach((m) => (m.count = 0));
    for (const t of this.trees) {
      const [x, z] = this.toWorld(t.u, t.v);
      const s = t.s || 1;
      const col = this.treeColors[t.c % this.treeColors.length];
      const rot = ((x * 13.1 + z * 7.7) % 6.28);
      if (t.k === 1) {
        this._set(M.trunks, x, 0, z, 0, s, 1.2 * s, s);
        this._set(M.pine, x, 1.0 * s, z, rot, s, s, s, col);
      } else if (t.k === 2) {
        this._set(M.trunks, x, 0, z, 0, 0.8 * s, 5 * s, 0.8 * s);
        this._set(M.palm, x, 5 * s, z, rot, s, s, s, this._c.copy(col).offsetHSL(0.03, 0, -0.05));
      } else {
        this._set(M.trunks, x, 0, z, 0, s, 1.8 * s, s);
        this._set(M.round, x, 2.6 * s, z, rot, 1.6 * s, 1.7 * s, 1.6 * s, col);
      }
    }
    Object.values(M).forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }

  // עוצמת האור בחלונות (בשביל לילה – שלב הבא)
  setWindowGlow(v) {
    this.houseWallMat.emissiveIntensity = v;
    this.aptWallMat.emissiveIntensity = v;
  }
}
