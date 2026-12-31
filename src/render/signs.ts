import * as THREE from 'three';
import type { Built, Conn, Dir, LaneB } from '../core/build';
import { laneOffset } from '../core/build';
import { ROADS } from '../core/catalog';
import type { Light, SignalState } from '../core/signals';
import { Geo, type V3 } from './geo';

const KINDS = ['yield', 'stop', 'prio', 'ring', '20', '30', '40', '50', '60', '70', '80', '90', '100', '110', '120', '140'];
const POLE: V3 = [0.5, 0.52, 0.54], DARK: V3 = [0.05, 0.05, 0.055];

function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  KINDS.forEach((k, i) => {
    g.save(); g.translate((i % 4) * 256 + 128, Math.floor(i / 4) * 256 + 128);
    const poly = (pts: [number, number][], col: string) => { g.fillStyle = col; g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
    const circ = (r: number, col: string) => { g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
    if (k === 'yield') { poly([[-122, -100], [122, -100], [0, 112]], '#c8102e'); poly([[-76, -72], [76, -72], [0, 60]], '#ffd400'); }
    else if (k === 'stop') { const o = (r: number): [number, number][] => Array.from({ length: 8 }, (_, j) => { const a = Math.PI / 8 + (j * Math.PI) / 4; return [r * Math.cos(a), r * Math.sin(a)]; }); poly(o(124), '#fff'); poly(o(114), '#c8102e'); g.fillStyle = '#fff'; g.font = '800 80px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 0, 6); }
    else if (k === 'prio') { poly([[0, -122], [122, 0], [0, 122], [-122, 0]], '#111'); poly([[0, -114], [114, 0], [0, 114], [-114, 0]], '#fff'); poly([[0, -76], [76, 0], [0, 76], [-76, 0]], '#ffd400'); }
    else if (k === 'ring') {
      circ(122, '#fff'); circ(114, '#0a4ea2'); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 20;
      for (let j = 0; j < 3; j++) { g.save(); g.rotate((j * 2 * Math.PI) / 3); g.beginPath(); g.arc(0, 0, 62, 0.35, 1.75, false); g.stroke(); g.beginPath(); const a = 0.35; g.translate(62 * Math.cos(a), 62 * Math.sin(a)); g.rotate(a); g.moveTo(-28, 4); g.lineTo(28, 4); g.lineTo(0, -34); g.fill(); g.restore(); }
    } else { circ(122, '#c8102e'); circ(94, '#fff'); g.fillStyle = '#111'; g.font = `800 ${k.length > 2 ? 92 : 118}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k, 0, 8); }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

let signMat: THREE.MeshStandardMaterial | undefined;
const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
const lampGeo = new THREE.CircleGeometry(0.15, 14);
const OFF = { r: new THREE.Color(0x2a0808), y: new THREE.Color(0x2a2006), g: new THREE.Color(0x06240f) }, ON = { r: new THREE.Color(0xff2a1a), y: new THREE.Color(0xffb000), g: new THREE.Color(0x19e868) };

export class SignLayer {
  group = new THREE.Group();
  private heads: { node: number; keys: string[]; last: string }[] = [];
  private lamps?: THREE.InstancedMesh;

  constructor(private b: Built) {
    signMat ??= new THREE.MeshStandardMaterial({ map: atlas(), alphaTest: 0.5, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.12 });
    signMat.emissiveMap = signMat.map;
    const poles = new Geo(), plates = new Geo(), lampM: THREE.Matrix4[] = [];
    const place = (d: Dir, back: number, side: number) => { // punkt przy krawędzi drogi, patrząc zgodnie z jazdą
      const g = b.segs.get(d.seg.id)!, s1 = d.rev ? g.cutA : g.len - g.cutB, s = Math.max(0.5, Math.min(g.len - 0.5, d.rev ? s1 + back : s1 - back)), p = g.path.at(s), sg = d.rev ? -1 : 1;
      const e = (d.rev ? g.left : g.right) + side;
      return { x: p.x - p.dz * e * sg, z: p.z + p.dx * e * sg, y: g.h(s) + 0.05, dx: p.dx * sg, dz: p.dz * sg, g };
    };
    const plate = (kind: string, p: ReturnType<typeof place>, y: number, size: number) => {
      const i = KINDS.indexOf(kind); if (i < 0) return;
      const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / 4, u1 = u0 + 0.25, v0 = v1 - 0.25;
      // tarcza zwrócona do nadjeżdżających; patrzący widzi prawą stronę świata po prawej
      const rx = -p.dz * size, rz = p.dx * size, x = p.x - p.dx * 0.07, z = p.z - p.dz * 0.07, Y = p.y + y;
      const A: V3 = [x - rx, Y - size, z - rz], B: V3 = [x + rx, Y - size, z + rz], C: V3 = [x + rx, Y + size, z + rz], D: V3 = [x - rx, Y + size, z - rz];
      plates.tri(A, B, C, [1, 1, 1], [u0, v0, u1, v0, u1, v1]); plates.tri(A, C, D, [1, 1, 1], [u0, v0, u1, v1, u0, v1]);
      poles.box(p.x - p.dx * 0.045, Y, p.z - p.dz * 0.045, 0.02, size * 1.1, size * 1.1, p.dx, p.dz, POLE);
    };
    for (const d of b.dirs.values()) {
      const nb = b.nodes.get(d.to)!, conns = nb.conns.filter((c) => c.from.dir === d), cls = ROADS[d.seg.type], walk = cls.sidewalk > 0;
      const side = walk ? 0.5 : 0.9;
      const cont = d.seg.src !== undefined && b.nodes.get(d.from)!.arms.length === 2 && b.nodes.get(d.from)!.arms.every((a) => a.seg.src === d.seg.src); // dalsza część tej samej drogi
      if (d.seg.v && !cont && !d.seg.ring && d.len > 14) { const p = place(d, Math.max(2, d.len - 10), side); poles.cyl(p.x, p.y, p.y + 2.9, p.z, 0.04, 8, POLE); plate(String(d.seg.v), p, 2.5, 0.42); }
      if (!conns.length || d.seg.ring) continue;
      if (nb.node.signals && conns[0].signal) { this.mast(d, conns, nb.node.id, place(d, -0.6, side + 0.2), poles, lampM); continue; }
      if (nb.kind !== 'cross') { if (conns[0].level === 0) { const p = place(d, 1, side); poles.cyl(p.x, p.y, p.y + 2.8, p.z, 0.04, 8, POLE); plate('yield', p, 2.45, 0.45); } continue; }
      const c = conns[0], toRing = conns.some((q) => q.to.dir.seg.ring), kind = c.stop ? 'stop' : c.level === 0 ? 'yield' : c.level === 2 ? 'prio' : '';
      if (!kind) continue;
      const p = place(d, 1, side); poles.cyl(p.x, p.y, p.y + (toRing ? 3.6 : 2.9), p.z, 0.04, 8, POLE);
      plate(kind, p, toRing ? 2.25 : 2.45, 0.45); if (toRing) plate('ring', p, 3.15, 0.42);
    }
    const add = (g: Geo, m: THREE.Material) => { if (g.pos.length) { const q = new THREE.Mesh(g.build(), m); q.castShadow = true; this.group.add(q); } };
    add(poles, metal); add(plates, signMat);
    if (lampM.length) {
      this.lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampM.length);
      lampM.forEach((m, i) => { this.lamps!.setMatrixAt(i, m); this.lamps!.setColorAt(i, OFF.r); });
      this.lamps.frustumCulled = false; this.group.add(this.lamps);
    }
    this.update(undefined);
  }

  private mast(d: Dir, conns: Conn[], node: number, p: { x: number; y: number; z: number; dx: number; dz: number }, g: Geo, out: THREE.Matrix4[]) {
    const sg = this.b.segs.get(d.seg.id)!, H = 5.9, rx = -p.dz, rz = p.dx, off = (l: LaneB) => laneOffset(d.seg, d.rev, l.idx) * (d.rev ? -1 : 1), edge = d.rev ? sg.left : sg.right;
    const far = edge + 0.9 - Math.min(...d.lanes.map(off)) + 0.5;
    g.cyl(p.x, p.y, p.y + H + 0.3, p.z, 0.11, 10, POLE);
    g.box(p.x - (rx * far) / 2, p.y + H, p.z - (rz * far) / 2, 0.12, 0.12, far, p.dx, p.dz, POLE);
    const head = (x: number, y: number, z: number, keys: string[]) => {
      g.box(x, y, z, 0.24, 1.15, 0.42, p.dx, p.dz, DARK);
      this.heads.push({ node, keys, last: '' });
      for (let i = 0; i < 3; i++) {
        const cy = y + 0.36 - i * 0.36, m = new THREE.Matrix4(), X = new THREE.Vector3(rx, 0, rz), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(-p.dx, 0, -p.dz);
        m.makeBasis(X, Y, Z); m.setPosition(x - p.dx * 0.135, cy, z - p.dz * 0.135); out.push(m);
      }
    };
    for (const l of d.lanes) {
      const t = edge + 0.9 - off(l), keys = [...new Set(conns.filter((c) => c.from === l).map((c) => c.key))];
      if (keys.length) head(p.x - rx * t, p.y + H - 0.55, p.z - rz * t, keys);
    }
    head(p.x - p.dx * 0.25, p.y + 2.7, p.z - p.dz * 0.25, [...new Set(conns.map((c) => c.key))]);
  }

  update(signals: Map<number, SignalState> | undefined) {
    if (!this.lamps) return;
    let dirty = false;
    this.heads.forEach((h, i) => {
      const st = signals?.get(h.node), ls = st ? h.keys.map((k) => st.light(k)) : ['r'];
      const l: Light = ls.includes('g') ? 'g' : ls.includes('y') ? 'y' : 'r';
      if (l === h.last) return;
      h.last = l; dirty = true;
      (['r', 'y', 'g'] as const).forEach((c, k) => this.lamps!.setColorAt(i * 3 + k, l === c ? ON[c] : OFF[c]));
    });
    if (dirty) this.lamps.instanceColor!.needsUpdate = true;
  }

  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry !== lampGeo) m.geometry.dispose(); }); this.lamps?.dispose(); }
}
