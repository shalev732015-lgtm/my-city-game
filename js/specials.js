// שלושת המבנים המיוחדים: הבית בפארק, בית ספר רמון, בית ספר יהודה
import * as THREE from 'three';

function lam(color, extra = {}) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function flatPlane(w, d, mat, y = 0.06) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}
function windowsTex(floors, cols, base, accent) {
  return canvasTex(256, 256, (ctx, W, H) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    const fh = H / floors, cw = W / cols;
    for (let f = 0; f < floors; f++) {
      ctx.fillStyle = accent; ctx.fillRect(0, f * fh + fh - 6, W, 6);
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw * 0.18, y = f * fh + fh * 0.2, w = cw * 0.64, h = fh * 0.5;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
        ctx.fillStyle = '#5d8fc4'; ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#9cc4ea'; ctx.fillRect(x, y, w * 0.4, h * 0.4);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
      }
    }
  });
}

// הרבה קופסאות זהות בקריאת ציור אחת: items = [[x, y, z, sx, sy, sz], ...]
function instancedBoxes(items, mat) {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, items.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  items.forEach((it, i) => m.setMatrixAt(i, m4.compose(p.set(it[0], it[1], it[2]), q, s.set(it[3], it[4], it[5]))));
  m.castShadow = true;
  m.computeBoundingSphere();
  return m;
}

function tree(x, z, s = 1, color = '#4caf50') {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * s, 0.35 * s, 2 * s, 5), lam('#8b5a2b'));
  trunk.position.y = s; trunk.castShadow = true;
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7 * s, 0), lam(color));
  crown.position.y = 3 * s; crown.castShadow = true;
  g.add(trunk, crown);
  g.position.set(x, 0, z);
  return g;
}

// ---------- הבית בפארק ----------
function buildParkHouse() {
  const g = new THREE.Group();
  // דשא ושביל
  g.add(flatPlane(34, 34, lam('#7fd36b', { polygonOffset: true, polygonOffsetFactor: -1 }), 0.05));
  const path = flatPlane(3.2, 14, lam('#f1dca7', { polygonOffset: true, polygonOffsetFactor: -2 }), 0.08);
  path.position.z = 10;
  g.add(path);
  // גוף הבית
  const wallsTex = windowsTex(2, 3, '#fff1d6', '#f4d7a8');
  const walls = box(12, 8, 9, lam('#ffffff', { map: wallsTex }));
  g.add(walls);
  // גג אדום משופע
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-7, 0); roofShape.lineTo(0, 5); roofShape.lineTo(7, 0); roofShape.lineTo(-7, 0);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 10.4, bevelEnabled: false });
  roofGeo.translate(0, 0, -5.2);
  const roof = new THREE.Mesh(roofGeo, lam('#e4572e'));
  roof.position.y = 8; roof.castShadow = true;
  g.add(roof);
  // ארובה
  g.add(box(1.4, 3.5, 1.4, lam('#a0522d'), 3.5, 10.5, -1.5));
  // מרפסת קדמית עם עמודים
  g.add(box(12, 0.5, 3.5, lam('#d9b38c'), 0, 0, 6.2));
  const porchRoof = box(12.6, 0.4, 3.9, lam('#c0392b'), 0, 4.6, 6.2);
  g.add(porchRoof);
  for (const x of [-5.6, -1.9, 1.9, 5.6]) g.add(box(0.4, 4.1, 0.4, lam('#ffffff'), x, 0.5, 7.8));
  // דלת
  const door = box(1.8, 3.2, 0.2, lam('#8d4e2a'), 0, 0.5, 4.55);
  g.add(door);
  // ספסל
  g.add(box(3, 0.3, 0.9, lam('#9b6b43'), -8.5, 0.8, 9));
  g.add(box(0.3, 0.8, 0.8, lam('#555'), -9.7, 0, 9));
  g.add(box(0.3, 0.8, 0.8, lam('#555'), -7.3, 0, 9));
  // גדר (InstancedMesh אחד לכל העמודים – מהיר יותר)
  const posts = [];
  for (let i = -16; i <= 16; i += 2) {
    for (const [x, z] of [[i, -16.5], [i, 16.5], [-16.5, i], [16.5, i]]) {
      if (Math.abs(x) < 2.5 && z > 0) continue; // שער
      posts.push([x, z]);
    }
  }
  g.add(instancedBoxes(posts.map(([x, z]) => [x, 0.65, z, 0.35, 1.3, 0.35]), lam('#ffffff')));
  g.add(box(33, 0.25, 0.2, lam('#ffffff'), 0, 0.9, -16.5));
  g.add(box(0.2, 0.25, 33, lam('#ffffff'), -16.5, 0.9, 0), box(0.2, 0.25, 33, lam('#ffffff'), 16.5, 0.9, 0));
  g.add(box(14, 0.25, 0.2, lam('#ffffff'), -9.5, 0.9, 16.5), box(14, 0.25, 0.2, lam('#ffffff'), 9.5, 0.9, 16.5));
  // עצים ופרחים
  g.add(tree(-11, -10, 1.2), tree(11, -11, 1.1, '#3e9b43'), tree(12, 9, 0.9, '#66bb44'), tree(-12, 3, 1, '#2e8b57'));
  const flowerCols = ['#ff6b9a', '#ffd23f', '#c77dff', '#ff8a3d'];
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.35, 0), lam('#ffffff'), 26);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    flowers.setMatrixAt(i, m4.makeTranslation(side * (2.6 + (i % 5) * 0.7), 0.4, 6 + (i % 7) * 1.4));
    flowers.setColorAt(i, col.set(flowerCols[i % 4]));
  }
  g.add(flowers);
  // נדנדה
  const swing = new THREE.Group();
  swing.add(box(0.3, 4, 0.3, lam('#e0503f'), -2, 0, 0), box(0.3, 4, 0.3, lam('#e0503f'), 2, 0, 0), box(4.6, 0.3, 0.3, lam('#e0503f'), 0, 4, 0));
  swing.add(box(1.4, 0.2, 0.7, lam('#ffd23f'), 0, 1.2, 0));
  swing.position.set(9, 0, 2);
  swing.rotation.y = Math.PI / 2;
  g.add(swing);
  return { group: g, height: 14, radius: 17 };
}

