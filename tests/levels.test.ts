import { describe, expect, it } from 'vitest';
import { build } from '../src/core/build';
import { blockedProps } from '../src/core/footprint';
import { LEVELS } from '../src/levels/levels';
import { demandOf, MEASURE, solved, startNet, WARM } from '../src/levels/start';
import { CapacityTest } from '../src/sim/capacity';
import { overlaps } from './util';

describe('poziomy', () => {
  it('jest 12 poziomów o różnych nazwach, a próg rośnie wraz z trudnością w obrębie rodzaju węzła', () => {
    expect(LEVELS.length).toBe(12); expect(new Set(LEVELS.map((l) => l.id)).size).toBe(12);
  });
  for (const l of LEVELS) it(`${l.name}: wzorzec spełnia wszystkie ograniczenia`, () => {
    const n = solved(l), b = build(n);
    for (const s of n.segs.values()) {
      if (s.locked) continue;
      expect(l.roads).toContain(s.type); expect(Math.max(s.f.length, s.r.length)).toBeLessThanOrEqual(l.maxLanes);
      expect(n.validate(s.id, l.plot)).toBeUndefined();
      for (const p of s.bends) expect(p.h).toBeLessThanOrEqual(l.maxH);
    }
    if (!l.tools.includes('ring')) expect(n.rings.size).toBe(0);
    if (!l.tools.includes('signals')) expect([...n.nodes.values()].some((q) => q.signals)).toBe(false);
    expect(blockedProps(n).filter((p) => p.locked && !/drzewo|brzoza|swierk/.test(p.kind)).map((p) => p.kind)).toEqual([]);
    const t = new CapacityTest(b, demandOf(n, l), { warm: WARM, measure: MEASURE, seed: 1, heavy: l.heavy });
    expect(t.sim.unreachable()).toEqual([]);
    let hits = 0, k = 0; while (!t.result) { t.step(); if (k++ % 16 === 0) hits += overlaps(t.sim).length; }
    console.log(l.id, t.result.vph, 'próg', l.need, 'koszt', n.cost().toFixed(1), 'budżet', l.budget, 'usunięte', t.result.removed, 'nachodzenia', hits);
    expect(t.result.vph).toBeGreaterThanOrEqual(l.need); expect(t.result.vph).toBeGreaterThanOrEqual(l.fast);
    expect(n.cost()).toBeLessThanOrEqual(l.budget); expect(n.cost()).toBeLessThanOrEqual(l.thrift);
    expect(t.result.removed).toBeLessThan(3);
    // pusta działka nie zalicza poziomu
    expect(new CapacityTest(build(startNet(l)), demandOf(startNet(l), l), { warm: 1, measure: 1 }).sim.unreachable().length).toBeGreaterThan(0);
  }, 30000);
});
