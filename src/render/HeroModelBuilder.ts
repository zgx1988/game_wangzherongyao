import * as THREE from 'three';
import { HeroId, MinionType, MonsterType, Team } from '../sim/types';
import { RigName, cloneRigInstance, getCachedRig, loadRigGltf } from './HeroAssetLoader';

export interface ArticulatedModel {
  root: THREE.Group;
  body: THREE.Group;
  heroId: HeroId;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
  currentAction: string;
  rigLoaded: boolean;
  orbitGroup?: THREE.Group;
  enchantGlow?: THREE.Object3D;
  tailsOrHalo?: THREE.Object3D;
  hitFlashTimer: number;
  baseEmissive: Map<THREE.MeshStandardMaterial, { color: THREE.Color; intensity: number }>;
}

const HERO_RIG_MAP: Record<HeroId, RigName> = {
  arthur: 'Knight',
  zhangfei: 'Knight',
  lubu: 'Barbarian',
  guanyu: 'Barbarian',
  zhaoyun: 'Knight',
  libai: 'Rogue',
  lanling: 'Rogue_Hooded',
  daji: 'Mage',
  zhugeliang: 'Mage',
  houyi: 'Rogue_Hooded',
  sunshangxiang: 'Rogue',
  caiwenji: 'Mage',
};

function matMetal(color: number, roughness = 0.25, metalness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function matCloth(color: number, roughness = 0.65): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.08 });
}

function matGlow(color: number, intensity = 2.4): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.14,
    metalness: 0.15,
    toneMapped: false, // triggers crisp selective UnrealBloom!
  });
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function hideNodes(root: THREE.Object3D, names: string[]): void {
  const set = new Set(names);
  root.traverse((obj) => {
    if (set.has(obj.name)) obj.visible = false;
  });
}

function tintRigMaterials(
  rig: THREE.Object3D,
  tintHex: number,
  mixFactor: number,
  metalBoost: number,
  roughness: number,
  emissiveHex?: number,
  emissiveIntensity = 0.08
): void {
  const tint = new THREE.Color(tintHex);
  rig.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.color.lerp(tint, mixFactor);
        m.metalness = Math.min(0.88, (m.metalness || 0.1) + metalBoost);
        m.roughness = roughness;
        if (emissiveHex !== undefined) {
          m.emissive = new THREE.Color(emissiveHex);
          m.emissiveIntensity = emissiveIntensity;
        }
        m.needsUpdate = true;
      }
    }
  });
}