// ---------- בית ספר ----------
function flagTexture() {
  return canvasTex(256, 180, (ctx, W, H) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0038b8';
    ctx.fillRect(0, H * 0.1, W, H * 0.15);
    ctx.fillRect(0, H * 0.75, W, H * 0.15);
    // מגן דוד
    ctx.strokeStyle = '#0038b8'; ctx.lineWidth = 9;
    const cx = W / 2, cy = H / 2, r = H * 0.2;
    for (const off of [0, Math.PI]) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = off - Math.PI / 2 + (i * 2 * Math.PI) / 3;
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
  });
}
function courtTexture(color) {
  return canvasTex(256, 160, (ctx, W, H) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, W - 16, H - 16);
    ctx.beginPath(); ctx.moveTo(W / 2, 8); ctx.lineTo(W / 2, H - 8); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(8, H / 2, 40, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W - 8, H / 2, 40, Math.PI / 2, -Math.PI / 2); ctx.stroke();
  });
}
function signTexture(text, bg) {
  return canvasTex(512, 96, (ctx, W, H) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px Rubik, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
    ctx.fillText(text, W / 2, H / 2 + 3);
  });
}

function buildSchool(spec) {
  const g = new THREE.Group();
  const accent = spec.color || '#e0503f';
  const base = spec.id === 'yehuda' ? '#e3f0fb' : '#fff0dc';
  // חצר
  g.add(flatPlane(66, 54, lam('#efe2c4', { polygonOffset: true, polygonOffsetFactor: -1 }), 0.05));
  // חומה נמוכה סביב
  const wallMat = lam(accent);
  g.add(box(66, 1.4, 0.8, wallMat, 0, 0, -27), box(66, 1.4, 0.8, wallMat, 0, 0, 27));
  g.add(box(0.8, 1.4, 54, wallMat, -33, 0, 0));
  g.add(box(0.8, 1.4, 22, wallMat, 33, 0, -16), box(0.8, 1.4, 22, wallMat, 33, 0, 16));
  // שער כניסה
  const gate = new THREE.Group();
  gate.add(box(1.2, 6, 1.2, wallMat, 0, 0, -5), box(1.2, 6, 1.2, wallMat, 0, 0, 5));
  const arch = box(1, 1.6, 11.2, lam('#ffffff', { map: signTexture(spec.name, accent) }), 0, 5.2, 0);
  gate.add(arch);
  gate.position.x = 33;
  g.add(gate);

  // מבנה בצורת ח – שלושה אגפים בני 3 קומות
  const tex = windowsTex(3, 6, base, accent);
  const texSide = windowsTex(3, 3, base, accent);
  const mat = lam('#ffffff', { map: tex });
  const matSide = lam('#ffffff', { map: texSide });
  const roofMat = lam('#d8d8d0');
  const back = box(44, 11, 10, mat, -4, 0, -17);
  const left = box(12, 11, 18, matSide, -20, 0, -3);
  const right = box(12, 11, 18, matSide, 12, 0, -3);
  g.add(back, left, right);
  g.add(box(45, 0.6, 11, roofMat, -4, 11, -17), box(13, 0.6, 19, roofMat, -20, 11, -3), box(13, 0.6, 19, roofMat, 12, 11, -3));
  // פס צבעוני על הגג
  g.add(box(45.2, 1.2, 0.5, wallMat, -4, 11, -11.6));
  // שלט על הבניין
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshBasicMaterial({ map: signTexture(spec.name, accent) }));
  sign.position.set(-4, 12.8, -11.9);
  g.add(sign);
  g.add(box(16.4, 3.4, 0.3, lam('#ffffff'), -4, 11.1, -12.2));
  // סוכך כניסה
  g.add(box(8, 0.5, 4, wallMat, -4, 4.2, -10));
  g.add(box(0.4, 4.2, 0.4, lam('#ffffff'), -7.6, 0, -8.2), box(0.4, 4.2, 0.4, lam('#ffffff'), -0.4, 0, -8.2));
  g.add(box(3, 3.6, 0.2, lam('#6b4226'), -4, 0, -11.95));

  // מגרש ספורט
  const court = flatPlane(26, 16, new THREE.MeshLambertMaterial({ map: courtTexture(spec.id === 'yehuda' ? '#3aa76d' : '#e8873a'), polygonOffset: true, polygonOffsetFactor: -2 }), 0.1);
  court.position.set(-4, 0.1, 15);
  g.add(court);
  for (const side of [-1, 1]) {
    const hoop = new THREE.Group();
    hoop.add(box(0.3, 5, 0.3, lam('#555555'), 0, 0, 0));
    hoop.add(box(0.2, 2, 3, lam('#ffffff'), -side * 0.4, 4.2, 0));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.08, 6, 12), lam('#ff5722'));
    ring.rotation.x = Math.PI / 2; ring.position.set(-side * 1.1, 5, 0);
    hoop.add(ring);
    hoop.position.set(-4 + side * 13.5, 0, 15);
    g.add(hoop);
  }
  // תורן ודגל
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 16, 8), lam('#dddddd'));
  pole.position.set(22, 8, 6); pole.castShadow = true;
  g.add(pole);
  const flagGeo = new THREE.PlaneGeometry(5, 3.5, 10, 4);
  flagGeo.translate(2.5, 0, 0);
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshLambertMaterial({ map: flagTexture(), side: THREE.DoubleSide }));
  flag.position.set(22.2, 14, 6);
  flag.castShadow = true;
  flag.userData.base = flagGeo.attributes.position.array.slice();
  g.add(flag);
  // עצים בחצר וספסלים
  g.add(tree(26, -20, 1.1), tree(-28, 20, 1.2, '#3e9b43'), tree(-28, -22, 1, '#66bb44'), tree(24, 20, 1, '#2e8b57'), tree(14, 22, 0.9));
  for (const x of [10, 16]) g.add(box(3, 0.6, 1, lam('#9b6b43'), x, 0, 9));
  return { group: g, height: 18, radius: 34, flag };
}

