import { describe, expect, it } from 'vitest';
import { build } from '../src/core/build';
import { Network } from '../src/core/network';
import { turboShifts } from '../src/core/turbo';
import { CapacityTest } from '../src/sim/capacity';
import { Sim, type Demand } from '../src/sim/sim';
import { overlaps } from './util';

const D = 150;
function star(n: number, lanes: number, turbo: boolean, ring = 2, r = 30) {
  const net = new Network();
  for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; const q = net.addRoad([{ x: D * Math.cos(a), z: D * Math.sin(a), h: 0 }, { x: 0, z: 0, h: 0 }], { type: 'aleja', f: lanes, r: lanes }); if (!q.ok) throw new Error(q.err); }
  const q = net.addRoundabout(0, 0, 0, r, ring, undefined, 'ulica', turbo); if (!q.ok) throw new Error(q.err);
  const ends = [...net.nodes.values()].filter((k) => net.arms(k.id).length === 1), dem = (q0: number): Demand[] => ends.flatMap((a) => ends.filter((b) => b !== a).map((b) => ({ from: a.id, to: b.id, q: q0 / (n - 1) })));
  return { net, b: build(net), dem, ends };
}

describe('rondo turbinowe', () => {
  for (const [n, ring] of [[3, 2], [4, 2], [4, 3], [5, 2], [5, 3], [6, 2]] as const) it(`${n} wloty, ${ring} pasy: z każdego wlotu do każdego wylotu, bez zmiany pasa`, () => {
    const { net, b, dem } = star(n, 2, true, ring, 36), id = [...net.rings.keys()][0];
    expect(turboShifts(net, id).size).toBeGreaterThan(0);
    const s = new Sim(b, dem(500), { seed: 1 }); expect(s.unreachable()).toEqual([]);
    const lane = new Map<number, string>(); let changes = 0;
    for (let i = 0; i < 8 * 240; i++) { s.step(); if (i % 40 === 0) expect(overlaps(s).length).toBeLessThan(1); for (const v of s.vehs) { const l = v.link.lane; if (!l?.dir.fixed) continue; const k = lane.get(v.id), [dk, li] = (k ?? '').split(':'); if (k && +dk === l.dir.key && +li !== l.idx) changes++; lane.set(v.id, `${l.dir.key}:${l.idx}`); } }
    expect(changes).toBe(0); expect(s.arrived).toBeGreaterThan(60); expect(s.removed).toBe(0);
  });
  it('przy jednym głównym kierunku przepuszcza więcej niż zwykłe rondo dwupasowe', () => {
    const run = (t: boolean) => {
      const { b, ends } = star(4, 2, t), w = [[0, 0.12, 0.7, 0.18], [0.4, 0, 0.4, 0.2], [0.7, 0.18, 0, 0.12], [0.4, 0.2, 0.4, 0]], at = (i: number) => ends.find((e) => Math.hypot(e.x - D * Math.cos((i * Math.PI) / 2), e.z - D * Math.sin((i * Math.PI) / 2)) < 1)!.id;
      return new CapacityTest(b, w.flatMap((r, i) => r.flatMap((q, j) => (q ? [{ from: at(i), to: at(j), q: q * (i % 2 ? 900 : 2700) }] : []))), { warm: 120, measure: 360, seed: 1, heavy: 0.05 }).run();
    };
    const a = run(false), t = run(true); expect(t.vph).toBeGreaterThan(a.vph * 1.05); expect(t.removed).toBe(0);
  });
  it('ręczny wybór nowego pasa i ograniczenia', () => {
    const { net, b } = star(4, 2, true), id = [...net.rings.keys()][0], sh = [...turboShifts(net, id)]; expect(sh.length).toBe(2);
    const other = [...b.nodes.values()].find((k) => k.arms.length > 2 && !sh.includes(k.node.id))!.node; other.shift = true;
    expect([...turboShifts(net, id)]).toEqual([other.id]);
    expect(net.setRing(id, 0, 0, 0, 30, 1).ok).toBe(false); expect(net.setRing(id, 0, 0, 0, 14, 2).ok).toBe(false); expect(net.setRing(id, 0, 0, 0, 14, 2, undefined, false).ok).toBe(true);
    expect(new Network(net.toJSON()).toJSON()).toEqual(net.toJSON());
  });
  it('pas wlotu pokazuje kierunki jazdy', () => {
    const { b } = star(4, 2, true); const g = [...b.dirs.values()].filter((d) => d.lanes.some((l) => l.guide)).map((d) => d.lanes.map((l) => l.guide!));
    expect(g.length).toBe(4); for (const q of g) { expect(q.reduce((a, c) => a | c, 0)).toBe(7); expect(q[0] & 1).toBe(1); expect(q[1] & 4).toBe(4); expect(q[1] & 1).toBe(0); }
  });
});