function decorateHeroRig(model: ArticulatedModel, rig: THREE.Object3D): void {
  const heroId = model.heroId;
  const handR = rig.getObjectByName('handslot.r');
  const handL = rig.getObjectByName('handslot.l');
  const headBone = rig.getObjectByName('head');
  const chestBone = rig.getObjectByName('chest');
  const hipsBone = rig.getObjectByName('hips');

  if (heroId === 'arthur') {
    // === 圣光骑士 · 亚历克斯 (Golden-Royal Paladin + Glowing Holy Greatsword & Orbiting Shields) ===
    hideNodes(rig, ['1H_Sword', '1H_Sword_Offhand', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield']);
    tintRigMaterials(rig, 0xfbbf24, 0.34, 0.38, 0.32, 0x3b82f6, 0.12);

    // Radiant golden energy edge along 2H_Sword
    const sw = rig.getObjectByName('2H_Sword');
    if (sw) {
      const auraBlade = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 1.35, 0.08),
        matGlow(0xfef08a, 2.5)
      );
      auraBlade.position.set(0, 0.85, 0);
      sw.add(auraBlade);
    }

    // Winged Holy Crown Halo on head
    if (headBone) {
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 8, 24), matGlow(0xfacc15, 2.2));
      crown.position.set(0, 0.72, -0.05);
      crown.rotation.x = Math.PI * 0.42;
      headBone.add(crown);
    }

    // 3 Sculpted Orbiting Holy Shields (visible during S2!)
    const orbitGroup = new THREE.Group();
    orbitGroup.position.y = 1.5;
    orbitGroup.visible = false;
    const shieldGold = matMetal(0xfacc15, 0.2, 0.85);
    const shieldCore = matGlow(0x60a5fa, 2.6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const sh = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 0.14, 6), shieldGold);
      plate.rotation.x = Math.PI / 2;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), shieldCore);
      gem.position.z = 0.08;
      sh.add(plate, gem);
      sh.position.set(Math.cos(a) * 3.8, 0, Math.sin(a) * 3.8);
      sh.rotation.y = -a + Math.PI / 2;
      orbitGroup.add(sh);
    }
    model.root.add(orbitGroup);
    model.orbitGroup = orbitGroup;
  } else if (heroId === 'lubu') {
    // === 破军战神 · 骁勇 (Crimson-Obsidian Demon General + Fangtian Huaji Halberd & Twin Plumes!) ===
    hideNodes(rig, ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand', '2H_Axe', 'Barbarian_Round_Shield', 'Mug']);
    tintRigMaterials(rig, 0x991b1b, 0.48, 0.35, 0.34, 0xe11d48, 0.18);
    rig.scale.setScalar(1.12);

    // Towering Fangtian Huaji Crescent Halberd (方天画戟) attached to handslot.r!
    if (handR) {
      const halberd = new THREE.Group();
      halberd.rotation.x = Math.PI * 0.48;
      const obsidian = matMetal(0x1e1b4b, 0.28, 0.85);
      const bladeSteel = matMetal(0xf1f5f9, 0.16, 0.92);
      const demonGlow = matGlow(0xf43f5e, 2.8);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 2.9, 8), obsidian);
      shaft.position.y = 0.7;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 4), bladeSteel);
      tip.position.y = 2.45;
      const crescentR = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.075, 6, 16, Math.PI), demonGlow);
      crescentR.position.set(0.18, 1.98, 0);
      crescentR.rotation.z = -Math.PI / 2;
      const crescentL = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.065, 6, 16, Math.PI), demonGlow);
      crescentL.position.set(-0.18, 1.98, 0);
      crescentL.rotation.z = Math.PI / 2;
      halberd.add(shaft, tip, crescentR, crescentL);
      handR.add(halberd);
    }

    // Iconic Twin Pheasant Plumes Crown (紫金冠双翎!) attached to head!
    if (headBone) {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.34, 8), matMetal(0xf59e0b, 0.22, 0.88));
      crown.position.y = 0.68;
      headBone.add(crown);
      const plumeMat = matGlow(0xf43f5e, 2.4);
      for (const s of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(s * 0.14, 0.78, -0.05),
          new THREE.Vector3(s * 0.44, 1.48, -0.4),
          new THREE.Vector3(s * 0.68, 1.8, -1.05),
        ]);
        headBone.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.048, 6, false), plumeMat));
      }
    }

    // Demon True-Damage Enchantment Crown Ring
    const aura = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.08, 8, 28), matGlow(0xf43f5e, 2.8));
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 0.25;
    aura.visible = false;
    model.root.add(aura);
    model.enchantGlow = aura;
  } else if (heroId === 'libai') {
    // === 青莲剑仙 · 沧澜 (Flowing Azure-White Swordsman + Glowing Jade Spirit Sword & Wine Gourd) ===
    hideNodes(rig, ['1H_Crossbow', '2H_Crossbow', 'Knife', 'Knife_Offhand', 'Throwable']);
    tintRigMaterials(rig, 0xe0f2fe, 0.56, 0.15, 0.45, 0x0ea5e9, 0.16);

    // Radiant Azure Jade Spirit Sword (青莲灵剑) on handslot.r!
    if (handR) {
      const sword = new THREE.Group();
      sword.rotation.x = Math.PI * 0.48;
      const silver = matMetal(0xe2e8f0, 0.18, 0.9);
      const jadeGlow = matGlow(0x38bdf8, 2.9);
      const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8), silver);
      const guard = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), jadeGlow);
      guard.scale.set(1.9, 0.45, 0.55);
      guard.position.y = 0.2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.095, 1.85, 0.035), jadeGlow);
      blade.position.y = 1.15;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 4), jadeGlow);
      tip.position.y = 2.2;
      sword.add(hilt, guard, blade, tip);
      handR.add(sword);
    }

    // Floating Azure Lotus Halo & Golden Wine Gourd on chest/hips!
    if (chestBone) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.045, 8, 28), matGlow(0x7dd3fc, 2.4));
      halo.position.set(0, 0.35, -0.45);
      chestBone.add(halo);
      model.tailsOrHalo = halo;
    }
    if (hipsBone) {
      const gourd = new THREE.Group();
      gourd.position.set(-0.46, 0.1, 0.15);
      const gMat = matMetal(0xd97706, 0.3, 0.55);
      gourd.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), gMat));
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), gMat);
      top.position.y = 0.2;
      gourd.add(top);
      hipsBone.add(gourd);
    }
  } else if (heroId === 'daji') {
    // === 九尾灵狐 · 苏璃 (Crimson-Gold Fox Spirit + Fox Ears + 5 Glowing Fluffy Spirit Tails!) ===
    hideNodes(rig, ['Mage_Hat', '2H_Staff', 'Spellbook', 'Spellbook_open']);
    tintRigMaterials(rig, 0xf43f5e, 0.52, 0.12, 0.46, 0xfb7185, 0.16);

    const pinkGlow = matGlow(0xf472b6, 2.7);
    if (handR) {
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), pinkGlow);
      orb.position.set(0, 0.55, 0.1);
      handR.add(orb);
    }

    // Twin Fox Ears on head!
    if (headBone) {
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.48, 5), matCloth(0xe11d48, 0.5));
        ear.position.set(s * 0.24, 0.78, 0.04);
        ear.rotation.z = -s * 0.26;
        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 4), matGlow(0xfda4af, 1.8));
        inner.position.set(s * 0.24, 0.76, 0.1);
        inner.rotation.z = -s * 0.26;
        headBone.add(ear, inner);
      }
    }

    // 5 Luminous Fanning Spirit Fox Tails attached to hips!
    if (hipsBone) {
      const tailGroup = new THREE.Group();
      tailGroup.position.set(0, 0.15, -0.32);
      const furMat = new THREE.MeshStandardMaterial({
        color: 0xffe4e6,
        emissive: 0xf472b6,
        emissiveIntensity: 0.75,
        roughness: 0.45,
      });
      for (let t = -2; t <= 2; t++) {
        const tail = new THREE.Group();
        tail.rotation.y = t * 0.36;
        tail.rotation.x = -0.58 - Math.abs(t) * 0.1;
        const seg = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), furMat);
        seg.scale.set(0.85, 1.95, 0.85);
        seg.position.set(0, 0.45, -0.32);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.58, 7), pinkGlow);
        tip.position.set(0, 1.05, -0.48);
        tip.rotation.x = -0.2;
        tail.add(seg, tip);
        tailGroup.add(tail);
      }
      hipsBone.add(tailGroup);
      model.tailsOrHalo = tailGroup;
    }
  } else if (heroId === 'houyi') {
    // === 逐日神射 · 羿风 (Radiant Solar Archer + Curved Golden Solar Bow & Blazing Sun Halo!) ===
    hideNodes(rig, ['Knife', 'Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Throwable']);
    tintRigMaterials(rig, 0xf59e0b, 0.48, 0.35, 0.34, 0xf97316, 0.16);

    const solarGlow = matGlow(0xfde047, 2.8);
    if (handL) {
      const bow = new THREE.Group();
      bow.position.set(0, 0.12, 0.25);
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.85, 0.065, 8, 22, Math.PI * 1.18),
        matMetal(0xf59e0b, 0.22, 0.85)
      );
      arc.rotation.z = -Math.PI * 0.58;
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.58, 6), solarGlow);
      str.position.x = -0.18;
      const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 6), solarGlow);
      arrow.rotation.x = Math.PI / 2;
      arrow.position.z = 0.22;
      bow.add(arc, str, arrow);
      handL.add(bow);
    }

    if (chestBone) {
      const sunHalo = new THREE.Group();
      sunHalo.position.set(0, 0.42, -0.46);
      sunHalo.add(new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.055, 8, 28), solarGlow));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ray = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 4), solarGlow);
        ray.position.set(Math.cos(a) * 0.92, Math.sin(a) * 0.92, 0);
        ray.rotation.z = a - Math.PI / 2;
        sunHalo.add(ray);
      }
      chestBone.add(sunHalo);
      model.tailsOrHalo = sunHalo;
    }
  } else if (heroId === 'zhangfei') {
    // === 玄甲壁垒 · 岳山 (Heavy Obsidian-Gold Fortress Tank with Giant Tower Shield & War Hammer) ===
    hideNodes(rig, ['1H_Sword', '1H_Sword_Offhand', '2H_Sword', 'Badge_Shield', 'Round_Shield', 'Spike_Shield']);
    tintRigMaterials(rig, 0x334155, 0.52, 0.45, 0.34, 0xf59e0b, 0.14);
    rig.scale.setScalar(1.16);
    if (handR) {
      const hammer = new THREE.Group();
      hammer.rotation.x = Math.PI * 0.45;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 2.0, 8), matMetal(0x1e293b, 0.35, 0.8));
      shaft.position.y = 0.65;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.45, 0.45), matMetal(0x475569, 0.25, 0.85));
      head.position.y = 1.65;
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.48), matGlow(0xf59e0b, 2.5));
      core.position.y = 1.65;
      hammer.add(shaft, head, core);
      handR.add(hammer);
    }
  } else if (heroId === 'zhaoyun') {
    // === 龙胆银枪 · 子龙 (Sapphire-Silver Dragon Knight with Glowing Silver Dragon Spear!) ===
    hideNodes(rig, ['1H_Sword', '1H_Sword_Offhand', '2H_Sword', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield']);
    tintRigMaterials(rig, 0x3b82f6, 0.45, 0.42, 0.28, 0x60a5fa, 0.18);
    if (handR) {
      const spear = new THREE.Group();
      spear.rotation.x = Math.PI * 0.48;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 2.8, 8), matMetal(0xe2e8f0, 0.18, 0.92));
      shaft.position.y = 0.7;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.75, 4), matGlow(0x60a5fa, 2.8));
      tip.position.y = 2.42;
      const tassel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 6, 12), matGlow(0x38bdf8, 2.2));
      tassel.rotation.x = Math.PI / 2;
      tassel.position.y = 2.0;
      spear.add(shaft, tip, tassel);
      handR.add(spear);
    }
  } else if (heroId === 'guanyu') {
    // === 武圣战骑 · 云长 (Emerald-Gold Imperial Warlord with Green Dragon Crescent Blade!) ===
    hideNodes(rig, ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand', '2H_Axe', 'Barbarian_Round_Shield', 'Mug']);
    tintRigMaterials(rig, 0x15803d, 0.54, 0.36, 0.32, 0x22c55e, 0.16);
    rig.scale.setScalar(1.1);
    if (handR) {
      const glaive = new THREE.Group();
      glaive.rotation.x = Math.PI * 0.48;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 2.85, 8), matMetal(0xd97706, 0.28, 0.82));
      shaft.position.y = 0.72;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.15, 0.06), matGlow(0x4ade80, 2.7));
      blade.position.set(0.1, 2.35, 0);
      blade.rotation.z = -0.15;
      glaive.add(shaft, blade);
      handR.add(glaive);
    }
    if (chestBone) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.05, 8, 28), matGlow(0x4ade80, 2.3));
      halo.position.set(0, 0.4, -0.48);
      chestBone.add(halo);
      model.tailsOrHalo = halo;
    }
  } else if (heroId === 'zhugeliang') {
    // === 星象军师 · 孔明 (Indigo-Silver Strategist with Glowing Fan & 5 Orbiting Starlight Orbs!) ===
    hideNodes(rig, ['Mage_Hat', '2H_Staff', 'Spellbook', 'Spellbook_open']);
    tintRigMaterials(rig, 0x4f46e5, 0.54, 0.22, 0.4, 0x818cf8, 0.2);
    if (handR) {
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.08, 0.05, 7, 1, false, 0, Math.PI * 0.8), matGlow(0xa5b4fc, 2.5));
      fan.position.set(0, 0.4, 0.2);
      fan.rotation.x = Math.PI * 0.5;
      handR.add(fan);
    }
    if (chestBone) {
      const orbs = new THREE.Group();
      orbs.position.set(0, 0.45, -0.45);
      const orbMat = matGlow(0x818cf8, 2.8);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), orbMat);
        o.position.set(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0);
        orbs.add(o);
      }
      chestBone.add(orbs);
      model.tailsOrHalo = orbs;
    }
  } else if (heroId === 'sunshangxiang') {
    // === 赤焰炮姬 · 灵儿 (Crimson-Gold Gunner with Glowing Heavy Energy Cannon!) ===
    hideNodes(rig, ['Knife', 'Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Throwable']);
    tintRigMaterials(rig, 0xe11d48, 0.5, 0.28, 0.36, 0xfb7185, 0.16);
    if (handR) {
      const cannon = new THREE.Group();
      cannon.rotation.x = Math.PI * 0.5;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.55, 8), matMetal(0x991b1b, 0.25, 0.82));
      body.position.y = 0.55;
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.06, 8, 16), matGlow(0xfbbf24, 2.9));
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.y = 1.32;
      cannon.add(body, muzzle);
      handR.add(cannon);
    }
  } else if (heroId === 'lanling') {
    // === 幽冥暗影 · 影刃 (Midnight-Violet Shadow Assassin with Dual Glowing Venom Daggers!) ===
    hideNodes(rig, ['1H_Crossbow', '2H_Crossbow', 'Throwable']);
    tintRigMaterials(rig, 0x4c1d95, 0.62, 0.25, 0.38, 0xa855f7, 0.22);
    const bladeGlow = matGlow(0xc084fc, 2.9);
    for (const h of [handR, handL]) {
      if (!h) continue;
      const dagger = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.04), bladeGlow);
      dagger.position.set(0, 0.55, 0.05);
      dagger.rotation.x = Math.PI * 0.45;
      h.add(dagger);
    }
  } else {
    // === 瑶光圣女 · 璃月 (Celestial Jade-Gold Healer + Floating Emerald Lotus Halo!) ===
    hideNodes(rig, ['Mage_Hat', '2H_Staff', 'Spellbook']);
    tintRigMaterials(rig, 0x14b8a6, 0.56, 0.18, 0.42, 0x5eead4, 0.18);

    const starGlow = matGlow(0x5eead4, 2.6);
    if (chestBone) {
      const halo = new THREE.Group();
      halo.position.set(0, 0.45, -0.45);
      halo.add(new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 8, 28), starGlow));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), matGlow(0xfef08a, 2.2));
        petal.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0);
        halo.add(petal);
      }
      chestBone.add(halo);
      model.tailsOrHalo = halo;
    }
  }

  // Record base emissive values for crisp hit-flash
  rig.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        model.baseEmissive.set(m, { color: m.emissive.clone(), intensity: m.emissiveIntensity });
      }
    }
  });
}

