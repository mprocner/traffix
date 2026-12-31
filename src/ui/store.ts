import type { NetData } from '../core/types';

/** Zapis w przeglądarce. Uszkodzony lub niedostępny zapis nigdy nie zatrzymuje gry i nie kasuje pozostałych. */
export interface Backend { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const mem = new Map<string, string>();
const memory: Backend = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); }, removeItem: (k) => { mem.delete(k); } };

export interface LevelSave { stars: [boolean, boolean, boolean]; best: number; cost: number }
export interface Inlet { q: number; w: Record<string, number> }
export interface UnderlayMeta { x: number; z: number; w: number; rot: number; op: number }
export interface Project { id: string; name: string; net: NetData; inlets: Record<string, Inlet>; best: number; heavy: number; underlay?: UnderlayMeta; at: number }

export class Store {
  persistent = true;
  private b: Backend;
  constructor(b?: Backend) {
    this.b = memory;
    try { const s = b ?? localStorage; s.setItem('traffix:t', '1'); s.removeItem('traffix:t'); this.b = s; } catch { this.persistent = false; }
  }
  private read<T>(k: string, ok: (v: unknown) => boolean): T | undefined {
    const raw = this.b.getItem(`traffix:${k}`);
    if (raw === null) return undefined;
    try { const v: unknown = JSON.parse(raw); if (ok(v)) return v as T; } catch { /* niżej */ }
    try { this.b.setItem(`traffix:${k}:uszkodzone`, raw); } catch { /* brak miejsca */ }
    return undefined;
  }
  private write(k: string, v: unknown): boolean { try { this.b.setItem(`traffix:${k}`, JSON.stringify(v)); return true; } catch { return false; } }

  progress(): Record<string, LevelSave> { return this.read('postep', (v) => !!v && typeof v === 'object' && Object.values(v).every((q) => Array.isArray(q?.stars) && typeof q?.best === 'number')) ?? {}; }
  saveProgress(p: Record<string, LevelSave>) { return this.write('postep', p); }
  levelNet(id: string): NetData | undefined { return this.read(`poziom:${id}`, isNet); }
  saveLevelNet(id: string, n: NetData) { return this.write(`poziom:${id}`, n); }
  private ids(): string[] { return this.read('projekty', (v) => Array.isArray(v) && v.every((q) => typeof q === 'string')) ?? []; }
  projects(): Project[] { return this.ids().map((id) => this.project(id)).filter((p): p is Project => !!p).sort((a, b) => b.at - a.at); }
  project(id: string): Project | undefined { return this.read(`projekt:${id}`, isProject); }
  saveProject(p: Project): boolean { p.at = Date.now(); const ids = this.ids(); return this.write(`projekt:${p.id}`, p) && (ids.includes(p.id) || this.write('projekty', [...ids, p.id])); }
  removeProject(id: string) { this.write('projekty', this.ids().filter((q) => q !== id)); this.b.removeItem(`traffix:projekt:${id}`); }
  flag(k: string): boolean { return this.b.getItem(`traffix:${k}`) === '1'; }
  setFlag(k: string) { try { this.b.setItem(`traffix:${k}`, '1'); } catch { /* trudno */ } }
}

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
export function isNet(v: unknown): v is NetData {
  const n = v as NetData;
  if (!n || typeof n !== 'object' || !num(n.next) || ![n.nodes, n.segs, n.rings, n.props].every(Array.isArray)) return false;
  const ids = new Set(n.nodes.map((q) => q.id)), T = ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'];
  return n.nodes.every((q) => num(q.id) && num(q.x) && num(q.z) && num(q.h)) && n.rings.every((r) => num(r.id) && num(r.x) && num(r.z) && num(r.r)) && n.props.every((p) => num(p.x) && num(p.z) && typeof p.kind === 'string')
    && n.segs.every((s) => num(s.id) && ids.has(s.a) && ids.has(s.b) && T.includes(s.type) && Array.isArray(s.f) && Array.isArray(s.r) && s.f.length > 0 && s.f.length <= 6 && s.r.length <= 6 && Array.isArray(s.bends) && s.bends.every((b) => num(b.x) && num(b.z) && num(b.h) && num(b.r)));
}
export function isProject(v: unknown): v is Project { const p = v as Project; return !!p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string' && isNet(p.net) && !!p.inlets && typeof p.inlets === 'object' && num(p.best); }

// ---- obraz podkładu ----
function db(): Promise<IDBDatabase> { return new Promise((ok, no) => { const r = indexedDB.open('traffix', 1); r.onupgradeneeded = () => r.result.createObjectStore('podklad'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
export async function putImage(id: string, b: Blob | null) { try { const d = await db(), t = d.transaction('podklad', 'readwrite').objectStore('podklad'); if (b) t.put(b, id); else t.delete(id); } catch { /* podkład tylko na czas sesji */ } }
export async function getImage(id: string): Promise<Blob | undefined> { try { const d = await db(); return await new Promise((ok) => { const r = d.transaction('podklad').objectStore('podklad').get(id); r.onsuccess = () => ok(r.result as Blob | undefined); r.onerror = () => ok(undefined); }); } catch { return undefined; } }
