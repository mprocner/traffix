import * as THREE from 'three';
import type { Built } from '../core/build';
import type { Sim } from '../sim/sim';
import { Geo } from './geo';

const RED = new THREE.Color(0xd61f1f), YEL = new THREE.Color(0xf6c21c), GRN = new THREE.Color(0x1f9d4d);
/** Korki: kolor pasów według stosunku prędkości do dozwolonej. */
export class HeatLayer {
  group = new THREE.Group();
  private list: { key: number; m: THREE.MeshBasicMaterial }[] = [];
  constructor(b: Built) {
    const mk = (g: Geo, key: number) => { const m = new THREE.MeshBasicMaterial({ color: GRN, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }); this.group.add(new THREE.Mesh(g.build(), m)); this.list.push({ key, m }); };
    for (const d of b.dirs.values()) {
      const g = new Geo();
      for (const { line: l } of [...d.lanes, ...d.outs]) for (let i = 0; i < l.n - 1; i++) {
        const [ax, az] = l.dir(i * l.ds), [bx, bz] = l.dir((i + 1) * l.ds), w = 1.25, y = 0.09;
        g.quadUp([l.x[i] + az * w, l.y[i] + y, l.z[i] - ax * w], [l.x[i] - az * w, l.y[i] + y, l.z[i] + ax * w], [l.x[i + 1] - bz * w, l.y[i + 1] + y, l.z[i + 1] + bx * w], [l.x[i + 1] + bz * w, l.y[i + 1] + y, l.z[i + 1] - bx * w]);
      }
      if (g.pos.length) mk(g, d.key);
    }
  }
  update(sim: Sim | undefined) { for (const { key, m } of this.list) { const r = sim?.flow.get(key)?.ratio ?? 1; if (r > 0.6) m.color.lerpColors(YEL, GRN, Math.min(1, (r - 0.6) / 0.25)); else m.color.lerpColors(RED, YEL, Math.max(0, (r - 0.2) / 0.4)); } }
  dispose() { this.group.children.forEach((c) => (c as THREE.Mesh).geometry.dispose()); this.list.forEach((q) => q.m.dispose()); }
}
