import * as THREE from 'three';
import { DT, type Sim, type Veh } from '../sim/sim';
import { MATS, type Model } from './models';

const PAINT = [0xf2f2f0, 0xe9eaea, 0xbfc3c7, 0x9da2a6, 0x5b6066, 0x2b2e33, 0x17191c, 0x1d1f24, 0x1f3f78, 0x2b62a8, 0x8f1a1e, 0xb3202a, 0x5a1a22, 0x30503f, 0x7b6a54, 0xc9762b, 0xd9b23a].map((c) => new THREE.Color(c));
const VAN = [0xf4f4f2, 0xf4f4f2, 0xe8e8e6, 0xd9a520, 0x2b62a8, 0x9a1c20, 0x4a4f55].map((c) => new THREE.Color(c));
const CAB = [0xc8391f, 0xf0f0ee, 0x1f4f95, 0x2a7a46, 0xe0a21c, 0x33373c].map((c) => new THREE.Color(c));
const TARP = [0xf1f1ef, 0x23569c, 0xb52a26, 0xe7e2d2, 0x2f6f4d, 0xd58a1f].map((c) => new THREE.Color(c));
const BUS = [0x1b4fa8, 0xc2272d, 0xe3e6ea, 0x1f7a5a].map((c) => new THREE.Color(c));
const CAPS = 900;

interface Part { meshes: THREE.InstancedMesh[]; tint?: THREE.InstancedMesh; n: number }

export class VehicleLayer {
  group = new THREE.Group();
  private parts = new Map<string, Part>();
  private lamps: THREE.InstancedMesh; private nl = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YZX'); private p = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private a = [0, 0, 0]; private c = [0, 0, 0];
  /** pojazd → instancja, do wskazywania myszą */
  readonly picked: { veh: Veh; x: number; y: number; z: number }[] = [];

