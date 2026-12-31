// npx tsx tests/tune.ts [id…] — wynik i koszt rozwiązań wzorcowych
import { build } from '../src/core/build';
import { CapacityTest } from '../src/sim/capacity';
import { LEVELS } from '../src/levels/levels';
import { demandOf, MEASURE, solved, WARM } from '../src/levels/start';
declare const process: { argv: string[] };
const pick = process.argv.slice(2);
for (const l of LEVELS) {
  if (pick.length && !pick.includes(l.id)) continue;
  try {
    const n = solved(l), b = build(n), d = demandOf(n, l), t = new CapacityTest(b, d, { warm: WARM, measure: MEASURE, seed: 1, heavy: l.heavy }), t0 = Date.now(), un = t.sim.unreachable();
    if (un.length) { console.log(l.id, 'brak przejazdu:', un.map((i) => l.demand[i as unknown as number]?.slice(0, 2).join('→') ?? JSON.stringify(i)).join(', ')); }
    const r = t.run(), q = l.demand.reduce((s, x) => s + x[2], 0);
    console.log(l.id.padEnd(14), 'wynik', r.vph, '/', q, 'koszt', n.cost().toFixed(2), 'budżet', l.budget, 'próg', l.need, 'usun.', r.removed, `${Date.now() - t0} ms`, r.byOd.map((v, i) => `${l.demand[i][0].slice(0, 3)}→${l.demand[i][1].slice(0, 3)} ${Math.round((v / l.demand[i][2]) * 100)}%`).join(' '));
  } catch (e) { console.log(l.id, 'BŁĄD', (e as Error).message); }
}
