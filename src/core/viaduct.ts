import { BRIDGE_H, MAX_GRADE } from './catalog';
import { alignment, heightProfile, type Path } from './curve';
import type { Network, Result } from './network';
import type { Bend, Plot, Seg } from './types';

/** Punkt profilu wysokości wzdłuż drogi. */
export interface Key { s: number; h: number }
interface Vertex { x: number; z: number; r: number }
interface Part { id: number; rev: boolean; s0: number; len: number; path: Path }
/** Droga bez rozgałęzień: jeden lub kilka odcinków, wspólna odcięta i profil wysokości. */
export interface Chain { parts: Part[]; len: number; keys: Key[]; h: (s: number) => number }
/** Wiadukt od a do b; free mówi, czy dany koniec można przesuwać. */
export interface Viaduct { a: number; b: number; free: [boolean, boolean] }

const SAME = 0.05;
const profile = (k: Key[]) => heightProfile(k.map((q) => q.s), k.map((q) => q.h), 0, 0);
const arcsOf = (path: Path) => path.prims.flatMap((p, i) => (p.kind === 'arc' ? [{ p, s: path.starts[i], len: p.len }] : []));

/** Te same łuki bez punktów leżących na prostej i bez podziałów w środku łuku. */
function plain(points: { x: number; z: number; r: number }[]): Vertex[] {
  const path = alignment(points, points.map((p) => p.r)), arcs: { s: number; len: number; r: number; cx: number; cz: number; sgn: number }[] = [];
  for (const { p, s, len } of arcsOf(path)) {
    const q = arcs[arcs.length - 1];
    if (q && q.sgn === p.sgn && Math.abs(q.s + q.len - s) < 0.01 && Math.abs(q.r - p.r) < 0.01 * p.r && Math.hypot(q.cx - p.cx, q.cz - p.cz) < 0.01 * p.r && (q.len + len) / p.r < 2.6) q.len += len;
    else arcs.push({ s, len, r: p.r, cx: p.cx, cz: p.cz, sgn: p.sgn });
  }
  const v = arcs.map((a) => ({ ...corner(path, a.s, a.s + a.len, a.r), sweep: a.len / a.r })), A = points[0], B = points[points.length - 1];
  for (let i = 0; i < v.length; i++) { // ledwie widoczne załamania po ręcznym rysowaniu
    const p = v[i - 1] ?? A, q = v[i + 1] ?? B, l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    if (v[i].sweep < 0.06 && Math.abs((q.x - p.x) * (v[i].z - p.z) - (q.z - p.z) * (v[i].x - p.x)) / l < 1.2) v.splice(i--, 1);
  }
  return v.map(({ x, z, r }) => ({ x, z, r }));
}
/** Wierzchołek łuku od s0 do s1. */
function corner(path: Path, s0: number, s1: number, r: number): Vertex { const p = path.at(s0 + 1e-6), m = r * Math.tan((s1 - s0) / r / 2); return { x: p.x + p.dx * m, z: p.z + p.dz * m, r }; }

/** Usuwa punkty, które nic nie wnoszą do profilu, a przeszkadzałyby w przesuwaniu. */
function prune(keys: Key[]): Key[] {
  for (let i = 1; i < keys.length - 1; i++) {
    const f = profile(keys), g = profile(keys.filter((_, k) => k !== i)), a = keys[Math.max(0, i - 2)].s, b = keys[Math.min(keys.length - 1, i + 2)].s; let bad = false;
    for (let s = a; s <= b && !bad; s += 2) bad = Math.abs(f(s) - g(s)) > 0.12;
    if (!bad) { keys.splice(i, 1); i = Math.max(0, i - 2); }
  }
  return keys;
}

