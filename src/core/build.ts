import { expand, mainPair, smooth, srcId } from './aux';
import { ROADS, type RoadClass } from './catalog';
import { alignment, clamp, heightProfile, normAngle, type Path } from './curve';
import { Line } from './line';
import type { Network } from './network';
import { defaultProgram } from './signals';
import { turboShifts } from './turbo';
import { autoArrows, classify } from './turns';
import { L, R, S, type RNode, type Seg, type Turn } from './types';

export interface SegGeom { seg: Seg; cls: RoadClass; path: Path; h: (s: number) => number; len: number; cutA: number; cutB: number; /** krawędzie jezdni z poboczem względem osi, + = prawo a→b */ left: number; right: number; /** rondo turbinowe: przesunięcie jezdni na zewnątrz w punkcie s */ shift?: (s: number) => number }
export interface Arm {
  seg: Seg; end: 0 | 1; /** kąt na zewnątrz */ ang: number; ux: number; uz: number;
  inDir?: Dir; outDir?: Dir; nIn: number; nOut: number;
  /** szerokość na prawo / lewo od osi, patrząc na zewnątrz */ wr: number; wl: number;
  cut: number; ox: number; oz: number; ramp: boolean; level: number; stop: boolean;
}
export interface Dir { key: number; seg: Seg; rev: boolean; from: number; to: number; lanes: LaneB[]; vlim: number; len: number; outs: Conn[]; /** pasy rozdzielone separatorem, bez zmiany pasa */ fixed?: boolean; /** kierunki, które da się tu wybrać strzałkami */ avail?: number; /** wjazd łącznicą na jezdnię główną */ joins?: boolean }
export interface LaneB { id: number; dir: Dir; idx: number; line: Line; v: Float32Array; conns: Conn[]; feeders: Conn[]; mask: number; turns: number; /** kierunki, w których pas prowadzi za rondem turbinowym */ guide?: number }
export interface Conflict { o: Conn; a0: number; a1: number; b0: number; b1: number; merge: boolean; /** -1 ustępuję, 1 mam pierwszeństwo, 0 kto pierwszy */ pr: -1 | 0 | 1 }
export interface Conn { id: number; node: number; from: LaneB; to: LaneB; turn: Turn; line: Line; v: Float32Array; key: string; conf: Conflict[]; sib: { o: Conn; div: number }[]; level: number; stop: boolean; signal: boolean; flow: boolean; /** pas włączania się kończy: tu wjeżdża tylko ten, kto nie zdążył zmienić pasa */ drop?: boolean }
export interface NodeB { node: RNode; arms: Arm[]; kind: 'flow' | 'cross' | 'end'; main?: [Arm, Arm]; conns: Conn[] }
export interface Built { segs: Map<number, SegGeom>; nodes: Map<number, NodeB>; dirs: Map<number, Dir>; lanes: LaneB[]; conns: Conn[]; /** część odcinka gracza, którą kierunek a→b dojeżdża do węzła b */ last: Map<number, number> }

export const ALAT = 3, BRAKE = 2.2;
export const dirKey = (seg: number, rev: boolean) => seg * 2 + (rev ? 1 : 0);

