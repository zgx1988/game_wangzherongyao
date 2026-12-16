import { AiCommandResult, LLM_PRESETS, LlmProvider, aiCommander } from '../ai/AiCommander';
import { soundEngine } from '../audio/SoundEngine';
import { GameRenderer } from '../render/GameRenderer';
import { LANE_WAYPOINTS_RED, MAP_LANDMARKS, MAP_SIZE, RED_HERO_COLORS } from '../sim/constants';
import { TacticalOrderInput } from '../sim/GameSimulation';
import { HEROES } from '../sim/heroes';
import { ITEMS } from '../sim/items';
import { GameEvent, Team, WorldSnapshot } from '../sim/types';

export interface HudCallbacks {
  onIssueOrders: (orders: TacticalOrderInput[]) => void;
  onCancelOrder: (heroIndex?: number) => void;
  onSpeedChange: (speed: number) => void;
  onExitMatch: () => void;
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export class HudController {
  private root: HTMLElement;
  private renderer: GameRenderer;
  private callbacks: HudCallbacks;

  private keys = new Set<string>();
  private panning = false;
  private panPointerId: number | null = null;
  private lastPan = { x: 0, y: 0 };
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;
  private minimapDragging = false;
  private simSpeed = 1;

  // Direct Voice Recognition state (no popup drawer!)
  private recognition: SpeechRecLike | null = null;
  private listening = false;
  private listeningMode: 'none' | 'android' | 'browser' | 'server' = 'none';
  private aiBusy = false;
  private voiceToastTimer = 0;

  // DOM refs
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private scoreRedEl!: HTMLElement;
  private scoreBlueEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private bannerTimer = 0;
  private eventFeedEl!: HTMLElement;
  private redSquadEl!: HTMLElement;
  private blueSquadEl!: HTMLElement;
  private orbBtn!: HTMLElement;
  private orbLabelEl!: HTMLElement;
  private orbIconEl!: HTMLElement;
  private voiceToastEl!: HTMLElement;

  // Modals
  private aiConfigModal!: HTMLElement;
  private landmarkModal!: HTMLElement;
  private scoreboardModal!: HTMLElement;
  private scoreboardBody!: HTMLElement;
  private settingsModal!: HTMLElement;

  private latestSnap: WorldSnapshot | null = null;
  private lastSquadSig = '';
  private fpsFrames = 0;
  private fpsTime = performance.now();
  private fpsValue = 60;

  constructor(container: HTMLElement, renderer: GameRenderer, callbacks: HudCallbacks) {
    this.renderer = renderer;
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'hud-root commander-hud';
    container.appendChild(this.root);

    this.buildDom();
    this.bindEvents();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <!-- TOP LEFT: Interactive Tactical Minimap -->
      <div class="hud-minimap-wrap">
        <canvas class="hud-minimap" width="164" height="164"></canvas>
        <div class="hud-minimap-label">战略小地图</div>
      </div>

      <!-- TOP CENTER: Red vs Blue Scoreboard + Speed -->
      <div class="hud-topbar commander-topbar" id="hudTopBar">
        <div class="hud-score-team red" title="我方红队 (人类AI指挥)">
          <small>我方红</small>
          <span id="hudRedKills">0</span>
        </div>
        <div class="hud-timer-box">
          <div id="hudTimer" class="hud-timer">00:00</div>
          <div class="speed-pills">
            <button class="spd-btn active" data-spd="1">1x</button>
            <button class="spd-btn" data-spd="1.5">1.5x</button>
            <button class="spd-btn" data-spd="2">2x</button>
          </div>
        </div>
        <div class="hud-score-team blue" title="敌方蓝队 (纯电脑)">
          <small>敌方蓝</small>
          <span id="hudBlueKills">0</span>
        </div>
      </div>

      <!-- TOP RIGHT: Enemy Squad Cards + Tactical Tools -->
      <div class="hud-topright-stack">
        <div class="hud-topright-tools">
          <div id="hudFps" class="hud-pill">60 FPS</div>
          <button id="btnCombatView" class="hud-tool-btn" title="恢复默认王者近景视角">🎯 近景</button>
          <button id="btnPanoramic" class="hud-tool-btn" title="拉远查看峡谷全景 (Space)">🔭 全景</button>
          <button id="btnToggleLabels" class="hud-tool-btn active" title="显示/隐藏建筑与点位代码">🏷️ 点位</button>
          <button id="btnLandmarkGuide" class="hud-tool-btn" title="查看地图全部点位代码表">🗺️ 代码</button>
          <button id="btnOpenAiCfg" class="hud-tool-btn gold" title="配置 DeepSeek / MiniMax API Key">🧠 模型</button>
          <button id="btnScoreboard" class="hud-icon-btn" title="实时战绩 (Tab)">📊</button>
          <button id="btnSettings" class="hud-icon-btn" title="声音与画质设置">⚙️</button>
        </div>
        <div id="blueSquadBar" class="enemy-mini-bar"></div>
      </div>

      <!-- CENTER ANNOUNCEMENT BANNER -->
      <div id="hudBanner" class="hud-banner hidden"></div>

      <!-- RIGHT-MID EVENT FEED -->
      <div id="hudEventFeed" class="hud-chat-feed commander-feed"></div>

      <!-- BOTTOM LEFT: Ultra-Compact Red Squad Mini-Pills -->
      <div class="red-squad-dock compact-dock">
        <div class="squad-dock-mini-bar">
          <span class="dock-tag">🔴 红队</span>
          <button id="btnCancelAllOrders" class="btn-mini-ghost" title="取消所有指令，恢复自主作战">自由发挥</button>
        </div>
        <div id="redSquadCards" class="red-squad-cards compact-cards"></div>
      </div>

      <!-- BOTTOM CENTER: Pan / Zoom Camera Hint -->
      <div class="hud-pc-hint commander-hint">
        🖱️ 拖动地图/WASD平移 · 滚轮/双指缩放 · 点击右下角AI球直接语音指挥
      </div>

      <!-- BOTTOM RIGHT: Direct-Voice AI Commander Orb (No popup window!) -->
      <div class="ai-orb-anchor">
        <div id="aiVoiceToast" class="ai-voice-toast hidden"></div>
        <button id="aiOrbBtn" class="ai-orb-btn" title="点击直接开始中文语音指挥（再次点击结束）">
          <span class="orb-ring"></span>
          <span class="orb-core">
            <span id="aiOrbIcon" class="orb-icon">🎙️</span>
            <span id="aiOrbLabel" class="orb-label">语音指挥</span>
          </span>
        </button>
      </div>

      <!-- AI MODEL & API KEY CONFIG MODAL -->
      <div id="aiConfigModal" class="modal-backdrop hidden">
        <div class="modal-panel ai-cfg-panel">
          <div class="modal-header">
            <h3>🧠 AI 大模型接入配置 (DeepSeek V4.1 / MiniMax M3.1)</h3>
            <button id="aiCfgClose" class="modal-close">✕</button>
          </div>
          <div id="aiCfgBody" class="ai-cfg-body"></div>
        </div>
      </div>

      <!-- MAP LANDMARKS CODE CHEAT SHEET MODAL -->
      <div id="landmarkModal" class="modal-backdrop hidden">
        <div class="modal-panel landmark-panel">
          <div class="modal-header">
            <h3>🗺️ 峡谷建筑与战略点位代码表（点击任意点位可跳转视角）</h3>
            <button id="lmCloseBtn" class="modal-close">✕</button>
          </div>
          <div id="lmGrid" class="lm-grid"></div>
        </div>
      </div>

      <!-- SCOREBOARD MODAL -->
      <div id="hudScoreboardModal" class="modal-backdrop hidden">
        <div class="modal-panel scoreboard-panel">
          <div class="modal-header">
            <h3>🏆 3v3 实时战绩面板</h3>
            <button id="scoreCloseBtn" class="modal-close">✕</button>
          </div>
          <div id="scoreboardBody" class="scoreboard-body"></div>
        </div>
      </div>

      <!-- SETTINGS MODAL -->
      <div id="hudSettingsModal" class="modal-backdrop hidden">
        <div class="modal-panel settings-panel">
          <div class="modal-header">
            <h3>⚙️ 战场设置</h3>
            <button id="settingsCloseBtn" class="modal-close">✕</button>
          </div>
          <div class="settings-list">
            <label class="setting-row">
              <span>背景音乐音量 (BGM)</span>
              <input id="setBgmVol" type="range" min="0" max="1" step="0.05" value="${soundEngine.bgmVolume}" />
            </label>
            <label class="setting-row">
              <span>战斗音效音量 (SFX)</span>
              <input id="setSfxVol" type="range" min="0" max="1" step="0.05" value="${soundEngine.sfxVolume}" />
            </label>
            <label class="setting-row">
              <span>中文战场与副官语音播报</span>
              <input id="setVoice" type="checkbox" ${soundEngine.voiceEnabled ? 'checked' : ''} />
            </label>
            <label class="setting-row">
              <span>高画质动态阴影</span>
              <input id="setQuality" type="checkbox" checked />
            </label>
          </div>
          <div class="settings-actions">
            <button id="exitMatchBtn" class="btn-danger">退出本局并返回大厅</button>
          </div>
        </div>
      </div>
    `;

    this.minimapCanvas = this.root.querySelector('.hud-minimap') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.scoreRedEl = this.root.querySelector('#hudRedKills')!;
    this.scoreBlueEl = this.root.querySelector('#hudBlueKills')!;
    this.timerEl = this.root.querySelector('#hudTimer')!;
    this.fpsEl = this.root.querySelector('#hudFps')!;
    this.bannerEl = this.root.querySelector('#hudBanner')!;
    this.eventFeedEl = this.root.querySelector('#hudEventFeed')!;
    this.redSquadEl = this.root.querySelector('#redSquadCards')!;
    this.blueSquadEl = this.root.querySelector('#blueSquadBar')!;
    this.orbBtn = this.root.querySelector('#aiOrbBtn')!;
    this.orbLabelEl = this.root.querySelector('#aiOrbLabel')!;
    this.orbIconEl = this.root.querySelector('#aiOrbIcon')!;
    this.voiceToastEl = this.root.querySelector('#aiVoiceToast')!;
    this.aiConfigModal = this.root.querySelector('#aiConfigModal')!;
    this.landmarkModal = this.root.querySelector('#landmarkModal')!;
    this.scoreboardModal = this.root.querySelector('#hudScoreboardModal')!;
    this.scoreboardBody = this.root.querySelector('#scoreboardBody')!;
    this.settingsModal = this.root.querySelector('#hudSettingsModal')!;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);

    // Register Android Native Offline Speech callbacks
    (window as any).__onNativeVoicePartial = (text: string) => {
      if (text && text.trim()) {
        this.showVoiceToast(`🎙️ "${text.trim()}"`, 10);
      }
    };
    (window as any).__onNativeVoiceResult = (text: string) => {
      this.listeningMode = 'none';
      this.setListeningUi(false);
      if (text && text.trim()) {
        this.submitCommand(text.trim());
      } else {
        this.showVoiceToast('未听清指令，请点击指挥球重试', 3.5);
      }
    };
    (window as any).__onNativeVoiceError = (errMsg: string) => {
      this.listeningMode = 'none';
      this.setListeningUi(false);
      this.showVoiceToast(`⚠️ ${errMsg}`, 4.0);
    };

    // 3D Canvas Free-Pan Drag, Two-Finger Pinch Zoom & Wheel Zoom!
    const canvas = this.renderer.renderer.domElement;
    canvas.style.cursor = 'grab';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      soundEngine.unlock();
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.panning = true;
        this.panPointerId = e.pointerId;
        this.lastPan = { x: e.clientX, y: e.clientY };
        this.lastPinchDist = null;
        canvas.style.cursor = 'grabbing';
      } else if (this.activePointers.size === 2) {
        this.panning = false;
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.renderer.zoomBy(e.deltaY * 0.045);
      },
      { passive: false }
    );

    // Minimap Jump / Drag Pan
    this.minimapCanvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.minimapDragging = true;
      this.jumpFromMinimap(e.clientX, e.clientY);
    });

    // Speed buttons
    this.root.querySelectorAll('.spd-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.root.querySelectorAll('.spd-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.simSpeed = Number((btn as HTMLElement).dataset.spd || '1');
        this.callbacks.onSpeedChange(this.simSpeed);
      });
    });

    // Top-right tactical tools
    this.root.querySelector('#btnCombatView')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.renderer.setCombatView();
    });
    this.root.querySelector('#btnPanoramic')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.renderer.setPanoramicOverview();
    });
    this.root.querySelector('#btnToggleLabels')!.addEventListener('click', (e) => {
      soundEngine.playSfx('ui_click');
      this.renderer.showLandmarks = !this.renderer.showLandmarks;
      (e.currentTarget as HTMLElement).classList.toggle('active', this.renderer.showLandmarks);
    });
    this.root.querySelector('#btnLandmarkGuide')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.openLandmarkModal();
    });
    this.root.querySelector('#lmCloseBtn')!.addEventListener('click', () => {
      this.landmarkModal.classList.add('hidden');
    });

    this.root.querySelector('#btnOpenAiCfg')!.addEventListener('click', () => this.openAiConfigModal());
    this.root.querySelector('#aiCfgClose')!.addEventListener('click', () => {
      this.aiConfigModal.classList.add('hidden');
    });

    this.root.querySelector('#btnScoreboard')!.addEventListener('click', () => this.toggleScoreboard());
    this.root.querySelector('#scoreCloseBtn')!.addEventListener('click', () => this.toggleScoreboard(false));
    this.root.querySelector('#btnSettings')!.addEventListener('click', () => {
      this.settingsModal.classList.toggle('hidden');
    });
    this.root.querySelector('#settingsCloseBtn')!.addEventListener('click', () => {
      this.settingsModal.classList.add('hidden');
    });

    this.root.querySelector('#btnCancelAllOrders')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.callbacks.onCancelOrder(undefined);
      this.showVoiceToast('🔄 已取消全部指令，红队恢复自主作战', 3.0);
    });

    // Direct-Voice AI Commander Orb: click = listen immediately (no popup!)
    this.orbBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playSfx('ui_click');
      this.toggleVoiceRecognition();
    });

    // Audio & Quality settings
    const bgmSlider = this.root.querySelector('#setBgmVol') as HTMLInputElement;
    const sfxSlider = this.root.querySelector('#setSfxVol') as HTMLInputElement;
    const voiceCheck = this.root.querySelector('#setVoice') as HTMLInputElement;
    const qualCheck = this.root.querySelector('#setQuality') as HTMLInputElement;
    const applyAudio = () =>
      soundEngine.setVolumes(Number(bgmSlider.value), Number(sfxSlider.value), voiceCheck.checked);
    bgmSlider.addEventListener('input', applyAudio);
    sfxSlider.addEventListener('input', applyAudio);
    voiceCheck.addEventListener('change', applyAudio);
    qualCheck.addEventListener('change', () => this.renderer.setQuality(qualCheck.checked));
    this.root.querySelector('#exitMatchBtn')!.addEventListener('click', () => {
      this.callbacks.onExitMatch();
    });
  }

  private showVoiceToast(html: string, duration = 4.0): void {
    this.voiceToastEl.innerHTML = html;
    this.voiceToastEl.classList.remove('hidden');
    this.voiceToastTimer = duration;
  }

  private setListeningUi(active: boolean, toastText?: string): void {
    this.listening = active;
    this.orbBtn.classList.toggle('listening', active);
    this.orbIconEl.textContent = active ? '⏹️' : '🎙️';
    this.orbLabelEl.textContent = active ? '聆听中' : '语音指挥';
    if (active && toastText) {
      this.showVoiceToast(toastText, 12);
    }
  }

  private async runServerVoiceListen(): Promise<void> {
    this.listeningMode = 'server';
    this.setListeningUi(true, '🖥️ 正在聆听中文语音指令，请说话...');
    try {
      const res = await fetch('/api/stt/listen', { method: 'POST' });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        throw new Error('NO_NODE_STT');
      }
      const data = await res.json();
      this.listeningMode = 'none';
      this.setListeningUi(false);

      if (data.ok && data.text) {
        this.submitCommand(data.text);
      } else if (data.ok && data.empty) {
        this.showVoiceToast('未听清语音内容，请靠近麦克风重试', 3.5);
      } else {
        this.showVoiceToast(`⚠️ ${data.error || '请检查系统麦克风是否开启'}`, 4.0);
      }
    } catch {
      this.listeningMode = 'none';
      this.setListeningUi(false);
      this.showVoiceToast('⚠️ 当前环境未连接本机语音服务，请允许浏览器麦克风权限或使用电脑运行服务端', 4.5);
    }
  }

  private async toggleVoiceRecognition(): Promise<void> {
    if (this.aiBusy) return;

    if (this.listening) {
      if (this.listeningMode === 'android' && (window as any).AndroidVoice) {
        (window as any).AndroidVoice.stopListening();
      } else if (this.listeningMode === 'browser' && this.recognition) {
        this.recognition.stop();
      } else if (this.listeningMode === 'server') {
        fetch('/api/stt/stop', { method: 'POST' }).catch(() => {});
      }
      this.listeningMode = 'none';
      this.setListeningUi(false);
      return;
    }

    // 1. On Android APK: use native Android SpeechRecognizer directly!
    if ((window as any).AndroidVoice) {
      this.listeningMode = 'android';
      this.setListeningUi(true, '🎙️ 手机语音聆听中，请说出中文战术指令...');
      (window as any).AndroidVoice.startListening();
      return;
    }

    // 2. On insecure LAN HTTP (not localhost), browser blocks mic -> go straight to Node Windows STT
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      await this.runServerVoiceListen();
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      await this.runServerVoiceListen();
      return;
    }

    // Request mic permission explicitly on browser
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        await this.runServerVoiceListen();
        return;
      }
    }

    const rec: SpeechRecLike = new SR();
    rec.lang = 'zh-CN';
    rec.continuous = false;
    rec.interimResults = true;
    this.recognition = rec;
    this.listeningMode = 'browser';
    this.setListeningUi(true, '🎙️ 正在聆听中文语音指令，请说话...');

    let finalTranscript = '';
    let fellBackToServer = false;

    rec.onresult = (ev: any) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalTranscript += res[0].transcript;
        else interim += res[0].transcript;
      }
      const txt = finalTranscript || interim;
      if (txt) this.showVoiceToast(`🎙️ "${txt}"`, 10);
    };

    rec.onerror = (ev: any) => {
      const code = ev?.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network') {
        fellBackToServer = true;
        this.listeningMode = 'none';
        this.setListeningUi(false);
        this.runServerVoiceListen();
      } else if (code === 'no-speech') {
        this.showVoiceToast('未检测到说话声音，请点击指挥球重试', 3.0);
      } else {
        this.showVoiceToast(`⚠️ 语音异常 (${code})`, 3.5);
      }
    };

    rec.onend = () => {
      if (fellBackToServer) return;
      this.listeningMode = 'none';
      this.setListeningUi(false);
      if (finalTranscript.trim()) {
        this.submitCommand(finalTranscript.trim());
      }
    };

    try {
      rec.start();
    } catch {
      this.listeningMode = 'none';
      this.setListeningUi(false);
      await this.runServerVoiceListen();
    }
  }

  private async submitCommand(rawText: string): Promise<void> {
    const text = rawText.trim();
    if (!text || this.aiBusy || !this.latestSnap) return;

    this.aiBusy = true;
    this.orbBtn.classList.add('thinking');
    this.orbLabelEl.textContent = '分析中';
    this.showVoiceToast(`🗣️ "${text}"<br/><small>🧠 ${aiCommander.getStatusBadge()} 正在规划路线...</small>`, 12);

    const res: AiCommandResult = await aiCommander.processCommand(text, this.latestSnap);

    this.aiBusy = false;
    this.orbBtn.classList.remove('thinking');
    this.orbLabelEl.textContent = '语音指挥';

    if (res.orders.length > 0) {
      this.callbacks.onIssueOrders(res.orders);
      soundEngine.playSfx('ping');
    }

    const orderChips = res.orders
      .map((o) => `<span class="order-chip">红${o.heroIndex}: ${o.summary || o.action}</span>`)
      .join(' ');
    this.showVoiceToast(
      `🎯 <strong>指令提炼：</strong>${res.summary}<br/><small>[${res.source}] ${res.reply}</small>${
        orderChips ? `<div class="order-chip-row">${orderChips}</div>` : ''
      }`,
      6.0
    );
    this.pushFeed(`🎙️ ${res.reply}`, '#fde047');

    if (res.reply) {
      soundEngine.announceVoice(res.reply.replace(/（.*?）/g, ''));
    }
  }

  private openAiConfigModal(): void {
    this.aiConfigModal.classList.remove('hidden');
    const body = this.root.querySelector('#aiCfgBody') as HTMLElement;

    const renderForm = (prov: LlmProvider) => {
      const preset = LLM_PRESETS[prov];
      const savedKey = aiCommander.config.apiKeys[prov] || '';
      const savedUrl = aiCommander.config.baseUrls[prov] || preset.defaultBaseUrl;
      const savedModel = aiCommander.config.models[prov] || preset.defaultModel;

      body.innerHTML = `
        <div class="cfg-field">
          <label>选择 AI 战术大模型</label>
          <select id="cfgProviderSel" class="styled-select full">
            ${Object.values(LLM_PRESETS)
              .map((p) => `<option value="${p.id}" ${p.id === prov ? 'selected' : ''}>${p.label}</option>`)
              .join('')}
          </select>
          <small class="cfg-hint">${preset.hint}</small>
        </div>
        ${
          prov !== 'local'
            ? `
          <div class="cfg-field">
            <label>API Key（仅保存在本机 localStorage）</label>
            <input id="cfgApiKey" type="password" value="${savedKey}" placeholder="${preset.keyPlaceholder}" />
          </div>
          <div class="cfg-two-col">
            <div class="cfg-field">
              <label>模型名称 (Model ID)</label>
              <input id="cfgModel" type="text" value="${savedModel}" />
            </div>
            <div class="cfg-field">
              <label>API Base URL</label>
              <input id="cfgBaseUrl" type="text" value="${savedUrl}" />
            </div>
          </div>
        `
            : ''
        }
        <div id="cfgTestResult" class="cfg-test-result hidden"></div>
        <div class="cfg-actions">
          <button id="cfgTestBtn" class="btn-glass">📡 测试模型连通性</button>
          <button id="cfgSaveBtn" class="btn-gold">💾 保存并启用</button>
        </div>
      `;

      const sel = body.querySelector('#cfgProviderSel') as HTMLSelectElement;
      sel.addEventListener('change', () => renderForm(sel.value as LlmProvider));

      const readFields = () => {
        const keyEl = body.querySelector('#cfgApiKey') as HTMLInputElement | null;
        const modelEl = body.querySelector('#cfgModel') as HTMLInputElement | null;
        const urlEl = body.querySelector('#cfgBaseUrl') as HTMLInputElement | null;
        aiCommander.saveConfig({
          provider: prov,
          apiKeys: keyEl ? { [prov]: keyEl.value.trim() } : {},
          models: modelEl ? { [prov]: modelEl.value.trim() || preset.defaultModel } : {},
          baseUrls: urlEl ? { [prov]: urlEl.value.trim() || preset.defaultBaseUrl } : {},
        });
      };

      body.querySelector('#cfgSaveBtn')!.addEventListener('click', () => {
        readFields();
        soundEngine.playSfx('buy_item');
        this.aiConfigModal.classList.add('hidden');
        this.showVoiceToast(`✅ 已切换模型为：${aiCommander.getStatusBadge()}`, 3.5);
      });

      body.querySelector('#cfgTestBtn')!.addEventListener('click', async () => {
        readFields();
        const resEl = body.querySelector('#cfgTestResult') as HTMLElement;
        resEl.className = 'cfg-test-result';
        resEl.textContent = '⏳ 正在向模型发送测试握手...';
        const r = await aiCommander.testConnection();
        resEl.className = `cfg-test-result ${r.ok ? 'ok' : 'fail'}`;
        resEl.textContent = r.ok ? `✅ ${r.message}` : `❌ ${r.message}`;
      });
    };

    renderForm(aiCommander.config.provider);
  }

  private openLandmarkModal(): void {
    this.landmarkModal.classList.remove('hidden');
    const grid = this.root.querySelector('#lmGrid') as HTMLElement;
    grid.innerHTML = MAP_LANDMARKS.map(
      (lm) => `
      <button class="lm-card ${lm.team}" data-x="${lm.x}" data-z="${lm.z}">
        <strong>${lm.code}</strong>
        <span>${lm.name}</span>
      </button>`
    ).join('');
    grid.querySelectorAll('.lm-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const x = Number((btn as HTMLElement).dataset.x);
        const z = Number((btn as HTMLElement).dataset.z);
        this.renderer.jumpCameraTo(x, z);
        this.landmarkModal.classList.add('hidden');
      });
    });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase();
    this.keys.add(k);
    if (k === 'tab') {
      e.preventDefault();
      this.toggleScoreboard(true);
    } else if (k === 'escape') {
      this.toggleScoreboard(false);
      this.aiConfigModal.classList.add('hidden');
      this.landmarkModal.classList.add('hidden');
      this.settingsModal.classList.add('hidden');
    } else if (k === '1' || k === '2' || k === '3') {
      this.renderer.setFollowHero(`red_${Number(k) - 1}`);
    } else if (k === ' ') {
      e.preventDefault();
      this.renderer.setPanoramicOverview();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.keys.delete(k);
    if (k === 'tab') this.toggleScoreboard(false);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist !== null) {
        this.renderer.zoomBy((this.lastPinchDist - dist) * 0.14);
      }
      this.lastPinchDist = dist;
      return;
    }
    if (this.panning && e.pointerId === this.panPointerId) {
      const dx = e.clientX - this.lastPan.x;
      const dy = e.clientY - this.lastPan.y;
      this.lastPan = { x: e.clientX, y: e.clientY };
      this.renderer.panByScreenDelta(dx, dy);
    }
    if (this.minimapDragging) {
      this.jumpFromMinimap(e.clientX, e.clientY);
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.panning && e.pointerId === this.panPointerId) {
      this.panning = false;
      this.panPointerId = null;
      this.renderer.renderer.domElement.style.cursor = 'grab';
    }
    if (this.minimapDragging) {
      this.minimapDragging = false;
    }
  };

  private jumpFromMinimap(clientX: number, clientY: number): void {
    const rect = this.minimapCanvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    this.renderer.jumpCameraTo(u * MAP_SIZE, v * MAP_SIZE);
  }

  private toggleScoreboard(force?: boolean): void {
    const isHidden = this.scoreboardModal.classList.contains('hidden');
    const open = force !== undefined ? force : isHidden;
    this.scoreboardModal.classList.toggle('hidden', !open);
    if (open) this.renderScoreboard();
  }

  public handleEvents(events: GameEvent[]): void {
    for (const ev of events) {
      if (ev.sfxKind) {
        const important =
          ev.type === 'announce' ||
          ev.type === 'kill' ||
          ev.type === 'turret_destroy' ||
          ev.type === 'boss_kill' ||
          ev.type === 'order';
        if (important) {
          soundEngine.playSfx(ev.sfxKind);
        } else if (ev.x !== undefined && ev.z !== undefined) {
          const d = Math.hypot(ev.x - this.renderer.cameraTarget.x, ev.z - this.renderer.cameraTarget.z);
          if (d < 34) soundEngine.playSfx(ev.sfxKind);
        }
      }

      if (ev.type === 'announce' || ev.type === 'kill' || ev.type === 'turret_destroy' || ev.type === 'boss_kill') {
        this.showBanner(ev.text || '', ev.subText || '', ev.color || '#fbbf24');
        if (ev.text) {
          const clean = ev.text.replace(/[A-Za-z·]+/g, '').trim() || ev.text;
          soundEngine.announceVoice(clean);
        }
      }

      if (ev.type === 'kill' && ev.subText) {
        this.pushFeed(`⚔️ ${ev.subText}`, ev.color || '#fbbf24');
      } else if (ev.type === 'order' && ev.text) {
        this.pushFeed(`🚩 ${ev.text}`, ev.color || '#facc15');
      }
    }
  }

  private showBanner(title: string, sub: string, color: string): void {
    this.bannerEl.innerHTML = `
      <div class="banner-title" style="color:${color}">${title}</div>
      ${sub ? `<div class="banner-sub">${sub}</div>` : ''}
    `;
    this.bannerEl.classList.remove('hidden');
    this.bannerTimer = 3.2;
  }

  private pushFeed(text: string, color: string): void {
    const line = document.createElement('div');
    line.className = 'chat-feed-line';
    line.style.borderLeftColor = color;
    line.textContent = text;
    this.eventFeedEl.appendChild(line);
    while (this.eventFeedEl.children.length > 4) {
      this.eventFeedEl.removeChild(this.eventFeedEl.firstChild!);
    }
    setTimeout(() => line.remove(), 7000);
  }

  public update(snap: WorldSnapshot, _localHeroId: string, dt: number, _pingLabel: string): void {
    this.latestSnap = snap;

    let panX = 0;
    let panZ = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) panX -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) panX += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) panZ -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) panZ += 1;
    if (panX !== 0 || panZ !== 0) {
      const spd = this.renderer.cameraZoom * 1.45 * dt;
      this.renderer.panByWorld(panX * spd, panZ * spd);
    }

    if (this.voiceToastTimer > 0) {
      this.voiceToastTimer -= dt;
      if (this.voiceToastTimer <= 0 && !this.listening && !this.aiBusy) {
        this.voiceToastEl.classList.add('hidden');
      }
    }

    this.fpsFrames++;
    const now = performance.now();
    if (now - this.fpsTime >= 600) {
      this.fpsValue = Math.round((this.fpsFrames * 1000) / (now - this.fpsTime));
      this.fpsFrames = 0;
      this.fpsTime = now;
      this.fpsEl.textContent = `${this.fpsValue} FPS`;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.add('hidden');
    }

    this.scoreRedEl.textContent = String(snap.redKills);
    this.scoreBlueEl.textContent = String(snap.blueKills);
    const mins = Math.floor(snap.time / 60);
    const secs = Math.floor(snap.time % 60);
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    this.updateSquadCards(snap);
    if (!this.scoreboardModal.classList.contains('hidden')) {
      this.renderScoreboard();
    }
    this.renderMinimap(snap);
  }

  private updateSquadCards(snap: WorldSnapshot): void {
    const redHeroes = snap.heroes.filter((h) => h.team === 'red');
    const blueHeroes = snap.heroes.filter((h) => h.team === 'blue');

    const sig = snap.heroes
      .map(
        (h) =>
          `${h.id}:${h.alive}:${Math.round(h.hp / 100)}:${h.level}:${Math.ceil(h.recallCooldown)}:${h.activeOrder?.id || ''}:${this.renderer.followHeroId === h.id}`
      )
      .join('|');
    if (sig === this.lastSquadSig) return;
    this.lastSquadSig = sig;

    // Ultra-compact minimal hero pills so 90%+ of battlefield stays clear!
    this.redSquadEl.innerHTML = redHeroes
      .map((h) => {
        const def = HEROES[h.heroId];
        const col = RED_HERO_COLORS[(h.unitNumber - 1) % 3];
        const hpPct = Math.max(0, Math.min(100, (h.hp / Math.max(1, h.maxHp)) * 100));
        const focused = this.renderer.followHeroId === h.id;
        const rcCd = Math.ceil(h.recallCooldown);
        return `
          <div class="mini-hero-pill ${focused ? 'focused' : ''} ${!h.alive ? 'dead' : ''}" data-focus="${h.id}" style="border-color:${col}">
            <div class="mhp-row">
              <span class="mhp-num" style="background:${col}">${h.unitNumber}</span>
              <span class="mhp-name">${def.name}</span>
              <button class="mhp-btn ${rcCd > 0 ? 'cd' : ''}" data-recall="${h.unitNumber}" title="${rcCd > 0 ? `回城冷却 ${rcCd}s` : '回城'}">${rcCd > 0 ? `${rcCd}` : '🌀'}</button>
              ${h.activeOrder ? `<button class="mhp-btn cancel" data-cancel="${h.unitNumber}" title="取消指令">✕</button>` : ''}
            </div>
            <div class="mhp-bar"><div style="width:${hpPct}%"></div></div>
          </div>
        `;
      })
      .join('');

    this.redSquadEl.querySelectorAll('.mini-hero-pill').forEach((card) => {
      card.addEventListener('click', () => {
        const hid = (card as HTMLElement).dataset.focus!;
        this.renderer.setFollowHero(this.renderer.followHeroId === hid ? null : hid);
      });
    });
    this.redSquadEl.querySelectorAll('[data-recall]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number((btn as HTMLElement).dataset.recall);
        const target = snap.heroes.find((h) => h.team === 'red' && h.unitNumber === idx);
        if (target && target.recallCooldown > 0) {
          this.showVoiceToast(`⏳ 红${idx} 回城冷却中 (${Math.ceil(target.recallCooldown)}s)`, 2.5);
          return;
        }
        soundEngine.playSfx('recall');
        this.callbacks.onIssueOrders([{ heroIndex: idx, action: 'recall', targetCode: 'R-FONT', summary: '回城补血' }]);
      });
    });
    this.redSquadEl.querySelectorAll('[data-cancel]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onCancelOrder(Number((btn as HTMLElement).dataset.cancel));
      });
    });

    this.blueSquadEl.innerHTML = blueHeroes
      .map((h) => {
        const def = HEROES[h.heroId];
        const hpPct = Math.max(0, Math.min(100, (h.hp / Math.max(1, h.maxHp)) * 100));
        return `
          <button class="enemy-chip ${!h.alive ? 'dead' : ''}" data-jump-x="${h.x}" data-jump-z="${h.z}" title="点击查看蓝${h.unitNumber}位置">
            <span class="ec-num">蓝${h.unitNumber}</span>
            <span class="ec-name">${def.name}</span>
            <div class="ec-hp"><div style="width:${hpPct}%"></div></div>
          </button>
        `;
      })
      .join('');

    this.blueSquadEl.querySelectorAll('.enemy-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.renderer.jumpCameraTo(
          Number((btn as HTMLElement).dataset.jumpX),
          Number((btn as HTMLElement).dataset.jumpZ)
        );
      });
    });
  }

  private renderScoreboard(): void {
    if (!this.latestSnap) return;
    const renderTeam = (team: Team, title: string) => {
      const list = this.latestSnap!.heroes.filter((h) => h.team === team);
      return `
        <div class="sb-team ${team}">
          <div class="sb-team-hdr">${title}</div>
          ${list
            .map((h) => {
              const def = HEROES[h.heroId];
              const icons = h.items.map((id) => ITEMS[id]?.icon || '').join(' ');
              return `
                <div class="sb-row">
                  <span class="sb-hero"><strong>${h.unitCode} ${def.name}</strong> <small>Lv.${h.level}</small></span>
                  <span class="sb-player">${h.activeOrder ? h.activeOrder.summary : h.aiStatusText}</span>
                  <span class="sb-kda">${h.kills}/${h.deaths}/${h.assists}</span>
                  <span class="sb-gold">🪙 ${Math.floor(h.gold)}</span>
                  <span class="sb-items">${icons || '-'}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    };
    this.scoreboardBody.innerHTML =
      renderTeam('red', `🔴 我方红队 (${this.latestSnap.redKills})`) +
      renderTeam('blue', `🔵 敌方蓝队 (${this.latestSnap.blueKills})`);
  }

  private renderMinimap(snap: WorldSnapshot): void {
    const ctx = this.minimapCtx;
    const S = this.minimapCanvas.width;
    const mx = (wx: number) => (wx / MAP_SIZE) * S;
    const mz = (wz: number) => (wz / MAP_SIZE) * S;

    ctx.fillStyle = '#0e2420';
    ctx.fillRect(0, 0, S, S);

    ctx.strokeStyle = '#1b556b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(mx(14), mz(14));
    ctx.lineTo(mx(MAP_SIZE - 14), mz(MAP_SIZE - 14));
    ctx.stroke();

    ctx.strokeStyle = '#6c6352';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const lane of ['top', 'mid', 'bot'] as const) {
      ctx.beginPath();
      LANE_WAYPOINTS_RED[lane].forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(mx(p.x), mz(p.z));
        else ctx.lineTo(mx(p.x), mz(p.z));
      });
      ctx.stroke();
    }

    for (const mon of snap.monsters) {
      if (!mon.alive) continue;
      ctx.fillStyle =
        mon.type === 'tyrant'
          ? '#c084fc'
          : mon.type === 'overlord'
          ? '#fbbf24'
          : mon.type === 'red_buff'
          ? '#ef4444'
          : mon.type === 'blue_buff'
          ? '#38bdf8'
          : '#a3e635';
      const r = mon.type === 'tyrant' || mon.type === 'overlord' ? 5 : 2.8;
      ctx.beginPath();
      ctx.arc(mx(mon.x), mz(mon.z), r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const t of snap.turrets) {
      if (!t.alive) continue;
      ctx.fillStyle = t.team === 'red' ? '#f43f5e' : '#38bdf8';
      const sz = t.tier === 'crystal' ? 8 : 5;
      ctx.fillRect(mx(t.x) - sz / 2, mz(t.z) - sz / 2, sz, sz);
    }

    for (const m of snap.minions) {
      ctx.fillStyle = m.team === 'red' ? '#fda4af' : '#93c5fd';
      ctx.fillRect(mx(m.x) - 1.4, mz(m.z) - 1.4, 2.8, 2.8);
    }

    for (const h of snap.heroes) {
      if (h.team !== 'red' || !h.alive || !h.activeOrder) continue;
      ctx.save();
      ctx.strokeStyle = h.activeOrder.color;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mx(h.x), mz(h.z));
      for (const wp of h.activeOrder.waypoints) {
        ctx.lineTo(mx(wp.x), mz(wp.z));
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const h of snap.heroes) {
      if (!h.alive) continue;
      const x = mx(h.x);
      const y = mz(h.z);
      ctx.beginPath();
      ctx.arc(x, y, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = h.team === 'red' ? '#dc2626' : '#2563eb';
      ctx.fill();
      ctx.strokeStyle = h.team === 'red' ? RED_HERO_COLORS[(h.unitNumber - 1) % 3] : '#bae6fd';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(h.unitNumber), x, y + 0.5);
    }

    const halfView = ((this.renderer.cameraZoom * 0.72) / MAP_SIZE) * S;
    const cx = mx(this.renderer.cameraTarget.x);
    const cz = mz(this.renderer.cameraTarget.z);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - halfView, cz - halfView * 0.72, halfView * 2, halfView * 1.44);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    if (this.recognition && this.listening) this.recognition.stop();
    this.root.remove();
  }
}
