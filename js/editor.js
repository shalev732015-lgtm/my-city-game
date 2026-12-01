// כלי העריכה: מוסיפים/מוחקים בתים ועצים, מזיזים מבנים מיוחדים, ושומרים places.json
import * as THREE from 'three';
import { toast, showModal, loadImage } from './util.js';
import { WALL_COLORS, ROOF_COLORS } from './town.js';

const DRAFT_KEY = 'my-city-draft-v1';
const SIZES = {
  house: { s: [3.2, 4.2, 2.6, 3.2], m: [4.2, 5.4, 2.9, 3.8], l: [5.6, 7.5, 3.4, 4.6] }, // [minW, maxW, minH, maxH]
  building: { s: [7, 9, 6, 9], m: [9, 13, 9, 14], l: [13, 18, 14, 22] },
};

export class Editor {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('editor');
    this.active = false;
    this.tool = 'house';
    this.rot = 0;
    this.size = 'm';
    this.brush = false;
    this.undoStack = [];
    this.specialId = app.places.specials[0]?.id;
    this._buildUI();
    this._buildGhost();
    this._bindPointer();
    if (this._readDraft()) document.getElementById('ed-restore').hidden = false;
  }

  // ---------- ממשק ----------
  _buildUI() {
    const $ = (id) => document.getElementById(id);
    this.el.querySelectorAll('[data-tool]').forEach((b) => {
      b.addEventListener('click', () => this.setTool(b.dataset.tool));
    });
    const pick = $('ed-special-pick');
    for (const s of this.app.places.specials) {
      const b = document.createElement('button');
      b.textContent = `${s.icon || '⭐'} ${s.name}`;
      b.dataset.sid = s.id;
      b.addEventListener('click', () => { this.specialId = s.id; this._refreshSpecialPick(); });
      pick.appendChild(b);
    }
    // יישור תצלום הלווין
    const satStep = () => ($('ed-sat-big').checked ? 10 : 1);
    this.el.querySelectorAll('[data-sat]').forEach((b) => b.addEventListener('click', () => {
      const t = this.app.satT;
      if (!t) { toast('עוד אין תצלום לווין 🛰️'); return; }
      this.snapshot();
      const k = satStep();
      ({
        up: () => (t.z -= k), down: () => (t.z += k), left: () => (t.x -= k), right: () => (t.x += k),
        rotl: () => (t.rot -= 0.25 * k), rotr: () => (t.rot += 0.25 * k),
        bigger: () => (t.w *= 1 + 0.005 * k), smaller: () => (t.w /= 1 + 0.005 * k),
      })[b.dataset.sat]();
      this.app.applySatellite();
      this._satInfo();
      this.changed();
    }));
    $('ed-sat-op').addEventListener('input', (e) => {
      if (!this.app.satT) return;
      this.app.satT.opacity = +e.target.value;
      this.app.applySatellite();
      this.changed();
    });
    $('ed-sat-hide').addEventListener('change', (e) => {
      if (this.app.osm) this.app.osm.group.visible = !e.target.checked;
      this.app.town.group.visible = !e.target.checked;
    });
    if (this.app.osm) {
      $('ed-detect').hidden = true;
      $('ed-gen').textContent = '🌳 שתול עצים מחדש';
    }
    $('ed-brush').addEventListener('change', (e) => { this.brush = e.target.checked; this._updateControlsLock(); });
    $('ed-rot-l').addEventListener('click', () => this.rotate(-15));
    $('ed-rot-r').addEventListener('click', () => this.rotate(15));
    $('ed-size').addEventListener('change', (e) => { this.size = e.target.value; this._updateGhost(); });
    $('ed-close').addEventListener('click', () => this.toggle(false));
    $('ed-save').addEventListener('click', () => this.save());
    $('ed-undo').addEventListener('click', () => this.undo());
    $('ed-sat').addEventListener('click', () => $('ed-file').click());
    $('ed-file').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const img = await loadImage(URL.createObjectURL(f));
      if (!img) { toast('לא הצלחתי לפתוח את התמונה 😕'); return; }
      this.app.setSatellite(img);
      toast('🛰️ התצלום נטען! עכשיו אפשר לסדר את הבתים עליו', 4500);
      toast('זכרו: כדי שכולם יראו אותו, העלו אותו ל-assets/satellite/map.jpg', 6000);
      e.target.value = '';
    });
    $('ed-detect').addEventListener('click', () => {
      if (!this.app.satelliteImage) { toast('קודם צריך תצלום לווין 🛰️'); return; }
      if (!confirm('הזיהוי האוטומטי יחליף את כל הבתים והעצים לפי הצבעים בתצלום. להמשיך?')) return;
      this.snapshot();
      const n = this.app.detectRoofs();
      toast(n ? `🤖 נמצאו ${n} גגות! סדרו ידנית מה שלא מדויק` : 'לא הצלחתי לזהות 😕');
      this.changed();
    });
    $('ed-gen').addEventListener('click', () => {
      if (!confirm(this.app.osm ? 'לשתול מחדש את כל העצים באופן אוטומטי?' : 'ליצור מחדש עיירה מצוירת אוטומטית? (הבתים הנוכחיים יוחלפו)')) return;
      this.snapshot();
      this.app.regenerateProcedural();
      this.changed();
    });
    $('ed-clear').addEventListener('click', () => {
      if (!confirm('למחוק את כל הבתים והעצים?')) return;
      this.snapshot();
      this.app.town.houses = [];
      this.app.town.trees = [];
      this.app.town.rebuild();
      this.changed();
    });
    $('ed-restore').addEventListener('click', () => {
      const d = this._readDraft();
      if (!d) return;
      this.snapshot();
      this.app.applyPlacesData(d);
      $('ed-restore').hidden = true;
      toast('♻️ הטיוטה שוחזרה');
      this.changed(false);
    });
  }

  _refreshSpecialPick() {
    document.querySelectorAll('#ed-special-pick button').forEach((b) => b.classList.toggle('active', b.dataset.sid === this.specialId));
    this._updateGhost();
  }

  toggle(on = !this.active) {
    this.active = on;
    this.el.hidden = !on;
    document.body.classList.toggle('editing', on);
    document.getElementById('btn-edit').classList.toggle('on', on);
    this.ghost.visible = false;
    this._updateControlsLock();
    this.updateCount();
    if (on) toast('✏️ מצב עריכה – לחצו על המפה כדי להוסיף');
  }

  setTool(t) {
    this.tool = t;
    this.el.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    document.getElementById('ed-special-pick').hidden = t !== 'special';
    document.getElementById('ed-special-multi').hidden = t !== 'special' || !this.app.osm;
    document.getElementById('ed-sat-row').hidden = t !== 'sat';
    if (t === 'sat') this._satInfo();
    const tips = {
      house: 'לחיצה על המפה מוסיפה בית. ⟲⟳ משנה את הכיוון.',
      building: 'לחיצה מוסיפה בניין עם גג שטוח (ודוד שמש 😄).',
      tree: 'לחיצה מוסיפה עץ. עם מברשת אפשר לשתול יער שלם!',
      erase: this.app.osm ? 'לחיצה מוחקת בתים, עצים ונקודות באזור. לחיצה על בניין אמיתי מסתירה אותו.' : 'לחיצה מוחקת בתים, עצים ונקודות באזור.',
      spot: 'לחיצה מוסיפה נקודה עם שם שאפשר למצוא בחיפוש (למשל "הבית של סבתא").',
      special: this.app.osm
        ? 'בחרו מבנה, ואז לחצו על הבניין האמיתי שלו במפה. לחיצה על מקום ריק שמה שם מודל מצויר.'
        : 'בחרו מבנה, ואז לחצו במקום הנכון במפה. ⟲⟳ מסובב אותו.',
      sat: 'גררו את המפה כדי להזיז את התצלום, או השתמשו בכפתורים. שקיפות ו"הסתר בניינים" עוזרים לראות. 📍 סיכות של מקומות גוררים ישירות.',
    };
    const tail = t === 'sat' ? '' : this.brush ? ' (מברשת פעילה: גרירה מציירת)' : ' גרירה מזיזה את המצלמה.';
    document.getElementById('ed-tip').textContent = tips[t] + tail;
    if (t === 'special') this._refreshSpecialPick();
    this._updateGhost();
    this._updateControlsLock();
  }

  _satInfo() {
    const t = this.app.satT;
    document.getElementById('ed-sat-info').textContent = t
      ? `x ${t.x.toFixed(0)} · z ${t.z.toFixed(0)} · w ${t.w.toFixed(0)}m · ${t.rot.toFixed(2)}°`
      : 'אין תצלום לווין';
  }

  rotate(d) {
    if (this.tool === 'special') {
      this.snapshot();
      const s = this.app.places.specials.find((x) => x.id === this.specialId);
      s.rot = ((s.rot || 0) + d + 360) % 360;
      this.app.specials.placeAll();
      this.changed();
      return;
    }
    this.rot = (this.rot + d + 360) % 360;
    document.getElementById('ed-rot').textContent = `סיבוב: ${this.rot}°`;
    this._updateGhost();
  }

  _updateControlsLock() {
    const lock = this.active && ((this.brush && ['house', 'building', 'tree', 'erase'].includes(this.tool)) || (this.tool === 'sat' && this.app.satT));
    this.app.rig.locked = lock;
    this.app.rig.controls.enabled = !lock && !this.app.rig.flight;
  }

  updateCount() {
    const t = this.app.town;
    document.getElementById('ed-count').textContent = `🏠 ${t.houses.length.toLocaleString()} · 🌳 ${t.trees.length.toLocaleString()}`;
  }

  // ---------- "רוח רפאים" שמראה מה יתווסף ----------
  _buildGhost() {
    const mat = new THREE.MeshBasicMaterial({ color: '#4fb3ff', transparent: true, opacity: 0.45, depthWrite: false });
    this.ghost = new THREE.Group();
    this.ghostBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat);
    this.ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5a5f', transparent: true, opacity: 0.8, depthWrite: false }));
    this.ghostRing.position.y = 0.3;
    this.ghost.add(this.ghostBox, this.ghostRing);
    this.ghost.visible = false;
    this.app.scene.add(this.ghost);
    this._updateGhost();
  }

  eraseRadius() { return this.brush ? 7 : 3.5; }

  _updateGhost() {
    const t = this.tool;
    this.ghostBox.visible = t === 'house' || t === 'building' || t === 'tree';
    this.ghostRing.visible = t === 'erase' || (t === 'special' && !this.app.osm) || t === 'spot';
    if (t === 'house' || t === 'building') {
      const r = SIZES[t][this.size];
      const w = (r[0] + r[1]) / 2, h = (r[2] + r[3]) / 2;
      this.ghostBox.scale.set(w, h, t === 'building' ? w * 0.7 : w * 0.85);
      this.ghostBox.rotation.y = (this.rot * Math.PI) / 180;
    } else if (t === 'tree') {
      this.ghostBox.scale.set(2, 4, 2);
    }
    if (t === 'erase') this.ghostRing.scale.setScalar(this.eraseRadius());
    if (t === 'spot') this.ghostRing.scale.setScalar(2);
    if (t === 'special') {
      const it = this.app.specials.get(this.specialId);
      this.ghostRing.scale.setScalar(it ? it.model.radius : 20);
    }
  }

  // ---------- עכבר ומגע ----------
  _bindPointer() {
    const c = this.app.renderer.domElement;
    let down = null;
    let painting = false;
    let lastPaint = null;
    let satDrag = null;
    c.addEventListener('pointerdown', (e) => {
      if (!this.active || e.button > 0) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.tool === 'sat' && this.app.satT) {
        const p = this.app.groundPoint(e);
        if (p) { this.snapshot(); satDrag = { p, x: this.app.satT.x, z: this.app.satT.z }; }
        return;
      }
      if (this.brush && this.app.rig.locked) {
        painting = true;
        this.snapshot();
        const p = this.app.groundPoint(e);
        if (p) { this.apply(p, true); lastPaint = p.clone(); }
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const p = this.app.groundPoint(e);
      if (satDrag && p) {
        // ההיטל על הקרקע משתנה כשהתמונה זזה מתחת – מחשבים לפי נקודת ההתחלה
        this.app.satT.x = satDrag.x + (p.x - satDrag.p.x);
        this.app.satT.z = satDrag.z + (p.z - satDrag.p.z);
        this.app.applySatellite();
        this._satInfo();
        return;
      }
      this.ghost.visible = !!p && e.pointerType !== 'touch' && this.tool !== 'sat';
      if (p) this.ghost.position.set(p.x, 0, p.z);
      if (painting && p) {
        const spacing = this.tool === 'erase' ? 0.5 : this.tool === 'tree' ? 3.2 : this.tool === 'building' ? 15 : 6.5;
        if (!lastPaint || lastPaint.distanceTo(p) > spacing) {
          this.apply(p, true);
          lastPaint = p.clone();
        }
      }
    });
    const up = (e) => {
      if (!this.active) return;
      if (satDrag) { satDrag = null; down = null; this.changed(); return; }
      if (painting) {
        painting = false; lastPaint = null;
        this.changed();
      } else if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 600) {
        const p = this.app.groundPoint(e);
        if (p && this.tool !== 'sat') { this.snapshot(); this.apply(p, false, e); this.changed(); }
      }
      down = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', () => { painting = false; down = null; });
    addEventListener('keydown', (e) => {
      if (!this.active || e.target.tagName === 'INPUT') return;
      if (e.key === 'r' || e.key === 'R' || e.key === 'ר') this.rotate(15);
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'ז')) { e.preventDefault(); this.undo(); }
    });
  }

  apply(p, fromBrush, ev) {
    const app = this.app, town = app.town;
    const [u, v] = app.toUV(p.x, p.z);
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const t = this.tool;
    if (t === 'house' || t === 'building') {
      const r = SIZES[t][this.size];
      const w = rnd(r[0], r[1]);
      const jitter = fromBrush ? rnd(-6, 6) : 0;
      town.houses.push({
        u, v, rot: this.rot + jitter,
        w, d: t === 'building' ? w * rnd(0.55, 0.8) : w * rnd(0.75, 0.95), h: rnd(r[2], r[3]),
        t: t === 'building' ? 1 : 0,
        c: Math.floor(Math.random() * WALL_COLORS.length), r: Math.floor(Math.random() * ROOF_COLORS.length),
      });
      town.rebuildHouses();
    } else if (t === 'tree') {
      const n = fromBrush ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const ox = fromBrush ? rnd(-2.5, 2.5) : 0, oz = fromBrush ? rnd(-2.5, 2.5) : 0;
        const [uu, vv] = app.toUV(p.x + ox, p.z + oz);
        town.trees.push({ u: uu, v: vv, s: rnd(0.8, 1.35), k: Math.random() < 0.6 ? 0 : Math.random() < 0.5 ? 1 : 2, c: Math.floor(Math.random() * 5) });
      }
      town.rebuildTrees();
    } else if (t === 'erase') {
      const osm = app.osm;
      const b = osm && (ev ? app.pickBuilding(ev) : osm.buildingAt(p.x, p.z));
      if (b && !osm.special.has(b.id)) {
        osm.hidden.add(b.id);
        osm.rebuild();
        if (!fromBrush) { toast('🏚️ הבניין הוסתר (↩️ בטל מחזיר אותו)'); return; }
      }
      this.eraseAround(p.x, p.z, this.eraseRadius());
    } else if (t === 'spot') {
      const name = prompt('איך קוראים למקום הזה? (למשל: הבית של סבתא)');
      if (!name || !name.trim()) return;
      app.places.spots.push({ name: name.trim(), u: +u.toFixed(5), v: +v.toFixed(5), icon: '📍' });
      toast(`📍 "${name.trim()}" נוסף – אפשר למצוא אותו בחיפוש!`);
    } else if (t === 'special') {
      const s = app.places.specials.find((x) => x.id === this.specialId);
      const b = app.osm && ev ? app.pickBuilding(ev) : null;
      if (b) {
        // סימון בניין אמיתי כמבנה המיוחד
        const owner = app.places.specials.find((x) => x !== s && (x.buildings || []).includes(b.id));
        if (owner) { toast(`הבניין הזה כבר שייך ל"${owner.name}"`); return; }
        const multi = document.getElementById('ed-multi').checked;
        const cur = (s.buildings || []).filter((id) => app.osm.byId.has(id));
        s.buildings = multi ? [...new Set([...cur, b.id])] : [b.id];
        app.specials.rebuild(s);
        toast(`⭐ "${s.name}" סומן על הבניין`);
        return;
      }
      s.buildings = [];
      delete s.autoPark;
      s.u = +u.toFixed(5); s.v = +v.toFixed(5);
      app.specials.rebuild(s);
      const it = app.specials.get(s.id);
      this.eraseAround(p.x, p.z, it.model.radius * 0.9, true);
      toast(`⭐ ${s.name} הוזז`);
    }
  }

  eraseAround(x, z, r, keepSpots = false) {
    const town = this.app.town;
    const W = town.W, H = town.H;
    const far = (o, extra) => {
      const dx = (o.u - 0.5) * W - x, dz = (o.v - 0.5) * H - z;
      return Math.hypot(dx, dz) > r + extra;
    };
    const nh = town.houses.length, nt = town.trees.length;
    town.houses = town.houses.filter((h) => far(h, Math.max(h.w, h.d) * 0.4));
    town.trees = town.trees.filter((t) => far(t, 0.8));
    if (!keepSpots) this.app.places.spots = this.app.places.spots.filter((s) => far(s, 0));
    if (town.houses.length !== nh) town.rebuildHouses();
    if (town.trees.length !== nt) town.rebuildTrees();
  }

  // ---------- ביטול, טיוטה ושמירה ----------
  snapshot() {
    const a = this.app;
    this.undoStack.push(JSON.stringify({
      houses: a.town.houses, trees: a.town.trees, spots: a.places.spots,
      specials: a.places.specials.map((s) => ({ id: s.id, u: s.u, v: s.v, rot: s.rot, buildings: s.buildings || [] })),
      hidden: a.osm ? [...a.osm.hidden] : [],
      sat: a.satT ? { ...a.satT } : null,
      nb: a.places.neighborhood.map((n) => ({ u: n.u, v: n.v })),
    }));
    if (this.undoStack.length > 25) this.undoStack.shift();
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) { toast('אין מה לבטל'); return; }
    const d = JSON.parse(s);
    const a = this.app;
    a.town.houses = d.houses; a.town.trees = d.trees; a.places.spots = d.spots;
    for (const sp of d.specials) {
      const mine = a.places.specials.find((x) => x.id === sp.id);
      const changed = JSON.stringify(mine.buildings || []) !== JSON.stringify(sp.buildings) || mine.u !== sp.u || mine.v !== sp.v;
      Object.assign(mine, sp);
      if (changed) a.specials.rebuild(mine);
    }
    if (a.osm) { a.osm.hidden = new Set(d.hidden); a.osm.rebuild(); }
    if (d.sat && a.satT) { Object.assign(a.satT, d.sat); a.applySatellite(); this._satInfo(); }
    d.nb.forEach((n, i) => { if (a.places.neighborhood[i]) Object.assign(a.places.neighborhood[i], n); });
    a.town.rebuild();
    a.specials.placeAll();
    this.changed(false);
    toast('↩️ בוטל');
  }

  changed(save = true) {
    this.updateCount();
    clearTimeout(this._t);
    if (save) this._t = setTimeout(() => this._writeDraft(), 800);
  }

  _writeDraft() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(this.app.buildPlacesData())); } catch (e) { /* אין מקום / חסום */ }
  }
  _readDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (e) { return null; }
  }

  async save() {
    const data = this.app.buildPlacesData();
    // בית אחד בכל שורה – קובץ קריא וקטן
    const rows = (arr) => (arr.length ? '[\n' + arr.map((a) => '  ' + JSON.stringify(a)).join(',\n') + '\n ]' : '[]');
    const text = JSON.stringify({ ...data, houses: '__H__', trees: '__T__' }, null, 1)
      .replace('"__H__"', () => rows(data.houses))
      .replace('"__T__"', () => rows(data.trees));
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'places.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this._writeDraft();
    await showModal(`
      <h2>💾 הקובץ ירד!</h2>
      <p>הקובץ <code>places.json</code> נשמר בהורדות שלכם, עם
      ${data.houses.length.toLocaleString()} בתים, ${data.trees.length.toLocaleString()} עצים ו-${data.spots.length} נקודות.</p>
      <p><b>מה עכשיו?</b> מעלים אותו לתיקייה הראשית של המאגר ב-GitHub, במקום הקובץ הישן
      (Add file ← Upload files), ואחרי דקה-שתיים כולם יראו את העיירה החדשה.</p>
      <p>🙂 גם אם תסגרו את הדף, הטיוטה נשמרת במכשיר הזה.</p>`);
  }
}
