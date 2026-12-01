// מצב פנים: צפייה 360 בפנורמות, או גלריה רגילה עם חצים
import * as THREE from 'three';
import { probeFolderImages, loadImageList, clamp } from './util.js';

export class Interior {
  constructor() {
    this.el = document.getElementById('interior');
    this.title = document.getElementById('int-title');
    this.counter = document.getElementById('int-counter');
    this.canvas = document.getElementById('pano');
    this.img = document.getElementById('gallery-img');
    this.msg = document.getElementById('int-msg');
    this.hint = document.getElementById('pano-hint');
    this.thumbs = document.getElementById('int-thumbs');
    this.prevBtn = document.getElementById('int-prev');
    this.nextBtn = document.getElementById('int-next');
    this.cache = new Map();
    this.images = [];
    this.index = 0;
    this.open = false;
    this.onExit = null;
    this.extras = []; // ציד אוצרות יוסיף כאן כוכבים בהמשך

    document.getElementById('int-exit').addEventListener('click', () => this.exit());
    this.prevBtn.addEventListener('click', () => this.show(this.index - 1));
    this.nextBtn.addEventListener('click', () => this.show(this.index + 1));
    addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.key === 'Escape') this.exit();
      if (e.key === 'ArrowLeft') this.show(this.index + 1);
      if (e.key === 'ArrowRight') this.show(this.index - 1);
    });
    // החלקה בגלריה בטלפון
    let sx = null;
    this.img.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    this.img.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 50) this.show(this.index + (dx > 0 ? 1 : -1));
      sx = null;
    });
    this._initPano();
  }

  _initPano() {
    this.panoScene = new THREE.Scene();
    this.panoCam = new THREE.PerspectiveCamera(75, 1, 0.1, 1100);
    const geo = new THREE.SphereGeometry(500, 60, 40);
    geo.scale(-1, 1, 1);
    this.panoMat = new THREE.MeshBasicMaterial();
    this.sphere = new THREE.Mesh(geo, this.panoMat);
    this.panoScene.add(this.sphere);
    this.lon = 0; this.lat = 0; this.fov = 75;
    this.autoSpin = true;

    const pointers = new Map();
    let last = null, pinch = null;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.autoSpin = false;
      this.hint.style.opacity = 0;
      last = { x: e.clientX, y: e.clientY };
    });
    c.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.fov = clamp(this.fov * (pinch / d), 35, 95);
        pinch = d;
        return;
      }
      const k = this.fov / 600;
      this.lon -= (e.clientX - last.x) * k;
      this.lat += (e.clientY - last.y) * k;
      last = { x: e.clientX, y: e.clientY };
    });
    const up = (e) => { pointers.delete(e.pointerId); pinch = null; if (pointers.size === 1) last = [...pointers.values()][0]; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fov = clamp(this.fov + e.deltaY * 0.04, 35, 95);
    }, { passive: false });
  }

  _ensureRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  async enter(spec) {
    this.spec = spec;
    this.open = true;
    this.el.hidden = false;
    this.title.textContent = `${spec.icon || '⭐'} ${spec.name}`;
    this.counter.textContent = '';
    this.thumbs.innerHTML = '';
    this.img.style.display = 'none';
    this.canvas.style.display = 'none';
    this.hint.style.display = 'none';
    this.prevBtn.hidden = this.nextBtn.hidden = true;
    this.msg.style.display = 'flex';
    this.msg.innerHTML = '<div><div class="spinner"></div>מחפש תמונות...</div>';

    if (!this.cache.has(spec.folder)) {
      // אם places.json יודע אילו תמונות יש – טוענים רק אותן; אחרת מחפשים 1..15
      let list = spec.images?.length ? await loadImageList(spec.folder, spec.images) : [];
      if (!list.length) list = await probeFolderImages(spec.folder);
      this.cache.set(spec.folder, list);
    }
    if (!this.open || this.spec !== spec) return;
    this.images = this.cache.get(spec.folder);

    if (!this.images.length) {
      this.msg.innerHTML = `
        <div class="msg-card">
          <div class="big">📷</div>
          <h3>עוד אין כאן תמונות!</h3>
          <p>כדי לראות את ${spec.name} מבפנים, העלו תמונות לתיקייה<br>
          <code>${spec.folder}/</code><br>
          בשמות <code>1.jpg</code>, <code>2.jpg</code>, <code>3.jpg</code>...</p>
          <p>💡 תמונת פנורמה 360 (רוחב כפול מהגובה) תוצג בסיבוב מלא!</p>
        </div>`;
      return;
    }
    this.msg.style.display = 'none';
    this.msg.innerHTML = '';
    // תמונות ממוזערות
    this.images.forEach((im, i) => {
      const t = document.createElement('img');
      t.src = im.src;
      t.alt = `${i + 1}`;
      t.addEventListener('click', () => this.show(i));
      this.thumbs.appendChild(t);
    });
    this.thumbs.style.display = this.images.length > 1 ? '' : 'none';
    this.show(0);
  }

  show(i) {
    if (!this.images.length) return;
    const n = this.images.length;
    this.index = ((i % n) + n) % n;
    const im = this.images[this.index];
    this.counter.textContent = n > 1 ? `${this.index + 1} / ${n}` : '';
    this.prevBtn.hidden = this.nextBtn.hidden = n < 2;
    [...this.thumbs.children].forEach((t, k) => t.classList.toggle('on', k === this.index));
    if (im.isPano) {
      this._ensureRenderer();
      this.img.style.display = 'none';
      this.canvas.style.display = 'block';
      this.hint.style.display = '';
      this.hint.style.opacity = 1;
      if (!im.texture) {
        im.texture = new THREE.Texture(im.img);
        im.texture.colorSpace = THREE.SRGBColorSpace;
        im.texture.needsUpdate = true;
      }
      this.panoMat.map = im.texture;
      this.panoMat.needsUpdate = true;
      this.lon = 0; this.lat = 0; this.fov = 75; this.autoSpin = true;
    } else {
      this.canvas.style.display = 'none';
      this.hint.style.display = 'none';
      this.img.style.display = 'block';
      this.img.style.animation = 'none';
      void this.img.offsetWidth;
      this.img.style.animation = '';
      this.img.src = im.src;
    }
  }

  exit() {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    if (this.onExit) this.onExit();
  }

  update(dt) {
    if (!this.open || this.canvas.style.display === 'none' || !this.renderer) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
    }
    if (this.autoSpin) this.lon += dt * 4;
    this.lat = clamp(this.lat, -85, 85);
    const phi = THREE.MathUtils.degToRad(90 - this.lat);
    const theta = THREE.MathUtils.degToRad(this.lon);
    this.panoCam.aspect = w / h;
    this.panoCam.fov = this.fov;
    this.panoCam.updateProjectionMatrix();
    this.panoCam.lookAt(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
    this.renderer.render(this.panoScene, this.panoCam);
  }
}
