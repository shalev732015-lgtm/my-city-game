// מצב הליכה: מסתובבים בשכונה בגובה העיניים
// מחשב: WASD / חצים, Shift לריצה, גרירה להסתכל. טלפון: ג'ויסטיק + גרירה באצבע להסתכל.
import * as THREE from 'three';
import { toast, clamp } from './util.js';

const EYE = 1.7;
const R = 0.45; // "רוחב הגוף" לבדיקת התנגשות בבניינים

export class Walk {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.yaw = 0;
    this.pitch = 0;
    this.keys = new Set();
    this.joy = { x: 0, y: 0 };
    this.bob = 0;
    this.pos = new THREE.Vector3();
    this.btn = document.getElementById('btn-walk');
    this.enterBtn = document.getElementById('walk-enter');
    this.joyEl = document.getElementById('joystick');
    this.knob = document.getElementById('joy-knob');
    this.btn.addEventListener('click', () => (this.active ? this.stop() : this.start()));
    this.enterBtn.addEventListener('click', () => { if (this.near) this.app.enterSpecial(this.near); });
    this._bindKeys();
    this._bindLook();
    this._bindJoystick();
  }

  // ---------- כניסה ויציאה ----------
  start() {
    const app = this.app;
    if (app.editor.active) app.editor.toggle(false);
    if (app.interior.open) return;
    this.saved = app.rig.getState();
    app.rig.flight = null;
    app.rig.locked = true;
    app.rig.controls.enabled = false;
    const cam = app.rig.camera;
    cam.fov = 70; cam.near = 0.1; cam.updateProjectionMatrix();
    cam.rotation.order = 'YXZ';

    // נקודת התחלה: מה שהמצלמה מסתכלת עליו, או ליד הבית
    const home = app.specials.get('home');
    let target = app.rig.controls.target.clone();
    if (this.saved.radius > 500 && home) target = home.center.clone();
    this.teleport(target.x, target.z, target.x, target.z);
    this.active = true;
    document.body.classList.add('walking');
    this.btn.textContent = '✖';
    this.btn.title = 'יציאה ממצב הליכה';
    toast(matchMedia('(pointer: coarse)').matches
      ? '🚶 ג׳ויסטיק כדי ללכת, גרירה כדי להסתכל'
      : '🚶 WASD / חצים ללכת · Shift לרוץ · גרירה עם העכבר להסתכל', 4500);
  }

  stop() {
    if (!this.active) return;
    const app = this.app;
    this.active = false;
    document.body.classList.remove('walking');
    this.btn.textContent = '🚶';
    this.btn.title = 'הליכה בשכונה';
    this.enterBtn.hidden = true;
    const cam = app.rig.camera;
    cam.fov = 35; cam.near = 1; cam.updateProjectionMatrix();
    cam.rotation.order = 'XYZ';
    app.rig.locked = false;
    // חוזרים למבט מלמעלה, מעל המקום שבו עמדנו
    const st = this.saved || { radius: 300, phi: 0.82, theta: 0 };
    app.rig.setState({ target: new THREE.Vector3(this.pos.x, 0, this.pos.z), radius: 25, phi: 1.2, theta: this.yaw });
    app.rig.flyTo(new THREE.Vector3(this.pos.x, 0, this.pos.z), { radius: Math.min(st.radius, 320), phi: 0.85, duration: 1.4, noArc: true });
  }

  // קפיצה למקום (מהחיפוש)
  // נעמדים על רחוב קרוב, בערך 30 מ' מהמקום, ומסתכלים עליו
  teleport(x, z, lookX = x, lookZ = z) {
    const nodes = this.app.osm?.roadNodes || [];
    let best = null, score = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < 12 || d > 150) continue;
      const sc = Math.abs(d - 32);
      if (sc < score && !this.blocked(n.x, n.z)) { score = sc; best = [n.x, n.z]; }
    }
    const p = best || this.freeSpotNear(x, z);
    this.pos.set(p[0], EYE, p[1]);
    if (Math.hypot(lookX - p[0], lookZ - p[1]) > 1) this.yaw = Math.atan2(-(lookX - p[0]), -(lookZ - p[1]));
    this.pitch = -0.12; // קצת למעלה, לראות את המגדלים
  }

  // ---------- התנגשות ----------
  blocked(x, z) {
    const osm = this.app.osm;
    if (Math.abs(x) > this.app.W / 2 || Math.abs(z) > this.app.H / 2) return true;
    if (!osm) return false;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      if (osm.buildingAt(x + Math.cos(a) * R, z + Math.sin(a) * R)) return true;
    }
    return !!osm.buildingAt(x, z);
  }

  // המקום הפנוי הקרוב ביותר (מחוץ לבניינים)
  freeSpotNear(x, z) {
    if (!this.blocked(x, z)) return [x, z];
    for (let r = 2; r < 300; r += 2) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!this.blocked(px, pz)) return [px, pz];
      }
    }
    return [0, 0];
  }

  // ---------- קלט ----------
  _bindKeys() {
    const map = {
      KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
      ShiftLeft: 'run', ShiftRight: 'run',
    };
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (!this.active) return;
      if (map[e.code]) { this.keys.add(map[e.code]); e.preventDefault(); }
      if (e.key === 'Escape') this.stop();
    });
    addEventListener('keyup', (e) => { if (map[e.code]) this.keys.delete(map[e.code]); });
    addEventListener('blur', () => this.keys.clear());
  }

  _bindLook() {
    const c = this.app.renderer.domElement;
    const drags = new Map();
    c.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.active || !drags.has(e.pointerId)) return;
      const d = drags.get(e.pointerId);
      const k = e.pointerType === 'touch' ? 0.006 : 0.004;
      this.yaw -= (e.clientX - d.x) * k;
      this.pitch = clamp(this.pitch + (e.clientY - d.y) * k, -1.2, 1.2);
      d.x = e.clientX; d.y = e.clientY;
    });
    const up = (e) => drags.delete(e.pointerId);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }

  _bindJoystick() {
    const el = this.joyEl;
    let id = null, cx = 0, cy = 0;
    const set = (e) => {
      const max = el.clientWidth / 2;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const L = Math.hypot(dx, dy);
      if (L > max) { dx *= max / L; dy *= max / L; }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joy.x = dx / max; this.joy.y = dy / max;
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      id = e.pointerId;
      const r = el.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      try { el.setPointerCapture(id); } catch (err) { /* */ }
      set(e);
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null; this.joy.x = this.joy.y = 0;
      this.knob.style.transform = '';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // ---------- כל פריים ----------
  update(dt) {
    const k = this.keys;
    let fwd = (k.has('f') ? 1 : 0) - (k.has('b') ? 1 : 0) - this.joy.y;
    let side = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0) + this.joy.x;
    const L = Math.hypot(fwd, side);
    if (L > 1) { fwd /= L; side /= L; }
    const speed = k.has('run') || Math.hypot(this.joy.x, this.joy.y) > 0.95 ? 11 : 5;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const dx = (-sin * fwd + cos * side) * speed * dt;
    const dz = (-cos * fwd - sin * side) * speed * dt;
    const p = this.pos;
    // הליכה עם "החלקה" לאורך קירות
    if (!this.blocked(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; }
    else if (!this.blocked(p.x + dx, p.z)) p.x += dx;
    else if (!this.blocked(p.x, p.z + dz)) p.z += dz;
    const moving = Math.hypot(dx, dz) > 0.0001;
    this.bob = moving ? this.bob + dt * speed * 1.6 : this.bob * 0.9;
    const cam = this.app.rig.camera;
    cam.position.set(p.x, EYE + Math.sin(this.bob) * 0.05, p.z);
    cam.rotation.set(-this.pitch, this.yaw, 0, 'YXZ');

    // מבנה מיוחד קרוב → כפתור כניסה
    let near = null, best = Infinity;
    for (const it of this.app.specials.items) {
      const d = Math.hypot(it.center.x - p.x, it.center.z - p.z) - it.model.radius;
      if (d < 12 && d < best) { best = d; near = it; }
    }
    if (near !== this.near) {
      this.near = near;
      this.enterBtn.hidden = !near;
      if (near) {
        const n = near.spec.name;
        this.enterBtn.textContent = `🚪 להיכנס ${n.startsWith('ה') ? 'ל' + n.slice(1) : 'ל' + n}`;
      }
    }
  }
}
