import type { Network } from './network';

/** Najmniejszy promień ronda turbinowego: spirala potrzebuje miejsca na przesunięcie pasa. */
export const turboMinR = (lanes: number) => (lanes > 2 ? 28 : 22);

/**
 * Węzły ronda turbinowego, w których zaczyna się nowy pas wewnętrzny. Pasy przesuwają się tam o jeden na zewnątrz,
 * a skrajny pas musi zjechać. Bez ręcznych ustawień wybiera jak najwięcej takich miejsc, ale tak, żeby z każdego
 * wlotu dało się dojechać do każdego wylotu.
 */
export function turboShifts(net: Network, ring: number): Set<number> {
  const next = new Map<number, number>();
  let lanes = 2;
  for (const s of net.segs.values()) if (s.ring === ring) { next.set(s.a, s.b); lanes = s.f.length; }
  const order: { id: number; in: number; out: number; set?: boolean }[] = [];
  let k = next.keys().next().value;
  for (let i = 0; i < next.size && k !== undefined; i++) {
    let nIn = 0, nOut = 0;
    for (const s of net.arms(k)) if (s.ring !== ring) { nIn += s.b === k ? s.f.length : s.r.length; nOut += s.b === k ? s.r.length : s.f.length; }
    if (nIn || nOut) order.push({ id: k, in: nIn, out: nOut, set: net.nodes.get(k)!.shift });
    k = next.get(k);
  }
  const manual = order.filter((o) => o.set && o.out);
  if (manual.length) return new Set(manual.map((o) => o.id));
  const n = order.length;
  const valid = (m: number) => order.every((from, i) => {
    if (!from.in) return true;
    let left = lanes;
    for (let j = 1; j < n; j++) {
      const o = (i + j) % n;
      if (left <= 0) { if (order[o].out) return false; continue; }
      if (m & (1 << o)) left--;
    }
    return true;
  });
  let best = 0, bs = -1;
  for (let m = 1; m < 1 << Math.min(n, 12); m++) {
    let cnt = 0, w = 0, ok = true;
    order.forEach((o, i) => { if (m & (1 << i)) { cnt++; w += o.in + o.out; ok &&= o.in > 0 && o.out > 0; } });
    if (ok && cnt * 100 + w > bs && valid(m)) { bs = cnt * 100 + w; best = m; }
  }
  return new Set(order.filter((_, i) => best & (1 << i)).map((o) => o.id));
}
