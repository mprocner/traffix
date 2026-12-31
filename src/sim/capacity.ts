import type { Built } from '../core/build';
import { DT, Sim, type Demand } from './sim';

export interface TestResult { vph: number; /** poj./h dla każdej relacji */ byOd: number[]; removed: number; avgSpeed: number }

/**
 * Test przepustowości.
 * Poziom: rozgrzewka, potem pomiar przy stałym natężeniu.
 * Tryb wolny (ramp): natężenie rośnie skokami, wynik to najlepsze 4 minuty.
 */
export class CapacityTest {
  readonly sim: Sim;
  readonly total: number;
  private base: number[];
  private start = { done: [] as number[], n: 0 };
  private log: { t: number; done: number[] }[] = [];
  best = 0; private bestOd: number[] = [];
  result?: TestResult;

  constructor(built: Built, demand: Demand[], readonly opt: { warm: number; measure: number; ramp?: boolean; seed?: number; heavy?: number }) {
    this.base = demand.map((d) => d.q);
    this.sim = new Sim(built, demand.map((d) => ({ ...d })), { seed: opt.seed, heavy: opt.heavy });
    this.total = opt.warm + opt.measure;
    if (opt.ramp) this.setLoad(0.5);
  }

  /** mnożnik natężenia w teście narastającym */
  load = 1;
  private setLoad(k: number) { this.load = k; this.sim.demand.forEach((d, i) => { d.q = this.base[i] * k; }); }

  get progress() { return Math.min(1, this.sim.t / this.total); }
  get measuring() { return this.sim.t >= this.opt.warm; }
  /** wynik na żywo w poj./h */
  get live() {
    if (this.opt.ramp) return this.best;
    const dt = this.sim.t - this.opt.warm;
    return dt > 20 ? ((this.sim.arrived - this.start.n) / dt) * 3600 : 0;
  }

  step() {
    if (this.result) return;
    const s = this.sim, was = this.measuring;
    s.step();
    if (!was && this.measuring) this.start = { done: s.done.slice(), n: s.arrived };
    if (this.opt.ramp) {
      const tick = Math.round(s.t / DT);
      if (tick % 80 === 0) {
        this.log.push({ t: s.t, done: s.done.slice() });
        const w = 240, a = this.log.find((q) => q.t >= s.t - w - 0.01)!;
        if (s.t - a.t >= w - 0.1) {
          const od = s.done.map((d, i) => ((d - a.done[i]) / (s.t - a.t)) * 3600), v = od.reduce((p, q) => p + q, 0);
          if (v > this.best) { this.best = v; this.bestOd = od; }
        }
        this.setLoad(0.5 + 2.5 * Math.min(1, s.t / (this.total * 0.85)));
      }
    }
    if (s.t >= this.total) {
      const dt = s.t - this.opt.warm;
      const byOd = this.opt.ramp ? this.bestOd : s.done.map((d, i) => ((d - this.start.done[i]) / dt) * 3600);
      let vs = 0, n = 0;
      for (const f of s.flow.values()) { vs += f.ratio; n++; }
      this.result = { vph: Math.round(byOd.reduce((p, q) => p + q, 0)), byOd, removed: s.removed, avgSpeed: n ? vs / n : 0 };
    }
  }

  run(): TestResult { while (!this.result) this.step(); return this.result; }
}
