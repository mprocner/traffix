import { beforeEach, describe, expect, it } from 'vitest';
import { Network } from '../src/core/network';
import { LEVELS } from '../src/levels/levels';
import { solved } from '../src/levels/start';
import { isNet, isProject, Store } from '../src/ui/store';

class Mem { m = new Map<string, string>(); full = false; get length() { return this.m.size; } key(i: number) { return [...this.m.keys()][i] ?? null; } getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { if (this.full) throw new Error('quota'); this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } clear() { this.m.clear(); } }
const g = globalThis as unknown as { localStorage?: Mem };
let mem: Mem;
beforeEach(() => { mem = new Mem(); g.localStorage = mem; });

describe('zapis w przeglądarce', () => {
  it('odtwarza postęp i układ dróg po odświeżeniu', () => {
    const s = new Store(), n = solved(LEVELS[0]);
    s.saveProgress({ trojnik: { stars: [true, false, true], best: 950, cost: 2.4 } }); expect(s.saveLevelNet('trojnik', n.toJSON())).toBe(true);
    const t = new Store();
    expect(t.progress().trojnik.best).toBe(950); expect(new Network(t.levelNet('trojnik')!).cost()).toBeCloseTo(n.cost());
  });
  it('uszkodzony zapis nie blokuje gry i zostaje w kopii', () => {
    new Store().saveProgress({ trojnik: { stars: [true, false, false], best: 1, cost: 1 } });
    const k = [...mem.m.keys()].find((q) => mem.m.get(q)!.includes('trojnik'))!; mem.m.set(k, '{zepsute');
    expect(new Store().progress()).toEqual({});
    expect([...mem.m.values()]).toContain('{zepsute');
  });
  it('działa bez localStorage i zgłasza brak miejsca', () => {
    mem.full = true; const s = new Store(); expect(s.persistent).toBe(false);
    delete g.localStorage; expect(() => new Store().progress()).not.toThrow();
  });
  it('odrzuca pliki, które nie są projektem', () => {
    for (const v of [null, 1, 'x', [], {}, { nodes: 1 }, { net: {} }]) { expect(isNet(v)).toBe(false); expect(isProject(v)).toBe(false); }
    expect(isNet(solved(LEVELS[11]).toJSON())).toBe(true);
  });
});
