import * as THREE from 'three';
import { ROADS } from '../core/catalog';
import type { Network } from '../core/network';
import { SIGN_CLEAR, signRoad, type Board, type SignDesign } from '../core/sign';
import type { Prop } from '../core/types';
import { Geo, type V3 } from './geo';

const FONT = "Overpass, Arial, sans-serif", POLE: V3 = [0.52, 0.55, 0.58], BACK: V3 = [0.45, 0.47, 0.49];
type G = CanvasRenderingContext2D;
type Tok = { w: number; draw: (g: G, x: number, y: number) => void };
const dark = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 150; };
const ANG: Record<string, number> = { '↑': 0, '↗': 45, '→': 90, '↘': 135, '↓': 180, '↙': 225, '←': 270, '↖': 315 };
export const SIGN_SYMBOLS = ['↑', '←', '→', '↖', '↗', '↓', '↶', '✈', '🅿', '🏥', '⛽', '◎', '🚛'];
const SPLIT = /(\{[^{}]{1,8}\}|[←↑→↓↖↗↘↙↶✈◎⛽]|🅿|🏥|🚛)/u;

/** Kolory tabliczki z numerem: A, S i krajowe czerwone, E zielone, wojewódzkie żółte. */
const shield = (t: string): [string, string] => (/^E/i.test(t) ? ['#00703c', '#fff'] : /^\d{3}$/.test(t) ? ['#ffcc00', '#111'] : ['#c4161c', '#fff']);

function token(g: G, t: string, k: number, ink: string): Tok {
  const box = (w: number, fill: string, stroke: string, f: (g: G) => void): Tok => ({ w: w * k, draw: (c, x, y) => { c.save(); c.translate(x, y); c.scale(k, k); c.fillStyle = fill; c.beginPath(); c.roundRect(0, -1.12, w, 1.3, 0.16); c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 0.07; c.stroke(); } f(c); c.restore(); } });
  if (t[0] === '{') {
    const s = t.slice(1, -1).trim(), [bg, fg] = shield(s); g.font = `800 100px ${FONT}`;
    const w = g.measureText(s).width / 100 * 0.98 + 0.5;
    return box(w, bg, '#fff', (c) => { c.fillStyle = fg; c.font = `800 0.98px ${FONT}`; c.scale(0.01, 0.01); c.font = `800 98px ${FONT}`; c.fillText(s, 25, -10); });
  }
  if (t in ANG || t === '↶') return { w: 1.15 * k, draw: (c, x, y) => {
    c.save(); c.translate(x + 0.57 * k, y - 0.42 * k); c.scale(k, k); c.rotate(((ANG[t] ?? 0) * Math.PI) / 180); c.strokeStyle = c.fillStyle = ink; c.lineWidth = 0.2; c.beginPath();
    if (t === '↶') { c.moveTo(0.3, 0.62); c.lineTo(0.3, -0.12); c.arc(0, -0.12, 0.3, 0, Math.PI, true); c.lineTo(-0.3, 0.1); c.stroke(); c.beginPath(); c.moveTo(-0.62, 0.06); c.lineTo(0.02, 0.06); c.lineTo(-0.3, 0.6); }
    else { c.moveTo(0, 0.66); c.lineTo(0, -0.2); c.stroke(); c.beginPath(); c.moveTo(-0.42, -0.06); c.lineTo(0, -0.68); c.lineTo(0.42, -0.06); c.lineTo(0, -0.2); }
    c.closePath(); c.fill(); c.restore();
  } };
  const lit = (s: string) => (c: G) => { c.fillStyle = '#fff'; c.scale(0.01, 0.01); c.font = `800 115px ${FONT}`; c.textAlign = 'center'; c.fillText(s, 65, -6); };
  if (t === '🅿') return box(1.3, '#0a4f9e', '#fff', lit('P'));
  if (t === '🏥') return box(1.3, '#0a4f9e', '#fff', lit('H'));
  if (t === '✈') return box(1.3, '#fff', '#111', (c) => { c.translate(0.65, -0.47); c.rotate(Math.PI / 4); c.fillStyle = '#111'; c.beginPath(); for (const [x, y] of [[0, -0.55], [0.09, -0.4], [0.09, -0.12], [0.52, 0.14], [0.52, 0.26], [0.09, 0.12], [0.07, 0.38], [0.2, 0.48], [0.2, 0.56], [0, 0.5], [-0.2, 0.56], [-0.2, 0.48], [-0.07, 0.38], [-0.09, 0.12], [-0.52, 0.26], [-0.52, 0.14], [-0.09, -0.12], [-0.09, -0.4]]) c.lineTo(x, y); c.fill(); });
  if (t === '⛽') return box(1.3, '#fff', '#111', (c) => { c.fillStyle = '#111'; c.fillRect(0.28, -0.95, 0.5, 0.95); c.fillStyle = '#fff'; c.fillRect(0.36, -0.86, 0.34, 0.26); c.strokeStyle = '#111'; c.lineWidth = 0.08; c.beginPath(); c.moveTo(0.78, -0.45); c.lineTo(0.92, -0.45); c.lineTo(0.92, -0.15); c.arc(0.99, -0.15, 0.07, Math.PI, 0, true); c.lineTo(1.06, -0.7); c.lineTo(0.9, -0.88); c.stroke(); });
  if (t === '◎') return box(1.3, '#fff', '#111', (c) => { c.strokeStyle = c.fillStyle = '#111'; c.lineWidth = 0.1; c.beginPath(); c.arc(0.65, -0.47, 0.42, 0, 7); c.stroke(); c.beginPath(); c.arc(0.65, -0.47, 0.2, 0, 7); c.fill(); });
  if (t === '🚛') return box(1.6, '#fff', '#111', (c) => { c.fillStyle = '#111'; c.fillRect(0.14, -0.86, 0.86, 0.58); c.beginPath(); c.moveTo(1.05, -0.72); c.lineTo(1.28, -0.72); c.lineTo(1.46, -0.46); c.lineTo(1.46, -0.2); c.lineTo(1.05, -0.2); c.fill(); for (const x of [0.36, 0.62, 1.24]) { c.beginPath(); c.arc(x, -0.13, 0.13, 0, 7); c.fill(); } });
  g.font = `700 100px ${FONT}`;
  return { w: (g.measureText(t).width / 100) * 1.2 * k, draw: (c, x, y) => { c.save(); c.translate(x, y); c.scale((k * 1.2) / 100, (k * 1.2) / 100); c.fillStyle = ink; c.font = `700 100px ${FONT}`; c.fillText(t, 0, 0); c.restore(); } };
}