export function laneOffset(seg: Seg, rev: boolean, i: number): number {
  const c = ROADS[seg.type];
  if (!seg.r.length) return (i - (seg.f.length - (seg.auxF ?? 0) - 1) / 2) * c.laneW;
  const off = c.median / 2 + (i + 0.5) * c.laneW;
  return rev ? -off : off;
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

export function build(src: Network): Built {
  const net = expand(src);
  const segs = new Map<number, SegGeom>(), nodes = new Map<number, NodeB>(), dirs = new Map<number, Dir>();
  const lanes: LaneB[] = [], conns: Conn[] = [];

  for (const node of net.nodes.values()) nodes.set(node.id, { node, arms: [], kind: 'end', conns: [] });

  // węzły rond turbinowych: wartość mówi, czy zaczyna się tu nowy pas wewnętrzny
  const turbo = new Map<number, boolean>();
  for (const r of net.rings.values()) if (r.turbo) { const sh = turboShifts(net, r.id); for (const s of net.segs.values()) if (s.ring === r.id && net.arms(s.b).some((a) => a.ring !== r.id)) turbo.set(s.b, sh.has(s.b)); }

  // 1. ramiona węzłów
  for (const seg of net.segs.values()) {
    const cls = ROADS[seg.type], path = net.geom(seg).path, two = seg.r.length > 0;
    const right = two ? cls.median / 2 + seg.f.length * cls.laneW + cls.shoulder : (seg.f.length + (seg.auxF ?? 0)) * cls.laneW / 2 + cls.shoulder;
    const left = two ? cls.median / 2 + seg.r.length * cls.laneW + cls.shoulder : right - (seg.auxF ?? 0) * cls.laneW;
    const p0 = path.at(0), p1 = path.at(path.length);
    const mk = (end: 0 | 1): Arm => {
      const ux = end ? -p1.dx : p0.dx, uz = end ? -p1.dz : p0.dz;
      return { seg, end, ux, uz, ang: Math.atan2(uz, ux), nIn: end ? seg.f.length : seg.r.length, nOut: end ? seg.r.length : seg.f.length, wr: end ? left : right, wl: end ? right : left, cut: 1, ox: 0, oz: 0, ramp: false, level: 1, stop: false };
    };
    const A = mk(0), B = mk(1), out = seg.ring && turbo.get(seg.b) ? cls.laneW : 0;
    B.wr -= out; B.wl += out; // spirala: na końcu odcinka jezdnia jest o pas dalej od środka ronda
    nodes.get(seg.a)!.arms.push(A);
    nodes.get(seg.b)!.arms.push(B);
    segs.set(seg.id, { seg, cls, path, h: () => 0, len: path.length, cutA: 0, cutB: 0, left, right });
  }

  // 2. rodzaj węzła, przesunięcia łącznic, cofnięcia
  const slope = new Map<Arm, number>();
  for (const nb of nodes.values()) {
    nb.arms.sort((a, b) => a.ang - b.ang);
    const n = nb.arms.length;
    if (n < 2) { for (const a of nb.arms) a.cut = 0; continue; }
    nb.kind = 'cross';
    const best = mainPair(nb.arms);
    if (best) {
      const [p, q] = best;
      const rest = nb.arms.filter((a) => a !== p && a !== q);
      if (smooth(nb.arms, best) && !nb.node.signals && !turbo.has(nb.node.id)) {
        nb.kind = 'flow'; nb.main = best;
        attach(nb, p, q, rest);
      } else if (p.seg.ring && p.seg.ring === q.seg.ring) nb.main = best;
    }
    if (nb.kind === 'flow') {
      const [p, q] = nb.main!, dev = Math.PI - Math.abs(normAngle(p.ang - q.ang));
      const same = p.seg.f.length === q.seg.f.length && p.seg.r.length === q.seg.r.length || (p.nIn === q.nOut && p.nOut === q.nIn);
      const base = n > 2 ? 9 : same ? 0.3 : p.seg.auxF || p.seg.auxR || q.seg.auxF || q.seg.auxR ? 24 : 13; // pas dodatkowy zaczyna się i kończy długim klinem
      const bend = Math.max(p.wl, p.wr) * Math.tan(dev / 2) * 1.3 + (dev > 0.05 ? 2 : 0);
      for (const a of nb.arms) a.cut = Math.max(base, bend);
      const hp = (a: Arm) => { const s = a.seg, g = net.geom(s), L0 = g.path.length; const o = net.nodes.get(a.end ? s.a : s.b)!; const near = s.bends.length ? (a.end ? s.bends[s.bends.length - 1] : s.bends[0]) : undefined;
        if (near) { const vs = a.end ? L0 - g.path.vertexS[g.path.vertexS.length - 1] : g.path.vertexS[0]; if (vs > 5) return (near.h - nb.node.h) / vs; }
        return (o.h - nb.node.h) / L0; };
      const sp = hp(p), sq = hp(q);
      // pochylenie wzdłuż P→Q; zero, gdy węzeł jest lokalnym szczytem lub dołem
      const along = -sp * sq > 0 ? Math.sign(sq) * Math.min(Math.abs(sp), Math.abs(sq)) : 0;
      slope.set(p, -along); slope.set(q, along);
      const dx = q.ux - p.ux, dz = q.uz - p.uz, dl = Math.hypot(dx, dz) || 1;
      for (const a of nb.arms) if (a !== p && a !== q) slope.set(a, (along * (a.ux * dx + a.uz * dz)) / dl);
    } else {
      const cr = nb.node.cr ?? (nb.main ? 6 : 7);
      nb.arms.forEach((a, i) => {
        const b = nb.arms[(i + 1) % n];
        let d = b.ang - a.ang;
        if (d <= 0) d += 2 * Math.PI;
        if (n === 2 && a === b) return;
        if (d > Math.PI - 0.06) { a.cut = Math.max(a.cut, 2); b.cut = Math.max(b.cut, 2); return; }
        const wi = a.wr, wj = b.wl, sn = Math.sin(d), t = Math.min(cr / Math.tan(d / 2), 22);
        a.cut = Math.max(a.cut, clamp((wj + wi * Math.cos(d)) / sn + t, 2, 42));
        b.cut = Math.max(b.cut, clamp((wi + wj * Math.cos(d)) / sn + t, 2, 42));
      });
    }
  }

  // 3. ostateczna geometria odcinków
  const armOf = (seg: Seg, end: 0 | 1) => nodes.get(end ? seg.b : seg.a)!.arms.find((a) => a.seg === seg && a.end === end)!;
  for (const g of segs.values()) {
    const { seg } = g, A = armOf(seg, 0), B = armOf(seg, 1), pts = net.points(seg).map((p) => ({ ...p }));
    pts[0].x += A.ox; pts[0].z += A.oz;
    pts[pts.length - 1].x += B.ox; pts[pts.length - 1].z += B.oz;
    if (seg.bends.length && Math.hypot(A.ox - B.ox, A.oz - B.oz) < 0.6 && Math.hypot(A.ox, A.oz) > 0.1 && seg.bends.length === 1) { pts[1].x += A.ox; pts[1].z += A.oz; }
    g.path = alignment(pts, pts.map((p) => p.r));
    g.len = g.path.length;
    g.h = heightProfile([0, ...g.path.vertexS, g.len], pts.map((p) => p.h), slope.get(A) ?? 0, -(slope.get(B) ?? 0));
    let ca = A.cut, cb = B.cut;
    // długi klin pasa dodatkowego nie może zjeść krótkiego odcinka, bo zabrakłoby miejsca na zmianę pasa
    const taper = (a: Arm) => { const nb = nodes.get(a.end ? seg.b : seg.a)!; return nb.kind === 'flow' && nb.arms.length === 2 && a.cut === 24; };
    if (taper(A)) ca = clamp(g.len - cb - 45, 6, ca);
    if (taper(B)) cb = clamp(g.len - ca - 45, 6, cb);
    const max = Math.max(0, g.len - 1.5);
    if (ca + cb > max) { const k = max / (ca + cb); ca *= k; cb *= k; }
    g.cutA = A.cut = ca; g.cutB = B.cut = cb;
    if (seg.ring && turbo.get(seg.b)) { const l = Math.max(0.1, g.len - ca - cb); g.shift = (s) => { const t = clamp((s - ca) / l, 0, 1); return g.cls.laneW * t * t * (3 - 2 * t); }; }
  }

  // 4. pasy
  for (const g of segs.values()) for (const rev of [false, true]) {
    const { seg, cls } = g, masks = rev ? seg.r : seg.f;
    if (!masks.length) continue;
    const dir: Dir = { key: dirKey(seg.id, rev), seg, rev, fixed: !!seg.ring && !!net.rings.get(seg.ring)?.turbo, from: rev ? seg.b : seg.a, to: rev ? seg.a : seg.b, lanes: [], vlim: (seg.v || cls.v) / 3.6, len: 0, outs: [] };
    dirs.set(dir.key, dir);
    const s0 = g.cutA, s1 = g.len - g.cutB, n = Math.max(1, Math.ceil((s1 - s0) / 2));
    masks.forEach((mask, i) => {
      const off0 = laneOffset(seg, rev, i), px: number[] = [], py: number[] = [], pz: number[] = [], ks: number[] = [];
      for (let j = 0; j <= n; j++) {
        const s = s0 + ((s1 - s0) * (rev ? n - j : j)) / n, p = g.path.at(s), off = off0 + (g.shift?.(s) ?? 0);
        px.push(p.x - p.dz * off); pz.push(p.z + p.dx * off); py.push(g.h(s));
        const r = p.k ? Math.abs(1 / p.k - off) : Infinity;
        ks.push(Number.isFinite(r) ? 1 / Math.max(r, 3) : 0);
      }
      const line = new Line(px, py, pz), v = new Float32Array(line.n);
      for (let j = 0; j < line.n; j++) v[j] = Math.min(dir.vlim, Math.sqrt(ALAT / Math.max(ks[Math.round((j / (line.n - 1)) * n)], 1e-6)));
      const lane: LaneB = { id: lanes.length, dir, idx: i, line, v, conns: [], feeders: [], mask, turns: 0 };
      dir.lanes.push(lane); lanes.push(lane);
    });
    dir.len = mean(dir.lanes.map((l) => l.line.len));
    armOf(seg, rev ? 1 : 0).outDir = dir;
    armOf(seg, rev ? 0 : 1).inDir = dir;
  }

  // 5. relacje na węzłach
  for (const nb of nodes.values()) {
    if (nb.arms.length < 2) continue;
    connectNode(nb, conns, turbo.get(nb.node.id));
  }
  for (const c of conns) { c.from.conns.push(c); c.from.dir.outs.push(c); c.to.feeders.push(c); }

  turboGuides(nodes, turbo);

  // na skrzyżowanie bez pierwszeństwa i bez świateł wjeżdża się powoli
  for (const c of conns) if (!c.flow && !c.signal && c.level < 2 && !c.from.dir.seg.ring) for (let j = 0; j < c.v.length; j++) c.v[j] = Math.min(c.v[j], 7.5);

  // 6. prędkości: hamowanie z wyprzedzeniem, łagodne wejście w niższy limit na zjazdach
  for (const l of lanes) {
    const up = l.feeders.filter((c) => c.flow).map((c) => c.from.dir.vlim), vp = up.length ? Math.max(...up) : 0;
    if (vp > l.dir.vlim) {
      const g = segs.get(l.dir.seg.id)!;
      for (let j = 0; j < l.line.n; j++) {
        const s = j * l.line.ds, p = g.path.at(l.dir.rev ? g.len - g.cutB - s : g.cutA + s);
        const curve = p.k ? Math.sqrt(ALAT / Math.abs(p.k)) : 99;
        l.v[j] = Math.min(curve, Math.max(l.dir.vlim, Math.sqrt(Math.max(0, vp * vp - 2 * BRAKE * s))));
      }
    }
  }
  const back = (v: Float32Array, ds: number, end: number) => {
    let nx = end;
    for (let j = v.length - 1; j >= 0; j--) { const lim = Math.sqrt(nx * nx + 2 * BRAKE * (j === v.length - 1 ? 0 : ds)); if (v[j] > lim) v[j] = lim; nx = v[j]; }
  };
  for (const l of lanes) back(l.v, l.line.ds, 99);
  for (const c of conns) back(c.v, c.line.ds, c.to.v[0]);

  for (const nb of nodes.values()) if (nb.node.signals && nb.conns.length) {
    const key = nb.arms.map((a) => srcId(a.seg)).sort((a, b) => a - b).join(',') + '/' + [...new Set(nb.conns.map((c) => c.key))].sort().join(',');
    if (!nb.node.prog || nb.node.prog.key !== key) nb.node.prog = defaultProgram(nb, key);
  }
  const last = new Map<number, number>();
  for (const s of net.segs.values()) if (s.src !== undefined && src.segs.get(s.src)!.b === s.b) last.set(s.src, s.id);
  return { segs, nodes, dirs, lanes, conns, last };
}

/** Ustawia łącznice przy właściwym skraju jezdni głównej. */
function attach(nb: NodeB, p: Arm, q: Arm, ramps: Arm[]) {
  let dx = q.ux - p.ux, dz = q.uz - p.uz;
  const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const nx = -dz, nz = dx; // w prawo względem P→Q
  const two = (a: Arm) => a.nIn > 0 && a.nOut > 0;
  const lw = (a: Arm) => ROADS[a.seg.type].laneW;
  const off = new Map<Arm, number>([[p, 0], [q, 0]]);
  const sideOf = (x: Arm) => { // strona względem kierunku P→Q: 1 prawa, -1 lewa
    const nearQ = Math.abs(normAngle(x.ang - q.ang)) < Math.abs(normAngle(x.ang - p.ang)), m = nearQ ? q : p;
    return Math.sign((x.ux - m.ux) * nx + (x.uz - m.uz) * nz) || 1;
  };
  const own = (a: Arm) => a.nIn + a.nOut - (two(a) ? 0 : a.seg.auxF ?? 0); // pasy bez dodatkowego, który dochodzi z prawej
  if (!two(p) && !two(q)) {
    const np = own(p), nq = own(q);
    if (np !== nq) {
      const wide = np > nq ? p : q, d = (Math.abs(np - nq) * lw(wide)) / 2;
      const fwd = p.nIn > 0 ? 1 : -1; // kierunek ruchu względem P→Q
      const right = ramps.some((r) => sideOf(r) * fwd > 0), left = ramps.some((r) => sideOf(r) * fwd < 0);
      off.set(wide, (left && !right ? -1 : 1) * fwd * d);
    }
  } else for (const [a, b] of [[p, q], [q, p]] as const) if (two(a) && !two(b)) {
    // jezdnia jednokierunkowa odchodząca od dwukierunkowej
    const withFlow = (b.nOut > 0) === (b === q) ? 1 : -1;
    off.set(b, withFlow * (ROADS[a.seg.type].median / 2 + (own(b) * lw(b)) / 2));
  }
  const lat = (a: Arm, wantIn: boolean, sg: number): number[] => { // położenia pasów w układzie ruchu sg·(P→Q)
    const cnt = wantIn ? a.nIn : a.nOut, base = off.get(a)! * sg, w = lw(a), out: number[] = [];
    for (let i = 0; i < cnt; i++) out.push(base + (two(a) ? ROADS[a.seg.type].median / 2 + (i + 0.5) * w : (i - (own(a) - 1) / 2) * w));
    return out;
  };
  for (const x of ramps) {
    x.ramp = true;
    const out = x.nOut > 0, tx = out ? x.ux : -x.ux, tz = out ? x.uz : -x.uz, sg = tx * dx + tz * dz >= 0 ? 1 : -1;
    const src = sg > 0 ? p : q, dst = sg > 0 ? q : p;
    let ref = out ? lat(src, true, sg) : lat(dst, false, sg);
    if (!ref.length) ref = out ? lat(dst, false, sg) : lat(src, true, sg);
    if (!ref.length) { off.set(x, 0); continue; }
    const n = x.nIn + x.nOut, half = ((n - 1) * lw(x)) / 2, side = sideOf(x) * sg;
    off.set(x, sg * (side > 0 ? Math.max(...ref) - half : Math.min(...ref) + half));
  }
  for (const [a, o] of off) { a.ox = nx * o; a.oz = nz * o; }
}

function armLevels(nb: NodeB) {
  const top = Math.max(...nb.arms.map((a) => ROADS[a.seg.type].rank)), low = Math.min(...nb.arms.map((a) => ROADS[a.seg.type].rank));
  for (const a of nb.arms) {
    const sign = a.end ? a.seg.signB : a.seg.signA;
    a.stop = sign === 'stop';
    if (sign === 'prio') a.level = 2;
    else if (sign === 'yield' || sign === 'stop') a.level = 0;
    else if (nb.main) a.level = nb.main.includes(a) ? 2 : 0;
    else a.level = top !== low && ROADS[a.seg.type].rank === top ? 2 : top !== low ? 0 : 1;
  }
}

function connectNode(nb: NodeB, all: Conn[], turbo?: boolean) {
  armLevels(nb);
  const flow = nb.kind === 'flow';
  const barrier = nb.arms.filter((a) => ROADS[a.seg.type].barrier && a.nIn && a.nOut);
  const through = barrier.length >= 2 ? (nb.main && barrier.includes(nb.main[0]) && barrier.includes(nb.main[1]) ? nb.main : pickThrough(barrier)) : undefined;
  const sideOK = (from: Arm, to: Arm): boolean => {
    if (!through) return true;
    const [p, q] = through, isM = (a: Arm) => a === p || a === q;
    if (isM(from) && isM(to)) return true;
    const right = (x: Arm, src: Arm, dst: Arm, near: Arm) => { // x po prawej stronie ruchu src→dst
      const dx = dst.ux - src.ux, dz = dst.uz - src.uz;
      return (x.ux - near.ux) * -dz + (x.uz - near.uz) * dx > 0;
    };
    if (isM(from)) return right(to, from, from === p ? q : p, from === p ? q : p);
    if (isM(to)) return right(from, to === p ? q : p, to, to === p ? q : p);
    return right(from, p, q, p) === right(to, p, q, p);
  };
  const used = new Map<LaneB, Conn[]>();
  const add = (from: LaneB, to: LaneB, turn: Turn, arm: Arm) => {
    if (nb.conns.some((c) => c.from === from && c.to === to)) return;
    const line = connector(from.line, to.line);
    const chordV = curveSpeed(from.line, to.line);
    const lim = Math.max(from.dir.vlim, to.dir.vlim);
    const c: Conn = { id: all.length, node: nb.node.id, from, to, turn, line, v: new Float32Array(line.n).fill(Math.min(lim, chordV)), key: `${srcId(arm.seg)}:${turn}`, conf: [], sib: [], level: arm.level, stop: arm.stop, signal: !!nb.node.signals, flow };
    all.push(c); nb.conns.push(c);
    used.set(to, [...(used.get(to) ?? []), c]);
  };

  if (turbo !== undefined) { turboNode(nb, turbo, add); conflicts(nb); return; }

  for (const arm of nb.arms) {
    const d = arm.inDir;
    if (!d) continue;
    const outs = nb.arms.filter((o) => o !== arm && o.outDir && sideOK(arm, o)).map((o) => ({ o, rel: normAngle(o.ang - arm.ang - Math.PI) })).filter((q) => Math.abs(q.rel) < 2.9);
    if (!outs.length) continue;
    const cls = classify(outs.map((q) => q.rel));
    // na rozjeździe auta same jadą tylko z prądem; ostry nawrót przez ruch trzeba włączyć strzałką
    const soft = outs.map((q) => !flow || Math.abs(q.rel) < 1.25), any = soft.some((v) => v), sharp = (i: number) => any && !soft[i], shared = (i: number) => cls.some((t, k) => t === cls[i] && !sharp(k));
    const cnt = (t: Turn) => outs.reduce((s, q, i) => s + (cls[i] === t && !sharp(i) ? q.o.nOut : 0), 0);
    const avail = cls.reduce((s, t, i) => (sharp(i) && shared(i) ? s : s | t), 0), n = d.lanes.length;
    d.avail = avail; d.joins = flow && !!nb.main && !nb.main.includes(arm);
    const auto = autoArrows(n, cnt(L), cnt(S), cnt(R), flow, !!arm.seg.ring);
    d.lanes.forEach((l, i) => { l.turns = l.mask & avail || auto[i]; });
    outs.forEach(({ o, rel }, k) => {
      const turn = cls[k], src = sharp(k) ? (shared(k) ? [] : d.lanes.filter((l) => l.mask & turn)) : d.lanes.filter((l) => l.turns & turn), tgt = o.outDir!.lanes, M = tgt.length;
      if (!src.length) return;
      if (turn === R && !flow) src.slice().reverse().forEach((l, j) => add(l, tgt[M - 1 - Math.min(j, M - 1)], turn, arm));
      else if (turn === L && !flow) src.forEach((l, j) => add(l, tgt[Math.min(j, M - 1)], turn, arm));
      else {
        // najmniejsze przesunięcie boczne z zachowaniem kolejności pasów
        const pos = (l: LaneB, end: boolean) => { const L0 = l.line, i = end ? L0.n - 1 : 0, [dx, dz] = L0.dir(end ? L0.len : 0); return [L0.x[i], L0.z[i], dx, dz]; };
        const [ox, oz, dx, dz] = pos(src[0], true);
        const latS = src.map((l) => { const [x, z] = pos(l, true); return (x - ox) * -dz + (z - oz) * dx; });
        const [tx, tz, ex, ez] = pos(tgt[0], false);
        const mid = pos(tgt[M >> 1], false);
        const ahead = (tx - ox) * dx + (tz - oz) * dz;
        // rzut wzdłuż średniego kierunku, żeby zjazd pod kątem nie przesuwał pasów
        const latT = tgt.map((l) => { const [x, z] = pos(l, false); const raw = (x - ox) * -dz + (z - oz) * dx; return raw - Math.tan(clamp(rel, -0.7, 0.7)) * ahead * 0.5; });
        void ex; void ez; void mid;
        const K = src.length; let bo = 0, bc = Infinity;
        // jezdnie dwukierunkowe mają wspólną oś, więc liczy się numer pasa od środka, a nie szerokość pasa zieleni
        const axis = flow && nb.main?.includes(arm) && nb.main.includes(o) && arm.nIn > 0 && arm.nOut > 0 && o.nIn > 0 && o.nOut > 0;
        for (let off = -Math.max(0, K - M); off <= Math.max(0, M - K); off++) {
          let c = 0;
          for (let i = 0; i < K; i++) c += axis ? Math.abs(src[i].idx - clamp(i + off, 0, M - 1)) : Math.abs(latS[i] - latT[clamp(i + off, 0, M - 1)]);
          if (c < bc - 1e-6) { bc = c; bo = off; }
        }
        src.forEach((l, i) => add(l, tgt[clamp(i + bo, 0, M - 1)], turn, arm));
      }
    });
  }
  // zwężenie: skrajny pas zanika, gdy jest czas go opuścić; tuż za światłami lepiej działa zwykły zamek
  if (flow) for (const c of nb.conns) if ((c.from.dir.seg.src !== undefined || (nb.arms.length === 2 && c.from.dir.len >= 150)) && c.from.idx >= c.to.dir.lanes.length && c.turn === S) c.drop = true;
  // wolne pasy docelowe: poszerzenie jezdni i wybór pasa przy wjeździe na rondo
  for (const arm of nb.arms) {
    const t = arm.outDir?.lanes;
    if (!t) continue;
    const ringIn = !flow && arm.seg.ring;
    for (let pass = 0; pass < t.length; pass++) for (let i = 0; i < t.length; i++) {
      const cs = used.get(t[i]);
      const near = [t[i - 1], t[i + 1]].flatMap((q) => (q ? used.get(q) ?? [] : []));
      if (flow && !cs) { const c = near.find((q) => nb.main?.some((m) => m.inDir === q.from.dir)) ?? near[0]; if (c) add(c.from, t[i], c.turn, nb.arms.find((a) => a.inDir === c.from.dir)!); }
      if (ringIn && t[i + 1]) for (const c of used.get(t[i + 1]) ?? []) {
        const src = c.from.dir;
        if (src.seg.ring || c.from.idx !== src.lanes.findIndex((l) => l.turns & c.turn)) continue;
        if (!nb.conns.some((q) => q.from.dir === src && q.to === t[i])) add(c.from, t[i], c.turn, nb.arms.find((a) => a.inDir === src)!);
      }
    }
  }
  conflicts(nb);
}

/** Pasy ronda turbinowego: skrajny zjeżdża, a przy nowym pasie wewnętrznym pozostałe przechodzą o jeden na zewnątrz. */
function turboNode(nb: NodeB, shift: boolean, add: (from: LaneB, to: LaneB, turn: Turn, arm: Arm) => void) {
  const rin = nb.arms.find((a) => a.seg.ring && a.inDir)!, rout = nb.arms.find((a) => a.seg.ring && a.outDir)!, from = rin.inDir!.lanes, to = rout.outDir!.lanes, n = from.length;
  for (const l of from) l.turns = 0;
  from.forEach((l, i) => { const k = shift ? i + 1 : i; if (k < to.length) { l.turns |= S; add(l, to[k], S, rin); } });
  for (const x of nb.arms) {
    if (x.seg.ring) continue;
    const ex = x.outDir?.lanes, en = x.inDir?.lanes;
    if (ex) for (let j = 0; j < (shift ? Math.min(n, ex.length) : 1); j++) { const l = from[n - 1 - j]; l.turns |= R; add(l, ex[ex.length - 1 - j], R, rin); }
    if (en) en.forEach((l, i) => {
      l.turns = R;
      const k = Math.max(0, to.length - en.length + i);
      for (let q = i ? k : 0; q <= k; q++) add(l, to[q], R, x);
    });
  }
}

/** Dokąd prowadzi każdy pas wlotu na rondo turbinowe; z tego powstają strzałki na jezdni. */
function turboGuides(nodes: Map<number, NodeB>, turbo: Map<number, boolean>) {
  for (const id of turbo.keys()) {
    const nb = nodes.get(id)!;
    for (const x of nb.arms) if (!x.seg.ring && x.inDir) for (const l of x.inDir.lanes) {
      const hit = new Map<Arm, number>(), seen = new Set<LaneB>(), open = l.conns.map((c) => c.to);
      while (open.length) {
        const q = open.pop()!; if (seen.has(q)) continue; seen.add(q);
        if (!q.dir.seg.ring) { const at = nodes.get(q.dir.from)!, o = at.arms.find((a) => a.outDir === q.dir)!; if (at !== nb) hit.set(o, normAngle(o.ang - x.ang - Math.PI)); continue; }
        if (q.dir.to !== id) for (const c of q.conns) open.push(c.to);
      }
      const all = [...nodes.values()].filter((m) => m !== nb && turbo.has(m.node.id)).flatMap((m) => m.arms.filter((a) => !a.seg.ring && a.outDir && a !== x && a.outDir !== undefined && m.arms.some((r) => r.seg.ring === nb.arms.find((e) => e.seg.ring)!.seg.ring)));
      const cls = classify(all.map((o) => normAngle(o.ang - x.ang - Math.PI)));
      l.guide = all.reduce((m, o, i) => (hit.has(o) ? m | cls[i] : m), 0);
    }
  }
}

function pickThrough(b: Arm[]): [Arm, Arm] {
  let best: [Arm, Arm] = [b[0], b[1]], bd = Infinity;
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const d = Math.PI - Math.abs(normAngle(b[i].ang - b[j].ang)); if (d < bd) { bd = d; best = [b[i], b[j]]; } }
  return best;
}

