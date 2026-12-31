import { describe, expect, it } from 'vitest';
import { allAux, AUX, auxInfo, auxSpans, auxSpot, auxSpots, auxWhy, expand, freshAux } from '../src/core/aux';
import { build } from '../src/core/build';
import { Network, type DrawPoint } from '../src/core/network';
import type { RoadType, Seg } from '../src/core/types';
import { signRoad } from '../src/core/sign';
import { CapacityTest } from '../src/sim/capacity';
import { Sim, type Demand } from '../src/sim/sim';
import { overlaps } from './util';

const P = (x: number, z: number, h = 0): DrawPoint => ({ x, z, h });
function road(n: Network, type: RoadType, f: number, r: number, ...pts: DrawPoint[]) { const q = n.addRoad(pts, { type, f, r }); if (!q.ok) throw new Error(q.err); return q.segs; }
const ramps = (n: Network) => [...n.segs.values()].filter((s) => s.type === 'lacznica' && !s.r.length);
const at = (n: Network, x: number, z: number) => [...n.nodes.values()].find((q) => Math.hypot(q.x - x, q.z - z) < 2)!.id;
/** Ekspresówka zachód-wschód; wjazd w x = 0 i opcjonalnie zjazd w x = d, oba po południowej stronie. */
function net(d = 0, main: RoadType = 'ekspres') {
  const n = new Network(); road(n, main, 2, 2, P(-700, 0), P(900, 0)); road(n, 'lacznica', 1, 0, P(-140, 160), P(-90, 30), P(0, 0));
  if (d) road(n, 'lacznica', 1, 0, P(d, 0), P(d + 90, 30), P(d + 140, 160));
  return n;
}
const entry = (n: Network) => ramps(n)[0], exit = (n: Network) => ramps(n)[1];