// ---------- מבנה מיוחד שהוא בניין אמיתי מ-OpenStreetMap ----------
function flagPole(x, z) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 16, 8), lam('#dddddd'));
  pole.position.set(x, 8, z); pole.castShadow = true;
  g.add(pole);
  const flagGeo = new THREE.PlaneGeometry(5, 3.5, 10, 4);
  flagGeo.translate(2.5, 0, 0);
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshLambertMaterial({ map: flagTexture(), side: THREE.DoubleSide }));
  flag.position.set(x + 0.2, 14, z);
  flag.castShadow = true;
  flag.userData.base = flagGeo.attributes.position.array.slice();
  g.add(flag);
  return { group: g, flag };
}

function buildFromOSM(spec, osm) {
  const infos = spec.buildings.map((id) => osm.byId.get(id)).filter(Boolean);
  if (!infos.length) return null;
  const accent = new THREE.Color(spec.color || '#ff8a3d');
  const tinted = infos.map((b) => ({ ...b, roof: accent, wall: spec.type === 'home' ? new THREE.Color('#fffaf0') : b.wall.clone().lerp(accent, 0.12) }));
  const { walls, roofs } = osm.buildGeometry(tinted);
  const g = new THREE.Group();
  const wm = new THREE.Mesh(walls, osm.wallMat.clone());
  const rm = new THREE.Mesh(roofs, osm.roofMat.clone());
  for (const m of [wm, rm]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  const details = osm.buildDetails(tinted);
  details.traverse((o) => { o.userData.noGlow = true; });
  g.add(details);
  let cx = 0, cz = 0, n = 0, h = 0;
  for (const b of infos) { for (const p of b.p) { cx += p[0]; cz += p[1]; n++; } h = Math.max(h, b.top || b.h); }
  cx /= n; cz /= n;
  let radius = 0, maxX = -Infinity;
  for (const b of infos) for (const p of b.p) { radius = Math.max(radius, Math.hypot(p[0] - cx, p[1] - cz)); maxX = Math.max(maxX, p[0]); }
  const model = { group: g, height: Math.max(h, 8), radius: radius + 5, center: new THREE.Vector3(cx, 0, cz), fixed: true };
  if (spec.type === 'school') {
    const f = flagPole(maxX + 5, cz);
    g.add(f.group);
    model.flag = f.flag;
    model.height = Math.max(model.height, 16);
  }
  return model;
}

// ---------- מנהל המבנים המיוחדים ----------
export class Specials {
  constructor(scene, town, app) {
    this.scene = scene;
    this.town = town;
    this.app = app;
    this.items = []; // {spec, group, model, label, ring, mats, hover, center}
    this.labelsEl = document.getElementById('labels');
    this.onEnter = null;
    this._v = new THREE.Vector3();
  }

  get pickables() {
    const out = [];
    for (const it of this.items) it.group.traverse((o) => { if (o.isMesh && o !== it.ring) out.push(o); });
    return out;
  }

  build(specs) {
    for (const spec of specs) this.items.push(this._create(spec));
    this.syncOSM();
  }

  // בניינים של OSM שהם חלק ממבנה מיוחד לא מצוירים פעמיים
  syncOSM() {
    const osm = this.app.osm;
    if (!osm) return;
    osm.special = new Set(this.items.filter((i) => i.model.fixed).flatMap((i) => i.spec.buildings || []));
    osm.rebuild();
  }

  _create(spec) {
    let model = null;
    if (spec.buildings?.length && this.app.osm) model = buildFromOSM(spec, this.app.osm);
    if (!model) {
      if (spec.type === 'school') model = buildSchool(spec);
      else {
        model = buildParkHouse(spec);
        if (spec.type === 'home') { model.group.scale.setScalar(0.6); model.height *= 0.6; model.radius *= 0.6; }
      }
    }
    const group = new THREE.Group();
    group.add(model.group);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(model.radius * 0.95, model.radius * 1.08, 48),
      new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.0, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.25;
    group.add(ring);
    const mats = [];
    group.traverse((o) => {
      if (o.isMesh && o !== ring) {
        if (!model.fixed) o.material = o.material.clone();
        if (o.material.emissive && !o.userData.noGlow) mats.push(o.material);
        o.userData.specialId = spec.id;
      }
    });
    this.scene.add(group);

    const label = document.createElement('div');
    label.className = 'place-label';
    label.style.setProperty('--c', spec.color || '#ff8a3d');
    label.innerHTML = `${spec.icon || '⭐'} <span></span><span class="enter">לחצו כדי להיכנס</span>`;
    label.children[0].textContent = spec.name;
    this.labelsEl.appendChild(label);
    const item = { spec, group, model, label, ring, mats, hover: 0, hoverTarget: 0, center: new THREE.Vector3() };
    label.addEventListener('click', () => this.onEnter && this.onEnter(item));
    label.addEventListener('pointerenter', () => this.setHover(item));
    label.addEventListener('pointerleave', () => this.setHover(null));
    this.place(item);
    return item;
  }

  // בונה מבנה מחדש (למשל אחרי שבחרו לו בניין אחר בעורך)
  rebuild(spec) {
    const i = this.items.findIndex((x) => x.spec === spec);
    if (i < 0) return;
    const old = this.items[i];
    this.scene.remove(old.group);
    old.label.remove();
    this.items[i] = this._create(spec);
    this.syncOSM();
  }

  place(item) {
    if (item.model.fixed) {
      item.center.copy(item.model.center);
      item.ring.position.set(item.center.x, 0.25, item.center.z);
      const [u, v] = this.app.toUV(item.center.x, item.center.z);
      item.spec.u = +u.toFixed(5); item.spec.v = +v.toFixed(5);
      return;
    }
    const [x, z] = this.town.toWorld(item.spec.u, item.spec.v);
    item.group.position.set(x, 0, z);
    item.group.rotation.y = ((item.spec.rot || 0) * Math.PI) / 180;
    item.center.set(x, 0, z);
  }
  placeAll() { this.items.forEach((i) => this.place(i)); }

  get(id) { return this.items.find((i) => i.spec.id === id); }

  setHover(item) {
    for (const it of this.items) it.hoverTarget = it === item ? 1 : 0;
    this.hovered = item;
  }

  pick(raycaster) {
    const hit = raycaster.intersectObjects(this.pickables, false)[0];
    return hit ? this.get(hit.object.userData.specialId) : null;
  }

  update(dt, t, camera, width, height) {
    for (const it of this.items) {
      it.hover += (it.hoverTarget - it.hover) * Math.min(1, dt * 8);
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      const glow = it.hover * (0.22 + 0.18 * pulse);
      const night = this.app.windowGlow || 0;
      for (const m of it.mats) {
        if (m.emissiveMap) {
          // קיר עם חלונות: בלילה החלונות דולקים, ובריחוף הם מאירים עוד יותר
          if (glow > 0.01) m.emissive.setRGB(1, 0.85, 0.4); else m.emissive.set('#ffcf6e');
          m.emissiveIntensity = Math.max(night, glow * 4);
        } else {
          m.emissive.setRGB(1, 0.85, 0.4);
          m.emissiveIntensity = glow;
        }
      }
      it.ring.material.opacity = 0.18 + 0.12 * Math.sin(t * 2) + it.hover * 0.5;
      const rs = 1 + it.hover * 0.06 * pulse;
      it.ring.scale.set(rs, rs, rs);
      it.label.classList.toggle('hover', it.hover > 0.5);

      if (it.model.flag) {
        const pos = it.model.flag.geometry.attributes.position;
        const base = it.model.flag.userData.base;
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3];
          pos.setZ(i, Math.sin(x * 1.3 - t * 4) * 0.25 * (x / 5));
        }
        pos.needsUpdate = true;
      }

      this._v.copy(it.center);
      this._v.y = it.model.height + 4;
      this._v.project(camera);
      const far = this.app.walk?.active && Math.hypot(it.center.x - camera.position.x, it.center.z - camera.position.z) > it.model.radius + 120;
      const visible = !far && this._v.z < 1 && Math.abs(this._v.x) < 1.2 && Math.abs(this._v.y) < 1.2;
      it.label.style.display = visible ? '' : 'none';
      if (visible) {
        const x = (this._v.x * 0.5 + 0.5) * width;
        const y = (-this._v.y * 0.5 + 0.5) * height;
        const bob = Math.sin(t * 2 + it.center.x) * 4;
        const s = 1 + it.hover * 0.15;
        it.label.style.transform = `translate(-50%, -100%) translate(${x}px, ${y + bob - 14}px) scale(${s})`;
      }
    }
  }
}
