import { auxSpans, type Span } from './aux';
import { ROADS } from './catalog';
import type { Network } from './network';
import type { Prop, Seg } from './types';

export type Shape = 'tablica' | 'kolo' | 'trojkat' | 'romb' | 'osmiokat';
export type Mount = 'slup' | 'bramownica' | 'wysiegnik';
/** Tekst może zawierać strzałki (← ↑ → ↖ ↗ ↓ ↶), symbole (✈ 🅿 🏥 ⛽ ◎ 🚛) i numery dróg w klamrach, np. {S7}. */
export interface Board { shape: Shape; text: string; bg: string; edge: string; align: 'left' | 'center'; /** wysokość liter w metrach dla tablic, średnica dla pozostałych kształtów ×2 */ size: number }
export interface SignDesign { mount: Mount; boards: Board[] }

export const SIGN_KIND = 'tablica', MAX_BOARDS = 4, MAX_TEXT = 160, SIGN_CLEAR = 5.7;
export const SIGN_COLORS: [name: string, hex: string][] = [['zielony', '#00703c'], ['niebieski', '#0a4f9e'], ['biały', '#ffffff'], ['żółty', '#ffcc00'], ['brązowy', '#6b3f1d'], ['czerwony', '#c4161c'], ['pomarańczowy', '#f08a00'], ['czarny', '#15191c']];
const SHAPES: Shape[] = ['tablica', 'kolo', 'trojkat', 'romb', 'osmiokat'], MOUNTS: Mount[] = ['slup', 'bramownica', 'wysiegnik'];

export const board = (text: string, bg = '#00703c', o: Partial<Board> = {}): Board => ({ shape: 'tablica', text, bg, edge: '', align: 'left', size: 0.45, ...o });
/** Gotowe projekty do przeróbki. */
export const SIGN_TEMPLATES: [name: string, d: SignDesign][] = [
  ['Nad ekspresową', { mount: 'bramownica', boards: [board('{S7} {E77}\nWarszawa\nKielce\n↓ ↓'), board('{94} Kraków\nCentrum ◎\n↗')] }],
  ['Nad autostradą', { mount: 'bramownica', boards: [board('{A4} {E40}\nWrocław\nKatowice\n↓', '#0a4f9e'), board('{A4} {E40}\nRzeszów\n✈ Balice\n↗', '#0a4f9e')] }],
  ['Zjazd', { mount: 'wysiegnik', boards: [board('Zjazd 500 m\nMistrzejowice\n↗')] }],
  ['Drogowskaz', { mount: 'slup', boards: [board('↑ {S7} Warszawa\n← Centrum ◎\n→ 🏥 Szpital', '#00703c', { size: 0.26 })] }],
  ['Miejscowość', { mount: 'slup', boards: [board('Kraków', '#00703c', { size: 0.34, align: 'center' })] }],
  ['Atrakcja', { mount: 'slup', boards: [board('Kopalnia Soli\n„Wieliczka”  12 km', '#6b3f1d', { size: 0.26 })] }],
  ['Ostrzeżenie', { mount: 'slup', boards: [board('!', '#ffcc00', { shape: 'trojkat', edge: '#c4161c', align: 'center' })] }],
  ['Zakaz', { mount: 'slup', boards: [board('3,5 t', '#ffffff', { shape: 'kolo', edge: '#c4161c', align: 'center' })] }],
  ['Objazd', { mount: 'slup', boards: [board('Objazd →', '#ffcc00', { size: 0.3 })] }],
];

/** Przyjmuje dane z pliku lub zapisu i zostawia tylko poprawny projekt. */
export function cleanSign(v: unknown): SignDesign | undefined {
  const d = v as SignDesign;
  if (!d || typeof d !== 'object' || !Array.isArray(d.boards)) return undefined;
  const col = (c: unknown, def: string) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : def);
  const boards = d.boards.slice(0, MAX_BOARDS).filter((b) => b && typeof b === 'object').map((b): Board => ({
    shape: SHAPES.includes(b.shape) ? b.shape : 'tablica', text: String(b.text ?? '').slice(0, MAX_TEXT), bg: col(b.bg, '#00703c'), edge: col(b.edge, ''), align: b.align === 'center' ? 'center' : 'left', size: Number.isFinite(b.size) ? Math.min(0.9, Math.max(0.15, b.size)) : 0.45,
  }));
  return boards.length ? { mount: MOUNTS.includes(d.mount) ? d.mount : 'slup', boards } : undefined;
}

