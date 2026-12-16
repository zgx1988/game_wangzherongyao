import { AiCommandResult, LLM_PRESETS, LlmProvider, aiCommander } from '../ai/AiCommander';
import { soundEngine } from '../audio/SoundEngine';
import { GameRenderer } from '../render/GameRenderer';
import { LANE_WAYPOINTS_RED, MAP_LANDMARKS, MAP_SIZE, RED_HERO_COLORS } from '../sim/constants';
import { TacticalOrderInput } from '../sim/GameSimulation';
import { HEROES } from '../sim/heroes';
import { ITEMS } from '../sim/items';
import { GameEvent, HeroState, Team, WorldSnapshot } from '../sim/types';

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
  private minimapDragging = false;
  private simSpeed = 1;

  // Voice Recognition state
  private recognition: SpeechRecLike | null = null;
  private listening = false;
  private listeningMode: 'none' | 'browser' | 'server' = 'none';
  private voiceEnginePref: 'auto' | 'server' =
    (localStorage.getItem('hog_voice_engine') as 'auto' | 'server') || 'auto';
  private aiBusy = false;
  private drawerOpen = false;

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
  private aiDrawerEl!: HTMLElement;
  private aiLogEl!: HTMLElement;
  private aiInputEl!: HTMLInputElement;
  private aiVoiceBtn!: HTMLElement;
  private aiModelBadgeEl!: HTMLElement;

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
        <canvas class="hud-minimap" width="176" height="176"></canvas>
        <div class="hud-minimap-label">战略小地图 · 点击/拖动平移</div>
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
          <button id="btnCombatView" class="hud-tool-btn" title="恢复默认王者近景视角">🎯 战斗视角</button>
          <button id="btnPanoramic" class="hud-tool-btn" title="拉远查看 240x240 峡谷全景 (Space)">🔭 全景</button>
          <button id="btnToggleLabels" class="hud-tool-btn active" title="显示/隐藏建筑与点位代码">🏷️ 点位</button>
          <button id="btnLandmarkGuide" class="hud-tool-btn" title="查看地图全部点位代码表">🗺️ 代码表</button>
          <button id="btnOpenAiCfg" class="hud-tool-btn gold" title="配置 DeepSeek / MiniMax API Key">🧠 AI模型</button>
          <button id="btnScoreboard" class="hud-icon-btn" title="实时战绩 (Tab)">📊</button>
          <button id="btnSettings" class="hud-icon-btn" title="声音与画质设置">⚙️</button>
        </div>
        <div id="blueSquadBar" class="enemy-mini-bar"></div>
      </div>

      <!-- CENTER ANNOUNCEMENT BANNER -->
      <div id="hudBanner" class="hud-banner hidden"></div>

      <!-- RIGHT-MID EVENT FEED -->
      <div id="hudEventFeed" class="hud-chat-feed commander-feed"></div>

      <!-- BOTTOM LEFT: Red Squad 3-Hero Tactical Status & Route Cards -->
      <div class="red-squad-dock">
        <div class="squad-dock-title">
          <span>🔴 我方红队作战编队（点击卡片定位视角）</span>
          <button id="btnCancelAllOrders" class="btn-mini-ghost">全部自由发挥</button>
        </div>
        <div id="redSquadCards" class="red-squad-cards"></div>
      </div>

      <!-- BOTTOM CENTER: Pan / Zoom Camera Hint -->
      <div class="hud-pc-hint commander-hint">
        🖱️ 左键拖动地图/WASD自由平移全景 · 滚轮缩放视角 · 点击右下角AI球语音或文字下达战术指令
      </div>

      <!-- BOTTOM RIGHT: Floating AI Commander Orb + Expandable Voice/Text Drawer! -->
      <div class="ai-orb-anchor">
        <div id="aiDrawer" class="ai-drawer hidden">
          <div class="ai-drawer-head">
            <div>
              <strong>🤖 红方 AI 战术副官</strong>
              <span id="aiModelBadge" class="ai-model-badge">${aiCommander.getStatusBadge()}</span>
            </div>
            <div class="ai-drawer-head-btns">
              <button id="aiVoiceModeBtn" class="btn-mini-ghost" title="切换语音识别引擎：自动(浏览器→Windows本机) 或 始终使用Windows本机离线语音">${
                this.voiceEnginePref === 'server' ? '🖥️ 本机语音' : '🎙️ 自动语音'
              }</button>
              <button id="aiDrawerCfgBtn" class="btn-mini-gold">⚙️ API设置</button>
              <button id="aiDrawerCloseBtn" class="btn-mini-ghost">收起</button>
            </div>
          </div>

          <div id="aiLog" class="ai-log">
            <div class="ai-msg sys">
              指挥官您好！红方 1/2/3 号英雄默认自主发育打野推塔。您可以随时用文字或语音调遣他们，例如：<br/>
              <em>「1号和2号去中路3号塔攻击他们的3号英雄」</em> 或 <em>「3号去中间把大怪打掉」</em>！
            </div>
          </div>

          <div class="ai-quick-chips">
            <button class="q-chip" data-cmd="1号和2号去蓝方中路3号塔攻击他们的3号英雄">⚔️ 1&2号中3塔抓蓝3</button>
            <button class="q-chip" data-cmd="3号去中间把大怪打掉">🐉 3号打中间大怪</button>
            <button class="q-chip" data-cmd="全员去中路左草丛埋伏偷袭">🌿 全员中草埋伏</button>
            <button class="q-chip" data-cmd="1号和2号推掉蓝方中路1号塔">🗼 1&2号推蓝中1塔</button>
            <button class="q-chip" data-cmd="全员回防红方水晶">🛡️ 全员回防</button>
            <button class="q-chip" data-cmd="取消指令，大家自由发挥">🔄 自由发挥</button>
          </div>

          <div class="ai-input-row">
            <button id="aiVoiceBtn" class="ai-voice-btn" title="点击开始中文语音指挥">🎙️</button>
            <input id="aiTextInput" type="text" placeholder="输入战术指令，如：3号去打暴君 / 1号回城..." />
            <button id="aiSendBtn" class="ai-send-btn">下达</button>
          </div>
        </div>

        <button id="aiOrbBtn" class="ai-orb-btn" title="点击打开 AI 语音/文字战术指挥官">
          <span class="orb-ring"></span>
          <span class="orb-core">
            <span class="orb-icon">🎙️</span>
            <span class="orb-label">AI指挥</span>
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
    this.aiDrawerEl = this.root.querySelector('#aiDrawer')!;
    this.aiLogEl = this.root.querySelector('#aiLog')!;
    this.aiInputEl = this.root.querySelector('#aiTextInput') as HTMLInputElement;
    this.aiVoiceBtn = this.root.querySelector('#aiVoiceBtn')!;
    this.aiModelBadgeEl = this.root.querySelector('#aiModelBadge')!;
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

    // 3D Canvas Free-Pan Drag & Wheel Zoom!
    const canvas = this.renderer.renderer.domElement;
    canvas.style.cursor = 'grab';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      soundEngine.unlock();
      this.panning = true;
      this.panPointerId = e.pointerId;
      this.lastPan = { x: e.clientX, y: e.clientY };
      canvas.style.cursor = 'grabbing';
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
    this.root.querySelector('#aiDrawerCfgBtn')!.addEventListener('click', () => this.openAiConfigModal());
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
      this.appendAiLog('sys', '已取消全部指令，红方 3 名英雄恢复自主升级打野推塔。');
    });

    // Floating Bottom-Right AI Commander Orb!
    this.orbBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playSfx('ui_click');
      this.toggleDrawer();
    });
    this.root.querySelector('#aiDrawerCloseBtn')!.addEventListener('click', () => this.toggleDrawer(false));

    // Quick tactical command chips
    this.root.querySelectorAll('.q-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const cmd = (chip as HTMLElement).dataset.cmd || '';
        if (cmd) this.submitCommand(cmd);
      });
    });

    // Send text command
    this.root.querySelector('#aiSendBtn')!.addEventListener('click', () => {
      this.submitCommand(this.aiInputEl.value);
    });
    this.aiInputEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.submitCommand(this.aiInputEl.value);
      }
    });

    // Voice recognition button & engine switcher
    this.aiVoiceBtn.addEventListener('click', () => {
      soundEngine.unlock();
      this.toggleVoiceRecognition();
    });
    this.root.querySelector('#aiVoiceModeBtn')!.addEventListener('click', (e) => {
      soundEngine.playSfx('ui_click');
      this.voiceEnginePref = this.voiceEnginePref === 'auto' ? 'server' : 'auto';
      localStorage.setItem('hog_voice_engine', this.voiceEnginePref);
      (e.currentTarget as HTMLElement).textContent =
        this.voiceEnginePref === 'server' ? '🖥️ 本机语音' : '🎙️ 自动语音';
      this.appendAiLog(
        'sys',
        this.voiceEnginePref === 'server'
          ? '已切换为 <strong>Windows 本机中文语音识别</strong>（无需浏览器麦克风权限、无需翻墙）。'
          : '已切换为 <strong>自动语音模式</strong>（优先浏览器语音，失败时自动切换本机语音）。'
      );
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

  private toggleDrawer(force?: boolean): void {
    this.drawerOpen = force !== undefined ? force : !this.drawerOpen;
    this.aiDrawerEl.classList.toggle('hidden', !this.drawerOpen);
    this.orbBtn.classList.toggle('open', this.drawerOpen);
    if (this.drawerOpen) {
      this.aiModelBadgeEl.textContent = aiCommander.getStatusBadge();
      setTimeout(() => this.aiInputEl.focus(), 60);
    }
  }

  private setListeningUi(active: boolean, placeholder?: string): void {
    this.listening = active;
    this.aiVoiceBtn.classList.toggle('listening', active);
    this.orbBtn.classList.toggle('listening', active);
    this.aiVoiceBtn.textContent = active ? '⏹️' : '🎙️';
    this.aiInputEl.placeholder = active
      ? placeholder || '🎙️ 正在聆听中文语音指令，请说话...'
      : '输入战术指令，如：3号去打暴君 / 1号回城...';
  }

  private async runServerVoiceListen(reasonNote?: string): Promise<void> {
    if (reasonNote) {
      this.appendAiLog('sys', reasonNote);
    }
    this.listeningMode = 'server';
    this.setListeningUi(true, '🖥️ Windows 本机语音聆听中，请直接对着麦克风说指令...');
    try {
      const res = await fetch('/api/stt/listen', { method: 'POST' });
      const data = await res.json();
      this.listeningMode = 'none';
      this.setListeningUi(false);

      if (data.ok && data.text) {
        this.aiInputEl.value = data.text;
        this.submitCommand(data.text);
      } else if (data.ok && data.empty) {
        this.appendAiLog('sys', '未听清语音内容（超时未检测到说话），请靠近麦克风重试。');
      } else {
        this.appendAiLog('err', `本机语音识别失败：${data.error || '请检查 Windows 麦克风是否开启'}`);
      }
    } catch {
      this.listeningMode = 'none';
      this.setListeningUi(false);
      this.appendAiLog(
        'err',
        '无法连接本机语音接口。请用电脑访问 <code>http://localhost:3000</code> 并在浏览器地址栏左侧允许麦克风权限。'
      );
    }
  }

  private async toggleVoiceRecognition(): Promise<void> {
    if (this.listening) {
      if (this.listeningMode === 'browser' && this.recognition) {
        this.recognition.stop();
      } else if (this.listeningMode === 'server') {
        fetch('/api/stt/stop', { method: 'POST' }).catch(() => {});
      }
      this.listeningMode = 'none';
      this.setListeningUi(false);
      return;
    }

    // If user explicitly prefers local Windows voice engine, use it directly!
    if (this.voiceEnginePref === 'server') {
      await this.runServerVoiceListen();
      return;
    }

    // Check secure context first (http://192.168.x.x is insecure and browsers always block mic with not-allowed!)
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      await this.runServerVoiceListen(
        '⚠️ 浏览器禁止非 HTTPS 局域网地址调用麦克风（not-allowed），已自动为你切换为 <strong>Windows 本机离线语音</strong>！请直接说话：'
      );
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      await this.runServerVoiceListen('当前浏览器无内置语音 API，已自动切换为 <strong>Windows 本机离线语音</strong>！请说话：');
      return;
    }

    // Explicitly request microphone permission first so Chrome/Edge pops up the real permission dialog!
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch (permErr: any) {
        const ename = permErr?.name || 'NotAllowedError';
        await this.runServerVoiceListen(
          `⚠️ 浏览器麦克风权限受限 (${ename}，可在地址栏左侧锁图标→允许麦克风)，已自动切换为 <strong>Windows 本机离线语音</strong>！请直接说话：`
        );
        return;
      }
    }

    const rec: SpeechRecLike = new SR();
    rec.lang = 'zh-CN';
    rec.continuous = false;
    rec.interimResults = true;
    this.recognition = rec;
    this.listeningMode = 'browser';
    this.setListeningUi(true, '🎙️ 浏览器语音聆听中，请说中文战术指令...');

    let finalTranscript = '';
    let fellBackToServer = false;

    rec.onresult = (ev: any) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalTranscript += res[0].transcript;
        else interim += res[0].transcript;
      }
      this.aiInputEl.value = finalTranscript || interim;
    };

    rec.onerror = (ev: any) => {
      const code = ev?.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network') {
        fellBackToServer = true;
        this.listeningMode = 'none';
        this.setListeningUi(false);
        const why =
          code === 'network'
            ? 'Chrome 浏览器云端语音无法连接（需代理）'
            : `浏览器拒绝语音权限 (${code})`;
        this.runServerVoiceListen(`⚠️ ${why}，已自动切换为 <strong>Windows 本机离线中文语音</strong>！请直接说话：`);
      } else if (code === 'no-speech') {
        this.appendAiLog('sys', '未检测到说话声音，请点击 🎙️ 再试一次。');
      } else {
        this.appendAiLog('err', `语音识别异常 (${code})，可点击右上角「🎙️ 自动语音」切至「🖥️ 本机语音」。`);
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
      await this.runServerVoiceListen('浏览器语音启动失败，已自动切换 <strong>Windows 本机离线语音</strong>！请直接说话：');
    }
  }

  private async submitCommand(rawText: string): Promise<void> {
    const text = rawText.trim();
    if (!text || this.aiBusy || !this.latestSnap) return;

    this.aiInputEl.value = '';
    this.aiBusy = true;
    this.orbBtn.classList.add('thinking');
    this.appendAiLog('user', `指挥官：${text}`);

    const thinkingRow = this.appendAiLog('sys', '🧠 AI 正在分析战场局势并规划路线...');
    const res: AiCommandResult = await aiCommander.processCommand(text, this.latestSnap);
    thinkingRow.remove();

    this.aiBusy = false;
    this.orbBtn.classList.remove('thinking');

    if (res.orders.length > 0) {
      this.callbacks.onIssueOrders(res.orders);
      soundEngine.playSfx('ping');
    }

    const orderSummary = res.orders
      .map((o) => `<span class="order-chip">红${o.heroIndex}: ${o.summary || o.action}</span>`)
      .join(' ');
    this.appendAiLog(
      'ai',
      `<strong>[${res.source} · ${res.latencyMs}ms]</strong> ${res.reply}${
        orderSummary ? `<div class="order-chip-row">${orderSummary}</div>` : ''
      }${res.error ? `<div class="ai-err-note">⚠️ ${res.error}</div>` : ''}`
    );

    if (res.reply) {
      soundEngine.announceVoice(res.reply.replace(/（.*?）/g, ''));
    }
  }

  private appendAiLog(kind: 'user' | 'ai' | 'sys' | 'err', html: string): HTMLElement {
    const div = document.createElement('div');
    div.className = `ai-msg ${kind}`;
    div.innerHTML = html;
    this.aiLogEl.appendChild(div);
    this.aiLogEl.scrollTop = this.aiLogEl.scrollHeight;
    return div;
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
            <label>API Key（仅保存在本机浏览器 localStorage）</label>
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
        this.aiModelBadgeEl.textContent = aiCommander.getStatusBadge();
      };

      body.querySelector('#cfgSaveBtn')!.addEventListener('click', () => {
        readFields();
        soundEngine.playSfx('buy_item');
        this.aiConfigModal.classList.add('hidden');
        this.appendAiLog('sys', `已切换 AI 指挥模型为：<strong>${aiCommander.getStatusBadge()}</strong>`);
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
    while (this.eventFeedEl.children.length > 5) {
      this.eventFeedEl.removeChild(this.eventFeedEl.firstChild!);
    }
    setTimeout(() => line.remove(), 8000);
  }

  public update(snap: WorldSnapshot, _localHeroId: string, dt: number, _pingLabel: string): void {
    this.latestSnap = snap;

    // Keyboard WASD / Arrow smooth panoramic camera panning!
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

    // FPS counter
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
          `${h.id}:${h.alive}:${Math.round(h.hp / 80)}:${h.level}:${h.kills}:${h.deaths}:${Math.ceil(h.recallCooldown)}:${h.activeOrder?.id || ''}:${h.aiStatusText}:${this.renderer.followHeroId === h.id}`
      )
      .join('|');
    if (sig === this.lastSquadSig) return;
    this.lastSquadSig = sig;

    this.redSquadEl.innerHTML = redHeroes
      .map((h) => {
        const def = HEROES[h.heroId];
        const col = RED_HERO_COLORS[(h.unitNumber - 1) % 3];
        const hpPct = Math.max(0, Math.min(100, (h.hp / Math.max(1, h.maxHp)) * 100));
        const focused = this.renderer.followHeroId === h.id;
        const rcCd = Math.ceil(h.recallCooldown);
        return `
          <div class="squad-card ${focused ? 'focused' : ''} ${!h.alive ? 'dead' : ''}" data-focus="${h.id}" style="border-color:${col}">
            <div class="sq-top">
              <span class="sq-num" style="background:${col}">红${h.unitNumber}</span>
              <div class="sq-title">
                <strong>${def.name} <em class="sq-role">${def.role}</em></strong>
                <small>Lv.${h.level} · ${h.kills}/${h.deaths}/${h.assists} · 🪙${Math.floor(h.gold)}</small>
              </div>
              <button class="sq-recall ${rcCd > 0 ? 'cooling' : ''}" data-recall="${h.unitNumber}" title="${
                rcCd > 0 ? `回城冷却中，剩余 ${rcCd} 秒` : '下令立即回城补血 (45s冷却)'
              }">${rcCd > 0 ? `⏳${rcCd}s` : '🌀回城'}</button>
              ${
                h.activeOrder
                  ? `<button class="sq-cancel" data-cancel="${h.unitNumber}" title="取消指令恢复自主">✕</button>`
                  : ''
              }
            </div>
            <div class="sq-hp-track">
              <div class="sq-hp-fill" style="width:${hpPct}%"></div>
            </div>
            <div class="sq-status ${h.activeOrder ? 'ordered' : ''}" style="${h.activeOrder ? `color:${col}` : ''}">
              ${h.activeOrder ? `🚩 ${h.activeOrder.summary}` : `🤖 ${h.aiStatusText}`}
            </div>
          </div>
        `;
      })
      .join('');

    this.redSquadEl.querySelectorAll('.squad-card').forEach((card) => {
      card.addEventListener('click', () => {
        const hid = (card as HTMLElement).dataset.focus!;
        this.renderer.setFollowHero(this.renderer.followHeroId === hid ? null : hid);
      });
    });
    this.redSquadEl.querySelectorAll('.sq-recall').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number((btn as HTMLElement).dataset.recall);
        const target = snap.heroes.find((h) => h.team === 'red' && h.unitNumber === idx);
        if (target && target.recallCooldown > 0) {
          this.pushFeed(`⏳ 红${idx} 回城冷却中（剩余 ${Math.ceil(target.recallCooldown)} 秒）`, '#fbbf24');
          return;
        }
        soundEngine.playSfx('recall');
        this.callbacks.onIssueOrders([{ heroIndex: idx, action: 'recall', targetCode: 'R-FONT', summary: '回城补血' }]);
      });
    });
    this.redSquadEl.querySelectorAll('.sq-cancel').forEach((btn) => {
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
            <span class="ec-name">${def.name} Lv.${h.level}</span>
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

    // River diagonal
    ctx.strokeStyle = '#1b556b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(mx(14), mz(14));
    ctx.lineTo(mx(146), mz(146));
    ctx.stroke();

    // 3 Lanes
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

    // Jungle camps & Bosses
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

    // Turrets & Crystals
    for (const t of snap.turrets) {
      if (!t.alive) continue;
      ctx.fillStyle = t.team === 'red' ? '#f43f5e' : '#38bdf8';
      const sz = t.tier === 'crystal' ? 8 : 5;
      ctx.fillRect(mx(t.x) - sz / 2, mz(t.z) - sz / 2, sz, sz);
    }

    // Minions
    for (const m of snap.minions) {
      ctx.fillStyle = m.team === 'red' ? '#fda4af' : '#93c5fd';
      ctx.fillRect(mx(m.x) - 1.4, mz(m.z) - 1.4, 2.8, 2.8);
    }

    // LIVE PLANNED TACTICAL ROUTES ON MINIMAP!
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

    // Numbered Hero Circles (1, 2, 3)!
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

    // Current Camera Viewport Box
    const halfView = (this.renderer.cameraZoom * 0.72 / MAP_SIZE) * S;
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
