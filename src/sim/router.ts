import type { Built, Dir } from '../core/build';

export interface Route { dirs: number[]; /** zmiany pasów potrzebne w dalszej drodze, gdy jedziemy pasem l odcinka k; Infinity = z pasa nie ma przejazdu */ cont: number[][]; /** jw., ale z doliczeniem zmian na tym odcinku */ cost: number[][] }

export class Router {
  private cache = new Map<string, Route>();
  private trees = new Map<number, Map<number, number>>();
  readonly time = new Map<number, number>();
  private outs = new Map<number, number[]>();
  private ins = new Map<number, number[]>();

  constructor(readonly built: Built) {
    for (const d of built.dirs.values()) {
      const t = [...new Set(d.outs.map((c) => c.to.dir.key))];
      this.outs.set(d.key, t);
      for (const k of t) this.ins.set(k, [...(this.ins.get(k) ?? []), d.key]);
      this.time.set(d.key, d.len / d.vlim + 1);
    }
  }

  setTimes(fn: (d: Dir) => number) { for (const d of this.built.dirs.values()) this.time.set(d.key, fn(d)); this.trees.clear(); }

  /** Czas do celu z każdego odcinka; cel = dojazd do węzła dest. */
  private tree(dest: number): Map<number, number> {
    let t = this.trees.get(dest);
    if (t) return t;
    t = new Map();
    const open: [number, number][] = [];
    for (const d of this.built.dirs.values()) if (d.to === dest) { t.set(d.key, this.time.get(d.key)!); open.push([d.key, this.time.get(d.key)!]); }
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][1] < open[bi][1]) bi = i;
      const [k, c] = open.splice(bi, 1)[0];
      if (c > t.get(k)!) continue;
      for (const p of this.ins.get(k) ?? []) {
        const nc = c + this.time.get(p)!;
        if (nc < (t.get(p) ?? Infinity)) { t.set(p, nc); open.push([p, nc]); }
      }
    }
    this.trees.set(dest, t);
    return t;
  }

  timeTo(from: number, dest: number) { return this.tree(dest).get(from) ?? Infinity; }

  route(start: number, dest: number): Route | undefined {
    const t = this.tree(dest);
    if (!t.has(start)) return undefined;
    const dirs = [start];
    let k = start;
    while (this.built.dirs.get(k)!.to !== dest) {
      let b = -1, bc = Infinity;
      for (const o of this.outs.get(k)!) { const c = t.get(o) ?? Infinity; if (c < bc) { bc = c; b = o; } }
      if (b < 0 || dirs.length > 300) return undefined;
      dirs.push(b); k = b;
    }
    const r = this.info(dirs);
    return r.cost[0].some(Number.isFinite) ? r : undefined; // pas za separatorem może nie prowadzić do celu
  }

  fromNode(node: number, dest: number): Route | undefined {
    let best: number | undefined, bc = Infinity;
    for (const d of this.built.dirs.values()) if (d.from === node) { const c = this.timeTo(d.key, dest); if (c < bc) { bc = c; best = d.key; } }
    return best === undefined ? undefined : this.route(best, dest);
  }

  info(dirs: number[]): Route {
    const key = dirs.join();
    const hit = this.cache.get(key);
    if (hit) return hit;
    const cont: number[][] = [], cost: number[][] = [];
    for (let i = dirs.length - 1; i >= 0; i--) {
      const d = this.built.dirs.get(dirs[i])!;
      const c = d.lanes.map((l) => {
        if (i === dirs.length - 1) return 0;
        let m = Infinity;
        for (const q of l.conns) if (q.to.dir.key === dirs[i + 1]) m = Math.min(m, cost[i + 1][q.to.idx] + (q.drop ? 3 : 0));
        return m;
      });
      cont[i] = c;
      cost[i] = d.fixed ? c : c.map((_, l) => Math.min(...c.map((v, j) => v + Math.abs(l - j))));
    }
    const r = { dirs, cont, cost };
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(key, r);
    return r;
  }
}