function connector(a: Line, b: Line): Line {
  const i = a.n - 1, [ux, uz] = a.dir(a.len), [vx, vz] = b.dir(0);
  const x0 = a.x[i], y0 = a.y[i], z0 = a.z[i], x1 = b.x[0], y1 = b.y[0], z1 = b.z[0];
  const chord = Math.hypot(x1 - x0, z1 - z0), d = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
  const k = d < 0.02 ? chord / 3 : Math.min((chord * (2 / 3) * Math.tan(d / 4)) / Math.sin(d / 2), chord);
  const n = Math.max(1, Math.ceil(chord / 1.2)), px: number[] = [], py: number[] = [], pz: number[] = [];
  for (let j = 0; j <= n; j++) {
    const t = j / n, m = 1 - t, c0 = m * m * m, c1 = 3 * m * m * t, c2 = 3 * m * t * t, c3 = t * t * t;
    px.push(c0 * x0 + c1 * (x0 + ux * k) + c2 * (x1 - vx * k) + c3 * x1);
    pz.push(c0 * z0 + c1 * (z0 + uz * k) + c2 * (z1 - vz * k) + c3 * z1);
    py.push(y0 + (y1 - y0) * t);
  }
  return new Line(px, py, pz, 1);
}

function curveSpeed(a: Line, b: Line): number {
  const i = a.n - 1, [ux, uz] = a.dir(a.len), [vx, vz] = b.dir(0);
  const chord = Math.hypot(b.x[0] - a.x[i], b.z[0] - a.z[i]), d = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
  return d < 0.05 ? 99 : Math.max(2.5, Math.sqrt((ALAT * chord) / (2 * Math.sin(d / 2))));
}

