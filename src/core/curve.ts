/** Trasa w planie: prosta – łuk – prosta, z promieniem w każdym wierzchołku. */
export interface XZ { x: number; z: number }

export type Prim =
  | { kind: 'line'; x: number; z: number; dx: number; dz: number; len: number }
  | { kind: 'arc'; cx: number; cz: number; r: number; a0: number; sgn: 1 | -1; len: number; vertex: number };

export interface PathPoint { x: number; z: number; dx: number; dz: number; /** krzywizna, + = w prawo */ k: number }

export const normAngle = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
};
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const dist = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

export class Path {
  readonly starts: number[] = [];
  readonly length: number;
  /** odcięta środka łuku każdego wierzchołka wewnętrznego */
  constructor(readonly prims: Prim[], readonly vertexS: number[], readonly radii: number[]) {
    let s = 0;
    for (const p of prims) { this.starts.push(s); s += p.len; }
    this.length = s;
  }

  at(s: number): PathPoint {
    s = clamp(s, 0, this.length);
    let i = this.prims.length - 1;
    while (i > 0 && this.starts[i] > s) i--;
    const p = this.prims[i];
    const t = s - this.starts[i];
    if (p.kind === 'line') return { x: p.x + p.dx * t, z: p.z + p.dz * t, dx: p.dx, dz: p.dz, k: 0 };
    const a = p.a0 + (p.sgn * t) / p.r;
    const c = Math.cos(a), sn = Math.sin(a);
    return { x: p.cx + p.r * c, z: p.cz + p.r * sn, dx: -sn * p.sgn, dz: c * p.sgn, k: p.sgn / p.r };
  }

  /** Najbliższy punkt trasy. */
  project(x: number, z: number): { s: number; d: number } {
    let best = { s: 0, d: Infinity };
    for (let i = 0; i < this.prims.length; i++) {
      const p = this.prims[i];
      let t: number;
      if (p.kind === 'line') t = clamp((x - p.x) * p.dx + (z - p.z) * p.dz, 0, p.len);
      else {
        const sweep = p.len / p.r;
        let a = normAngle(Math.atan2(z - p.cz, x - p.cx) - p.a0) * p.sgn;
        if (a < 0) a += 2 * Math.PI;
        if (a > sweep) a = a - sweep < 2 * Math.PI - a ? sweep : 0;
        t = a * p.r;
      }
      const q = this.at(this.starts[i] + t);
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < best.d) best = { s: this.starts[i] + t, d };
    }
    return best;
  }
}

/** Buduje trasę. radii[i] dotyczy points[i]; 0 = największy możliwy. Końce ignorowane. Za duży promień jest przycinany. */
export function alignment(points: XZ[], radii: number[]): Path {
  // usuń powtórzone punkty wewnętrzne, zachowując indeksy
  const n = points.length;
  const legs: { dx: number; dz: number; len: number }[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1].x - points[i].x, dz = points[i + 1].z - points[i].z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) {
      const prev = legs[i - 1];
      legs.push({ dx: prev ? prev.dx : 1, dz: prev ? prev.dz : 0, len: 0 });
    } else legs.push({ dx: dx / len, dz: dz / len, len });
  }
  const theta = new Array<number>(n).fill(0);
  const want = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = legs[i - 1], b = legs[i];
    let th = Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz);
    if (a.len < 1e-6 || b.len < 1e-6) th = 0;
    theta[i] = th;
    const abs = Math.abs(th);
    if (abs < 1e-4 || abs > Math.PI - 0.02) want[i] = 0;
    else want[i] = radii[i] > 0 ? radii[i] * Math.tan(abs / 2) : Infinity;
  }
  const t = want.slice();
  for (let i = 0; i < n - 1; i++) {
    const L = legs[i].len, a = want[i], b = want[i + 1];
    if (a + b <= L) continue;
    let ta: number, tb: number;
    if (a <= L / 2) { ta = a; tb = L - a; } else if (b <= L / 2) { tb = b; ta = L - b; } else ta = tb = L / 2;
    t[i] = Math.min(t[i], ta);
    t[i + 1] = Math.min(t[i + 1], tb);
  }
  const prims: Prim[] = [], vertexS: number[] = [], eff = new Array<number>(n).fill(0);
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const leg = legs[i];
    const len = leg.len - t[i] - t[i + 1];
    if (len > 1e-6) {
      prims.push({ kind: 'line', x: points[i].x + leg.dx * t[i], z: points[i].z + leg.dz * t[i], dx: leg.dx, dz: leg.dz, len });
      s += len;
    }
    if (i + 1 < n - 1) {
      const abs = Math.abs(theta[i + 1]), tt = t[i + 1];
      if (tt > 1e-6 && abs > 1e-4) {
        const r = tt / Math.tan(abs / 2), sgn = theta[i + 1] > 0 ? 1 : -1;
        const px = points[i + 1].x - leg.dx * tt, pz = points[i + 1].z - leg.dz * tt;
        const cx = px - leg.dz * r * sgn, cz = pz + leg.dx * r * sgn;
        prims.push({ kind: 'arc', cx, cz, r, a0: Math.atan2(pz - cz, px - cx), sgn, len: r * abs, vertex: i + 1 });
        vertexS.push(s + (r * abs) / 2);
        eff[i + 1] = r;
        s += r * abs;
      } else vertexS.push(s);
    }
  }
  if (!prims.length) prims.push({ kind: 'line', x: points[0].x, z: points[0].z, dx: 1, dz: 0, len: 1e-3 });
  return new Path(prims, vertexS, eff);
}

