import { describe, expect, it } from 'vitest';
import { Network, type DrawPoint } from '../src/core/network';
import { chainOf, moveViaductEnd, pointAt, resizeViaduct, viaducts } from '../src/core/viaduct';
import { build } from '../src/core/build';

const P = (x: number, z: number, h = 0, r = 0): DrawPoint => ({ x, z, h, r });
function net(...roads: DrawPoint[][]) { const n = new Network(); for (const p of roads) { const q = n.addRoad(p, { type: 'krajowa', f: 2, r: 2 }); if (!q.ok) throw new Error(q.err); } return n; }
const id = (n: Network) => [...n.segs.keys()][0];
const V = (n: Network, s = id(n)) => { const c = chainOf(n, s)!, v = viaducts(c)[0]; return { c, v, a: pointAt(c, v.a), b: pointAt(c, v.b), len: v.b - v.a, top: Math.max(...c.keys.map((k) => k.h)) }; };
const ok = (r: { ok: boolean; err?: string }) => expect(r.ok ? '' : r.err).toBe('');

describe('długość wiaduktu', () => {
  const hump = () => net([P(-300, 0), P(-90, 0), P(0, 0, 6), P(90, 0), P(300, 0)]);
  it('każdy koniec przesuwa się osobno, w obie strony, przy stałej wysokości', () => {
    const n = hump(), v0 = V(n); expect(viaducts(v0.c)).toHaveLength(1); expect(v0.a.x).toBeCloseTo(-v0.b.x, 1);
    ok(moveViaductEnd(n, id(n), 0, 0, v0.v.a - 80)); let v = V(n); expect(v.a.x).toBeCloseTo(v0.a.x - 80, 0); expect(v.b.x).toBeCloseTo(v0.b.x, 0); expect(v.top).toBe(6);
    ok(moveViaductEnd(n, id(n), 0, 1, v.v.b + 60)); v = V(n); expect(v.b.x).toBeCloseTo(v0.b.x + 60, 0); expect(v.a.x).toBeCloseTo(v0.a.x - 80, 0);
    ok(moveViaductEnd(n, id(n), 0, 0, v.v.a + 80)); ok(moveViaductEnd(n, id(n), 0, 1, V(n).v.b - 60)); v = V(n); expect(v.len).toBeCloseTo(v0.len, 0);
    expect(n.segs.get(id(n))!.bends.length).toBeLessThanOrEqual(4); for (const b of n.segs.get(id(n))!.bends) expect(b.z).toBeCloseTo(0, 6);
  });
  it('jeden garb na całej drodze też da się skrócić i wydłużyć', () => {
    const n = net([P(-300, 0), P(0, 0, 6), P(300, 0)]), v0 = V(n); expect(v0.len).toBeGreaterThan(250);
    ok(resizeViaduct(n, id(n), 0, -150)); expect(V(n).len).toBeCloseTo(v0.len - 150, 0); expect(V(n).top).toBe(6);
    ok(resizeViaduct(n, id(n), 0, 200)); expect(V(n).len).toBeCloseTo(v0.len + 50, 0);
  });
  it('nie mnoży punktów przy wielu zmianach', () => {
    const n = hump(); for (let i = 0; i < 9; i++) ok(resizeViaduct(n, id(n), 0, 10)); expect(n.segs.get(id(n))!.bends).toHaveLength(4);
  });
  it('wolny koniec drogi można podłączyć do innej drogi', () => {
    const n = net([P(-300, 0), P(300, 0)], [P(50, 200), P(50, 80)]), s = [...n.segs.values()][1], e = n.arms(s.b).length === 1 ? s.b : s.a, main = id(n);
    ok(n.join(e, { seg: main, s: 400 })); expect(n.nodes.has(e)).toBe(false); expect(n.segs.size).toBe(3); expect([...n.nodes.values()].some((q) => n.arms(q.id).length === 3 && Math.abs(q.x - 100) < 0.1)).toBe(true);
    const before = JSON.stringify(n.toJSON()); expect(n.join(s.b, { node: s.a }).ok).toBe(false); expect(JSON.stringify(n.toJSON())).toBe(before);
  });
  it('zatrzymuje się na najkrótszym i najdłuższym możliwym', () => {
    const n = hump(); ok(resizeViaduct(n, id(n), 0, -1000)); const s = V(n).len; expect(s).toBeGreaterThan(20); expect(s).toBeLessThan(V(hump()).len);
    ok(resizeViaduct(n, id(n), 0, 5000)); expect(V(n).len).toBeGreaterThan(500); expect(V(n).len).toBeLessThan(600); expect(build(n).dirs.size).toBe(2);
  });
  it('nie zmienia przebiegu drogi na łuku', () => {
    const n = net([P(-300, 0), P(-100, 0, 6, 120), P(-40, 200, 6, 90), P(260, 240)]), path = n.geom(n.segs.get(id(n))!).path, off = () => { const q = n.geom(n.segs.get(id(n))!).path; let d = 0; for (let s = 0; s <= path.length; s += 3) { const p = path.at(s); d = Math.max(d, q.project(p.x, p.z).d); } return d; };
    for (const d of [60, -90, 40, 70, -30, 25]) { ok(moveViaductEnd(n, id(n), 0, 0, V(n).v.a - d)); expect(off()).toBeLessThan(0.05); }
    for (let i = 0; i < 12; i++) ok(resizeViaduct(n, id(n), 0, i % 2 ? 40 : -40));
    expect(off()).toBeLessThan(0.05); expect(n.segs.get(id(n))!.bends.length).toBeLessThan(10);
  });
  it('działa przez granice odcinków i w odwróconym kierunku', () => {
    const n = net([P(0, 0, 6), P(-120, 0), P(-300, 0)], [P(0, 0, 6), P(120, 0), P(300, 0)]), [s1, s2] = [...n.segs.keys()]; expect(n.arms(n.segs.get(s1)!.a)).toHaveLength(2);
    for (const s of [s1, s2]) { const v = V(n, s), side = v.b.x > v.a.x ? 1 : 0; ok(moveViaductEnd(n, s, 0, side, side ? v.v.b + 50 : v.v.a - 50)); }
    const v = V(n, s1); expect(Math.max(v.a.x, v.b.x)).toBeGreaterThan(130); expect(v.top).toBe(6);
  });
  it('nie zrobi po cichu skrzyżowania z drogą pod wiaduktem', () => {
    const n = net([P(20, -200), P(20, 200)], [P(-300, 0), P(-100, 0), P(0, 0, 6), P(40, 0, 6), P(140, 0), P(300, 0)]), s = [...n.segs.keys()][1], before = JSON.stringify(n.toJSON());
    const r = moveViaductEnd(n, s, 0, 0, V(n, s).v.a + 90); expect(r.ok).toBe(false); expect(JSON.stringify(n.toJSON())).toBe(before);
    ok(moveViaductEnd(n, s, 0, 0, V(n, s).v.a - 50));
  });
});