/** Rysuje tablicę; w i h to wymiary w metrach. Ten sam obraz trafia do podglądu i na znak w grze. */
export function drawBoard(b: Board): { canvas: HTMLCanvasElement; w: number; h: number } {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, ink = dark(b.bg) ? '#ffffff' : '#15191c', k = b.size;
  const lines = b.text.split('\n').slice(0, 6).map((l) => l.split(SPLIT).filter(Boolean).map((t) => token(g, t, 1, ink)));
  const wid = (l: Tok[]) => l.reduce((s, t) => s + t.w, 0) + Math.max(0, l.length - 1) * 0.12, tw = Math.max(0.6, ...lines.map(wid)), lh = 1.75, th = lines.length * lh - 0.55;
  const rows = (x0: number, y0: number, s: number, center: boolean, width: number) => lines.forEach((l, i) => { g.save(); g.translate(x0, y0); g.scale(s, s); let x = center ? (width - wid(l)) / 2 : 0; for (const t of l) { t.draw(g, x, i * lh + 1.05); x += t.w + 0.12; } g.restore(); });
  if (b.shape === 'tablica') {
    const pad = 0.62, w = (tw + 2 * pad) * k, h = (th + 2 * pad) * k, px = Math.min(190, 1000 / w, 1000 / h); canvas.width = Math.ceil(w * px); canvas.height = Math.ceil(h * px); g.scale(px, px);
    const r = 0.42 * k, ln = 0.13 * k; g.fillStyle = b.bg; g.beginPath(); g.roundRect(0, 0, w, h, r); g.fill();
    g.strokeStyle = b.edge || ink; g.lineWidth = ln; g.beginPath(); g.roundRect(ln * 1.3, ln * 1.3, w - ln * 2.6, h - ln * 2.6, r * 0.75); g.stroke();
    rows(pad * k, pad * k + 0.03 * k, k, b.align === 'center', tw); return { canvas, w, h };
  }
  const d = b.size * 2.2, n = 320; canvas.width = canvas.height = n; g.translate(n / 2, n / 2);
  const path = (s: number) => { g.beginPath(); if (b.shape === 'kolo') g.arc(0, 0, s, 0, 7); else if (b.shape === 'romb') { for (let i = 0; i < 4; i++) g.lineTo(s * Math.sin((i * Math.PI) / 2), -s * Math.cos((i * Math.PI) / 2)); } else if (b.shape === 'osmiokat') { for (let i = 0; i < 8; i++) g.lineTo(s * Math.cos(Math.PI / 8 + (i * Math.PI) / 4), s * Math.sin(Math.PI / 8 + (i * Math.PI) / 4)); } else for (const [x, y] of [[0, -0.95], [1, 0.8], [-1, 0.8]]) g.lineTo(x * s, y * s); g.closePath(); };
  const R = n / 2 - 4, edge = b.edge || ink; g.lineJoin = 'round'; path(b.shape === 'trojkat' ? R - 8 : R); g.fillStyle = edge; g.strokeStyle = edge; g.fill(); if (b.shape === 'trojkat') { g.lineWidth = 16; g.stroke(); }
  g.save(); if (b.shape === 'trojkat') g.translate(0, 13); path(R * (b.shape === 'trojkat' ? 0.66 : b.shape === 'osmiokat' ? 0.92 : 0.77)); g.fillStyle = b.bg; g.fill(); g.restore();
  const room = R * (b.shape === 'trojkat' ? 0.72 : b.shape === 'romb' ? 0.85 : 1.2), s = Math.min(room / tw, room / th), y = b.shape === 'trojkat' ? R * 0.27 : 0; rows((-tw * s) / 2, y - (th * s) / 2 + 0.03 * s, s, true, tw);
  return { canvas, w: d, h: d };
}

