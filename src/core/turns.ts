import { L, R, S, type Turn } from './types';

export interface OutOption { rel: number; lanes: number }

/** Przypisuje kierunek (lewo / prosto / prawo) każdemu wylotowi według kąta względem kierunku jazdy (+ = w prawo). */
export function classify(rels: number[]): Turn[] {
  const near = rels.map((r, i) => ({ r, i })).filter((q) => Math.abs(q.r) < 0.8).sort((a, b) => Math.abs(a.r) - Math.abs(b.r));
  let straight = near[0]?.i ?? -1;
  if (near.length > 1 && near[0].r * near[1].r < 0 && Math.abs(Math.abs(near[0].r) - Math.abs(near[1].r)) < 0.07 && Math.abs(near[0].r) > 0.09) straight = -1;
  return rels.map((r, i) => (i === straight ? S : straight >= 0 ? (r < rels[straight] ? L : R) : r < 0 ? L : R) as Turn);
}

/** Domyślne strzałki dla n pasów. tl/ts/tr = liczba pasów docelowych (0 = brak kierunku). flow = rozjazd bez skrzyżowania. */
export function autoArrows(n: number, tl: number, ts: number, tr: number, flow: boolean, ring = false): number[] {
  const all = (tl ? L : 0) | (ts ? S : 0) | (tr ? R : 0);
  if (n === 1 || all === L || all === S || all === R || !all) return Array(n).fill(all);
  const m = Array<number>(n).fill(0);
  if (flow) {
    if (ts) {
      const lo = tl ? Math.min(tl, n) : 0, ro = tr ? Math.min(tr, n) : 0;
      for (let i = 0; i < n; i++) {
        if (tl && i < lo) m[i] |= L;
        if (tr && i >= n - ro) m[i] |= R;
        // prosto jadą pasy, których nie przecina zjazd z sąsiedniego pasa
        const okR = !tr || i <= n - ro, okL = !tl || i >= lo - 1;
        const fits = tr && !tl ? i < ts : tl && !tr ? i >= n - ts : true;
        if (okR && okL && fits) m[i] |= S;
      }
    } else for (let i = 0; i < n; i++) {
      const cut = Math.max(1, Math.min(n - 1, n - tr));
      m[i] = i < cut ? L : R;
      if (tl + tr > n && i === cut - 1) m[i] |= n > 1 && tr >= n - cut + 1 ? R : 0;
    }
  } else if (tl && ts && tr) {
    if (n === 2) { m[0] = L | S; m[1] = S | R; }
    else if (n <= 4) { m.fill(S); m[0] = L; m[n - 1] = S | R; }
    else { m.fill(S); m[0] = L; if (tl > 1) m[1] = L; m[n - 1] = R; }
  } else if (tl && ts) { m.fill(S); m[0] = L; }
  else if (ts && tr) { m.fill(S); m[n - 1] = S | R; if (ring && tr > 1) m[n - 2] = S | R; }
  else { // T: tylko lewo i prawo
    const left = tl > 1 && n > 2 ? n - 1 : 1;
    for (let i = 0; i < n; i++) m[i] = i < left ? L : R;
    if (n > 2 && tr < n - left) m.forEach((_, i) => { if (i < n - 1) m[i] = L; });
  }
  return m.map((q, i) => q || (i ? S & all : all) || all);
}
