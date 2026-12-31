import { describe, expect, it } from 'vitest';
import { alignment, splitAlignment } from '../src/core/curve';
import { Network } from '../src/core/network';

const st = { type: 'ulica' as const, f: 1, r: 1 };
const P = (x: number, z: number, h = 0, r = 0) => ({ x, z, h, r });

describe('trasa', () => {
  it('łuk ma długość R·θ i zadany promień', () => {
    const p = alignment([P(0, 0), P(100, 0), P(100, 100)], [0, 30, 0]);
    expect(p.length).toBeCloseTo(70 + 70 + (30 * Math.PI) / 2, 3);
    expect(p.at(p.length / 2).k).toBeCloseTo(1 / 30);
  });
  it('przycina za duży promień', () => {
    const p = alignment([P(0, 0), P(50, 0), P(50, 40)], [0, 500, 0]);
    expect(p.radii[1]).toBeCloseTo(40);
    expect(Number.isFinite(p.length)).toBe(true);
  });
  it('trzy wierzchołki dają pętlę 270°', () => {
    const p = alignment([P(0, 0), P(40, 0), P(40, -80), P(-40, -80), P(-40, 0)].slice(0, 5), [0, 40, 40, 40, 0]);
    expect(p.prims.filter((q) => q.kind === 'arc').reduce((s, q) => s + q.len, 0)).toBeCloseTo(40 * Math.PI * 1.5, 1);
  });
  it('podział zachowuje kształt', () => {
    const pts = [P(0, 0), P(100, 0), P(100, 100), P(200, 150)], r = [0, 40, 25, 0], whole = alignment(pts, r);
    for (const s of [20, 75, 90, 150, whole.length - 10]) {
      const sp = splitAlignment(pts, r, s);
      const a = alignment([pts[0], ...sp.left, sp.point], [0, ...sp.left.map((q) => q.r), 0]);
      const b = alignment([sp.point, ...sp.right, pts[3]], [0, ...sp.right.map((q) => q.r), 0]);
      expect(a.length + b.length).toBeCloseTo(whole.length, 2);
      const q = whole.at(s / 2), w = a.at(s / 2);
      expect(Math.hypot(q.x - w.x, q.z - w.z)).toBeLessThan(0.05);
    }
  });
  it('zdegenerowane punkty nie dają NaN', () => {
    const p = alignment([P(0, 0), P(0, 0), P(10, 0), P(0, 0)], [0, 0, 0, 0]);
    expect(Number.isFinite(p.at(3).x)).toBe(true);
  });
});

describe('sieć', () => {
  it('przecięcie w poziomie tworzy węzeł z czterema ramionami', () => {
    const n = new Network();
    n.addRoad([P(-100, 0), P(100, 0)], st);
    expect(n.addRoad([P(0, -100), P(0, 100)], st).ok).toBe(true);
    expect(n.segs.size).toBe(4);
    expect(Math.max(...[...n.nodes.keys()].map((k) => n.arms(k).length))).toBe(4);
  });
  it('wiadukt nie łączy się z drogą poniżej, a za niski jest odrzucony', () => {
    const n = new Network();
    n.addRoad([P(-100, 0), P(100, 0)], st);
    expect(n.addRoad([P(0, -100, 6), P(0, 100, 6)], st).ok).toBe(true);
    expect(n.segs.size).toBe(2);
    const r = n.addRoad([P(30, -100, 4), P(30, 100, 4)], st);
    expect(r.ok).toBe(false);
    expect(n.segs.size).toBe(2);
  });
  it('odrzuca zbyt strome i duplikat', () => {
    const n = new Network();
    expect(n.addRoad([P(0, 0), P(30, 0, 12)], st).ok).toBe(false);
    n.addRoad([P(0, 0), P(100, 0)], st);
    expect(n.addRoad([P(0, 0), P(100, 0)], st).ok).toBe(false);
    expect(n.segs.size).toBe(1);
  });
  it('rondo na skrzyżowaniu łączy cztery drogi', () => {
    const n = new Network();
    n.addRoad([P(-100, 0), P(100, 0)], st);
    n.addRoad([P(0, -100), P(0, 100)], st);
    expect(n.addRoundabout(0, 0, 0, 20, 1).ok).toBe(true);
    expect([...n.segs.values()].filter((s) => s.ring).length).toBe(4);
    expect(n.segs.size).toBe(8);
    const len = [...n.segs.values()].filter((s) => s.ring).reduce((s, q) => s + n.geom(q).path.length, 0);
    expect(len).toBeCloseTo(2 * Math.PI * 20, 1);
  });
  it('droga dociągnięta do ronda dzieli pierścień', () => {
    const n = new Network();
    n.addRoundabout(0, 0, 0, 20, 1);
    expect(n.addRoad([P(100, 0), P(20, 0)], st).ok).toBe(true);
    expect([...n.segs.values()].filter((s) => s.ring).length).toBe(5);
  });
  it('zapis i odczyt daje to samo', () => {
    const n = new Network();
    n.addRoad([P(-100, 0), P(0, 50, 0, 40), P(100, 0)], st);
    expect(new Network(n.toJSON()).toJSON()).toEqual(n.toJSON());
  });
});