interface Face { w: number; h: number; mat: THREE.MeshStandardMaterial }
const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });

/** Własne znaki gracza: słupki, bramownice i wysięgniki. */
export class BoardLayer {
  group = new THREE.Group(); private ghostG = new THREE.Group();
  private cache = new Map<string, Face>();
  constructor(readonly root: THREE.Object3D) { root.add(this.group, this.ghostG); void document.fonts?.load(`700 20px Overpass`, 'Łódź').then(() => { this.cache.forEach((f) => { f.mat.map?.dispose(); f.mat.dispose(); }); this.cache.clear(); this.last?.(); }); }
  private last?: () => void;

  private face(b: Board): Face {
    const key = JSON.stringify(b), hit = this.cache.get(key); if (hit) return hit;
    const { canvas, w, h } = drawBoard(b), t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const f = { w, h, mat: new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: 0.45, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.16 }) };
    this.cache.set(key, f); return f;
  }
  /** Pół szerokości najszerszej tablicy w metrach. */
  half(d: SignDesign) { return Math.max(...d.boards.map((b) => this.face(b).w)) / 2; }
  private clear(g: THREE.Group) { for (const c of [...g.children]) { g.remove(c); (c as THREE.Mesh).geometry.dispose(); } }

  set(net: Network) {
    this.last = () => this.set(net); this.clear(this.group); const used = new Set<THREE.Material>();
    for (const p of net.props.values()) if (p.sign) { this.make(net, p, this.group); for (const b of p.sign.boards) used.add(this.face(b).mat); }
    if (this.cache.size > 80) for (const [k, f] of this.cache) if (!used.has(f.mat)) { f.mat.map?.dispose(); f.mat.dispose(); this.cache.delete(k); }
  }
  ghost(net: Network, p: Prop | null) { this.clear(this.ghostG); if (p?.sign) this.make(net, p, this.ghostG); }
  pick(ray: THREE.Raycaster): number | undefined { return ray.intersectObjects(this.group.children, false).find((h) => h.object.userData.prop !== undefined)?.object.userData.prop as number | undefined; }

  private make(net: Network, p: Prop, out: THREE.Group) {
    const d = p.sign!, faces = d.boards.map((b) => this.face(b)), dx = Math.cos(p.rot), dz = Math.sin(p.rot), rx = -dz, rz = dx, y0 = p.h ?? 0, geo = new Geo();
    // punkt w układzie jazdy: w prawo od osi i wzdłuż
    const at = (lat: number, along = 0): [number, number] => [p.x + rx * lat + dx * along, p.z + rz * lat + dz * along];
    const plate = (f: Face, lat: number, y: number, k: number) => {
      const w = f.w * k, h = f.h * k, m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), f.mat), [x, z] = at(lat, -0.2);
      m.position.set(x, y, z); m.rotation.y = Math.atan2(-dx, -dz); m.castShadow = true; m.userData.prop = p.id; out.add(m);
      const [bx, bz] = at(lat, -0.14); if (h > 0.9 && w > 1.3) geo.box(bx, y, bz, 0.05, h * 0.94, w * 0.94, dx, dz, BACK); else geo.box(bx, y, bz, 0.03, h * 0.5, w * 0.4, dx, dz, BACK);
    };
    if (d.mount === 'slup') {
      const W = Math.max(...faces.map((f) => f.w)), H = faces.reduce((s, f) => s + f.h + 0.1, -0.1), top = 2.1 + H; let y = top;
      for (const o of W > 1.5 ? [-W * 0.32, W * 0.32] : [0]) { const [x, z] = at(o); geo.cyl(x, y0 - 0.3, y0 + top - 0.05, z, W > 3 ? 0.09 : 0.045, 10, POLE); }
      for (const f of faces) { plate(f, 0, y0 + y - f.h / 2, 1); y -= f.h + 0.1; }
    } else {
      const r = signRoad(net, p), over = d.mount === 'bramownica', c = r && ROADS[r.seg.type], walk = c?.sidewalk ?? 0;
      const lo = r?.lo ?? -5, hi = r?.hi ?? 5, wide = lo < 0, right = hi + walk + 0.7, left = over ? (wide ? lo - walk - 0.7 : lo) : Math.max(lo, 0);
      const gap = 0.35, lane0 = wide && r?.seg.r.length ? 0 : lo, room = hi - lane0 + 0.4, sum = faces.reduce((s, f) => s + f.w + gap, -gap), k = Math.min(1, room / sum), H = Math.max(...faces.map((f) => f.h)) * k, base = y0 + SIGN_CLEAR, beam = base + H / 2;
      let x = lane0 + (hi - lane0 - sum * k) / 2; const first = x;
      for (const f of faces) { plate(f, x + (f.w * k) / 2, base + (f.h * k) / 2, k); x += (f.w + gap) * k; }
      const end = over ? left : Math.max(first - 0.2, left), len = right - end, mid = (right + end) / 2;
      const posts = over ? [left, right] : [right];
      for (const q of posts) { const [px, pz] = at(q, 0.25); geo.box(px, (y0 - 0.4 + beam + 0.75) / 2, pz, 0.34, beam + 0.75 - y0 + 0.4, 0.34, dx, dz, POLE); geo.box(px, y0 + 0.15, pz, 0.9, 0.4, 0.9, dx, dz, [0.62, 0.62, 0.6]); }
      for (const [yy, a] of [[beam + 0.55, 0], [beam + 0.55, 0.5], [beam - 0.35, 0], [beam - 0.35, 0.5]]) { const [bx, bz] = at(mid, a); geo.box(bx, yy, bz, 0.1, 0.1, len, dx, dz, POLE); }
      const n = Math.max(2, Math.round(len / 1.1)); // kratownica
      for (let i = 0; i < n; i++) for (const a of [0, 0.5]) {
        const A = end + (len * i) / n, B = end + (len * (i + 1)) / n, u = i % 2 ? 1 : -1, y1 = beam + 0.1 - 0.45 * u, y2 = beam + 0.1 + 0.45 * u, t = 0.035, [x1, z1] = at(A, a), [x2, z2] = at(B, a);
        for (const [q, v] of [[-t, 0], [t, 0], [0, -t], [0, t]] as const) { const P: V3 = [x1 + dx * v, y1 + q, z1 + dz * v], Q: V3 = [x2 + dx * v, y2 + q, z2 + dz * v], P2: V3 = [x1 - dx * q, y1 + v, z1 - dz * q], Q2: V3 = [x2 - dx * q, y2 + v, z2 - dz * q]; geo.quad(P, P2, Q2, Q, POLE); geo.quad(Q, Q2, P2, P, POLE); }
      }
    }
    const m = new THREE.Mesh(geo.build(), metal); m.castShadow = true; m.userData.prop = p.id; out.add(m);
  }
}
