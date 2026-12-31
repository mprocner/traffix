import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import glbUrl from '../assets/models.glb?inline';

/** Model złożony z trzech części: barwionej per egzemplarz, przeszklonej i reszty z kolorami wierzchołków. */
export interface Model { tint?: THREE.BufferGeometry; glass?: THREE.BufferGeometry; body?: THREE.BufferGeometry; box: THREE.Box3 }

const TINT = new Set(['paint', 'wall', 'leaf']);
const GLASS = new Set(['glass', 'busglass', 'window', 'curtain', 'clear']);

function merge(list: { g: THREE.BufferGeometry; c: THREE.Color }[]): THREE.BufferGeometry | undefined {
  if (!list.length) return undefined;
  let n = 0;
  for (const { g } of list) n += g.index ? g.index.count : g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const { g, c } of list) {
    const P = g.attributes.position, N = g.attributes.normal, I = g.index, m = I ? I.count : P.count;
    for (let i = 0; i < m; i++) {
      const k = I ? I.getX(i) : i;
      pos[o] = P.getX(k); pos[o + 1] = P.getY(k); pos[o + 2] = P.getZ(k);
      nor[o] = N.getX(k); nor[o + 1] = N.getY(k); nor[o + 2] = N.getZ(k);
      col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      o += 3;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

export async function loadModels(): Promise<Map<string, Model>> {
  const b64 = glbUrl.slice(glbUrl.indexOf(',') + 1), bin = atob(b64), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const gltf = await new GLTFLoader().parseAsync(buf.buffer, '');
  const out = new Map<string, Model>();
  for (const root of gltf.scene.children) {
    const parts = { tint: [] as { g: THREE.BufferGeometry; c: THREE.Color }[], glass: [] as { g: THREE.BufferGeometry; c: THREE.Color }[], body: [] as { g: THREE.BufferGeometry; c: THREE.Color }[] };
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial, kind = TINT.has(mat.name) ? 'tint' : GLASS.has(mat.name) ? 'glass' : 'body';
      parts[kind].push({ g: m.geometry, c: kind === 'tint' ? new THREE.Color(1, 1, 1) : mat.color });
    });
    const model: Model = { tint: merge(parts.tint), glass: merge(parts.glass), body: merge(parts.body), box: new THREE.Box3() };
    for (const g of [model.tint, model.glass, model.body]) if (g) { g.computeBoundingBox(); model.box.union(g.boundingBox!); }
    out.set(root.name, model);
  }
  return out;
}

export const MATS = {
  paint: new THREE.MeshPhysicalMaterial({ roughness: 0.38, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
  wall: new THREE.MeshStandardMaterial({ roughness: 0.88 }),
  leaf: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.75 }),
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }),
};
