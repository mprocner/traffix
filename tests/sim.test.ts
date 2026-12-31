import { describe, expect, it } from 'vitest';
import { build } from '../src/core/build';
import { Network } from '../src/core/network';
import type { RoadSpec } from '../src/core/types';
import { CapacityTest } from '../src/sim/capacity';
import { DT, Sim, type Demand } from '../src/sim/sim';
import { overlaps } from './util';

const P = (x: number, z: number, h = 0, r = 0) => ({ x, z, h, r });
const st: RoadSpec = { type: 'ulica', f: 1, r: 1 }, st2: RoadSpec = { type: 'aleja', f: 2, r: 2 };
const at = (n: Network, x: number, z: number) => n.nodeNear(x, z, 0, 3, 99)!.id;

function cross(spec: RoadSpec, len = 200) {
  const n = new Network();
  n.addRoad([P(-len, 0), P(len, 0)], spec);
  n.addRoad([P(0, -len), P(0, len)], spec);
  const ends = [[-len, 0], [len, 0], [0, -len], [0, len]].map(([x, z]) => at(n, x, z));
  const od = (q: number): Demand[] => ends.flatMap((a) => ends.filter((b) => b !== a).map((b) => ({ from: a, to: b, q })));
  return { n, ends, od, c: at(n, 0, 0) };
}

function watch(sim: Sim, secs: number) {
  let hits = 0; const seen = new Set<string>();
  for (let i = 0; i < secs / DT; i++) { sim.step(); if (i % 4 === 0) for (const [a, b] of overlaps(sim)) { const k = `${a.id}-${b.id}`; if (!seen.has(k)) { seen.add(k); hits++; } } }
  return hits;
}

describe('symulacja', () => {
  it('jeden pas ma realistyczną przepustowość', () => {
    const n = new Network();
    n.addRoad([P(0, 0), P(600, 0)], { type: 'krajowa', f: 1, r: 0 });
    const r = new CapacityTest(build(n), [{ from: at(n, 0, 0), to: at(n, 600, 0), q: 4000 }], { warm: 120, measure: 600 }).run();
    console.log('pas', r.vph);
    expect(r.vph).toBeGreaterThan(1600);
    expect(r.vph).toBeLessThan(2500);
  });

  it('skrzyżowanie równorzędne działa bez kolizji', () => {
    const { n, od } = cross(st), s = new Sim(build(n), od(60));
    const h = watch(s, 900);
    console.log('równorzędne', s.arrived * 4, 'usunięte', s.removed, 'kolizje', h);
    expect(h).toBe(0); expect(s.removed).toBe(0); expect(s.arrived * 4).toBeGreaterThan(600);
  });

  it('światła wpuszczają na zmianę i nie ma kolizji', () => {
    const { n, od, c } = cross(st2);
    n.nodes.get(c)!.signals = true;
    const s = new Sim(build(n), od(250)), h = watch(s, 900);
    console.log('światła 2x2', s.arrived * 4, 'usunięte', s.removed, 'kolizje', h);
    expect(h).toBe(0); expect(s.removed).toBe(0); expect(s.arrived * 4).toBeGreaterThan(2000);
  });

  it('rondo w szczycie nie zakleszcza się', () => {
    for (const lanes of [1, 2]) {
      const { n, od } = cross(lanes === 1 ? st : st2);
      expect(n.addRoundabout(0, 0, 0, lanes === 1 ? 16 : 24, lanes).ok).toBe(true);
      const s = new Sim(build(n), od(300)), h = watch(s, 1200);
      console.log('rondo', lanes, s.arrived * 3, 'usunięte', s.removed, 'kolizje', h);
      expect(h).toBe(0); expect(s.removed).toBeLessThan(3); expect(s.arrived * 3).toBeGreaterThan(lanes === 1 ? 1100 : 1800);
    }
  }, 30000);

  const merge = (accel: boolean) => {
    const n = new Network(), ex = (f: number): RoadSpec => ({ type: 'ekspres', f, r: 2 });
    n.addRoad([P(-500, 0), P(0, 0)], ex(2));
    if (accel) { n.addRoad([P(0, 0), P(250, 0)], ex(3)); n.addRoad([P(250, 0), P(700, 0)], ex(2)); } else n.addRoad([P(0, 0), P(700, 0)], ex(2));
    n.addRoad([P(-300, 140), P(-120, 40), P(0, 0)], { type: 'lacznica', f: 1, r: 0 });
    const b = build(n);
    expect(b.nodes.get(at(n, 0, 0))!.kind).toBe('flow');
    const s = new Sim(b, [{ from: at(n, -500, 0), to: at(n, 700, 0), q: 2200 }, { from: at(n, -300, 140), to: at(n, 700, 0), q: 500 }]);
    const h = watch(s, 900);
    console.log('włączanie', accel, s.done.map((q) => q * 4), 'usunięte', s.removed, 'kolizje', h);
    return { h, ramp: s.done[1] * 4, main: s.done[0] * 4 };
  };
  it('włączanie bez pasa rozbiegowego jest bezpieczne, ale słabe', () => { const r = merge(false); expect(r.h).toBe(0); expect(r.ramp).toBeGreaterThan(80); expect(r.main).toBeGreaterThan(1900); });
  it('pas rozbiegowy obsługuje cały ruch z łącznicy', () => { const r = merge(true); expect(r.h).toBe(0); expect(r.ramp).toBeGreaterThan(420); expect(r.main).toBeGreaterThan(1900); });

  it('bariera ekspresówki nie pozwala skręcić w lewo', () => {
    const n = new Network();
    n.addRoad([P(-300, 0), P(300, 0)], { type: 'ekspres', f: 2, r: 2 });
    n.addRoad([P(0, 0), P(100, 25), P(200, 120)], { type: 'lacznica', f: 1, r: 0 });
    const w = at(n, -300, 0), e = at(n, 300, 0), r = at(n, 200, 120);
    const s = new Sim(build(n), [{ from: w, to: r, q: 100 }, { from: e, to: r, q: 100 }]);
    expect(s.unreachable().map((q) => q.i)).toEqual([1]);
  });

  it('ta sama sieć i ziarno dają ten sam wynik', () => {
    const run = () => { const { n, od } = cross(st); return new CapacityTest(build(n), od(100), { warm: 30, measure: 120 }).run().byOd; };
    expect(run()).toEqual(run());
  });
});