function attachRigToModel(model: ArticulatedModel, rigName: RigName): void {
  const gltf = getCachedRig(rigName);
  if (!gltf) return;

  // Clear placeholder
  while (model.body.children.length > 0) {
    model.body.remove(model.body.children[0]);
  }

  const { scene: rig, animations } = cloneRigInstance(gltf);
  // Scale KayKit rigs (~2.0 units tall) to bold Honor-of-Kings heroic stature (~3.6 units)
  rig.scale.setScalar(1.78);
  decorateHeroRig(model, rig);
  model.body.add(rig);

  // Set up AnimationMixer with mapped skeletal animations!
  const mixer = new THREE.AnimationMixer(rig);
  const clipByName = new Map(animations.map((c) => [c.name, c]));
  const pick = (...names: string[]) => {
    for (const n of names) {
      const c = clipByName.get(n);
      if (c) return c;
    }
    return animations[0];
  };

  const heroId = model.heroId;
  const idleClip =
    heroId === 'arthur' || heroId === 'lubu' || heroId === 'zhangfei' || heroId === 'zhaoyun' || heroId === 'guanyu'
      ? pick('2H_Melee_Idle', 'Idle')
      : pick('Idle');
  const runClip =
    heroId === 'lubu' || heroId === 'guanyu' ? pick('Running_B', 'Running_A') : pick('Running_A', 'Running_B');
  const attackClip =
    heroId === 'arthur' || heroId === 'guanyu'
      ? pick('2H_Melee_Attack_Slice', '1H_Melee_Attack_Slice_Diagonal')
      : heroId === 'lubu' || heroId === 'zhangfei'
      ? pick('2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice')
      : heroId === 'libai' || heroId === 'lanling' || heroId === 'zhaoyun'
      ? pick('Dualwield_Melee_Attack_Slice', '1H_Melee_Attack_Slice_Diagonal')
      : heroId === 'houyi' || heroId === 'sunshangxiang'
      ? pick('2H_Ranged_Shoot', '1H_Ranged_Shoot')
      : pick('Spellcast_Shoot', 'Spellcasting');
  const cast1Clip =
    heroId === 'libai' || heroId === 'zhaoyun' || heroId === 'sunshangxiang'
      ? pick('Dodge_Forward', '1H_Melee_Attack_Stab')
      : heroId === 'arthur' || heroId === 'lubu' || heroId === 'guanyu'
      ? pick('2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop')
      : pick('Spellcast_Shoot', 'Spellcast_Raise');
  const cast2Clip =
    heroId === 'arthur' || heroId === 'zhangfei'
      ? pick('2H_Melee_Attack_Spin', '2H_Melee_Attack_Slice')
      : pick('Spellcast_Raise', 'Spellcasting');
  const cast3Clip =
    heroId === 'lubu' || heroId === 'arthur' || heroId === 'zhaoyun' || heroId === 'guanyu'
      ? pick('Jump_Full_Short', '2H_Melee_Attack_Chop')
      : heroId === 'libai' || heroId === 'lanling'
      ? pick('2H_Melee_Attack_Spin', 'Dualwield_Melee_Attack_Slice')
      : pick('Spellcast_Long', 'Spellcast_Raise');
  const recallClip = pick('Cheer', 'Spellcast_Raise', 'Idle');
  const deathClip = pick('Death_A', 'Death_B');

  const reg = (key: string, clip: THREE.AnimationClip | undefined, loopOnce = false) => {
    if (!clip) return;
    const act = mixer.clipAction(clip);
    if (loopOnce) {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
    }
    model.actions[key] = act;
  };

  reg('idle', idleClip);
  reg('run', runClip);
  reg('attack', attackClip);
  reg('cast1', cast1Clip);
  reg('cast2', cast2Clip);
  reg('cast3', cast3Clip);
  reg('recall', recallClip);
  reg('dead', deathClip, true);

  model.mixer = mixer;
  model.rigLoaded = true;
  if (model.actions.idle) {
    model.actions.idle.play();
    model.currentAction = 'idle';
  }
}