export function chainOf(net: Network, id: number): Chain | undefined {
  const first = net.segs.get(id); if (!first || first.locked || first.ring) return undefined;
  const list: { seg: Seg; rev: boolean }[] = [{ seg: first, rev: false }], seen = new Set([id]);
  const next = (node: number, from: Seg) => { const arms = net.arms(node), o = arms.find((s) => s !== from); return arms.length === 2 && o && !o.locked && !o.ring && !seen.has(o.id) && !net.nodes.get(node)!.signals ? o : undefined; };
  for (let n = first.b, s: Seg | undefined = first; (s = next(n, s!)); ) { seen.add(s.id); const rev = s.b === n; list.push({ seg: s, rev }); n = rev ? s.a : s.b; }
  for (let n = first.a, s: Seg | undefined = first; (s = next(n, s!)); ) { seen.add(s.id); const rev = s.a === n; list.unshift({ seg: s, rev }); n = rev ? s.b : s.a; }
  const parts: Part[] = [], keys: Key[] = []; let s0 = 0;
  for (const { seg, rev } of list) {
    const pts = net.points(seg), old = net.geom(seg).path, v = plain(pts), all = [pts[0], ...v, pts[pts.length - 1]], path = alignment(all, all.map((p) => ('r' in p ? p.r : 0))), len = path.length;
    const local = [{ s: 0, h: pts[0].h }, ...seg.bends.map((b, i) => { const q = old.at(old.vertexS[i]); return { s: path.project(q.x, q.z).s, h: b.h }; }), { s: len, h: pts[pts.length - 1].h }];
    for (const k of rev ? local.map((q) => ({ s: len - q.s, h: q.h })).reverse() : local) if (!keys.length || s0 + k.s > keys[keys.length - 1].s + 0.5) keys.push({ s: s0 + k.s, h: k.h });
    parts.push({ id: seg.id, rev, s0, len, path }); s0 += len;
  }
  const end = list[list.length - 1], last = net.nodes.get(end.rev ? end.seg.a : end.seg.b)!; keys[keys.length - 1] = { s: s0, h: last.h };
  prune(keys);
  return { parts, len: s0, keys, h: profile(keys) };
}

export function pointAt(c: Chain, s: number) {
  const p = c.parts.find((q) => s <= q.s0 + q.len) ?? c.parts[c.parts.length - 1], t = s - p.s0, q = p.path.at(p.rev ? p.len - t : t), k = p.rev ? -1 : 1;
  return { x: q.x, z: q.z, dx: q.dx * k, dz: q.dz * k, h: c.h(s) };
}
export function project(c: Chain, x: number, z: number): number {
  let s = 0, d = Infinity;
  for (const p of c.parts) { const q = p.path.project(x, z); if (q.d < d) { d = q.d; s = p.s0 + (p.rev ? p.len - q.s : q.s); } }
  return s;
}

/** Miejsce między s0 i s1, w którym profil przechodzi przez wysokość wiaduktu. */
function cross(h: (s: number) => number, s0: number, s1: number) { const up = h(s0) > BRIDGE_H; for (let i = 0; i < 30; i++) { const m = (s0 + s1) / 2; if (h(m) > BRIDGE_H === up) s0 = m; else s1 = m; } return (s0 + s1) / 2; }

export function viaducts(c: Chain): Viaduct[] {
  const out: Viaduct[] = [], n = Math.ceil(c.len); let a = c.h(0) > BRIDGE_H ? 0 : -1;
  for (let i = 1; i <= n; i++) {
    const s0 = ((i - 1) * c.len) / n, s1 = (i * c.len) / n, up = c.h(s1) > BRIDGE_H;
    if (up && a < 0) a = cross(c.h, s0, s1);
    if (a >= 0 && (!up || i === n)) { const b = up ? c.len : cross(c.h, s0, s1); if (b - a > 3) out.push({ a, b, free: [a > 0.5, b < c.len - 0.5] }); a = -1; }
  }
  return out;
}

/** Profil po przesunięciu początku wiaduktu (a) jak najbliżej punktu target. Podjazd jedzie razem z nim. */
function slide(K: Key[], a: number, target: number): Key[] {
  let i = 0; while (i + 1 < K.length && K[i + 1].s <= a) i++;
  let j = i + 1;
  while (i > 0 && K[i - 1].h < K[i].h - SAME) i--;
  while (j + 1 < K.length && K[j + 1].h > K[j].h + SAME) j++;
  let e = j; while (e + 1 < K.length && Math.abs(K[e + 1].h - K[j].h) < SAME) e++;
  let k = i; while (k > 0 && Math.abs(K[k - 1].h - K[i].h) < SAME) k--;
  const lo = K[k].s, hi = K[e].s, F = K[i], T = K[j], ramp = Math.min(T.s - F.s, (1.5 * (T.h - F.h)) / (MAX_GRADE - 0.002));
  const make = (d: number): { keys: Key[]; f: number; t: number } => {
    let f = Math.max(lo, F.s - d), t = Math.min(hi, T.s - d);
    if (t - f < ramp) { if (d > 0) t = f + ramp; else f = t - ramp; }
    const mid = K.slice(i + 1, j).map((q) => ({ s: f + ((q.s - F.s) / (T.s - F.s)) * (t - f), h: q.h }));
    const keys = [...K.slice(0, i + 1).filter((q) => q.s < f - 0.5), { s: f, h: F.h }, ...mid, { s: t, h: T.h }, ...K.slice(j).filter((q) => q.s > t + 0.5)];
    return { keys, f, t };
  };
  let d0 = -hi, d1 = hi;
  for (let n = 0; n < 40; n++) { const d = (d0 + d1) / 2, m = make(d); if (cross(profile(m.keys), m.f, m.t) > target) d0 = d; else d1 = d; }
  return make((d0 + d1) / 2).keys;
}

