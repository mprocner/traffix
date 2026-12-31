import { Network, type DrawPoint, type Result } from '../core/network';
import type { Program, RoadSpec, Sign } from '../core/types';
import { build } from '../core/build';
import type { Demand } from '../sim/sim';
import type { Level } from './types';

export const STUB = 24;
export const WARM = 120, MEASURE = 360;

/** Pusta działka poziomu: stałe wloty, budynki i to, co już stoi. */
export function startNet(l: Level): Network {
  const n = new Network();
  for (const p of l.portals) {
    const h = p.h ?? 0, a = n.addNode(p.x, p.z, h, { portal: p.name, locked: true }), b = n.addNode(p.x + p.dx * STUB, p.z + p.dz * STUB, h);
    n.addSeg(a.id, b.id, [], p.spec, { locked: true });
  }
  l.setup?.(n);
  for (const s of n.segs.values()) s.locked = true;
  for (const [i, [kind, x, z, rot]] of (l.props ?? []).entries()) { const id = n.next++; n.props.set(id, { id, kind, x, z, rot: rot ?? 0, k: i * 7 + 3, locked: true }); }
  return n;
}

export const portalNode = (n: Network, name: string) => [...n.nodes.values()].find((q) => q.portal === name)?.id ?? -1;
export const demandOf = (n: Network, l: Level, k = 1): Demand[] => l.demand.map(([a, b, q]) => ({ from: portalNode(n, a), to: portalNode(n, b), q: q * k }));

export function solved(l: Level): Network {
  const n = startNet(l);
  l.solve(n, (name) => { const p = l.portals.find((q) => q.name === name)!; return { x: p.x + p.dx * STUB, z: p.z + p.dz * STUB, h: p.h ?? 0 }; });
  return n;
}

// ---- pomoc przy budowaniu rozwiązań wzorcowych ----
export const P = (x: number, z: number, h = 0, r = 0): DrawPoint => ({ x, z, h, r });
export const spec = (type: RoadSpec['type'], f: number, r = 0): RoadSpec => ({ type, f, r });
export function road(n: Network, s: RoadSpec, ...pts: DrawPoint[]): number[] {
  const r: Result = n.addRoad(pts, s);
  if (!r.ok) throw new Error(`${r.err} (${pts.map((p) => `${Math.round(p.x)},${Math.round(p.z)},${p.h}`).join(' → ')})`);
  return r.segs;
}
export function ok(r: Result) { if (!r.ok) throw new Error(r.err); }
export const nodeAt = (n: Network, x: number, z: number, h = 0) => { const q = n.nodeNear(x, z, h, 5, 3); if (!q) throw new Error(`brak węzła ${x},${z}`); return q; };
/** Strzałki na wlocie do węzła: od osi jezdni do krawędzi. */
export function arrows(n: Network, node: number, x: number, z: number, masks: number[]) {
  const q = n.nodes.get(node)!; let best = n.arms(node)[0], bd = -9;
  for (const s of n.arms(node)) { const p = n.geom(s).path, u = p.at(s.b === node ? Math.max(0, p.length - 15) : Math.min(p.length, 15)), d = ((u.x - q.x) * x + (u.z - q.z) * z) / (Math.hypot(u.x - q.x, u.z - q.z) || 1); if (d > bd) { bd = d; best = s; } }
  const into = best.b === node ? 'f' : 'r';
  if (best[into].length !== masks.length) throw new Error(`strzałki: ${best[into].length} pasów, podano ${masks.length}`);
  best[into] = masks.slice();
}
export function sign(n: Network, node: number, x: number, z: number, s: Sign) {
  const q = n.nodes.get(node)!;
  for (const a of n.arms(node)) { const o = n.nodes.get(a.a === node ? a.b : a.a)!; if ((o.x - q.x) * x + (o.z - q.z) * z > 0.7 * Math.hypot(o.x - q.x, o.z - q.z)) { if (a.a === node) a.signA = s; else a.signB = s; } }
}
/** Włącza światła; tune poprawia domyślny program. */
export function lights(n: Network, node: number, tune?: (p: Program) => void) {
  n.nodes.get(node)!.signals = true;
  const b = build(n), p = n.nodes.get(node)!.prog ?? b.nodes.get(node)!.node.prog;
  if (p && tune) { tune(p); n.nodes.get(node)!.prog = p; }
}
