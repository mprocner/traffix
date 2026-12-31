import type { Network } from '../core/network';
import { L, R, S, type RoadSpec } from '../core/types';
import { arrows, lights, nodeAt, ok, P, road, sign, spec } from './start';
import type { Level, Portal, ToolId } from './types';

const ul = spec('ulica', 1, 1), ul2 = spec('ulica', 2, 2), al = spec('aleja', 2, 2), kr = spec('krajowa', 1, 1), kr2 = spec('krajowa', 2, 2), ex = spec('ekspres', 2, 2), r1 = spec('lacznica', 1), r2 = spec('lacznica', 2);
const side = (s: 'W' | 'E' | 'N' | 'S', pl: { x0: number; z0: number; x1: number; z1: number }, at: number, name: string, sp: RoadSpec): Portal =>
  s === 'W' ? { name, x: pl.x0, z: at, dx: 1, dz: 0, spec: sp } : s === 'E' ? { name, x: pl.x1, z: at, dx: -1, dz: 0, spec: sp } : s === 'N' ? { name, x: at, z: pl.z0, dx: 0, dz: 1, spec: sp } : { name, x: at, z: pl.z1, dx: 0, dz: -1, spec: sp };
const box = (w: number, h: number) => ({ x0: -w / 2, z0: -h / 2, x1: w / 2, z1: h / 2 });
const BASE: ToolId[] = ['select', 'road', 'bulldoze', 'props'];
const T2: ToolId[] = [...BASE, 'junction', 'signs'], T3: ToolId[] = [...T2, 'ring'], T4: ToolId[] = [...T3, 'signals', 'lanes'], T6: ToolId[] = [...T4, 'turbo'], T8: ToolId[] = [...T6, 'height'];
const town = (w: number, h: number): Level['props'] => [
  ['kamienica', -w * 0.36, -h * 0.36, 0], ['kamienica', -w * 0.36 + 24, -h * 0.36, 0], ['dom', w * 0.34, -h * 0.34, 0.2], ['dom', w * 0.34, h * 0.36, 0], ['dom', w * 0.22, h * 0.38, 0], ['blok5', -w * 0.33, h * 0.38, 0],
  ['drzewo1', -w * 0.2, -h * 0.4], ['drzewo2', w * 0.2, -h * 0.4], ['drzewo1', w * 0.42, -h * 0.2], ['brzoza', -w * 0.44, h * 0.2], ['drzewo2', w * 0.44, h * 0.22], ['brzoza', -w * 0.18, h * 0.42],
];

const p1 = box(200, 180), p2 = box(220, 220), p3 = box(260, 260), p5 = box(320, 300), p7 = box(460, 280), p8 = box(500, 380), p9 = box(720, 420), p10 = box(800, 560), p11 = box(900, 900), p12 = { x0: -560, z0: -420, x1: 560, z1: 420 };

/** Rozwiązanie zwykłego czteroramiennego skrzyżowania z poszerzonymi wlotami. */
export function bigCross(n: Network, at: (s: string) => { x: number; z: number }, wide: RoadSpec, names: string[], masks: number[]) {
  const c = { x: 0, z: 0 };
  for (const k of names) { const a = at(k); road(n, wide, P(a.x, a.z), P(c.x, c.z)); }
  const q = nodeAt(n, 0, 0);
  for (const k of names) { const a = at(k), l = Math.hypot(a.x, a.z); arrows(n, q.id, a.x / l, a.z / l, masks); }
  return q;
}