describe('pasy włączania i wyłączania', () => {
  it('miejsce na pas jest tylko z prawej strony drogi, każdego rodzaju', () => {
    const n = net(400); expect(auxSpot(n, entry(n), 1)?.kind).toBe('in'); expect(auxSpot(n, exit(n), 0)?.kind).toBe('out');
    expect(auxSpot(n, entry(n), 0)).toBeUndefined();
    for (const t of ['ulica', 'aleja', 'lacznica'] as const) { const m = net(0, t); expect(auxSpot(m, entry(m), 1)?.kind).toBe('in'); }
    const lone = new Network(); road(lone, 'ekspres', 2, 0, P(-500, 0), P(500, 0)); road(lone, 'lacznica', 1, 0, P(-140, -160), P(-90, -30), P(0, 0)); expect(auxSpot(lone, entry(lone), 1)).toBeUndefined();
  });

  it('nowa łącznica dostaje pasy sama, chyba że ma już własny pas', () => {
    const n = net(); const undo = freshAux(n, new Map()); expect(entry(n).auxB).toBe(AUX.in); expect(entry(n).auxA).toBeUndefined();
    undo(); expect(entry(n).auxB).toBeUndefined(); freshAux(n, auxSpots(n)); expect(entry(n).auxB).toBeUndefined(); // usuniętego pasa nie dodaje drugi raz
    const own = new Network(); road(own, 'ekspres', 2, 2, P(-700, 0), P(0, 0)); road(own, 'ekspres', 3, 2, P(0, 0), P(300, 0)); road(own, 'ekspres', 2, 2, P(300, 0), P(700, 0)); road(own, 'lacznica', 1, 0, P(-140, 160), P(-90, 30), P(0, 0));
    allAux(own); expect(entry(own).auxB).toBeUndefined();
  });

  it('z łącznicy jedzie się tylko z prądem, a skręt przez ruch trzeba włączyć', () => {
    for (const t of ['krajowa', 'lacznica', 'ekspres'] as const) {
      const n = net(0, t), to = () => [...new Set(build(n).dirs.get(entry(n).id * 2)!.lanes.flatMap((l) => l.conns.map((c) => c.to.dir.to)))], W = at(n, -700, 0), E = at(n, 900, 0); expect(to()).toEqual([E]);
      const av = build(n).dirs.get(entry(n).id * 2)!.avail!; expect(av).toBe(t === 'ekspres' ? 2 : 3); entry(n).f = [3]; expect(to().includes(W)).toBe(t !== 'ekspres'); entry(n).f = [1]; if (t !== 'ekspres') expect(to()).toEqual([W]);
    }
  });
  it('mówi, dlaczego pasa nie da się dodać', () => {
    const n = net(), why = (m: Network) => auxWhy(m, entry(m), 1); expect(why(n)).toBeUndefined(); expect(auxWhy(n, entry(n), 0)).toBeUndefined();
    n.nodes.get(entry(n).b)!.signals = true; expect(why(n)).toContain('światłami');
    const steep = new Network(); road(steep, 'krajowa', 2, 2, P(-500, 0), P(500, 0)); road(steep, 'lacznica', 1, 0, P(0, 160), P(0, 0)); expect(why(steep)).toContain('łagodnego');
    const left = new Network(); road(left, 'ekspres', 2, 0, P(-500, 0), P(500, 0)); road(left, 'lacznica', 1, 0, P(-140, -160), P(-90, -30), P(0, 0)); expect(why(left)).toContain('prawej');
  });
  it('długie zwężenie opróżnia zanikający pas, a prosto jadący trzymają swoje pasy', () => {
    for (const t of ['krajowa', 'aleja'] as const) {
      const n = new Network(); road(n, t, 3, 2, P(-500, 0), P(0, 0)); road(n, t, 2, 2, P(0, 0), P(500, 0)); const b = build(n), W = at(n, -500, 0), E = at(n, 500, 0);
      expect(b.conns.filter((c) => c.from.dir.lanes.length === 3).map((c) => [c.from.idx, c.to.idx, !!c.drop])).toEqual([[0, 0, false], [1, 1, false], [2, 1, true]]);
      const r = new CapacityTest(b, [{ from: W, to: E, q: 3600 }], { warm: 120, measure: 300, seed: 2, heavy: 0.1 }).run(); expect(r.vph).toBeGreaterThan(3000); expect(r.removed).toBe(0);
    }
  });
  it('dzieli jezdnię na części i nie zmienia sieci gracza', () => {
    const n = net(); entry(n).auxB = 220; const before = JSON.stringify(n.toJSON()), v = expand(n), b = build(n);
    expect(JSON.stringify(n.toJSON())).toBe(before);
    const parts = [...v.segs.values()].filter((s) => s.src !== undefined); expect(parts.map((s) => [s.f.length, s.r.length])).toEqual([[3, 2], [2, 2]]);
    const drops = [...b.nodes.values()].flatMap((q) => q.conns).filter((c) => c.drop); expect(drops).toHaveLength(1); expect(drops[0].from.idx).toBe(2);
    expect(b.dirs.get(b.last.get(parts[0].src!)! * 2)!.to).toBe(at(n, 900, 0));
  });

  it('łączy się ze zjazdem w pas przeplatania', () => {
    const n = net(200); entry(n).auxB = 220; const i = auxInfo(n, entry(n), 1)!; expect(i.weave).toBe(true); expect(i.len).toBeCloseTo(200, 0);
    exit(n).auxA = 160; const l = [...auxSpans(n).values()]; expect(l).toHaveLength(1); expect(l[0]).toHaveLength(1);
    expect([...build(n).nodes.values()].flatMap((q) => q.conns).some((c) => c.drop)).toBe(false);
    const far = net(500); entry(far).auxB = 220; expect(auxInfo(far, entry(far), 1)!.weave).toBe(false);
  });

  it('długość kosztuje, zapisuje się i przeżywa podział oraz odwrócenie', () => {
    const n = net(), c = n.cost(); entry(n).auxB = 100; const c1 = n.cost(); entry(n).auxB = 300; const c2 = n.cost(); expect(c1).toBeGreaterThan(c); expect(c2 - c).toBeCloseTo((c1 - c) * 3, 1);
    const m = new Network(); m.load(JSON.parse(JSON.stringify(n.toJSON()))); expect(entry(m).auxB).toBe(300); expect(m.cost()).toBeCloseTo(c2, 6);
    const raw = JSON.parse(JSON.stringify(n.toJSON())); for (const s of raw.segs as Seg[]) if (s.type === 'lacznica') Object.assign(s, { auxA: 'x', auxB: 1e9 }); m.load(raw); expect(entry(m).auxA).toBeUndefined(); expect(entry(m).auxB).toBe(AUX.max);
    n.split(entry(n).id, 60); expect(ramps(n).map((s) => s.auxB).sort()).toEqual([300, undefined]); expect(ramps(n).filter((s) => auxInfo(n, s, 1)?.len)).toHaveLength(1);
  });

  it('bramownica obejmuje także pas dodatkowy', () => {
    const n = net(), hi = () => signRoad(n, { x: 100, z: 5, h: 0, rot: 0 }, 20)!.hi, a = hi(); entry(n).auxB = 220; expect(hi() - a).toBeGreaterThan(3); expect(signRoad(n, { x: 500, z: 5, h: 0, rot: 0 }, 20)!.hi).toBe(a);
  });

  it('krótki odcinek obok klina zachowuje miejsce na zmianę pasa', () => {
    const n = new Network(); road(n, 'ekspres', 2, 2, P(-500, 0), P(0, 0)); road(n, 'ekspres', 2, 2, P(0, 0), P(100, 0)); road(n, 'ekspres', 2, 2, P(100, 0), P(150, 0)); road(n, 'lacznica', 1, 0, P(-140, 160), P(-90, 30), P(0, 0)); entry(n).auxB = 100;
    for (const d of build(n).dirs.values()) expect(d.len).toBeGreaterThan(30);
  });

  const flow = (n: Network): Demand[] => [{ from: at(n, -700, 0), to: at(n, 900, 0), q: 3000 }, { from: at(n, -140, 160), to: at(n, 900, 0), q: 800 }];
  it('pas włączania zwiększa przepustowość i nikt nie utyka', () => {
    const run = (len?: number) => { const n = net(); entry(n).auxB = len; let v = 0; for (const seed of [1, 2]) { const r = new CapacityTest(build(n), flow(n), { warm: 120, measure: 300, seed, heavy: 0.1 }).run(); expect(r.removed).toBe(0); v += r.vph / 2; } return v; };
    expect(run(220)).toBeGreaterThan(run() + 200);
  });
  it('przy zmianie pasa i na przeplataniu nie ma kolizji', () => {
    for (const d of [0, 200]) {
      const n = net(d); allAux(n); const dem = flow(n); if (d) dem.push({ from: at(n, -700, 0), to: at(n, d + 140, 160), q: 500 });
      const s = new Sim(build(n), dem, { seed: 3, heavy: 0.1 }); let hits = 0; for (let i = 0; i < 8 * 240; i++) { s.step(); if (i % 8 === 0) hits += overlaps(s).length; } expect(hits).toBe(0);
    }
  });
});
