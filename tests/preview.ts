// Podgląd modeli z Blendera: /tests/preview.html?a (pojazdy) lub ?b (budynki)
import * as THREE from 'three';
import { loadModels, MATS } from '../src/render/models';
import { makeSky } from '../src/render/env';
const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping;
const sc = new THREE.Scene(), cars = location.search !== '?b';
const cam = new THREE.PerspectiveCamera(cars ? 38 : 32, innerWidth / innerHeight, 0.1, 2000);
const sunDir = new THREE.Vector3(0.5, 0.8, 0.45); makeSky(r, sc, sunDir);
const sun = new THREE.DirectionalLight(0xfff0d8, 3); sun.position.copy(sunDir).multiplyScalar(200); sun.castShadow = true; const c = sun.shadow.camera; const S = cars ? 22 : 130; c.left = c.bottom = -S; c.right = c.top = S; c.far = 500; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.05; sc.add(sun);
sc.add(new THREE.HemisphereLight(0xcfe4ff, 0x6a7350, 0.7));
const g = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: cars ? 0x55585c : 0x7f9a55 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; sc.add(g);
const m = await loadModels();
const put = (n: string, x: number, z: number, yaw: number, col: number) => { const q = m.get(n)!; for (const [geo, mat] of [[q.tint, n.match(/drz|brz|swi|krz/) ? MATS.leaf : cars ? MATS.paint : MATS.wall], [q.glass, MATS.glass], [q.body, MATS.body]] as const) if (geo) { const w = mat.clone(); if (geo === q.tint) w.color.set(col); const e = new THREE.Mesh(geo, w); e.position.set(x, 0, z); e.rotation.y = yaw; e.castShadow = e.receiveShadow = true; sc.add(e); } };
if (cars) {
  put('car_sedan', -8, 0, -0.6, 0xa01818); put('car_hatch', -3, 0, -0.6, 0x1f5fa8); put('car_suv', 2, 0, -0.6, 0xe8e8e4); put('car_kombi', 7, 0, -0.6, 0x2c3238);
  put('van', -8, -7, -0.6, 0xf0f0ee); put('bus', 0, -9, -0.6, 0x1c4fa0); put('tractor', 12, -9, -0.6, 0xc8501c); put('trailer', 12 - 1.6 * Math.cos(0.6), -9 - 1.6 * Math.sin(0.6), -0.6, 0xffffff); put('car_mini', 12, 2, -0.6, 0xd8a020); put('car_sedan', -7, 6, 2.2, 0x888c90); put('car_hatch', -1.5, 6.5, 2.2, 0x2f6f48); put('car_kombi', 4, 6.5, 0, 0x7a1c22); put('car_suv', 10, 7, 1.57, 0x30506e);
  cam.position.set(4, 6, 23); cam.lookAt(1.8, 0.4, -1); if (location.search === '?c') { cam.position.set(6, 4.2, 9); cam.lookAt(4, 0.9, -5); }
} else {
  const l = ['blok5', 'wiezowiec', 'kamienica', 'dom', 'biurowiec', 'market', 'stacja', 'hala', 'kosciol'];
  const cl = [0xe5d9b8, 0xd8dcd6, 0xd9a066, 0xf0e8d8, 0xffffff, 0xffffff, 0xffffff, 0xb8c0c4, 0xe9dcc0];
  l.forEach((n, i) => put(n, (i % 5) * 46 - 92, Math.floor(i / 5) * 62 - 50, -1.1, cl[i]));
  ['drzewo1', 'drzewo2', 'brzoza', 'swierk', 'krzew', 'latarnia', 'ekran', 'billboard', 'lawka', 'przystanek'].forEach((n, i) => put(n, i * 13 - 60, 55, -1.2, [0x5f8a3a, 0x4d7a35, 0x8aa844, 0x2f5d3a, 0x6b8f3f, 1, 1, 1, 1, 1][i]));
  cam.position.set(10, 75, 190); cam.lookAt(0, 8, 0);
}
r.render(sc, cam); document.title = 'ok';
