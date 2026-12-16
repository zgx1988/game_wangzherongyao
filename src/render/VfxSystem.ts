import * as THREE from 'three';
import { GameEvent, GroundZoneState, ProjectileState } from '../sim/types';
import { createGlowTexture, createRuneRingTexture } from './Textures';

interface TransientEffect {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number, dt: number) => void;
}

function createSlashShaderMaterial(coreColor: THREE.Color, outerColor: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uProgress: { value: 0 },
      uCoreColor: { value: coreColor },
      uOuterColor: { value: outerColor },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uCoreColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      void main() {
        // vUv.x = sweep angle 0..1, vUv.y = radial inner(0)..outer(1)
        float radial = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float tipFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float sweepFront = smoothstep(uProgress * 1.15 - 0.55, uProgress * 1.15, vUv.x);
        float tailCut = 1.0 - smoothstep(uProgress * 1.35 + 0.05, uProgress * 1.35 + 0.25, vUv.x);
        float alpha = radial * tipFade * (1.0 - uProgress) * (0.45 + 0.55 * sweepFront * tailCut);
        float hotEdge = smoothstep(0.52, 0.85, vUv.y);
        vec3 col = mix(uOuterColor, uCoreColor, hotEdge) * 2.1;
        gl_FragColor = vec4(col, alpha * 1.15);
      }
    `,
  });
}

function createCurvedArcGeometry(innerR: number, outerR: number, arcRad: number, segs = 28): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = -arcRad * 0.5 + u * arcRad;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Subtle vertical wave tilt for 3D cinematic depth
    const yLift = Math.sin(u * Math.PI) * 0.32;
    positions.push(sa * innerR, yLift * 0.4, ca * innerR);
    uvs.push(u, 0);
    positions.push(sa * outerR, yLift, ca * outerR);
    uvs.push(u, 1);
    if (i < segs) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class VfxSystem {
  public group = new THREE.Group();
  private effects: TransientEffect[] = [];
  private projectileMeshes = new Map<string, THREE.Group>();
  private zoneMeshes = new Map<string, THREE.Group>();
  private trailTimer = 0;

  private glowTex = createGlowTexture();
  private runeTex = createRuneRingTexture();

  public spawnEventVfx(ev: GameEvent): void {
    if (ev.type !== 'vfx' && ev.type !== 'level_up') return;
    const x = ev.x ?? 80;
    const z = ev.z ?? 80;
    const color = new THREE.Color(ev.color || '#38bdf8');

    if (ev.type === 'level_up') {
      this.spawnNestedPillar(x, z, 2.2, 10, 0xfef08a, 0xf59e0b, 0.85);
      this.spawnShockwave(x, z, 4.4, 0xfacc15, 0.65);
      this.spawnRisingSparks(x, z, 18, 0xfef08a, 3.0);
      return;
    }

    switch (ev.vfxKind) {
      case 'slash':
      case 'slash_true':
      case 'lubu_cleave':
      case 'lubu_cleave_true': {
        const isBig = ev.vfxKind.startsWith('lubu');
        const isTrue = ev.vfxKind.includes('true');
        const rad = ev.radius || (isBig ? 7.6 : 4.2);
        const arcRad = isBig ? Math.PI * 1.15 : Math.PI * 0.85;
        const geo = createCurvedArcGeometry(rad * 0.34, rad, arcRad, 30);
        const coreCol = isTrue ? new THREE.Color(0xffffff) : new THREE.Color(0xfffbeb);
        const outerCol = isTrue ? new THREE.Color(0xf43f5e) : color;
        const mat = createSlashShaderMaterial(coreCol, outerCol);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, 1.45, z);
        mesh.rotation.y = ev.angle || 0;
        this.addEffect(mesh, isBig ? 0.36 : 0.26, (t) => {
          mat.uniforms.uProgress.value = t;
          mesh.scale.setScalar(0.88 + t * 0.25);
        });
        // Add crisp radial sparks along the blade sweep!
        this.spawnParticleBurst(
          x + Math.sin(ev.angle || 0) * (rad * 0.6),
          z + Math.cos(ev.angle || 0) * (rad * 0.6),
          isBig ? 18 : 8,
          outerCol.getHex(),
          isBig ? 5.2 : 2.6
        );
        break;
      }

      case 'arthur_s1_hit': {
        this.spawnNestedPillar(x, z, 1.5, 9, 0xffffff, 0xfacc15, 0.42);
        this.spawnShockwave(x, z, 3.6, 0xfacc15, 0.4);
        this.spawnParticleBurst(x, z, 16, 0xfef08a, 4.0);
        break;
      }

      case 'holy_slam': {
        // Giant Glowing Judgment Greatsword plunging from the sky!
        const r = ev.radius || 5.0;
        const swordGrp = new THREE.Group();
        swordGrp.position.set(x, 14, z);
        const bladeMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 7.5, 0.24), bladeMat);
        const guard = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.48, 0.45), bladeMat);
        guard.position.y = 3.2;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.8, 4), bladeMat);
        tip.rotation.x = Math.PI;
        tip.position.y = -4.6;
        swordGrp.add(blade, guard, tip);

        this.addEffect(swordGrp, 0.85, (t) => {
          const drop = Math.min(1, t * 3.8);
          swordGrp.position.y = 14 - drop * 9.8;
          bladeMat.opacity = t < 0.6 ? 0.95 : (1 - (t - 0.6) / 0.4) * 0.95;
        });

        this.spawnNestedPillar(x, z, r * 0.55, 14, 0xffffff, 0xfbbf24, 0.68);
        this.spawnShockwave(x, z, r * 1.4, 0xfacc15, 0.72);
        this.spawnParticleBurst(x, z, 28, 0xfde047, r * 1.2);
        break;
      }

      case 'lubu_ult_land': {
        // 魔神降世: 8 Towering Crimson Energy Halberds bursting up in a Demon Ring!
        const r = ev.radius || 7.6;
        const ringGrp = new THREE.Group();
        ringGrp.position.set(x, 0, z);
        const spireMat = new THREE.MeshBasicMaterial({
          color: 0xf43f5e,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 5.2, 4), spireMat);
          spire.position.set(Math.cos(a) * r * 0.88, 2.4, Math.sin(a) * r * 0.88);
          spire.rotation.z = -Math.cos(a) * 0.25;
          spire.rotation.x = Math.sin(a) * 0.25;
          ringGrp.add(spire);
        }
        this.addEffect(ringGrp, 1.15, (t) => {
          const pop = Math.min(1, t * 5);
          ringGrp.scale.set(1, pop, 1);
          spireMat.opacity = t < 0.5 ? 0.92 : (1 - (t - 0.5) / 0.5) * 0.92;
        });
        this.spawnNestedPillar(x, z, r * 0.45, 16, 0xffffff, 0xe11d48, 0.72);
        this.spawnShockwave(x, z, r * 1.35, 0xf43f5e, 0.78);
        this.spawnParticleBurst(x, z, 34, 0xfb7185, r * 1.25);
        break;
      }

      case 'libai_dash': {
        const tx = ev.targetX ?? x;
        const tz = ev.targetZ ?? z;
        const len = Math.hypot(tx - x, tz - z) || 1;
        const grp = new THREE.Group();
        const geo = new THREE.PlaneGeometry(2.1, len);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const streak = new THREE.Mesh(geo, mat);
        streak.position.set((x + tx) / 2, 1.3, (z + tz) / 2);
        streak.rotation.y = Math.atan2(tx - x, tz - z);
        grp.add(streak);
        this.addEffect(grp, 0.44, (t) => {
          mat.opacity = (1 - t) * 0.92;
          streak.scale.x = 1 - t * 0.65;
        });
        this.spawnShockwave(tx, tz, 3.2, 0x38bdf8, 0.4);
        this.spawnParticleBurst(tx, tz, 14, 0x7dd3fc, 3.5);
        break;
      }

      case 'libai_ult': {
        // 青莲剑歌: 12 Criss-crossing Blazing Sword-Chi Beams + Blooming Azure Lotus!
        const r = ev.radius || 7.2;
        const stormGrp = new THREE.Group();
        stormGrp.position.set(x, 1.5, z);
        const beamMats: THREE.MeshBasicMaterial[] = [];
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + (i % 3) * 0.25;
          const m = new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? 0xffffff : 0x38bdf8,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          });
          beamMats.push(m);
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, r * 2.05), m);
          beam.position.set((Math.cos(a) * r) * 0.18, (i % 4) * 0.35 - 0.3, (Math.sin(a) * r) * 0.18);
          beam.rotation.y = a;
          beam.rotation.x = ((i % 3) - 1) * 0.18;
          stormGrp.add(beam);
        }
        this.addEffect(stormGrp, 0.88, (t) => {
          stormGrp.rotation.y = t * 2.4;
          const fade = Math.sin(t * Math.PI);
          beamMats.forEach((m, idx) => {
            m.opacity = fade * (0.65 + 0.35 * Math.sin(t * 28 + idx));
          });
        });
        this.spawnShockwave(x, z, r * 1.25, 0x38bdf8, 0.85);
        this.spawnRisingSparks(x, z, 28, 0x7dd3fc, r);
        break;
      }

      case 'solar_pillar':
      case 'smite': {
        const r = ev.radius || 4.2;
        this.spawnNestedPillar(x, z, r * 0.55, 16, 0xffffff, color.getHex(), 0.56);
        this.spawnShockwave(x, z, r * 1.15, color.getHex(), 0.52);
        this.spawnParticleBurst(x, z, 20, color.getHex(), r);
        break;
      }

      case 'phoenix_boom':
      case 'turret_explode': {
        const r = ev.radius || 6.0;
        // Expanding fiery sphere nova + double shockwaves + embers!
        const novaMat = new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const nova = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), novaMat);
        nova.position.set(x, 1.8, z);
        this.addEffect(nova, 0.55, (t) => {
          nova.scale.setScalar(0.6 + r * 0.85 * Math.pow(t, 0.45));
          novaMat.opacity = (1 - t) * 0.88;
        });
        this.spawnNestedPillar(x, z, r * 0.45, 14, 0xffffff, 0xf97316, 0.6);
        this.spawnShockwave(x, z, r * 1.45, 0xfbbf24, 0.72);
        this.spawnParticleBurst(x, z, 36, 0xfb923c, r * 1.35);
        break;
      }

      case 'heal_pulse':
      case 'sanctuary': {
        const r = ev.radius || 8.5;
        this.spawnShockwave(x, z, r, color.getHex(), 0.7);
        this.spawnRisingSparks(x, z, 18, color.getHex(), r * 0.85);
        break;
      }

      case 'lubu_ult_warn':
      case 'libai_ring': {
        this.spawnShockwave(x, z, ev.radius || 6.8, color.getHex(), 0.68);
        break;
      }

      case 'fountain_laser':
      case 'soul_siphon': {
        const tx = ev.targetX ?? x;
        const tz = ev.targetZ ?? z;
        const len = Math.hypot(tx - x, tz - z) || 1;
        const beamMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, len, 8), beamMat);
        cyl.rotation.x = Math.PI / 2;
        const holder = new THREE.Group();
        holder.position.set((x + tx) / 2, 1.9, (z + tz) / 2);
        holder.rotation.y = Math.atan2(tx - x, tz - z);
        holder.add(cyl);
        this.addEffect(holder, 0.34, (t) => {
          beamMat.opacity = 1 - t;
          cyl.scale.set(1 - t * 0.6, 1, 1 - t * 0.6);
        });
        break;
      }

      default: {
        this.spawnShockwave(x, z, ev.radius || 2.8, color.getHex(), 0.42);
        this.spawnParticleBurst(x, z, 12, color.getHex(), 3.0);
        break;
      }
    }
  }

  private spawnShockwave(x: number, z: number, maxRadius: number, colorHex: number, dur: number): void {
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.runeTex,
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.24, z);
    this.addEffect(mesh, dur, (t) => {
      const s = 0.4 + maxRadius * Math.pow(t, 0.5);
      mesh.scale.setScalar(s);
      mesh.rotation.y = t * 1.6;
      mat.opacity = (1 - t) * 0.95;
    });
  }

  private spawnNestedPillar(
    x: number,
    z: number,
    radius: number,
    height: number,
    innerHex: number,
    outerHex: number,
    dur: number
  ): void {
    const grp = new THREE.Group();
    grp.position.set(x, height * 0.5, z);
    const mOuter = new THREE.MeshBasicMaterial({
      color: outerHex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mInner = new THREE.MeshBasicMaterial({
      color: innerHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    grp.add(
      new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.65, radius, height, 14, 1, true), mOuter),
      new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.28, radius * 0.42, height, 10, 1, true), mInner)
    );
    this.addEffect(grp, dur, (t) => {
      const s = 1 - t * 0.6;
      grp.scale.set(s, 1, s);
      mOuter.opacity = (1 - t) * 0.72;
      mInner.opacity = (1 - t) * 0.95;
    });
  }

  private spawnParticleBurst(x: number, z: number, count: number, colorHex: number, spread: number): void {
    const grp = new THREE.Group();
    grp.position.set(x, 1.35, z);
    const dirs: THREE.Vector3[] = [];
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: colorHex,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar(0.75 + Math.random() * 0.75);
      const a = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.85) * spread;
      dirs.push(new THREE.Vector3(Math.cos(a) * spd, 1.8 + Math.random() * 4.2, Math.sin(a) * spd));
      grp.add(sp);
    }
    this.addEffect(grp, 0.56, (t, dt) => {
      grp.children.forEach((c, idx) => {
        const v = dirs[idx];
        c.position.addScaledVector(v, dt * 2.2);
        v.y -= 9.0 * dt;
      });
      mat.opacity = 1 - t;
    });
  }

  private spawnRisingSparks(x: number, z: number, count: number, colorHex: number, radius: number): void {
    const grp = new THREE.Group();
    grp.position.set(x, 0.3, z);
    const speeds: number[] = [];
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(mat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      sp.position.set(Math.cos(a) * r, Math.random() * 1.2, Math.sin(a) * r);
      sp.scale.setScalar(0.65 + Math.random() * 0.65);
      speeds.push(3.5 + Math.random() * 3.5);
      grp.add(sp);
    }
    this.addEffect(grp, 0.85, (t, dt) => {
      grp.children.forEach((c, idx) => {
        c.position.y += speeds[idx] * dt;
      });
      mat.opacity = (1 - t) * 0.95;
    });
  }

  private spawnTrailDot(x: number, y: number, z: number, colorHex: number, size: number): void {
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.setScalar(size);
    this.addEffect(sp, 0.24, (t) => {
      mat.opacity = (1 - t) * 0.85;
      sp.scale.setScalar(size * (1 - t * 0.7));
    });
  }

  private addEffect(mesh: THREE.Object3D, duration: number, update: (t: number, dt: number) => void): void {
    this.group.add(mesh);
    this.effects.push({ mesh, age: 0, duration, update });
  }

  public syncState(
    projectiles: ProjectileState[],
    zones: GroundZoneState[],
    dt: number,
    elapsed: number
  ): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const ef = this.effects[i];
      ef.age += dt;
      const t = Math.min(1, ef.age / ef.duration);
      ef.update(t, dt);
      if (ef.age >= ef.duration) {
        this.group.remove(ef.mesh);
        this.effects.splice(i, 1);
      }
    }

    this.trailTimer += dt;
    const emitTrails = this.trailTimer >= 0.04;
    if (emitTrails) this.trailTimer = 0;

    // Sync Projectiles + Luminous Comet Trails!
    const activeProjIds = new Set<string>();
    for (const p of projectiles) {
      activeProjIds.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        mesh = this.createProjectileMesh(p);
        this.projectileMeshes.set(p.id, mesh);
        this.group.add(mesh);
      }
      const py = p.kind === 'houyi_ult' ? 2.2 : 1.65;
      mesh.position.set(p.x, py, p.z);
      if (Math.hypot(p.vx, p.vz) > 0.1) {
        mesh.rotation.y = Math.atan2(p.vx, p.vz);
      }
      // Flap phoenix wings dynamically!
      if (p.kind === 'houyi_ult' && mesh.children.length >= 3) {
        const flap = Math.sin(elapsed * 22) * 0.32;
        mesh.children[1].rotation.z = flap;
        mesh.children[2].rotation.z = -flap;
      }
      if (emitTrails && p.kind !== 'minion_orb') {
        const trailSize = p.kind === 'houyi_ult' ? 3.8 : p.kind === 'turret_orb' ? 2.2 : 1.45;
        this.spawnTrailDot(p.x, py, p.z, new THREE.Color(p.color).getHex(), trailSize);
      }
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.group.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }

    // Sync Ground Zones with 3D Floating Swords / Energy Pillars!
    const activeZoneIds = new Set<string>();
    for (const z of zones) {
      activeZoneIds.add(z.id);
      let grp = this.zoneMeshes.get(z.id);
      if (!grp) {
        grp = this.createZoneMesh(z);
        this.zoneMeshes.set(z.id, grp);
        this.group.add(grp);
      }
      grp.position.set(z.x, 0.22, z.z);
      grp.rotation.y = elapsed * (z.kind === 'libai_s2' ? -1.1 : 0.8);
    }
    for (const [id, grp] of this.zoneMeshes.entries()) {
      if (!activeZoneIds.has(id)) {
        this.group.remove(grp);
        this.zoneMeshes.delete(id);
      }
    }
  }

  private createZoneMesh(z: GroundZoneState): THREE.Group {
    const grp = new THREE.Group();
    const col = new THREE.Color(z.color);
    const geo = new THREE.PlaneGeometry(z.radius * 2, z.radius * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.runeTex,
      color: col,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    grp.add(new THREE.Mesh(geo, mat));

    // Li Bai S2: 5 Floating Glowing Jade Spirit Swords orbiting the calligraphy ring!
    if (z.kind === 'libai_s2') {
      const swMat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.85, 0.06), swMat);
        blade.position.set(Math.cos(a) * z.radius * 0.92, 1.4, Math.sin(a) * z.radius * 0.92);
        blade.rotation.y = -a;
        grp.add(blade);
      }
    }
    return grp;
  }

  private createProjectileMesh(p: ProjectileState): THREE.Group {
    const g = new THREE.Group();
    const col = new THREE.Color(p.color);
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.98,
      toneMapped: false,
    });
    const whiteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });

    if (p.kind === 'houyi_ult') {
      // Blazing Sculpted Golden Sunbird Phoenix!
      const body = new THREE.Mesh(new THREE.ConeGeometry(1.15, 4.0, 6), whiteMat);
      body.rotation.x = Math.PI / 2;
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 1.65), mat);
      wingL.position.set(-1.9, 0, -0.2);
      wingL.rotation.y = 0.35;
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 1.65), mat);
      wingR.position.set(1.9, 0, -0.2);
      wingR.rotation.y = -0.35;
      g.add(body, wingL, wingR);
    } else if (p.kind === 'daji_s1') {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.32, 8, 18, Math.PI * 0.9), mat);
      arc.rotation.x = Math.PI / 2;
      arc.rotation.z = -Math.PI * 0.45;
      const innerArc = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.14, 6, 18, Math.PI * 0.85), whiteMat);
      innerArc.rotation.x = Math.PI / 2;
      innerArc.rotation.z = -Math.PI * 0.42;
      g.add(arc, innerArc);
    } else if (p.kind === 'arrow') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), whiteMat);
      shaft.rotation.x = Math.PI / 2;
      g.add(shaft);
    } else {
      const r = p.kind === 'turret_orb' ? 0.72 : 0.48;
      g.add(
        new THREE.Mesh(new THREE.OctahedronGeometry(r, 1), mat),
        new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.55, 0), whiteMat)
      );
    }

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: col,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    halo.scale.setScalar(p.kind === 'houyi_ult' ? 9.5 : p.kind === 'turret_orb' ? 3.8 : 2.6);
    g.add(halo);
    return g;
  }
}
