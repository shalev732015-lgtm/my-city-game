// מצלמה איזומטרית: גרירה, סיבוב, זום (עכבר + מגע), ותנועות "מעוף" חלקות
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { easeInOut, lerp, clamp } from './util.js';

export class CameraRig {
  constructor(renderer) {
    this.camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 1, 5000);
    this.controls = new MapControls(this.camera, renderer.domElement);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.09;
    c.screenSpacePanning = false;
    c.minDistance = 14;
    c.maxDistance = 900;
    c.minPolarAngle = 0.12;
    c.maxPolarAngle = 1.3;
    c.zoomToCursor = true;
    c.zoomSpeed = 1.2;
    c.rotateSpeed = 0.6;
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.flight = null;
    this.bounds = { W: 600, H: 600 };
    this._sph = new THREE.Spherical();
  }

  setBounds(W, H) { this.bounds = { W, H }; }

  // מצב נוכחי: נקודת מטרה + מרחק + זוויות
  getState() {
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    return { target: this.controls.target.clone(), radius: s.radius, phi: s.phi, theta: s.theta };
  }

  setState(st) {
    this.controls.target.copy(st.target);
    this._sph.set(st.radius, st.phi, st.theta);
    this.camera.position.copy(st.target).add(new THREE.Vector3().setFromSpherical(this._sph));
    this.camera.lookAt(st.target);
  }

  // עפים למקום: target = נקודה בעולם, opts = {radius, phi, theta, duration}
  flyTo(target, opts = {}) {
    const from = this.getState();
    const to = {
      target: target.clone(),
      radius: opts.radius ?? from.radius,
      phi: opts.phi ?? from.phi,
      theta: opts.theta ?? from.theta,
    };
    // סיבוב בדרך הקצרה
    let dTheta = to.theta - from.theta;
    while (dTheta > Math.PI) dTheta -= Math.PI * 2;
    while (dTheta < -Math.PI) dTheta += Math.PI * 2;
    to.theta = from.theta + dTheta;
    const travel = from.target.distanceTo(to.target);
    const bump = opts.noArc ? 0 : Math.min(travel * 0.55, 260);
    const duration = opts.duration ?? clamp(0.9 + travel / 400, 1, 2.6);
    this.controls.enabled = false;
    return new Promise((resolve) => {
      this.flight = { from, to, bump, t: 0, duration, resolve, ease: opts.ease || easeInOut };
    });
  }

  update(dt) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.duration);
      const e = f.ease(f.t);
      const st = {
        target: f.from.target.clone().lerp(f.to.target, e),
        radius: lerp(f.from.radius, f.to.radius, e) + f.bump * Math.sin(Math.PI * f.t),
        phi: lerp(f.from.phi, f.to.phi, e),
        theta: lerp(f.from.theta, f.to.theta, e),
      };
      this.setState(st);
      if (f.t >= 1) {
        this.flight = null;
        this.controls.enabled = !this.locked;
        this.controls.update();
        f.resolve();
      }
      return;
    }
    // לא לברוח מחוץ לעיירה
    const t = this.controls.target;
    const mx = this.bounds.W / 2 + 40, mz = this.bounds.H / 2 + 40;
    const cx = clamp(t.x, -mx, mx), cz = clamp(t.z, -mz, mz);
    if (cx !== t.x || cz !== t.z) {
      const dx = cx - t.x, dz = cz - t.z;
      t.x = cx; t.z = cz;
      this.camera.position.x += dx; this.camera.position.z += dz;
    }
    this.controls.update();
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }
}
