import type { Sim, Veh } from '../src/sim/sim';

/** Pary pojazdów, które na siebie najechały (koła wzdłuż osi pojazdu). */
export function overlaps(sim: Sim, r = 0.8): [Veh, Veh][] {
  const pts = sim.vehs.map((v) => { const out: number[][] = [], n = Math.max(2, Math.ceil(v.len / 2)); for (let i = 0; i <= n; i++) { const p = [0, 0, 0]; sim.pointAt(v, r + ((v.len - 2 * r) * i) / n, p); out.push(p); } return out; });
  const res: [Veh, Veh][] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(pts[i][0][0] - pts[j][0][0], pts[i][0][2] - pts[j][0][2]) > 32) continue;
    if (sim.vehs[i].lat || sim.vehs[j].lat) continue;
    if (pts[i].some((p) => pts[j].some((q) => Math.abs(p[1] - q[1]) < 2.5 && Math.hypot(p[0] - q[0], p[2] - q[2]) < 2 * r))) res.push([sim.vehs[i], sim.vehs[j]]);
  }
  return res;
}