function conflicts(nb: NodeB) {
  const cs = nb.conns, armOf = new Map(nb.arms.filter((a) => a.inDir).map((a) => [a.inDir!, a]));
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j];
    if (a.from === b.from) {
      let div = Math.min(a.line.len, b.line.len);
      const p = [0, 0, 0], q = [0, 0, 0];
      for (let s = 0; s < div; s += 1) { a.line.point(s, p); b.line.point(s, q); if (Math.hypot(p[0] - q[0], p[2] - q[2]) > 2.3) { div = s; break; } }
      a.sib.push({ o: b, div }); b.sib.push({ o: a, div });
      continue;
    }
    const merge = a.to === b.to, lim = (a.from.dir === b.from.dir ? 2.0 : 2.35) ** 2;
    let a0 = Infinity, a1 = -1, b0 = Infinity, b1 = -1;
    for (let u = 0; u < a.line.n; u++) for (let v = 0; v < b.line.n; v++) {
      const dx = a.line.x[u] - b.line.x[v], dz = a.line.z[u] - b.line.z[v];
      if (dx * dx + dz * dz < lim) { if (u < a0) a0 = u; if (u > a1) a1 = u; if (v < b0) b0 = v; if (v > b1) b1 = v; }
    }
    if (a1 < 0) { if (!merge) continue; a0 = a.line.n - 1; b0 = b.line.n - 1; }
    const A0 = a0 * a.line.ds, B0 = b0 * b.line.ds, A1 = merge ? a.line.len : a1 * a.line.ds, B1 = merge ? b.line.len : b1 * b.line.ds;
    const pr = priority(a, b, armOf.get(a.from.dir)!, armOf.get(b.from.dir)!);
    a.conf.push({ o: b, a0: A0, a1: A1, b0: B0, b1: B1, merge, pr });
    b.conf.push({ o: a, a0: B0, a1: B1, b0: A0, b1: A1, merge, pr: (-pr || 0) as -1 | 0 | 1 });
  }
}

/** 1 gdy a ma pierwszeństwo przed b, -1 gdy ustępuje, 0 gdy decyduje kolejność. */
function priority(a: Conn, b: Conn, A: Arm, B: Arm): -1 | 0 | 1 {
  if (A === B) return a.drop === b.drop ? 0 : a.drop ? -1 : 1;
  if (!a.signal && A.level !== B.level) return A.level > B.level ? 1 : -1;
  const rel = normAngle(B.ang - A.ang); // B po prawej stronie A, gdy patrzymy na zewnątrz: rel > 0
  const oncoming = Math.abs(Math.abs(rel) - Math.PI) < 0.8;
  if (oncoming) {
    if (a.turn === L && b.turn !== L) return -1;
    if (b.turn === L && a.turn !== L) return 1;
    return 0;
  }
  if (a.signal) return 0;
  // reguła prawej ręki: ramię po prawej kierowcy leży pod kątem ang - 90° patrząc na zewnątrz
  return rel < 0 ? -1 : 1;
}