export const LEVELS: Level[] = [
  {
    id: 'trojnik', name: 'Trójnik', brief: 'Osiedle Leśne dostało nową ulicę. Połącz trzy wloty tak, żeby każdy mógł dojechać do każdego.',
    tips: ['Kliknij koniec jednej drogi, potem koniec drugiej.', 'Trzecią drogę dociągnij do środka tej, którą już masz. Skrzyżowanie powstanie samo.'],
    plot: p1, budget: 3.2, need: 900, fast: 1000, thrift: 2.5, heavy: 0.03,
    portals: [side('W', p1, 0, 'Centrum', ul), side('E', p1, 0, 'Dworzec', ul), side('S', p1, 0, 'Osiedle', ul)],
    demand: [['Centrum', 'Dworzec', 300], ['Dworzec', 'Centrum', 300], ['Centrum', 'Osiedle', 120], ['Osiedle', 'Centrum', 110], ['Dworzec', 'Osiedle', 90], ['Osiedle', 'Dworzec', 90]],
    roads: ['ulica'], tools: BASE, maxH: 0, maxLanes: 1, unlocks: 'Rysowanie dróg', props: town(200, 180),
    solve: (n, at) => { road(n, ul, P(at('Centrum').x, 0), P(at('Dworzec').x, 0)); road(n, ul, P(0, at('Osiedle').z), P(0, 0)); },
  },
  {
    id: 'krzyzowka', name: 'Droga z pierwszeństwem', brief: 'Ruch z zachodu na wschód jest dużo większy niż poprzeczny. Wskaż, kto ma pierwszeństwo.',
    tips: ['Narzędzie „Skrzyżowania” otwiera ustawienia znaków dla każdego wlotu.', 'Droga z pierwszeństwem płynie bez zatrzymania. Boczna czeka na lukę.'],
    plot: p2, budget: 4.6, need: 2100, fast: 2180, thrift: 3.9, heavy: 0.05,
    portals: [side('W', p2, 0, 'Centrum', ul), side('E', p2, 0, 'Fabryka', ul), side('N', p2, 0, 'Szkoła', ul), side('S', p2, 0, 'Park', ul)],
    demand: [['Centrum', 'Fabryka', 1050], ['Fabryka', 'Centrum', 950], ['Szkoła', 'Park', 40], ['Park', 'Szkoła', 40], ['Centrum', 'Park', 40], ['Fabryka', 'Szkoła', 40], ['Szkoła', 'Centrum', 50], ['Park', 'Fabryka', 50]],
    roads: ['ulica'], tools: T2, maxH: 0, maxLanes: 1, unlocks: 'Znaki: STOP, ustąp, pierwszeństwo', props: town(220, 220),
    solve: (n, at) => {
      road(n, ul, P(at('Centrum').x, 0), P(at('Fabryka').x, 0)); road(n, ul, P(0, at('Szkoła').z), P(0, at('Park').z));
      const q = nodeAt(n, 0, 0).id; sign(n, q, -1, 0, 'prio'); sign(n, q, 1, 0, 'prio'); sign(n, q, 0, -1, 'yield'); sign(n, q, 0, 1, 'yield');
    },
  },
  {
    id: 'rondo', name: 'Pierwsze rondo', brief: 'Wszystkie kierunki są tu równie ruchliwe, a prawie co drugi kierowca skręca w lewo. Zwykła krzyżówka się zatka.',
    tips: ['Postaw rondo na przecięciu dróg. Połączy się z nimi samo.', 'Większy promień daje więcej miejsca między wlotami, ale kosztuje.'],
    plot: p3, budget: 6.5, need: 1880, fast: 1970, thrift: 5.3, heavy: 0.04,
    portals: [side('W', p3, 0, 'Rynek', ul), side('E', p3, 0, 'Szpital', ul), side('N', p3, 0, 'Stadion', ul), side('S', p3, 0, 'Targ', ul)],
    demand: [['Rynek', 'Szpital', 180], ['Rynek', 'Stadion', 240], ['Rynek', 'Targ', 110], ['Szpital', 'Rynek', 180], ['Szpital', 'Targ', 240], ['Szpital', 'Stadion', 110], ['Stadion', 'Targ', 180], ['Stadion', 'Szpital', 240], ['Stadion', 'Rynek', 110], ['Targ', 'Stadion', 180], ['Targ', 'Rynek', 240], ['Targ', 'Szpital', 110]],
    roads: ['ulica'], tools: T3, maxH: 0, maxLanes: 1, unlocks: 'Rondo', props: town(260, 260),
    solve: (n, at) => { road(n, ul, P(at('Rynek').x, 0), P(at('Szpital').x, 0)); road(n, ul, P(0, at('Stadion').z), P(0, at('Targ').z)); ok(n.addRoundabout(0, 0, 0, 17, 1)); },
  },
  {
    id: 'swiatla', name: 'Zielone światło', brief: 'Dwie ruchliwe ulice i autobusy. Potrzebne są światła i osobne pasy do skrętu.',
    tips: ['Poszerz wloty: narysuj odcinek z większą liczbą pasów przed skrzyżowaniem.', 'Kliknij skrzyżowanie i włącz światła. Fazy i czasy możesz zmieniać.', 'Kliknij drogę, żeby ustawić strzałki na każdym pasie.'],
    plot: p3, budget: 12.5, need: 3600, fast: 3750, thrift: 10.5, heavy: 0.07,
    portals: [side('W', p3, 0, 'Rynek', ul2), side('E', p3, 0, 'Dworzec', ul2), side('N', p3, 0, 'Uczelnia', ul2), side('S', p3, 0, 'Osiedle', ul2)],
    demand: [['Rynek', 'Dworzec', 780], ['Dworzec', 'Rynek', 730], ['Uczelnia', 'Osiedle', 600], ['Osiedle', 'Uczelnia', 600], ['Rynek', 'Uczelnia', 150], ['Dworzec', 'Osiedle', 150], ['Uczelnia', 'Dworzec', 140], ['Osiedle', 'Rynek', 140], ['Rynek', 'Osiedle', 150], ['Dworzec', 'Uczelnia', 150], ['Uczelnia', 'Rynek', 140], ['Osiedle', 'Dworzec', 140]],
    roads: ['ulica'], tools: T4, maxH: 0, maxLanes: 3, unlocks: 'Światła, wiele pasów, strzałki', props: town(260, 260),
    solve: (n, at) => { const q = bigCross(n, at, spec('ulica', 3, 2), ['Rynek', 'Dworzec', 'Uczelnia', 'Osiedle'], [L, S, S | R]); lights(n, q.id); },
  },
  {
    id: 'aleje', name: 'Skrzyżowanie alei', brief: 'Dwie aleje, tysiące aut. Z jednej strony stoją kamienice, więc miejsca jest mniej, niż się wydaje.',
    tips: ['Aleja ma pas zieleni i wyższą prędkość.', 'Dłuższe zielone dla kierunku z większym ruchem.', 'Dwa pasy do lewoskrętu potrafią skrócić fazę o połowę.'],
    plot: p5, budget: 24, need: 4700, fast: 5200, thrift: 20, heavy: 0.06,
    portals: [side('W', p5, 0, 'Śródmieście', al), side('E', p5, 0, 'Lotnisko', al), side('N', p5, 0, 'Kampus', al), side('S', p5, 0, 'Stocznia', al)],
    demand: [['Śródmieście', 'Lotnisko', 1150], ['Lotnisko', 'Śródmieście', 1090], ['Kampus', 'Stocznia', 670], ['Stocznia', 'Kampus', 670], ['Śródmieście', 'Kampus', 320], ['Lotnisko', 'Stocznia', 320], ['Kampus', 'Lotnisko', 250], ['Stocznia', 'Śródmieście', 250], ['Śródmieście', 'Stocznia', 220], ['Lotnisko', 'Kampus', 220], ['Kampus', 'Śródmieście', 200], ['Stocznia', 'Lotnisko', 200]],
    roads: ['ulica', 'aleja'], tools: T4, maxH: 0, maxLanes: 5, unlocks: 'Aleja, do 5 pasów', props: town(320, 300),
    solve: (n, at) => { const q = bigCross(n, at, spec('aleja', 4, 3), ['Śródmieście', 'Lotnisko', 'Kampus', 'Stocznia'], [L, S, S, S | R]); lights(n, q.id, (p) => { p.phases[0].g = 30; p.phases[1].g = 12; }); },
  },
  {
    id: 'piec', name: 'Pięć wlotów', brief: 'Pięć ulic w jednym miejscu. Światła miałyby pięć faz, więc trzeba znaleźć coś lepszego.',
    tips: ['Rondo może mieć dwa pasy. Wloty też.', 'Wewnętrzny pas służy do dalszych zjazdów.', 'Rondo turbinowe rozdziela pasy separatorami. Wybierasz je przełącznikiem w panelu ronda.'],
    plot: p5, budget: 14.5, need: 2880, fast: 3000, thrift: 12.3, heavy: 0.05,
    portals: [side('W', p5, 0, 'Zamek', ul2), side('E', p5, -40, 'Port', ul2), side('N', p5, -50, 'Wzgórze', ul), side('S', p5, -50, 'Młyn', ul), side('S', p5, 90, 'Mosty', ul2)],
    demand: [['Zamek', 'Port', 460], ['Port', 'Zamek', 460], ['Zamek', 'Mosty', 340], ['Mosty', 'Zamek', 340], ['Port', 'Mosty', 170], ['Mosty', 'Port', 170], ['Wzgórze', 'Młyn', 130], ['Młyn', 'Wzgórze', 130], ['Wzgórze', 'Mosty', 150], ['Mosty', 'Wzgórze', 150], ['Zamek', 'Wzgórze', 100], ['Wzgórze', 'Zamek', 100], ['Młyn', 'Port', 110], ['Port', 'Młyn', 110], ['Port', 'Wzgórze', 80], ['Zamek', 'Młyn', 80]],
    roads: ['ulica', 'aleja'], tools: T6, maxH: 0, maxLanes: 5, unlocks: 'Rondo dwupasowe i turbinowe',
    props: [['kosciol', 110, -115, 0], ['kamienica', -120, -100, 0], ['kamienica', -96, -100, 0], ['blok5', -125, 100, 0], ['dom', 20, 125, 0], ['drzewo1', 40, -120], ['drzewo2', 60, -125], ['drzewo1', -20, 120], ['brzoza', 140, 60]],
    solve: (n, at) => {
      for (const k of ['Zamek', 'Port', 'Mosty']) road(n, ul2, P(at(k).x, at(k).z), P(0, 0));
      for (const k of ['Wzgórze', 'Młyn']) road(n, spec('ulica', 2, 1), P(at(k).x, at(k).z), P(0, 0));
      ok(n.addRoundabout(0, 0, 0, 34, 2));
    },
  },
  {
    id: 'fala', name: 'Zielona fala', brief: 'Dwa skrzyżowania blisko siebie na jednej alei. Kolejka z jednego nie może zablokować drugiego.',
    tips: ['Oba skrzyżowania mogą mieć ten sam cykl i różne przesunięcie startu.', 'Wyłącz tryb adaptacyjny, jeśli chcesz ręcznie ustawić zieloną falę.'],
    plot: p7, budget: 26, need: 4000, fast: 4180, thrift: 21.5, heavy: 0.06,
    portals: [side('W', p7, 0, 'Zachód', al), side('E', p7, 0, 'Wschód', al), side('N', p7, -90, 'Ogrody', ul), side('S', p7, -90, 'Browar', ul), side('N', p7, 90, 'Kopiec', ul), side('S', p7, 90, 'Zalew', ul)],
    demand: [['Zachód', 'Wschód', 1240], ['Wschód', 'Zachód', 1170], ['Ogrody', 'Browar', 220], ['Browar', 'Ogrody', 220], ['Kopiec', 'Zalew', 220], ['Zalew', 'Kopiec', 220], ['Zachód', 'Ogrody', 150], ['Zachód', 'Zalew', 160], ['Wschód', 'Kopiec', 150], ['Wschód', 'Browar', 160], ['Ogrody', 'Wschód', 160], ['Browar', 'Zachód', 140], ['Kopiec', 'Zachód', 160], ['Zalew', 'Wschód', 140]],
    roads: ['ulica', 'aleja'], tools: T6, maxH: 0, maxLanes: 5, unlocks: 'Koordynacja świateł', props: [['blok5', 0, -90, 0], ['blok5', 0, 95, 0], ['kamienica', -180, -80, 0], ['kamienica', 180, 80, 0], ['market', -170, 90, 0], ['stacja', 180, -80, 0], ['drzewo1', -40, -60], ['drzewo1', 40, -60], ['drzewo2', -40, 60], ['drzewo2', 40, 60]],
    solve: (n, at) => {
      road(n, spec('aleja', 3, 3), P(at('Zachód').x, 0), P(-90, 0)); road(n, spec('aleja', 3, 3), P(-90, 0), P(90, 0)); road(n, spec('aleja', 3, 3), P(90, 0), P(at('Wschód').x, 0));
      for (const [a, b, x] of [['Ogrody', 'Browar', -90], ['Kopiec', 'Zalew', 90]] as const) {
        road(n, spec('ulica', 2, 1), P(x, at(a).z), P(x, 0)); road(n, spec('ulica', 2, 1), P(x, at(b).z), P(x, 0));
        const q = nodeAt(n, x, 0).id; for (const [dx, m] of [[-1, [L, S, S | R]], [1, [L, S, S | R]]] as const) arrows(n, q, dx, 0, [...m]);
        for (const dz of [-1, 1]) arrows(n, q, 0, dz, [L, S | R]);
        lights(n, q);
      }
    },
  },
  {
    id: 'wiadukt', name: 'Nad drogą', brief: 'Droga krajowa i lokalna, a między nimi mało relacji skrętnych. Czas wznieść się w górę.',
    tips: ['Klawisze Q i E zmieniają wysokość rysowanego punktu. Żeby przejechać nad drogą, trzeba co najmniej 5 m różnicy.', 'Wiadukt kosztuje pięć razy więcej niż droga po ziemi, więc niech będzie krótki.', 'Boczna droga łącząca obie trasy obsłuży skręty.'],
    plot: p8, budget: 31, need: 4600, fast: 5050, thrift: 25.5, heavy: 0.1,
    portals: [side('W', p8, 0, 'Warszawa', kr2), side('E', p8, 0, 'Lublin', kr2), side('N', p8, 0, 'Dolna', ul), side('S', p8, 0, 'Górna', ul)],
    demand: [['Warszawa', 'Lublin', 1800], ['Lublin', 'Warszawa', 1740], ['Dolna', 'Górna', 620], ['Górna', 'Dolna', 620], ['Górna', 'Lublin', 140], ['Lublin', 'Górna', 110], ['Dolna', 'Lublin', 50], ['Warszawa', 'Górna', 70]],
    roads: ['ulica', 'aleja', 'krajowa'], tools: T8, maxH: 7, maxLanes: 5, unlocks: 'Wysokość i wiadukty', props: [['dom', -120, -120, 0], ['dom', -150, -125, 0.3], ['kosciol', -120, 120, 0], ['hala', 170, -120, 0], ['drzewo1', 60, -130], ['swierk', 80, -140], ['swierk', 95, -128], ['brzoza', -60, 140]],
    solve: (n, at) => {
      road(n, kr2, P(at('Warszawa').x, 0), P(140, 0)); road(n, spec('krajowa', 2, 3), P(140, 0), P(at('Lublin').x, 0));
      road(n, ul, P(0, at('Dolna').z), P(0, -140), P(0, -28, 6), P(0, 28, 6), P(0, 135), P(0, at('Górna').z));
      road(n, ul, P(0, 150), P(140, 150, 0, 60), P(140, 0));
    },
  },
  {
    id: 'karo', name: 'Węzeł karo', brief: 'Droga ekspresowa nie może mieć świateł ani lewoskrętów. Podłącz do niej miasto czterema łącznicami.',
    tips: ['Łącznica jest jednokierunkowa i dołącza do ekspresówki zawsze z prawej strony.', 'Łącznica od razu dostaje pas włączania i wyłączania. Kliknij ją, żeby zmienić długość albo zrezygnować z pasa i oszczędzić.', 'Tam, gdzie łącznice dochodzą do alei, postaw światła albo ronda.'],
    plot: p9, budget: 118, need: 5900, fast: 6450, thrift: 100, heavy: 0.1,
    portals: [side('W', p9, 0, 'Berlin', ex), side('E', p9, 0, 'Poznań', ex), side('N', p9, 0, 'Miasto Północ', al), side('S', p9, 0, 'Miasto Południe', al)],
    demand: [['Berlin', 'Poznań', 1800], ['Poznań', 'Berlin', 1800], ['Miasto Północ', 'Miasto Południe', 500], ['Miasto Południe', 'Miasto Północ', 500], ['Berlin', 'Miasto Południe', 290], ['Miasto Południe', 'Berlin', 280], ['Poznań', 'Miasto Południe', 240], ['Miasto Południe', 'Poznań', 240], ['Berlin', 'Miasto Północ', 190], ['Miasto Północ', 'Berlin', 240], ['Poznań', 'Miasto Północ', 240], ['Miasto Północ', 'Poznań', 190]],
    roads: ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'], tools: T8, maxH: 8, maxLanes: 5, unlocks: 'Droga ekspresowa, łącznice, pasy włączania i wyłączania', props: [['hala', -250, -150, 0], ['market', 250, 150, 0], ['blok5', -230, 160, 0], ['blok5', -180, 160, 0], ['drzewo1', 150, -160], ['swierk', 170, -150], ['swierk', 190, -165], ['swierk', 210, -150]],
    solve: (n, at) => diamond(n, at, ['Berlin', 'Poznań', 'Miasto Północ', 'Miasto Południe']),
  },
  {
    id: 'trabka', name: 'Trąbka', brief: 'Trzy drogi ekspresowe spotykają się w jednym punkcie. Bez świateł i bez zatrzymania.',
    tips: ['Dwie relacje w prawo są proste. Dwie w lewo muszą przejść nad drogą.', 'Jedna z lewych relacji robi pętlę: narysuj ją trzema punktami i ustaw promień co najmniej 45 m.', 'Druga lewa relacja obiega pętlę z zewnątrz.'],
    plot: p10, budget: 98, need: 5900, fast: 6500, thrift: 82, heavy: 0.1,
    portals: [side('W', p10, 0, 'Wrocław', ex), side('E', p10, 0, 'Katowice', ex), side('S', p10, 0, 'Praga', ex)],
    demand: [['Wrocław', 'Katowice', 1800], ['Katowice', 'Wrocław', 1740], ['Wrocław', 'Praga', 780], ['Praga', 'Wrocław', 600], ['Katowice', 'Praga', 780], ['Praga', 'Katowice', 840]],
    roads: ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'], tools: T8, maxH: 8, maxLanes: 5, unlocks: 'Pętle i łuki o zadanym promieniu', props: [['swierk', -250, -200], ['swierk', -265, -190], ['swierk', -240, -185], ['drzewo1', 280, 180], ['drzewo2', 295, 190], ['wiatrak', -300, 200], ['hala', 300, -220, 0]],
    solve: (n, at) => trumpet(n, at, ['Wrocław', 'Katowice', 'Praga']),
  },
  {
    id: 'koniczyna', name: 'Koniczyna', brief: 'Cztery kierunki, dwie ekspresówki i komplet relacji. Klasyk, który ma jedną słabość: przeplatanie.',
    tips: ['Cztery pętle dla lewoskrętów, cztery zewnętrzne łącznice dla prawoskrętów.', 'Między pętlami auta wjeżdżające mijają się ze zjeżdżającymi. Dodaj tam pas.', 'Najbardziej obciążony lewoskręt możesz puścić osobną estakadą.'],
    plot: p11, budget: 245, need: 7100, fast: 7600, thrift: 206, heavy: 0.1,
    portals: [side('W', p11, 0, 'Szczecin', ex), side('E', p11, 0, 'Łódź', ex), side('N', p11, 0, 'Gdańsk', ex), side('S', p11, 0, 'Kraków', ex)],
    demand: [['Szczecin', 'Łódź', 1320], ['Łódź', 'Szczecin', 1320], ['Gdańsk', 'Kraków', 1320], ['Kraków', 'Gdańsk', 1320], ['Szczecin', 'Kraków', 350], ['Kraków', 'Łódź', 350], ['Łódź', 'Gdańsk', 350], ['Gdańsk', 'Szczecin', 350], ['Szczecin', 'Gdańsk', 290], ['Gdańsk', 'Łódź', 290], ['Łódź', 'Kraków', 290], ['Kraków', 'Szczecin', 290]],
    roads: ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'], tools: T8, maxH: 13, maxLanes: 5, unlocks: 'Trzy poziomy', props: [['swierk', -330, -330], ['swierk', -345, -320], ['drzewo1', 330, 330], ['drzewo2', 345, 340], ['wiatrak', 340, -340], ['wiatrak', -350, 340]],
    solve: (n, at) => clover(n, at, ['Szczecin', 'Łódź', 'Gdańsk', 'Kraków']),
  },
  {
    id: 'mistrzejowice', name: 'Finał: Mistrzejowice', brief: 'Zadanie wzorowane na krakowskim węźle: obwodnica S52, odejście S7 na północ i miejska aleja tuż obok. Trzy poziomy i mało miejsca.',
    tips: ['Najpierw przeprowadź obwodnicę, potem relacje z S7, na końcu miasto.', 'Lewe relacje z S7 krzyżują się ze sobą nad obwodnicą, więc jedna musi iść na trzecim poziomie.', 'Między oboma węzłami zostaw dodatkowy pas na przeplatanie.'],
    plot: p12, budget: 210, need: 5400, fast: 5650, thrift: 175, heavy: 0.1,
    portals: [side('W', p12, 60, 'Balice S52', ex), side('E', p12, 60, 'Nowa Huta S7', ex), side('N', p12, -255, 'Warszawa S7', ex), side('N', p12, 300, 'Batowice', al), side('S', p12, 300, 'Mistrzejowice', al)],
    demand: [['Balice S52', 'Nowa Huta S7', 1000], ['Nowa Huta S7', 'Balice S52', 1000], ['Warszawa S7', 'Nowa Huta S7', 800], ['Nowa Huta S7', 'Warszawa S7', 800], ['Warszawa S7', 'Balice S52', 600], ['Balice S52', 'Warszawa S7', 600], ['Mistrzejowice', 'Balice S52', 200], ['Balice S52', 'Mistrzejowice', 200], ['Mistrzejowice', 'Warszawa S7', 150], ['Warszawa S7', 'Mistrzejowice', 150], ['Mistrzejowice', 'Batowice', 250], ['Batowice', 'Mistrzejowice', 250], ['Batowice', 'Balice S52', 100], ['Mistrzejowice', 'Nowa Huta S7', 150], ['Nowa Huta S7', 'Mistrzejowice', 150]],
    roads: ['ulica', 'aleja', 'krajowa', 'lacznica', 'ekspres'], tools: T8, maxH: 16, maxLanes: 5, unlocks: 'Wszystko',
    props: [['blok5', 420, 330, 0], ['blok5', 470, 330, 0], ['wiezowiec', 420, 260, 0], ['kosciol', 180, 350, 0], ['blok5', -60, 350, 0], ['blok5', 0, 350, 0], ['hala', 450, -300, 0], ['market', 130, -340, 0], ['drzewo1', -400, 300], ['drzewo2', -420, 310], ['swierk', -430, -300], ['swierk', -445, -290]],
    solve: (n, at) => mistrzejowice(n, at),
  },
];