/** Dzieli trasę w odciętej s, nie zmieniając jej kształtu. Zwraca wierzchołki wewnętrzne obu części. */
export function splitAlignment(points: XZ[], radii: number[], s: number) {
  const path = alignment(points, radii);
  const q = path.at(s);
  let i = path.prims.length - 1;
  while (i > 0 && path.starts[i] > s) i--;
  const p = path.prims[i];
  const inner = points.map((pt, j) => ({ x: pt.x, z: pt.z, r: path.radii[j] }));
  let left: (XZ & { r: number })[], right: (XZ & { r: number })[];
  if (p.kind === 'line') {
    // ostatni wierzchołek, którego łuk kończy się przed tym odcinkiem
    let v = 0;
    for (let j = 1; j < points.length - 1; j++) if (path.vertexS[j - 1] <= path.starts[i] + 1e-6) v = j;
    left = inner.slice(1, v + 1);
    right = inner.slice(v + 1, points.length - 1);
  } else {
    const v = p.vertex, t1 = (s - path.starts[i]) / p.r, t2 = p.len / p.r - t1;
    const A = path.at(path.starts[i] + 1e-9), B = path.at(path.starts[i] + p.len - 1e-9);
    const m1 = p.r * Math.tan(t1 / 2), m2 = p.r * Math.tan(t2 / 2);
    left = [...inner.slice(1, v), { x: A.x + A.dx * m1, z: A.z + A.dz * m1, r: p.r }];
    right = [{ x: B.x - B.dx * m2, z: B.z - B.dz * m2, r: p.r }, ...inner.slice(v + 1, points.length - 1)];
  }
  return { point: q, left, right };
}

/** Monotoniczny profil wysokości (Hermite, Fritsch–Carlson) z zadanymi pochyleniami na końcach. */
export function heightProfile(ss: number[], hs: number[], m0: number, m1: number): (s: number) => number {
  const S: number[] = [], H: number[] = [];
  for (let i = 0; i < ss.length; i++) {
    if (S.length && ss[i] - S[S.length - 1] < 0.5) { if (i === ss.length - 1) { S[S.length - 1] = ss[i]; H[H.length - 1] = hs[i]; } continue; }
    S.push(ss[i]); H.push(hs[i]);
  }
  const n = S.length;
  if (n < 2) return () => H[0] ?? 0;
  const d: number[] = [], m = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((H[i + 1] - H[i]) / (S[i + 1] - S[i]));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const a = S[i] - S[i - 1], b = S[i + 1] - S[i], w1 = 2 * b + a, w2 = b + 2 * a;
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  const lim = (v: number, sec: number) => (v * sec <= 0 ? 0 : Math.sign(v) * Math.min(Math.abs(v), 2.5 * Math.abs(sec)));
  m[0] = lim(m0, d[0]);
  m[n - 1] = lim(m1, d[n - 2]);
  return (s) => {
    s = clamp(s, S[0], S[n - 1]);
    let i = n - 2;
    while (i > 0 && S[i] > s) i--;
    const h = S[i + 1] - S[i], t = (s - S[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * H[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * H[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Punkty przecięcia dwóch tras: [s na a, s na b]. */
export function intersections(a: Path, b: Path): [number, number][] {
  const step = 2.5;
  const sample = (p: Path) => {
    const n = Math.max(1, Math.ceil(p.length / step)), out: { x: number; z: number; s: number }[] = [];
    for (let i = 0; i <= n; i++) { const s = (p.length * i) / n, q = p.at(s); out.push({ x: q.x, z: q.z, s }); }
    return out;
  };
  const A = sample(a), B = sample(b), res: [number, number][] = [];
  for (let i = 0; i < A.length - 1; i++) {
    const p = A[i], q = A[i + 1], rx = q.x - p.x, rz = q.z - p.z;
    const x0 = Math.min(p.x, q.x) - 0.01, x1 = Math.max(p.x, q.x) + 0.01, z0 = Math.min(p.z, q.z) - 0.01, z1 = Math.max(p.z, q.z) + 0.01;
    for (let j = 0; j < B.length - 1; j++) {
      const u = B[j], v = B[j + 1];
      if (Math.max(u.x, v.x) < x0 || Math.min(u.x, v.x) > x1 || Math.max(u.z, v.z) < z0 || Math.min(u.z, v.z) > z1) continue;
      const sx = v.x - u.x, sz = v.z - u.z, den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((u.x - p.x) * sz - (u.z - p.z) * sx) / den, w = ((u.x - p.x) * rz - (u.z - p.z) * rx) / den;
      if (t < -1e-6 || t > 1 + 1e-6 || w < -1e-6 || w > 1 + 1e-6) continue;
      const sa = p.s + t * (q.s - p.s), sb = u.s + w * (v.s - u.s);
      if (!res.some(([m, k]) => Math.abs(m - sa) < 1 && Math.abs(k - sb) < 1)) res.push([sa, sb]);
    }
  }
  return res;
}
