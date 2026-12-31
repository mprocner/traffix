import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { Built } from '../core/build';
import type { Network } from '../core/network';
import type { Plot, Prop } from '../core/types';
import type { Sim } from '../sim/sim';
import { BoardLayer } from './boards';
import { makeSky } from './env';
import { HeatLayer } from './heat';
import { Geo, noiseTexture, type V3 } from './geo';
import type { Model } from './models';
import { PropLayer } from './props';
import { RoadBuilder, RoadMaterials } from './roads';
import { SignLayer } from './signs';
import { VehicleLayer } from './vehicles';

/** Trawa z dwiema skalami wzoru, żeby z góry nie było widać kafelków. */
function groundMat(map: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 60 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `
      vec3 g1 = texture2D(map, vMapUv).rgb, g2 = texture2D(map, vMapUv.yx * 0.113 + 0.37).rgb, g3 = texture2D(map, vMapUv * 0.0171).rgb;
      float big = clamp((g3.g + g2.g - 0.5) * 2.0, 0.0, 1.0);
      diffuseColor.rgb *= mix(g1, g2, 0.55) * mix(vec3(0.86, 0.95, 0.8), vec3(1.16, 1.06, 0.98), big);`);
  };
  return m;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 6000);
  readonly controls: MapControls;
  readonly overlay = new THREE.Group();
  readonly vehicles: VehicleLayer;
  readonly props: PropLayer; readonly boards: BoardLayer;
  private sun = new THREE.DirectionalLight(0xfff0d6, 3.1);
  private mats = new RoadMaterials();
  private roads?: THREE.Group; private signs?: SignLayer;
  private surround = new THREE.Group(); private plotG = new THREE.Group();
  private underlay?: THREE.Mesh;
  private ray = new THREE.Raycaster();
  plot: Plot = { x0: -150, z0: -150, x1: 150, z1: 150 };

  constructor(readonly host: HTMLElement, models: Map<string, Model>) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    host.append(r.domElement); r.domElement.style.touchAction = 'none';
    const sd = new THREE.Vector3(0.55, 0.78, 0.42);
    makeSky(r, this.scene, sd);
    this.scene.fog = new THREE.Fog(0xcfdde8, 700, 2600);
    this.scene.add(new THREE.HemisphereLight(0xd4e6ff, 0x70794f, 0.75), this.sun, this.sun.target);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(4096, 4096); this.sun.shadow.bias = -0.0002; this.sun.shadow.normalBias = 0.12;
    this.sun.userData.dir = sd.normalize();
    const g = new THREE.PlaneGeometry(9000, 9000, 90, 90), t = noiseTexture(512, [122, 146, 84], 26, 140, 5); t.repeat.set(9000 / 42, 9000 / 42);
    const ground = new THREE.Mesh(g, groundMat(t)); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06; ground.receiveShadow = true; this.scene.add(ground);
    this.props = new PropLayer(models); this.vehicles = new VehicleLayer(models); this.boards = new BoardLayer(this.scene);
    this.scene.add(this.surround, this.plotG, this.props.group, this.vehicles.group, this.overlay);
    this.controls = new MapControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, maxPolarAngle: 1.5, minDistance: 12, maxDistance: 1500, zoomToCursor: true, zoomSpeed: 1.4, panSpeed: 1.1 });
    this.controls.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    new ResizeObserver(() => this.resize()).observe(host); this.resize();
  }

  resize() { const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.setViewOffset(w, h, this.inset / 2, 0, w, h); this.camera.updateProjectionMatrix(); }
  private inset = 0;
  /** Szerokość panelu po prawej: środek widoku przesuwa się tak, żeby panel nie zasłaniał działki. */
  setInset(px: number) { this.inset = px; this.resize(); }

  setPlot(p: Plot, seed = 1, trees = true) {
    this.plot = p;
    this.plotG.clear();
    const geo = new Geo(), W: V3 = [0.95, 0.95, 0.93], R: V3 = [0.78, 0.12, 0.1];
    const run = (ax: number, az: number, bx: number, bz: number) => { const l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 5), dx = (bx - ax) / l, dz = (bz - az) / l; for (let i = 0; i < n; i++) geo.box(ax + dx * (i + 0.5) * (l / n), 0.03, az + dz * (i + 0.5) * (l / n), l / n, 0.05, 0.7, dx, dz, i % 2 ? R : W); };
    run(p.x0, p.z0, p.x1, p.z0); run(p.x1, p.z0, p.x1, p.z1); run(p.x1, p.z1, p.x0, p.z1); run(p.x0, p.z1, p.x0, p.z0);
    this.plotG.add(new THREE.Mesh(geo.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
    const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, S = Math.max(p.x1 - p.x0, p.z1 - p.z0) / 2;
    const list: Prop[] = []; let s = seed * 7919 + 13;
    const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    if (trees) for (let c = 0; c < 85; c++) {
      const a = rnd() * 6.283, d = S * 1.25 + 40 + rnd() * (S + 520), gx = cx + Math.cos(a) * d, gz = cz + Math.sin(a) * d, kind = rnd() < 0.45 ? 'swierk' : rnd() < 0.5 ? 'drzewo1' : rnd() < 0.5 ? 'brzoza' : 'drzewo2';
      for (let i = 0; i < 9 + rnd() * 20; i++) { const q = rnd() * 6.283, w = rnd() * 38; list.push({ id: 0, kind: rnd() < 0.8 ? kind : 'krzew', x: gx + Math.cos(q) * w, z: gz + Math.sin(q) * w, rot: rnd() * 6, k: Math.floor(rnd() * 97) }); }
    }
    this.pending = list; this.cx = cx; this.cz = cz; this.span = S;
    this.sun.shadow.camera.left = -S * 1.15 - 30; this.sun.shadow.camera.right = S * 1.15 + 30; this.sun.shadow.camera.top = S * 1.15 + 30; this.sun.shadow.camera.bottom = -S * 1.15 - 30;
    this.sun.shadow.camera.near = 10; this.sun.shadow.camera.far = S * 6 + 300;
    this.sun.target.position.set(cx, 0, cz); this.sun.position.copy(this.sun.userData.dir as THREE.Vector3).multiplyScalar(S * 3 + 120).add(this.sun.target.position); this.sun.shadow.camera.updateProjectionMatrix();
    this.clearTrees();
  }
  private pending: Prop[] = []; private cx = 0; private cz = 0; private span = 150;

  /** Drzewa w tle omijają przedłużenia dróg. */
  private clearTrees(ext: { x: number; z: number; dx: number; dz: number }[] = []) {
    const ok = this.pending.filter((t) => !ext.some((e) => { const ax = t.x - e.x, az = t.z - e.z, al = ax * e.dx + az * e.dz; return al > -20 && Math.abs(-ax * e.dz + az * e.dx) < 26; }));
    this.props.set(ok, this.surround);
  }

  /** Widok całej działki albo wskazanego obszaru. */
  home(area?: { x: number; z: number; span: number }) {
    const w = this.host.clientWidth - this.inset, fit = Math.max(1, (1.25 * this.host.clientHeight) / Math.max(200, w)); // węższe okno: patrzymy z dalsza
    const S = (area?.span ?? this.span) * fit, cx = area?.x ?? this.cx, cz = area?.z ?? this.cz;
    // cel lekko bliżej kamery, żeby dolny pasek nie zasłaniał działki
    this.controls.target.set(cx - S * 0.06, 0, cz + S * 0.17); this.camera.position.set(cx - S * 0.6, S * 1.38, cz + S * 1.78);
    this.camera.far = Math.max(4000, S * 9, this.span * 9); (this.scene.fog as THREE.Fog).near = 500 + S * 2; (this.scene.fog as THREE.Fog).far = 2000 + S * 5; this.camera.updateProjectionMatrix(); this.controls.update();
  }

  private grid?: THREE.GridHelper;
  /** Delikatna siatka co 50 m, skala odniesienia na pustej działce. */
  setGrid(on: boolean) {
    if (on && !this.grid) { this.grid = new THREE.GridHelper(1400, 28, 0xffffff, 0xffffff); const m = this.grid.material; m.transparent = true; m.opacity = 0.2; m.depthWrite = false; this.scene.add(this.grid); }
    if (this.grid) this.grid.visible = on;
  }

  private heat?: HeatLayer; private built?: Built; private heatOn = false;
  setHeat(on: boolean) {
    this.heatOn = on;
    if (this.heat) { this.scene.remove(this.heat.group); this.heat.dispose(); this.heat = undefined; }
    if (on && this.built) { this.heat = new HeatLayer(this.built); this.scene.add(this.heat.group); }
  }

  private heatT = -1;
  private lastExt = '';
  setNetwork(net: Network, built: Built) {
    if (this.roads) { this.scene.remove(this.roads); this.roads.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    if (this.signs) { this.scene.remove(this.signs.group); this.signs.dispose(); }
    const ext: { x: number; z: number; dx: number; dz: number; seg: number }[] = [], P = this.plot;
    for (const nb of built.nodes.values()) if (nb.arms.length === 1) {
      const a = nb.arms[0], n = nb.node, edge = n.portal || n.x < P.x0 + 14 || n.x > P.x1 - 14 || n.z < P.z0 + 14 || n.z > P.z1 - 14;
      if (edge) ext.push({ x: n.x, z: n.z, dx: -a.ux, dz: -a.uz, seg: a.seg.id });
    }
    const key = JSON.stringify(ext.map((e) => [Math.round(e.x), Math.round(e.z)]));
    if (key !== this.lastExt) { this.lastExt = key; this.clearTrees(ext); }
    this.boards.set(net);
    this.roads = new RoadBuilder(built, ext).build(this.mats); this.signs = new SignLayer(built);
    this.scene.add(this.roads, this.signs.group);
    this.props.set(net.props.values());
    this.built = built; this.setHeat(this.heatOn);
  }

  setUnderlay(u?: { img: HTMLImageElement; x: number; z: number; w: number; rot: number; op: number }) {
    if (this.underlay) { this.scene.remove(this.underlay); (this.underlay.material as THREE.MeshBasicMaterial).map?.dispose(); this.underlay.geometry.dispose(); this.underlay = undefined; }
    if (!u) return;
    const t = new THREE.Texture(u.img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
    const m = (this.underlay = new THREE.Mesh(new THREE.PlaneGeometry(u.w, (u.w * u.img.height) / u.img.width), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: u.op, depthWrite: false, toneMapped: false })));
    m.rotation.set(-Math.PI / 2, 0, -u.rot); m.position.set(u.x, 0.005, u.z); m.renderOrder = -1; this.scene.add(m);
  }

  /** Punkt na płaszczyźnie wysokości h pod kursorem. */
  /** Własny znak pod kursorem. */
  pickSign(ev: { clientX: number; clientY: number }): number | undefined { return this.pick(ev, 0) || this.ray.ray.direction.y ? this.boards.pick(this.ray) : undefined; }
  pick(ev: { clientX: number; clientY: number }, h: number): { x: number; z: number } | undefined {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, t = (h - o.y) / d.y;
    if (!(t > 0) || t > 8000) return undefined;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }

  toScreen(x: number, y: number, z: number) { const v = new THREE.Vector3(x, y, z).project(this.camera), w = this.host.clientWidth, h = this.host.clientHeight; return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, ok: v.z < 1 }; }

  render(sim: Sim | undefined, alpha: number, time: number) {
    this.controls.update();
    if (this.controls.target.y < 0 || this.controls.target.y > 40) this.controls.target.y = 0;
    const near = Math.min(40, Math.max(0.5, (this.camera.position.y - 26) * 0.35)); // dalsza płaszczyzna bliska = dokładniejsza głębia
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.15) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    this.vehicles.update(sim, alpha, this.camera.position, time);
    this.signs?.update(sim?.signals);
    if (this.heat && time - this.heatT > 0.4) { this.heatT = time; this.heat.update(sim); }
    this.renderer.render(this.scene, this.camera);
  }
}