export interface SignRoad { seg: Seg; rev: boolean; s: number; /** zakres poprzeczny jezdni w układzie kierunku jazdy, + = w prawo */ lo: number; hi: number }
/** Poprzeczny zasięg jezdni jednego kierunku; bez pasa rozdziału bramownica obejmuje całą drogę. */
export function carriage(seg: Seg, rev: boolean): [number, number] {
  const c = ROADS[seg.type], n = rev ? seg.r.length : seg.f.length, o = rev ? seg.f.length : seg.r.length;
  if (!o) { const w = (n * c.laneW) / 2 + c.shoulder; return [-w, w]; }
  const side = (k: number) => c.median / 2 + k * c.laneW + c.shoulder;
  return [c.median >= 1.5 ? 0 : -side(o), side(n)];
}
/** Szerokość pasów włączania i wyłączania w tym miejscu, z zapasem na klin. */
const extra = (aux: Map<number, Span[]>, seg: Seg, rev: boolean, s: number) => Math.max(0, ...(aux.get(seg.id * 2 + (rev ? 1 : 0)) ?? []).filter((q) => s > q.a - 26 && s < q.b + 26).map((q) => q.n)) * ROADS[seg.type].laneW;
/** Droga, nad którą wisi znak: ta sama wysokość i ten sam kierunek jazdy. */
export function signRoad(net: Network, p: { x: number; z: number; h?: number; rot: number }, tol = 3): SignRoad | undefined {
  let best: SignRoad | undefined, bd = tol; const aux = auxSpans(net);
  for (const seg of net.segs.values()) {
    if (seg.ring) continue;
    const g = net.geom(seg), q = g.path.project(p.x, p.z); if (q.d >= bd || Math.abs(g.h(q.s) - (p.h ?? 0)) > 2.5) continue;
    const at = g.path.at(q.s), c = at.dx * Math.cos(p.rot) + at.dz * Math.sin(p.rot), rev = c < 0;
    if (Math.abs(c) < 0.6 || !(rev ? seg.r : seg.f).length) continue;
    const [lo, hi] = carriage(seg, rev); bd = q.d; best = { seg, rev, s: q.s, lo, hi: hi + extra(aux, seg, rev, q.s) };
  }
  return best;
}
/** Znaki nad jezdnią, pod którymi nie ma już drogi. */
export const orphanSigns = (net: Network): Prop[] => [...net.props.values()].filter((p) => p.sign && p.sign.mount !== 'slup' && !signRoad(net, p));

/** Miejsce znaku dla punktu wskazanego myszą: nad jezdnią, na poboczu najbliższej drogi albo swobodnie w terenie. half = pół szerokości tablicy. */
export function signSpot(net: Network, x: number, z: number, h: number, mount: Mount, half: number, rot: number, keep = false): { x: number; z: number; h: number; rot: number } | undefined {
  let b: { seg: Seg; s: number; d: number; lat: number; hw: number } | undefined;
  for (const seg of net.segs.values()) {
    if (seg.ring) continue;
    const g = net.geom(seg), q = g.path.project(x, z), hw = net.halfWidth(seg); if (q.d - hw > (mount === 'slup' && !keep ? 7 : 14) || Math.abs(g.h(q.s) - h) > 3) continue;
    const at = g.path.at(q.s); if (!b || q.d - hw < b.d) b = { seg, s: q.s, d: q.d - hw, lat: -(x - at.x) * at.dz + (z - at.z) * at.dx, hw };
  }
  if (!b) return mount === 'slup' ? { x, z, h: 0, rot } : undefined;
  const g = net.geom(b.seg), at = g.path.at(b.s), two = b.seg.r.length > 0, hs = g.h(b.s), cl = ROADS[b.seg.type];
  const rev = two && (keep ? at.dx * Math.cos(rot) + at.dz * Math.sin(rot) < 0 : b.lat < 0), k = rev ? -1 : 1, dir = Math.atan2(at.dz * k, at.dx * k);
  if (mount !== 'slup') return { x: at.x, z: at.z, h: hs, rot: dir };
  const side = two || b.lat >= 0 ? 1 : -1, [lo, hi] = carriage(b.seg, rev), off = (side > 0 ? hi + extra(auxSpans(net), b.seg, rev, b.s) : -lo) + cl.sidewalk + (cl.sidewalk ? 0.2 : 0.7) + half;
  return { x: at.x - at.dz * k * off * side, z: at.z + at.dx * k * off * side, h: hs, rot: dir };
}