  constructor(models: Map<string, Model>) {
    for (const [name, mod] of models) {
      if (!/^(car_|van|tractor|trailer|bus)/.test(name)) continue;
      const cap = name.startsWith('car') ? CAPS : 260, meshes: THREE.InstancedMesh[] = [];
      const mk = (g: THREE.BufferGeometry | undefined, mat: THREE.Material, shadow: boolean) => {
        if (!g) return undefined;
        const i = new THREE.InstancedMesh(g, mat, cap); i.count = 0; i.frustumCulled = false; i.castShadow = shadow; i.receiveShadow = false; meshes.push(i); this.group.add(i); return i;
      };
      const lo = name.endsWith('_lo'), tint = mk(mod.tint, MATS.paint, true);
      mk(mod.glass, MATS.glass, !lo); mk(mod.body, MATS.body, !lo);
      tint?.setColorAt(0, PAINT[0]);
      this.parts.set(name, { meshes, tint, n: 0 });
    }
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.12, 0.26), new THREE.MeshBasicMaterial({ toneMapped: false }), 4000);
    this.lamps.count = 0; this.lamps.frustumCulled = false; this.lamps.setColorAt(0, PAINT[0]); this.group.add(this.lamps);
  }

  private put(name: string, x: number, y: number, z: number, yaw: number, pitch: number, col: THREE.Color) {
    const p = this.parts.get(name)!;
    this.e.set(0, yaw, pitch); this.q.setFromEuler(this.e); this.m.compose(this.p.set(x, y, z), this.q, this.one);
    if (p.n >= p.meshes[0].instanceMatrix.count) return;
    for (const i of p.meshes) i.setMatrixAt(p.n, this.m);
    p.tint?.setColorAt(p.n, col);
    p.n++;
  }

  private lamp(x: number, y: number, z: number, w: number, col: THREE.Color) {
    if (this.nl >= 4000) return;
    const v = this.p.set(x, y, w).applyMatrix4(this.m); void z;
    this.lamps.setMatrixAt(this.nl, new THREE.Matrix4().makeRotationFromQuaternion(this.q).setPosition(v));
    this.lamps.setColorAt(this.nl++, col);
  }

  update(sim: Sim | undefined, alpha: number, cam: THREE.Vector3, time: number) {
    for (const p of this.parts.values()) p.n = 0;
    this.nl = 0; this.picked.length = 0;
    const RED = VehicleLayer.RED, AMB = VehicleLayer.AMB, blinkOn = (time * 1.6) % 1 < 0.55;
    if (sim) for (const v of sim.vehs) {
      const f = v.v * alpha * DT, id = v.id;
      // osie: przednia i tylna
      const axF = v.kind === 'truck' ? 1.05 : v.kind === 'bus' ? 2.7 : 0.9, axR = v.kind === 'truck' ? 4.75 : v.kind === 'bus' ? 8.95 : v.len - 0.95;
      sim.pointAt(v, axF - f, this.a); sim.pointAt(v, axR - f, this.c);
      const dx = this.a[0] - this.c[0], dy = this.a[1] - this.c[1], dz = this.a[2] - this.c[2], hl = Math.hypot(dx, dz) || 1, yaw = Math.atan2(-dz, dx), pitch = Math.atan2(dy, hl);
      const far = (this.a[0] - cam.x) ** 2 + (this.a[1] - cam.y) ** 2 + (this.a[2] - cam.z) ** 2 > 105 ** 2 ? '_lo' : '';
      const half = (v.kind === 'truck' ? 3.05 : v.len / 2) - axF, t = half / hl, y0 = 0.05;
      const mx = this.a[0] - dx * t, my = this.a[1] - dy * t + y0, mz = this.a[2] - dz * t;
      this.picked.push({ veh: v, x: mx, y: my, z: mz });
      let hw = 0.72, tail = -v.len / 2 - 0.02, front = v.len / 2, ly = 0.85;
      if (v.kind === 'car') {
        const k = id % 13, name = k < 3 ? 'car_sedan' : k < 6 ? 'car_hatch' : k < 9 ? 'car_suv' : k < 11 ? 'car_kombi' : 'car_mini';
        this.put(name + far, mx, my, mz, yaw, pitch, PAINT[(id * 7919) % PAINT.length]);
        const L2 = { car_sedan: 2.35, car_hatch: 2.14, car_suv: 2.22, car_kombi: 2.39, car_mini: 1.8 }[name]!; tail = -L2 - 0.03; front = L2; ly = name === 'car_suv' ? 0.95 : 0.84;
      } else if (v.kind === 'van') { this.put('van' + far, mx, my, mz, yaw, pitch, VAN[(id * 31) % VAN.length]); tail = -3.02; hw = 0.92; ly = 1.05; }
      else if (v.kind === 'bus') { this.put('bus' + far, mx, my, mz, yaw, pitch, BUS[id % BUS.length]); tail = -6.04; hw = 0.98; ly = 1; }
      else {
        this.put('tractor' + far, mx, my, mz, yaw, pitch, CAB[(id * 13) % CAB.length]);
        if (v.blink && blinkOn) this.lamp(3.0, 0.7, 0, v.blink * 1.1, AMB);
        sim.pointAt(v, 4.6 - f, this.a); sim.pointAt(v, 12.75 - f, this.c);
        const ex = this.a[0] - this.c[0], ey = this.a[1] - this.c[1], ez = this.a[2] - this.c[2], el = Math.hypot(ex, ez) || 1;
        this.put('trailer' + far, this.a[0], this.a[1] + y0, this.a[2], Math.atan2(-ez, ex), Math.atan2(ey, el), TARP[(id * 17) % TARP.length]);
        tail = -10.63; hw = 1.0; ly = 0.98; front = -99;
      }
      if (v.acc < -0.7 || v.v < 0.3) for (const s of [-1, 1]) this.lamp(tail, ly, 0, s * hw * 0.88, RED);
      if (v.blink && blinkOn) { this.lamp(tail, ly - 0.14, 0, v.blink * hw * 0.95, AMB); if (front > 0) this.lamp(front - 0.12, ly - 0.2, 0, v.blink * hw, AMB); }
    }
    for (const p of this.parts.values()) for (const i of p.meshes) { i.count = p.n; i.visible = p.n > 0; if (p.n) { i.instanceMatrix.needsUpdate = true; if (i.instanceColor) i.instanceColor.needsUpdate = true; } }
    this.lamps.count = this.nl; this.lamps.visible = this.nl > 0; if (this.nl) { this.lamps.instanceMatrix.needsUpdate = true; this.lamps.instanceColor!.needsUpdate = true; }
  }
  static RED = new THREE.Color(0xff2015); static AMB = new THREE.Color(0xff9a10);
}
