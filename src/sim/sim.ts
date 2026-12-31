import { BRAKE, type Built, type Conn, type Dir, type LaneB } from '../core/build';
import type { Line } from '../core/line';
import { SignalState } from '../core/signals';
import { Router, type Route } from './router';

export type VKind = 'car' | 'van' | 'truck' | 'bus';
interface Spec { len: number; a: number; b: number; T: number; vmax: number; heavy: number }
export const VSPEC: Record<VKind, Spec> = {
  car: { len: 4.5, a: 2.3, b: 2.5, T: 1.05, vmax: 38, heavy: 0.15 },
  van: { len: 5.8, a: 1.8, b: 2.4, T: 1.15, vmax: 33, heavy: 0.3 },
  bus: { len: 12, a: 1.2, b: 2, T: 1.3, vmax: 25, heavy: 0.5 },
  truck: { len: 15.5, a: 0.95, b: 2, T: 1.4, vmax: 24.5, heavy: 0.7 },
};

export interface Demand { from: number; to: number; /** poj./h */ q: number }

interface Link { /** ostatni pojazd, który stąd wyjechał */ out?: Veh | null; line: Line; v: Float32Array; vehs: Veh[]; lane?: LaneB; conn?: Conn }
interface Res { veh: Veh; c: Conn; /** droga przebyta względem początku łącznika */ prog: number; t: number; ahead: Set<Veh> | null }

export class Veh {
  s = 0; v = 0; acc = 0; ri = 0;
  link!: Link; nc: Conn | null = null; ncT = 0;
  res: Res[] = [];
  trail: Line[] = [];
  /** boczne przesunięcie zanikające po zmianie pasa */ lat = 0; blink = 0;
  lcT = -9; wait = 0; stopped = false; coop: Veh | null = null; coopT = 0; /** odcinek, na którym wpuścił już kogoś z pasa włączania */ let = -1; still = 0;
  gone = false; /** przegapił zjazd */ lost = false;
  readonly rnd: number;
  constructor(readonly id: number, readonly kind: VKind, readonly spec: Spec, readonly look: number, public route: Route, readonly od: number, readonly born: number) { this.rnd = look; }
  get len() { return this.spec.len; }
}

export const DT = 0.125;
const S0 = 1.8;
/** największa część pasa ronda, jaką mogą zająć auta */
const RING_FILL = 0.6;

/** Czas przejechania x przy starcie z prędkością v i dążeniu do vt. */
function timeTo(x: number, v: number, a: number, vt: number): number {
  if (x <= 0) return 0;
  if (v >= vt) return x / Math.max(v, 0.5);
  const t1 = (vt - v) / a, x1 = (v + vt) * 0.5 * t1;
  return x1 >= x ? (-v + Math.sqrt(v * v + 2 * a * x)) / a : t1 + (x - x1) / vt;
}

/** Dodatkowy czas potrzebny szybszemu pojazdowi, by łagodnie zwolnić za wolniejszym, który włączył się przed nim. */
const catchUp = (w: number, u: number) => (w > u ? (w - u) ** 2 / (8 * w) : 0);

export interface SimOptions { seed?: number; heavy?: number }

export class Sim {
  t = 0;
  vehs: Veh[] = [];
  readonly router: Router;
  readonly lanes: Link[]; readonly conns: Link[];
  readonly signals = new Map<number, SignalState>();
  readonly nodeRes = new Map<number, Res[]>();
  readonly backlog: { od: number; t: number }[][] = [];
  readonly routes: (Route | undefined)[] = [];
  /** liczba pojazdów, które dotarły do celu, dla każdej relacji */
  readonly done: number[];
  readonly spawned: number[];
  /** pojazdy, które nie zdążyły zmienić pasa i wyjechały nie tam, gdzie chciały */ missed = 0;
  removed = 0; arrived = 0;
  /** średnia prędkość na odcinkach / prędkość dopuszczalna */
  readonly flow = new Map<number, { v: number; sum: number; n: number; ratio: number }>();
  private acc: number[];
  private inlets: { node: number; ods: number[]; dir?: Dir }[] = [];
  private seed: number; private nextId = 1; private tick = 0; private lastGrant = new Map<Conn, number>();
  private heavyShare: number;

  constructor(readonly built: Built, public demand: Demand[], opt: SimOptions = {}) {
    this.seed = (opt.seed ?? 12345) >>> 0;
    this.heavyShare = opt.heavy ?? 0.1;
    this.router = new Router(built);
    this.lanes = built.lanes.map((l) => ({ line: l.line, v: l.v, vehs: [], lane: l }));
    this.conns = built.conns.map((c) => ({ line: c.line, v: c.v, vehs: [], conn: c }));
    for (const nb of built.nodes.values()) {
      if (nb.conns.length) this.nodeRes.set(nb.node.id, []);
      if (nb.node.signals && nb.node.prog) this.signals.set(nb.node.id, new SignalState(nb.node.prog));
    }
    for (const d of built.dirs.values()) this.flow.set(d.key, { v: d.vlim, sum: 0, n: 0, ratio: 1 });
    this.done = demand.map(() => 0); this.spawned = demand.map(() => 0);
    this.acc = demand.map(() => this.rand());
    demand.forEach((d, i) => {
      let k = this.inlets.findIndex((n) => n.node === d.from);
      if (k < 0) { k = this.inlets.push({ node: d.from, ods: [] }) - 1; this.backlog.push([]); }
      this.inlets[k].ods.push(i);
    });
    this.refreshRoutes();
  }

