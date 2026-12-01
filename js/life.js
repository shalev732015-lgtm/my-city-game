// חיים בשמיים: עננים, להקות ציפורים ומטוס שגורר באנר
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './util.js';

const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

// ---------- עננים ----------
function cloudGeometry(rng) {
  const parts = [];
  const n = rng.int(5, 8);
  for (let i = 0; i < n; i++) {
    const r = rng.range(7, 13) * (i === 0 ? 1.3 : 1);
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1, 0.7, 1);
    g.translate((i - n / 2) * rng.range(7, 10), rng.range(-2, 4), rng.range(-6, 6));
    parts.push(g);
  }
  const m = mergeGeometries(parts);
  m.computeVertexNormals();
  return m;
}

// ---------- ציפור (גוף + שתי כנפיים) ----------
function birdParts() {
  const body = new THREE.ConeGeometry(0.28, 1.3, 5).rotateX(Math.PI / 2);
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.35, 1.6, 0, 0.1, 0, 0, 0.45], 3));
  wing.computeVertexNormals();
  const wingL = wing.clone().scale(-1, 1, 1);
  wingL.index = null;
  // אחרי היפוך המשולש פונה הפוך – מחזירים את הסדר
  const pos = wingL.attributes.position;
  const tmp = [pos.getX(1), pos.getY(1), pos.getZ(1)];
  pos.setXYZ(1, pos.getX(2), pos.getY(2), pos.getZ(2));
  pos.setXYZ(2, tmp[0], tmp[1], tmp[2]);
  wingL.computeVertexNormals();
  return { body, wingR: wing, wingL };
}

// ---------- המטוס ----------
function buildPlane() {
  const g = new THREE.Group();
  const white = lam('#ffffff'), red = lam('#e63946'), blue = lam('#3a86ff'), dark = lam('#33373d');
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.6, 8, 8).rotateX(Math.PI / 2), white);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.4, 8).rotateX(Math.PI / 2).translate(0, 0, 4.7), red);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11, 0.25, 1.8).translate(0, 0.3, 0.8), red);
  const tailWing = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 1).translate(0, 0.3, -3.6), red);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 1.3).translate(0, 1.2, -3.6), blue);
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.6).translate(0, 0.85, 1.3), lam('#9fd8ff'));
  const prop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 0.08), dark);
  prop.position.z = 5.45;
  g.add(body, nose, wing, tailWing, fin, cockpit, prop);
  // אורות ניווט (אדום משמאל, ירוק מימין) – מהבהבים בלילה
  const lightL = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff2d2d' }));
  const lightR = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: '#33ff66' }));
  lightL.position.set(-5.5, 0.3, 0.8); lightR.position.set(5.5, 0.3, 0.8);
  g.add(lightL, lightR);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(1.6);
  return { group: g, prop, lights: [lightL, lightR] };
}

