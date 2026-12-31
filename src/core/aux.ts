import { ROADS } from './catalog';
import { normAngle } from './curve';
import type { Network } from './network';
import type { Seg } from './types';

/** Koniec odcinka widziany z węzła. */
export interface End { seg: Seg; end: 0 | 1; /** kąt na zewnątrz */ ang: number; nIn: number; nOut: number }
/** Długości pasów włączania i wyłączania w metrach. */
export const AUX = { min: 80, max: 400, in: 220, out: 160 };
/** Koniec pasa bliżej węzła niż tyle metrów dociąga się do węzła albo od niego odsuwa, żeby zmieścił się klin. */
const NEAR = 75, SNAP = 65, FILL = 80;

const devOf = (p: End, q: End) => Math.PI - Math.abs(normAngle(p.ang - q.ang));

/** Dwa ramiona, które tworzą jezdnię główną węzła. */
export function mainPair<T extends End>(arms: T[]): [T, T] | undefined {
  let best: [T, T] | undefined, bs = -Infinity;
  for (let i = 0; i < arms.length; i++) for (let j = i + 1; j < arms.length; j++) {
    const p = arms[i], q = arms[j], dev = devOf(p, q);
    if (dev > 0.6 || !((p.nIn > 0 && q.nOut > 0) || (q.nIn > 0 && p.nOut > 0))) continue;
    const lanesN = Math.min(p.nIn + p.nOut, q.nIn + q.nOut);
    const score = lanesN * 2 - dev * 6 + (p.seg.type === q.seg.type ? 1 : 0) + Math.min(ROADS[p.seg.type].rank, ROADS[q.seg.type].rank) * 2 + (p.seg.ring && p.seg.ring === q.seg.ring ? 20 : 0);
    if (score > bs) { bs = score; best = [p, q]; }
  }
  return best;
}
/** Czy pozostałe ramiona to łącznice, które rozchodzą się lub schodzą bez skrzyżowania. */
export const smooth = (arms: End[], [p, q]: [End, End]) => devOf(p, q) < 0.6 && arms.every((x) => x === p || x === q || ((x.nIn === 0 || x.nOut === 0) && [p, q].some((m) => Math.abs(normAngle(x.ang - m.ang)) < 0.95)));

function endsAt(net: Network, node: number): End[] {
  const out: End[] = [];
  for (const seg of net.arms(node)) for (const end of [0, 1] as const) if ((end ? seg.b : seg.a) === node) {
    const g = net.geom(seg).path, p = g.at(end ? g.length : 0), k = end ? -1 : 1;
    out.push({ seg, end, ang: Math.atan2(p.dz * k, p.dx * k), nIn: end ? seg.f.length : seg.r.length, nOut: end ? seg.r.length : seg.f.length });
  }
  return out;
}

export interface AuxSpot { kind: 'in' | 'out'; /** koniec jezdni głównej, przy którym leży pas */ main: End; /** gracz sam poszerzył tu drogę, więc łącznica ma już własny pas */ own: boolean }
/** Domyślna długość zależy od prędkości na jezdni głównej; na ulicach miejskich pas dodaje się tylko ręcznie. */
export function usual(kind: 'in' | 'out', main: Seg) { const v = main.v || ROADS[main.type].v; return v >= 100 ? AUX[kind] : v >= 80 ? (kind === 'in' ? 180 : 140) : v >= 60 ? (kind === 'in' ? 140 : 100) : 0; }

/** Miejsce na pas włączania lub wyłączania przy końcu łącznicy; tylko z prawej strony jezdni głównej. */
export function auxSpot(net: Network, ramp: Seg, end: 0 | 1): AuxSpot | undefined {
  if (ramp.ring || (ramp.f.length && ramp.r.length)) return undefined;
  const id = end ? ramp.b : ramp.a, node = net.nodes.get(id)!; if (node.signals) return undefined;
  const arms = endsAt(net, id); if (arms.length < 3) return undefined;
  const pair = mainPair(arms), x = arms.find((a) => a.seg === ramp && a.end === end)!;
  if (!pair || pair.includes(x) || !smooth(arms, pair)) return undefined;
  const near = pair.reduce((a, b) => (Math.abs(normAngle(x.ang - a.ang)) < Math.abs(normAngle(x.ang - b.ang)) ? a : b)), far = pair[0] === near ? pair[1] : pair[0], out = x.nOut > 0;
  if (near.seg.ring || far.seg.ring || !(out ? far.nIn && near.nOut : far.nOut && near.nIn)) return undefined;
  const travel = far.ang + (out ? Math.PI : 0); // kierunek jazdy na jezdni głównej
  return Math.sin(x.ang - travel) > 0 ? { kind: out ? 'out' : 'in', main: far, own: out ? far.nIn > near.nOut : far.nOut > near.nIn } : undefined;
}

