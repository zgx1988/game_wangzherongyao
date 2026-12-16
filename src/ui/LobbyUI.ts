import { LLM_PRESETS, LlmProvider, aiCommander } from '../ai/AiCommander';
import { soundEngine } from '../audio/SoundEngine';
import { HeroPreview3D } from '../render/HeroPreview3D';
import { HEROES, HERO_LIST, HERO_ROLES } from '../sim/heroes';
import { ITEMS } from '../sim/items';
import { AiDifficulty, HeroId, Team, WorldSnapshot } from '../sim/types';

export interface CommanderMatchOptions {
  redHeroes: [HeroId, HeroId, HeroId];
  blueHeroes: [HeroId, HeroId, HeroId];
  difficulty: AiDifficulty;
}

export interface LobbyActions {
  onStartMatch: (opts: CommanderMatchOptions) => void;
  onReplay: () => void;
  onBackHome: () => void;
}

export class LobbyUI {
  private container: HTMLElement;
  private actions: LobbyActions;
  private preview3D: HeroPreview3D | null = null;

  public redHeroes: [HeroId, HeroId, HeroId] = ['lubu', 'daji', 'libai'];
  public blueHeroes: [HeroId, HeroId, HeroId] = ['zhangfei', 'zhugeliang', 'sunshangxiang'];
  public difficulty: AiDifficulty = 'normal';
  private activeSlot = 0; // 0, 1, 2 for editing Red 1/2/3 hero
  private roleFilter: string = '全部';
  private view: 'home' | 'post_match' = 'home';
  private postSnap: WorldSnapshot | null = null;

  constructor(container: HTMLElement, actions: LobbyActions) {
    this.container = container;
    this.actions = actions;
  }

  public showHome(): void {
    this.view = 'home';
    this.render();
  }

  public showPostMatch(snap: WorldSnapshot): void {
    this.postSnap = snap;
    this.view = 'post_match';
    this.render();
  }

  public destroy(): void {
    if (this.preview3D) {
      this.preview3D.dispose();
      this.preview3D = null;
    }
    this.container.innerHTML = '';
  }

  private render(): void {
    if (this.preview3D) {
      this.preview3D.dispose();
      this.preview3D = null;
    }
    if (this.view === 'post_match') this.renderPostMatch();
    else this.renderHome();
  }

