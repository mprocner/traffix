/** Łamana 3D próbkowana równomiernie – tor jazdy pojazdu. */
export class Line {
  readonly n: number; readonly len: number; readonly ds: number;
  readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array;

  constructor(px: number[], py: number[], pz: number[], step = 2) {
    const cum = [0];
    for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]));
    const total = cum[cum.length - 1];
    this.len = Math.max(total, 0.05);
    this.n = Math.max(2, Math.ceil(total / step) + 1);
    this.ds = this.len / (this.n - 1);
    this.x = new Float32Array(this.n); this.y = new Float32Array(this.n); this.z = new Float32Array(this.n);
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      const s = Math.min(i * this.ds, total);
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const d = cum[j + 1] - cum[j], t = d > 1e-9 ? (s - cum[j]) / d : 0;
      this.x[i] = px[j] + (px[j + 1] - px[j]) * t;
      this.y[i] = py[j] + (py[j + 1] - py[j]) * t;
      this.z[i] = pz[j] + (pz[j + 1] - pz[j]) * t;
    }
  }

  /** Punkt w odciętej s; out = [x, y, z]. Poza zakresem ekstrapoluje. */
  point(s: number, out: number[]) {
    let i = Math.floor(s / this.ds);
    if (i < 0) i = 0; else if (i > this.n - 2) i = this.n - 2;
    const t = s / this.ds - i;
    out[0] = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out[1] = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    out[2] = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
  }

  dir(s: number): [number, number] {
    let i = Math.floor(s / this.ds);
    if (i < 0) i = 0; else if (i > this.n - 2) i = this.n - 2;
    const dx = this.x[i + 1] - this.x[i], dz = this.z[i + 1] - this.z[i], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
}