/** Dlaczego przy końcu łącznicy nie da się dodać pasa. Pusto, gdy się da albo gdy łącznica nie dochodzi tu z boku do jezdni głównej. */
export function auxWhy(net: Network, ramp: Seg, end: 0 | 1): string | undefined {
  if (ramp.type !== 'lacznica' || ramp.ring || auxSpot(net, ramp, end)) return undefined;
  const id = end ? ramp.b : ramp.a, arms = endsAt(net, id); if (arms.length < 3 || arms.some((a) => a.seg.ring)) return undefined;
  const pair = mainPair(arms), x = arms.find((a) => a.seg === ramp && a.end === end)!; if (!pair || pair.includes(x)) return undefined;
  const name = x.nOut > 0 ? 'Pas wyłączania' : 'Pas włączania';
  if (ramp.f.length && ramp.r.length) return 'Pasy włączania i wyłączania może mieć tylko łącznica jednokierunkowa.';
  if (net.nodes.get(id)!.signals) return `${name} nie działa razem ze światłami. Wyłącz je na tym skrzyżowaniu.`;
  if (!smooth([x, ...pair], pair)) return `${name} wymaga łagodnego połączenia. Dodaj punkt i poprowadź koniec łącznicy bardziej wzdłuż drogi.`;
  if (!smooth(arms, pair)) return `${name} nie zmieści się, bo dochodzi tu też inna droga. Podłącz łącznicę w innym miejscu.`;
  return `${name} może być tylko z prawej strony jezdni i zgodnie z kierunkiem ruchu.`;
}

export interface Span { a: number; b: number; n: number }
interface Walk { parts: { seg: number; rev: boolean; a: number; b: number }[]; len: number; weave: boolean }

/** Idzie jezdnią główną od łącznicy i wyznacza przebieg pasa. */
function walk(net: Network, { kind, main }: AuxSpot, want: number): Walk {
  const w: Walk = { parts: [], len: 0, weave: false }; let cur = main, rem = want;
  for (let hop = 0; hop < 8; hop++) {
    const { seg, end } = cur; if (seg.locked || seg.ring) break;
    const len = net.geom(seg).path.length, rev = kind === 'in' ? end === 1 : end === 0, F = end ? seg.a : seg.b;
    const put = (t: number) => { if (t >= 60) { w.parts.push({ seg: seg.id, rev, a: end ? len - t : 0, b: end ? len : t }); w.len += t; } };
    if (rem <= len - NEAR) { put(rem); break; }
    const at = endsAt(net, F), join = at.length === 2 && !net.nodes.get(F)!.signals && devOf(at[0], at[1]) < 0.6;
    if (join) {
      const nx = at.find((a) => a.seg !== seg), ok = nx && !nx.seg.locked && !nx.seg.ring && (kind === 'in' ? nx.nOut : nx.nIn) > 0;
      put(len); rem -= len; if (!ok || rem < NEAR) break; cur = nx; continue;
    }
    // pas włączania dochodzi do zjazdu (albo odwrotnie): powstaje pas przeplatania
    const meets = at.some((x) => { const s = auxSpot(net, x.seg, x.end); return !!s && s.kind !== kind && s.main.seg === seg; });
    if (meets) { put(len); w.weave = true; } else put(Math.min(rem, len - NEAR));
    break;
  }
  return w;
}

const wanted = (s: Seg, end: 0 | 1) => (end ? s.auxB : s.auxA) ?? 0;
export function auxInfo(net: Network, ramp: Seg, end: 0 | 1) { const s = auxSpot(net, ramp, end); return s && { ...s, want: wanted(ramp, end), ...walk(net, s, wanted(ramp, end)) }; }

