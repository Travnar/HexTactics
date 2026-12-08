// One shared glTF cache for the table: each file is fetched and parsed once, and callers clone what they place.
import type * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

/** The served URL of a file under `public/` (for example `assets/free/kenney/rock_tallA.glb`). */
export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`;
}

/** The parsed glTF at `path` (under `public/`), loaded once. */
export function loadGltf(path: string): Promise<GLTF> {
  let p = cache.get(path);
  if (!p) {
    p = loader.loadAsync(assetUrl(path));
    cache.set(path, p);
    p.catch(() => cache.delete(path)); // a failed load can be tried again
  }
  return p;
}

/** The scene of the glTF at `path`. Clone it before placing it: the cached scene is shared. */
export async function loadModel(path: string): Promise<THREE.Group> {
  return (await loadGltf(path)).scene;
}
