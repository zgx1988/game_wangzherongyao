import './style.css';
import { soundEngine } from './audio/SoundEngine';
import { GameRenderer } from './render/GameRenderer';
import { preloadAllHeroRigs } from './render/HeroAssetLoader';
import { GameSimulation, create3v3CommanderSlots } from './sim/GameSimulation';
import { WorldSnapshot } from './sim/types';
import { HudController } from './ui/HudController';
import { CommanderMatchOptions, LobbyUI } from './ui/LobbyUI';

const appEl = document.getElementById('app')!;

let lobbyUI: LobbyUI | null = null;
let lastOptions: CommanderMatchOptions = {
  redHeroes: ['lubu', 'daji', 'libai'],
  blueHeroes: ['arthur', 'caiwenji', 'houyi'],
  difficulty: 'normal',
};

let activeMatch: {
  sim: GameSimulation;
  renderer: GameRenderer;
  hud: HudController;
  latestSnapshot: WorldSnapshot;
  simSpeed: number;
  rafId: number;
  lastFrameTime: number;
  elapsed: number;
  simAccum: number;
  endedHandled: boolean;
} | null = null;

function stopActiveMatch(): void {
  if (!activeMatch) return;
  cancelAnimationFrame(activeMatch.rafId);
  activeMatch.hud.dispose();
  activeMatch.renderer.dispose();
  activeMatch = null;
  appEl.innerHTML = '';
}

function showLobby(): void {
  stopActiveMatch();
  soundEngine.startBgm('lobby');
  if (!lobbyUI) {
    lobbyUI = new LobbyUI(appEl, {
      onStartMatch: (opts) => {
        lastOptions = opts;
        startCommanderMatch(opts);
      },
      onReplay: () => startCommanderMatch(lastOptions),
      onBackHome: () => lobbyUI?.showHome(),
    });
  }
  lobbyUI.showHome();
}

function startCommanderMatch(opts: CommanderMatchOptions): void {
  lobbyUI?.destroy();
  appEl.innerHTML = '';

  const stage = document.createElement('div');
  stage.className = 'match-stage';
  appEl.appendChild(stage);

  const slots = create3v3CommanderSlots(opts.redHeroes, opts.blueHeroes);
  const sim = new GameSimulation({ difficulty: opts.difficulty, slots });
  const renderer = new GameRenderer(stage, 'red');
  const hud = new HudController(stage, renderer, {
    onIssueOrders: (orders) => {
      for (const ord of orders) {
        sim.issueTacticalOrder(ord);
      }
    },
    onCancelOrder: (heroIndex) => {
      sim.clearTacticalOrder(heroIndex);
    },
    onSpeedChange: (spd) => {
      if (activeMatch) activeMatch.simSpeed = spd;
    },
    onExitMatch: () => showLobby(),
  });

  soundEngine.startBgm('battle');

  const initialSnap = sim.buildSnapshot();
  renderer.ingestEvents(initialSnap.events);
  hud.handleEvents(initialSnap.events);

  activeMatch = {
    sim,
    renderer,
    hud,
    latestSnapshot: initialSnap,
    simSpeed: 1,
    rafId: 0,
    lastFrameTime: performance.now(),
    elapsed: 0,
    simAccum: 0,
    endedHandled: false,
  };

  const loop = (now: number) => {
    if (!activeMatch) return;
    activeMatch.rafId = requestAnimationFrame(loop);

    const dt = Math.min(0.08, (now - activeMatch.lastFrameTime) / 1000);
    activeMatch.lastFrameTime = now;
    activeMatch.elapsed += dt;

    // Run 20 Hz simulation ticks scaled by user-chosen match speed (1x / 1.5x / 2x)
    activeMatch.simAccum += dt * activeMatch.simSpeed;
    const fixedDt = 0.05;
    let steps = 0;
    while (activeMatch.simAccum >= fixedDt && steps < 4) {
      activeMatch.simAccum -= fixedDt;
      steps++;
      const snap = activeMatch.sim.step(fixedDt);
      activeMatch.latestSnapshot = snap;
      if (snap.events.length > 0) {
        activeMatch.renderer.ingestEvents(snap.events);
        activeMatch.hud.handleEvents(snap.events);
      }
    }

    const snap = activeMatch.latestSnapshot;
    activeMatch.renderer.render(snap, 'red_0', dt, activeMatch.elapsed);
    activeMatch.hud.update(snap, 'red_0', dt, 'AI战略指挥');

    if (snap.phase === 'ended' && !activeMatch.endedHandled) {
      activeMatch.endedHandled = true;
      const finalSnap = snap;
      setTimeout(() => {
        stopActiveMatch();
        soundEngine.startBgm('lobby');
        lobbyUI?.showPostMatch(finalSnap);
      }, 2800);
    }
  };

  activeMatch.rafId = requestAnimationFrame(loop);
}

// Preload all 5 skeletal GLB hero rigs immediately on startup
preloadAllHeroRigs();
showLobby();