  rand() { this.seed = (this.seed + 0x6d2b79f5) >>> 0; let t = this.seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

  private refreshRoutes() { this.demand.forEach((d, i) => { this.routes[i] = this.router.fromNode(d.from, d.to); }); }

  /** Relacje, których nie da się przejechać. */
  unreachable() { return this.demand.map((d, i) => ({ d, i })).filter((q) => q.d.q > 0 && !this.routes[q.i]); }

  step() {
    this.t += DT; this.tick++;
    this.stepSignals();
    this.spawn();
    for (const v of this.vehs) this.plan(v);
    for (const v of this.vehs) this.move(v);
    if (this.tick % 2 === 0) { const ph = (this.tick >> 1) % 3; for (const v of this.vehs) if (v.id % 3 === ph && !v.gone) this.laneChange(v); }
    if (this.vehs.some((v) => v.gone)) this.vehs = this.vehs.filter((v) => !v.gone);
    if (this.tick % 8 === 0) for (const v of this.vehs) if (v.link.lane) { const f = this.flow.get(v.link.lane.dir.key)!; f.sum += v.v; f.n++; }
    if (this.tick % 120 === 0) {
      for (const [k, f] of this.flow) { const lim = this.built.dirs.get(k)!.vlim, cur = f.n ? f.sum / f.n : lim; f.v = f.v * 0.5 + cur * 0.5; f.ratio = f.v / lim; f.sum = f.n = 0; }
      this.router.setTimes((d) => (d.len / Math.max(this.flow.get(d.key)!.v, 0.8) + 1) * (0.97 + 0.06 * this.rand()));
      this.refreshRoutes();
    }
  }

  // ---- sygnalizacja ----
  private stepSignals() {
    for (const [id, st] of this.signals) {
      let need: Set<string> | null = null;
      st.step(DT, (i) => {
        if (!need) {
          need = new Set();
          for (const c of this.built.nodes.get(id)!.conns) {
            if (need.has(c.key)) continue;
            const lk = this.lanes[c.from.id];
            for (const v of lk.vehs) if (v.nc === c && lk.line.len - v.s < Math.max(30, v.v * 4)) { need.add(c.key); break; }
          }
        }
        return st.prog.phases[i].mv.some((k) => need!.has(k));
      });
    }
  }

  // ---- napływ ----
  /** Miejsce od początku pasa do tyłu ostatniego auta, także gdy stoi już za najbliższym węzłem, i jego prędkość. */
  private tailOf(lk: Link): [room: number, v: number] {
    const t = lk.vehs[lk.vehs.length - 1];
    if (t) return [t.s - t.len, t.v];
    let r = 1e3, v = 0;
    const L0 = lk.line.len;
    if (L0 < 120) for (const c of lk.lane!.conns) {
      const a = this.conns[c.id].vehs.at(-1), b = a ? undefined : this.lanes[c.to.id].vehs.at(-1);
      const q = a ? L0 + a.s - a.len : b ? L0 + c.line.len + b.s - b.len : 1e3;
      if (q < r) { r = q; v = (a ?? b)!.v; }
    }
    return [r, v];
  }

  private spawn() {
    this.demand.forEach((d, i) => {
      if (!this.routes[i] || d.q <= 0) return;
      this.acc[i] -= (d.q / 3600) * DT;
      while (this.acc[i] <= 0) {
        this.acc[i] += -Math.log(1 - this.rand() * 0.98) * 0.543 + 0.5; // średnio 1
        const k = this.inlets.findIndex((n) => n.node === d.from);
        if (this.backlog[k].length < 60) this.backlog[k].push({ od: i, t: this.t });
      }
    });
    this.inlets.forEach((_, k) => {
      const q = this.backlog[k], tried = new Set<number>();
      for (let i = 0; i < Math.min(q.length, 8); i++) {
        const rt = this.routes[q[i].od];
        if (!rt) { q.splice(i--, 1); continue; }
        const d = this.built.dirs.get(rt.dirs[0])!, min = Math.min(...rt.cost[0]);
        let best: Link | null = null, room = 0;
        d.lanes.forEach((l, j) => {
          if (rt.cost[0][j] > min || tried.has(l.id)) return;
          const lk = this.lanes[l.id], r = this.tailOf(lk)[0];
          if (r > room) { room = r; best = lk; }
        });
        if (!best) continue;
        const lk = best as Link, tv = this.tailOf(lk)[1], tail = room < 1e3 ? { v: tv } : undefined;
        const u = this.rand(), h = this.heavyShare;
        const kind: VKind = u < h * 0.75 ? 'truck' : u < h ? 'bus' : u < h + 0.1 ? 'van' : 'car';
        const sp = VSPEC[kind], v0 = Math.min(lk.v[0], sp.vmax, tail ? Math.max(tail.v, Math.sqrt(Math.max(0, tail.v * tail.v + 4 * (room - 4)))) : 99);
        if (tail && room < S0 + Math.min(v0, tail.v + 3) * sp.T) { tried.add(lk.lane!.id); continue; }
        const veh = new Veh(this.nextId++, kind, sp, this.rand(), rt, q[i].od, q[i].t);
        veh.v = Math.min(v0, tail ? tail.v + 3 : v0); veh.link = lk;
        lk.vehs.push(veh); this.vehs.push(veh); this.spawned[veh.od]++;
        q.splice(i--, 1);
        tried.add(lk.lane!.id);
      }
    });
  }

  // ---- wybór łącznika ----
  private choose(v: Veh): Conn | null {
    const l = v.link.lane!;
    if (v.ri >= v.route.dirs.length - 1) return null;
    const nx = v.route.dirs[v.ri + 1], cost = v.route.cost[v.ri + 1];
    let b: Conn | null = null, bc = Infinity;
    for (const c of l.conns) if (c.to.dir.key === nx) {
      const tail = this.lanes[c.to.id].vehs, last = tail[tail.length - 1];
      const k = cost[c.to.idx] * 10 + tail.length * 0.5 + (last && last.v < 3 && last.s < 15 ? 3 : 0) + (c === v.nc ? -1.5 : 0);
      if (k < bc) { bc = k; b = c; }
    }
    return b;
  }

  private follow(v: Veh, gap: number, vl: number): number {
    const p = v.spec, v0 = Math.max(this.v0(v), 0.5);
    const ss = S0 + Math.max(0, v.v * p.T + (v.v * (v.v - vl)) / (2 * Math.sqrt(p.a * p.b)));
    return p.a * (1 - Math.min(4, (v.v / v0) ** 4) - (ss / Math.max(gap, 0.3)) ** 2);
  }

  private v0(v: Veh) {
    const l = v.link, i = Math.min(l.v.length - 1, Math.max(0, Math.round(v.s / l.line.ds)));
    return Math.min(l.v[i] * (0.94 + 0.12 * v.rnd), v.spec.vmax);
  }

  // ---- decyzja o przyspieszeniu ----
  private plan(v: Veh) {
    const p = v.spec;
    let v0 = Math.max(this.v0(v), 0.3);
    let acc = p.a * (1 - Math.min(3, (v.v / v0) ** 4));
    if (v.v > v0) acc = Math.max(-4, -(v.v - v0) * 1.2);
    let env = 99; // obwiednia prędkości wymuszona zatrzymaniem lub wolniejszym odcinkiem
    const look = Math.min(260, (v.v * v.v) / 4 + v.v * 2 + 20);
    const stopAt = (d: number) => { env = Math.min(env, Math.sqrt(2 * BRAKE * Math.max(0, d))); };

    let link = v.link, dist = -v.s, ri = v.ri, first = true, canAsk = true, found = false;
    // poprzednik na tym samym odcinku
    const idx = link.vehs.indexOf(v);
    if (idx > 0) {
      const w = link.vehs[idx - 1];
      acc = Math.min(acc, this.follow(v, w.s - w.len - v.s, w.v)); found = true;
      if (link.lane && !w.res.some((r) => r.c.from === link.lane)) canAsk = false;
    }
    for (let hop = 0; hop < 9; hop++) {
      const endD = dist + link.line.len; // odległość do końca bieżącego odcinka
      if (link.lane) {
        if (ri >= v.route.dirs.length - 1) break;
        let c: Conn | null;
        const mine = v.res.find((r) => r.c.from === link.lane);
        if (mine) c = mine.c;
        else if (first) { if (!v.nc || this.tick - v.ncT > 8) { v.nc = this.choose(v); v.ncT = this.tick; } c = v.nc; }
        else c = this.chooseFrom(v, link.lane, ri);
        if (!canAsk) { if (mine) this.release(v, mine.c); break; } // poprzednik stracił zgodę, więc i my
        if (!c) { stopAt(endD - 1.5 - 5 * Math.max(0, (v.route.cost[ri]?.[link.lane.idx] ?? 1) - 1)); break; }
        if (endD > look) { env = Math.min(env, Math.sqrt(c.v[0] ** 2 + 2 * BRAKE * endD)); break; }
        // tył pojazdu, który właśnie opuścił ten pas – także gdy zjechał w inną stronę
        this.rearGuard(v, link, c, endD, (a) => { acc = Math.min(acc, a); });
        this.sibGuard(v, c, endD, (a) => { acc = Math.min(acc, a); });
        const need = c.conf.length > 0 || c.signal || c.stop;
        if (need) {
          if (mine) {
            // światło zmieniło się przed wjazdem, a można jeszcze stanąć
            if (endD > 0.5 && c.signal && this.signals.get(c.node)!.light(c.key) !== 'g' && (v.v * v.v) / (2 * Math.max(endD - 0.5, 0.1)) < 3) { this.release(v, c); stopAt(endD - 0.8); break; }
            this.inJunction(v, mine, endD, stopAt, (a) => { acc = Math.min(acc, a); });
          } else {
            const brake = (v.v * v.v) / (2 * BRAKE) + v.v * 1.2 + 4;
            if (!(endD < brake && this.ask(v, c, endD))) { stopAt(endD - 0.8); if (v.v < 0.5 && endD < 6) v.wait += DT; break; }
          }
        }
        env = Math.min(env, Math.sqrt(c.v[0] ** 2 + 2 * BRAKE * Math.max(0, endD)));
        dist = endD; link = this.conns[c.id]; ri++;
      } else {
        const c = link.conn!;
        if (first) { const mine = v.res.find((r) => r.c === c); if (mine) this.inJunction(v, mine, -v.s, stopAt, (a) => { acc = Math.min(acc, a); }); }
        this.rearGuard(v, link, null, endD, (a) => { acc = Math.min(acc, a); });
        if (first) this.sibGuard(v, c, -v.s, (a) => { acc = Math.min(acc, a); });
        env = Math.min(env, Math.sqrt(c.to.v[0] ** 2 + 2 * BRAKE * Math.max(0, endD)));
        dist = endD; link = this.lanes[c.to.id];
        if (first) { /* na łączniku ri wskazuje już odcinek docelowy */ }
      }
      first = false;
      if (!found) {
        const w = link.vehs[link.vehs.length - 1];
        if (w && w !== v) {
          acc = Math.min(acc, this.follow(v, dist + w.s - w.len, w.v)); found = true;
          canAsk = link.lane ? w.res.some((r) => r.c.from === link.lane) : true;
        } else canAsk = true;
      } else if (link.lane) { const w = link.vehs[link.vehs.length - 1]; canAsk = !w || w === v || w.res.some((r) => r.c.from === link.lane); }
      if (dist > look) break;
    }
    if (v.coop && this.t < v.coopT && !v.coop.gone && v.link.lane && v.coop.link.lane?.dir === v.link.lane.dir) {
      const g = v.coop.s - v.coop.len - v.s, w = v.coop;
      // kto ma już zgodę na przejazd przed kimś, ten nie czeka na niego
      if (g > -4 && !v.res.some((r) => r.c.drop) && !(v.res.length && w.res.some((r) => r.c.drop && !r.ahead?.has(v)))) acc = Math.min(acc, Math.max(-1.8, this.follow(v, Math.max(g, 1), v.coop.v)));
    }
    if (v.v > env) acc = Math.min(acc, -BRAKE - (v.v - env) * 2.5);
    else if (env < 98) acc = Math.min(acc, (env - v.v) * 1.5);
    // podjazdy spowalniają ciężkie pojazdy
    const ln = v.link.line, gi = Math.min(ln.n - 2, Math.floor(v.s / ln.ds)), grade = (ln.y[gi + 1] - ln.y[gi]) / ln.ds;
    if (grade > 0.01 && acc > 0) acc = Math.max(acc - 9.81 * grade * p.heavy, v.v < 7 ? 0.25 : -0.2);
    v.acc = Math.max(-8.5, Math.min(p.a, acc));
  }

  private rearGuard(v: Veh, link: Link, c: Conn | null, endD: number, limit: (a: number) => void) {
    const w = link.out;
    if (!w || w === v || w.gone) return;
    let r = w.s - w.len, took: Line = w.link.line, i = w.trail.length - 1;
    while (i >= 0 && w.trail[i] !== link.line) { took = w.trail[i]; r += took.len; i--; }
    if (i < 0) { link.out = null; return; }
    const div = c && c.line !== took ? c.sib.find((q) => q.o.line === took)?.div ?? 0 : 0;
    if (r < div) limit(this.follow(v, endD + r, w.v)); else if (r > 40) link.out = null;
  }

  /** Auto z tego samego pasa stoi na sąsiedniej relacji i jego tył jeszcze zajmuje wspólny początek. start = odległość do początku łącznika. */
  private sibGuard(v: Veh, c: Conn, start: number, limit: (a: number) => void) {
    for (const q of c.sib) {
      const l = this.conns[q.o.id].vehs;
      for (let i = l.length - 1; i >= 0; i--) {
        const w = l[i], r = w.s - w.len;
        if (w === v || w.s < -start) continue;
        if (r < q.div) limit(this.follow(v, start + r, w.v));
        break;
      }
    }
  }

  private chooseFrom(v: Veh, l: LaneB, ri: number): Conn | null {
    if (ri >= v.route.dirs.length - 1) return null;
    let b: Conn | null = null, bc = Infinity;
    for (const c of l.conns) if (c.to.dir.key === v.route.dirs[ri + 1]) { const k = v.route.cost[ri + 1][c.to.idx]; if (k < bc) { bc = k; b = c; } }
    return b;
  }

  /** Pilnuje kolejności przejazdu po wjeździe na skrzyżowanie. start = odległość do początku łącznika. */
  private inJunction(v: Veh, me: Res, start: number, stopAt: (d: number) => void, limit: (a: number) => void) {
    const c = me.c, list = this.nodeRes.get(c.node)!;
    for (const k of c.conf) for (const e of list) {
      if (e.c !== k.o || e.veh === v) continue;
      const w = e.veh;
      if (e.prog - w.len > k.b1 + 0.3 && !k.merge) continue;
      const dIn = start + k.a0; // do początku strefy konfliktu
      // koniec pasa włączania: jeśli ten, na kogo czekam, stoi dalej od zwężenia niż ja, zamieniamy się kolejnością
      const both = me.ahead?.has(w) && e.ahead?.has(v);
      if ((c.drop || k.o.drop) && w.still > 1 && k.b0 - e.prog > dIn + (both ? 0 : 1) && (both || !me.ahead?.has(w))) { (me.ahead ??= new Set()).add(w); e.ahead?.delete(v); }
      const theyFirst = e.ahead?.has(v) || (e.t < me.t && !me.ahead?.has(w)) || (e.t === me.t && w.id < v.id && !me.ahead?.has(w));
      const inside = e.prog > k.b0;
      if (k.merge) {
        const mineEnd = start + c.line.len, theirEnd = k.o.line.len - e.prog;
        if (theirEnd < -w.len - 40) continue;
        // obowiązuje kolejność zgłoszeń, chyba że drugi jest już w strefie i w całości z przodu
        const follow = theyFirst ? !(dIn <= 0 && mineEnd + v.len < theirEnd) : inside && theirEnd + w.len < mineEnd;
        if (follow) {
          const a = this.follow(v, Math.max(mineEnd - theirEnd - w.len, 0.5), w.v);
          // przed strefą łączenia wystarczy zdążyć się zatrzymać
          limit(dIn > 1 ? Math.max(a, -(v.v * v.v) / (2 * (dIn - 0.5)) - 0.3) : a);
        }
        continue;
      }
      if (!theyFirst && !(inside && dIn > 0.5)) continue;
      if (dIn > 0) {
        const tClear = timeTo(k.b1 + w.len - e.prog, w.v, w.spec.a, 8), tArr = timeTo(dIn, v.v, v.spec.a, 10);
        if (tClear + 0.4 > tArr) stopAt(dIn - 1.2);
      }
    }
  }

  private release(v: Veh, c: Conn) {
    v.res = v.res.filter((r) => r.c !== c);
    const l = this.nodeRes.get(c.node)!, i = l.findIndex((r) => r.veh === v && r.c === c);
    if (i >= 0) l.splice(i, 1);
  }

  /** Prośba o wjazd na skrzyżowanie; d = odległość do linii. */
  private ask(v: Veh, c: Conn, d: number): boolean {
    if (c.signal) {
      const lt = this.signals.get(c.node)!.light(c.key);
      if (lt === 'r') return false;
      if (lt === 'y' && (v.v * v.v) / (2 * Math.max(d - 0.5, 0.1)) < 3.2) return false;
    } else if (c.stop && !v.stopped) { if (v.v < 0.4 && d < 4) v.stopped = true; else return false; }
    const list = this.nodeRes.get(c.node)!, tgt = this.lanes[c.to.id];
    const onRing = c.from.dir.seg.ring !== undefined && c.from.dir.seg.ring === c.to.dir.seg.ring;
    if (!c.flow && !onRing) {
      // nie wjeżdżaj, jeśli nie ma gdzie zjechać
      let used = 0;
      for (const e of list) if (e.c.to === c.to && e.prog < e.c.line.len) used += e.veh.len + S0;
      const tail = tgt.vehs[tgt.vehs.length - 1];
      if (tail) { const free = tail.s - tail.len + (tail.v > 4 ? tail.v * 2.5 : tail.v * 0.8); if (free < used + v.len + 1) return false; }
      else if (used > 0 && tgt.line.len < used + v.len) return false;
      if (c.to.dir.seg.ring && !c.to.dir.fixed && !this.ringRoom(v, c)) return false; // spirala zawsze wyprowadza na zjazd, więc nie może się zapętlić
    }
    const vt = Math.max(3, Math.min(c.v[c.v.length >> 1], v.spec.vmax)), a = v.spec.a, impatience = Math.max(0.3, 1 - v.wait / 25);
    // bez świateł kierowcy przepuszczają się z zapasem, zamiast wciskać się w sekundową lukę
    const care = !c.signal && !c.flow && !onRing && c.level < 2 && !c.to.dir.seg.ring ? 1.1 : 0;
    let ahead: Set<Veh> | null = null;
    for (const k of c.conf) {
      const tIn = timeTo(d + k.a0, v.v, a, vt), tOut = timeTo(d + k.a1 + v.len, v.v, a, vt), tEnd = timeTo(d + c.line.len, v.v, a, vt);
      const wt = Math.max(3, k.o.v[k.o.v.length >> 1]);
      for (const e of list) {
        if (e.c !== k.o || e.veh === v) continue;
        const w = e.veh;
        if (e.prog - w.len > k.b1) continue;
        if (e.prog > -6 && w.still > 1 && !k.merge) return false; // ktoś utknął na środku
        const wv = Math.min(wt, w.spec.vmax);
        if (k.merge) {
          if (c.drop && e.prog < 0 && w.coop === v && this.t < w.coopT) { (ahead ??= new Set()).add(w); continue; } // wpuszcza mnie
          const wEnd = timeTo(k.o.line.len - e.prog, w.v, w.spec.a, wv);
          if (tEnd > wEnd + 0.4 + w.len / Math.max(Math.min(w.v + 3, wv), 3)) continue; // jadę za nim
          const u = Math.min(vt, Math.sqrt(v.v * v.v + 2 * a * (d + c.line.len)));
          if (e.prog < 0 && !(k.o.drop && w.still > 5) && wEnd > tEnd + Math.max(0.6, impatience) + v.len / Math.max(u, 3) + catchUp(w.v, u)) { (ahead ??= new Set()).add(w); continue; }
          // zamek błyskawiczny w korku
          if (e.prog < -1 && w.v < 7 && v.wait > 0.8 && (this.lastGrant.get(k.o) ?? 0) > (this.lastGrant.get(c) ?? 0) && -e.prog > 1.5 * w.v + 1) { (ahead ??= new Set()).add(w); continue; }
          return false;
        }
        const wIn = timeTo(k.b0 - e.prog, w.v, w.spec.a, wv), wOut = timeTo(k.b1 + w.len - e.prog, w.v, w.spec.a, wv);
        if (tIn > wOut + 0.35 + care) continue;
        if (e.prog < 0 && wIn > tOut + 1 + care) { (ahead ??= new Set()).add(w); continue; }
        return false;
      }
      if (k.pr < 0 && !this.gapOK(v, k.o, k.b0, k.merge ? tEnd + v.len / vt : tOut, (k.merge ? 1.1 : 0.9) * impatience, k.merge ? Math.min(vt, Math.sqrt(v.v * v.v + 2 * a * (d + c.line.len))) : 0)) return false;
    }
    const r: Res = { veh: v, c, prog: -d, t: this.t, ahead };
    list.push(r); v.res.push(r); v.wait = 0;
    this.lastGrant.set(c, this.t);
    return true;
  }

  /** Na rondo wjeżdża się tylko wtedy, gdy na pierścieniu zostaje dość luk, żeby auta zawsze mogły jechać dalej. */
  private ringRoom(v: Veh, c: Conn): boolean {
    const ring = c.to.dir.seg.ring, unit = (w: Veh) => w.len + S0, seen = new Set<Veh>([v]);
    let room = 0, busy = unit(v);
    const add = (w: Veh) => { if (!seen.has(w)) { seen.add(w); busy += unit(w); } };
    for (const d of this.built.dirs.values()) {
      if (d.seg.ring !== ring) continue;
      const l = d.lanes[Math.min(c.to.idx, d.lanes.length - 1)];
      room += l.line.len;
      this.lanes[l.id].vehs.forEach(add);
      for (const q of l.feeders) if (q.from.dir.seg.ring === ring && q.from.idx === l.idx) { room += q.line.len; this.conns[q.id].vehs.forEach(add); }
      for (const e of this.nodeRes.get(d.from)!) if (e.c.to === l) add(e.veh);
    }
    return busy <= Math.max(room * RING_FILL, 12);
  }

  /** Czy nikt z pierwszeństwem nie dojedzie do strefy konfliktu przed upływem czasu tout + margin. */
  private gapOK(v: Veh, o: Conn, b0: number, tout: number, margin: number, vEnd: number): boolean {
    if (o.signal && this.signals.get(o.node)!.light(o.key) === 'r') return true;
    const horizon = tout + margin;
    const bad = (w: Veh, dist: number) => {
      if (w.res.some((r) => r.c === o)) return false; // już rozpatrzony
      const extra = vEnd ? catchUp(w.v, vEnd) : 0;
      return timeTo(dist + b0, w.v, w.spec.a, Math.max(w.v, 6)) < horizon + extra;
    };
    const visit = (l: LaneB, dist: number, depth: number): boolean => {
      const lk = this.lanes[l.id];
      for (const w of lk.vehs) {
        const D = dist + l.line.len - w.s;
        if (D > 300 || (w.coop === v && this.t < w.coopT)) return true;
        if (w.v < 0.4 && w.wait > 1.2 && !w.res.length) return true; // stoi na linii i czeka, a za nim cała kolejka
        if (depth === 0) { if (w.nc === o && bad(w, D)) return false; }
        else if (this.goesVia(w, o) && bad(w, D)) return false;
      }
      if (dist + l.line.len > 45 || depth > 2) return true;
      for (const f of l.feeders) {
        for (const w of this.conns[f.id].vehs) if (this.goesVia(w, o) && bad(w, dist + l.line.len + f.line.len - w.s)) return false;
        if (f.level >= 1 && !visit(f.from, dist + l.line.len + f.line.len, depth + 1)) return false;
      }
      return true;
    };
    return visit(o.from, 0, 0);
  }

  private goesVia(w: Veh, o: Conn) {
    const i = w.route.dirs.indexOf(o.from.dir.key, w.ri);
    return i >= 0 && w.route.dirs[i + 1] === o.to.dir.key;
  }

  // ---- ruch ----
  private move(v: Veh) {
    if (v.gone) return;
    const nv = Math.max(0, v.v + v.acc * DT), ds = (v.v + nv) * 0.5 * DT;
    v.v = nv; v.s += ds;
    if (v.lat) { const k = Math.min(Math.abs(v.lat), Math.max(0.6, Math.min(v.v * 0.12, 1.6)) * DT * 1.1); v.lat -= Math.sign(v.lat) * k; if (Math.abs(v.lat) < 0.01) v.lat = 0; }
    for (let i = v.res.length - 1; i >= 0; i--) { const r = v.res[i]; r.prog += ds; if (r.prog - v.len > r.c.line.len + 1) this.release(v, r.c); }
    v.still = v.v < 0.15 ? v.still + DT : 0;
    while (v.s > v.link.line.len) {
      const l = v.link;
      if (l.lane) {
        if (v.ri >= v.route.dirs.length - 1) { this.finish(v); return; }
        const c = v.res.find((r) => r.c.from === l.lane)?.c ?? v.nc;
        if (!c || c.from !== l.lane || ((c.conf.length || c.signal || c.stop) && !v.res.some((r) => r.c === c))) { v.s = l.line.len; v.v = 0; break; }
        this.enter(v, this.conns[c.id]); v.ri++;
      } else { this.enter(v, this.lanes[l.conn!.to.id]); v.nc = null; v.stopped = false; v.wait = 0; }
    }
    if (v.still > 12 || (v.still > 4 && !v.nc && v.link.lane?.conns[0]?.flow)) this.unstick(v);
  }

  private enter(v: Veh, to: Link) {
    const from = v.link;
    from.vehs.splice(from.vehs.indexOf(v), 1);
    from.out = v;
    v.s -= from.line.len;
    v.trail.push(from.line); if (v.trail.length > 5) v.trail.shift();
    v.link = to;
    let i = to.vehs.length;
    while (i > 0 && to.vehs[i - 1].s < v.s) i--;
    to.vehs.splice(i, 0, v);
  }

  private finish(v: Veh) { if (v.lost) this.missed++; else { this.done[v.od]++; this.arrived++; } this.drop(v); }

  private drop(v: Veh) {
    v.gone = true;
    v.link.vehs.splice(v.link.vehs.indexOf(v), 1);
    for (const r of v.res.slice()) this.release(v, r.c);
  }

  private unstick(v: Veh) {
    const l = v.link.lane;
    // kierowca na złym pasie jedzie dalej i szuka innej drogi
    if (l && !v.nc && v.ri < v.route.dirs.length - 1 && l.line.len - v.s < 25 && l.conns.length) {
      const dest = this.demand[v.od].to;
      let best: Conn | null = null, bc = Infinity;
      for (const c of l.conns) { const t = this.router.timeTo(c.to.dir.key, dest); if (t < bc) { bc = t; best = c; } }
      if (best) {
        const rest = this.router.route(best.to.dir.key, dest);
        if (rest) { v.route = this.router.info([...v.route.dirs.slice(0, v.ri + 1), ...rest.dirs]); v.nc = null; v.still = 0; return; }
      }
      // przegapiony zjazd bez możliwości powrotu: wyjeżdża najbliższą drogą z mapy
      if (l.conns[0].flow) {
        const c = l.conns[0];
        let out: Route | undefined, bt = Infinity;
        for (const d of new Set(this.demand.map((q) => q.to))) { const t = this.router.timeTo(c.to.dir.key, d); if (t < bt) { const r = this.router.route(c.to.dir.key, d); if (r) { bt = t; out = r; } } }
        if (out) { v.route = this.router.info([...v.route.dirs.slice(0, v.ri + 1), ...out.dirs]); v.lost = true; v.nc = null; v.still = 0; return; }
      }
    }
    const inside = !l || !!l.dir.seg.ring || !v.nc;
    if (v.still > (inside ? 120 : 420)) { this.removed++; this.drop(v); }
  }

  // ---- zmiana pasa ----
  private laneChange(v: Veh) {
    const l = v.link.lane;
    if (!l || l.dir.lanes.length < 2 || v.lat) return;
    const rt = v.route, k = v.ri, cont = rt.cont[k], cost = rt.cost[k], left = l.line.len - v.s;
    if (!cont) return;
    const mine = cost[l.idx], needs = cont[l.idx] > mine;
    v.blink = 0;
    const res = v.res.find((r) => r.c.from === l);
    if (res && !res.c.flow && left < 25) return;
    if (this.t - v.lcT < (needs ? 1 : 5)) return;
    const curA = v.acc, polite = left < 260 && !needs && this.rampBusy(l);
    let pick: LaneB | null = null, gain = 0;
    for (const s of [-1, 1]) {
      const o = l.dir.lanes[l.idx + s];
      if (!o) continue;
      const need = mine - cost[o.idx]; // >0: w tamtą stronę trzeba jechać
      const must = needs && cost[o.idx] < Infinity && (cont[o.idx] <= mine || cost[o.idx] < cont[l.idx]) && this.toward(cont, l.idx, s);
      if (!must && (cont[o.idx] > cont[l.idx] || left < 25 || l.dir.seg.ring)) continue;
      const lk = this.lanes[o.id], sp = v.s * (o.line.len / l.line.len);
      let i = 0;
      while (i < lk.vehs.length && lk.vehs[i].s > sp) i++;
      let lead: Veh | undefined = lk.vehs[i - 1], fol: Veh | undefined = lk.vehs[i];
      let gl = lead ? lead.s - lead.len - sp : 1e3, gf = fol ? sp - v.len - fol.s : 1e3;
      if (!fol) { // kto nadjeżdża zza węzła
        for (const f of o.feeders) {
          const cl = this.conns[f.id], fl = this.lanes[f.from.id];
          const w = cl.vehs[0] ?? fl.vehs.find((q) => q.nc === f || !q.nc);
          if (!w || w === v) continue;
          const g = sp - v.len + (w.link === cl ? f.line.len : f.line.len + fl.line.len) - w.s;
          if (g < gf) { gf = g; fol = w; }
        }
      }
      if (!lead) for (const c of o.conns) {
        const w = this.conns[c.id].vehs.at(-1) ?? this.lanes[c.to.id].vehs.at(-1);
        if (!w || w === v) continue;
        const g = o.line.len - sp + w.s - w.len + (w.link.conn ? 0 : c.line.len);
        if (g < gl) { gl = g; lead = w; }
      }
      const urgent = must && left < 60 + v.v * 4, bs = urgent ? 3.6 : must ? 2.6 : 2;
      if (must) v.blink = s;
      const aMe = lead ? this.follow(v, gl, lead.v) : v.spec.a, aF = fol ? this.follow(fol, gf, v.v) : 0;
      const ok = gl > 1 && gf > 1 + 0.25 * v.v * (fol && fol.v > v.v ? 1 : 0.4) && aMe > -bs && aF > -bs;
      if (!ok) {
        if (l.conns[0]?.drop) {
          // pas włączania: dopasuj prędkość do luki za autem obok, a jadący z tyłu wpuszcza jedno auto (suwak)
          if (lead && gl < 60 && lead.v < v.v + 2) { v.coop = lead; v.coopT = this.t + 0.8; }
          const w = fol && fol.link.lane?.dir === l.dir ? fol : undefined, ahead = v.link.vehs[v.link.vehs.indexOf(v) - 1];
          if (w && w.v < v.v + 7 && (w.let !== l.dir.key || w.coop === v) && !(ahead && ahead.s < (lead ? lead.s : 1e9) && ahead.link === v.link && ahead.s - v.s < 40 && w.coop === ahead && this.t < w.coopT)) { w.coop = v; w.coopT = this.t + 0.8; w.let = l.dir.key; }
        } else if (must && fol && left < 250) { fol.coop = v; fol.coopT = this.t + 1; }
        // pojazd obok jest dokładnie na wysokości – przyhamuj lekko, żeby wejść za niego
        if (urgent && gl <= 0.8 && lead && v.v > 2) v.acc = Math.min(v.acc, -1);
        continue;
      }
      const g = must ? 100 + need : aMe - Math.max(curA, -4) - 0.35 * Math.max(0, -aF) - 0.35 - (res ? 0.3 : 0) + (polite && !this.rampBusy(o) ? 1.2 : 0);
      if (g > gain) { gain = g; pick = o; }
    }
    if (!pick) return;
    if (res) { if (res.prog > -8) return; this.release(v, res.c); }
    const lk = this.lanes[pick.id], sp = v.s * (pick.line.len / l.line.len);
    v.link.vehs.splice(v.link.vehs.indexOf(v), 1);
    let i = 0;
    while (i < lk.vehs.length && lk.vehs[i].s > sp) i++;
    lk.vehs.splice(i, 0, v);
    // jadący z tyłu tracą zgodę na wjazd, bo ktoś jest teraz przed nimi
    for (let j = i + 1; j < lk.vehs.length; j++) { const w = lk.vehs[j], r = w.res.find((q) => q.c.from === pick); if (!r) break; this.release(w, r.c); }
    v.lat = (l.idx - pick.idx) * 3.4; v.blink = pick.idx - l.idx;
    v.link = lk; v.s = sp; v.nc = null; v.lcT = this.t;
  }

  /** Czy z łącznicy zbliża się ktoś, kto włączy się w ten pas – uprzejmy kierowca zjeżdża na sąsiedni. */
  private rampBusy(l: LaneB): boolean {
    const joining = (a?: LaneB) => !!a && !!a.conns[0]?.drop && (this.lanes[a.id].vehs.length > 0 || a.feeders.some((f) => { const k = this.lanes[f.from.id], w = k.vehs[0]; return !!w && k.line.len - w.s < 120; }));
    if (joining(l.dir.lanes[l.idx + 1])) return true;
    for (const c of l.conns) if (c.flow && joining(c.to.dir.lanes[c.to.idx + 1])) return true;
    for (const c of l.conns) if (c.flow) for (const k of c.conf) if (k.merge && k.pr > 0) {
      const lk = this.lanes[k.o.from.id], w = lk.vehs[0];
      if (w && lk.line.len - w.s < 120) return true;
    }
    return false;
  }

  private toward(cont: number[], i: number, s: number) {
    let b = -1, bc = Infinity;
    cont.forEach((c, j) => { const k = c + Math.abs(i - j); if (k < bc) { bc = k; b = j; } });
    return Math.sign(b - i) === s;
  }

  // ---- położenie do rysowania ----
  /** Punkt leżący back metrów za przodem pojazdu. */
  pointAt(v: Veh, back: number, out: number[]) {
    let s = v.s - back, line = v.link.line;
    for (let i = v.trail.length - 1; s < 0 && i >= 0; i--) { line = v.trail[i]; s += line.len; }
    line.point(s, out);
    if (v.lat) { const [dx, dz] = line.dir(s); out[0] += -dz * v.lat; out[2] += dx * v.lat; }
  }
}
