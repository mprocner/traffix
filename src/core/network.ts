import { alignment, dist, heightProfile, intersections, Path, splitAlignment } from './curve';
import { auxLen, expand } from './aux';
import { cleanSign } from './sign';
import { turboMinR } from './turbo';
import { BRIDGE_H, CLEARANCE, COST, MAX_GRADE, ROADS } from './catalog';
import type { Bend, NetData, Plot, Prop, Ring, RNode, RoadSpec, Seg } from './types';

export interface DrawPoint { x: number; z: number; h: number; r?: number; /** przyciągnięte do węzła */ node?: number; /** przyciągnięte do odcinka */ seg?: number }
export type Result = { ok: true; segs: number[] } | { ok: false; err: string };

const fail = (err: string): Result => ({ ok: false, err });

const turboError = (r: number, lanes: number) => (lanes < 2 ? 'Rondo turbinowe musi mieć co najmniej 2 pasy.' : r < turboMinR(lanes) ? `Rondo turbinowe z ${lanes} pasami musi mieć promień co najmniej ${turboMinR(lanes)} m.` : undefined);

export class Network {
  nodes = new Map<number, RNode>();
  segs = new Map<number, Seg>();
  rings = new Map<number, Ring>();
  props = new Map<number, Prop>();
  next = 1;
  private geo = new Map<number, { key: string; path: Path; h: (s: number) => number }>();

  constructor(data?: NetData) { if (data) this.load(data); }

  load(d: NetData) {
    this.nodes = new Map(d.nodes.map((n) => [n.id, structuredClone(n)]));
    this.segs = new Map(d.segs.filter((s) => this.nodes.has(s.a) && this.nodes.has(s.b)).map((s) => [s.id, { ...structuredClone(s), auxA: auxLen(s.auxA), auxB: auxLen(s.auxB) }]));
    this.rings = new Map((d.rings ?? []).map((r) => [r.id, { ...r }]));
    this.props = new Map((d.props ?? []).map((p) => [p.id, { ...p, ...(p.sign ? { sign: cleanSign(p.sign) } : {}) }]));
    const max = Math.max(0, ...this.nodes.keys(), ...this.segs.keys(), ...this.rings.keys(), ...this.props.keys());
    this.next = Math.max(d.next || 1, max + 1);
    this.geo.clear();
  }

  toJSON(): NetData {
    return structuredClone({ v: 1 as const, next: this.next, nodes: [...this.nodes.values()], segs: [...this.segs.values()], rings: [...this.rings.values()], props: [...this.props.values()] });
  }

  /** Kopia do obliczeń: węzły są wspólne, odcinki można dzielić bez zmiany oryginału. */
  fork(): Network {
    const v = new Network(); v.nodes = new Map(this.nodes); v.rings = this.rings; v.props = this.props; v.next = this.next;
    v.segs = new Map([...this.segs].map(([k, s]) => [k, { ...s }])); v.geo = new Map(this.geo); return v;
  }

  clone() { return new Network(this.toJSON()); }

  // ---- geometria surowa (bez przesunięć pasów) ----
  points(s: Seg) {
    const a = this.nodes.get(s.a)!, b = this.nodes.get(s.b)!;
    return [{ x: a.x, z: a.z, h: a.h, r: 0 }, ...s.bends, { x: b.x, z: b.z, h: b.h, r: 0 }];
  }

  geom(s: Seg) {
    const pts = this.points(s);
    const key = pts.map((p) => `${p.x},${p.z},${p.h},${p.r}`).join('|');
    const old = this.geo.get(s.id);
    if (old && old.key === key) return old;
    const path = alignment(pts, pts.map((p) => p.r));
    const g = { key, path, h: heightProfile([0, ...path.vertexS, path.length], pts.map((p) => p.h), 0, 0) };
    this.geo.set(s.id, g);
    return g;
  }

  arms(node: number) { return [...this.segs.values()].filter((s) => s.a === node || s.b === node); }

  // ---- edycja ----
  addNode(x: number, z: number, h: number, extra: Partial<RNode> = {}): RNode {
    const n: RNode = { id: this.next++, x, z, h, ...extra };
    this.nodes.set(n.id, n);
    return n;
  }