function bannerTexture(text) {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 160;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = '#ff6b35'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, cv.width - 12, cv.height - 12);
  ctx.fillStyle = '#e63946';
  ctx.font = '800 86px Rubik, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  let size = 86;
  while (ctx.measureText(text).width > cv.width - 60 && size > 40) { size -= 4; ctx.font = `800 ${size}px Rubik, Arial, sans-serif`; }
  ctx.fillText(text, cv.width / 2, cv.height / 2 + 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Life {
  constructor(app) {
    this.app = app;
    this.scene = app.scene;
    this.W = app.W; this.H = app.H;
    this.rng = makeRng(31);
    this.wind = new THREE.Vector2(3.2, 1.1); // מטר לשנייה
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this._buildClouds();
    this._buildBirds();
    this._buildPlane();
  }

  // ---------- עננים ----------
  _buildClouds() {
    const rng = this.rng;
    const mat = lam('#ffffff', { transparent: true, opacity: 0.96 });
    this.cloudMat = mat;
    const shapes = [0, 1, 2, 3].map(() => cloudGeometry(rng));
    this.clouds = [];
    const span = Math.max(this.W, this.H) * 1.25;
    this.cloudSpan = span;
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(shapes[i % shapes.length], mat);
      m.position.set(rng.range(-span / 2, span / 2), rng.range(140, 200), rng.range(-span / 2, span / 2));
      m.rotation.y = rng.range(0, Math.PI * 2);
      m.scale.setScalar(rng.range(1.5, 2.5));
      m.castShadow = true;
      m.userData.speed = rng.range(0.7, 1.3);
      this.scene.add(m);
      this.clouds.push(m);
    }
  }

  // ---------- ציפורים ----------
  _buildBirds() {
    const { body, wingL, wingR } = birdParts();
    const flocks = 3, perFlock = 7;
    const N = flocks * perFlock;
    const mat = lam('#3b3f47', { side: THREE.DoubleSide });
    this.birdMeshes = [body, wingL, wingR].map((g) => {
      const m = new THREE.InstancedMesh(g, mat, N);
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    });
    const rng = this.rng;
    this.flocks = [];
    for (let f = 0; f < flocks; f++) {
      this.flocks.push({
        cx: rng.range(-this.W * 0.25, this.W * 0.25), cz: rng.range(-this.H * 0.25, this.H * 0.25),
        rx: rng.range(120, 260), rz: rng.range(100, 220),
        speed: rng.range(0.05, 0.08) * (rng() < 0.5 ? 1 : -1),
        phase: rng.range(0, 6.28), alt: rng.range(48, 75),
        birds: Array.from({ length: perFlock }, (_, i) => ({
          // מבנה V: אחד בראש, השאר בזוגות מאחור
          side: i === 0 ? 0 : i % 2 ? 1 : -1,
          row: Math.ceil(i / 2),
          flap: rng.range(0, 6.28),
          flapSpeed: rng.range(9, 12),
        })),
      });
    }
  }

  // ---------- מטוס ובאנר ----------
  _buildPlane() {
    const title = this.app.places.title || 'השכונה שלי';
    this.messages = this.app.places.banner || [
      `ברוכים הבאים ${title.startsWith('ה') ? 'ל' + title.slice(1) : 'ל' + title}! 🏙️`,
      'איפה הבית שלי? 🔍',
      'יום יפה באור יהודה ☀️',
      'לחצו על 🚶 ובואו להסתובב!',
    ];
    this.msgIndex = 0;
    const p = buildPlane();
    this.plane = p;
    this.scene.add(p.group);
    // באנר: שני צדדים, כדי שיהיה אפשר לקרוא מכל כיוון
    const geo = new THREE.PlaneGeometry(36, 5.6, 16, 2);
    this.bannerBase = geo.attributes.position.array.slice();
    this.bannerMats = [0, 1].map(() => new THREE.MeshLambertMaterial({ map: bannerTexture(this.messages[0]) }));
    const front = new THREE.Mesh(geo, this.bannerMats[0]);
    const back = new THREE.Mesh(geo.clone(), this.bannerMats[1]);
    back.rotation.y = Math.PI;
    this.banner = new THREE.Group();
    this.banner.add(front, back);
    front.castShadow = true;
    this.scene.add(this.banner);
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: '#555555' }));
    this.scene.add(this.rope);
    this.planeT = 0;
    this.lap = 0;
  }

  _nextMessage() {
    this.msgIndex = (this.msgIndex + 1) % this.messages.length;
    for (const m of this.bannerMats) {
      m.map.dispose();
      m.map = bannerTexture(this.messages[this.msgIndex]);
      m.needsUpdate = true;
    }
  }

  // ---------- כל פריים ----------
  update(dt, t) {
    const night = this.app.nightT || 0;

    // עננים נעים ברוח, ונעטפים מסביב לעולם
    const half = this.cloudSpan / 2;
    for (const c of this.clouds) {
      c.position.x += this.wind.x * c.userData.speed * dt;
      c.position.z += this.wind.y * c.userData.speed * dt;
      if (c.position.x > half) c.position.x -= this.cloudSpan;
      if (c.position.z > half) c.position.z -= this.cloudSpan;
    }
    this.cloudMat.color.setRGB(1 - 0.55 * night, 1 - 0.5 * night, 1 - 0.35 * night);

    // ציפורים – הולכות לישון בלילה
    const showBirds = night < 0.5;
    this.birdMeshes.forEach((m) => (m.visible = showBirds));
    if (showBirds) {
      let i = 0;
      for (const f of this.flocks) {
        const a = f.phase + t * f.speed;
        const lx = f.cx + Math.cos(a) * f.rx, lz = f.cz + Math.sin(a) * f.rz;
        // כיוון התנועה (נגזרת של המסלול)
        const dx = -Math.sin(a) * f.rx * f.speed, dz = Math.cos(a) * f.rz * f.speed;
        const heading = Math.atan2(dx, dz);
        const fx = Math.sin(heading), fz = Math.cos(heading); // קדימה
        const rx = fz, rz = -fx; // ימינה
        for (const b of f.birds) {
          const back = b.row * 3.2, sideOff = b.side * b.row * 2.6;
          const x = lx - fx * back + rx * sideOff;
          const z = lz - fz * back + rz * sideOff;
          const y = f.alt + Math.sin(t * 1.5 + b.row) * 0.8;
          const flap = Math.sin(t * b.flapSpeed + b.flap) * 0.7;
          this._p.set(x, y, z);
          this._s.setScalar(1.25);
          this._q.setFromEuler(this._e.set(0, heading, 0));
          this._m.compose(this._p, this._q, this._s);
          this.birdMeshes[0].setMatrixAt(i, this._m);
          this._q.setFromEuler(this._e.set(0, heading, -flap, 'YXZ'));
          this._m.compose(this._p, this._q, this._s);
          this.birdMeshes[1].setMatrixAt(i, this._m);
          this._q.setFromEuler(this._e.set(0, heading, flap, 'YXZ'));
          this._m.compose(this._p, this._q, this._s);
          this.birdMeshes[2].setMatrixAt(i, this._m);
          i++;
        }
      }
      this.birdMeshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
    }

    // מטוס – מסלול אליפסה גדול מעל השכונה, באנר אחריו
    const rx = this.W * 0.42, rz = this.H * 0.42, alt = 115;
    const speed = 30 / Math.max(rx, rz); // ~30 מ' לשנייה
    const prev = this.planeT;
    this.planeT += dt * speed;
    if (Math.floor(this.planeT / (Math.PI * 2)) !== Math.floor(prev / (Math.PI * 2))) this._nextMessage();
    const pos = (a) => new THREE.Vector3(Math.cos(a) * rx, alt + Math.sin(a * 3) * 4, Math.sin(a) * rz);
    const a = this.planeT;
    const p = pos(a), ahead = pos(a + 0.01);
    const g = this.plane.group;
    g.position.copy(p);
    g.lookAt(ahead);
    g.rotateZ(-0.25); // נטייה בפנייה
    this.plane.prop.rotation.z += dt * 40;
    const blink = night > 0.3 && Math.sin(t * 6) > 0.3;
    this.plane.lights.forEach((l) => (l.visible = night < 0.3 || blink));

    // הבאנר: עוקב מאחור ומתנופף
    const dist = 26 / Math.max(rx, rz);
    const bp = pos(a - dist), bAhead = pos(a - dist + 0.01);
    this.banner.position.copy(bp);
    this.banner.position.y -= 2;
    // צד הבאנר מקביל לכיוון הטיסה
    const dir = bAhead.clone().sub(bp);
    this.banner.rotation.set(0, Math.atan2(dir.x, dir.z) - Math.PI / 2, 0);
    // גל שמתחזק לכיוון הקצה האחורי (הרחוק מהמטוס)
    const wave = (x) => Math.sin(x * 0.35 + t * 6) * 0.9 * ((18 - x) / 36);
    const [fr, bk] = this.banner.children.map((c) => c.geometry.attributes.position);
    for (let i = 0; i < fr.count; i++) {
      const x = this.bannerBase[i * 3];
      fr.setZ(i, wave(x));
      bk.setZ(i, -wave(-x)); // הצד השני מסובב ב-180°, אז אותה נקודה בעולם היא x הפוך
    }
    fr.needsUpdate = true; bk.needsUpdate = true;
    // חבל בין המטוס לבאנר (הקצה הקרוב למטוס)
    const edge = new THREE.Vector3(18, 0, 0).applyEuler(this.banner.rotation).add(this.banner.position);
    const r = this.rope.geometry.attributes.position;
    r.setXYZ(0, p.x, p.y - 1, p.z); r.setXYZ(1, edge.x, edge.y, edge.z);
    r.needsUpdate = true;
  }
}