type At = (s: string) => { x: number; z: number };

/** Karo: trasa główna po ziemi, aleja górą, światła na obu końcach łącznic. */
export function diamond(n: Network, at: At, [w, e, no, so]: string[]) {
  const W = at(w).x, E = at(e).x;
  road(n, ex, P(W, 0), P(-200, 0)); road(n, ex, P(-200, 0), P(200, 0)); road(n, ex, P(200, 0), P(E, 0));
  karo(n, 0, 0, 200, at(no).z, at(so).z);
}
function karo(n: Network, cx: number, cz: number, len: number, zn: number, zs: number) {
  const H = 6.2, a3 = spec('aleja', 3, 3), Q = (x: number, z: number, h = 0, r = 0) => P(cx + x, cz + z, h, r), k = len / 200;
  road(n, al, P(cx, zn), Q(0, -175)); road(n, a3, Q(0, -175), Q(0, -78, H)); road(n, a3, Q(0, -78, H), Q(0, 78, H)); road(n, a3, Q(0, 78, H), Q(0, 175)); road(n, al, Q(0, 175), P(cx, zs));
  for (const s of [1, -1]) {
    road(n, r1, Q(-200 * k * s, 0), Q(-150 * k * s, 28 * s), Q(-70 * s, 78 * s, 4.5)); road(n, r2, Q(-70 * s, 78 * s, 4.5), Q(0, 78 * s, H));
    road(n, r1, Q(0, 78 * s, H), Q(70 * s, 78 * s, 4.5), Q(150 * k * s, 28 * s), Q(200 * k * s, 0));
  }
  for (const z of [-78, 78]) lights(n, nodeAt(n, cx, cz + z, H).id);
}