  addSeg(a: number, b: number, bends: Bend[], spec: RoadSpec, extra: Partial<Seg> = {}): Seg {
    const s: Seg = { id: this.next++, a, b, bends, type: spec.type, f: Array(spec.f).fill(0), r: Array(spec.r).fill(0), signA: 'auto', signB: 'auto', v: 0, ...extra };
    this.segs.set(s.id, s);
    return s;
  }

  nodeNear(x: number, z: number, h: number, tol: number, dh = 3): RNode | undefined {
    let best: RNode | undefined, bd = tol;
    for (const n of this.nodes.values()) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d <= bd && Math.abs(n.h - h) < dh) { bd = d; best = n; }
    }
    return best;
  }

  segNear(x: number, z: number, tol: number, h?: number, dh = 3): { seg: Seg; s: number; d: number; h: number } | undefined {
    let best: { seg: Seg; s: number; d: number; h: number } | undefined;
    for (const seg of this.segs.values()) {
      const g = this.geom(seg), p = g.path.project(x, z);
      if (p.d > tol || (best && p.d >= best.d)) continue;
      const sh = g.h(p.s);
      if (h !== undefined && Math.abs(sh - h) > dh) continue;
      best = { seg, s: p.s, d: p.d, h: sh };
    }
    return best;
  }

  /** Dzieli odcinek w s. Gdy s jest tuż przy końcu, zwraca istniejący węzeł. */
  split(id: number, s: number, at?: number, minEnd = 6): number {
    const seg = this.segs.get(id)!, g = this.geom(seg), len = g.path.length;
    if (at === undefined) {
      const m = Math.min(minEnd, len / 2.01);
      if (s < m) return seg.a;
      if (s > len - m) return seg.b;
    }
    const pts = this.points(seg), sp = splitAlignment(pts, pts.map((p) => p.r), s);
    const node = at !== undefined ? this.nodes.get(at)! : this.addNode(sp.point.x, sp.point.z, g.h(s));
    const withH = (arr: { x: number; z: number; r: number }[]) => arr.map((b) => ({ ...b, h: g.h(g.path.project(b.x, b.z).s) }));
    const second = this.addSeg(node.id, seg.b, withH(sp.right), { type: seg.type, f: 0, r: 0 }, {
      f: seg.f.slice(), r: seg.r.map(() => 0), signA: 'auto', signB: seg.signB, v: seg.v, ring: seg.ring, locked: undefined, auxB: seg.auxB,
    });
    seg.auxB = undefined;
    seg.b = node.id;
    seg.bends = withH(sp.left);
    seg.f = seg.f.map(() => 0);
    seg.signB = 'auto';
    if (seg.locked) {
      // zablokowana zostaje tylko część przy wlocie
      const a = this.nodes.get(seg.a)!;
      if (!a.portal) { seg.locked = undefined; second.locked = true; }
    }
    return node.id;
  }

  /** Buduje drogę przez punkty; łączy ją z istniejącymi w jednym poziomie i przepuszcza nad/pod innymi. */
  addRoad(pts: DrawPoint[], spec: RoadSpec, plot?: Plot): Result {
    if (pts.length < 2) return fail('Droga musi mieć początek i koniec.');
    const undo = this.toJSON();
    const revert = (err: string) => { this.load(undo); return fail(err); };
    const end = (p: DrawPoint): number => {
      if (p.node !== undefined && this.nodes.has(p.node)) return p.node;
      const near = this.nodeNear(p.x, p.z, p.h, 4);
      if (near) return near.id;
      const hit = this.segNear(p.x, p.z, p.seg !== undefined ? 6 : 2.5, p.h);
      if (hit) return this.split(hit.seg.id, hit.s);
      return this.addNode(p.x, p.z, p.h).id;
    };
    const a = end(pts[0]), b = end(pts[pts.length - 1]);
    const bends = pts.slice(1, -1).map((p) => ({ x: p.x, z: p.z, h: p.h, r: p.r ?? 0 }));
    if (a === b && bends.length < 2) return revert('Droga jest za krótka.');
    const seg = this.addSeg(a, b, bends, spec);
    const path = this.geom(seg).path;
    if (path.length < 8) return revert('Droga jest za krótka.');
    if (this.nodes.get(a)!.portal && this.nodes.get(b)!.portal && this.nodes.get(a)!.locked && a === b) return revert('Droga jest za krótka.');
    const dup = [...this.segs.values()].some((o) => o !== seg && ((o.a === a && o.b === b) || (o.a === b && o.b === a)) && Math.abs(this.geom(o).path.length - path.length) < 2
      && dist(this.geom(o).path.at(this.geom(o).path.length / 2), path.at(path.length / 2)) < 3);
    if (dup) return revert('W tym miejscu już jest droga.');
    const err = this.connect([seg.id], plot);
    if (err) return revert(err);
    return { ok: true, segs: [...this.segs.keys()].filter((k) => k >= seg.id) };
  }

  /** Łączy wskazane odcinki z resztą sieci tam, gdzie przecinają się w poziomie. Zwraca opis błędu. */
  connect(ids: number[], plot?: Plot): string | undefined {
    const fresh = new Set(ids);
    for (let guard = 0; guard < 200; guard++) {
      const hit = this.findCrossing(fresh);
      if (!hit) break;
      if (hit.err) return hit.err;
      const { mine, sm, other, so } = hit;
      const g = this.geom(this.segs.get(other)!);
      const p = g.path.at(so);
      const near = this.nodeNear(p.x, p.z, g.h(so), 9);
      const node = near && !near.portal ? near.id : this.split(other, so, undefined, 1);
      const seg = this.segs.get(mine);
      if (!seg) continue;
      if (seg.a === node || seg.b === node) {
        // droga dotyka już tego węzła – przecięcie jest tuż przy nim, zostawiamy
        this.skip.add(`${mine}:${other}`); this.skip.add(`${other}:${mine}`);
        continue;
      }
      const before = this.next;
      this.split(mine, Math.min(Math.max(sm, 0.5), this.geom(seg).path.length - 0.5), node);
      for (let k = before; k < this.next; k++) if (this.segs.has(k)) fresh.add(k);
    }
    this.skip.clear();
    for (const id of fresh) { const e = this.segs.has(id) && this.validate(id, plot); if (e) return e; }
    return undefined;
  }

  private skip = new Set<string>();

  private findCrossing(fresh: Set<number>): { mine: number; sm: number; other: number; so: number; err?: string } | undefined {
    for (const id of fresh) {
      const seg = this.segs.get(id);
      if (!seg) continue;
      const g = this.geom(seg);
      for (const o of this.segs.values()) {
        if (o.id === id || this.skip.has(`${id}:${o.id}`)) continue;
        const go = this.geom(o);
        for (const [sm, so] of intersections(g.path, go.path)) {
          const p = g.path.at(sm);
          const shared = [seg.a, seg.b].filter((n) => n === o.a || n === o.b).map((n) => this.nodes.get(n)!);
          if (shared.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < 9)) continue;
          const dh = Math.abs(g.h(sm) - go.h(so));
          if (dh >= CLEARANCE) continue;
          if (dh > 3.2) return { mine: id, sm, other: o.id, so, err: `Za mała skrajnia: ${dh.toFixed(1)} m, potrzeba ${CLEARANCE} m. Podnieś jedną z dróg.` };
          return { mine: id, sm, other: o.id, so };
        }
      }
    }
    return undefined;
  }

  validate(id: number, plot?: Plot): string | undefined {
    const seg = this.segs.get(id)!, g = this.geom(seg), len = g.path.length;
    const n = Math.max(2, Math.ceil(len / 4));
    const hw = this.halfWidth(seg);
    let ph = g.h(0);
    for (let i = 0; i <= n; i++) {
      const s = (len * i) / n, p = g.path.at(s), h = g.h(s);
      if (h < -0.01) return 'Droga nie może schodzić pod ziemię.';
      if (i && Math.abs(h - ph) / (len / n) > MAX_GRADE) return `Za stromo: ${((Math.abs(h - ph) / (len / n)) * 100 + 0.05).toFixed(1).replace('.', ',')}% przy limicie ${MAX_GRADE * 100}%. Wydłuż podjazd albo zmniejsz wysokość.`;
      ph = h;
      if (plot && !seg.locked) {
        const m = Math.min(hw, 12), nearPortal = [seg.a, seg.b].some((k) => { const q = this.nodes.get(k)!; return q.locked && dist(q, p) < 30; });
        const mm = nearPortal ? 0 : m;
        if (p.x < plot.x0 + mm - 0.5 || p.x > plot.x1 - mm + 0.5 || p.z < plot.z0 + mm - 0.5 || p.z > plot.z1 - mm + 0.5) return 'Droga wychodzi poza działkę.';
      }
    }
    return undefined;
  }

  halfWidth(s: Seg) {
    const c = ROADS[s.type];
    const n = s.r.length ? Math.max(s.f.length, s.r.length) * 2 : s.f.length + (s.auxF ?? 0);
    return (n * c.laneW + (s.r.length ? c.median : 0)) / 2 + c.shoulder + c.sidewalk;
  }

  remove(id: number): boolean {
    const s = this.segs.get(id);
    if (!s || s.locked) return false;
    this.segs.delete(id);
    if (s.ring && ![...this.segs.values()].some((o) => o.ring === s.ring)) this.rings.delete(s.ring);
    this.prune();
    return true;
  }

  removeNode(id: number): boolean {
    const n = this.nodes.get(id);
    if (!n || n.locked) return false;
    let any = false;
    for (const s of this.arms(id)) if (!s.locked) { this.segs.delete(s.id); any = true; }
    this.prune();
    return any;
  }

  removeRing(id: number) {
    for (const s of [...this.segs.values()]) if (s.ring === id) this.segs.delete(s.id);
    this.rings.delete(id);
    this.prune();
  }

  private prune() {
    const used = new Set<number>();
    for (const s of this.segs.values()) { used.add(s.a); used.add(s.b); }
    for (const n of [...this.nodes.values()]) if (!used.has(n.id) && !n.locked) this.nodes.delete(n.id);
  }

  /** Przesuwa węzeł i łączy powstałe przecięcia. */
  moveNode(id: number, x: number, z: number, h: number, plot?: Plot): Result {
    const n = this.nodes.get(id);
    if (!n || n.locked) return fail('Tego punktu nie można przesunąć.');
    if (this.arms(id).some((s) => s.ring)) return fail('Rondo przesuwa się w całości: zaznacz jego środek.');
    const undo = this.toJSON();
    n.x = x; n.z = z; n.h = h;
    const err = this.connect(this.arms(id).map((s) => s.id), plot);
    if (err) { this.load(undo); return fail(err); }
    return { ok: true, segs: [] };
  }

  /** Podłącza wolny koniec drogi do węzła albo do innej drogi. */
  join(id: number, to: { node?: number; seg?: number; s?: number }, plot?: Plot): Result {
    const arms = this.arms(id), s = arms[0], n = this.nodes.get(id);
    if (!n || n.locked || arms.length !== 1 || s.locked) return fail('Tego końca nie można podłączyć.');
    const undo = this.toJSON(), revert = (err: string) => { this.load(undo); return fail(err); };
    const k = to.node ?? this.split(to.seg!, to.s!);
    if (k === s.a || k === s.b) return revert('Droga nie może wracać do tego samego miejsca.');
    if (s.a === id) s.a = k; else s.b = k;
    this.nodes.delete(id);
    if (this.geom(s).path.length < 8) return revert('Droga jest za krótka.');
    const err = this.connect([s.id], plot);
    return err ? revert(err) : { ok: true, segs: [s.id] };
  }

  updateSeg(id: number, fn: (s: Seg) => void, plot?: Plot): Result {
    const s = this.segs.get(id);
    if (!s) return fail('Tej drogi już nie ma.');
    const undo = this.toJSON();
    fn(s);
    const err = this.connect([id], plot);
    if (err) { this.load(undo); return fail(err); }
    return { ok: true, segs: [id] };
  }

  reverse(id: number) {
    const s = this.segs.get(id)!;
    if (s.r.length) return;
    [s.a, s.b] = [s.b, s.a];
    s.bends.reverse();
    s.f = s.f.map(() => 0);
    s.auxA = s.auxB = undefined;
    [s.signA, s.signB] = [s.signB, s.signA];
  }

  /** Rondo: pierścień jednokierunkowy przeciwnie do ruchu wskazówek zegara. Wycina drogi wewnątrz i łączy je z pierścieniem. */
  addRoundabout(x: number, z: number, h: number, r: number, lanes: number, plot?: Plot, type: Seg['type'] = 'ulica', turbo = false): Result {
    const undo = this.toJSON();
    const revert = (err: string) => { this.load(undo); return fail(err); };
    const c = ROADS[type], m = r + (lanes * c.laneW) / 2 + 1;
    const te = turbo ? turboError(r, lanes) : undefined; if (te) return revert(te);
    if (plot && (x - m < plot.x0 || x + m > plot.x1 || z - m < plot.z0 || z + m > plot.z1)) return revert('Rondo nie mieści się na działce.');
    if ([...this.rings.values()].some((o) => dist(o, { x, z }) < o.r + r + 6 && Math.abs(o.h - h) < CLEARANCE)) return revert('Za blisko innego ronda.');
    if ([...this.nodes.values()].some((n) => n.locked && dist(n, { x, z }) < r + 8)) return revert('Za blisko wlotu na działkę.');
    // przetnij drogi na okręgu
    for (let guard = 0; guard < 100; guard++) {
      let done = true;
      for (const seg of this.segs.values()) {
        const g = this.geom(seg), n = Math.ceil(g.path.length / 1);
        let prev = dist(g.path.at(0), { x, z }) - r;
        for (let i = 1; i <= n; i++) {
          const s = (g.path.length * i) / n, d = dist(g.path.at(s), { x, z }) - r;
          if (prev < 0 !== d < 0 && Math.abs(g.h(s) - h) < CLEARANCE) {
            let lo = (g.path.length * (i - 1)) / n, hi = s;
            for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if ((dist(g.path.at(mid), { x, z }) - r) < 0 === prev < 0) lo = mid; else hi = mid; }
            if (Math.abs(g.h(lo) - h) > 3.2) return revert('Droga przechodzi za nisko nad rondem lub pod nim.');
            if (lo > 0.3 && lo < g.path.length - 0.3) {
              const nd = this.split(seg.id, lo, undefined, 0.2);
              const node = this.nodes.get(nd)!;
              const a = Math.atan2(node.z - z, node.x - x);
              node.x = x + r * Math.cos(a); node.z = z + r * Math.sin(a); node.h = h;
              done = false; break;
            }
          }
          prev = d;
        }
        if (!done) break;
      }
      if (done) break;
    }
    for (const seg of [...this.segs.values()]) {
      const g = this.geom(seg), L = g.path.length;
      const inside = [0.25, 0.5, 0.75].every((t) => dist(g.path.at(L * t), { x, z }) < r - 0.05 && Math.abs(g.h(L * t) - h) < 3.2);
      if (inside) { if (seg.locked) return revert('Rondo nachodzi na stały wlot.'); this.segs.delete(seg.id); }
    }
    this.prune();
    const angs = [...this.nodes.values()].filter((n) => Math.abs(dist(n, { x, z }) - r) < 0.6 && Math.abs(n.h - h) < 3.2)
      .map((n) => ({ id: n.id, a: Math.atan2(n.z - z, n.x - x) })).sort((p, q) => p.a - q.a);
    if (!angs.length) for (let i = 0; i < 4; i++) { const a = -Math.PI + (i * Math.PI) / 2 + Math.PI / 4; angs.push({ id: this.addNode(x + r * Math.cos(a), z + r * Math.sin(a), h).id, a }); }
    const full: { id: number; a: number }[] = [];
    angs.forEach((p, i) => {
      full.push(p);
      const q = angs[(i + 1) % angs.length], gap = i === angs.length - 1 ? q.a + 2 * Math.PI - p.a : q.a - p.a;
      const parts = Math.ceil(gap / 2.1);
      for (let k = 1; k < parts; k++) { const a = p.a + (gap * k) / parts; full.push({ id: this.addNode(x + r * Math.cos(a), z + r * Math.sin(a), h).id, a }); }
    });
    const ring: Ring = { id: this.next++, x, z, h, r, turbo: turbo || undefined };
    this.rings.set(ring.id, ring);
    const segs: number[] = [];
    full.forEach((p, i) => {
      const q = full[(i + 1) % full.length]; // q leży dalej zgodnie z zegarem; ruch q→p
      const gap = i === full.length - 1 ? q.a + 2 * Math.PI - p.a : q.a - p.a, mid = p.a + gap / 2, R = r / Math.cos(gap / 2);
      segs.push(this.addSeg(q.id, p.id, [{ x: x + R * Math.cos(mid), z: z + R * Math.sin(mid), h, r }], { type, f: lanes, r: 0 }, { ring: ring.id, v: 30 }).id);
    });
    for (const s of this.segs.values()) if (!s.ring) { const e = this.validate(s.id, plot); if (e) return revert(e); }
    return { ok: true, segs };
  }

  /** Zmienia średnicę, położenie lub liczbę pasów ronda. */
  setRing(id: number, x: number, z: number, h: number, r: number, lanes: number, plot?: Plot, turbo = this.rings.get(id)?.turbo ?? false): Result {
    const ring = this.rings.get(id);
    if (!ring) return fail('Tego ronda już nie ma.');
    const undo = this.toJSON();
    const te = turbo ? turboError(r, lanes) : undefined; if (te) return fail(te);
    const old = { ...ring };
    const nodes = new Set<number>();
    for (const s of this.segs.values()) if (s.ring === id) { nodes.add(s.a); nodes.add(s.b); }
    for (const k of nodes) {
      const n = this.nodes.get(k)!, a = Math.atan2(n.z - old.z, n.x - old.x);
      n.x = x + r * Math.cos(a); n.z = z + r * Math.sin(a); n.h = h;
    }
    Object.assign(ring, { x, z, h, r, turbo: turbo || undefined });
    for (const s of this.segs.values()) if (s.ring === id) {
      const a = this.nodes.get(s.a)!, b = this.nodes.get(s.b)!;
      const aa = Math.atan2(a.z - z, a.x - x);
      let gap = aa - Math.atan2(b.z - z, b.x - x);
      while (gap <= 1e-6) gap += 2 * Math.PI;
      const mid = aa - gap / 2, R = r / Math.cos(gap / 2);
      s.bends = [{ x: x + R * Math.cos(mid), z: z + R * Math.sin(mid), h, r }];
      if (s.f.length !== lanes) s.f = Array(lanes).fill(0);
    }
    const err = this.connect([...this.segs.values()].filter((s) => nodes.has(s.a) || nodes.has(s.b)).map((s) => s.id), plot);
    if (err) { this.load(undo); return fail(err); }
    return { ok: true, segs: [] };
  }

  // ---- koszt w mln zł ----
  segCost(s: Seg): number {
    const g = this.geom(s), c = ROADS[s.type], n = Math.max(1, Math.ceil(g.path.length / 4)), dl = g.path.length / n;
    const per = c.base + c.perLane * (s.f.length + s.r.length);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const h = g.h((i + 0.5) * dl);
      sum += dl * per * (h > BRIDGE_H ? COST.bridge : h > 0.4 ? COST.bank : 1);
    }
    return sum;
  }

  cost(): number {
    let c = 0; const v = expand(this);
    for (const s of v.segs.values()) if (!s.locked) c += v.segCost(s);
    for (const n of this.nodes.values()) if (n.signals) c += COST.signals;
    for (const r of this.rings.values()) c += COST.ringBase + (r.turbo ? COST.turbo : 0);
    return c;
  }
}