export function buildHeroModel(heroId: HeroId): ArticulatedModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Brief glowing silhouette placeholder while GLB loads (~100ms)
  const placeholder = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.45, 1.2, 6, 12),
    matGlow(0x38bdf8, 1.2)
  );
  placeholder.position.y = 1.25;
  body.add(placeholder);

  const model: ArticulatedModel = {
    root,
    body,
    heroId,
    mixer: null,
    actions: {},
    currentAction: '',
    rigLoaded: false,
    hitFlashTimer: 0,
    baseEmissive: new Map(),
  };

  const rigName = HERO_RIG_MAP[heroId];
  if (getCachedRig(rigName)) {
    attachRigToModel(model, rigName);
  } else {
    loadRigGltf(rigName)
      .then(() => attachRigToModel(model, rigName))
      .catch(() => {});
  }

  return model;
}

export function triggerHeroHitFlash(model: ArticulatedModel): void {
  model.hitFlashTimer = 0.14;
}

export function animateHeroModel(
  model: ArticulatedModel,
  animState: string,
  elapsed: number,
  speedRatio: number,
  opts?: { arthurShields?: boolean; lubuEnchant?: boolean; knockup?: boolean; dt?: number }
): void {
  const dt = opts?.dt ?? 0.016;

  // Orbiting Arthur S2 shields
  if (model.orbitGroup) {
    model.orbitGroup.visible = Boolean(opts?.arthurShields);
    if (model.orbitGroup.visible) {
      model.orbitGroup.rotation.y = elapsed * 5.8;
    }
  }
  // Lu Bu Enchantment aura
  if (model.enchantGlow) {
    model.enchantGlow.visible = Boolean(opts?.lubuEnchant);
    if (model.enchantGlow.visible) {
      model.enchantGlow.rotation.z = elapsed * 2.8;
    }
  }
  // Swaying tails / rotating celestial halos
  if (model.tailsOrHalo) {
    if (model.heroId === 'daji') {
      model.tailsOrHalo.rotation.y = Math.sin(elapsed * 4.2) * 0.18;
    } else {
      model.tailsOrHalo.rotation.z = elapsed * 1.1;
    }
  }

  // Hit-flash emissive pulse
  if (model.hitFlashTimer > 0) {
    model.hitFlashTimer = Math.max(0, model.hitFlashTimer - dt);
    const flash = model.hitFlashTimer > 0;
    for (const [m, base] of model.baseEmissive.entries()) {
      if (flash) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 1.6;
      } else {
        m.emissive.copy(base.color);
        m.emissiveIntensity = base.intensity;
      }
    }
  }

  // Knockup vertical arc
  const knockY = opts?.knockup ? 2.4 + Math.sin(elapsed * 16) * 0.28 : 0;
  model.body.position.y = knockY;

  if (!model.mixer || !model.rigLoaded) return;

  // Map simulation animState -> skeletal action with smooth cross-fade!
  let targetKey = 'idle';
  if (animState === 'dead') targetKey = 'dead';
  else if (animState === 'cast3') targetKey = 'cast3';
  else if (animState === 'cast2') targetKey = 'cast2';
  else if (animState === 'cast1') targetKey = 'cast1';
  else if (animState === 'attack') targetKey = 'attack';
  else if (animState === 'recall') targetKey = 'recall';
  else if (animState === 'run' && speedRatio > 0.08) targetKey = 'run';

  if (targetKey !== model.currentAction && model.actions[targetKey]) {
    const prev = model.actions[model.currentAction];
    const next = model.actions[targetKey];
    next.reset();
    next.timeScale =
      targetKey === 'attack'
        ? 1.75
        : targetKey === 'run'
        ? 1.25
        : targetKey.startsWith('cast')
        ? 1.4
        : 1.0;
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, targetKey === 'dead' ? 0.12 : 0.16, false);
    }
    model.currentAction = targetKey;
  }

  model.mixer.update(dt);
}

