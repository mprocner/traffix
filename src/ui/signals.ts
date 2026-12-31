import type { NodeB } from '../core/build';
import { defaultProgram } from '../core/signals';
import { L, R, S, type Program } from '../core/types';
import { h } from './dom';

export const COMPASS = ['wschodni', 'pd.-wsch.', 'południowy', 'pd.-zach.', 'zachodni', 'pn.-zach.', 'północny', 'pn.-wsch.'];
export const compass = (ang: number) => COMPASS[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
const TOWARD = ['wschód', 'pd. wschód', 'południe', 'pd. zachód', 'zachód', 'pn. zachód', 'północ', 'pn. wschód'];
export const toward = (ang: number) => TOWARD[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
const NAME: Record<number, string> = { [L]: 'w lewo', [S]: 'prosto', [R]: 'w prawo' };

/** Schemat fazy: kliknięcie strzałki daje jej zielone lub czerwone. */
function diagram(nb: NodeB, on: Set<string>, toggle: (k: string) => void): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '-52 -52 104 104'); s.classList.add('faza');
  const mk = (t: string, a: Record<string, string | number>) => { const e = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e; };
  for (const a of nb.arms) s.append(mk('line', { x1: Math.cos(a.ang) * 8, y1: Math.sin(a.ang) * 8, x2: Math.cos(a.ang) * 52, y2: Math.sin(a.ang) * 52, class: 'ramie' }));
  s.append(mk('circle', { r: 13, class: 'srodek' }));
  const seen = new Map<string, { arm: (typeof nb.arms)[0]; outs: Set<(typeof nb.arms)[0]>; turn: number }>();
  for (const c of nb.conns) {
    const arm = nb.arms.find((a) => a.inDir === c.from.dir)!, out = nb.arms.find((a) => a.outDir === c.to.dir)!, q = seen.get(c.key);
    if (q) q.outs.add(out); else seen.set(c.key, { arm, outs: new Set([out]), turn: c.turn });
  }
  for (const [key, m] of [...seen].sort((a, b) => Number(on.has(a[0])) - Number(on.has(b[0])))) for (const o of m.outs) {
    const lane = m.turn === L ? 2.5 : m.turn === S ? 6 : 9.5, a = m.arm.ang, b = o.ang;
    // jedziemy do środka, więc prawa strona to obrót kierunku -a
    const sx = Math.cos(a) * 44 + Math.sin(a) * lane, sy = Math.sin(a) * 44 - Math.cos(a) * lane, ex = Math.cos(b) * 38 - Math.sin(b) * lane, ey = Math.sin(b) * 38 + Math.cos(b) * lane;
    const d = `M${sx} ${sy}L${Math.cos(a) * 18 + Math.sin(a) * lane} ${Math.sin(a) * 18 - Math.cos(a) * lane}Q${m.turn === L ? 0 : Math.sin(a) * lane * 0.7} ${m.turn === L ? 0 : -Math.cos(a) * lane * 0.7} ${Math.cos(b) * 18 - Math.sin(b) * lane} ${Math.sin(b) * 18 + Math.cos(b) * lane}L${ex} ${ey}`;
    const g = mk('g', { class: on.has(key) ? 'ruch zielony' : 'ruch', role: 'button', tabindex: 0 });
    const t = document.createElementNS(ns, 'title'); t.textContent = `Wlot ${compass(a)}, ${NAME[m.turn]}: ${on.has(key) ? 'zielone' : 'czerwone'}`;
    g.append(t, mk('path', { d, class: 'traf' }), mk('path', { d, class: 'kreska' }), mk('path', { d: 'M0 0L-6 -3.6V3.6z', transform: `translate(${ex + Math.cos(b) * 5} ${ey + Math.sin(b) * 5}) rotate(${(b * 180) / Math.PI})`, class: 'grot' }));
    g.addEventListener('click', () => toggle(key));
    g.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') toggle(key); });
    s.append(g);
  }
  return s;
}

/** Edytor programu sygnalizacji. change dostaje gotowy nowy program albo undefined (przywróć domyślny). */
export function signalEditor(nb: NodeB, change: (p: Program | undefined) => void): HTMLElement {
  const p = structuredClone(nb.node.prog!), all = new Set(nb.conns.map((c) => c.key)), covered = new Set(p.phases.flatMap((q) => q.mv)), none = [...all].filter((k) => !covered.has(k)).length;
  const num = (id: string, label: string, v: number, min: number, max: number, step: number, set: (v: number) => void, unit = 's') => h('label.suwak', {}, h('span', {}, label), h('input', { id, type: 'range', min, max, step, value: v, oninput: (e: Event) => { (e.target as HTMLElement).nextElementSibling!.textContent = `${(e.target as HTMLInputElement).value} ${unit}`; }, onchange: (e: Event) => { set(+(e.target as HTMLInputElement).value); change(p); } }), h('b', {}, `${v} ${unit}`));
  return h('div.program', {},
    p.phases.map((ph, i) => h('section.fazaBox', {},
      h('header', {}, h('b', {}, `Faza ${i + 1}`), p.phases.length > 1 && h('button.mini', { title: 'Usuń fazę', onclick: () => { p.phases.splice(i, 1); change(p); } }, 'Usuń')),
      diagram(nb, new Set(ph.mv), (k) => { ph.mv = ph.mv.includes(k) ? ph.mv.filter((q) => q !== k) : [...ph.mv, k]; change(p); }),
      num(`faza${i}`, 'Zielone', ph.g, 5, 90, 1, (v) => { ph.g = v; }))),
    none ? h('p.uwaga', {}, `Bez zielonego: ${none} ${none === 1 ? 'relacja' : none < 5 ? 'relacje' : 'relacji'}. Te auta nie przejadą.`) : null,
    h('div.rzad', {}, p.phases.length < 8 && h('button', { onclick: () => { p.phases.push({ g: 12, mv: [...all].filter((k) => !covered.has(k)) }); change(p); } }, 'Dodaj fazę'), h('button', { onclick: () => change(defaultProgram(nb, p.key)) }, 'Przywróć domyślne')),
    h('label.znacznik', {}, h('input', { id: 'akomod', type: 'checkbox', checked: p.act, onchange: (e: Event) => { p.act = (e.target as HTMLInputElement).checked; change(p); } }), h('span', {}, 'Skracaj zielone, gdy nikt nie jedzie')),
    num('przes', 'Przesunięcie startu', p.off, 0, 120, 1, (v) => { p.off = v; }));
}
