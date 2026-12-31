import * as THREE from 'three';
import type { Prop } from '../core/types';
import { MATS, type Model } from './models';

export interface PropDef { kind: string; name: string; group: 'Zieleń' | 'Budynki' | 'Infrastruktura'; /** promień zajmowanego miejsca */ r: number; colors: number[]; mat: 'leaf' | 'wall'; line?: boolean }
const GREEN = [0x5f8a3a, 0x55803a, 0x6b9440, 0x4d7a35];
const WALLS = [0xe6dabb, 0xdfe2dc, 0xe3c39a, 0xcfd8d6, 0xe8d0c0, 0xd8cfa8];
export const PROPS: PropDef[] = [
  { kind: 'drzewo1', name: 'Lipa', group: 'Zieleń', r: 2, colors: GREEN, mat: 'leaf' },
  { kind: 'drzewo2', name: 'Klon', group: 'Zieleń', r: 1.8, colors: [0x4d7a35, 0x5b8b3c, 0x7a9a3c, 0xb3782e], mat: 'leaf' },
  { kind: 'brzoza', name: 'Brzoza', group: 'Zieleń', r: 1.4, colors: [0x8aa844, 0x7c9d3f, 0x9ab552], mat: 'leaf' },
  { kind: 'swierk', name: 'Świerk', group: 'Zieleń', r: 1.8, colors: [0x2f5d3a, 0x35663f, 0x2a5236], mat: 'leaf' },
  { kind: 'krzew', name: 'Krzew', group: 'Zieleń', r: 0.9, colors: [0x6b8f3f, 0x5a7f39], mat: 'leaf' },
  { kind: 'dom', name: 'Dom', group: 'Budynki', r: 7, colors: WALLS, mat: 'wall' },
  { kind: 'kamienica', name: 'Kamienica', group: 'Budynki', r: 9, colors: [0xd9a066, 0xc98a6a, 0xd8c79a, 0xb9c4b0, 0xc9b0b8], mat: 'wall' },
  { kind: 'blok5', name: 'Blok', group: 'Budynki', r: 17, colors: WALLS, mat: 'wall' },
  { kind: 'wiezowiec', name: 'Wieżowiec', group: 'Budynki', r: 12, colors: WALLS, mat: 'wall' },
  { kind: 'biurowiec', name: 'Biurowiec', group: 'Budynki', r: 14, colors: [0xffffff], mat: 'wall' },
  { kind: 'market', name: 'Market', group: 'Budynki', r: 22, colors: [0xffffff], mat: 'wall' },
  { kind: 'hala', name: 'Hala', group: 'Budynki', r: 24, colors: [0xb8c0c4, 0xc9c4b8, 0xa8b4bc], mat: 'wall' },
  { kind: 'stacja', name: 'Stacja paliw', group: 'Budynki', r: 12, colors: [0xffffff], mat: 'wall' },
  { kind: 'kosciol', name: 'Kościół', group: 'Budynki', r: 13, colors: [0xe9dcc0, 0xb5654a], mat: 'wall' },
  { kind: 'latarnia', name: 'Latarnia', group: 'Infrastruktura', r: 0.4, colors: [0xffffff], mat: 'wall', line: true },
  { kind: 'ekran', name: 'Ekran akustyczny', group: 'Infrastruktura', r: 0.3, colors: [0xffffff], mat: 'wall', line: true },
  { kind: 'przystanek', name: 'Przystanek', group: 'Infrastruktura', r: 2, colors: [0xffffff], mat: 'wall' },
  { kind: 'billboard', name: 'Billboard', group: 'Infrastruktura', r: 2, colors: [0xffffff], mat: 'wall' },
  { kind: 'lawka', name: 'Ławka', group: 'Infrastruktura', r: 0.8, colors: [0xffffff], mat: 'wall' },
  { kind: 'wiatrak', name: 'Wiatrak', group: 'Infrastruktura', r: 3, colors: [0xffffff], mat: 'wall' },
];
export const propDef = (k: string) => PROPS.find((p) => p.kind === k);

export class PropLayer {
  group = new THREE.Group();
  constructor(private models: Map<string, Model>) {}

  set(props: Iterable<Prop>, target = this.group) {
    for (const c of [...target.children]) { target.remove(c); (c as THREE.InstancedMesh).dispose(); }
    const by = new Map<string, Prop[]>();
    for (const p of props) if (this.models.has(p.kind)) { const a = by.get(p.kind); if (a) a.push(p); else by.set(p.kind, [p]); }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    for (const [kind, list] of by) {
      const mod = this.models.get(kind)!, def = propDef(kind)!, green = def.group === 'Zieleń';
      for (const [geo, mat, tint] of [[mod.tint, MATS[def.mat], true], [mod.glass, MATS.glass, false], [mod.body, MATS.body, false]] as const) {
        if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, mat, list.length); im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
        list.forEach((p, i) => {
          const k = green ? 0.8 + ((p.k * 37) % 50) / 100 : 1;
          m.compose(v.set(p.x, (p.h ?? 0) + 0.02, p.z), q.setFromAxisAngle(up, -p.rot), s.set(k, k * (green ? 0.92 + ((p.k * 13) % 20) / 100 : 1), k)); im.setMatrixAt(i, m);
          if (tint) im.setColorAt(i, c.set(def.colors[p.k % def.colors.length]));
        });
        target.add(im);
      }
    }
  }
}