/** Pasy dodatkowe na odcinkach: klucz to id * 2 + (kierunek b→a). */
export function auxSpans(net: Network): Map<number, Span[]> {
  const out = new Map<number, Span[]>();
  for (const ramp of net.segs.values()) for (const end of [0, 1] as const) {
    const L = wanted(ramp, end); if (!L) continue;
    const spot = auxSpot(net, ramp, end); if (!spot) continue;
    for (const p of walk(net, spot, L).parts) { const k = p.seg * 2 + (p.rev ? 1 : 0); out.set(k, [...(out.get(k) ?? []), { a: p.a, b: p.b, n: Math.min(2, ramp.f.length + ramp.r.length) }]); }
  }
  for (const [k, l] of out) { // krótkie przerwy między pasami nie mają sensu
    const m: Span[] = [];
    for (const s of l.sort((p, q) => p.a - q.a)) { const e = m[m.length - 1]; if (e && s.a - e.b < FILL) { e.b = Math.max(e.b, s.b); e.n = Math.max(e.n, s.n); } else m.push({ ...s }); }
    out.set(k, m);
  }
  return out;
}

/** Sieć do obliczeń: jezdnie z pasami dodatkowymi są podzielone na części o stałej liczbie pasów. Węzły są wspólne z oryginałem. */
export function expand(net: Network): Network {
  const spans = auxSpans(net); if (!spans.size) return net;
  const v = net.fork();
  for (const id of new Set([...spans.keys()].map((k) => k >> 1))) {
    const len = net.geom(net.segs.get(id)!).path.length, F = spans.get(id * 2) ?? [], R = spans.get(id * 2 + 1) ?? [], cuts: number[] = [];
    for (const c of [...F, ...R].flatMap((s) => [s.a, s.b]).sort((a, b) => a - b)) if (c > SNAP && c < len - SNAP && c - (cuts[cuts.length - 1] ?? -99) > SNAP) cuts.push(c);
    const ids = cuts.slice().reverse().map((c) => { v.split(id, c); return v.next - 1; }); ids.push(id); ids.reverse();
    ids.forEach((q, i) => {
      const s = v.segs.get(q)!, m = ((cuts[i - 1] ?? 0) + (cuts[i] ?? len)) / 2, n = (l: Span[]) => l.find((e) => e.a <= m && e.b >= m)?.n ?? 0;
      s.src = id; s.auxF = n(F); s.auxR = n(R);
      s.f = [...s.f, ...Array(s.auxF).fill(0)]; s.r = [...s.r, ...Array(s.auxR).fill(0)];
    });
  }
  return v;
}
/** Identyfikator odcinka narysowanego przez gracza. */
export const srcId = (s: Seg) => s.src ?? s.id;

/** Pas o domyślnej długości, o ile jest na niego miejsce. */
function addAux(net: Network, s: Seg, end: 0 | 1) {
  const spot = auxSpot(net, s, end), key = end ? 'auxB' : 'auxA'; if (!spot || spot.own || s[key]) return false;
  s[key] = usual(spot.kind, spot.main.seg) || undefined; if (s[key] && !auxInfo(net, s, end)!.len) s[key] = undefined;
  return !!s[key];
}
type Spots = Map<string, number[]>;
const eachEnd = (net: Network, f: (s: Seg, end: 0 | 1, key: string) => void) => { for (const s of net.segs.values()) if (s.type === 'lacznica' && !s.locked) for (const end of [0, 1] as const) { const q = auxSpot(net, s, end); if (q) f(s, end, `${end ? s.b : s.a}:${q.kind}`); } };
/** Miejsca, w których łącznice dochodzą dziś do jezdni głównych. */
export function auxSpots(net: Network): Spots { const m: Spots = new Map(); eachEnd(net, (s, _, k) => m.set(k, [...(m.get(k) ?? []), s.id])); return m; }
/** Dodaje domyślne pasy w miejscach, których nie było wcześniej. Zwraca funkcję, która je usuwa. */
export function freshAux(net: Network, before: Spots): () => void {
  const now = auxSpots(net), added: [Seg, 'auxA' | 'auxB'][] = [];
  eachEnd(net, (s, end, k) => { const old = before.get(k); if ((!old || (now.get(k)!.length > old.length && !old.includes(s.id))) && addAux(net, s, end)) added.push([s, end ? 'auxB' : 'auxA']); });
  return () => { for (const [s, k] of added) s[k] = undefined; };
}
/** Dodaje domyślne pasy przy wszystkich łącznicach sieci. */
export function allAux(net: Network) { for (const s of net.segs.values()) if (s.type === 'lacznica') for (const end of [0, 1] as const) addAux(net, s, end); }
export const auxLen = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(AUX.max, Math.max(AUX.min, Math.round(v))) : undefined);