/** Trąbka z osią na południe: pętla w ćwiartce północno-wschodniej. */
export function trumpet(n: Network, at: At, [w, e, so]: string[]) {
  const W = at(w).x, E = at(e).x, H = 6.2, x1 = spec('ekspres', 1, 1);
  road(n, ex, P(W, 0), P(-230, 0)); road(n, spec('ekspres', 2, 3), P(-230, 0), P(-110, 0)); road(n, ex, P(-110, 0), P(250, 0)); road(n, spec('ekspres', 3, 2), P(250, 0), P(350, 0)); road(n, ex, P(350, 0), P(E, 0));
  road(n, ex, P(0, at(so).z), P(0, 170)); road(n, x1, P(0, 170), P(0, 40, H), P(0, -45, H));
  road(n, r1, P(-230, 0), P(-150, 25), P(-30, 90), P(0, 170)); // zachód → południe
  road(n, r1, P(0, 170), P(30, 90), P(150, 25), P(250, 0)); // południe → wschód
  road(n, r1, P(0, -45, H), P(8, -145, 5, 45), P(105, -145, 2.5, 45), P(105, -18, 0, 45), P(20, -16), P(-110, 0)); // pętla: południe → zachód
  road(n, r1, P(250, 0), P(190, -60), P(150, -195, 2, 70), P(-15, -195, 4, 70), P(0, -45, H)); // wschód → południe, wokół pętli
}

