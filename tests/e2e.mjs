// Sprawdza zbudowaną grę prawdziwą myszą: npm run build && node tests/e2e.mjs [poziom|edytor|ograniczenia|znaki|pliki|pasy|wiadukt]
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.env.OUT ?? 'e2e-zrzuty', only = process.argv.slice(2); mkdirSync(OUT, { recursive: true });
const url = process.env.URL ?? pathToFileURL(resolve('dist/index.html')).href;
let bad = 0;

async function session(browser, name, fn) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 680 } }), p = await ctx.newPage(), errs = []; p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  p.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) errs.push(`żądanie sieciowe ${r.url()}`); });
  const T = {
    p, ok: (c, m) => { if (!c) bad++; console.log(`${c ? 'ok ' : 'BŁĄD'} ${name}: ${m}`); },
    ev: (f, a) => p.evaluate(f, a), shot: (n) => p.screenshot({ path: `${OUT}/${name}-${n}.png` }),
    at: (x, z, y = 0) => p.evaluate(([a, b, c]) => { const s = globalThis.traffix.world.toScreen(a, b, c); return [s.x, s.y]; }, [x, y, z]),
    async move(x, z, y) { const q = await T.at(x, z, y); await p.mouse.move(...q); await p.waitForTimeout(90); return q; },
    async click(x, z, y) { const q = await T.move(x, z, y); await p.mouse.click(...q); await p.waitForTimeout(90); },
    async drag(a, b) { await T.move(...a); await p.mouse.down(); const q = await T.at(...b); await p.mouse.move(q[0] - 5, q[1], { steps: 3 }); await p.waitForTimeout(80); await p.mouse.move(...q); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(90); },
    // rysowanie programowe w kontenerze jest wolne, a cienie nie wpływają na sprawdzane zachowania
    fast: () => p.evaluate(() => { globalThis.traffix.world.renderer.shadowMap.enabled = false; }),
    toast: () => p.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('widac') ? t.textContent : ''; }),
    n: () => p.evaluate(() => { const t = globalThis.traffix; return { segs: t.net.segs.size, nodes: t.net.nodes.size, cost: t.net.cost(), sel: t.editor.sel, tool: t.editor.tool }; }),
  };
  await p.goto(url, { timeout: 40000 }); await p.waitForSelector('#menu', { timeout: 30000 }); await T.fast();
  try { await fn(T); } catch (e) { bad++; console.log(`BŁĄD ${name}: ${e.message.split('\n')[0]}`); await T.shot('blad'); }
  T.ok(!errs.length, `bez błędów w konsoli i bez sieci ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
const free = async ({ p }) => { await p.click('.tablica.niebieska'); await p.click('.glowny'); await p.click('text=Zacznij od pustej działki'); await p.waitForTimeout(200); };

const browser = await chromium.launch();
await Promise.all([
  session(browser, 'poziom', async (t) => {
    const { p } = t;
    await p.click('.tablica.biala'); await p.click('dialog .glowny'); await p.waitForTimeout(200);
    await p.click('#testuj'); t.ok((await p.textContent('dialog')).includes('Centrum → Dworzec'), 'test bez dróg wskazuje brakujące relacje'); await p.click('dialog button');
    await p.keyboard.press('2');
    await t.click(-76, 0); await t.click(76, 0); await t.click(0, 66); await t.click(0, 0); const n = await t.n(); t.ok(n.segs === 6, `trójnik narysowany (${n.segs} odcinków)`);
    await p.click('#testuj'); await p.click('#test button'); await p.waitForSelector('dialog', { timeout: 30000 }); t.ok((await p.textContent('dialog h2')) === 'Poziom zaliczony', 'próg osiągnięty'); await t.shot('wynik');
    await p.click('dialog .glowny'); await p.waitForTimeout(200); t.ok((await p.textContent('.szyld b')) === 'Droga z pierwszeństwem', 'przejście do poziomu 2');
    await p.click('dialog button'); await p.reload({ timeout: 40000 }); await p.waitForSelector('#menu'); await t.fast(); await p.click('.tablica.zielona');
    t.ok((await p.locator('.trasa button:not([disabled])').count()) === 2, 'po odświeżeniu odblokowane dwa poziomy'); await p.click('.trasa button >> nth=0'); await p.waitForTimeout(200); t.ok((await t.n()).segs === 6, 'układ dróg zapisany');
  }),
  session(browser, 'pasy', async (t) => {
    const { p } = t; await free(t); const ramp = (k) => t.ev((k) => { const r = [...traffix.net.segs.values()].filter((s) => s.type === 'lacznica').pop(); return r && r[k]; }, k);
    await t.ev(() => { const g = traffix; g.commit((n) => { n.addRoad([{ x: -450, z: 0, h: 0 }, { x: 450, z: 0, h: 0 }], { type: 'ekspres', f: 2, r: 2 }, g.limits.plot); }); g.world.controls.target.set(0, 0, 60); g.world.camera.position.set(0, 300, 200); g.editor.spec = { type: 'lacznica', f: 1, r: 0 }; g.editor.setTool('road'); });
    await p.waitForTimeout(300); t.ok(await p.isChecked('#autopas'), 'dodawanie pasów włączone od początku');
    await t.click(-60, 90); await t.click(-40, 28); await t.click(30, 0); t.ok((await ramp('auxB')) === 220, 'nowy wjazd dostaje pas włączania'); await t.shot('wjazd');
    const id = await ramp('id'), c = (await t.n()).cost; await p.keyboard.press('1'); await t.ev((id) => traffix.editor.select({ kind: 'seg', id }), id);
    const set = (v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change')); }, [`pas${id}1`, v]);
    t.ok((await p.textContent('#side')).includes('Pas włączania'), 'suwak w panelu łącznicy'); await set(320); t.ok((await ramp('auxB')) === 320 && (await t.n()).cost > c, 'dłuższy pas kosztuje więcej');
    await set(0); t.ok((await ramp('auxB')) === undefined && (await t.n()).cost < c, 'pas można usunąć'); await p.keyboard.press('Control+z'); t.ok((await ramp('auxB')) === 320, 'cofnięcie przywraca pas');
    await t.ev(() => { const g = traffix, m = [...g.net.segs.values()].find((s) => s.type === 'ekspres' && g.net.nodes.get(s.b).x > 400); g.editor.select({ kind: 'seg', id: m.id }); }); t.ok((await p.textContent('#side')).includes('Droga ekspresowa'), 'droga z pasem ma zwykły panel'); await t.shot('droga');
    // droga główna bez bariery: łącznica od razu tylko z prądem, a strzałki da się zmienić
    await t.ev(() => { const g = traffix; g.commit((n) => { for (const s of [...n.segs.values()]) n.remove(s.id); n.addRoad([{ x: -450, z: 0, h: 0 }, { x: 450, z: 0, h: 0 }], { type: 'lacznica', f: 2, r: 2 }, g.limits.plot); }); g.editor.spec = { type: 'lacznica', f: 1, r: 0 }; g.editor.setTool('road'); });
    await t.click(-60, 90); await t.click(-40, 28); await t.click(30, 0); t.ok((await ramp('auxB')) === 140, 'pas włączania także przy wolniejszej drodze');
    const id2 = await ramp('id'), outs = () => t.ev((id) => new Set([...traffix.built.dirs.get(id * 2).lanes].flatMap((l) => l.conns.map((c) => c.to.dir.key))).size, id2); await p.keyboard.press('1'); await t.ev((id) => traffix.editor.select({ kind: 'seg', id }), id2);
    t.ok((await outs()) === 1 && (await p.locator('.rzadpasow button.auto').count()) === 1, 'nowa łącznica od razu tylko z prądem'); await p.click('#stf01'); t.ok((await outs()) === 2, 'skręt przez ruch można dodać strzałką'); await p.click('text=Strzałki automatyczne'); t.ok((await outs()) === 1, 'powrót do ustawień automatycznych'); await t.shot('strzalki');
    await p.evaluate((id) => { const e = document.getElementById(id); e.value = 0; e.dispatchEvent(new Event('change')); }, `pas${id2}1`); await p.click(`#dodajpas${id2}1`); t.ok((await ramp('auxB')) === 140, 'przycisk dodaje pas włączania');
  }),
  session(browser, 'wiadukt', async (t) => {
    const { p } = t; await free(t);
    await t.ev(() => { const g = traffix; g.commit((n) => { n.addRoad([{ x: -250, z: 0, h: 0 }, { x: -90, z: 0, h: 0 }, { x: 0, z: 0, h: 6 }, { x: 90, z: 0, h: 0 }, { x: 250, z: 0, h: 0 }], { type: 'krajowa', f: 2, r: 2 }, g.limits.plot); n.addRoad([{ x: 60, z: 120, h: 0 }, { x: 60, z: 50, h: 0 }], { type: 'ulica', f: 1, r: 1 }, g.limits.plot); }); g.world.controls.target.set(40, 0, 20); g.world.camera.position.set(40, 420, 200); });
    await p.waitForTimeout(300); await p.keyboard.press('1'); await t.click(-20, 0, 5.7);
    const len = async () => parseInt(await p.textContent('.licznik:has(#wd0p) b')), bends = () => t.ev(() => [...traffix.net.segs.values()][0].bends); const l0 = await len(); t.ok(l0 > 80, `panel pokazuje długość wiaduktu (${l0} m)`);
    t.ok((await p.locator('#nums .nr').allTextContents()).join() === '1,2,3' && (await p.locator('.luk .nr').allTextContents()).join() === '1,2,3', 'te same numery punktów na mapie i w panelu');
    await t.move(90, 0); t.ok((await p.locator('.luk.hot .nr').textContent()) === '3', 'wskazanie punktu na mapie podświetla go w panelu'); await p.hover('.luk >> nth=0'); await p.waitForTimeout(150); t.ok((await p.locator('#nums .nr.hot').textContent()) === '1' && (await p.locator('.luk.hot .nr').allTextContents()).join() === '1', 'wskazanie punktu w panelu podświetla go na mapie'); await t.shot('numery');
    await t.drag([-49, 0, 2.6], [-119, 4, 2.6]); const l1 = await len(); t.ok(Math.abs(l1 - l0 - 70) < 5, `przeciągnięcie początku wydłuża wiadukt (${l1} m)`); await t.shot('dluzszy');
    await p.keyboard.press('Control+z'); t.ok((await len()) === l0, 'cofnięcie przywraca długość'); await p.click('#wd0p'); t.ok((await len()) === l0 + 10, 'długość w panelu');
    await t.drag([95, 0], [130, 3]); const b = await bends(); t.ok(b.every((q) => Math.abs(q.z) < 0.01) && b[b.length - 1].x > 120, 'przesuwany punkt trzyma się prostej');
    await p.mouse.click(...(await t.at(60, 85))); await p.waitForTimeout(150); await t.drag([60, 50], [180, 1]); t.ok(await t.ev(() => traffix.net.segs.size === 3 && [...traffix.net.nodes.keys()].some((k) => traffix.net.arms(k).length === 3)), 'wolny koniec podłączony do drogi'); await t.shot('polaczone');
  }),
  session(browser, 'edytor', async (t) => {
    const { p } = t; await free(t);
    await t.click(-110, 0); await t.click(60, 0); await p.keyboard.press('Enter'); await t.click(-20, -70); await t.click(-20, 60); await p.keyboard.press('Enter');
    t.ok((await t.n()).segs === 4, 'przecięcie dróg tworzy skrzyżowanie'); await t.shot('krzyz');
    await p.keyboard.press('4'); await t.click(-20, 0); t.ok((await t.n()).sel?.kind === 'node', 'skrzyżowanie zaznaczone'); await p.click('text=Światła >> nth=0'); await p.waitForSelector('.faza'); t.ok(await t.ev(() => [...traffix.net.nodes.values()].some((n) => n.signals)), 'światła postawione');
    const g0 = await p.locator('.fazaBox >> nth=0 >> .zielony').count(); await p.evaluate(() => document.querySelector('.fazaBox .ruch:not(.zielony)').dispatchEvent(new MouseEvent('click'))); t.ok((await p.locator('.fazaBox >> nth=0 >> .zielony').count()) === g0 + 1, 'kliknięcie w strzałkę daje zielone'); await t.shot('swiatla');
    await p.keyboard.press('1'); await t.click(-75, 0); t.ok((await t.n()).sel?.kind === 'seg', 'droga zaznaczona'); await p.click('#sfp'); await p.click('#sfp'); t.ok(await t.ev(() => traffix.net.segs.get(traffix.editor.sel.id).f.length === 3), 'trzy pasy');
    await p.click('#stf12'); t.ok(await t.ev(() => traffix.net.segs.get(traffix.editor.sel.id).f.some((m) => m)), 'strzałki na pasie zmienione'); await t.shot('pasy');
    const q = await t.at(-75, 0); await p.mouse.dblclick(...q); await p.waitForTimeout(150); t.ok(await t.ev(() => traffix.net.segs.get(traffix.editor.sel.id)?.bends.length === 1), 'dwuklik dodaje łuk');
    await t.drag([-75, 0], [-75, 30]); t.ok(await t.ev(() => Math.abs(traffix.net.segs.get(traffix.editor.sel.id).bends[0].z - 30) < 3), 'przeciągnięcie zmienia łuk'); await t.shot('luk');
    await p.keyboard.press('3'); await t.click(-20, 0); t.ok(await t.ev(() => traffix.net.rings.size === 1), 'skrzyżowanie zamienione w rondo'); await t.shot('rondo');
    await p.keyboard.press('7'); await t.click(40, 0); const c = await t.n(); await p.keyboard.press('Control+z'); t.ok((await t.n()).segs > c.segs, 'cofnięcie usunięcia');
    for (let i = 0; i < 12; i++) await p.keyboard.press('Control+z'); t.ok((await t.n()).segs === 0, 'cofnięcie do pustej działki'); for (let i = 0; i < 12; i++) await p.keyboard.press('Control+y'); t.ok((await t.n()).segs === c.segs, 'ponowienie wszystkiego');
  }),
  session(browser, 'ograniczenia', async (t) => {
    const { p } = t; await p.click('.tablica.biala'); await p.click('dialog .glowny'); await p.waitForTimeout(200);
    await t.ev(() => { traffix.limits.budget = 2; }); // mały budżet, żeby wystarczyła krótka droga
    await t.click(-76, 0); await t.click(-60, -25); await t.click(50, -25); await t.click(50, 35); await t.move(-10, 20); t.ok((await p.textContent('#tip')).startsWith('Brakuje'), 'podgląd ostrzega o budżecie'); await t.shot('budzet'); await t.click(-10, 20); await p.keyboard.press('Enter');
    t.ok((await t.toast()).includes('Budżet'), 'droga ponad budżet odrzucona'); t.ok((await t.n()).segs === 3, 'sieć bez zmian po odrzuceniu');
    await p.keyboard.press('Escape'); const h = await t.ev(() => { const b = [...traffix.net.props.values()].find((q) => q.locked && q.kind.startsWith('dom')); return b && [b.x, b.z]; });
    if (h) { await p.keyboard.press('2'); await t.click(h[0] - 25, h[1] + 3); await t.click(h[0] + 14, h[1] + 3); await p.keyboard.press('Enter'); t.ok((await t.toast()).includes('Na trasie stoi'), 'budynku nie da się przejechać'); } await p.keyboard.press('Escape');
    await p.keyboard.press('Escape'); await p.keyboard.press('7'); await t.click(-86, 0); t.ok((await t.toast()).includes('nie można'), 'stałego wlotu nie można usunąć');
  }),
  session(browser, 'znaki', async (t) => {
    const { p } = t; await free(t);
    await t.click(-110, 0); await t.click(60, 0); await p.keyboard.press('Enter'); await t.click(-20, -70); await t.click(-20, 60); await p.keyboard.press('Enter');
    await p.keyboard.press('3'); await p.click('text=Turbinowe'); await t.click(-20, 0); t.ok(await t.ev(() => [...traffix.net.rings.values()][0]?.turbo), 'rondo turbinowe z panelu'); await t.shot('turbina');
    await p.keyboard.press('6'); await p.click('.obiekty >> text=Zjazd'); await t.click(-90, 3); t.ok(await t.ev(() => traffix.net.props.size === 1), 'znak postawiony nad drogą');
    await p.keyboard.press('1'); await t.ev(() => traffix.editor.select({ kind: 'prop', id: [...traffix.net.props.keys()][0] }));
    await p.fill('#znaktekst', '{S7} Kielce'); await p.click('text=Bramownica'); await p.click('[aria-label="Tło: niebieski"]');
    t.ok(await t.ev(() => { const s = [...traffix.net.props.values()][0].sign; return s.mount === 'bramownica' && s.boards[0].text === '{S7} Kielce' && s.boards[0].bg === '#0a4f9e'; }), 'treść, kolor i konstrukcja zmienione'); await t.shot('projekt');
    await p.click('#side h3'); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Control+z'); t.ok(await t.ev(() => [...traffix.net.props.values()][0].sign.mount === 'wysiegnik'), 'cała edycja znaku cofa się jednym krokiem');
  }),
  session(browser, 'pliki', async (t) => {
    const { p } = t; await p.click('.tablica.niebieska'); await p.click('.glowny'); await p.click('text=Węzeł karo'); await p.waitForTimeout(300); const a = await t.n(); await p.click('text=Eksport do pliku'); const code = await p.inputValue('#kod'); await p.click('dialog > .rzad:last-child button'); await p.click('#top .wroc');
    await p.click('text=Wczytaj z pliku'); await p.fill('#kod', '{"zly":1}'); await p.click('dialog .glowny'); t.ok((await t.toast()).includes('nie jest projekt'), 'zły plik odrzucony');
    await p.click('text=Wczytaj z pliku'); await p.fill('#kod', code); await p.click('dialog .glowny'); await p.waitForTimeout(300); t.ok((await t.n()).segs === a.segs, 'eksport i import zachowują węzeł');
    writeFileSync(`${OUT}/mapa.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#eee"/><path d="M0 300H800M400 0V600" stroke="#c33" stroke-width="40"/></svg>');
    await p.click('text=Podkład'); await p.setInputFiles('#obraz', `${OUT}/mapa.svg`); await p.waitForSelector('#uw'); await p.waitForTimeout(300); await t.shot('podklad');
    await p.click('text=Ustaw skalę odcinkiem'); await t.click(-100, 60); await t.click(0, 60); await p.fill('#metry', '200'); await p.click('dialog .glowny'); t.ok(await t.ev(() => Math.abs(traffix.project.underlay.w - 1600) < 60), 'skala podkładu z odcinka');
    await p.click('#testuj'); await p.click('#test button'); await p.waitForSelector('dialog', { timeout: 60000 }); t.ok(await t.ev(() => traffix.project.best > 3000), `rekord zapisany: ${await p.textContent('.wynik')}`); await t.shot('rekord');
  }),
]);
await browser.close();
if (bad) { console.log(`Nieudane: ${bad}`); process.exit(1); }
