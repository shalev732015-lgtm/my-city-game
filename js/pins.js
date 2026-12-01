// מקומות בשכונה: כל תמונה ב-assets/neighborhood היא מקום, עם סיכה צבעונית מעל המפה
import * as THREE from 'three';

const PIN_COLORS = ['#ff5a5f', '#ff8a3d', '#ffbe0b', '#3a86ff', '#8338ec', '#06d6a0', '#ff006e', '#00b4d8'];
const colorFor = (name) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PIN_COLORS[h % PIN_COLORS.length];
};

export class Pins {
  constructor(app) {
    this.app = app;
    this.box = document.getElementById('labels');
    this.items = [];
    this.photo = document.getElementById('photo');
    this._v = new THREE.Vector3();
    document.getElementById('photo-close').addEventListener('click', () => this.closePhoto());
    this.photo.addEventListener('click', (e) => { if (e.target === this.photo) this.closePhoto(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closePhoto(); });
  }

  build(list) {
    for (const it of this.items) it.el.remove();
    this.items = [];
    for (const place of list) {
      const el = document.createElement('div');
      el.className = 'nb-pin';
      el.style.setProperty('--c', place.color || colorFor(place.name));
      el.innerHTML = '<div class="nb-dot"><span>📷</span></div><div class="nb-name"></div>';
      el.querySelector('.nb-name').textContent = place.name;
      this.box.appendChild(el);
      const item = { place, el };
      this._bindDrag(item);
      this.items.push(item);
    }
  }

  world(place) {
    return [(place.u - 0.5) * this.app.W, (place.v - 0.5) * this.app.H];
  }

  // לחיצה פותחת תמונה; בעורך – גרירה מזיזה את הסיכה
  _bindDrag(item) {
    const el = item.el;
    let down = null, dragging = false;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      down = { x: e.clientX, y: e.clientY };
      dragging = false;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* לא נורא */ }
    });
    el.addEventListener('pointermove', (e) => {
      if (!down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
      if (!this.app.editor.active) return;
      if (!dragging && down.moved) {
        dragging = true;
        this.app.editor.snapshot();
      }
      if (dragging) {
        const p = this.app.groundPoint(e);
        if (p) {
          const [u, v] = this.app.toUV(p.x, p.z);
          item.place.u = +u.toFixed(5); item.place.v = +v.toFixed(5);
          delete item.place.autoPark;
        }
      }
    });
    el.addEventListener('pointerup', () => {
      if (dragging) this.app.editor.changed();
      else if (down && !down.moved) this.openPhoto(item.place);
      down = null; dragging = false;
    });
  }

  openPhoto(place) {
    document.getElementById('photo-name').textContent = place.name;
    const img = document.getElementById('photo-img');
    img.src = encodeURI(place.file);
    this.photo.hidden = false;
  }
  closePhoto() { this.photo.hidden = true; }

  pulse(place) {
    const it = this.items.find((i) => i.place === place);
    if (!it) return;
    it.el.classList.remove('pulse');
    void it.el.offsetWidth;
    it.el.classList.add('pulse');
  }

  update(camera, w, h, radius) {
    const showNames = radius < 420 || this.app.editor.active;
    for (const it of this.items) {
      const [x, z] = this.world(it.place);
      this._v.set(x, 6, z).project(camera);
      // בהליכה מציגים רק סיכות קרובות (שלא ייראו דרך בניינים)
      const far = this.app.walk?.active && Math.hypot(x - camera.position.x, z - camera.position.z) > 80;
      const vis = !far && this._v.z < 1 && Math.abs(this._v.x) < 1.1 && Math.abs(this._v.y) < 1.1;
      it.el.style.display = vis ? '' : 'none';
      if (!vis) continue;
      it.el.classList.toggle('named', showNames);
      it.el.style.transform = `translate(-50%, -100%) translate(${(this._v.x * 0.5 + 0.5) * w}px, ${(-this._v.y * 0.5 + 0.5) * h}px)`;
    }
  }
}