  private renderHome(): void {
    const previewHeroId = this.redHeroes[this.activeSlot];
    const hero = HEROES[previewHeroId];
    const prov = aiCommander.config.provider;
    const preset = LLM_PRESETS[prov];
    const savedKey = aiCommander.config.apiKeys[prov] || '';
    const savedModel = aiCommander.config.models[prov] || preset.defaultModel;
    const savedUrl = aiCommander.config.baseUrls[prov] || preset.defaultBaseUrl;

    this.container.innerHTML = `
      <div class="lobby-screen home-screen commander-lobby">
        <header class="lobby-header">
          <div class="brand-block">
            <div class="brand-emblem">⚔️</div>
            <div>
              <h1 class="brand-title">荣耀峡谷 <span>AI 3v3 指挥版</span></h1>
              <div class="brand-sub">红方 3 英雄 · AI 大模型语音/文字战略指挥 VS 蓝方纯电脑军团</div>
            </div>
          </div>
          <div class="header-right">
            <select id="lobbyDiffSel" class="styled-select">
              <option value="easy" ${this.difficulty === 'easy' ? 'selected' : ''}>AI 对战强度：入门</option>
              <option value="normal" ${this.difficulty === 'normal' ? 'selected' : ''}>AI 对战强度：标准</option>
              <option value="hard" ${this.difficulty === 'hard' ? 'selected' : ''}>AI 对战强度：王者</option>
            </select>
            <button id="homeMuteBtn" class="btn-glass">${soundEngine.muted ? '🔇 静音' : '🔊 音效开'}</button>
          </div>
        </header>

        <main class="commander-home-grid">
          <!-- LEFT: 3D Hero Stage + Red 1/2/3 Squad Lineup -->
          <section class="home-stage">
            <div class="stage-hero-badge">
              <span class="role-chip">我方红队 ${this.activeSlot + 1}号英雄 · ${hero.role}</span>
              <h2>${hero.title} · ${hero.name}</h2>
              <p>拖动可 360° 旋转赏析 3D 英雄建模</p>
            </div>
            <div id="homePreview3D" class="preview-3d-box"></div>

            <div class="squad-slot-picker">
              ${[0, 1, 2]
                .map((idx) => {
                  const h = HEROES[this.redHeroes[idx]];
                  const laneTag = idx === 0 ? '上路' : idx === 1 ? '中路' : '打野/下路';
                  return `
                  <button class="red-slot-btn ${idx === this.activeSlot ? 'active' : ''}" data-slot="${idx}">
                    <span class="rs-num">红${idx + 1}</span>
                    <div>
                      <strong>${h.name}</strong>
                      <small>${laneTag} · ${h.role}</small>
                    </div>
                  </button>`;
                })
                .join('')}
            </div>

            <div class="role-filter-row">
              ${HERO_ROLES.map(
                (r) => `<button class="role-filter-btn ${this.roleFilter === r ? 'active' : ''}" data-role="${r}">${r}${r === '全部' ? `(${HERO_LIST.length})` : ''}</button>`
              ).join('')}
            </div>

            <div class="stage-hero-dots">
              ${HERO_LIST.filter((h) => this.roleFilter === '全部' || h.role === this.roleFilter)
                .map(
                  (h) => `
                <button class="hero-mini-chip ${h.id === previewHeroId ? 'active' : ''}" data-hid="${h.id}" title="${h.title} · ${h.passiveDesc}">
                  <span class="dot" style="background:${h.primaryColor}"></span>${h.name}<em>${h.role}</em>
                </button>`
                )
                .join('')}
            </div>
          </section>

          <!-- RIGHT: AI LLM Config (DeepSeek V4.1 / MiniMax M3.1) + Launch -->
          <section class="commander-setup-col">
            <div class="setup-card ai-setup-card">
              <div class="setup-card-head">
                <h3>🧠 红方 AI 大模型战术副官配置</h3>
                <span class="ai-model-badge">${aiCommander.getStatusBadge()}</span>
              </div>

              <div class="cfg-field">
                <label>模型引擎（支持 DeepSeek V4.1 Flash 与 MiniMax M3.1）</label>
                <select id="lobbyProvSel" class="styled-select full">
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
                  <label>API Key（留空将自动使用内置离线中文引擎兜底）</label>
                  <input id="lobbyApiKey" type="password" value="${savedKey}" placeholder="${preset.keyPlaceholder}" />
                </div>
                <div class="cfg-two-col">
                  <div class="cfg-field">
                    <label>Model ID</label>
                    <input id="lobbyModel" type="text" value="${savedModel}" />
                  </div>
                  <div class="cfg-field">
                    <label>API Base URL</label>
                    <input id="lobbyBaseUrl" type="text" value="${savedUrl}" />
                  </div>
                </div>
              `
                  : ''
              }

              <div id="lobbyTestOut" class="cfg-test-result hidden"></div>
              <div class="cfg-actions compact">
                <button id="lobbyTestBtn" class="btn-glass">📡 测试 API 连通性</button>
                <button id="lobbySaveBtn" class="btn-glass">💾 保存配置</button>
              </div>
            </div>

