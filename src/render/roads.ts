import * as THREE from 'three';
import type { Arm, Built, NodeB, SegGeom } from '../core/build';
import { laneOffset } from '../core/build';
import { BRIDGE_H, ROADS } from '../core/catalog';
import { normAngle } from '../core/curve';
import { L, R, S } from '../core/types';
import { Geo, noiseTexture, type V3 } from './geo';

interface Frame { s: number; x: number; z: number; h: number; dx: number; dz: number }
interface Sample { seg: number; x: number; z: number; h: number; dx: number; dz: number; l: number; r: number }

const WHITE: V3 = [0.92, 0.92, 0.9], CONC: V3 = [0.62, 0.61, 0.58], DECK: V3 = [0.68, 0.67, 0.64], WALK: V3 = [0.6, 0.58, 0.55], CURB: V3 = [0.72, 0.71, 0.68], STEEL: V3 = [0.62, 0.65, 0.68], GRASS: V3 = [1, 1, 1];
const Y0 = 0.05; // jezdnia leży tuż nad trawą

export class RoadMaterials {
  asphalt = new THREE.MeshStandardMaterial({ map: noiseTexture(512, [84, 84, 85], 24, 60, 7), vertexColors: true, roughness: 0.93 });
  concrete = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  marks = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  grass = new THREE.MeshStandardMaterial({ map: noiseTexture(512, [116, 142, 78], 30, 120, 3), roughness: 1, vertexColors: true });
  steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 });
}

export class RoadBuilder {
  private asphalt = new Geo(1 / 9); private conc = new Geo(); private marks = new Geo(); private grass = new Geo(1 / 14); private steel = new Geo();
  private grid = new Map<string, Sample[]>();

  constructor(private b: Built, private extend: { x: number; z: number; dx: number; dz: number; seg: number }[] = []) {}

  build(m: RoadMaterials): THREE.Group {
    for (const g of this.b.segs.values()) this.index(g);
    for (const g of this.b.segs.values()) this.segment(g);
    for (const n of this.b.nodes.values()) this.node(n);
    for (const e of this.extend) this.extension(e);
    const grp = new THREE.Group();
    const add = (g: Geo, mat: THREE.Material, cast: boolean, name: string) => {
      if (!g.pos.length) return;
      const mesh = new THREE.Mesh(g.build(), mat); mesh.castShadow = cast; mesh.receiveShadow = true; mesh.name = name; grp.add(mesh);
    };
    add(this.asphalt, m.asphalt, true, 'asphalt'); add(this.conc, m.concrete, true, 'concrete'); add(this.marks, m.marks, false, 'marks'); add(this.grass, m.grass, false, 'grass'); add(this.steel, m.steel, true, 'steel');
    return grp;
  }

  // ---- indeks przestrzenny jezdni ----
  private index(g: SegGeom) {
    const n = Math.ceil(g.len / 3);
    for (let i = 0; i <= n; i++) {
      const s = (g.len * i) / n, p = g.path.at(s), k = `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`;
      const q: Sample = { seg: g.seg.id, x: p.x, z: p.z, h: g.h(s), dx: p.dx, dz: p.dz, l: g.left + g.cls.sidewalk - (g.shift?.(s) ?? 0), r: g.right + g.cls.sidewalk + (g.shift?.(s) ?? 0) };
      const a = this.grid.get(k); if (a) a.push(q); else this.grid.set(k, [q]);
    }
  }

