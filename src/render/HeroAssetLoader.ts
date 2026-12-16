import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export type RigName = 'Knight' | 'Barbarian' | 'Mage' | 'Rogue' | 'Rogue_Hooded';

const loader = new GLTFLoader();
const cache = new Map<RigName, Promise<GLTF>>();
const resolved = new Map<RigName, GLTF>();

export function loadRigGltf(name: RigName): Promise<GLTF> {
  const existing = cache.get(name);
  if (existing) return existing;
  const url = `./models/heroes/${name}.glb`;
  const p = new Promise<GLTF>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        resolved.set(name, gltf);
        resolve(gltf);
      },
      undefined,
      (err) => {
        cache.delete(name);
        reject(err);
      }
    );
  });
  cache.set(name, p);
  return p;
}

export function preloadAllHeroRigs(): Promise<void> {
  const names: RigName[] = ['Knight', 'Barbarian', 'Mage', 'Rogue', 'Rogue_Hooded'];
  return Promise.all(names.map((n) => loadRigGltf(n).catch(() => null))).then(() => {});
}

export function cloneRigInstance(gltf: GLTF): {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
} {
  const cloned = SkeletonUtils.clone(gltf.scene);
  // Clone materials so each hero can have distinct Eastern-fantasy tinting & hit-flash!
  cloned.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => m.clone());
      } else if (mesh.material) {
        mesh.material = mesh.material.clone();
      }
    }
  });
  return { scene: cloned, animations: gltf.animations };
}

export function getCachedRig(name: RigName): GLTF | undefined {
  return resolved.get(name);
}