            <div class="setup-card enemy-preview-card">
              <div class="setup-card-head">
                <h3>🔵 敌方蓝队纯电脑阵容（地图上方）</h3>
                <button id="btnRandBlue" class="btn-mini-ghost">🎲 随机敌方3将</button>
              </div>
              <div class="blue-preview-row">
                ${this.blueHeroes
                  .map((hid, idx) => {
                    const bh = HEROES[hid];
                    return `<div class="blue-pill"><strong>蓝${idx + 1}</strong> ${bh.name} <small>${bh.role}</small></div>`;
                  })
                  .join('')}
              </div>
              <div class="how-to-command">
                <strong>💡 指挥玩法说明：</strong>
                红蓝双方 3v3 全自动对决（带兵线、打野、升级、买装、推塔）。你可自由拖动缩放地图看全景，点击右下角 <strong>🎙️ AI指挥球</strong>，用语音或文字说：
                <em>「1号和2号去蓝方中路3号塔攻击他们的3号英雄」「3号去中间把大怪打掉」</em>，地图将立刻画出规划路线并执行！
              </div>
            </div>

            <button id="startCommanderBtn" class="btn-gold-lg launch-btn">
              ⚔️ 进入荣耀峡谷 · 开启 3v3 AI 战略指挥对决
            </button>
          </section>
        </main>
      </div>
    `;

    const el = this.container.querySelector('#homePreview3D') as HTMLElement | null;
    if (el) {
      this.preview3D = new HeroPreview3D(el);
      this.preview3D.setHero(previewHeroId);
    }

    const persistAiForm = () => {
      const keyEl = this.container.querySelector('#lobbyApiKey') as HTMLInputElement | null;
      const modelEl = this.container.querySelector('#lobbyModel') as HTMLInputElement | null;
      const urlEl = this.container.querySelector('#lobbyBaseUrl') as HTMLInputElement | null;
      aiCommander.saveConfig({
        provider: prov,
        apiKeys: keyEl ? { [prov]: keyEl.value.trim() } : {},
        models: modelEl ? { [prov]: modelEl.value.trim() || preset.defaultModel } : {},
        baseUrls: urlEl ? { [prov]: urlEl.value.trim() || preset.defaultBaseUrl } : {},
      });
    };

    (this.container.querySelector('#lobbyDiffSel') as HTMLSelectElement).addEventListener('change', (e) => {
      this.difficulty = (e.target as HTMLSelectElement).value as AiDifficulty;
    });

    this.container.querySelector('#homeMuteBtn')!.addEventListener('click', (e) => {
      soundEngine.unlock();
      const muted = soundEngine.toggleMute();
      (e.currentTarget as HTMLElement).textContent = muted ? '🔇 静音' : '🔊 音效开';
    });

    this.container.querySelectorAll('.red-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.playSfx('ui_click');
        soundEngine.startBgm('lobby');
        persistAiForm();
        this.activeSlot = Number((btn as HTMLElement).dataset.slot);
        this.renderHome();
      });
    });

    this.container.querySelectorAll('.role-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.playSfx('ui_click');
        persistAiForm();
        this.roleFilter = (btn as HTMLElement).dataset.role || '全部';
        this.renderHome();
      });
    });

    this.container.querySelector('#btnRandBlue')?.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      persistAiForm();
      const pool = HERO_LIST.map((h) => h.id).sort(() => Math.random() - 0.5);
      this.blueHeroes = [pool[0], pool[1], pool[2]];
      this.renderHome();
    });

    this.container.querySelectorAll('.hero-mini-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.playSfx('ui_click');
        soundEngine.startBgm('lobby');
        persistAiForm();
        const hid = (btn as HTMLElement).dataset.hid as HeroId;
        this.redHeroes[this.activeSlot] = hid;
        this.renderHome();
      });
    });

    (this.container.querySelector('#lobbyProvSel') as HTMLSelectElement).addEventListener('change', (e) => {
      persistAiForm();
      aiCommander.saveConfig({ provider: (e.target as HTMLSelectElement).value as LlmProvider });
      this.renderHome();
    });

    this.container.querySelector('#lobbySaveBtn')!.addEventListener('click', () => {
      persistAiForm();
      soundEngine.playSfx('buy_item');
      const out = this.container.querySelector('#lobbyTestOut') as HTMLElement;
      out.className = 'cfg-test-result ok';
      out.textContent = `✅ 已保存配置：${aiCommander.getStatusBadge()}`;
    });

    this.container.querySelector('#lobbyTestBtn')!.addEventListener('click', async () => {
      persistAiForm();
      const out = this.container.querySelector('#lobbyTestOut') as HTMLElement;
      out.className = 'cfg-test-result';
      out.textContent = '⏳ 正在测试与大模型的通信连接...';
      const r = await aiCommander.testConnection();
      out.className = `cfg-test-result ${r.ok ? 'ok' : 'fail'}`;
      out.textContent = r.ok ? `✅ ${r.message}` : `❌ ${r.message}`;
    });

    this.container.querySelector('#startCommanderBtn')!.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playSfx('skill_holy');
      persistAiForm();
      this.actions.onStartMatch({
        redHeroes: [...this.redHeroes] as [HeroId, HeroId, HeroId],
        blueHeroes: [...this.blueHeroes] as [HeroId, HeroId, HeroId],
        difficulty: this.difficulty,
      });
    });
  }

  private renderPostMatch(): void {
    const snap = this.postSnap;
    if (!snap) {
      this.showHome();
      return;
    }
    const won = snap.winner === 'red';
    const mvpScore = (h: (typeof snap.heroes)[number]) =>
      h.kills * 3 + h.assists * 1.5 - h.deaths * 1.2 + h.damageDealt / 5000;
    const findMvpId = (team: Team) =>
      snap.heroes.filter((h) => h.team === team).sort((a, b) => mvpScore(b) - mvpScore(a))[0]?.id;

    const renderTable = (team: Team, label: string, mvpId?: string) => `
      <div class="post-team ${team}">
        <h3>${label}</h3>
        ${snap.heroes
          .filter((h) => h.team === team)
          .map((h) => {
            const def = HEROES[h.heroId];
            const itemsHtml = h.items.map((id) => ITEMS[id]?.icon || '').join(' ');
            return `
              <div class="post-row">
                <span class="p-hero">${h.unitCode} ${def.name} ${h.id === mvpId ? '<em class="mvp-tag">MVP</em>' : ''}</span>
                <span class="p-name">Lv.${h.level}</span>
                <span class="p-kda">${h.kills} / ${h.deaths} / ${h.assists}</span>
                <span class="p-dmg">输出 ${Math.round(h.damageDealt)}</span>
                <span class="p-gold">🪙 ${Math.floor(h.gold)}</span>
                <span class="p-items">${itemsHtml || '-'}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    this.container.innerHTML = `
      <div class="lobby-screen post-screen">
        <div class="post-hero-banner ${won ? 'win' : 'lose'}">
          <h1>${won ? '🏆 红方胜利 · 战略大捷！' : '💀 蓝方获胜 · 重整旗鼓'}</h1>
          <p>我方红队 ${snap.redKills} : ${snap.blueKills} 敌方蓝队 · 耗时 ${Math.floor(snap.time / 60)}分${Math.floor(snap.time % 60)}秒</p>
        </div>

        <div class="post-tables">
          ${renderTable('red', '🔴 我方红队战绩', findMvpId('red'))}
          ${renderTable('blue', '🔵 敌方蓝队战绩', findMvpId('blue'))}
        </div>

        <div class="post-actions">
          <button id="postReplayBtn" class="btn-gold-lg">⚔️ 再战一局</button>
          <button id="postHomeBtn" class="btn-glass">返回战略大厅</button>
        </div>
      </div>
    `;

    this.container.querySelector('#postReplayBtn')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.actions.onReplay();
    });
    this.container.querySelector('#postHomeBtn')!.addEventListener('click', () => {
      soundEngine.playSfx('ui_click');
      this.actions.onBackHome();
    });
  }
}
