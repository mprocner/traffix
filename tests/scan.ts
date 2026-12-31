// npx tsx tests/scan.ts — wynik rozwiązania wzorcowego i prostych pomysłów przy rosnącym ruchu
import { build } from '../src/core/build';
import type { Network } from '../src/core/network';
import { CapacityTest } from '../src/sim/capacity';
import { LEVELS } from '../src/levels/levels';
import { demandOf, lights, MEASURE, nodeAt, ok, P, road, solved, spec, startNet, WARM, STUB } from '../src/levels/start';
import type { Level } from '../src/levels/types';
declare const process: { argv: string[] };
const run = (n: Network, l: Level, k: number) => { const t = new CapacityTest(build(n), demandOf(n, l, k), { warm: WARM, measure: MEASURE, seed: 1, heavy: l.heavy }); const u = t.sim.unreachable().length; const r = t.run(); return `${r.vph}${r.removed ? '!' + r.removed : ''}${u ? '?' : ''}`; };
const arms = (l: Level, over?: ReturnType<typeof spec>) => { const n = startNet(l); for (const p of l.portals) road(n, over ?? p.spec, P(p.x + p.dx * STUB, p.z + p.dz * STUB), P(0, 0)); return n; };
const V: [string, string[], (l: Level) => Network][] = [
  ['zwykłe', ['krzyzowka', 'rondo', 'swiatla', 'aleje', 'piec'], (l) => arms(l)],
  ['światła', ['rondo', 'swiatla', 'aleje', 'piec'], (l) => { const n = arms(l); lights(n, nodeAt(n, 0, 0).id); return n; }],
  ['rondo1', ['krzyzowka', 'swiatla', 'aleje', 'piec'], (l) => { const n = arms(l); ok(n.addRoundabout(0, 0, 0, 24, 1)); return n; }],
  ['rondo2', ['swiatla', 'aleje', 'piec'], (l) => { const n = arms(l); ok(n.addRoundabout(0, 0, 0, 30, 2)); return n; }],
  ['3 pasy św.', ['swiatla', 'aleje', 'piec'], (l) => { const n = arms(l, spec(l.id === 'aleje' ? 'aleja' : 'ulica', 3, 2)); lights(n, nodeAt(n, 0, 0).id); return n; }],
  ['bez poszerzeń', ['fala'], (l) => { const n = startNet(l); road(n, spec('aleja', 2, 2), P(-206, 0), P(206, 0)); for (const x of [-90, 90]) { road(n, spec('ulica', 1, 1), P(x, -116), P(x, 116)); } for (const x of [-90, 90]) lights(n, nodeAt(n, x, 0).id); return n; }],
  ['poziom+światła', ['wiadukt'], (l) => { const n = arms(l); lights(n, nodeAt(n, 0, 0).id); return n; }],
];
const pick = process.argv.slice(2);
for (const l of LEVELS) {
  if (pick.length && !pick.includes(l.id)) continue;
  const q = l.demand.reduce((s, x) => s + x[2], 0), ks = [1, 1.15];
  console.log(`${l.id}: popyt ${q}, koszt ${solved(l).cost().toFixed(1)}\n   wzorzec`, ks.map((k) => run(solved(l), l, k)).join('  '));
  for (const [name, ids, f] of V) if (ids.includes(l.id)) try { const n = f(l); console.log('  ', name, ks.map((k) => run(f(l), l, k)).join('  '), 'koszt', n.cost().toFixed(1)); } catch (e) { console.log('  ', name, (e as Error).message); }
}
