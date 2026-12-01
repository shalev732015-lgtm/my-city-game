// מכוניות קטנות שנוסעות ברחובות האמיתיים (בצד ימין, כמו בישראל)
import * as THREE from 'three';
import { makeRng } from './util.js';

const CAR_COLORS = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#ffd23f', '#ffffff', '#8338ec', '#ff6b9a', '#3a86ff', '#222831', '#06d6a0', '#c0c0c0'];

export class Cars {
  constructor(scene, nodes, count, seed = 3) {
    this.nodes = nodes;
    this.cars = [];
    const rng = makeRng(seed);
    this.rng = rng;
    if (!nodes || nodes.length < 2) return;

    const body = new THREE.BoxGeometry(1.9, 0.9, 4.2).translate(0, 0.75, 0);
    const cabin = new THREE.BoxGeometry(1.65, 0.75, 2.1).translate(0, 1.55, -0.25);
    this.bodyMesh = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: '#ffffff' }), count);
    this.cabinMesh = new THREE.InstancedMesh(cabin, new THREE.MeshLambertMaterial({ color: '#cfe8ff' }), count);
    for (const m of [this.bodyMesh, this.cabinMesh]) { m.castShadow = true; m.frustumCulled = false; scene.add(m); }
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const from = rng.pick(nodes);
      const edge = rng.pick(from.out);
      this.cars.push({
        from, edge, t: rng(), prev: null,
        speed: rng.range(7, 12),
        pos: new THREE.Vector3(), ang: 0,
      });
      this.bodyMesh.setColorAt(i, col.set(rng.pick(CAR_COLORS)));
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._s = new THREE.Vector3(1, 1, 1);
    this.update(0);
  }

  _next(car) {
    const at = car.edge.to;
    let options = at.out.filter((e) => e.to !== car.from);
    if (!options.length) options = at.out; // רחוב ללא מוצא – פרסה
    if (!options.length) { car.from = this.rng.pick(this.nodes); car.edge = this.rng.pick(car.from.out); car.t = 0; return; }
    car.from = at;
    car.edge = this.rng.pick(options);
    car.t = 0;
  }

  update(dt) {
    if (!this.cars.length) return;
    this.cars.forEach((car, i) => {
      let a = car.from, b = car.edge.to;
      let len = Math.hypot(b.x - a.x, b.z - a.z) || 0.01;
      car.t += (car.speed * dt) / len;
      let guard = 0;
      while (car.t >= 1 && guard++ < 10) {
        const extra = (car.t - 1) * len;
        this._next(car);
        a = car.from; b = car.edge.to;
        len = Math.hypot(b.x - a.x, b.z - a.z) || 0.01;
        car.t = extra / len;
      }
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      const lane = car.edge.lane;
      const x = a.x + (b.x - a.x) * car.t - dz * lane;
      const z = a.z + (b.z - a.z) * car.t + dx * lane;
      const target = Math.atan2(dx, dz);
      let d = target - car.ang;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      car.ang += d * Math.min(1, dt * 8 || 1);
      this._q.setFromEuler(this._e.set(0, car.ang, 0));
      this._m.compose(car.pos.set(x, 0, z), this._q, this._s);
      this.bodyMesh.setMatrixAt(i, this._m);
      this.cabinMesh.setMatrixAt(i, this._m);
    });
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
  }
}
