import { build, type Built } from '../core/build';
import { COST, ROADS } from '../core/catalog';
import { blockedProps, isBuilding } from '../core/footprint';
import { Network } from '../core/network';
import { L, R, S, type Plot, type RoadType, type Seg, type Sign, type Turn } from '../core/types';
import { LEVELS } from '../levels/levels';
import { demandOf, MEASURE, solved, startNet, WARM } from '../levels/start';
import type { Level, ToolId } from '../levels/types';
import type { Model } from '../render/models';
import { PROPS, propDef } from '../render/props';
import { World } from '../render/world';
import { CapacityTest } from '../sim/capacity';
import { DT, Sim, type Demand } from '../sim/sim';
import { Editor, type Limits, type Tool } from '../tools/editor';
import { h, icon, mln, nf } from './dom';
import { allAux, AUX, auxInfo, auxSpots, auxWhy, freshAux, srcId, usual } from '../core/aux';
import { chainOf, resizeViaduct, viaducts } from '../core/viaduct';
import { orphanSigns, signSpot, type SignDesign } from '../core/sign';
import { turboMinR, turboShifts } from '../core/turbo';
import { signDesigner } from './signs';
import { compass, signalEditor, toward } from './signals';
import { getImage, isNet, isProject, putImage, Store, type Project } from './store';

const FREE: Plot = { x0: -700, z0: -700, x1: 700, z1: 700 }, ALL: RoadType[] = ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'];
type Screen = 'menu' | 'poziomy' | 'projekty' | 'gra';

export class App {
  net = new Network(); built: Built = build(this.net);
  world: World; editor: Editor; store = new Store();
  level: Level | null = null; project: Project | null = null;
  limits: Limits = { roads: ALL, maxH: 20, maxLanes: 5, budget: Infinity, plot: FREE };
  sim?: Sim; test?: CapacityTest; private hurry = false;
  playing = true; speed = 1; heat = false; screen: Screen = 'menu';
  private undoS: string[] = []; private redoS: string[] = []; private acc = 0; private last = 0; private time = 0;
  private panel: 'inlets' | 'underlay' | 'templates' | null = null;
  private hud!: Record<'top' | 'tools' | 'side' | 'bar' | 'cam' | 'marks' | 'nums' | 'test' | 'banner', HTMLElement>;
  private tipEl = h('div#tip', { hidden: true }); private toastEl = h('div#toast', { role: 'status' }); private toastT = 0; private saveT = 0;
  private marks: { el: HTMLElement; x: number; y: number; z: number }[] = [];
  private imgs = new Map<string, HTMLImageElement>();
  private orbit = 0;
  get locked() { return !!this.test || this.screen !== 'gra' || this.peek; }
  /** oglądanie rozwiązania wzorcowego */ private peek = false; private mine: string | null = null;