// ==================== MINIONS & JUNGLE MONSTERS ====================

export function buildMinionModel(team: Team, type: MinionType): THREE.Group {
  const g = new THREE.Group();
  const teamCol = team === 'blue' ? 0x2563eb : 0xdc2626;
  const accent = team === 'blue' ? 0x60a5fa : 0xfb7185;
  const armorMat = matMetal(teamCol, 0.36, 0.72);
  const goldMat = matMetal(0xeab308, 0.25, 0.82);
  const glowMat = matGlow(accent, 1.9);

  if (type === 'cannon') {
    const cart = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, 1.6), matCloth(0x6b4423, 0.78));
    cart.position.y = 0.65;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.5, 8), matMetal(0x334155, 0.3, 0.85));
    barrel.rotation.x = Math.PI * 0.44;
    barrel.position.set(0, 1.18, 0.22);
    const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 6, 12), glowMat);
    muzzle.position.set(0, 1.32, 0.94);
    g.add(cart, barrel, muzzle);
    for (const sx of [-0.72, 0.72]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.14, 10), goldMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx, 0.45, 0);
      g.add(wheel);
    }
  } else if (type === 'vanguard') {
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 1), matMetal(0x4c1d95, 0.25, 0.78));
    body.position.y = 1.85;
    body.scale.set(0.9, 0.8, 1.4);
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 5), glowMat);
    crest.rotation.x = Math.PI * 0.4;
    crest.position.set(0, 2.25, 1.0);
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.85), glowMat);
      wing.position.set(s * 1.35, 2.0, 0);
      wing.rotation.z = s * 0.28;
      g.add(wing);
    }
    g.add(body, crest);
  } else {
    const scale = type === 'super' ? 1.48 : 1.0;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.15, 7), armorMat);
    body.position.y = 0.75;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), type === 'super' ? goldMat : armorMat);
    head.position.y = 1.5;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.2), glowMat);
    visor.position.set(0, 1.52, 0.26);
    g.add(body, head, visor);

    if (type === 'ranged') {
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.65, 6), armorMat);
      hat.position.y = 1.95;
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6), goldMat);
      staff.position.set(0.48, 1.05, 0.25);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), glowMat);
      orb.position.set(0.48, 1.95, 0.25);
      g.add(hat, staff, orb);
    } else {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.65), goldMat);
      shield.position.set(-0.52, 0.9, 0.22);
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.9, 6), goldMat);
      spear.position.set(0.5, 1.1, 0.28);
      spear.rotation.x = 0.4;
      g.add(shield, spear);
    }
    g.scale.setScalar(scale);
  }

  enableShadows(g);
  return g;
}