  /** Czy punkt leży na jezdni innego odcinka; test(h) wybiera poziom. */
  private onRoad(x: number, z: number, skip: number | Set<number>, margin: number, test: (h: number) => boolean): boolean {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
      if (typeof skip === 'number' ? q.seg === skip : skip.has(q.seg)) continue;
      const ax = x - q.x, az = z - q.z, al = ax * q.dx + az * q.dz;
      if (Math.abs(al) > 1.8) continue;
      const la = -ax * q.dz + az * q.dx;
      if (la < q.r + margin && la > -q.l - margin && test(q.h)) return true;
    }
    return false;
  }

  frames(g: SegGeom, s0: number, s1: number, step = 3): Frame[] {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), out: Frame[] = [];
    for (let i = 0; i <= n; i++) { const s = s0 + ((s1 - s0) * i) / n, p = g.path.at(s); out.push({ s, x: p.x, z: p.z, h: g.h(s) + Y0, dx: p.dx, dz: p.dz }); }
    return out;
  }
  private sh = (_s: number) => 0;
  private pt(f: Frame, lat: number, dy = 0): V3 { return [f.x - f.dz * lat, f.h + dy, f.z + f.dx * lat]; }

  private ribbon(geo: Geo, fr: Frame[], a: number | ((s: number) => number), b: number | ((s: number) => number), dy: number, col: V3) {
    const A = typeof a === 'number' ? () => a : a, B = typeof b === 'number' ? () => b : b;
    for (let i = 0; i < fr.length - 1; i++) {
      const p = fr[i], q = fr[i + 1];
      geo.quadUp(this.pt(p, A(p.s), dy), this.pt(p, B(p.s), dy), this.pt(q, B(q.s), dy), this.pt(q, A(q.s), dy), col);
    }
  }

  private segment(g: SegGeom) {
    const { seg, cls } = g, two = seg.r.length > 0, fr = this.frames(g, g.cutA, g.len - g.cutB);
    const sh = (this.sh = g.shift ?? (() => 0));
    this.ribbon(this.asphalt, fr, (s) => -g.left + sh(s), (s) => g.right + sh(s), 0, [1, 1, 1]);
    const flowA = this.b.nodes.get(seg.a)!.kind === 'flow', flowB = this.b.nodes.get(seg.b)!.kind === 'flow';
    // przedłużenie tej samej drogi za węzłem nie jest przeszkodą dla krawędzi
    const skip = new Set([seg.id]);
    for (const id of [seg.a, seg.b]) { const nb = this.b.nodes.get(id)!; if (nb.kind === 'flow' && (nb.arms.length === 2 || nb.main?.some((a) => a.seg.id === seg.id))) for (const a of nb.main ?? nb.arms) skip.add(a.seg.id); }
    const clear = (f: Frame, lat: number) => {
      if (!(flowA && f.s < g.cutA + 90) && !(flowB && f.s > g.len - g.cutB - 90)) return true;
      const p = this.pt(f, lat);
      return !this.onRoad(p[0], p[2], skip, -0.35, (h) => Math.abs(h + Y0 - f.h) < 0.8);
    };
    // chodniki i krawężniki
    if (cls.sidewalk) for (const [e, sg] of [[g.right, 1], [-g.left, -1]] as const) {
      for (let i = 0; i < fr.length - 1; i++) {
        const p = fr[i], q = fr[i + 1];
        const a = e + sh(p.s), b = e + sh(q.s);
        if (!clear(p, a) || !clear(q, b)) continue;
        this.walk(this.pt(p, a), this.pt(q, b), this.pt(p, a + sg * cls.sidewalk), this.pt(q, b + sg * cls.sidewalk));
      }
    }
    // pas rozdziału
    if (two && cls.median) {
      const m = cls.median / 2 - 0.15;
      if (cls.barrier) {
        this.ribbon(this.grass, fr, -m + 0.5, m - 0.5, 0.05, [0.9, 0.9, 0.86]);
        for (const e of [-m + 0.5, m - 0.5]) this.rail(fr, e, e > 0 ? 1 : -1, () => true);
      } else {
        this.ribbon(this.grass, fr, -m, m, 0.16, GRASS);
        for (const e of [-m, m]) for (let i = 0; i < fr.length - 1; i++) {
          const o = Math.sign(e) * 0.15;
          this.conc.quadUp(this.pt(fr[i], e - o, 0.17), this.pt(fr[i], e + o, 0.17), this.pt(fr[i + 1], e + o, 0.17), this.pt(fr[i + 1], e - o, 0.17), CURB);
          this.wall(this.pt(fr[i], e + o, 0.17), this.pt(fr[i + 1], e + o, 0.17), 0.17, CURB);
        }
        for (const f of [fr[0], fr[fr.length - 1]]) this.wall(this.pt(f, -m, 0.17), this.pt(f, m, 0.17), 0.17, CURB);
      }
    }
    this.markings(g, fr, clear);
    // skarpy, przyczółki, balustrady
    for (const sg of [1, -1]) {
      const e = sg > 0 ? g.right + cls.sidewalk : -g.left - cls.sidewalk;
      const pts = fr.map((f) => ({ p: this.pt(f, e + sh(f.s)), nx: -f.dz * sg, nz: f.dx * sg, ok: clear(f, e + sh(f.s) - sg * 0.3) }));
      this.edge(pts, seg.id, cls.sidewalk > 0);
    }
    this.under(fr, -g.left - cls.sidewalk, g.right + cls.sidewalk);
    this.pillars(g);
    this.sh = () => 0;
  }

  private walk(a: V3, b: V3, c: V3, d: V3) {
    const up = (p: V3, y = 0.14): V3 => [p[0], p[1] + y, p[2]];
    this.conc.quadUp(up(a), up(b), up(d), up(c), WALK);
    this.wall(up(a), up(b), 0.14, CURB);
  }
  /** Pionowa ściana widoczna z obu stron. */
  private wall(a: V3, b: V3, h: number, col: V3, geo = this.conc) {
    const c: V3 = [b[0], b[1] - h, b[2]], d: V3 = [a[0], a[1] - h, a[2]];
    geo.quad(a, b, c, d, col); geo.quad(b, a, d, c, col);
  }

  private rail(fr: Frame[], lat: number, sg: number, ok: (f: Frame) => boolean) {
    for (let i = 0; i < fr.length - 1; i++) {
      if (!ok(fr[i]) || !ok(fr[i + 1])) continue;
      const a = this.pt(fr[i], lat, 0.78), b = this.pt(fr[i + 1], lat, 0.78);
      this.wall(a, b, 0.32, STEEL, this.steel);
      this.steel.box(a[0], a[1] - 0.4, a[2], 0.1, 0.8, 0.12, fr[i].dx, fr[i].dz, STEEL);
    }
    void sg;
  }

  /** Krawędź korony drogi: na dole skarpa, wyżej estakada z balustradą. */
  private edge(pts: { p: V3; nx: number; nz: number; ok: boolean }[], seg: number, walk: boolean) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (!a.ok || !b.ok) continue;
      const ha = a.p[1] - Y0, hb = b.p[1] - Y0, h = (ha + hb) / 2, l = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) || 1, dx = (b.p[0] - a.p[0]) / l, dz = (b.p[2] - a.p[2]) / l;
      const y = walk ? 0.14 : 0;
      const A: V3 = [a.p[0], a.p[1] + y, a.p[2]], B: V3 = [b.p[0], b.p[1] + y, b.p[2]];
      if (h > BRIDGE_H) {
        const o = 0.32, Ao: V3 = [A[0] + a.nx * o, A[1], A[2] + a.nz * o], Bo: V3 = [B[0] + b.nx * o, B[1], B[2] + b.nz * o];
        const up = (p: V3, d: number): V3 => [p[0], p[1] + d, p[2]];
        this.wall(up(Ao, 0.5), up(Bo, 0.5), 1.6, DECK); this.wall(up(A, 0.5), up(B, 0.5), 0.5, DECK);
        this.conc.quadUp(up(A, 0.5), up(B, 0.5), up(Bo, 0.5), up(Ao, 0.5), DECK);
        const mx = (A[0] + Ao[0]) / 2, mz = (A[2] + Ao[2]) / 2;
        this.steel.box((mx + (B[0] + Bo[0]) / 2) / 2, (A[1] + B[1]) / 2 + 1.05, (mz + (B[2] + Bo[2]) / 2) / 2, l, 0.08, 0.08, dx, dz, STEEL);
        this.steel.box(mx, A[1] + 0.78, mz, 0.07, 0.56, 0.07, dx, dz, STEEL);
      } else {
        const run = Math.max(0.3, h * 1.6), f = (q: typeof a, hh: number): V3 => [q.p[0] + q.nx * Math.max(0.3, hh * 1.6), -0.02, q.p[2] + q.nz * Math.max(0.3, hh * 1.6)];
        const fa = f(a, ha), fb = f(b, hb);
        const hit = h > 0.4 && (this.onRoad(fa[0], fa[2], seg, 0.5, (q) => q < h - 0.5) || this.onRoad((fa[0] + a.p[0]) / 2, (fa[2] + a.p[2]) / 2, seg, 0.5, (q) => q < h - 0.5));
        if (hit) { this.wall(A, B, h + 0.2, CONC); this.conc.box((A[0] + B[0]) / 2, h + Y0 + 0.1, (A[2] + B[2]) / 2, l, 0.3, 0.3, dx, dz, CONC); }
        else this.grass.quadUp(A, B, fb, fa, GRASS);
        if (h > 1.3) {
          const p: V3 = [A[0] - a.nx * 0.15, A[1] + 0.78, A[2] - a.nz * 0.15], q: V3 = [B[0] - b.nx * 0.15, B[1] + 0.78, B[2] - b.nz * 0.15];
          this.wall(p, q, 0.32, STEEL, this.steel); this.steel.box(p[0], p[1] - 0.4, p[2], 0.1, 0.8, 0.12, dx, dz, STEEL);
        }
        void run;
      }
    }
  }

  private under(fr: Frame[], a: number, b: number) {
    for (let i = 0; i < fr.length - 1; i++) {
      const p = fr[i], q = fr[i + 1], hp = (p.h + q.h) / 2 - Y0;
      const hi = hp > BRIDGE_H;
      if (hi) { // spód płyty i dźwigary
        const u = this.sh(p.s), v = this.sh(q.s), A = this.pt(p, a + u, -1.1), B = this.pt(p, b + u, -1.1), C = this.pt(q, b + v, -1.1), D = this.pt(q, a + v, -1.1);
        this.conc.quad(A, B, C, D, [0.5, 0.5, 0.48]); this.conc.quad(D, C, B, A, [0.5, 0.5, 0.48]);
      }
      const nx = fr[i + 2];
      if (nx && hi !== (q.h + nx.h) / 2 - Y0 > BRIDGE_H) { // przyczółek
        const A = this.pt(q, a), B = this.pt(q, b);
        this.wall(A, B, q.h, CONC);
      }
    }
  }

  private pillars(g: SegGeom) {
    const w = g.left + g.right + 2 * g.cls.sidewalk, mid = (g.right - g.left) / 2;
    const n = Math.max(1, Math.round(g.len / 26));
    for (let i = 0; i < n; i++) {
      for (const d of [0, 5, -5, 9, -9]) {
        const s = ((i + 0.5) / n) * g.len + d;
        if (s < 1 || s > g.len - 1) continue;
        const h = g.h(s);
        if (h < BRIDGE_H + 0.6) break;
        const p = g.path.at(s), top = h - 1.05, cols = w > 13 ? [-w * 0.28, w * 0.28] : [0];
        const at = (o: number): [number, number] => [p.x - p.dz * (mid + o), p.z + p.dx * (mid + o)];
        if (cols.some((o) => { const [x, z] = at(o); return this.onRoad(x, z, g.seg.id, 1.3, (q) => q < h - 3); })) continue;
        for (const o of cols) { const [x, z] = at(o); this.conc.cyl(x, 0, top - 0.8, z, 0.75, 14, CONC); this.conc.box(x, 0.2, z, 2.4, 0.4, 2.4, p.dx, p.dz, CONC); }
        const [cx, cz] = at(0);
        this.conc.box(cx, top - 0.45, cz, 1.5, 0.95, w * 0.82, p.dx, p.dz, CONC);
        break;
      }
    }
  }

  // ---- oznakowanie poziome ----
  private line(g: SegGeom, s0: number, s1: number, lat: number, w: number, ok: (f: Frame, lat: number) => boolean, dash?: [number, number]) {
    const put = (a: number, b: number) => {
      const fr = this.frames(g, a, b, dash ? 2 : 3);
      for (let i = 0; i < fr.length - 1; i++) if (ok(fr[i], lat) && ok(fr[i + 1], lat)) this.ribbon(this.marks, [fr[i], fr[i + 1]], (s) => lat - w / 2 + this.sh(s), (s) => lat + w / 2 + this.sh(s), 0.012, WHITE);
    };
    if (s1 - s0 < 0.5) return;
    if (!dash) return put(s0, s1);
    for (let s = s0 + dash[1] / 2; s < s1; s += dash[0] + dash[1]) put(s, Math.min(s + dash[0], s1));
  }

  private markings(g: SegGeom, _fr: Frame[], clear: (f: Frame, lat: number) => boolean) {
    const { seg, cls } = g, two = seg.r.length > 0, s0 = g.cutA, s1 = g.len - g.cutB, fast = cls.v >= 80;
    const all = () => true, w = fast ? 0.16 : 0.12, dash: [number, number] = fast ? [4, 8] : [3, 4.5];
    const solid = (end: 0 | 1) => { const n = this.b.nodes.get(end ? seg.b : seg.a)!; return n.kind === 'cross' && !seg.ring ? Math.min(22, (s1 - s0) * 0.35) : 0; };
    const kA = solid(0), kB = solid(1);
    for (const rev of [false, true]) {
      const n = rev ? seg.r.length : seg.f.length;
      for (let i = 1; i < n; i++) {
        const lat = (laneOffset(seg, rev, i - 1) + laneOffset(seg, rev, i)) / 2;
        if (this.b.dirs.get(seg.id * 2)?.fixed) { // separator ronda turbinowego
          for (const o of [-0.24, 0.24]) this.line(g, s0, s1, lat + o, 0.1, all);
          for (let k = 0; k < _fr.length - 1; k++) { const p = _fr[k], q = _fr[k + 1], a = lat + this.sh(p.s), b = lat + this.sh(q.s); this.conc.quadUp(this.pt(p, a - 0.13, 0.1), this.pt(p, a + 0.13, 0.1), this.pt(q, b + 0.13, 0.1), this.pt(q, b - 0.13, 0.1), [0.86, 0.85, 0.8]); for (const e of [-0.13, 0.13]) this.wall(this.pt(p, a + e, 0.1), this.pt(q, b + e, 0.1), 0.1, CURB); }
          continue;
        }
        if (i === n - ((rev ? seg.auxR : seg.auxF) ?? 0)) { this.line(g, s0, s1, lat, 0.26, all, [2, 2]); continue; } // szeroka linia przy pasie włączania i wyłączania
        // linia ciągła przy dojeździe do skrzyżowania
        const a = rev ? s0 + kA : s0, b = rev ? s1 : s1 - kB;
        this.line(g, a, b, lat, w, all, dash);
        if (rev ? kA : kB) this.line(g, rev ? s0 : b, rev ? a : s1, lat, w, all);
      }
    }
    if (two && !cls.median) {
      if (seg.f.length + seg.r.length > 2) for (const o of [-0.13, 0.13]) this.line(g, s0, s1, o, 0.12, all);
      else { this.line(g, s0 + kA, s1 - kB, 0, 0.12, all, [3, 5]); if (kA) this.line(g, s0, s0 + kA, 0, 0.12, all); if (kB) this.line(g, s1 - kB, s1, 0, 0.12, all); }
    } else if (two) for (const o of [-cls.median / 2 - 0.02, cls.median / 2 + 0.02]) this.line(g, s0, s1, o + Math.sign(o) * 0.06, w, all);
    if (cls.shoulder > 0.6) for (const e of [g.right - cls.shoulder, -g.left + cls.shoulder]) this.line(g, s0, s1, e, fast ? 0.22 : 0.16, clear);
    // strzałki, linie zatrzymania i ustąp
    for (const rev of [false, true]) {
      const dir = this.b.dirs.get(seg.id * 2 + (rev ? 1 : 0));
      if (!dir) continue;
      const nb = this.b.nodes.get(dir.to)!, conns = nb.conns.filter((c) => c.from.dir === dir);
      if (!conns.length) continue;
      const sEnd = rev ? s0 : s1, back = (d: number) => (rev ? sEnd + d : sEnd - d), len = s1 - s0;
      const first = conns[0], lats = dir.lanes.map((l) => laneOffset(seg, rev, l.idx)), lo = Math.min(...lats) - cls.laneW / 2 + 0.2, hi = Math.max(...lats) + cls.laneW / 2 - 0.2;
      if (nb.kind === 'cross' && !seg.ring) {
        if (first.signal || first.stop) { const f = this.frames(g, Math.min(back(0.1), back(0.55)), Math.max(back(0.1), back(0.55)), 2); this.ribbon(this.marks, f, lo, hi, 0.013, WHITE); }
        else if (first.level === 0) for (let q = lo + 0.3; q < hi; q += 0.85) this.poly(g, back(0.1), rev, q, [[0, -0.28], [0, 0.28], [-0.6, 0]]);
      }
      const need = dir.lanes.length > 1 || dir.lanes.some((l) => l.mask);
      const multi = new Set(conns.map((c) => c.turn)).size > 1 || (dir.lanes.length > 1 && dir.lanes.some((l) => l.guide));
      for (const l of dir.lanes) if (l.conns[0]?.drop) for (const d of [4, 34, 64]) if (d < len - 20) this.leave(g, back(d), rev, laneOffset(seg, rev, l.idx));
      if (need && multi && len > 12) for (const l of dir.lanes) for (const d of len > 60 ? [7, 34] : [Math.min(7, len / 2)]) this.arrow(g, back(d), rev, laneOffset(seg, rev, l.idx), l.guide || l.turns);
    }
  }

  /** Wielokąt w układzie pasa: [wzdłuż jazdy, w prawo]. */
  private poly(g: SegGeom, s: number, rev: boolean, lat: number, pts: [number, number][]) {
    const p = g.path.at(s), h = g.h(s) + Y0 + 0.013, sg = rev ? -1 : 1, dx = p.dx * sg, dz = p.dz * sg;
    lat += this.sh(s);
    const base: [number, number] = [p.x - p.dz * lat, p.z + p.dx * lat];
    const q = pts.map(([a, b]): V3 => [base[0] + dx * a - dz * b, h, base[1] + dz * a + dx * b]);
    for (let i = 1; i < q.length - 1; i++) this.marks.up(q[0], q[i], q[i + 1], WHITE);
  }

  /** Strzałka naprowadzająca: pas się kończy, zjedź w lewo. */
  private leave(g: SegGeom, s: number, rev: boolean, lat: number) {
    this.poly(g, s, rev, lat, [[-3, 0.6], [-2.9, 0.78], [1.3, -0.22], [1.2, -0.42]]);
    this.poly(g, s, rev, lat, [[1.65, 0.25], [0.9, -0.95], [3, -0.95]]);
  }

  private arrow(g: SegGeom, s: number, rev: boolean, lat: number, mask: number) {
    const st = 0.1;
    this.poly(g, s, rev, lat, [[-2, -st], [-2, st], [mask & S ? 1.1 : 0.4, st], [mask & S ? 1.1 : 0.4, -st]]);
    if (mask & S) this.poly(g, s, rev, lat, [[1.05, -0.42], [1.05, 0.42], [2.4, 0]]);
    for (const [bit, k] of [[L, -1], [R, 1]] as const) if (mask & bit) {
      this.poly(g, s, rev, lat, [[-0.35, 0], [0.25, 0], [0.75, k * 0.45], [0.45, k * 0.62]]);
      this.poly(g, s, rev, lat, [[1.05, k * 0.2], [0.05, k * 0.75], [1.15, k * 1.12]]);
    }
  }

  // ---- węzły ----
  private armEnd(a: Arm): { l: V3; r: V3; f: Frame; ol: V3; or: V3; wl: number; wr: number } {
    const g = this.b.segs.get(a.seg.id)!, s = a.end ? g.len - g.cutB : g.cutA, p = g.path.at(s), sg = a.end ? -1 : 1;
    const f: Frame = { s, x: p.x, z: p.z, h: g.h(s) + Y0, dx: p.dx * sg, dz: p.dz * sg }; // patrząc na zewnątrz
    const wr = a.wr, wl = a.wl, sw = g.cls.sidewalk;
    return { f, r: this.pt(f, wr), l: this.pt(f, -wl), or: this.pt(f, wr + sw), ol: this.pt(f, -wl - sw), wl, wr };
  }

  private node(nb: NodeB) {
    const n = nb.arms.length;
    if (n < 2) return;
    if (nb.kind === 'flow') return this.flowNode(nb);
    const E = nb.arms.map((a) => this.armEnd(a)), y = nb.node.h + Y0;
    const c: V3 = [E.reduce((s, e) => s + e.f.x, 0) / n, y, E.reduce((s, e) => s + e.f.z, 0) / n];
    for (let i = 0; i < n; i++) {
      const a = E[i], b = E[(i + 1) % n], A = nb.arms[i], B = nb.arms[(i + 1) % n];
      this.asphalt.up(c, a.l, a.r, [1, 1, 1]);
      const cur = A.seg.ring && A.seg.ring === B.seg.ring ? this.blend(a.r, a.f, b.l, b.f) : this.corner(a.r, a.f, b.l, b.f);
      for (let k = 0; k < cur.length - 1; k++) this.asphalt.up(c, cur[k], cur[k + 1], [1, 1, 1]);
      const swA = ROADS[A.seg.type].sidewalk, swB = ROADS[B.seg.type].sidewalk, ang = normAngle(B.ang - A.ang);
      const pts = cur.map((p, k) => {
        const q = cur[Math.min(k + 1, cur.length - 1)], o = cur[Math.max(k - 1, 0)], dx = q[0] - o[0], dz = q[2] - o[2], l = Math.hypot(dx, dz) || 1;
        // na zewnątrz skrzyżowania: od środka
        let nx = -dz / l, nz = dx / l;
        if ((p[0] - c[0]) * nx + (p[2] - c[2]) * nz < 0) { nx = -nx; nz = -nz; }
        return { p, nx, nz, ok: true };
      });
      const sw = swA && swB ? Math.min(swA, swB) : 0;
      if (sw) {
        const out = pts.map((q): V3 => [q.p[0] + q.nx * sw, q.p[1], q.p[2] + q.nz * sw]);
        out[0] = a.or; out[out.length - 1] = b.ol;
        for (let k = 0; k < pts.length - 1; k++) this.walk(pts[k].p, pts[k + 1].p, out[k], out[k + 1]);
        this.edge(pts.map((q, k) => ({ ...q, p: out[k] })), -1, true);
      } else this.edge(pts, -1, false);
      void ang;
      if (nb.node.h > BRIDGE_H) { const lo = (p: V3): V3 => [p[0], p[1] - 1.1, p[2]]; for (const t of [[c, a.l, a.r], ...cur.slice(1).map((q, k) => [c, cur[k], q])] as V3[][]) { const [p, q, r] = t.map(lo); this.conc.tri(p, q, r, DECK); this.conc.tri(p, r, q, DECK); } }
    }
    if (nb.node.h > BRIDGE_H + 0.6 && !this.onRoad(nb.node.x, nb.node.z, -1, 1, (q) => q < nb.node.h - 3)) this.conc.cyl(nb.node.x, 0, nb.node.h - 1, nb.node.z, 1.1, 16, CONC);
  }

  /** Łagodna krawędź wyspy ronda, także przy skoku o szerokość pasa w rondzie turbinowym. */
  private blend(p: V3, pf: Frame, q: V3, qf: Frame): V3[] {
    const k = Math.hypot(q[0] - p[0], q[2] - p[2]) / 3, n = 8, out: V3[] = [];
    for (let i = 0; i <= n; i++) { const t = i / n, m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t; out.push([a * p[0] + b * (p[0] - pf.dx * k) + c * (q[0] - qf.dx * k) + d * q[0], p[1] + (q[1] - p[1]) * t, a * p[2] + b * (p[2] - pf.dz * k) + c * (q[2] - qf.dz * k) + d * q[2]]); }
    return out;
  }
  private corner(p: V3, pf: Frame, q: V3, qf: Frame): V3[] {
    // przecięcie krawędzi przedłużonych do środka
    const dx = q[0] - p[0], dz = q[2] - p[2], d1x = -pf.dx, d1z = -pf.dz, d2x = -qf.dx, d2z = -qf.dz;
    const den = d1x * d2z - d1z * d2x, dist = Math.hypot(dx, dz);
    let cx = (p[0] + q[0]) / 2, cz = (p[2] + q[2]) / 2;
    if (Math.abs(den) > 0.05) { const t = (dx * d2z - dz * d2x) / den, u = (dx * d1z - dz * d1x) / den; if (t > 0 && u > 0 && t < dist * 2) { cx = p[0] + d1x * t; cz = p[2] + d1z * t; } }
    const n = Math.max(2, Math.min(12, Math.ceil(dist / 1.5))), out: V3[] = [];
    for (let i = 0; i <= n; i++) { const t = i / n, m = 1 - t; out.push([m * m * p[0] + 2 * m * t * cx + t * t * q[0], p[1] + (q[1] - p[1]) * t, m * m * p[2] + 2 * m * t * cz + t * t * q[2]]); }
    return out;
  }

  /** Przejście bez skrzyżowania: pas asfaltu między przekrojami, także do łącznic. */
  private flowNode(nb: NodeB) {
    const [p, q] = nb.main!, P = this.armEnd(p), Q = this.armEnd(q), ids = new Set(nb.arms.map((a) => a.seg.id));
    const link = (A: typeof P, B: typeof P, a: Arm, b: Arm, main: boolean) => {
      const prof: { c: Frame; wl: number; wr: number }[] = [];
      const dd = Math.hypot(B.f.x - A.f.x, B.f.z - A.f.z), k = dd / 3, m = Math.max(5, Math.ceil(dd / 4));
      for (let i = 0; i <= m; i++) {
        const t = i / m, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
        const x = b0 * A.f.x + b1 * (A.f.x - A.f.dx * k) + b2 * (B.f.x - B.f.dx * k) + b3 * B.f.x, z = b0 * A.f.z + b1 * (A.f.z - A.f.dz * k) + b2 * (B.f.z - B.f.dz * k) + b3 * B.f.z;
        let dx = u * -A.f.dx + t * B.f.dx, dz = u * -A.f.dz + t * B.f.dz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        prof.push({ c: { s: 0, x, z, h: A.f.h + (B.f.h - A.f.h) * t, dx, dz }, wr: A.wl * u + B.wr * t, wl: A.wr * u + B.wl * t });
      }
      for (let i = 0; i < m; i++) { const s = prof[i], e = prof[i + 1]; this.asphalt.quadUp(this.pt(s.c, -s.wl), this.pt(s.c, s.wr), this.pt(e.c, e.wr), this.pt(e.c, -e.wl), [1, 1, 1]); }
      const swA = ROADS[a.seg.type].sidewalk, swB = ROADS[b.seg.type].sidewalk, clear = (v: V3) => !this.onRoadExcept(v, ids, nb, a, b);
      if (main) for (const sg of [1, -1]) {
        const e = prof.map((r) => ({ p: this.pt(r.c, sg > 0 ? r.wr : -r.wl), nx: -r.c.dz * sg, nz: r.c.dx * sg, ok: true }));
        e.forEach((r) => { r.ok = clear([r.p[0] + r.nx * -0.4, r.p[1], r.p[2] + r.nz * -0.4]); });
        if (swA && swB) { const o = e.map((r): V3 => [r.p[0] + r.nx * swA, r.p[1], r.p[2] + r.nz * swA]); for (let i = 0; i < m; i++) if (e[i].ok && e[i + 1].ok) this.walk(e[i].p, e[i + 1].p, o[i], o[i + 1]); this.edge(e.map((r, i) => ({ ...r, p: o[i] })), -1, true); }
        else this.edge(e, -1, false);
      }
      if (main) {
        const cA = ROADS[a.seg.type], cB = ROADS[b.seg.type], two = (x: Arm) => x.nIn > 0 && x.nOut > 0;
        if (two(a) && two(b) && cA.median && cB.median) {
          const M = Math.min(cA.median, cB.median) / 2 - 0.15, fr = prof.map((r) => r.c);
          if (cA.barrier && cB.barrier) { this.ribbon(this.grass, fr, -M + 0.5, M - 0.5, 0.05, [0.9, 0.9, 0.86]); for (const e of [-M + 0.5, M - 0.5]) this.rail(fr, e, 1, () => true); }
          else this.ribbon(this.grass, fr, -M, M, 0.16, GRASS);
        }
        // linie pasów przeprowadzone przez węzeł
        for (const c of nb.conns) {
          const cw = ROADS[c.from.dir.seg.type].laneW / 2;
          if (c.from.dir === p.inDir || c.from.dir === q.inDir) if (c.to.dir === p.outDir || c.to.dir === q.outDir) {
            const right = c.from.dir.lanes[c.from.idx + 1] && c.to.dir.lanes[c.to.idx + 1], edge = !c.from.dir.lanes[c.from.idx + 1] && !c.to.dir.lanes[c.to.idx + 1] && cA.shoulder > 0.6;
            if (!right && !edge) continue;
            for (let i = 0; i < c.line.n - 1; i += 1) {
              if (right && c.line.len > 6 && (i * c.line.ds) % 8 > 4) continue;
              const at = (j: number, o: number): V3 => { const [dx, dz] = c.line.dir(j * c.line.ds); return [c.line.x[j] - dz * o, c.line.y[j] + Y0 + 0.012, c.line.z[j] + dx * o]; };
              if (edge && !clear(at(i, cw + 0.4))) continue;
              const h = edge ? 0.09 : 0.07; this.marks.quadUp(at(i, cw - h), at(i, cw + h), at(i + 1, cw + h), at(i + 1, cw - h), WHITE);
            }
          }
        }
      }
      this.under(prof.map((r) => r.c), -Math.min(A.wr, B.wl) - swA, Math.min(A.wl, B.wr) + swA);
    };
    link(P, Q, p, q, true);
    for (const x of nb.arms) if (x !== p && x !== q) {
      const X = this.armEnd(x), nearQ = Math.abs(normAngle(x.ang - q.ang)) < Math.abs(normAngle(x.ang - p.ang)), o = nearQ ? P : Q, oa = nearQ ? p : q;
      // przekrój po stronie głównej o szerokości łącznicy
      const lat = (X.f.x - o.f.x) * o.f.dz * -1 + (X.f.z - o.f.z) * o.f.dx, al = -((X.f.x - o.f.x) * o.f.dx + (X.f.z - o.f.z) * o.f.dz);
      const side = Math.sign(lat) || 1, edge = side > 0 ? o.wr : -o.wl;
      void al;
      const cLat = edge - side * (X.wl + X.wr) / 2;
      const c = this.pt(o.f, cLat), f: Frame = { ...o.f, x: c[0], z: c[2] };
      link({ ...o, f, wl: (X.wl + X.wr) / 2, wr: (X.wl + X.wr) / 2 }, X, oa, x, false);
    }
  }

  private onRoadExcept(v: V3, ids: Set<number>, nb: NodeB, a: Arm, b: Arm): boolean {
    for (const x of nb.arms) {
      if (x === a || x === b) continue;
      const cx = Math.floor(v[0] / 16), cz = Math.floor(v[2] / 16);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
        if (q.seg !== x.seg.id) continue;
        const ax = v[0] - q.x, az = v[2] - q.z;
        if (Math.abs(ax * q.dx + az * q.dz) > 2.2) continue;
        const la = -ax * q.dz + az * q.dx;
        if (la < q.r && la > -q.l) return true;
      }
    }
    void ids;
    return false;
  }

  /** Dekoracyjne przedłużenie drogi poza mapę. */
  private extension(e: { x: number; z: number; dx: number; dz: number; seg: number }) {
    const g = this.b.segs.get(e.seg);
    if (!g) return;
    const end = this.b.nodes.get(g.seg.a)!.node, atA = Math.hypot(end.x - e.x, end.z - e.z) < 1, s = atA ? 0 : g.len, p = g.path.at(s), sg = atA ? -1 : 1, h = g.h(s) + Y0;
    const fr: Frame[] = []; for (let i = 0; i <= 10; i++) fr.push({ s: i, x: p.x + p.dx * sg * i * 60, z: p.z + p.dz * sg * i * 60, h, dx: p.dx, dz: p.dz });
    this.ribbon(this.asphalt, fr, -g.left, g.right, 0, [1, 1, 1]);
    if (g.cls.median && g.seg.r.length) this.ribbon(this.grass, fr, -g.cls.median / 2, g.cls.median / 2, 0.06, GRASS);
    else if (g.seg.r.length) this.ribbon(this.marks, fr, -0.07, 0.07, 0.012, WHITE);
    for (const o of [g.right - 0.4, -g.left + 0.4]) if (g.cls.shoulder > 0.6) this.ribbon(this.marks, fr, o - 0.08, o + 0.08, 0.012, WHITE);
  }
}
