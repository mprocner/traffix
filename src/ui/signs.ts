import { board, MAX_BOARDS, MAX_TEXT, SIGN_COLORS, SIGN_TEMPLATES, type Board, type Mount, type Shape, type SignDesign } from '../core/sign';
import { drawBoard, SIGN_SYMBOLS } from '../render/boards';
import { h, icon } from './dom';

const SYMBOL: Record<string, string> = { '↑': 'prosto', '←': 'w lewo', '→': 'w prawo', '↖': 'skos w lewo', '↗': 'zjazd w prawo', '↓': 'ten pas', '↶': 'zawracanie', '✈': 'lotnisko', '🅿': 'parking', '🏥': 'szpital', '⛽': 'paliwo', '◎': 'centrum', '🚛': 'ciężarówki' };
const SHAPE: [Shape, string][] = [['tablica', 'Tablica'], ['kolo', 'Koło'], ['trojkat', 'Trójkąt'], ['romb', 'Romb'], ['osmiokat', 'Ośmiokąt']], MOUNT: [Mount, string][] = [['slup', 'Przy drodze'], ['bramownica', 'Bramownica'], ['wysiegnik', 'Wysięgnik']];

/** Projektant znaków. set dostaje cały nowy projekt po każdej zmianie. */
export function signDesigner(start: SignDesign, set: (d: SignDesign) => void, extra: (Node | null)[]): HTMLElement {
  let d = structuredClone(start), cur = 0;
  const root = h('div.projekt'), view = h('div.podglad');
  const show = () => view.replaceChildren(...d.boards.map((b, i) => { const { canvas, w } = drawBoard(b); canvas.style.width = `${Math.min(100, w * 26)}%`; canvas.className = i === cur ? 'wl' : ''; canvas.title = `Tablica ${i + 1}`; canvas.addEventListener('click', () => { cur = i; draw(); }); return canvas; }));
  const push = (f: (b: Board) => void, full = true) => { f(d.boards[cur]); set(structuredClone(d)); if (full) draw(); else show(); };
  const draw = () => {
    const b = d.boards[cur], act = document.activeElement?.id;
    const ta = h<HTMLTextAreaElement>('textarea#znaktekst', { rows: 4, maxlength: MAX_TEXT, 'aria-label': 'Treść tablicy', spellcheck: 'false', oninput: () => push((q) => { q.text = ta.value; }, false) }, b.text);
    const insert = (t: string, sel?: [number, number]) => { const at = ta.selectionStart; ta.setRangeText(t, at, ta.selectionEnd, 'end'); if (sel) ta.setSelectionRange(at + sel[0], at + sel[1]); ta.focus(); push((q) => { q.text = ta.value; }, false); };
    // mousedown bez utraty kursora w polu tekstu
    const key = (label: string, title: string, f: () => void) => h('button', { title, 'aria-label': title, onmousedown: (e: Event) => e.preventDefault(), onclick: f }, label);
    const swatch = (value: string, what: 'bg' | 'edge') => h('div.barwy', {}, SIGN_COLORS.map(([n, c]) => h('button', { class: value === c ? 'wl' : '', style: `background:${c}`, title: n, 'aria-label': `${what === 'bg' ? 'Tło' : 'Ramka'}: ${n}`, onclick: () => push((q) => { q[what] = c; }) })), h('input', { type: 'color', value: value || '#ffffff', title: 'Własny kolor', 'aria-label': 'Własny kolor', onchange: (e: Event) => push((q) => { q[what] = (e.target as HTMLInputElement).value; }) }));
    root.replaceChildren(...[
      h('div.przelacz.trzy', {}, MOUNT.map(([m, n]) => h('button', { class: d.mount === m ? 'wl' : '', onclick: () => { d.mount = m; set(structuredClone(d)); draw(); } }, n))),
      view,
      h('div.karty', {}, d.boards.map((_, i) => h('button', { class: i === cur ? 'wl' : '', onclick: () => { cur = i; draw(); } }, `Tablica ${i + 1}`)), d.boards.length < MAX_BOARDS && h('button', { 'aria-label': 'Dodaj tablicę', title: 'Dodaj tablicę', onclick: () => { d.boards.push(board('Nowa\n↓', b.bg, { size: b.size })); cur = d.boards.length - 1; set(structuredClone(d)); draw(); } }, icon('plus', 16)), d.boards.length > 1 && h('button.grozny', { onclick: () => { d.boards.splice(cur, 1); cur = Math.max(0, cur - 1); set(structuredClone(d)); draw(); } }, 'Usuń')),
      ta,
      h('div.symbole', {}, SIGN_SYMBOLS.map((s) => key(s, SYMBOL[s], () => insert(s))), key('S7', 'Numer drogi', () => insert('{S7}', [1, 3]))),
      h('p.opis', {}, 'Numer drogi wpisz w klamrach, np. {A4}, {E40}, {94} lub {780}.'),
      h('div.ksztalty', {}, SHAPE.map(([s, n]) => h('button', { class: b.shape === s ? 'wl' : '', onclick: () => push((q) => { q.shape = s; if (s !== 'tablica' && !q.edge) q.edge = '#c4161c'; if (s === 'tablica') q.edge = ''; }) }, n))),
      h('span.etyk', {}, 'Tło'), swatch(b.bg, 'bg'), h('span.etyk', {}, 'Ramka'), swatch(b.edge, 'edge'),
      h('label.suwak', {}, h('span', {}, b.shape === 'tablica' ? 'Wysokość liter' : 'Wielkość znaku'), h('input#znakwlk', { type: 'range', min: 0.18, max: 0.9, step: 0.02, value: b.size, oninput: (e: Event) => { const v = +(e.target as HTMLInputElement).value; (e.target as HTMLElement).nextElementSibling!.textContent = `${Math.round(v * (b.shape === 'tablica' ? 100 : 220))} cm`; push((q) => { q.size = v; }, false); } }), h('b', {}, `${Math.round(b.size * (b.shape === 'tablica' ? 100 : 220))} cm`)),
      b.shape === 'tablica' ? h('label.znacznik', {}, h('input#znaksr', { type: 'checkbox', checked: b.align === 'center', onchange: (e: Event) => push((q) => { q.align = (e.target as HTMLInputElement).checked ? 'center' : 'left'; }) }), h('span', {}, 'Wyśrodkuj napisy')) : null,
      h('h4', {}, 'Wzory'), h('div.obiekty', {}, SIGN_TEMPLATES.map(([n, t]) => h('button', { onclick: () => { d = structuredClone(t); cur = 0; set(structuredClone(d)); draw(); } }, n))),
      ...extra,
    ].filter((x): x is HTMLElement => !!x));
    show(); if (act && root.isConnected) document.getElementById(act)?.focus({ preventScroll: true });
  };
  draw(); return root;
}
