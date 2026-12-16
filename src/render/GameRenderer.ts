import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MAP_LANDMARKS, MAP_SIZE, RED_HERO_COLORS } from '../sim/constants';
import { HEROES } from '../sim/heroes';
import { GameEvent, HeroState, Team, WorldSnapshot } from '../sim/types';
import {
  ArticulatedModel,
  animateHeroModel,
  buildHeroModel,
  buildMinionModel,
  buildMonsterModel,
  triggerHeroHitFlash,
} from './HeroModelBuilder';
import { MapBuilder } from './MapBuilder';
import { createRuneRingTexture } from './Textures';
import { VfxSystem } from './VfxSystem';

interface FloatingPopup {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  size: number;
  age: number;
  dur: number;
}

interface RouteVisual {
  group: THREE.Group;
  line: THREE.Line;
  beacon: THREE.Mesh;
  dots: THREE.Group;
}

export class GameRenderer {
  private container: HTMLElement;
  public renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;

  private sunLight: THREE.DirectionalLight;
  public mapBuilder: MapBuilder;
  public vfx: VfxSystem;

  private heroModels = new Map<string, ArticulatedModel>();
  private heroPosLerp = new Map<string, { x: number; z: number; facing: number }>();
  private minionModels = new Map<string, THREE.Group>();
  private monsterModels = new Map<string, THREE.Group>();
  private routeVisuals = new Map<string, RouteVisual>();
  private heroUnderRings = new Map<string, THREE.Mesh>();

  private popups: FloatingPopup[] = [];

  // Default Honor-of-Kings tactical combat height (30), smoothly zoomable 16..145!
  public cameraTarget = new THREE.Vector3(58, 0, 182);
  public desiredTarget = new THREE.Vector3(58, 0, 182);
  public cameraZoom = 30; // 16 (close-up) .. 30 (default HoK combat) .. 145 (full panoramic)
  public desiredZoom = 30;
  public followHeroId: string | null = null; // null = Free Panoramic Pan!
  public showLandmarks = true;
  public flipForRed = false;
  public highQuality = true;

