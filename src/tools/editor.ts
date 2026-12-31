import * as THREE from 'three';
import { auxSpots, freshAux } from '../core/aux';
import { ROADS } from '../core/catalog';
import { alignment, heightProfile, normAngle, type Path } from '../core/curve';
import { blockedProps, isBuilding, propDist } from '../core/footprint';
import { SIGN_KIND, SIGN_TEMPLATES, signSpot, type SignDesign } from '../core/sign';
import { turboMinR } from '../core/turbo';
import { chainOf, moveViaductEnd, pointAt, project, viaducts } from '../core/viaduct';
import type { DrawPoint, Network } from '../core/network';
import type { Plot, Prop, RoadSpec, RoadType } from '../core/types';
import { Geo, type V3 } from '../render/geo';
import { propDef } from '../render/props';
import type { World } from '../render/world';

export type Tool = 'select' | 'road' | 'ring' | 'junction' | 'props' | 'sign' | 'bulldoze' | 'scale';
export interface Sel { kind: 'seg' | 'node' | 'ring' | 'prop'; id: number }
export interface Limits { roads: RoadType[]; maxH: number; maxLanes: number; budget: number; plot: Plot }
export interface Host {
  world: World; net: Network; /** skrzyżowanie z ustawieniami (nie zwykły rozjazd) */ isCross(id: number): boolean; /** szerokość jezdni z chodnikami na lewo i prawo od osi */ sides(id: number): [number, number, ((s: number) => number)?]; limits: Limits; locked: boolean;
  /** Wykonuje zmianę; zwraca false, gdy została odrzucona (powód pokazuje sam). */
  commit(fn: (n: Network) => string | undefined): boolean;
  toast(msg: string): void; changed(): void; /** punkt drogi pod kursorem (−1 = żaden) */ hot(i: number): void; tip(html: { text: string; bad?: boolean } | null, x: number, y: number): void;
}
/** Miejsce na zaznaczonej drodze, które można chwycić myszą. */
interface Handle { what: 'bend' | 'node' | 'ring' | 'span'; id: number; i: number; x: number; z: number; h: number; tip: string }
type Drag = { what: 'bend' | 'node' | 'ring' | 'prop' | 'span'; id: number; i: number; h: number; moved: boolean; to?: { x: number; z: number }; /** wolny koniec nad inną drogą */ join?: { node?: number; seg?: number; s?: number } };
interface Snap { x: number; z: number; h: number; node?: number; seg?: number; free: boolean }

const C = { ok: [0.12, 0.45, 0.95] as V3, bad: [0.9, 0.12, 0.1] as V3, sel: [1, 0.8, 0] as V3, line: [1, 1, 1] as V3, node: [0.05, 0.35, 0.75] as V3 };

export class Editor {
  tool: Tool = 'select'; sel: Sel | null = null;
  spec: RoadSpec = { type: 'ulica', f: 1, r: 1 }; height = 0; radius = 0; /** nowa łącznica dostaje pas włączania i wyłączania */ aux = true;
  ring = { r: 18, lanes: 1, turbo: false }; sign: SignDesign = structuredClone(SIGN_TEMPLATES[0][1]); prop = 'drzewo1'; propRot = 0;
  pts: DrawPoint[] = [];
  onScale?: (a: { x: number; z: number }, b: { x: number; z: number }) => void;
  private hover: Sel | null = null; private snap: Snap | null = null;
  private g = new THREE.Group(); private mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, toneMapped: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  private down: { x: number; y: number; t: number } | null = null;
  private drag: Drag | null = null; /** wyróżniony numer punktu */ hot = -1;
  private ev: PointerEvent | null = null; private dirty = false;
  private rdown: { x: number; y: number } | null = null;

