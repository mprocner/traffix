import { describe, expect, it } from 'vitest';
import { blockedProps } from '../src/core/footprint';
import { Network } from '../src/core/network';
import { cleanSign, orphanSigns, SIGN_TEMPLATES, signRoad, signSpot, type SignDesign } from '../src/core/sign';

const net = () => { const n = new Network(); n.addRoad([{ x: -200, z: 0, h: 0 }, { x: 200, z: 0, h: 0 }], { type: 'ekspres', f: 3, r: 3 }); return n; };
const put = (n: Network, sign: SignDesign, at: { x: number; z: number; h: number; rot: number }) => { const id = n.next++; n.props.set(id, { id, kind: 'tablica', k: 0, ...at, sign }); return id; };

describe('własne znaki', () => {
  it('stają twarzą do nadjeżdżających, po stronie kliknięcia', () => {
    const n = net(), a = signSpot(n, 10, 8, 0, 'bramownica', 2, 0)!, b = signSpot(n, 10, -8, 0, 'bramownica', 2, 0)!;
    expect(a.z).toBeCloseTo(0); expect(Math.cos(a.rot)).toBeCloseTo(1); expect(Math.cos(b.rot)).toBeCloseTo(-1);
    expect(signRoad(n, a)!.rev).toBe(false); expect(signRoad(n, b)!.rev).toBe(true);
    const p = signSpot(n, 0, 18, 0, 'slup', 1.5, 0)!; expect(p.z).toBeGreaterThan(n.halfWidth([...n.segs.values()][0]) + 1.4);
    expect(signSpot(n, 0, 90, 0, 'slup', 1, 1.2)).toEqual({ x: 0, z: 90, h: 0, rot: 1.2 }); expect(signSpot(n, 0, 90, 0, 'bramownica', 1, 0)).toBeUndefined();
  });
  it('bramownica nie jest przeszkodą dla drogi, a znika razem z nią', () => {
    const n = net(); put(n, SIGN_TEMPLATES[0][1], signSpot(n, 0, 8, 0, 'bramownica', 2, 0)!);
    expect(blockedProps(n)).toEqual([]); expect(orphanSigns(n)).toEqual([]);
    n.remove([...n.segs.keys()][0]); expect(orphanSigns(n).length).toBe(1);
  });
  it('przetrwa zapis, a dane z obcego pliku są czyszczone', () => {
    const n = net(); const id = put(n, SIGN_TEMPLATES[1][1], signSpot(n, 0, 8, 0, 'bramownica', 2, 0)!);
    expect(new Network(JSON.parse(JSON.stringify(n.toJSON()))).props.get(id)!.sign).toEqual(SIGN_TEMPLATES[1][1]);
    for (const [, d] of SIGN_TEMPLATES) expect(cleanSign(d)).toEqual(d);
    expect(cleanSign(null)).toBeUndefined(); expect(cleanSign({ boards: [] })).toBeUndefined();
    const c = cleanSign({ mount: 'x', boards: [{ shape: 'zły', text: 'a'.repeat(999), bg: 'url(x)', size: 1e9 }, null, 5] })!;
    expect(c.boards.length).toBe(1); expect(c.boards[0]).toMatchObject({ shape: 'tablica', bg: '#00703c', size: 0.9 }); expect(c.boards[0].text.length).toBe(160); expect(c.mount).toBe('slup');
  });
});