export function buildMonsterModel(type: MonsterType): THREE.Group {
  const g = new THREE.Group();

  if (type === 'red_buff' || type === 'blue_buff') {
    const isRed = type === 'red_buff';
    const rockCol = isRed ? 0x451a1a : 0x172554;
    const coreCol = isRed ? 0xf97316 : 0x38bdf8;
    const rockMat = matMetal(rockCol, 0.72, 0.28);
    const coreMat = matGlow(coreCol, 2.5);

    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), rockMat);
    torso.position.y = 2.15;
    torso.scale.set(1.15, 1.25, 0.95);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), coreMat);
    core.position.set(0, 2.2, 0.85);
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), rockMat);
    head.position.set(0, 3.6, 0.25);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.2), coreMat);
    eye.position.set(0, 3.65, 0.78);
    g.add(torso, core, head, eye);

    for (const s of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.72, 0), rockMat);
      shoulder.position.set(s * 1.65, 2.85, 0);
      const fist = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), rockMat);
      fist.position.set(s * 1.8, 1.3, 0.4);
      const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), coreMat);
      rune.position.set(s * 1.8, 2.05, 0.4);
      g.add(shoulder, fist, rune);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.08, 8, 28), coreMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.25;
    g.add(ring);
  } else if (type === 'tyrant' || type === 'overlord') {
    const isTyrant = type === 'tyrant';
    const bodyCol = isTyrant ? 0x3b0764 : 0x451a03;
    const glowCol = isTyrant ? 0xc084fc : 0xfbbf24;
    const scaleMat = matMetal(bodyCol, 0.3, 0.72);
    const glowMat = matGlow(glowCol, 2.6);

    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(1.9, 1), scaleMat);
    torso.scale.set(1.05, 0.9, 1.45);
    torso.position.y = 2.6;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 2.2, 8), scaleMat);
    neck.position.set(0, 4.1, 1.45);
    neck.rotation.x = 0.45;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.1, 6), scaleMat);
    head.rotation.x = Math.PI * 0.52;
    head.position.set(0, 4.95, 2.55);
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.3), glowMat);
    eyes.position.set(0, 5.15, 2.75);

    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.65, 5), glowMat);
      horn.position.set(s * 0.65, 5.65, 1.8);
      horn.rotation.set(-0.5, 0, -s * 0.35);
      g.add(horn);

      const wing = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 1.85), scaleMat);
      wing.position.set(s * 2.9, 3.6, 0.1);
      wing.rotation.z = s * 0.35;
      wing.rotation.y = -s * 0.2;
      const wingEdge = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.12, 0.25), glowMat);
      wingEdge.position.set(s * 2.9, 3.7, 0.95);
      wingEdge.rotation.z = s * 0.35;
      g.add(wing, wingEdge);
    }

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.72, 3.5, 6), scaleMat);
    tail.rotation.x = -Math.PI * 0.44;
    tail.position.set(0, 2.1, -2.7);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 8, 32), glowMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.25;
    g.add(torso, neck, head, eyes, tail, halo);
  } else {
    const col = type === 'river_spirit' ? 0x14b8a6 : type === 'wolf' ? 0x475569 : 0x9a3412;
    const accent = type === 'river_spirit' ? 0x5eead4 : type === 'wolf' ? 0x38bdf8 : 0xfb923c;
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 0), matMetal(col, 0.62, 0.25));
    body.scale.set(0.9, 0.85, 1.35);
    body.position.y = 1.1;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 6), matMetal(col, 0.55, 0.25));
    head.rotation.x = Math.PI * 0.5;
    head.position.set(0, 1.3, 1.25);
    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), matGlow(accent, 2.2));
    crest.position.set(0, 1.95, 0.2);
    g.add(body, head, crest);
  }

  enableShadows(g);
  return g;
}