  constructor(private host: Host) {
    this.g.renderOrder = 10; host.world.overlay.add(this.g);
    const el = host.world.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.onDown(e), true);
    el.addEventListener('pointermove', (e) => { this.ev = e; this.dirty = true; });
    el.addEventListener('pointerleave', () => { this.ev = null; this.hover = null; this.host.world.boards.ghost(this.host.net, null); this.host.tip(null, 0, 0); this.dirty = true; });
    addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('dblclick', (e) => this.onDouble(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setTool(t: Tool) { this.tool = t; this.pts = []; this.drag = null; this.hover = null; this.host.world.boards.ghost(this.host.net, null); if (t !== 'select' && t !== 'junction') this.sel = null; this.host.tip(null, 0, 0); this.touch(); this.host.changed(); }
  select(s: Sel | null) { this.sel = s; this.touch(); this.host.changed(); }
  touch() { this.dirty = true; }
  setHeight(h: number) { this.height = Math.max(0, Math.min(this.host.limits.maxH, Math.round(h * 2) / 2)); this.touch(); this.host.changed(); }
  setRadius(r: number) { this.radius = Math.max(0, Math.min(400, r)); if (this.radius > 0 && this.radius < 8) this.radius = 8; this.touch(); this.host.changed(); }
  cancel() { if (this.pts.length) this.pts = []; else if (this.sel) this.sel = null; else this.setTool('select'); this.touch(); this.host.changed(); }
  back() { this.pts.pop(); this.touch(); this.host.changed(); }

  // ---- wskazywanie ----
  private px(e: { clientX: number; clientY: number }) { const r = this.host.world.renderer.domElement.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private near(e: PointerEvent, x: number, h: number, z: number) { const p = this.px(e), s = this.host.world.toScreen(x, h, z); return s.ok ? Math.hypot(s.x - p.x, s.y - p.y) : 1e9; }

  private nodeAt(e: PointerEvent, tol: number, ok: (h: number) => boolean = () => true) {
    let b, bd = tol;
    for (const n of this.host.net.nodes.values()) { if (!ok(n.h)) continue; const d = this.near(e, n.x, n.h, n.z); if (d < bd) { bd = d; b = n; } }
    return b;
  }
  /** Droga pod kursorem: punkt na jej wysokości musi trafić w jezdnię. */
  private segAt(e: PointerEvent, ok: (h: number) => boolean = () => true, extra = 0) {
    let best: { id: number; s: number; x: number; z: number; h: number } | undefined, bh = -1;
    for (const s of this.host.net.segs.values()) {
      const g = this.host.net.geom(s), hs = [...new Set([0, 1, 2, 3, 4].map((i) => Math.round(g.h((g.path.length * i) / 4) * 2) / 2))];
      for (const h0 of hs) {
        const p = this.host.world.pick(e, h0); if (!p) continue;
        let q = g.path.project(p.x, p.z), h = g.h(q.s);
        const p2 = this.host.world.pick(e, h); if (p2) { q = g.path.project(p2.x, p2.z); h = g.h(q.s); }
        if (q.d > this.host.net.halfWidth(s) + extra || !ok(h) || h < bh) continue;
        const at = g.path.at(q.s); bh = h; best = { id: s.id, s: q.s, x: at.x, z: at.z, h };
      }
    }
    return best;
  }
  private propAt(e: PointerEvent): Prop | undefined {
    const p = this.host.world.pick(e, 1); if (!p) return undefined;
    return [...this.host.net.props.values()].filter((q) => propDist(q, p.x, p.z) < 1.2).sort((a, b) => propDist(a, p.x, p.z) - propDist(b, p.x, p.z))[0];
  }

  private snapAt(e: PointerEvent): Snap | null {
    const first = !this.pts.length, h = this.height, ok = (q: number) => first || Math.abs(q - h) < 3;
    const n = this.nodeAt(e, 16, ok);
    if (n) return { x: n.x, z: n.z, h: n.h, node: n.id, free: false };
    const s = this.segAt(e, ok, 1.5);
    if (s) return { x: s.x, z: s.z, h: s.h, seg: s.id, free: false };
    const p = this.host.world.pick(e, h); if (!p) return null;
    const last = this.pts[this.pts.length - 1];
    if (last && !e.altKey) { // prowadnice: na wprost, prostopadle i pod 45°
      const base = this.heading(), dx = p.x - last.x, dz = p.z - last.z, l = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      for (let k = 0; k < 8; k++) { const t = base + (k * Math.PI) / 4, d = normAngle(a - t); if (Math.abs(d) < 0.05) { p.x = last.x + Math.cos(t) * l; p.z = last.z + Math.sin(t) * l; break; } }
    }
    return { ...p, h, free: true };
  }
  private heading(): number {
    const n = this.pts.length, p = this.pts[n - 1];
    if (n > 1) return Math.atan2(p.z - this.pts[n - 2].z, p.x - this.pts[n - 2].x);
    if (p.node !== undefined) { const s = this.host.net.arms(p.node)[0]; if (s) { const g = this.host.net.geom(s).path, q = g.at(s.a === p.node ? 0 : g.length); return Math.atan2(q.dz, q.dx); } }
    if (p.seg !== undefined) { const s = this.host.net.segs.get(p.seg); if (s) { const g = this.host.net.geom(s).path, q = g.at(g.project(p.x, p.z).s); return Math.atan2(q.dz, q.dx); } }
    return 0;
  }

  // ---- mysz ----
  private onDown(e: PointerEvent) {
    if (e.button === 2) { this.rdown = { x: e.clientX, y: e.clientY }; return; }
    if (e.button !== 0) return;
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
    const c = this.host.world.controls; c.mouseButtons.LEFT = null as unknown as THREE.MOUSE;
    if (this.host.locked) { c.mouseButtons.LEFT = THREE.MOUSE.PAN; return; }
    if (this.tool === 'select') {
      this.drag = this.grab(e);
      if (!this.drag) c.mouseButtons.LEFT = THREE.MOUSE.PAN; // przeciąganie pustego miejsca przesuwa widok
    }
  }
  /** Uchwyty zaznaczonej drogi: punkty, końce oraz początki i końce wiaduktów. */
  private handles(): Handle[] {
    const n = this.host.net, g = this.sel?.kind === 'seg' ? n.segs.get(this.sel.id) : undefined, out: Handle[] = []; if (!g || g.locked || g.ring) return out;
    g.bends.forEach((b, i) => out.push({ what: 'bend', id: g.id, i, x: b.x, z: b.z, h: b.h, tip: `Punkt ${i + 1}: przeciągnij, żeby przesunąć` }));
    for (const k of [g.a, g.b]) { const q = n.nodes.get(k)!, d = this.dragNode(k), arms = n.arms(k).length; if (d && d.what !== 'prop') out.push({ what: d.what, id: d.id, i: 0, x: q.x, z: q.z, h: q.h, tip: d.what === 'ring' ? 'Przeciągnij, żeby przesunąć rondo' : arms === 1 ? 'Koniec drogi: przeciągnij, także na inną drogę' : arms === 2 ? 'Połączenie odcinków: przeciągnij' : 'Skrzyżowanie: przeciągnij' }); }
    const c = chainOf(n, g.id);
    if (c) viaducts(c).forEach((v, i) => ([0, 1] as const).forEach((side) => { if (v.free[side]) { const p = pointAt(c, side ? v.b : v.a); out.push({ what: 'span', id: g.id, i: i * 2 + side, x: p.x, z: p.z, h: p.h, tip: 'Koniec wiaduktu: przeciągnij wzdłuż drogi' }); } }));
    return out;
  }
  private handleAt(e: PointerEvent): Handle | undefined { let b: Handle | undefined, bd = 17; for (const q of this.handles()) { const d = this.near(e, q.x, q.h, q.z); if (d < bd) { bd = d; b = q; } } return b; }
  /** Numery punktów zaznaczonej drogi w miejscach, w których widać je na ekranie. */
  numbers(): { i: number; x: number; h: number; z: number }[] {
    if (this.host.locked || this.sel?.kind !== 'seg' || (this.tool !== 'select' && this.tool !== 'junction')) return [];
    const s = this.host.net.segs.get(this.sel.id); if (!s || s.locked || s.ring) return [];
    const d = this.drag?.moved && this.drag.to ? this.drag : null; if (d?.what === 'span') return [];
    return s.bends.map((b, i) => ({ i, h: b.h, ...(d?.what === 'bend' && d.i === i ? d.to! : { x: b.x, z: b.z }) }));
  }
  setHot(i: number) { if (i !== this.hot) { this.hot = i; this.host.hot(i); } }

  /** Przyciąga przesuwany punkt do prostej między sąsiednimi punktami, żeby droga pozostała prosta. */
  private aligned(d: Drag, p: { x: number; z: number }): { x: number; z: number } {
    const n = this.host.net, lines: [{ x: number; z: number }, { x: number; z: number }][] = [];
    if (d.what === 'bend') { const q = n.points(n.segs.get(d.id)!); lines.push([q[d.i], q[d.i + 2]]); }
    else if (d.what === 'node') {
      const c = n.nodes.get(d.id)!, nb = n.arms(d.id).map((s) => { const q = n.points(s); return s.a === d.id ? q[1] : q[q.length - 2]; });
      for (let i = 0; i < nb.length; i++) for (let j = i + 1; j < nb.length; j++) if (nb.length === 2 || Math.abs(normAngle(Math.atan2(nb[i].z - c.z, nb[i].x - c.x) - Math.atan2(c.z - nb[j].z, c.x - nb[j].x))) < 0.3) lines.push([nb[i], nb[j]]);
    }
    let best = p, bd = 14;
    for (const [a, b] of lines) {
      const l = Math.hypot(b.x - a.x, b.z - a.z); if (l < 20) continue;
      const ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, t = Math.max(8, Math.min(l - 8, (p.x - a.x) * ux + (p.z - a.z) * uz)), q = { x: a.x + ux * t, z: a.z + uz * t }, e = this.host.world.toScreen(q.x, d.h, q.z), f = this.host.world.toScreen(p.x, d.h, p.z), r = Math.hypot(e.x - f.x, e.y - f.y);
      if (r < bd) { bd = r; best = q; }
    }
    return best;
  }
  /** Inna droga pod wolnym końcem. */
  private joinAt(e: PointerEvent, d: Drag): (NonNullable<Drag['join']> & { x: number; z: number }) | undefined {
    const n = this.host.net; if (d.what !== 'node' || n.arms(d.id).length !== 1) return undefined;
    const own = n.arms(d.id)[0], ok = (h: number) => Math.abs(h - d.h) < 3, q = this.nodeAt(e, 16, ok);
    if (q && q.id !== d.id) return q.id === own.a || q.id === own.b ? undefined : { node: q.id, x: q.x, z: q.z };
    const s = this.segAt(e, ok, 1.5); return s && s.id !== own.id ? { seg: s.id, s: s.s, x: s.x, z: s.z } : undefined;
  }

  private grab(e: PointerEvent): Drag | null {
    const n = this.host.net, s = this.sel;
    if (!s) return null;
    if (s.kind === 'seg') {
      const q = this.handleAt(e); return q ? { what: q.what, id: q.id, i: q.i, h: q.h, moved: false } : null;
    } else if (s.kind === 'node') { const q = n.nodes.get(s.id); if (q && this.near(e, q.x, q.h, q.z) < 18) return this.dragNode(s.id); }
    else if (s.kind === 'ring') { const q = n.rings.get(s.id); if (q && this.near(e, q.x, q.h, q.z) < 24) return { what: 'ring', id: s.id, i: 0, h: q.h, moved: false }; }
    else { const p = n.props.get(s.id); if (p && !p.locked && (p.sign ? this.host.world.pickSign(e) : this.propAt(e)?.id) === p.id) return { what: 'prop', id: s.id, i: 0, h: 0, moved: false }; }
    return null;
  }
  private dragNode(id: number): Drag | null {
    const n = this.host.net, q = n.nodes.get(id)!, arms = n.arms(id), rs = arms.find((a) => a.ring);
    if (q.locked || arms.some((a) => a.locked)) return null;
    if (rs) return { what: 'ring', id: rs.ring!, i: 0, h: q.h, moved: false };
    return { what: 'node', id, i: 0, h: q.h, moved: false };
  }

  private onUp(e: PointerEvent) {
    if (e.button === 2 && this.rdown) {
      const still = Math.hypot(e.clientX - this.rdown.x, e.clientY - this.rdown.y) < 5; this.rdown = null;
      if (still && !this.host.locked) { if (this.tool === 'road' && this.pts.length > 1) this.finish(); else if (this.pts.length) this.cancel(); }
      return;
    }
    if (e.button !== 0 || !this.down) return;
    const click = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 6, d = this.drag;
    this.down = null; this.drag = null;
    if (this.host.locked) return;
    if (d?.moved && d.to) { if (this.host.commit((n) => this.applyDrag(n, d))) this.host.tip(null, 0, 0); this.touch(); return; }
    if (click && d?.what === 'bend') { this.setHot(d.i); this.touch(); return; }
    if (click) this.click(e);
  }

  /** Wykonuje przesunięcie na wskazanej sieci; zwraca powód, jeśli się nie da. */
  private applyDrag(n: Network, d: Drag): string | undefined {
    const { plot } = this.host.limits, { x, z } = d.to!;
    if (d.what === 'span') { const c = chainOf(n, d.id); if (!c) return 'Tej drogi już nie ma.'; const r = moveViaductEnd(n, d.id, d.i >> 1, (d.i & 1) as 0 | 1, project(c, x, z), plot); return r.ok ? undefined : r.err; }
    if (d.join) { const r = n.join(d.id, d.join, plot); return r.ok ? undefined : r.err; }
    if (d.what === 'bend') { const r = n.updateSeg(d.id, (s) => { s.bends[d.i].x = x; s.bends[d.i].z = z; }, plot); return r.ok ? undefined : r.err; }
    if (d.what === 'node') { const r = n.moveNode(d.id, x, z, d.h, plot); return r.ok ? undefined : r.err; }
    if (d.what === 'ring') { const q = n.rings.get(d.id)!, l = [...n.segs.values()].find((s) => s.ring === d.id)!.f.length, r = n.setRing(d.id, x, z, q.h, q.r, l, plot); return r.ok ? undefined : r.err; }
    const p = n.props.get(d.id)!;
    if (p.sign) { const q = signSpot(n, x, z, p.h ?? 0, p.sign.mount, this.host.world.boards.half(p.sign), p.rot); if (!q) return 'Bramownica i wysięgnik muszą stać nad drogą.'; Object.assign(p, q); return undefined; }
    p.x = x; p.z = z; return undefined;
  }

  private click(e: PointerEvent) {
    const { net, limits } = this.host;
    if (this.tool === 'select' || this.tool === 'junction') {
      const s = this.find(e, this.tool === 'junction');
      this.select(s);
    } else if (this.tool === 'road') {
      const s = this.snapAt(e); if (!s) return;
      const last = this.pts[this.pts.length - 1];
      if (last && Math.hypot(last.x - s.x, last.z - s.z) < 3) { if (this.pts.length > 1) this.finish(); return; }
      if (!this.pts.length) this.height = Math.min(limits.maxH, Math.max(0, Math.round(s.h * 2) / 2));
      this.pts.push({ x: s.x, z: s.z, h: s.h, r: this.radius, node: s.node, seg: s.seg });
      if (this.pts.length > 1 && !s.free && !e.shiftKey) this.finish();
      this.host.changed(); this.touch();
    } else if (this.tool === 'ring') {
      const c = this.ringAt(e); if (!c) return;
      const type = net.arms(c.node ?? -1)[0]?.type;
      this.host.commit((n) => { const r = n.addRoundabout(c.x, c.z, c.h, this.ring.r, this.ring.lanes, limits.plot, type === 'krajowa' ? 'krajowa' : 'ulica', this.ring.turbo); return r.ok ? undefined : r.err; });
    } else if (this.tool === 'bulldoze') { const s = this.find(e, false); if (s) this.remove(s); }
    else if (this.tool === 'props') this.placeProp(e);
    else if (this.tool === 'sign') { const q = this.signAt(e); if (!q) this.host.toast('Bramownicę i wysięgnik postaw na drodze.'); else if (!this.inPlot(q)) this.host.toast('Poza działką.'); else this.host.commit((n) => { const id = n.next++; n.props.set(id, { id, kind: SIGN_KIND, k: 0, ...q, sign: structuredClone(this.sign) }); return undefined; }); }
    else if (this.tool === 'scale') {
      const p = this.host.world.pick(e, 0); if (!p) return;
      this.pts.push({ ...p, h: 0 });
      if (this.pts.length === 2) { const [a, b] = this.pts; this.setTool('select'); this.onScale?.(a, b); }
      this.touch();
    }
  }

  private ringAt(e: PointerEvent) { const n = this.nodeAt(e, 22, (h) => Math.abs(h - this.height) < 3); if (n && !n.locked) return { x: n.x, z: n.z, h: n.h, node: n.id }; const p = this.host.world.pick(e, this.height); return p && { ...p, h: this.height, node: undefined }; }

  private inPlot(p: { x: number; z: number }) { const q = this.host.limits.plot; return p.x >= q.x0 && p.x <= q.x1 && p.z >= q.z0 && p.z <= q.z1; }
  private signAt(e: PointerEvent) {
    const w = this.host.world, s = this.segAt(e, undefined, 6), g = w.pick(e, s?.h ?? 0);
    return g && signSpot(this.host.net, g.x, g.z, s?.h ?? 0, this.sign.mount, w.boards.half(this.sign), this.propRot);
  }

  /** Rozpoznaje obiekt pod kursorem. */
  private find(e: PointerEvent, onlyNodes: boolean): Sel | null {
    const n = this.host.net, sg = onlyNodes ? undefined : this.host.world.pickSign(e);
    if (sg !== undefined && n.props.has(sg)) return { kind: 'prop', id: sg };
    for (const r of n.rings.values()) if (this.near(e, r.x, r.h, r.z) < 26) return { kind: 'ring', id: r.id };
    let b: Sel | null = null, bd = onlyNodes ? 60 : 18;
    for (const q of n.nodes.values()) {
      const arms = n.arms(q.id); if (arms.length < 2 || (onlyNodes && !this.host.isCross(q.id)) || (!onlyNodes && arms.length === 2 && this.sel?.id !== q.id && !arms.some((a) => a.id === this.sel?.id))) continue;
      const d = this.near(e, q.x, q.h, q.z); if (d < bd) { bd = d; b = { kind: 'node', id: q.id }; }
    }
    if (b || onlyNodes) return b;
    const s = this.segAt(e);
    if (s) { const g = n.segs.get(s.id)!; return g.ring ? { kind: 'ring', id: g.ring } : { kind: 'seg', id: s.id }; }
    const p = this.propAt(e); if (p) return { kind: 'prop', id: p.id };
    return null;
  }

  remove(s: Sel) {
    const ok = this.host.commit((n) => {
      if (s.kind === 'ring') { n.removeRing(s.id); return undefined; }
      if (s.kind === 'node') return n.removeNode(s.id) ? undefined : 'Tego nie można usunąć.';
      if (s.kind === 'prop') { const p = n.props.get(s.id); if (!p || (p.locked && isBuilding(p.kind))) return 'Ten budynek zostaje.'; n.props.delete(s.id); return undefined; }
      return n.remove(s.id) ? undefined : 'Stałego wlotu nie można usunąć.';
    });
    if (ok && this.sel?.id === s.id) this.select(null);
    this.hover = null; this.touch();
  }

  private onDouble(e: MouseEvent) {
    if (this.host.locked || this.tool !== 'select' || this.sel?.kind !== 'seg') return;
    const s = this.host.net.segs.get(this.sel.id), hit = this.segAt(e as PointerEvent);
    if (!s || s.locked || s.ring || hit?.id !== s.id) return;
    this.addBend(s.id, hit.s);
  }
  /** Dodaje punkt; bez wskazania miejsca trafia w środek najdłuższej przerwy między punktami. */
  addBend(id: number, at?: number) {
    this.host.commit((n) => {
      const s = n.segs.get(id)!, g = n.geom(s), m = [0, ...g.path.vertexS, g.path.length], w = m.slice(1).reduce((b, v, k) => (v - m[k] > m[b + 1] - m[b] ? k : b), 0), d = at ?? (m[w] + m[w + 1]) / 2, p = g.path.at(d), i = g.path.vertexS.filter((v) => v < d).length;
      const r = n.updateSeg(id, (q) => { q.bends.splice(i, 0, { x: p.x, z: p.z, h: g.h(d), r: 0 }); }, this.host.limits.plot);
      return r.ok ? undefined : r.err;
    });
  }

  /** Włącza lub wyłącza rondo turbinowe i pilnuje najmniejszych wymiarów. */
  setTurbo(on: boolean) { const r = this.ring; r.turbo = on; if (on) { r.lanes = Math.max(2, r.lanes); r.r = Math.max(r.r, turboMinR(r.lanes) + 4); } this.touch(); this.host.changed(); }

  finish() {
    const pts = this.pts.slice(); this.pts = [];
    if (pts.length < 2) { this.touch(); return; }
    const ok = this.host.commit((n) => { const r = n.addRoad(pts, this.spec, this.host.limits.plot); return r.ok ? undefined : r.err; });
    if (!ok) this.pts = pts.slice(0, -1); // można poprawić ostatni punkt
    this.touch(); this.host.changed();
  }

  private placeProp(e: PointerEvent) {
    const def = propDef(this.prop)!, s = def.line ? this.segAt(e, undefined, 4) : undefined, pl = this.host.limits.plot;
    if (s) { // wzdłuż prawej lub lewej krawędzi, zależnie od strony kliknięcia
      this.host.commit((n) => {
        const seg = n.segs.get(s.id)!, g = n.geom(seg), p = this.host.world.pick(e, s.h)!, q = g.path.at(s.s), side = Math.sign(-(p.x - q.x) * q.dz + (p.z - q.z) * q.dx) || 1, off = n.halfWidth(seg) + 0.9;
        const step = this.prop === 'ekran' ? 8.2 : 32, m = Math.max(1, Math.floor(g.path.length / step));
        for (let i = 0; i < m; i++) {
          const d = (i + 0.5) * (g.path.length / m), a = g.path.at(d), x = a.x - a.dz * off * side, z = a.z + a.dx * off * side, dir = Math.atan2(a.dz, a.dx);
          if (x < pl.x0 || x > pl.x1 || z < pl.z0 || z > pl.z1) continue;
          const id = n.next++; n.props.set(id, { id, kind: this.prop, x, z, rot: this.prop === 'ekran' ? dir + Math.PI / 2 : dir - (side * Math.PI) / 2, k: id, h: Math.max(0, g.h(d)) });
        }
        const bad = blockedProps(n).filter((b) => b.kind === this.prop); bad.forEach((b) => n.props.delete(b.id));
        return undefined;
      });
      return;
    }
    const p = this.host.world.pick(e, 0); if (!p) return;
    if (p.x < pl.x0 || p.x > pl.x1 || p.z < pl.z0 || p.z > pl.z1) { this.host.toast('Poza działką.'); return; }
    const id = this.host.net.next;
    this.host.commit((n) => {
      n.next++; n.props.set(id, { id, kind: this.prop, x: p.x, z: p.z, rot: def.group === 'Zieleń' ? (id * 2.4) % 6.28 : this.propRot, k: id });
      return blockedProps(n).some((q) => q.id === id) ? 'Tu jest droga.' : undefined;
    });
  }

  // ---- podgląd ----
  frame() {
    if (!this.dirty) return;
    this.dirty = false;
    for (const c of [...this.g.children]) { this.g.remove(c); (c as THREE.Mesh).geometry.dispose(); }
    const geo = new Geo(), e = this.ev, { net } = this.host, act = !this.host.locked;
    let tip: { text: string; bad?: boolean } | null = null;
    if (act && this.drag && e && this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) { const d = this.drag, p = this.host.world.pick(e, d.h); if (p) { const j = this.joinAt(e, d); d.moved = true; d.join = j; d.to = j ? { x: j.x, z: j.z } : e.altKey ? p : this.aligned(d, p); } }
    if (act && this.drag?.moved && this.drag.to) tip = this.dragGhost(geo);
    else if (this.sel) this.showSel(geo);
    if (act && e && !this.down) {
      if (this.tool === 'road') tip = this.roadGhost(geo, e);
      else if (this.tool === 'ring') { const c = this.ringAt(e); if (c) { const w = (ROADS.ulica.laneW * this.ring.lanes) / 2; this.annulus(geo, c, this.ring.r - w, this.ring.r + w, C.ok); tip = { text: `Rondo${this.ring.turbo ? ' turbinowe' : ''}, promień ${this.ring.r} m` }; } }
      else if (this.tool === 'scale') { const p = this.host.world.pick(e, 0); if (p) { this.disc(geo, p.x, 0, p.z, C.sel, 6); if (this.pts[0]) this.strip(geo, [[this.pts[0].x, 0.2, this.pts[0].z], [p.x, 0.2, p.z]], 1, C.sel); } tip = { text: this.pts.length ? 'Kliknij drugi koniec odcinka' : 'Kliknij początek odcinka o znanej długości' }; }
      else if (this.tool === 'sign') { const q = this.signAt(e); this.host.world.boards.ghost(net, q ? { id: 0, kind: SIGN_KIND, k: 0, ...q, sign: this.sign } : null); tip = q ? { text: this.sign.mount === 'slup' ? 'Kliknij, żeby postawić (R obraca)' : 'Kliknij, żeby postawić nad jezdnią' } : { text: 'Najedź na drogę', bad: true }; }
      else if (this.tool === 'props') { const p = this.host.world.pick(e, 0); if (p) this.annulus(geo, { ...p, h: 0 }, Math.max(0.4, propDef(this.prop)!.r - 0.5), propDef(this.prop)!.r + 0.2, C.ok); }
      else { this.hover = this.find(e, this.tool === 'junction'); if (this.hover) { this.highlight(geo, this.hover, this.tool === 'bulldoze' ? C.bad : C.line); if (this.tool === 'bulldoze') tip = { text: 'Kliknij, żeby usunąć', bad: true }; } }
      const q = this.tool === 'select' ? this.handleAt(e) : undefined; if (q) { this.hover = null; tip = { text: q.tip }; }
      this.setHot(q?.what === 'bend' ? q.i : -1);
      this.host.world.renderer.domElement.style.cursor = this.tool === 'select' ? (q ? 'move' : this.hover ? 'pointer' : 'grab') : 'crosshair';
    }
    if (this.tool === 'junction' && act) for (const n of net.nodes.values()) if (this.host.isCross(n.id)) this.annulusPx(geo, n.x, n.h, n.z, 9, 13, n.signals ? [0.1, 0.75, 0.35] : C.sel);
    if (this.tool === 'road' && act) for (const n of net.nodes.values()) if (net.arms(n.id).length < 2 && !n.locked) this.annulusPx(geo, n.x, n.h, n.z, 6, 10, C.sel);
    if (geo.pos.length) { const m = new THREE.Mesh(geo.build(), this.mat); m.renderOrder = 10; m.frustumCulled = false; this.g.add(m); }
    if (e) this.host.tip(tip, e.clientX, e.clientY);
  }

  private roadGhost(geo: Geo, e: PointerEvent): { text: string; bad?: boolean } | null {
    const s = (this.snap = this.snapAt(e)); if (!s) return null;
    this.disc(geo, s.x, s.h, s.z, s.free ? C.ok : C.sel, s.free ? 5 : 9);
    if (!this.pts.length) return { text: s.free ? `Początek drogi${s.h ? `, wysokość ${s.h} m` : ''}` : 'Zacznij od tego miejsca' };
    const { net, limits } = this.host, pts = [...this.pts, { x: s.x, z: s.z, h: s.h, r: this.radius, node: s.node, seg: s.seg }], last = this.pts[this.pts.length - 1];
    if (Math.hypot(last.x - s.x, last.z - s.z) < 3) pts.pop();
    if (pts.length < 2) return { text: 'Kliknij dalej albo naciśnij Esc' };
    const t = net.clone(), c0 = t.cost(), r = t.addRoad(pts, this.spec, limits.plot);
    let err = r.ok ? '' : r.err, cost = 0;
    if (r.ok) {
      if (this.aux) { const undo = freshAux(t, auxSpots(net)); if (t.cost() > limits.budget) undo(); }
      cost = t.cost() - c0;
      if (t.cost() > limits.budget) err = `Brakuje ${(t.cost() - limits.budget).toFixed(1).replace('.', ',')} mln zł`;
      const b = blockedProps(t, r.segs).find((p) => p.locked && isBuilding(p.kind)); if (b) err = `Na trasie stoi: ${propDef(b.kind)?.name ?? 'budynek'}`;
    }
    const path = alignment(pts, pts.map((p) => p.r ?? 0)), hf = heightProfile([0, ...path.vertexS, path.length], pts.map((p) => p.h), 0, 0);
    this.along(geo, path, hf, this.width(), err ? C.bad : C.ok);
    for (const p of this.pts) this.disc(geo, p.x, p.h, p.z, C.line, 5);
    const rad = this.minRadius(path);
    return { text: err || `${Math.round(path.length)} m · ${cost.toFixed(1).replace('.', ',')} mln zł${rad < 900 ? ` · najciaśniejszy łuk ${Math.round(rad)} m` : ''}${s.h ? ` · wys. ${s.h.toFixed(1).replace('.', ',')} m` : ''}`, bad: !!err };
  }
  private minRadius(p: Path) { let k = 0; for (const q of p.prims) if ('r' in q) k = Math.max(k, 1 / Math.abs(q.r as number)); return k ? 1 / k : 1e9; }
  private width() { const c = ROADS[this.spec.type], n = this.spec.r ? 2 * Math.max(this.spec.f, this.spec.r) : this.spec.f; return (n * c.laneW + (this.spec.r ? c.median : 0)) / 2 + c.shoulder + c.sidewalk; }

  private showSel(geo: Geo) {
    const n = this.host.net, s = this.sel!;
    this.highlight(geo, s, C.sel);
    if (s.kind === 'seg') { const c = chainOf(n, s.id); for (const q of this.handles()) if (q.what === 'span') { const p = pointAt(c!, project(c!, q.x, q.z)); this.grip(geo, q, p); } else if (q.what !== 'bend') { this.disc(geo, q.x, q.h, q.z, C.node, 9); this.disc(geo, q.x, q.h, q.z, C.line, 6); } }
    if (s.kind === 'ring') { const q = n.rings.get(s.id); if (q) { this.disc(geo, q.x, q.h, q.z, C.node, 12); this.disc(geo, q.x, q.h, q.z, C.line, 7); } }
  }
  private highlight(geo: Geo, s: Sel, col: V3) {
    const n = this.host.net;
    if (s.kind === 'seg') { const g = n.segs.get(s.id); if (g) { const q = n.geom(g); this.along(geo, q.path, q.h, this.host.sides(g.id), col, true); } }
    else if (s.kind === 'node') { const q = n.nodes.get(s.id); if (q) this.annulusPx(geo, q.x, q.h, q.z, 13, 19, col); }
    else if (s.kind === 'ring') { for (const g of n.segs.values()) if (g.ring === s.id) { const q = n.geom(g); this.along(geo, q.path, q.h, this.host.sides(g.id), col, true); } }
    else { const p = n.props.get(s.id); if (p) { const r = propDef(p.kind)?.r ?? 2; this.annulus(geo, { x: p.x, z: p.z, h: p.h ?? 0 }, r, r + 0.8, col); } }
  }
  private dragGhost(geo: Geo): { text: string; bad?: boolean } | null {
    const d = this.drag!, n = this.host.net, { x, z } = d.to!, num = (v: number) => v.toFixed(1).replace('.', ',');
    if (d.what === 'prop') { this.annulus(geo, { x, z, h: 0 }, 2, 3, C.ok); return null; }
    const t = n.clone(); let err = this.applyDrag(t, d); if (!err && this.aux && d.what !== 'span') { const undo = freshAux(t, auxSpots(n)); if (t.cost() > this.host.limits.budget) undo(); } const cost = t.cost();
    if (!err && cost > this.host.limits.budget && cost > n.cost()) err = `Brakuje ${num(cost - this.host.limits.budget)} mln zł`;
    if (!err) { const b = blockedProps(t).find((p) => p.locked && isBuilding(p.kind)); if (b) err = `Na trasie stoi: ${propDef(b.kind)?.name ?? 'budynek'}`; }
    const col = err ? C.bad : C.ok, price = `koszt ${num(cost)} mln zł`;
    if (d.what === 'span') {
      const c = chainOf(err ? n : t, d.id), v = c && viaducts(c)[d.i >> 1]; if (!c || !v) return err ? { text: err, bad: true } : null;
      for (const p of c.parts) { const s = (err ? n : t).segs.get(p.id)!, q = (err ? n : t).geom(s); this.along(geo, q.path, q.h, n.halfWidth(s), col, true); }
      for (const s of [v.a, v.b]) { const p = pointAt(c, s); this.grip(geo, p, p); }
      const far = Math.abs(project(c, x, z) - (d.i & 1 ? v.b : v.a)) > 6;
      return { text: err || `Wiadukt ${Math.round(v.b - v.a)} m · ${price}${far ? ' · dalej się nie da' : ''}`, bad: !!err };
    }
    const show = (id: number, f: (p: { x: number; z: number; h: number; r: number }[]) => void) => { const s = n.segs.get(id)!, pts = n.points(s).map((p) => ({ ...p })); f(pts); const path = alignment(pts, pts.map((p) => p.r)); this.along(geo, path, heightProfile([0, ...path.vertexS, path.length], pts.map((p) => p.h), 0, 0), n.halfWidth(s), col); return path; };
    let text = '';
    if (d.what === 'bend') { const p = show(d.id, (p) => { p[d.i + 1].x = x; p[d.i + 1].z = z; }), m = [0, ...p.vertexS, p.length].map(Math.round); text = `Do sąsiednich punktów ${m[d.i + 1] - m[d.i]} m i ${m[d.i + 2] - m[d.i + 1]} m`; }
    else if (d.what === 'node') { text = n.arms(d.id).map((s) => `${Math.round(show(s.id, (p) => { const q = p[s.a === d.id ? 0 : p.length - 1]; q.x = x; q.z = z; }).length)} m`).join(' i '); text = d.join ? `Podłącz tutaj · ${text}` : `Długość ${text}`; if (d.join) this.disc(geo, x, d.h, z, C.sel, 9); }
    else { const q = n.rings.get(d.id)!; this.annulus(geo, { x, z, h: q.h }, q.r - 3, q.r + 3, col); text = 'Rondo'; }
    return { text: err || `${text} · ${price}`, bad: !!err };
  }
  /** Uchwyt końca wiaduktu: żółty krążek ze strzałkami wzdłuż drogi. */
  private grip(geo: Geo, q: { x: number; z: number; h: number }, dir: { dx: number; dz: number }) {
    this.disc(geo, q.x, q.h, q.z, [0.08, 0.1, 0.11], 15); this.disc(geo, q.x, q.h, q.z, C.sel, 13);
    const k = this.mpp(q.x, q.h, q.z), y = q.h + 0.3, at = (u: number, v: number): V3 => [q.x + (dir.dx * u - dir.dz * v) * k, y, q.z + (dir.dz * u + dir.dx * v) * k];
    for (const s of [1, -1]) geo.up(at(10 * s, 0), at(2 * s, 6), at(2 * s, -6), [0.08, 0.1, 0.11]);
  }

  private along(geo: Geo, path: Path, h: (s: number) => number, width: number | [number, number, ((s: number) => number)?], col: V3, frameOnly = false) {
    const [wl, wr, sh] = typeof width === 'number' ? [width, width] : width;
    const n = Math.max(2, Math.ceil(path.length / 3)), L: V3[] = [], R: V3[] = [], Li: V3[] = [], Ri: V3[] = [];
    for (let i = 0; i <= n; i++) { const s = (path.length * i) / n, p = path.at(s), y = h(s) + 0.25, d = sh?.(s) ?? 0, q = (o: number): V3 => [p.x - p.dz * (o + d), y, p.z + p.dx * (o + d)]; L.push(q(-wl)); R.push(q(wr)); Li.push(q(-wl + 0.7)); Ri.push(q(wr - 0.7)); }
    for (let i = 0; i < n; i++) if (frameOnly) { geo.quadUp(L[i], Li[i], Li[i + 1], L[i + 1], col); geo.quadUp(R[i], Ri[i], Ri[i + 1], R[i + 1], col); } else geo.quadUp(L[i], R[i], R[i + 1], L[i + 1], col);
  }
  private strip(geo: Geo, p: V3[], w: number, col: V3) { for (let i = 0; i < p.length - 1; i++) { const [a, b] = [p[i], p[i + 1]], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = (-(b[2] - a[2]) / l) * w, nz = ((b[0] - a[0]) / l) * w; geo.quadUp([a[0] - nx, a[1], a[2] - nz], [a[0] + nx, a[1], a[2] + nz], [b[0] + nx, b[1], b[2] + nz], [b[0] - nx, b[1], b[2] - nz], col); } }
  /** Metry przypadające na piksel w danym miejscu, żeby uchwyty miały stały rozmiar na ekranie. */
  private mpp(x: number, y: number, z: number) { const c = this.host.world.camera; return (2 * c.position.distanceTo(new THREE.Vector3(x, y, z)) * Math.tan((c.fov * Math.PI) / 360)) / this.host.world.host.clientHeight; }
  private disc(geo: Geo, x: number, h: number, z: number, col: V3, px: number) { const r = px * this.mpp(x, h, z), y = h + 0.3; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832, b = ((i + 1) / 16) * 6.2832; geo.up([x, y, z], [x + r * Math.cos(a), y, z + r * Math.sin(a)], [x + r * Math.cos(b), y, z + r * Math.sin(b)], col); } }
  private annulusPx(geo: Geo, x: number, h: number, z: number, r0: number, r1: number, col: V3) { const k = this.mpp(x, h, z); this.annulus(geo, { x, z, h }, r0 * k, r1 * k, col); }
  private annulus(geo: Geo, c: { x: number; z: number; h: number }, r0: number, r1: number, col: V3) { const n = 40, y = c.h + 0.3; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, p = (r: number, t: number): V3 => [c.x + r * Math.cos(t), y, c.z + r * Math.sin(t)]; geo.quadUp(p(r0, a), p(r1, a), p(r1, b), p(r0, b), col); } }
}
