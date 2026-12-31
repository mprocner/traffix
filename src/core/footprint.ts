import { expand, srcId } from './aux';
import type { Network } from './network';
import type { Prop } from './types';

/** Obrys obiektu: środek i połowy boków w jego układzie, w metrach. */
const SIZE: Record<string, [cx: number, cz: number, hx: number, hz: number]> = {
  biurowiec: [1.4, 0, 10.6, 11.2], blok5: [0, 0, 7.2, 17.1], wiezowiec: [0, 0, 8.4, 10.6], kamienica: [0.3, 0, 6.1, 7.6], dom: [0.5, 0, 5.8, 6], market: [1.6, 0, 14.8, 19.1], stacja: [1.1, -1.4, 10.2, 10.5], hala: [0.2, 0, 12.4, 22.2], kosciol: [0, 0, 14.1, 5.5],
  billboard: [0, 0, 0.3, 3.5], przystanek: [0, -0.5, 1, 2.6], ekran: [0, 0, 0.1, 4.1], wiatrak: [0, 0, 2.2, 2.2], drzewo1: [0, 0, 0.8, 0.8], drzewo2: [0, 0, 0.8, 0.8], brzoza: [0, 0, 0.6, 0.6], swierk: [0, 0, 1, 1], krzew: [0, 0, 0.7, 0.7], tablica: [0, 0, 0.1, 0.1], latarnia: [0, 0, 0.2, 0.2], lawka: [0, 0, 0.3, 0.9],
};
const HEIGHT: Record<string, number> = { krzew: 1.2, lawka: 1, przystanek: 3.2, dom: 7.5, market: 6.8, stacja: 7, hala: 9, billboard: 7.1, ekran: 4.2, tablica: 4 };

/** Odległość punktu od obrysu obiektu (0 = w środku). */
export function propDist(p: Prop, x: number, z: number): number {
  const s = SIZE[p.kind] ?? [0, 0, 1, 1], dx = x - p.x, dz = z - p.z, c = Math.cos(p.rot), n = Math.sin(p.rot);
  return Math.hypot(Math.max(0, Math.abs(dx * c + dz * n - s[0]) - s[2]), Math.max(0, Math.abs(-dx * n + dz * c - s[1]) - s[3]));
}
export const isBuilding = (kind: string) => (SIZE[kind]?.[2] ?? 0) > 5;

/** Obiekty, na które wchodzą drogi. Wysoka estakada przechodzi nad niskimi. */
export function blockedProps(net: Network, segs?: Iterable<number>): Prop[] {
  const out = new Set<Prop>(), props = [...net.props.values()].filter((p) => !p.sign || p.sign.mount === 'slup');
  if (!props.length) return [];
  const v = expand(net), only = segs && new Set(segs);
  for (const s of v.segs.values()) {
    if (only && !only.has(srcId(s))) continue;
    const g = v.geom(s), hw = v.halfWidth(s), len = g.path.length, n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i <= n; i++) {
      const d = (len * i) / n, q = g.path.at(d), h = g.h(d);
      for (const p of props) if (!out.has(p) && Math.abs(p.x - q.x) < 45 && Math.abs(p.z - q.z) < 45 && h < (HEIGHT[p.kind] ?? 40) + 1.5 && h - (p.h ?? 0) > -3 && propDist(p, q.x, q.z) < hw) out.add(p);
    }
  }
  return [...out];
}