/** Koniczyna: cztery pętle, cztery łącznice zewnętrzne, dodatkowy pas na przeplatanie. */
export function clover(n: Network, at: At, [w, e, no, so]: string[]) {
  const a = 88, b = 146, o = 325, H = 6.2, e3 = spec('ekspres', 3, 3), W = at(w).x, E = at(e).x, N = at(no).z, Z = at(so).z;
  for (const [f, t, s] of [[W, -o, ex], [-o, -a, ex], [-a, a, e3], [a, o, ex], [o, E, ex]] as const) road(n, s, P(f, 0), P(t, 0));
  road(n, ex, P(0, N), P(0, -o)); road(n, ex, P(0, -o), P(0, -a, H)); road(n, e3, P(0, -a, H), P(0, a, H)); road(n, ex, P(0, a, H), P(0, o)); road(n, ex, P(0, o), P(0, Z));
  for (const s of [1, -1]) {
    road(n, r1, P(0, -a * s, H), P(6 * s, -b * s, 5, 44), P(b * s, -b * s, 3, 44), P(b * s, -9 * s, 1, 44), P(a * s, 0)); // z górnej na dolną
    road(n, r1, P(-a * s, 0), P(-b * s, -9 * s, 1, 44), P(-b * s, -b * s, 3, 44), P(-6 * s, -b * s, 5, 44), P(0, -a * s, H)); // z dolnej na górną
    road(n, r1, P(0, o * s), P(20 * s, 262 * s), P(262 * s, 20 * s), P(o * s, 0));
    road(n, r1, P(-o * s, 0), P(-262 * s, 20 * s), P(-20 * s, 262 * s), P(0, o * s));
  }
}