  private shakeTime = 0;
  private shakeAmp = 0;
  private runeTex = createRuneRingTexture();
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(container: HTMLElement, _localTeam: Team = 'red') {
    this.container = container;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1b29);
    this.scene.fog = new THREE.FogExp2(0x112536, 0.0016);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 1, 540);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;

    container.innerHTML = '';
    this.renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    container.appendChild(this.renderer.domElement);

    // 2D Overlay canvas for crisp 60fps HP bars, Landmark Codes, Route arrows & Damage numbers
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    container.appendChild(this.overlayCanvas);
    this.overlayCtx = this.overlayCanvas.getContext('2d')!;
    this.resizeOverlay(w, h);

    // Warm Golden Sunlight + Cool Sky Hemisphere Lighting
    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x263d2d, 0.92);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1cf, 2.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 200;
    const d = 56;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.mapBuilder = new MapBuilder();
    this.scene.add(this.mapBuilder.group);

    this.vfx = new VfxSystem();
    this.scene.add(this.vfx.group);

    // Selective UnrealBloom Post-Processing for glowing Honor-of-Kings sword arcs & spells!
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.52, 0.45, 0.85);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', this.onResize);
  }

  private resizeOverlay(w: number, h: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlayCanvas.width = Math.floor(w * dpr);
    this.overlayCanvas.height = Math.floor(h * dpr);
    this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.resizeOverlay(w, h);
  };

  public setQuality(high: boolean): void {
    this.highQuality = high;
    this.renderer.shadowMap.enabled = high;
    this.renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, 2) : 1);
  }

  // Panoramic Free-Pan Controls!
  public panByScreenDelta(dxPx: number, dyPx: number): void {
    this.followHeroId = null;
    const scale = this.cameraZoom * 0.0019;
    this.desiredTarget.x = Math.max(8, Math.min(MAP_SIZE - 8, this.desiredTarget.x - dxPx * scale));
    this.desiredTarget.z = Math.max(8, Math.min(MAP_SIZE - 8, this.desiredTarget.z - dyPx * scale * 1.25));
  }

  public panByWorld(dx: number, dz: number): void {
    this.followHeroId = null;
    this.desiredTarget.x = Math.max(8, Math.min(MAP_SIZE - 8, this.desiredTarget.x + dx));
    this.desiredTarget.z = Math.max(8, Math.min(MAP_SIZE - 8, this.desiredTarget.z + dz));
  }

  public jumpCameraTo(wx: number, wz: number): void {
    this.followHeroId = null;
    this.desiredTarget.set(
      Math.max(8, Math.min(MAP_SIZE - 8, wx)),
      0,
      Math.max(8, Math.min(MAP_SIZE - 8, wz))
    );
  }

  public zoomBy(delta: number): void {
    this.desiredZoom = Math.max(16, Math.min(148, this.desiredZoom + delta));
  }

  public setCombatView(): void {
    this.desiredZoom = 30;
  }

  public setPanoramicOverview(): void {
    this.followHeroId = null;
    this.desiredTarget.set(MAP_SIZE / 2, 0, MAP_SIZE / 2);
    this.desiredZoom = 122;
  }

  public setFollowHero(heroId: string | null): void {
    this.followHeroId = heroId;
    if (heroId) {
      this.desiredZoom = Math.min(this.desiredZoom, 28);
    }
  }

  public triggerShake(amp: number, dur: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  public screenToWorld(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const out = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, out)) {
      return { x: out.x, z: out.z };
    }
    return null;
  }

  public ingestEvents(events: GameEvent[], _localHeroId?: string): void {
    for (const ev of events) {
      this.vfx.spawnEventVfx(ev);
      if (ev.type === 'damage' && ev.x !== undefined && ev.z !== undefined && ev.value) {
        if (ev.unitId) {
          const hm = this.heroModels.get(ev.unitId);
          if (hm) triggerHeroHitFlash(hm);
        }
        const col =
          ev.damageType === 'true'
            ? '#ffffff'
            : ev.damageType === 'magic'
            ? '#d8b4fe'
            : ev.crit
            ? '#fb923c'
            : '#fef08a';
        this.popups.push({
          x: ev.x + (Math.random() - 0.5) * 1.1,
          y: 3.1,
          z: ev.z + (Math.random() - 0.5) * 1.1,
          text: ev.crit ? `暴击 ${ev.value}!` : `-${ev.value}`,
          color: col,
          size: ev.crit ? 17 : ev.damageType === 'true' ? 14 : 12,
          age: 0,
          dur: 0.72,
        });
      } else if (ev.type === 'heal' && ev.x !== undefined && ev.z !== undefined && ev.value) {
        this.popups.push({
          x: ev.x + (Math.random() - 0.5) * 0.8,
          y: 3.3,
          z: ev.z,
          text: `+${ev.value}`,
          color: '#4ade80',
          size: 12,
          age: 0,
          dur: 0.7,
        });
      } else if (ev.type === 'gold' && ev.x !== undefined && ev.z !== undefined && ev.value) {
        this.popups.push({
          x: ev.x,
          y: 2.8,
          z: ev.z,
          text: `+${ev.value}金`,
          color: '#fbbf24',
          size: 12,
          age: 0,
          dur: 0.9,
        });
      } else if (
        ev.type === 'vfx' &&
        (ev.vfxKind === 'holy_slam' ||
          ev.vfxKind === 'lubu_ult_land' ||
          ev.vfxKind === 'turret_explode' ||
          ev.vfxKind === 'phoenix_boom')
      ) {
        this.triggerShake(0.55, 0.28);
      } else if (ev.type === 'level_up' && ev.x !== undefined && ev.z !== undefined) {
        this.popups.push({
          x: ev.x,
          y: 4.0,
          z: ev.z,
          text: `Lv.${ev.value}!`,
          color: '#fde047',
          size: 16,
          age: 0,
          dur: 1.1,
        });
      }
    }
  }

  private ensureHeroUnderRing(hero: HeroState): THREE.Mesh {
    let ring = this.heroUnderRings.get(hero.id);
    if (!ring) {
      const geo = new THREE.PlaneGeometry(4.4, 4.4);
      geo.rotateX(-Math.PI / 2);
      const col =
        hero.team === 'red'
          ? new THREE.Color(RED_HERO_COLORS[(hero.unitNumber - 1) % 3])
          : new THREE.Color('#38bdf8');
      ring = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          map: this.runeTex,
          color: col,
          transparent: true,
          opacity: hero.team === 'red' ? 0.75 : 0.48,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.position.y = 0.14;
      this.heroUnderRings.set(hero.id, ring);
      this.scene.add(ring);
    }
    return ring;
  }

  private syncTacticalRoutes(snap: WorldSnapshot, elapsed: number): void {
    const activeIds = new Set<string>();

    for (const hero of snap.heroes) {
      if (hero.team !== 'red' || !hero.alive || !hero.activeOrder) continue;
      const order = hero.activeOrder;
      const pts: THREE.Vector3[] = [new THREE.Vector3(hero.x, 0.36, hero.z)];
      for (const wp of order.waypoints) {
        pts.push(new THREE.Vector3(wp.x, 0.36, wp.z));
      }
      if (pts.length < 2) {
        pts.push(new THREE.Vector3(order.targetX, 0.36, order.targetZ));
      }

      activeIds.add(hero.id);
      let vis = this.routeVisuals.get(hero.id);
      const col = new THREE.Color(order.color);

      if (!vis) {
        const group = new THREE.Group();
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const lineMat = new THREE.LineBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.95,
        });
        const line = new THREE.Line(lineGeo, lineMat);

        const beaconGeo = new THREE.PlaneGeometry(5.2, 5.2);
        beaconGeo.rotateX(-Math.PI / 2);
        const beaconMat = new THREE.MeshBasicMaterial({
          map: this.runeTex,
          color: col,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const beacon = new THREE.Mesh(beaconGeo, beaconMat);
        beacon.position.y = 0.3;

        const dots = new THREE.Group();
        group.add(line, beacon, dots);
        this.scene.add(group);
        vis = { group, line, beacon, dots };
        this.routeVisuals.set(hero.id, vis);
      }

      // Update path geometry
      vis.line.geometry.dispose();
      vis.line.geometry = new THREE.BufferGeometry().setFromPoints(pts);

      // Update destination spinning reticle beacon
      const last = pts[pts.length - 1];
      vis.beacon.position.set(last.x, 0.3, last.z);
      vis.beacon.rotation.y = elapsed * 2.2;
      const pulse = 1.0 + Math.sin(elapsed * 6.5) * 0.14;
      vis.beacon.scale.setScalar(pulse);

      // Animated marching orbs along route segments!
      while (vis.dots.children.length > 0) {
        vis.dots.remove(vis.dots.children[0]);
      }
      const orbMat = new THREE.MeshBasicMaterial({ color: col });
      const orbGeo = new THREE.SphereGeometry(0.42, 8, 8);
      for (let s = 0; s < pts.length - 1; s++) {
        const a = pts[s];
        const b = pts[s + 1];
        const segLen = a.distanceTo(b);
        const steps = Math.max(1, Math.floor(segLen / 5.5));
        for (let k = 0; k < steps; k++) {
          const frac = ((k + (elapsed * 1.9) % 1) / steps);
          if (frac > 1) continue;
          const orb = new THREE.Mesh(orbGeo, orbMat);
          orb.position.lerpVectors(a, b, frac);
          orb.position.y = 0.55;
          vis.dots.add(orb);
        }
      }
    }

    // Remove finished routes
    for (const [id, vis] of this.routeVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.group);
        vis.line.geometry.dispose();
        this.routeVisuals.delete(id);
      }
    }
  }

  public render(snap: WorldSnapshot, _localHeroId: string, dt: number, elapsed: number): void {
    // 1. Sync & animate all 6 Heroes (Full Strategic Visibility!)
    for (const h of snap.heroes) {
      let model = this.heroModels.get(h.id);
      if (!model) {
        model = buildHeroModel(h.heroId);
        this.heroModels.set(h.id, model);
        this.scene.add(model.root);
      }

      let lerped = this.heroPosLerp.get(h.id);
      if (!lerped) {
        lerped = { x: h.x, z: h.z, facing: h.facing };
        this.heroPosLerp.set(h.id, lerped);
      } else {
        const jumpDist = Math.hypot(h.x - lerped.x, h.z - lerped.z);
        const alpha = jumpDist > 8 ? 1 : Math.min(1, dt * 16);
        lerped.x += (h.x - lerped.x) * alpha;
        lerped.z += (h.z - lerped.z) * alpha;
        const diff = Math.atan2(Math.sin(h.facing - lerped.facing), Math.cos(h.facing - lerped.facing));
        lerped.facing += diff * Math.min(1, dt * 18);
      }

      model.root.visible = h.alive || h.respawnTimer > 0;
      model.root.position.set(lerped.x, 0, lerped.z);
      model.root.rotation.y = lerped.facing;

      const spdRatio = Math.hypot(h.vx, h.vz) / Math.max(1, h.moveSpeed);
      animateHeroModel(model, h.animState, elapsed, spdRatio, {
        arthurShields: h.arthurS2Timer > 0,
        lubuEnchant: h.lubuEnchantTimer > 0,
        knockup: h.knockupTimer > 0,
        dt,
      });

      const ring = this.ensureHeroUnderRing(h);
      ring.visible = h.alive;
      ring.position.set(lerped.x, 0.14, lerped.z);
      ring.rotation.z = elapsed * (h.activeOrder ? 2.2 : 0.7);
    }

    // 2. Sync Planned Tactical Routes in 3D!
    this.syncTacticalRoutes(snap, elapsed);

    // 3. Sync Minions
    const activeMinions = new Set<string>();
    for (const m of snap.minions) {
      activeMinions.add(m.id);
      let mesh = this.minionModels.get(m.id);
      if (!mesh) {
        mesh = buildMinionModel(m.team, m.type);
        this.minionModels.set(m.id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(m.x, Math.abs(Math.sin(elapsed * 9 + m.x)) * 0.08, m.z);
      mesh.rotation.y = m.facing;
    }
    for (const [id, mesh] of this.minionModels.entries()) {
      if (!activeMinions.has(id)) {
        this.scene.remove(mesh);
        this.minionModels.delete(id);
      }
    }

    // 4. Sync Jungle Monsters
    for (const mon of snap.monsters) {
      let mesh = this.monsterModels.get(mon.id);
      if (!mesh) {
        mesh = buildMonsterModel(mon.type);
        this.monsterModels.set(mon.id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = mon.alive;
      if (mon.alive) {
        const bob = Math.sin(elapsed * 2.5 + mon.homeX) * 0.1;
        mesh.position.set(mon.x, bob, mon.z);
        mesh.rotation.y = mon.facing;
      }
    }

    // 5. Update Map & VFX
    const redLead = snap.heroes.find((h) => h.team === 'red' && h.alive) || snap.heroes[0];
    const unitLookup = (id: string) => {
      const h = snap.heroes.find((x) => x.id === id);
      if (h) return this.heroPosLerp.get(h.id) || h;
      const m = snap.minions.find((x) => x.id === id);
      if (m) return m;
      return null;
    };
    this.mapBuilder.update(
      elapsed,
      snap.turrets,
      redLead ? { id: redLead.id, team: 'red', x: redLead.x, z: redLead.z } : null,
      unitLookup
    );
    this.vfx.syncState(snap.projectiles, snap.zones, dt, elapsed);

    // 6. Smooth Strategic Panoramic / Follow Camera
    if (this.followHeroId) {
      const fh = snap.heroes.find((h) => h.id === this.followHeroId);
      if (fh) {
        const lp = this.heroPosLerp.get(fh.id) || fh;
        this.desiredTarget.set(lp.x, 0, lp.z);
      }
    }

    const camLerp = Math.min(1, dt * 10);
    this.cameraTarget.lerp(this.desiredTarget, camLerp);
    this.cameraZoom += (this.desiredZoom - this.cameraZoom) * camLerp;

    let shakeX = 0;
    let shakeZ = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      shakeX = (Math.random() - 0.5) * this.shakeAmp;
      shakeZ = (Math.random() - 0.5) * this.shakeAmp;
    }

    this.camera.position.set(
      this.cameraTarget.x + shakeX,
      this.cameraZoom,
      this.cameraTarget.z + this.cameraZoom * 0.72 + shakeZ
    );
    this.camera.lookAt(this.cameraTarget.x, 0.5, this.cameraTarget.z);

    this.sunLight.position.set(this.cameraTarget.x + 34, 62, this.cameraTarget.z + 28);
    this.sunLight.target.position.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    this.sunLight.target.updateMatrixWorld();

    // 7. Render 3D Scene (with selective UnrealBloom when High Quality is enabled!)
    if (this.highQuality) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 8. Render 2D Tactical Overlay (Landmark Codes, Planned Routes, Hero Number Badges, HP Bars)
    this.renderOverlay(snap, dt);
  }

  private project(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z);
    v.project(this.camera);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    return {
      sx: (v.x * 0.5 + 0.5) * w,
      sy: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1 && v.x >= -1.15 && v.x <= 1.15 && v.y >= -1.15 && v.y <= 1.15,
    };
  }

  private renderOverlay(snap: WorldSnapshot, dt: number): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, w, h);

    // A. Named & Coded Map Landmarks (Turrets, Crystals, Bosses, Buffs, Key Bushes!)
    if (this.showLandmarks) {
      for (const lm of MAP_LANDMARKS) {
        if (lm.category === 'fountain') continue;
        // Hide destroyed turrets
        if (lm.category === 'turret' || lm.category === 'crystal') {
          const t = snap.turrets.find((x) => x.id === lm.entityId);
          if (t && !t.alive) continue;
        }
        const yOff =
          lm.category === 'turret'
            ? 8.5
            : lm.category === 'crystal'
            ? 7.2
            : lm.category === 'boss'
            ? 5.8
            : lm.category === 'buff'
            ? 3.8
            : 1.4;
        const p = this.project(lm.x, yOff, lm.z);
        if (!p.visible) continue;

        let tagText = lm.shortLabel;
        if (lm.category === 'boss' || lm.category === 'buff' || lm.category === 'monster') {
          const mon = snap.monsters.find((m) => m.id === lm.entityId);
          if (mon && !mon.alive) {
            tagText = `${lm.code} (${Math.ceil(mon.respawnTimer)}s)`;
          }
        }

        const bgCol =
          lm.team === 'red'
            ? 'rgba(153, 27, 27, 0.78)'
            : lm.team === 'blue'
            ? 'rgba(30, 64, 175, 0.78)'
            : lm.category === 'boss'
            ? 'rgba(107, 33, 168, 0.85)'
            : 'rgba(15, 23, 42, 0.72)';
        const borderCol =
          lm.team === 'red'
            ? '#fb7185'
            : lm.team === 'blue'
            ? '#60a5fa'
            : lm.category === 'boss'
            ? '#e879f9'
            : '#34d399';

        ctx.font = 'bold 10.5px system-ui, sans-serif';
        const tw = ctx.measureText(tagText).width + 12;
        ctx.fillStyle = bgCol;
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(p.sx - tw / 2, p.sy - 9, tw, 17, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(tagText, p.sx, p.sy + 3.5);
      }
    }

    // B. 2D Crisp Dashed Tactical Route Lines + Destination Callouts!
    for (const hero of snap.heroes) {
      if (hero.team !== 'red' || !hero.alive || !hero.activeOrder) continue;
      const order = hero.activeOrder;
      const lp = this.heroPosLerp.get(hero.id) || hero;
      const worldPts = [{ x: lp.x, z: lp.z }, ...order.waypoints];
      if (worldPts.length < 2) worldPts.push({ x: order.targetX, z: order.targetZ });

      ctx.save();
      ctx.strokeStyle = order.color;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      let started = false;
      for (const pt of worldPts) {
        const sp = this.project(pt.x, 0.4, pt.z);
        if (!started) {
          ctx.moveTo(sp.sx, sp.sy);
          started = true;
        } else {
          ctx.lineTo(sp.sx, sp.sy);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Destination Tactical Callout Flag
      const dest = worldPts[worldPts.length - 1];
      const dp = this.project(dest.x, 2.2, dest.z);
      if (dp.visible) {
        const label = `⚑ 红${hero.unitNumber} ➔ ${order.summary}`;
        ctx.font = 'bold 12px system-ui, sans-serif';
        const lw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(7, 13, 26, 0.9)';
        ctx.strokeStyle = order.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(dp.sx - lw / 2, dp.sy - 14, lw, 24, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = order.color;
        ctx.textAlign = 'center';
        ctx.fillText(label, dp.sx, dp.sy + 2);
      }
      ctx.restore();
    }

    // C. Turret HP bars
    for (const t of snap.turrets) {
      if (!t.alive) continue;
      if (t.hp >= t.maxHp && t.tier !== 'crystal') continue;
      const p = this.project(t.x, t.tier === 'crystal' ? 6.0 : 7.0, t.z);
      if (!p.visible) continue;
      const bw = t.tier === 'crystal' ? 90 : 62;
      this.drawBar(ctx, p.sx - bw / 2, p.sy, bw, 7, t.hp / t.maxHp, t.team === 'red' ? '#f43f5e' : '#38bdf8');
    }

    // D. Minion HP bars
    for (const m of snap.minions) {
      const p = this.project(m.x, m.type === 'vanguard' ? 3.5 : 2.3, m.z);
      if (!p.visible) continue;
      const bw = m.type === 'cannon' || m.type === 'super' || m.type === 'vanguard' ? 40 : 24;
      this.drawBar(ctx, p.sx - bw / 2, p.sy, bw, 3.5, m.hp / m.maxHp, m.team === 'red' ? '#fb7185' : '#60a5fa');
    }

    // E. Monster HP bars
    for (const mon of snap.monsters) {
      if (!mon.alive) continue;
      const isBoss = mon.type === 'tyrant' || mon.type === 'overlord';
      if (!isBoss && mon.hp >= mon.maxHp) continue;
      const p = this.project(mon.x, isBoss ? 4.8 : 3.1, mon.z);
      if (!p.visible) continue;
      const bw = isBoss ? 92 : 54;
      this.drawBar(ctx, p.sx - bw / 2, p.sy, bw, isBoss ? 7 : 5, mon.hp / mon.maxHp, isBoss ? '#c084fc' : '#f59e0b');
    }

    // F. Hero Overhead Bars with Bold Unit Number Badges (红1/红2/红3 & 蓝1/蓝2/蓝3!)
    for (const hero of snap.heroes) {
      if (!hero.alive) continue;
      const lp = this.heroPosLerp.get(hero.id) || hero;
      const p = this.project(lp.x, 5.1, lp.z);
      if (!p.visible) continue;

      const isRed = hero.team === 'red';
      const accent = isRed ? RED_HERO_COLORS[(hero.unitNumber - 1) % 3] : '#38bdf8';
      const bw = 78;
      const bh = 9;
      const bx = p.sx - bw / 2;
      const by = p.sy;

      // Unit Number + Hero Name Badge ("红1 骁勇" / "蓝3 羿风")
      const badgeLabel = `${isRed ? '红' : '蓝'}${hero.unitNumber} · ${HEROES[hero.heroId].name}`;
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.strokeText(badgeLabel, p.sx, by - 7);
      ctx.fillStyle = accent;
      ctx.fillText(badgeLabel, p.sx, by - 7);

      // Level pill
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(bx - 21, by - 2, 19, 16, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillText(`${hero.level}`, bx - 11.5, by + 10);

      // HP Bar
      ctx.fillStyle = 'rgba(9, 13, 24, 0.9)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + (hero.maxMp > 0 ? 5 : 2));

      const hpPct = Math.max(0, Math.min(1, hero.hp / Math.max(1, hero.maxHp)));
      ctx.fillStyle = isRed ? '#ef4444' : '#3b82f6';
      ctx.fillRect(bx, by, bw * hpPct, bh);

      if (hero.shield > 0) {
        const shPct = Math.min(1 - hpPct, hero.shield / Math.max(1, hero.maxHp));
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(bx + bw * hpPct, by, bw * shPct, bh);
      }

      const segs = Math.floor(hero.maxHp / 1000);
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      for (let s = 1; s <= segs; s++) {
        const sx = bx + ((s * 1000) / hero.maxHp) * bw;
        if (sx < bx + bw - 2) ctx.fillRect(sx, by, 1, bh);
      }

      if (hero.maxMp > 0) {
        const mpPct = Math.max(0, Math.min(1, hero.mp / hero.maxMp));
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bx, by + bh + 1, bw * mpPct, 3);
      }

      // Active order or CC tag
      let statusLabel = '';
      let statusCol = '#fbbf24';
      if (hero.knockupTimer > 0) {
        statusLabel = '击飞!';
        statusCol = '#f97316';
      } else if (hero.stunTimer > 0) {
        statusLabel = '眩晕!';
        statusCol = '#facc15';
      } else if (hero.recallTimer > 0) {
        statusLabel = `回城 ${hero.recallTimer.toFixed(1)}s`;
        statusCol = '#38bdf8';
      } else if (hero.activeOrder) {
        statusLabel = `⚡ ${hero.activeOrder.summary}`;
        statusCol = accent;
      } else if (hero.inBush) {
        statusLabel = '🌿 草丛潜伏';
        statusCol = '#4ade80';
      }
      if (statusLabel) {
        ctx.font = 'bold 10.5px system-ui, sans-serif';
        ctx.fillStyle = statusCol;
        ctx.fillText(statusLabel, p.sx, by - 21);
      }
    }

    // G. Floating Combat Numbers
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      if (pop.age >= pop.dur) {
        this.popups.splice(i, 1);
        continue;
      }
      const t = pop.age / pop.dur;
      const p = this.project(pop.x, pop.y + t * 2.1, pop.z);
      if (!p.visible) continue;
      ctx.save();
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      ctx.font = `900 ${pop.size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(pop.text, p.sx, p.sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, p.sx, p.sy);
      ctx.restore();
    }
  }

  private drawBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    pct: number,
    color: string
  ): void {
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, pct)), h);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
  }
}
