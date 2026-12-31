import { srcId } from './aux';
import type { NodeB } from './build';
import { normAngle } from './curve';
import { L, type Phase, type Program } from './types';

/** Domyślny program: naprzeciwległe wloty razem, osobna faza dla lewoskrętów z własnym pasem. */
export function defaultProgram(nb: NodeB, key: string): Program {
  const arms = nb.arms.filter((a) => a.inDir), left = new Set(arms), phases: Phase[] = [];
  const keys = (seg: number) => [...new Set(nb.conns.filter((c) => c.from.dir.seg.id === seg).map((c) => c.key))];
  while (left.size) {
    const a = [...left].sort((p, q) => q.nIn - p.nIn)[0];
    left.delete(a);
    let mate: typeof a | undefined, bd = 0.8;
    for (const b of left) { const d = Math.PI - Math.abs(normAngle(a.ang - b.ang)); if (d < bd) { bd = d; mate = b; } }
    if (mate) left.delete(mate);
    const grp = mate ? [a, mate] : [a];
    const own = grp.filter((g) => g.inDir!.lanes.some((l) => l.turns === L) && g.inDir!.lanes.some((l) => l.turns !== L));
    const mvAll = grp.flatMap((g) => keys(g.seg.id));
    if (mate && own.length) {
      const isL = (k: string) => k.endsWith(`:${L}`), ownL = (k: string) => isL(k) && own.some((g) => k === `${srcId(g.seg)}:${L}`);
      phases.push({ g: 24, mv: mvAll.filter((k) => !ownL(k)) }, { g: 10, mv: mvAll.filter(ownL) });
    } else phases.push({ g: 20, mv: mvAll });
  }
  return { phases: phases.filter((p) => p.mv.length), y: 3, ar: 1.5, off: 0, act: true, key };
}

export type Light = 'g' | 'y' | 'r';

/** Stan sygnalizatora: stałoczasowy albo akomodacyjny (skraca zielone, gdy nikt nie jedzie). */
export class SignalState {
  phase = 0; t = 0; stage: 0 | 1 | 2 = 0; // zielone, żółte, wszystkie czerwone
  constructor(readonly prog: Program) {
    if (!prog.phases.length) return;
    const cycle = prog.phases.reduce((s, p) => s + p.g + prog.y + prog.ar, 0);
    let o = ((prog.off % cycle) + cycle) % cycle;
    while (o > 0) { const p = prog.phases[this.phase], len = p.g + prog.y + prog.ar; if (o < len) { this.t = Math.min(o, p.g); break; } o -= len; this.phase = (this.phase + 1) % prog.phases.length; }
  }
  /** demand(i): czy są pojazdy do obsłużenia w fazie i */
  step(dt: number, demand: (i: number) => boolean) {
    const n = this.prog.phases.length;
    if (!n) return;
    this.t += dt;
    const p = this.prog.phases[this.phase];
    if (this.stage === 0) {
      const early = this.prog.act && this.t > Math.min(6, p.g) && !demand(this.phase);
      const others = !this.prog.act || this.prog.phases.some((_, i) => i !== this.phase && demand(i));
      if ((this.t >= p.g || early) && (n === 1 ? !this.prog.act : others)) { this.stage = 1; this.t = 0; }
    } else if (this.stage === 1) { if (this.t >= this.prog.y) { this.stage = 2; this.t = 0; } }
    else if (this.t >= this.prog.ar) {
      this.stage = 0; this.t = 0;
      let k = (this.phase + 1) % n;
      if (this.prog.act) for (let i = 0; i < n - 1 && !demand(k); i++) k = (k + 1) % n;
      this.phase = k;
    }
  }
  light(key: string): Light {
    const p = this.prog.phases[this.phase];
    if (!p || this.stage === 2) return 'r';
    if (!p.mv.includes(key)) return 'r';
    if (this.stage === 0) return 'g';
    // ruch zielony także w następnej fazie nie musi się zatrzymywać
    const nx = this.prog.phases[(this.phase + 1) % this.prog.phases.length];
    return !this.prog.act && this.prog.phases.length > 1 && nx.mv.includes(key) ? 'g' : 'y';
  }
}