/** Trójpoziomowe odejście na północ i karo tuż obok. */
export function mistrzejowice(n: Network, at: At) {
  const W = at('Balice S52').x, E = at('Nowa Huta S7').x, Z = 60, N = at('Warszawa S7').z, A = 6.2, B = 12.6, c = at('Warszawa S7').x, w = c - 250, e = c + 220, k = 300 - 140, m = 300 + 140;
  road(n, ex, P(W, Z), P(w, Z)); road(n, ex, P(w, Z), P(e, Z)); road(n, spec('ekspres', 3, 3), P(e, Z), P(k, Z)); road(n, ex, P(k, Z), P(m, Z)); road(n, ex, P(m, Z), P(E, Z));
  road(n, ex, P(c, N), P(c, -230));
  road(n, r1, P(c, -230), P(c - 25, -120), P(c - 140, 35), P(w, Z)); // Warszawa → Balice
  road(n, r1, P(c, -230), P(c - 5, -60, 9), P(c - 2, 165, B, 100), P(c + 115, 150, 7), P(e, Z)); // Warszawa → Nowa Huta, trzeci poziom
  road(n, r1, P(w, Z), P(c - 150, 100, 2), P(c + 20, 118, A, 80), P(c + 16, -60, 5), P(c, -230)); // Balice → Warszawa
  road(n, r1, P(e, Z), P(c + 155, 30), P(c + 55, -10), P(c + 40, -130), P(c, -230)); // Nowa Huta → Warszawa
  karo(n, 300, Z, 140, at('Batowice').z, at('Mistrzejowice').z);
}
