import * as THREE from 'three';

export type V3 = [number, number, number];

/** Prosty budowniczy siatki: trójkąty z normalnymi i kolorem, UV z położenia w świecie. */
export class Geo {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = [];
  constructor(readonly uvScale = 0) {}

  tri(a: V3, b: V3, c: V3, col: V3 = [1, 1, 1], uvs?: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); this.col.push(col[0], col[1], col[2]); if (this.uvScale) this.uv.push(p[0] * this.uvScale, p[2] * this.uvScale); }
    if (uvs) this.uv.push(...uvs);
  }
  /** Trójkąt zwrócony do góry niezależnie od kolejności punktów. */
  up(a: V3, b: V3, c: V3, col?: V3) {
    const s = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    if (s > 0) this.tri(a, b, c, col); else this.tri(a, c, b, col);
  }
  quad(a: V3, b: V3, c: V3, d: V3, col?: V3) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  quadUp(a: V3, b: V3, c: V3, d: V3, col?: V3) { this.up(a, b, c, col); this.up(a, c, d, col); }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, dx = 1, dz = 0, col?: V3) {
    // dx,dz: kierunek osi x pudełka
    const p = (i: number, j: number, k: number): V3 => { const a = (i * sx) / 2, b = (k * sz) / 2; return [cx + dx * a - dz * b, cy + (j * sy) / 2, cz + dz * a + dx * b]; };
    const f: [number, number, number][][] = [
      [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]],
      [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]],
      [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]], [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]],
    ];
    for (const q of f) { const [a, b, c, d] = q.map((r) => p(...r)); this.quad(a, b, c, d, col); }
  }

  cyl(x: number, y0: number, y1: number, z: number, r: number, n = 12, col?: V3) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI, b = ((i + 1) / n) * 2 * Math.PI;
      const A: V3 = [x + r * Math.cos(a), y0, z + r * Math.sin(a)], B: V3 = [x + r * Math.cos(b), y0, z + r * Math.sin(b)];
      this.quad(A, [A[0], y1, A[2]], [B[0], y1, B[2]], B, col);
      this.up([x, y1, z], [A[0], y1, A[2]], [B[0], y1, B[2]], col);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

export function noiseTexture(size: number, base: [number, number, number], spread: number, blobs: number, seed = 1): THREE.CanvasTexture {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, size, size);
  for (let i = 0; i < blobs; i++) {
    const x = rnd() * size, y = rnd() * size, r = (0.04 + rnd() * 0.13) * size, k = rnd() < 0.5 ? 0 : 255;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      const q = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      q.addColorStop(0, `rgba(${k},${k},${k},.035)`); q.addColorStop(1, `rgba(${k},${k},${k},0)`);
      g.fillStyle = q; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
  const d = g.getImageData(0, 0, size, size);
  for (let i = 0; i < d.data.length; i += 4) { const v = (rnd() - 0.5) * spread; d.data[i] += v; d.data[i + 1] += v; d.data[i + 2] += v; }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
