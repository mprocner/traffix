type Kid = Node | string | number | null | undefined | false | Kid[];
type Attrs = Record<string, unknown>;

/** Tworzy element: h('button.cls#id', { onclick }, 'tekst'). Tekst zawsze trafia jako tekst, nigdy jako HTML. */
export function h<T extends HTMLElement = HTMLElement>(sel: string, attrs?: Attrs | Kid, ...kids: Kid[]): T {
  const [, tag = 'div', rest] = /^([a-z0-9]*)(.*)$/.exec(sel)!, el = document.createElement(tag || 'div') as unknown as T;
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) if (m[1] === '.') el.classList.add(m[2]); else el.id = m[2];
  if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'class') { if (v) el.classList.add(...String(v).trim().split(/\s+/).filter(Boolean)); }
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') (el as unknown as Attrs)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  } else kids.unshift(attrs as Kid);
  add(el, kids);
  return el;
}
function add(el: Element, k: Kid) { if (Array.isArray(k)) k.forEach((q) => add(el, q)); else if (k instanceof Node) el.append(k); else if (k !== null && k !== undefined && k !== false) el.append(String(k)); }

/** SVG ze stałych, zapisanych w kodzie ścieżek. */
export function icon(name: string, size = 24): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] ?? '';
  return s;
}
const st = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const ICONS: Record<string, string> = {
  sign: `<g ${st}><path d="M4 21V5M20 21V5M4 6h16"/></g><path fill="currentColor" d="M6.500 7.500h11v7h-11z"/>`,
  select: '<path fill="currentColor" d="M6 3l13 9.2-5.8 1 3.3 6.3-2.6 1.4-3.3-6.4L6 18.6z"/>',
  road: `<path ${st} d="M7 21L10 3M17 21L14 3"/><path ${st} stroke-dasharray="2.5 3" d="M12 20V4"/>`,
  ring: `<path ${st} d="M18.5 9A7 7 0 0 0 6 8.4M5.500 15A7 7 0 0 0 18 15.600"/><path ${st} d="M5.600 4.500V8.700H9.800M18.400 19.500V15.300H14.200"/>`,
  junction: `<path ${st} d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6"/>`,
  props: `<path fill="currentColor" d="M12 2l5.500 7h-2.700l4.200 6H13v6h-2v-6H5l4.200-6H6.500z"/>`,
  bulldoze: `<path ${st} d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500"/>`,
  inlets: `<path ${st} d="M3 12h11M10 7.500l4.500 4.500-4.500 4.500M19 4v16"/>`,
  underlay: `<path ${st} d="M3 6l6-2.500 6 2.500 6-2.500v14.500L15 20.500 9 18l-6 2.500zM9 3.500V18M15 6v14.500"/>`,
  templates: `<path ${st} d="M12 12c-1-5-8-6-8-2s6 3 8 2zM12 12c5-1 6-8 2-8s-3 6-2 8zM12 12c1 5 8 6 8 2s-6-3-8-2zM12 12c-5 1-6 8-2 8s3-6 2-8z"/>`,
  undo: `<path ${st} d="M8 5L4 9l4 4M4.500 9H14a5.500 5.500 0 0 1 0 11H9"/>`,
  redo: `<path ${st} d="M16 5l4 4-4 4M19.500 9H10a5.500 5.500 0 0 0 0 11h5"/>`,
  play: '<path fill="currentColor" d="M7 4l13 8-13 8z"/>', pause: '<path fill="currentColor" d="M6 4h4.500v16H6zM13.500 4H18v16h-4.500z"/>',
  heat: `<path ${st} d="M4 20V11M10 20V4M16 20v-7M21 20H3"/>`,
  home: `<path ${st} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`,
  left: `<path ${st} d="M19 12a7 7 0 1 1-2-4.900M17 3v4.200h-4.200"/>`, right: `<path ${st} d="M5 12a7 7 0 1 0 2-4.900M7 3v4.200h4.200"/>`,
  tilt: `<path ${st} d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>`, plus: `<path ${st} d="M12 5v14M5 12h14"/>`, minus: `<path ${st} d="M5 12h14"/>`,
  close: `<path ${st} d="M6 6l12 12M18 6L6 18"/>`, menu: `<path ${st} d="M14 5l-7 7 7 7"/>`, help: `<path ${st} d="M9 9a3 3 0 1 1 4 2.800c-.8.400-1 1-1 2M12 17.500v.1"/>`,
  lock: `<path ${st} d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>`, star: '<path fill="currentColor" d="M12 2.500l2.900 6.200 6.800.8-5 4.600 1.300 6.700L12 17.500l-6 3.300 1.300-6.700-5-4.600 6.800-.8z"/>',
  down: `<path ${st} stroke-width="3.400" d="M12 3v17M5 13l7 7.500 7-7.500"/>`, file: `<path ${st} d="M12 3v11M7.500 9.500L12 14l4.500-4.500M4 17v4h16v-4"/>`,
};
export const nf = (v: number) => Math.round(v).toLocaleString('pl-PL');
export const mln = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: v < 100 ? 1 : 0, maximumFractionDigits: v < 100 ? 1 : 0 });