const flip = (k: Key[], len: number) => k.map((q) => ({ s: len - q.s, h: q.h })).reverse();
/** Profil z wiaduktem, którego koniec side (0 = początek) leży możliwie blisko odciętej target. */
export function stretched(c: Chain, v: Viaduct, side: 0 | 1, target: number): Key[] {
  return side ? flip(slide(flip(c.keys, c.len), c.len - v.b, c.len - Math.max(target, v.a)), c.len) : slide(c.keys, v.a, Math.min(target, v.b));
}

/** Nadaje drodze nowy profil wysokości. Przebieg w planie się nie zmienia. */
export function applyProfile(net: Network, c: Chain, raw: Key[], plot?: Plot): Result {
  const keys = prune(raw.slice()), undo = net.toJSON(), h = profile(keys), size = net.nodes.size, ids: number[] = [], lift = (s: number) => Math.max(0, Math.round(h(s) * 100) / 100);
  for (const p of c.parts) {
    let same = true; for (let s = p.s0; s <= p.s0 + p.len && same; s += 1) same = Math.abs(h(s) - c.h(s)) < 0.01;
    if (same) continue;
    const seg = net.segs.get(p.id)!, S = (l: number) => p.s0 + (p.rev ? p.len - l : l), arcs = arcsOf(p.path), bends: (Bend & { s: number })[] = [];
    const pins = keys.map((q) => (p.rev ? p.len - (q.s - p.s0) : q.s - p.s0)).filter((l) => l > 3 && l < p.len - 3).sort((x, y) => x - y);
    for (const l of pins) { const q = p.path.at(l); bends.push({ s: l, x: q.x, z: q.z, h: lift(S(l)), r: 0 }); }
    for (const a of arcs) { // punkt w środku łuku dzieli go na dwa łuki o tym samym promieniu
      const cuts = [a.s, ...pins.filter((l) => l > a.s + 0.3 && l < a.s + a.len - 0.3), a.s + a.len];
      for (let i = 1; i < cuts.length; i++) { const m = (cuts[i - 1] + cuts[i]) / 2; bends.push({ s: m, ...corner(p.path, cuts[i - 1], cuts[i], a.p.r), h: lift(S(m)) }); }
    }
    seg.bends = bends.sort((x, y) => x.s - y.s).map(({ s: _, ...b }) => b);
    for (const [id, l] of [[seg.a, 0], [seg.b, p.len]] as const) if (net.arms(id).length === 2 && S(l) > 0.5 && S(l) < c.len - 0.5) net.nodes.get(id)!.h = lift(S(l));
    ids.push(p.id);
  }
  const err = net.connect(ids, plot) ?? (net.nodes.size !== size ? 'W tym miejscu wiadukt zszedłby na poziom innej drogi.' : undefined);
  if (err) { net.load(undo); return { ok: false, err }; }
  return { ok: true, segs: ids };
}

/** Przesuwa początek (0) lub koniec (1) wiaduktu nr i na drodze, do której należy odcinek. */
export function moveViaductEnd(net: Network, seg: number, i: number, side: 0 | 1, target: number, plot?: Plot): Result {
  const c = chainOf(net, seg), v = c && viaducts(c)[i]; if (!c || !v || !v.free[side]) return { ok: false, err: 'Tego końca wiaduktu nie można przesunąć.' };
  return applyProfile(net, c, stretched(c, v, side, target), plot);
}
/** Wydłuża lub skraca wiadukt o d metrów, po równo z obu stron. */
export function resizeViaduct(net: Network, seg: number, i: number, d: number, plot?: Plot): Result {
  const c = chainOf(net, seg), v = c && viaducts(c)[i]; if (!c || !v) return { ok: false, err: 'Tu nie ma już wiaduktu.' };
  const both = v.free[0] && v.free[1] ? d / 2 : d; let k = c.keys;
  if (v.free[0]) k = stretched({ ...c, keys: k }, v, 0, v.a - both);
  if (v.free[1]) { const h = profile(k), w = viaducts({ ...c, keys: k, h }).find((q) => q.b > v.a && q.a < v.b) ?? v; k = stretched({ ...c, keys: k, h }, w, 1, v.b + both); }
  return applyProfile(net, c, k, plot);
}