  constructor(view: HTMLElement, private ui: HTMLElement, models: Map<string, Model>) {
    this.world = new World(view, models);
    const self = this;
    this.editor = new Editor({
      world: this.world, get net() { return self.net; }, get limits() { return self.limits; }, get locked() { return self.locked; }, isCross: (id) => self.built.nodes.get(id)?.kind === 'cross' && self.net.arms(id).length > 2,
      sides: (id) => { const g = self.built.segs.get(id); return g ? [g.left + g.cls.sidewalk, g.right + g.cls.sidewalk, g.shift] : [4, 4]; },
      hot: (i) => { this.hud?.side.querySelectorAll('.luk').forEach((el, k) => { el.classList.toggle('hot', k === i); if (k === i && !el.matches(':hover')) el.scrollIntoView({ block: 'nearest' }); }); },
      commit: (f) => this.commit(f), toast: (m) => this.toast(m), changed: () => { if (this.editor.sel?.id !== this.signUndo) this.signUndo = -1; if (this.screen === 'gra') { this.drawTools(); this.drawSide(); } },
      tip: (t, x, y) => { this.tipEl.hidden = !t; if (t) { this.tipEl.textContent = t.text; this.tipEl.classList.toggle('zle', !!t.bad); this.tipEl.style.transform = `translate(${Math.min(x + 18, innerWidth - 250)}px,${Math.min(y + 20, innerHeight - 60)}px)`; } },
    });
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('beforeunload', () => this.save());
    this.menu();
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---- pętla ----
  private loop(ts: number) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.1, (ts - this.last) / 1000 || 0); this.last = ts; this.time += dt;
    let alpha = 0;
    if (this.test) {
      const until = performance.now() + (this.hurry ? 60 : 11); let n = this.hurry ? 1e6 : Math.ceil((dt * 20) / DT);
      while (n-- > 0 && !this.test.result && performance.now() < until) this.test.step();
      this.drawTest();
      if (this.test.result) this.finishTest();
    } else if (this.sim && this.playing) {
      this.acc += dt * this.speed; let n = 0; const until = performance.now() + 14;
      while (this.acc >= DT && n++ < 60 && performance.now() < until) { this.sim.step(); this.acc -= DT; }
      if (this.acc > DT * 4) this.acc = 0;
      alpha = Math.min(1, this.acc / DT);
    }
    if (this.screen !== 'gra') { this.orbit += matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : dt * 0.02; const a = 2.2 + this.orbit, r = 175; this.world.controls.target.set(0, 0, 0); this.world.camera.position.set(Math.cos(a) * r, 62, Math.sin(a) * r); }
    this.world.controls.enabled = this.screen === 'gra';
    this.editor.frame();
    this.world.render(this.test?.sim ?? this.sim, alpha, this.time);
    this.placeMarks(); this.placeNumbers();
    if (this.screen === 'gra' && Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) this.live();
  }

  // ---- zmiany w projekcie ----
  commit(fn: (n: Network) => string | undefined): boolean {
    if (this.locked) return false;
    const before = JSON.stringify(this.net.toJSON()), c0 = this.net.cost(), spots = auxSpots(this.net);
    const back = (err: string) => { this.net.load(JSON.parse(before)); this.toast(err); this.editor.touch(); this.drawSide(); return false; };
    try {
      const err = fn(this.net); if (err) return back(err);
      if (this.editor.aux) { const drop = freshAux(this.net, spots); if (this.net.cost() > this.limits.budget) drop(); }
      const c = this.net.cost();
      if (c > this.limits.budget + 1e-6 && c > c0) return back(`Budżet nie wystarczy: brakuje ${mln(c - this.limits.budget)} mln zł.`);
      const hit = blockedProps(this.net), b = hit.find((p) => p.locked && isBuilding(p.kind));
      if (b) return back(`Na trasie stoi: ${propDef(b.kind)?.name ?? 'budynek'}. Poprowadź drogę obok.`);
      for (const p of [...hit, ...orphanSigns(this.net)]) this.net.props.delete(p.id);
      const after = JSON.stringify(this.net.toJSON()); if (after === before) return true;
      this.refresh();
    } catch (e) { console.error(e); this.net.load(JSON.parse(before)); this.refresh(); this.toast('Tak się nie da połączyć dróg. Spróbuj trochę inaczej.'); return false; }
    this.undoS.push(before); if (this.undoS.length > 120) this.undoS.shift(); this.redoS = [];
    this.keepSel();
    this.later(); this.drawAll();
    return true;
  }
  private signUndo = -1;
  /** Zmiana projektu znaku bez przebudowy dróg; cała seria poprawek cofa się jednym krokiem. */
  private editSign(id: number, d: SignDesign) {
    const p = this.net.props.get(id); if (!p?.sign || this.locked) return;
    const snap = JSON.stringify(this.net.toJSON());
    if (d.mount !== p.sign.mount) { const q = signSpot(this.net, p.x, p.z, p.h ?? 0, d.mount, this.world.boards.half(d), p.rot, true); if (!q) { this.toast('Bramownica i wysięgnik muszą stać nad drogą. Przesuń znak bliżej jezdni.'); this.drawSide(); return; } Object.assign(p, q); }
    if (this.signUndo !== id) { this.signUndo = id; this.undoS.push(snap); this.redoS = []; }
    p.sign = d; this.world.boards.set(this.net); this.editor.touch(); this.later(); this.drawTools();
  }
  private refresh() { this.built = build(this.net); this.world.setNetwork(this.net, this.built); this.resetSim(); this.editor.touch(); this.drawMarks(); }
  private resetSim() { this.acc = 0; this.sim = this.screen === 'gra' ? new Sim(this.built, this.demands(0.85), { seed: 7, heavy: this.level?.heavy ?? this.project?.heavy }) : this.sim; }
  undo() { this.step(this.undoS, this.redoS); } redo() { this.step(this.redoS, this.undoS); }
  /** Zaznaczenie znika tylko wtedy, gdy nie ma już zaznaczonego obiektu. */
  private keepSel() { const s = this.editor.sel; if (s && !(s.kind === 'seg' ? this.net.segs : s.kind === 'node' ? this.net.nodes : s.kind === 'ring' ? this.net.rings : this.net.props).has(s.id)) this.editor.sel = null; }
  private step(a: string[], b: string[]) { if (this.locked || !a.length) return; b.push(JSON.stringify(this.net.toJSON())); this.net.load(JSON.parse(a.pop()!)); this.keepSel(); this.editor.pts = []; this.signUndo = -1; this.refresh(); this.later(); this.drawAll(); }
  private later() { clearTimeout(this.saveT); this.saveT = window.setTimeout(() => this.save(), 500); }
  save() {
    if (this.screen !== 'gra' || this.peek) return;
    clearTimeout(this.saveT);
    let ok = true;
    if (this.level) ok = this.store.saveLevelNet(this.level.id, this.net.toJSON());
    else if (this.project) { this.project.net = this.net.toJSON(); ok = this.store.saveProject(this.project); }
    if (!ok) this.toast('Przeglądarka nie zapisała projektu. Wyeksportuj go do pliku.');
  }

  /** Natężenia: z poziomu albo z wlotów ustawionych w trybie wolnym. */
  demands(k = 1): Demand[] {
    if (this.level) return demandOf(this.net, this.level, k);
    const p = this.project; if (!p) return [];
    const ends = this.ends(), ins = ends.filter((e) => e.out > 0), outs = ends.filter((e) => e.in > 0), pairs: Demand[] = [];
    for (const a of ins) for (const b of outs) if (a.id !== b.id) pairs.push({ from: a.id, to: b.id, q: 1 });
    const dead = new Set(new Sim(this.built, pairs, {}).unreachable().map((u) => u.i)), out: Demand[] = [];
    for (const a of ins) {
      const c = p.inlets[a.id] ?? { q: a.out * 600, w: {} }, l = pairs.filter((d, i) => d.from === a.id && !dead.has(i)), wt = l.map((d) => c.w[d.to] ?? ends.find((e) => e.id === d.to)!.in), sum = wt.reduce((x, y) => x + y, 0);
      l.forEach((d, i) => { if (sum > 0 && wt[i] > 0) out.push({ from: a.id, to: d.to, q: (c.q * k * wt[i]) / sum }); });
    }
    return out;
  }
  /** Końce dróg w trybie wolnym: out = pasy wjazdowe na mapę, in = pasy wyjazdowe. */
  private ends() { let i = 0; return [...this.built.nodes.values()].filter((n) => n.arms.length === 1).map((n) => ({ id: n.node.id, x: n.node.x, z: n.node.z, h: n.node.h, out: n.arms[0].nOut, in: n.arms[0].nIn, name: name(i++) })); }

  // ---- ekrany ----
  private clear() { this.save(); this.ui.replaceChildren(this.tipEl, this.toastEl); this.tipEl.hidden = true; this.marks = []; this.test = undefined; this.peek = false; this.editor.sel = null; this.editor.pts = []; }
  private scene: Built | null = null;
  private backdrop() {
    this.level = null; this.project = null; this.world.setUnderlay(); this.world.setHeat(false); this.world.setGrid(false); this.world.setInset(0); document.body.classList.remove('wolnyTryb');
    const l = LEVELS.find((q) => q.id === 'karo')!; this.net = solved(l); let id = this.net.next + 1;
    for (const [i, x] of [-300, -240, -170, 170, 240, 300].entries()) for (const z of [-60, 60]) if (Math.abs(x) > 150) this.net.props.set(++id, { id, kind: ['drzewo1', 'swierk', 'brzoza', 'drzewo2'][i % 4], x: x + z / 6, z: z * 1.9, rot: i, k: id });
    this.built = build(this.net); this.scene = this.built; this.world.setPlot(l.plot, 3); this.world.setNetwork(this.net, this.built); this.world.home();
    this.sim = new Sim(this.built, demandOf(this.net, l, 0.75), { seed: 3, heavy: 0.12 }); for (let i = 0; i < 480; i++) this.sim.step();
  }
  menu() {
    this.clear(); this.screen = 'menu'; if (this.scene !== this.built) this.backdrop();
    const pr = this.store.progress(), done = Object.keys(pr).length, n = this.store.projects().length, next = LEVELS.find((l) => !pr[l.id]) ?? LEVELS[0];
    this.ui.append(h('main#menu', {}, h('h1', {}, 'Traffix'),
      h('div.bramownica', {}, h('i.kratownica'),
        h('button.tablica.zielona', { onclick: () => this.levels() }, h('b', {}, 'Poziomy'), h('span', {}, done ? `Zaliczone ${done} z ${LEVELS.length}` : `${LEVELS.length} zadań, od trójnika do węzła`), h('em', {}, icon('down', 40))),
        h('button.tablica.niebieska', { onclick: () => this.projects() }, h('b', {}, 'Tryb wolny'), h('span', {}, n ? `Twoje projekty: ${n}` : 'Pusta działka i wszystkie narzędzia'), h('em', {}, icon('down', 40))),
        h('button.tablica.biala', { onclick: () => (done === LEVELS.length ? this.levels() : this.play(next)) }, h('b', {}, done ? 'Kontynuuj' : 'Zacznij'), h('span', {}, next.name), h('em', {}, icon('down', 40)))),
      !this.store.persistent && h('p.uwaga', {}, 'Ta przeglądarka blokuje zapis. Postęp zniknie po zamknięciu strony, więc eksportuj projekty do pliku.')));
  }
  levels() {
    this.clear(); this.screen = 'poziomy'; if (this.scene !== this.built) this.backdrop();
    const pr = this.store.progress();
    this.ui.append(h('main.lista', {}, h('header', {}, h('button.wroc', { onclick: () => this.menu() }, icon('menu'), 'Menu'), h('h2', {}, 'Poziomy'), h('p', {}, `Gwiazdki: ${Object.values(pr).flatMap((p) => p.stars).filter(Boolean).length} z ${LEVELS.length * 3}`)),
      h('ol.trasa', {}, LEVELS.map((l, i) => {
        const p = pr[l.id], open = i === 0 || !!pr[LEVELS[i - 1].id] || !!p;
        return h('li', {}, h('button', { disabled: !open, onclick: () => this.play(l) }, h('b.nr', {}, i + 1), h('span.nazwa', {}, h('strong', {}, l.name), h('small', {}, open ? `Próg ${nf(l.need)} poj./h, budżet ${mln(l.budget)} mln zł` : `Zalicz poziom ${i}, żeby odblokować`), h('small', {}, `Nowe: ${l.unlocks.charAt(0).toLowerCase()}${l.unlocks.slice(1)}`)),
          open ? h('span.gwiazdki', { title: p ? `Najlepszy wynik ${nf(p.best)} poj./h` : 'Jeszcze nie zaliczony' }, [0, 1, 2].map((k) => { const s = icon('star', 22); if (p?.stars[k]) s.classList.add('ma'); return s; })) : icon('lock', 26)));
      }))));
  }
  projects() {
    this.clear(); this.screen = 'projekty'; if (this.scene !== this.built) this.backdrop();
    const list = this.store.projects();
    this.ui.append(h('main.lista.wolny', {}, h('header', {}, h('button.wroc', { onclick: () => this.menu() }, icon('menu'), 'Menu'), h('h2', {}, 'Tryb wolny'), h('p', {}, 'Bez budżetu i bez progu. Liczy się rekord.')),
      h('div.rzad', {}, h('button.glowny', { onclick: () => this.open(this.fresh('Nowy węzeł')) }, icon('plus'), 'Nowy projekt'), h('button', { onclick: () => this.importDialog() }, icon('file'), 'Wczytaj z pliku')),
      h('ol.trasa', {}, list.map((p) => h('li', {}, h('button', { onclick: () => this.open(p) }, h('b.nr.niebieski', {}, p.net.segs.length), h('span.nazwa', {}, h('strong', {}, p.name), h('small', {}, p.best ? `Rekord ${nf(p.best)} poj./h` : 'Jeszcze bez testu'), h('small', {}, `Zmieniony ${new Date(p.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}`))),
        h('button.mini', { 'aria-label': `Usuń projekt ${p.name}`, onclick: () => this.dialog('Usunąć projekt?', [h('p', {}, `„${p.name}” zniknie z tej przeglądarki na stałe.`)], [['Usuń', () => { this.store.removeProject(p.id); void putImage(p.id, null); this.projects(); }, 'grozny'], ['Zostaw', () => {}]]) }, icon('bulldoze', 20)))),
        !list.length && h('li.pusto', {}, 'Nie masz jeszcze projektów. Zacznij od pustej działki albo wzorca węzła.'))));
  }
  private fresh(nm: string): Project { return { id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, name: nm, net: new Network().toJSON(), inlets: {}, best: 0, heavy: 0.1, at: Date.now() }; }

  play(l: Level, clean = false) {
    this.clear(); this.level = l; this.project = null; this.screen = 'gra';
    this.limits = { roads: l.roads, maxH: l.maxH, maxLanes: l.maxLanes, budget: l.budget, plot: l.plot };
    const base = startNet(l), saved = clean ? undefined : this.store.levelNet(l.id);
    // zapis jest dobry tylko wtedy, gdy ma te same wloty co poziom
    const fits = saved && l.portals.every((p) => saved.nodes.some((n) => n.portal === p.name && Math.hypot(n.x - p.x, n.z - p.z) < 1));
    this.net = fits ? new Network(saved) : base;
    this.start();
    if (!this.store.flag(`widziany:${l.id}`)) this.brief();
  }
  open(p: Project) {
    this.clear(); this.level = null; this.project = p; this.screen = 'gra';
    this.limits = { roads: ALL, maxH: 20, maxLanes: 5, budget: Infinity, plot: FREE };
    this.net = new Network(p.net); this.start();
    if (!p.net.segs.length) { this.panel = 'templates'; this.drawSide(); }
    void this.loadUnderlay();
  }
  private start() {
    this.world.setInset(innerWidth > 760 ? 324 : 0);
    document.body.classList.toggle('wolnyTryb', !this.level); this.world.setGrid(!this.level);
    this.undoS = []; this.redoS = []; this.panel = null; this.playing = true; this.speed = 1; this.heat = false; this.world.setHeat(false); this.world.setUnderlay();
    this.editor.spec = { type: 'ulica', f: 1, r: 1 }; if (this.level) { const s = this.level.portals[0].spec; this.editor.spec = { ...s }; } this.editor.height = 0; this.editor.radius = 0; this.editor.tool = 'select';
    this.world.setPlot(this.limits.plot, this.level ? LEVELS.indexOf(this.level) + 2 : 1); this.fit();
    this.hud = { top: h('header#top'), banner: h('div#banner'), tools: h('nav#tools', { 'aria-label': 'Narzędzia' }), side: h('aside#side'), bar: h('div#bar'), cam: h('div#cam'), marks: h('div#marks'), nums: h('div#nums'), test: h('div#test', { hidden: true }) };
    this.ui.prepend(...Object.values(this.hud));
    this.refresh(); this.drawAll(); this.drawCam();
  }
  /** Pokazuje całą działkę, a w trybie wolnym cały projekt. */
  private fit() {
    if (this.level) { this.world.home(); return; }
    const n = [...this.net.nodes.values()], xs = n.map((q) => q.x), zs = n.map((q) => q.z);
    if (!n.length) { this.world.home({ x: 0, z: 0, span: 160 }); return; }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    this.world.home({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, span: Math.max(110, (x1 - x0) * 0.62, (z1 - z0) * 0.8) });
  }
  private drawAll() { if (this.screen !== 'gra') return; this.drawTop(); this.drawTools(); this.drawSide(); this.drawBar(); }

  // ---- górny pasek ----
  private drawTop() {
    const l = this.level, c = this.net.cost(), p = this.project;
    this.hud.top.replaceChildren(
      h('div.szyld', {}, h('button.wroc', { title: 'Wróć', onclick: () => { this.save(); if (l) this.levels(); else this.projects(); } }, icon('menu')),
        l ? h('div', {}, h('b', {}, l.name), h('button.lacze', { onclick: () => this.brief() }, 'Zadanie i podpowiedzi')) : h('div', {}, h('input#nazwa', { value: p!.name, maxlength: 40, 'aria-label': 'Nazwa projektu', onchange: (e: Event) => { p!.name = (e.target as HTMLInputElement).value.trim() || 'Bez nazwy'; this.save(); } }), h('button.lacze', { onclick: () => this.exportDialog() }, 'Eksport do pliku'))),
      l ? h('div.budzet', {}, h('span', {}, 'Budżet'), h('b', {}, `${mln(c)} z ${mln(l.budget)} mln zł`), h('i', {}, h('i', { style: `width:${Math.min(100, (c / l.budget) * 100)}%`, class: c / l.budget > 0.9 ? 'duzo' : '' }))) : h('div.budzet', {}, h('span', {}, 'Koszt budowy'), h('b', {}, `${mln(c)} mln zł`)),
      l ? h('div.cel', {}, h('span', {}, 'Próg'), h('b', {}, `${nf(l.need)} poj./h`)) : h('div.cel', {}, h('span', {}, 'Rekord'), h('b', {}, p!.best ? `${nf(p!.best)} poj./h` : 'brak')),
      h('button#testuj', { onclick: () => this.startTest() }, h('i.led'), l ? 'Test' : 'Test maksymalny'));
  }

  // ---- narzędzia ----
  private has(t: ToolId) { return !this.level || this.level.tools.includes(t); }
  private drawTools() {
    const t = this.editor.tool, b = (id: Tool, nm: string, key: string, cls = '') => h('button', { class: `znak ${cls}${t === id && !this.panel ? ' wl' : ''}`, 'aria-pressed': t === id, title: `${nm} (${key})`, onclick: () => { this.panel = null; this.editor.setTool(id); } }, h('i', {}, icon(id)), h('span', {}, nm));
    const p = (id: 'inlets' | 'underlay' | 'templates', nm: string) => h('button', { class: `znak ${this.panel === id ? 'wl' : ''}`, title: nm, onclick: () => { this.panel = this.panel === id ? null : id; this.editor.setTool('select'); } }, h('i', {}, icon(id)), h('span', {}, nm));
    this.hud.tools.replaceChildren(...[
      b('select', 'Zaznacz', '1'), b('road', 'Droga', '2'), this.has('ring') && b('ring', 'Rondo', '3'), this.has('junction') && b('junction', 'Skrzyżowania', '4'), b('props', 'Otoczenie', '5'), b('sign', 'Własny znak', '6'), b('bulldoze', 'Usuń', '7', 'zakaz'),
      !this.level && p('inlets', 'Ruch'), !this.level && p('templates', 'Wzorce'), !this.level && p('underlay', 'Podkład'),
      h('button.znak.maly', { title: 'Cofnij (Ctrl+Z)', disabled: !this.undoS.length, onclick: () => this.undo() }, h('i', {}, icon('undo')), h('span', {}, 'Cofnij')), h('button.znak.maly', { title: 'Ponów (Ctrl+Y)', disabled: !this.redoS.length, onclick: () => this.redo() }, h('i', {}, icon('redo')), h('span', {}, 'Ponów')),
    ].filter((x): x is HTMLElement => !!x));
  }

  // ---- panel boczny ----
  private drawSide() {
    if (this.screen !== 'gra') return;
    const e = this.editor, s = e.sel; let c: (Node | null)[] | null = null;
    const act = document.activeElement?.id;
    if (this.locked) c = null;
    else if (this.panel === 'inlets') c = this.inletPanel(); else if (this.panel === 'underlay') c = this.underlayPanel(); else if (this.panel === 'templates') c = this.templatePanel();
    else if (e.tool === 'road') c = this.roadPanel(); else if (e.tool === 'ring') c = this.ringTool(); else if (e.tool === 'props') c = this.propPanel(); else if (e.tool === 'sign') c = [h('h3', {}, 'Własny znak'), h('p.opis', {}, 'Zaprojektuj znak, a potem kliknij miejsce. Znaki są za darmo i nie zmieniają ruchu.'), signDesigner(e.sign, (d) => { e.sign = d; e.touch(); }, [])];
    else if (s?.kind === 'seg') c = this.segPanel(s.id); else if (s?.kind === 'node') c = this.nodePanel(s.id); else if (s?.kind === 'ring') c = this.ringPanel(s.id); else if (s?.kind === 'prop') c = this.propSel(s.id);
    else if (e.tool === 'junction') c = [h('h3', {}, 'Skrzyżowania'), h('p', {}, 'Kliknij skrzyżowanie, żeby ustawić znaki, światła albo zamienić je w rondo.')];
    else if (e.tool === 'bulldoze') c = [h('h3', {}, 'Usuń'), h('p', {}, 'Kliknij drogę, rondo albo obiekt. Koszt wraca do budżetu w całości.')];
    const top = this.hud.side.scrollTop;
    this.hud.side.hidden = !c; this.hud.side.replaceChildren(...(c ?? []).filter((x): x is Node => !!x)); this.hud.side.scrollTop = top;
    if (act) document.getElementById(act)?.focus({ preventScroll: true });
    this.drawMarks();
  }
  private slider(id: string, label: string, v: number, min: number, max: number, step: number, show: (v: number) => string, set: (v: number) => void, live = false) {
    const out = h('b', {}, show(v));
    return h('label.suwak', {}, h('span', {}, label), h('input', { id, type: 'range', min, max, step, value: v, oninput: (e: Event) => { const q = +(e.target as HTMLInputElement).value; out.textContent = show(q); if (live) set(q); }, onchange: (e: Event) => set(+(e.target as HTMLInputElement).value) }), out);
  }
  private stepper(id: string, label: string, v: string, dec: (() => void) | null, inc: (() => void) | null) { return h('div.licznik', {}, h('span', {}, label), h('button', { id: `${id}m`, 'aria-label': `${label}: mniej`, disabled: !dec, onclick: () => dec?.() }, icon('minus', 18)), h('b', {}, v), h('button', { id: `${id}p`, 'aria-label': `${label}: więcej`, disabled: !inc, onclick: () => inc?.() }, icon('plus', 18))); }
  private types(cur: RoadType, set: (t: RoadType) => void) { return h('div.typy', {}, this.limits.roads.map((t) => h('button', { class: t === cur ? 'wl' : '', title: ROADS[t].desc, onclick: () => set(t) }, h('i', { class: `przekroj ${t}` }), ROADS[t].name))); }

  private roadPanel() {
    const e = this.editor, s = e.spec, mx = Math.min(this.limits.maxLanes, ROADS[s.type].maxLanes), up = () => { e.touch(); this.drawSide(); }, m = ROADS[s.type], per = m.base + m.perLane * (s.f + s.r);
    return [h('h3', {}, 'Droga'), this.types(s.type, (t) => { s.type = t; const k = Math.min(this.limits.maxLanes, ROADS[t].maxLanes); s.f = Math.min(s.f, k); s.r = Math.min(s.r, k); if (t === 'lacznica') { s.f = 1; s.r = 0; } else if (t === 'ekspres' && s.r) { s.f = Math.max(2, s.f); s.r = Math.max(2, s.r); } else if (!s.r && t !== 'ekspres') s.r = s.f; up(); }), h('p.opis', {}, m.desc),
      this.stepper('pf', 'Pasy w przód', String(s.f), s.f > 1 ? () => { s.f--; up(); } : null, s.f < mx ? () => { s.f++; up(); } : null),
      this.stepper('pr', 'Pasy z powrotem', s.r ? String(s.r) : 'brak', s.r > 0 ? () => { s.r--; up(); } : null, s.r < mx ? () => { s.r++; up(); } : null),
      this.limits.maxH > 0 ? this.stepper('wys', 'Wysokość (Q / E)', `${e.height.toLocaleString('pl-PL')} m`, e.height > 0 ? () => e.setHeight(e.height - 0.5) : null, e.height < this.limits.maxH ? () => e.setHeight(e.height + 0.5) : null) : null,
      this.limits.maxH > 0 ? h('div.rzad', {}, [0, 6, 12, 18].filter((x) => x <= this.limits.maxH + 1).map((x) => Math.min(x, this.limits.maxH)).map((x) => h('button', { class: e.height === x ? 'wl' : '', onclick: () => e.setHeight(x) }, x ? `${x} m` : 'Ziemia'))) : null,
      this.slider('promien', 'Promień łuku', e.radius, 0, 300, 5, (v) => (v ? `${v} m` : 'auto'), (v) => { e.radius = v ? Math.max(8, v) : 0; e.touch(); }, true),
      s.type === 'lacznica' ? h('label.znacznik', {}, h('input#autopas', { type: 'checkbox', checked: e.aux, onchange: (ev: Event) => { e.aux = (ev.target as HTMLInputElement).checked; up(); } }), h('span', {}, 'Dodaj pas włączania i wyłączania')) : null,
      h('p.opis', {}, `Około ${mln(per * 100)} mln zł za 100 m${this.limits.maxH ? `, na estakadzie ${mln(per * 100 * COST.bridge)}` : ''}.`),
      h('p.opis', {}, 'Klikaj kolejne punkty. Dwuklik lub Enter kończy, Esc przerywa, Backspace cofa punkt. Kliknięcie w istniejącą drogę od razu ją podłącza.'),
      e.pts.length > 1 ? h('button.glowny', { onclick: () => e.finish() }, 'Zakończ drogę') : null];
  }
  private turboSwitch(on: boolean, set: (t: boolean) => void) {
    if (!this.has('turbo')) return null;
    return h('div', {}, h('div.przelacz', {}, h('button', { class: on ? '' : 'wl', onclick: () => set(false) }, 'Zwykłe'), h('button', { class: on ? 'wl' : '', onclick: () => set(true) }, 'Turbinowe')),
      on ? h('p.opis', { style: 'margin-top:8px' }, 'Pasy prowadzą spiralą do zjazdów i są rozdzielone separatorami, więc pas wybiera się przed wjazdem. Najlepsze, gdy jeden kierunek jest wyraźnie główny.') : null);
  }
  private ringTool() { const r = this.editor.ring, e = this.editor; return [h('h3', {}, 'Rondo'), this.turboSwitch(r.turbo, (t) => e.setTurbo(t)), this.slider('prom', 'Promień', r.r, r.turbo ? turboMinR(r.lanes) : 12, this.level ? 60 : 120, 1, (v) => `${v} m`, (v) => { r.r = v; e.touch(); }, true), this.stepper('rp', 'Pasy', String(r.lanes), r.lanes > (r.turbo ? 2 : 1) ? () => { r.lanes--; this.drawSide(); e.touch(); } : null, r.lanes < Math.min(3, this.limits.maxLanes) ? () => { r.lanes++; if (r.turbo) r.r = Math.max(r.r, turboMinR(r.lanes)); this.drawSide(); e.touch(); } : null), this.limits.maxH > 0 ? this.stepper('wys', 'Wysokość (Q / E)', `${e.height.toLocaleString('pl-PL')} m`, e.height > 0 ? () => e.setHeight(e.height - 0.5) : null, e.height < this.limits.maxH ? () => e.setHeight(e.height + 0.5) : null) : null, h('p.opis', {}, 'Kliknij skrzyżowanie albo puste miejsce. Drogi przecinające okrąg podłączą się same.')]; }

  /** Długość pasów dodatkowych przy końcach łącznicy. */
  private auxBox(id: number, only?: number) {
    const n = this.net, s = n.segs.get(id); if (!s || s.locked) return [];
    return ([0, 1] as const).flatMap((end) => {
      const i = only === undefined || (end ? s.b : s.a) === only ? auxInfo(n, s, end) : undefined; if (!i) { const why = only === undefined ? auxWhy(n, s, end) : undefined; return why ? [h('p.opis', {}, why)] : []; }
      const key = end ? 'auxB' as const : 'auxA' as const, name = i.kind === 'in' ? 'Pas włączania' : 'Pas wyłączania'; let cost = 0;
      if (i.want) { const t = n.clone(); t.segs.get(id)![key] = undefined; cost = n.cost() - t.cost(); }
      const set = (v: number) => this.commit((m) => { m.segs.get(id)![key] = v ? Math.max(AUX.min, v) : undefined; return undefined; });
      return [this.slider(`pas${id}${end}`, name, i.want, 0, AUX.max, 20, (v) => (v ? `${Math.max(AUX.min, v)} m` : 'brak'), set),
        i.want || i.own ? null : h('button.mini', { id: `dodajpas${id}${end}`, onclick: () => set(usual(i.kind, i.main.seg) || AUX.min) }, i.kind === 'in' ? 'Dodaj pas włączania' : 'Dodaj pas wyłączania'),
        h('p.opis', {}, !i.want ? (i.kind === 'in' ? 'Bez pasa auta wjeżdżają prosto w ruch na drodze głównej.' : 'Bez pasa zjeżdżający zwalniają na drodze głównej.') : !i.len ? 'Nie mieści się: do następnego węzła jest za blisko.' : i.weave ? `Łączy się z pasem sąsiedniej łącznicy w jeden pas przeplatania, ${Math.round(i.len)} m.` : i.len < i.want - 20 ? `Mieści się tylko ${Math.round(i.len)} m. Koszt ${mln(cost)} mln zł.` : `Koszt ${mln(cost)} mln zł.`)];
    });
  }
  private segPanel(id: number) {
    const n = this.net, s = n.segs.get(id); if (!s) return null;
    const c = ROADS[s.type], g = n.geom(s), pl = this.limits.plot, up = (f: (q: Seg) => void) => this.commit((m) => { const r = m.updateSeg(id, f, pl); return r.ok ? undefined : r.err; });
    const head = [h('h3', {}, c.name), h('p.opis', {}, `${Math.round(g.path.length)} m${s.locked ? '. Stały wlot, nie można go zmienić.' : ` za ${mln(n.segCost(s))} mln zł`}`)];
    if (s.locked) return head;
    const mx = Math.min(this.limits.maxLanes, c.maxLanes), chg = (k: 'f' | 'r', d: number) => () => up((q) => { if (d > 0) q[k].push(0); else q[k].pop(); q[k].fill(0); });
    const angle = (end: 0 | 1) => { const p = g.path.at(end ? g.path.length : 0), d = end ? 1 : -1; return Math.atan2(p.dz * d, p.dx * d); };
    const lanes = (k: 'f' | 'r') => {
      const dir = this.built.dirs.get(k === 'r' ? id * 2 + 1 : (this.built.last.get(id) ?? id) * 2), av = dir?.avail ?? 0, pick = [L, S, R].filter((t) => av & t).length > 1, join = dir?.joins, turbo = dir?.lanes.some((l) => l.guide);
      return h('div.pasy', {}, h('span', {}, `Jadący na ${toward(angle(k === 'f' ? 1 : 0))}`), turbo ? h('small', {}, 'Przed rondem turbinowym strzałki wynikają z układu spirali.') : !pick ? h('small', {}, join ? 'Auta włączają się tylko zgodnie z prądem ruchu.' : 'Tu jest tylko jeden kierunek jazdy.') : join ? h('small', {}, 'Od razu ustawione tylko włączanie się z prądem. Skręt przez ruch możesz dodać strzałką.') : null,
        (pick || turbo) && this.has('lanes') ? h('div.rzadpasow', {}, s[k].map((mask, i) => h('div.pas', {}, ([L, S, R] as Turn[]).map((t) => { const eff = dir?.lanes[i]?.guide || mask || dir?.lanes[i]?.turns || 0; return h('button', { id: `st${k}${i}${t}`, disabled: !(av & t) || turbo, class: eff & t ? (mask ? 'wl' : 'auto') : '', 'aria-label': `Pas ${i + 1}, ${t === L ? 'w lewo' : t === S ? 'prosto' : 'w prawo'}`, onclick: () => up((q) => { const all = dir!.lanes.slice(0, q[k].length).map((l) => l.turns); if (q[k].every((v) => !v)) q[k] = all; const v = (q[k][i] || all[i]) ^ t; if (v) q[k][i] = v; }) }, h('span', {}, t === L ? '↰' : t === S ? (join ? '↗' : '↑') : '↱')); })))) : null,
        pick && s[k].some((v) => v) ? h('button.mini', { onclick: () => up((q) => { q[k].fill(0); }) }, 'Strzałki automatyczne') : null);
    };
    return [...head, s.ring ? null : this.types(s.type, (t) => up((q) => { q.type = t; const k = ROADS[t].maxLanes; q.f.length = Math.min(q.f.length, k); q.r.length = Math.min(q.r.length, k); })),
      this.stepper('sf', `Pasy na ${toward(angle(1))}`, String(s.f.length), s.f.length > 1 ? chg('f', -1) : null, s.f.length < mx ? chg('f', 1) : null), s.ring ? null : this.stepper('sr', `Pasy na ${toward(angle(0))}`, s.r.length ? String(s.r.length) : 'brak', s.r.length ? chg('r', -1) : null, s.r.length < mx ? chg('r', 1) : null),
      lanes('f'), s.r.length ? lanes('r') : null, ...this.auxBox(id),
      this.has('signs') ? h('label.wybor', {}, h('span', {}, 'Ograniczenie prędkości'), h('select#limit', { onchange: (e: Event) => up((q) => { q.v = +(e.target as HTMLSelectElement).value; }) }, h('option', { value: 0, selected: !s.v }, `typowe (${c.v} km/h)`), [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140].map((v) => h('option', { value: v, selected: s.v === v }, `${v} km/h`)))) : null,
      ...this.viaductBox(id),
      s.bends.length ? h('h4', {}, 'Punkty drogi') : null, ...s.bends.map((b, i) => h('div.luk', { class: this.editor.hot === i ? 'hot' : '', onmouseenter: () => this.editor.setHot(i), onmouseleave: () => this.editor.setHot(-1) }, h('div.pkt', {}, h('b.nr', {}, i + 1), h('b', {}, g.path.radii[i + 1] ? 'Łuk' : 'Punkt na prostej'), h('button.mini', { 'aria-label': `Usuń punkt ${i + 1}`, onclick: () => up((q) => { q.bends.splice(i, 1); }) }, 'Usuń')), !g.path.radii[i + 1] ? null : this.slider(`luk${i}`, 'Promień', b.r, 0, 300, 5, (v) => (v ? `${v} m` : `auto, ${Math.round(Math.min(999, g.path.radii[i + 1] ?? 0))} m`), (v) => up((q) => { q.bends[i].r = v ? Math.max(8, v) : 0; })), this.limits.maxH ? this.stepper(`lh${i}`, 'Wysokość', `${b.h.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} m`, b.h > 0 ? () => up((q) => { q.bends[i].h = Math.max(0, b.h - 0.5); }) : null, b.h < this.limits.maxH ? () => up((q) => { q.bends[i].h = Math.min(this.limits.maxH, b.h + 0.5); }) : null) : null)),
      this.limits.maxH && !n.nodes.get(s.a)!.locked && !n.nodes.get(s.b)!.locked ? h('h4', {}, 'Wysokość końców') : null, ...(this.limits.maxH ? ([s.a, s.b].map((k, i) => { const q = n.nodes.get(k)!; if (q.locked || n.arms(k).some((a) => a.locked || a.ring)) return null; const go = (d: number) => () => this.commit((m) => { const r = m.moveNode(k, q.x, q.z, Math.max(0, Math.min(this.limits.maxH, q.h + d)), pl); return r.ok ? undefined : r.err; }); return this.stepper(`kh${i}`, `Koniec ${compass(angle(i as 0 | 1))}`, `${q.h.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} m`, q.h > 0 ? go(-0.5) : null, q.h < this.limits.maxH ? go(0.5) : null); })) : []),
      h('div.rzad', {}, h('button', { onclick: () => this.editor.addBend(id) }, 'Dodaj punkt'), !s.r.length ? h('button', { onclick: () => this.commit((m) => { m.reverse(id); return undefined; }) }, 'Odwróć kierunek') : null, h('button.grozny', { onclick: () => this.editor.remove({ kind: 'seg', id }) }, 'Usuń'))];
  }

  private nodePanel(id: number) {
    const n = this.net, q0 = n.nodes.get(id), nb = this.built.nodes.get(id); if (!q0 || !nb) return null;
    const q = q0;
    if (nb.arms.length < 3 || nb.kind !== 'cross') return [h('h3', {}, nb.arms.length < 3 ? 'Punkt drogi' : 'Rozjazd'), h('p.opis', {}, nb.arms.length < 3 ? 'Przeciągnij, żeby przesunąć połączenie dróg.' : 'Jezdnie dzielą się lub łączą bez skrzyżowania. Światła i znaki nie są tu potrzebne. Kierunki na pasach ustawisz po kliknięciu drogi.'), ...n.arms(id).flatMap((a) => this.auxBox(a.id, id)), nb.arms.length > 2 && this.has('signals') ? h('button', { onclick: () => this.commit((m) => { m.nodes.get(id)!.signals = true; return undefined; }) }, `Postaw światła (${mln(COST.signals)} mln zł)`) : null, h('button.grozny', { onclick: () => this.editor.remove({ kind: 'node', id }) }, 'Usuń z drogami')];
    const set = (sig: boolean) => this.commit((m) => { const k = m.nodes.get(id)!; k.signals = sig || undefined; if (!sig) k.prog = undefined; return undefined; });
    const sg = (arm: (typeof nb.arms)[0], v: Sign) => this.commit((m) => { const s = m.segs.get(srcId(arm.seg))!; if (arm.end) s.signB = v; else s.signA = v; return undefined; });
    const onRing = nb.arms.some((a) => a.seg.ring);
    if (!this.has('signs') && !this.has('signals')) return [h('h3', {}, 'Skrzyżowanie'), h('p.opis', {}, 'Znaki i światła odblokujesz na kolejnych poziomach. Tutaj obowiązuje reguła prawej ręki.'), h('button.grozny', { onclick: () => this.editor.remove({ kind: 'node', id }) }, 'Usuń z drogami')];
    return [h('h3', {}, onRing ? 'Wlot ronda' : 'Skrzyżowanie'),
      this.has('signals') ? h('div.przelacz', {}, h('button', { class: q.signals ? '' : 'wl', onclick: () => set(false) }, 'Znaki'), h('button', { class: q.signals ? 'wl' : '', onclick: () => set(true) }, 'Światła')) : null, this.has('signals') && !q.signals ? h('p.opis', {}, `Światła kosztują ${mln(COST.signals)} mln zł.`) : null,
      ...(q.signals ? [signalEditor(nb, (p) => this.commit((m) => { m.nodes.get(id)!.prog = p; return undefined; }))] : !this.has('signs') ? [] : nb.arms.filter((a) => a.nIn).map((a) => { const cur = a.end ? a.seg.signB : a.seg.signA; return h('label.wybor', {}, h('span', {}, h('i', { class: `mz ${a.stop ? 'stop' : a.level === 2 ? 'prio' : a.level === 0 ? 'yield' : 'brak'}` }), `Wlot ${compass(a.ang)}`), h('select', { id: `zn${a.seg.id}${a.end}`, disabled: onRing, onchange: (e: Event) => sg(a, (e.target as HTMLSelectElement).value as Sign) }, ([['auto', 'automatycznie'], ['prio', 'pierwszeństwo'], ['yield', 'ustąp'], ['stop', 'STOP']] as const).map(([v, t]) => h('option', { value: v, selected: cur === v }, t)))); })),
      onRing ? this.shiftBox(id) : null,
      onRing ? null : this.slider('naroz', 'Narożniki', q.cr ?? 7, 3, 25, 1, (v) => `${v} m`, (v) => { this.commit((m) => { m.nodes.get(id)!.cr = v; return undefined; }); }),
      this.has('ring') && !onRing ? h('button', { onclick: () => { const r = this.editor.ring; if (this.commit((m) => { const k = m.nodes.get(id)!, z = m.addRoundabout(k.x, k.z, k.h, Math.max(r.r, 17), r.lanes, this.limits.plot, 'ulica', r.turbo); return z.ok ? undefined : z.err; })) this.editor.select(null); } }, `Zamień w rondo (${mln(COST.ringBase)} mln zł + jezdnia)`) : null,
      h('button.grozny', { onclick: () => this.editor.remove({ kind: 'node', id }) }, 'Usuń z drogami')];
  }
  /** Rondo turbinowe: czy przy tym wlocie zaczyna się nowy pas wewnętrzny. */
  private shiftBox(id: number) {
    const rid = this.net.arms(id).find((s) => s.ring)?.ring, r = rid && this.net.rings.get(rid); if (!rid || !r || !r.turbo) return null;
    const cur = turboShifts(this.net, rid), on = cur.has(id), ring = new Set([...this.net.segs.values()].filter((s) => s.ring === rid).map((s) => s.a));
    return h('div', {}, h('label.znacznik', {}, h('input#nowypas', { type: 'checkbox', checked: on, disabled: on && cur.size === 1, onchange: () => { this.commit((m) => { for (const k of ring) m.nodes.get(k)!.shift = k === id ? !on : cur.has(k); return undefined; }); this.drawSide(); } }), h('span', {}, 'Tu zaczyna się nowy pas wewnętrzny')), h('p.opis', {}, 'Pozostałe pasy przesuwają się na zewnątrz, a skrajny musi zjechać.'),
      h('button.mini', { onclick: () => this.commit((m) => { for (const k of ring) m.nodes.get(k)!.shift = undefined; return undefined; }) }, 'Dobierz automatycznie'));
  }
  private ringPanel(id: number) {
    const n = this.net, r = n.rings.get(id); if (!r) return null;
    const lanes = [...n.segs.values()].find((s) => s.ring === id)?.f.length ?? 1, set = (rad: number, l: number, hh = r.h, t = !!r.turbo) => this.commit((m) => { const q = m.setRing(id, r.x, r.z, hh, rad, l, this.limits.plot, t); return q.ok ? undefined : q.err; });
    return [h('h3', {}, r.turbo ? 'Rondo turbinowe' : 'Rondo'), this.turboSwitch(!!r.turbo, (t) => { const l = t ? Math.max(2, lanes) : lanes; set(t ? Math.max(r.r, turboMinR(l)) : r.r, l, r.h, t); }), this.slider('rr', 'Promień', r.r, r.turbo ? turboMinR(lanes) : 12, this.level ? 60 : 120, 1, (v) => `${v} m`, (v) => { set(v, lanes); }), this.stepper('rl', 'Pasy', String(lanes), lanes > (r.turbo ? 2 : 1) ? () => set(r.r, lanes - 1) : null, lanes < Math.min(3, this.limits.maxLanes) ? () => set(r.turbo ? Math.max(r.r, turboMinR(lanes + 1)) : r.r, lanes + 1) : null), this.limits.maxH ? this.stepper('rh', 'Wysokość', `${r.h.toLocaleString('pl-PL')} m`, r.h > 0 ? () => set(r.r, lanes, Math.max(0, r.h - 0.5)) : null, r.h < this.limits.maxH ? () => set(r.r, lanes, r.h + 0.5) : null) : null, h('p.opis', {}, 'Przeciągnij środek, żeby przesunąć rondo razem z wlotami.'), h('button.grozny', { onclick: () => this.editor.remove({ kind: 'ring', id }) }, 'Usuń rondo')];
  }
  private propPanel() { return [h('h3', {}, 'Otoczenie'), h('p.opis', {}, 'Ozdoby są za darmo. Latarnie i ekrany kliknij na poboczu, a staną wzdłuż całej drogi.'), ...(['Zieleń', 'Budynki', 'Infrastruktura'] as const).flatMap((g) => [h('h4', {}, g), h('div.obiekty', {}, PROPS.filter((p) => p.group === g).map((p) => h('button', { class: p.kind === this.editor.prop ? 'wl' : '', onclick: () => { this.editor.prop = p.kind; this.editor.touch(); this.drawSide(); } }, p.name)))]), this.slider('obrot', 'Obrót (R)', Math.round((this.editor.propRot * 180) / Math.PI), 0, 345, 15, (v) => `${v}°`, (v) => { this.editor.propRot = (v * Math.PI) / 180; }, true)]; }
  private propSel(id: number) { const p = this.net.props.get(id); if (!p) return null;
    if (p.sign) return [h('h3', {}, 'Własny znak'), signDesigner(p.sign, (d) => this.editSign(id, d), [h('div.rzad', {}, h('button', { onclick: () => { this.editor.sign = structuredClone(this.net.props.get(id)!.sign!); this.editor.setTool('sign'); } }, 'Postaw kopię'), h('button.grozny', { onclick: () => this.editor.remove({ kind: 'prop', id }) }, 'Usuń znak'))])]; const fix = p.locked && isBuilding(p.kind); return [h('h3', {}, propDef(p.kind)?.name ?? 'Obiekt'), fix ? h('p.opis', {}, 'Ten budynek zostaje. Poprowadź drogę obok.') : this.slider('po', 'Obrót', Math.round((((p.rot % 6.2832) + 6.2832) % 6.2832) * 57.2958), 0, 360, 15, (v) => `${v}°`, (v) => { this.commit((m) => { m.props.get(id)!.rot = v / 57.2958; return undefined; }); }), fix ? null : h('button.grozny', { onclick: () => this.editor.remove({ kind: 'prop', id }) }, 'Usuń')]; }

  // ---- tryb wolny ----
  private inletPanel() {
    const p = this.project!, ends = this.ends(), ins = ends.filter((e) => e.out), upd = () => { this.later(); this.resetSim(); this.drawMarks(); };
    return [h('h3', {}, 'Ruch na wlotach'), h('p.opis', {}, 'Każdy wolny koniec drogi jest wlotem lub wylotem. Ustaw, ile aut na godzinę wjeżdża i dokąd jadą.'),
      ins.length ? null : h('p', {}, 'Nie ma jeszcze wlotów. Narysuj drogę.'),
      ...ins.map((a) => { const c = p.inlets[a.id] ?? { q: a.out * 600, w: {} }, keep = () => { p.inlets[a.id] = c; upd(); };
        return h('details.wlot', { open: ins.length < 4 }, h('summary', {}, h('b.litera', {}, a.name), this.slider(`w${a.id}`, 'poj./h', c.q, 0, 6000, 50, (v) => nf(v), (v) => { c.q = v; keep(); })), ends.filter((b) => b.in && b.id !== a.id).map((b) => this.slider(`w${a.id}-${b.id}`, `do ${b.name}`, c.w[b.id] ?? b.in, 0, 10, 1, (v) => (v ? `${v}×` : 'nikt'), (v) => { c.w[b.id] = v; keep(); }))); }),
      this.slider('ciezkie', 'Ciężarówki i autobusy', Math.round(p.heavy * 100), 0, 50, 1, (v) => `${v}%`, (v) => { p.heavy = v / 100; upd(); })];
  }
  private templatePanel() {
    const put = (id: string) => { const l = LEVELS.find((q) => q.id === id)!, load = () => { this.undoS.push(JSON.stringify(this.net.toJSON())); this.redoS = []; const n = solved(l); for (const s of n.segs.values()) s.locked = undefined; for (const q of n.nodes.values()) { q.locked = undefined; q.portal = undefined; } for (const p of n.props.values()) p.locked = undefined; allAux(n); this.net.load(n.toJSON()); const p = this.project!; p.inlets = {}; this.refresh(); const ends = [...this.net.nodes.values()]; for (const po of l.portals) { const at = (k: string) => { const z = l.portals.find((x) => x.name === k)!; return ends.find((e) => Math.hypot(e.x - z.x, e.z - z.z) < 1)!.id; }, d = l.demand.filter((x) => x[0] === po.name); p.inlets[at(po.name)] = { q: d.reduce((s, x) => s + x[2], 0), w: Object.fromEntries(l.portals.map((x) => [at(x.name), Math.round(((d.find((y) => y[1] === x.name)?.[2] ?? 0) / Math.max(1, ...d.map((y) => y[2]))) * 10)])) }; } this.resetSim(); if (p.name === 'Nowy węzeł') p.name = l.name.replace('Finał: ', ''); this.panel = null; this.save(); this.drawAll(); this.fit(); };
      if (this.net.segs.size) this.dialog('Zastąpić projekt wzorcem?', [h('p', {}, 'Obecne drogi znikną. Możesz to cofnąć przyciskiem Cofnij.')], [['Zastąp', load], ['Zostaw', () => {}]]); else load(); };
    return [h('h3', {}, 'Zacznij od wzorca'), h('p.opis', {}, 'Gotowe układy do przeróbki. Możesz też po prostu narysować pierwszą drogę.'), h('div.obiekty', {}, LEVELS.slice(2).map((l) => h('button', { onclick: () => put(l.id) }, l.name.replace('Finał: ', '')))), h('button', { onclick: () => { this.panel = null; this.editor.setTool('road'); } }, 'Zacznij od pustej działki')];
  }
  private underlayPanel() {
    const p = this.project!, u = p.underlay, upd = () => { this.later(); this.showUnderlay(); };
    return [h('h3', {}, 'Podkład z mapy'), h('p.opis', {}, 'Wczytaj zrzut mapy lub zdjęcie lotnicze i odrysuj prawdziwy węzeł w skali. Obraz zostaje w tej przeglądarce.'),
      h('label.plik', {}, h('input#obraz', { type: 'file', accept: 'image/*', onchange: (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void this.setImage(f); } }), h('span', {}, u ? 'Wczytaj inny obraz' : 'Wybierz obraz')),
      ...(u ? [h('button', { onclick: () => { this.editor.setTool('scale'); this.editor.onScale = (a, b) => { const d = Math.hypot(a.x - b.x, a.z - b.z), inp = h<HTMLInputElement>('input#metry', { type: 'number', min: 1, value: Math.round(d) }); this.dialog('Ile metrów ma ten odcinek?', [h('p', {}, 'Najłatwiej użyć podziałki z mapy albo długości boiska (105 m).'), inp], [['Ustaw skalę', () => { const m = +inp.value; if (m > 0) { const k = m / d; u.w *= k; upd(); this.drawSide(); } }], ['Anuluj', () => {}]]); }; } }, 'Ustaw skalę odcinkiem'),
        this.slider('uw', 'Szerokość', Math.round(u.w), 50, 3000, 10, (v) => `${v} m`, (v) => { u.w = v; upd(); }, true), this.slider('ur', 'Obrót', Math.round(u.rot * 57.2958), -180, 180, 1, (v) => `${v}°`, (v) => { u.rot = v / 57.2958; upd(); }, true), this.slider('ux', 'Na wschód', Math.round(u.x), -700, 700, 5, (v) => `${v} m`, (v) => { u.x = v; upd(); }, true), this.slider('uz', 'Na południe', Math.round(u.z), -700, 700, 5, (v) => `${v} m`, (v) => { u.z = v; upd(); }, true), this.slider('uo', 'Krycie', Math.round(u.op * 100), 10, 100, 5, (v) => `${v}%`, (v) => { u.op = v / 100; upd(); }, true),
        h('button.grozny', { onclick: () => { p.underlay = undefined; void putImage(p.id, null); this.imgs.delete(p.id); this.world.setUnderlay(); this.later(); this.drawSide(); } }, 'Usuń podkład')] : [])];
  }
  private async setImage(f: Blob) { const p = this.project!; try { await this.decode(p.id, f); } catch { this.toast('Tego pliku nie da się otworzyć jako obrazu.'); return; } p.underlay ??= { x: 0, z: 0, w: 800, rot: 0, op: 0.85 }; await putImage(p.id, f); this.save(); this.showUnderlay(); this.drawSide(); }
  private async decode(id: string, f: Blob) { const i = new Image(), url = URL.createObjectURL(f); i.src = url; await i.decode(); this.imgs.set(id, i); }
  private async loadUnderlay() { const p = this.project; if (!p?.underlay) return; if (!this.imgs.has(p.id)) { const b = await getImage(p.id); if (!b) return; try { await this.decode(p.id, b); } catch { return; } } if (this.project === p) this.showUnderlay(); }
  private showUnderlay() { const p = this.project, i = p && this.imgs.get(p.id); this.world.setUnderlay(p?.underlay && i ? { img: i, ...p.underlay } : undefined); }

  // ---- dolny pasek, kamera, etykiety ----
  private drawBar() {
    this.hud.bar.replaceChildren(h('button', { title: 'Ruch / pauza (spacja)', 'aria-label': this.playing ? 'Pauza' : 'Uruchom ruch', onclick: () => { this.playing = !this.playing; this.drawBar(); } }, icon(this.playing ? 'pause' : 'play', 20)),
      ...[1, 2, 4].map((v) => h('button', { class: this.speed === v ? 'wl' : '', onclick: () => { this.speed = v; this.playing = true; this.drawBar(); } }, `${v}×`)),
      h('button', { class: this.heat ? 'wl' : '', title: 'Pokaż korki (H)', onclick: () => { this.heat = !this.heat; this.world.setHeat(this.heat); this.drawBar(); } }, icon('heat', 20), 'Korki'), h('output#teraz'));
    this.live();
  }
  private live() {
    const o = document.getElementById('teraz'), s = this.sim; if (!o || !s || this.test) return;
    const miss = s.unreachable().length;
    o.textContent = !this.net.segs.size ? '' : miss && this.level ? `Bez przejazdu: ${miss} z ${this.level.demand.length} relacji` : `Aut na mapie: ${s.vehs.length}${s.t > 90 ? `, ${nf((s.arrived / s.t) * 3600)} poj./h` : ''}`;
    o.classList.toggle('uwaga', !!miss && !!this.level);
  }
  private drawCam() {
    const w = this.world, c = w.controls, turn = (a: number) => { const d = w.camera.position.clone().sub(c.target), k = Math.cos(a), s = Math.sin(a); w.camera.position.set(c.target.x + d.x * k - d.z * s, w.camera.position.y, c.target.z + d.x * s + d.z * k); }, zoom = (k: number) => w.camera.position.sub(c.target).multiplyScalar(k).add(c.target);
    const top = () => { const d = w.camera.position.clone().sub(c.target), r = d.length(), flat = Math.hypot(d.x, d.z) / r; const a = Math.atan2(d.z, d.x), t = flat < 0.15 ? 0.75 : 0.02; w.camera.position.set(c.target.x + Math.cos(a) * r * t, r * Math.sqrt(1 - t * t), c.target.z + Math.sin(a) * r * t); };
    this.hud.cam.replaceChildren(...([['left', 'Obróć w lewo', () => turn(-0.4)], ['right', 'Obróć w prawo', () => turn(0.4)], ['tilt', 'Z góry / z boku (T)', top], ['plus', 'Przybliż', () => zoom(0.75)], ['minus', 'Oddal', () => zoom(1.33)], ['home', 'Cała działka (F)', () => this.fit()]] as const).map(([i, t, f]) => h('button', { title: t, 'aria-label': t, onclick: () => { f(); this.editor.touch(); } }, icon(i, 20))));
    this.camTop = top;
  }
  private camTop = () => {};
  private drawMarks() {
    if (!this.hud || this.screen !== 'gra') return;
    this.marks = []; const add = (el: HTMLElement, x: number, y: number, z: number) => this.marks.push({ el, x, y, z });
    if (this.level) for (const p of this.level.portals) { const q = this.level.demand.filter((d) => d[0] === p.name).reduce((s, d) => s + d[2], 0); add(h('div.drogowskaz', { class: p.spec.type === 'ekspres' ? 'eks' : '' }, h('b', {}, p.name), h('small', {}, `${nf(q)} poj./h`)), p.x + p.dx * 6, 9, p.z + p.dz * 6); }
    else if (this.project) for (const e of this.ends()) { const q = this.project.inlets[e.id]?.q ?? e.out * 600; add(h('div.drogowskaz.nieb', {}, h('b', {}, e.name), e.out ? h('small', {}, `${nf(q)} poj./h`) : h('small', {}, 'wylot')), e.x, e.h + 7, e.z); }
    const s = this.editor?.sel;
    if (s?.kind === 'node' && !this.locked) { const nb = this.built.nodes.get(s.id); if (nb && nb.kind === 'cross') for (const a of nb.arms) if (a.nIn) add(h('div.kierunek', {}, compass(a.ang)), nb.node.x + a.ux * (a.cut + 14), nb.node.h + 3, nb.node.z + a.uz * (a.cut + 14)); }
    this.hud.marks.replaceChildren(...this.marks.map((m) => m.el)); this.placeMarks();
  }
  /** Numery punktów zaznaczonej drogi, te same co w panelu. */
  private placeNumbers() {
    const box = this.hud?.nums; if (!box) return;
    const l = this.screen === 'gra' ? this.editor.numbers() : [];
    while (box.childElementCount > l.length) box.lastElementChild!.remove();
    while (box.childElementCount < l.length) box.append(h('b.nr', {}, String(box.childElementCount + 1)));
    l.forEach((q, k) => { const el = box.children[k] as HTMLElement, p = this.world.toScreen(q.x, q.h, q.z); el.hidden = !p.ok; el.classList.toggle('hot', this.editor.hot === q.i); el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`; });
  }
  /** Długość wiaduktów na zaznaczonej drodze. */
  private viaductBox(id: number) {
    const c = chainOf(this.net, id), list = c ? viaducts(c) : [];
    return list.flatMap((v, i) => {
      const len = Math.round(v.b - v.a), go = (d: number) => () => this.commit((m) => { const r = resizeViaduct(m, id, i, d, this.limits.plot); if (!r.ok) return r.err; const k = chainOf(m, id), w = k && viaducts(k)[i]; return w && Math.abs(w.b - w.a - (v.b - v.a)) < 1 ? (d < 0 ? 'Krócej się nie da: podjazdy byłyby za strome.' : 'Dłużej się nie da: brakuje miejsca na podjazdy.') : undefined; }), can = v.free[0] || v.free[1];
      return [h('h4', {}, list.length > 1 ? `Wiadukt ${i + 1}` : 'Wiadukt'), this.stepper(`wd${i}`, 'Długość', `${len} m`, can ? go(-10) : null, can ? go(10) : null), i ? null : h('p.opis', {}, 'Możesz też przeciągnąć żółte uchwyty na początku i końcu wiaduktu.')];
    });
  }
  private placeMarks() { for (const m of this.marks) { const p = this.world.toScreen(m.x, m.y, m.z); m.el.style.display = p.ok ? '' : 'none'; if (p.ok) m.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`; } }

  // ---- test ----
  startTest() {
    if (this.test || this.peek) return;
    const d = this.demands(), l = this.level;
    if (!d.length) { this.toast(l ? 'Najpierw połącz wloty drogami.' : 'Narysuj drogę, która ma przynajmniej dwa końce.'); return; }
    const t = new CapacityTest(this.built, d, l ? { warm: WARM, measure: MEASURE, seed: 1, heavy: l.heavy } : { warm: 60, measure: 1500, ramp: true, seed: 1, heavy: this.project!.heavy });
    const un = t.sim.unreachable();
    if (un.length && l) { this.dialog('Nie każdy dojedzie do celu', [h('p', {}, 'Te relacje nie mają przejazdu. Dorysuj połączenie albo sprawdź strzałki na pasach i kierunki łącznic.'), h('ul', {}, un.slice(0, 8).map((u) => h('li', {}, `${l.demand[u.i][0]} → ${l.demand[u.i][1]}`)), un.length > 8 && h('li', {}, `i jeszcze ${un.length - 8}`))], [['Poprawiam', () => {}]]); return; }
    this.save(); this.editor.setTool('select'); this.editor.sel = null; this.panel = null; this.test = t; this.hurry = false; this.world.setHeat(true); document.body.classList.add('testuje');
    this.hud.test.hidden = false; this.drawSide();
    this.hud.test.replaceChildren(h('b#tliczba', {}, '0'), h('span#tfaza', {}, ''), h('i.pasek', {}, h('i#tpasek'), l && h('i.prog', { style: 'left:75%' })), h('div.rzad', {}, h('button', { onclick: () => { this.hurry = true; } }, 'Pokaż wynik od razu'), h('button', { onclick: () => this.stopTest() }, 'Przerwij')));
  }
  private drawTest() {
    const t = this.test!, l = this.level, n = document.getElementById('tliczba'); if (!n) return;
    n.textContent = t.live ? `${nf(t.live)} poj./h` : 'Rozgrzewka';
    document.getElementById('tfaza')!.textContent = l ? (t.live ? `próg ${nf(l.need)}, pomiar ${Math.round(t.progress * 100)}%` : 'auta wypełniają drogi') : `ruch ${Math.round(t.load * 100)}% ustawionego, test ${Math.round(t.progress * 100)}%`;
    const bar = document.getElementById('tpasek')!; bar.style.width = `${l ? Math.min(100, (t.live / l.need) * 75) : t.progress * 100}%`; bar.className = l && t.live >= l.need ? 'dobrze' : '';
  }
  private stopTest() { this.test = undefined; this.hud.test.hidden = true; document.body.classList.remove('testuje'); this.world.setHeat(this.heat); this.resetSim(); this.drawAll(); }
  private finishTest() {
    const t = this.test!, r = t.result!, l = this.level, d = t.sim.demand, cost = this.net.cost(), missed = t.sim.missed; this.stopTest();
    const od = r.byOd.map((v, i) => ({ v, q: l ? l.demand[i][2] : d[i].q, a: l ? l.demand[i][0] : this.endName(d[i].from), b: l ? l.demand[i][1] : this.endName(d[i].to) }));
    if (!l) {
      const p = this.project!, rec = r.vph > p.best; if (rec) p.best = r.vph; this.save(); this.drawTop();
      const top = Math.max(...od.map((o) => o.v), 1);
      this.dialog(rec ? 'Nowy rekord' : 'Wynik testu', [h('p.wynik', {}, `${nf(r.vph)} poj./h`), h('p', {}, rec ? 'Tyle aut na godzinę przejeżdża przez węzeł przy największym ruchu, jaki wytrzymał.' : `Rekord tego projektu to ${nf(p.best)} poj./h.`), h('table', {}, od.sort((a, b) => b.v - a.v).slice(0, 10).map((o) => h('tr', {}, h('td', {}, `${o.a} → ${o.b}`), h('td.slupek', {}, h('i', { style: `width:${(o.v / top) * 100}%` })), h('td', {}, nf(o.v)))))], [['Wracam do projektu', () => {}]]); return;
    }
    const pass = r.vph >= l.need, stars: [boolean, boolean, boolean] = [pass, pass && r.vph >= l.fast, pass && cost <= l.thrift + 1e-6], i = LEVELS.indexOf(l);
    if (pass) { const pr = this.store.progress(), o = pr[l.id]; pr[l.id] = { stars: stars.map((s, k) => s || !!o?.stars[k]) as [boolean, boolean, boolean], best: Math.max(r.vph, o?.best ?? 0), cost: o ? Math.min(o.cost, cost) : cost }; this.store.saveProgress(pr); }
    const weak = od.map((o) => ({ ...o, k: Math.min(1, o.v / o.q) })).filter((o) => o.k < 0.995).sort((a, b) => a.k - b.k).slice(0, 5), mx = Math.max(r.vph, l.need) * 1.12, nx = LEVELS[i + 1];
    const star = (on: boolean, t: string) => { const s = icon('star', 34); if (on) s.classList.add('ma'); return h('li', {}, s, h('span', {}, t)); };
    this.dialog(pass ? 'Poziom zaliczony' : `Zabrakło ${nf(l.need - r.vph)} poj./h`, [h('p.wynik', {}, `${nf(r.vph)} poj./h`), h('div.miara', { class: pass ? 'dobrze' : '' }, h('i', { style: `width:${(r.vph / mx) * 100}%` }), h('b', { style: `left:${(l.need / mx) * 100}%` }, h('span', {}, `próg ${nf(l.need)}`))),
      h('ul.oceny', {}, star(stars[0], `Próg ${nf(l.need)}`), star(stars[1], `Wynik ${nf(l.fast)}`), star(stars[2], `Koszt do ${mln(l.thrift)} mln`)),
      weak.length ? h('h4', {}, 'Najsłabsze relacje') : null, h('table', {}, weak.map((o) => h('tr', {}, h('td', {}, `${o.a} → ${o.b}`), h('td.slupek', {}, h('i', { class: o.k < 0.7 ? 'zle' : '', style: `width:${o.k * 100}%` })), h('td', {}, `${Math.round(o.k * 100)}%`)))),
      missed + r.removed > 3 ? h('p.opis', {}, `${missed + r.removed} aut nie zmieniło pasa na czas albo utknęło. Pomaga dłuższy odcinek przed zjazdem.`) : null],
      pass ? [[nx ? `Dalej: ${nx.name}` : 'Wszystkie poziomy', () => (nx ? this.play(nx) : this.levels())], ['Popraw wynik', () => {}], ['Zobacz wzorzec', () => this.showSolution()]] : [['Poprawiam', () => { this.heat = true; this.world.setHeat(true); this.drawBar(); }], ['Zacznij od nowa', () => this.restart()]]);
  }
  private endName(id: number) { return this.ends().find((e) => e.id === id)?.name ?? '?'; }
  private restart() { const s = JSON.stringify(this.net.toJSON()); this.undoS.push(s); this.net = startNet(this.level!); this.editor.sel = null; this.refresh(); this.later(); this.drawAll(); }
  private showSolution() {
    this.save(); this.mine = JSON.stringify(this.net.toJSON()); this.peek = true; this.net = solved(this.level!); this.refresh(); this.drawAll();
    this.hud.banner.replaceChildren(h('span', {}, `Wzorzec: ${mln(this.net.cost())} mln zł. Twój projekt czeka bez zmian.`), h('button', { onclick: () => { this.peek = false; this.net = new Network(JSON.parse(this.mine!)); this.hud.banner.replaceChildren(); this.refresh(); this.drawAll(); } }, 'Wróć do mojego'));
  }

  // ---- okna ----
  private brief() {
    const l = this.level!, p = l.plot; this.store.setFlag(`widziany:${l.id}`);
    this.dialog(l.name, [h('p.wstep', {}, l.brief), h('dl.warunki', {}, h('div', {}, h('dt', {}, 'Próg'), h('dd', {}, `${nf(l.need)} poj./h`)), h('div', {}, h('dt', {}, 'Budżet'), h('dd', {}, `${mln(l.budget)} mln zł`)), h('div', {}, h('dt', {}, 'Działka'), h('dd', {}, `${p.x1 - p.x0} × ${p.z1 - p.z0} m`))), h('h4', {}, 'Podpowiedzi'), h('ul', {}, l.tips.map((t) => h('li', {}, t))), h('p.opis', {}, 'Prawy przycisk obraca widok, kółko przybliża, przeciąganie pustego miejsca przesuwa.')], [['Buduję', () => { if (this.net.segs.size === this.level!.portals.length) this.editor.setTool('road'); }], ...(this.net.segs.size > l.portals.length ? [['Zacznij od nowa', () => this.restart()] as [string, () => void]] : [])]);
  }
  private dialog(title: string, body: (Node | null | false)[], actions: [string, () => void, string?][]) {
    const d = h<HTMLDialogElement>('dialog', { 'aria-label': title }, h('h2', { tabindex: -1, autofocus: true }, title), body, h('div.rzad', {}, actions.map(([t, f, c], i) => h('button', { class: c ?? (i ? '' : 'glowny'), onclick: () => { d.close(); f(); } }, t))));
    d.addEventListener('close', () => d.remove()); this.ui.append(d); d.showModal();
  }
  private exportDialog() {
    this.save(); const txt = JSON.stringify(this.project), ta = h<HTMLTextAreaElement>('textarea#kod', { readonly: true, rows: 5 }, txt);
    this.dialog('Eksport projektu', [h('p', {}, 'Zapisz plik albo skopiuj kod. Oba otworzysz później przyciskiem „Wczytaj z pliku”.'), ta, h('div.rzad', {}, h('a.przycisk', { href: URL.createObjectURL(new Blob([txt], { type: 'application/json' })), download: `${this.project!.name}.traffix.json` }, 'Zapisz plik'), h('button', { onclick: async (e: Event) => { const b = e.target as HTMLElement; try { await navigator.clipboard.writeText(txt); b.textContent = 'Skopiowano'; } catch { ta.select(); b.textContent = 'Zaznaczone, naciśnij Ctrl+C'; } } }, 'Skopiuj kod'))], [['Gotowe', () => {}]]);
  }
  private importDialog() {
    const ta = h<HTMLTextAreaElement>('textarea#kod', { rows: 5, placeholder: 'Wklej tutaj skopiowany kod projektu' });
    const go = (txt: string) => { try { const v: unknown = JSON.parse(txt); const p = isProject(v) ? { ...v, id: this.fresh('').id, underlay: undefined } : isNet(v) ? { ...this.fresh('Wczytany węzeł'), net: v } : null; if (!p) throw 0; build(new Network(p.net)); this.store.saveProject(p); this.open(p); } catch { this.toast('To nie jest projekt Traffix.'); } };
    this.dialog('Wczytaj projekt', [h('label.plik', {}, h('input#wczytaj', { type: 'file', accept: '.json,application/json', onchange: async (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { ta.value = await f.text(); } } }), h('span', {}, 'Wybierz plik')), ta], [['Wczytaj', () => go(ta.value)], ['Anuluj', () => {}]]);
  }
  toast(m: string) { this.toastEl.textContent = m; this.toastEl.classList.add('widac'); clearTimeout(this.toastT); this.toastT = window.setTimeout(() => this.toastEl.classList.remove('widac'), 3800); }

  private key(e: KeyboardEvent) {
    const t = e.target as HTMLElement; if (this.screen !== 'gra' || document.querySelector('dialog[open]') || (/INPUT|TEXTAREA|SELECT/.test(t.tagName) && (t as HTMLInputElement).type !== 'range' && (t as HTMLInputElement).type !== 'checkbox')) return;
    const k = e.key.toLowerCase(), ed = this.editor, ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; } if (ctrl && k === 'y') { e.preventDefault(); this.redo(); return; } if (ctrl) return;
    if (k === ' ') { if (t.tagName !== 'BUTTON') { e.preventDefault(); this.playing = !this.playing; this.drawBar(); } return; }
    if (k === 'h') { this.heat = !this.heat; this.world.setHeat(this.heat); this.drawBar(); return; } if (k === 'f') { this.fit(); ed.touch(); return; } if (k === 't') { this.camTop(); ed.touch(); return; }
    if (this.locked) return;
    const tool = ({ 1: 'select', 2: 'road', 3: 'ring', 4: 'junction', 5: 'props', 6: 'sign', 7: 'bulldoze' } as Record<string, Tool>)[k];
    if (tool && (tool === 'select' || tool === 'road' || tool === 'props' || tool === 'sign' || tool === 'bulldoze' || this.has(tool as ToolId))) { this.panel = null; ed.setTool(tool); return; }
    if (k === 'escape') { this.panel = null; ed.cancel(); } else if (k === 'enter' && t.tagName !== 'BUTTON') ed.finish(); else if (k === 'e' || k === 'pageup') ed.setHeight(ed.height + 0.5); else if (k === 'q' || k === 'pagedown') ed.setHeight(ed.height - 0.5);
    else if (k === '[') ed.setRadius(ed.radius - 5); else if (k === ']') ed.setRadius(ed.radius + 5); else if (k === 'r') { ed.propRot = (ed.propRot + Math.PI / 12) % (2 * Math.PI); this.drawSide(); }
    else if (k === 'backspace' && ed.pts.length) { e.preventDefault(); ed.back(); } else if ((k === 'delete' || k === 'backspace') && ed.sel) ed.remove(ed.sel);
  }
}
const name = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(65 + Math.floor(i / 26) - 1)}${String.fromCharCode(65 + (i % 26))}`);
