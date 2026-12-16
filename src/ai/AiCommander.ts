import { MAP_LANDMARKS } from '../sim/constants';
import { TacticalOrderInput } from '../sim/GameSimulation';
import { HEROES } from '../sim/heroes';
import { TacticalAction, WorldSnapshot } from '../sim/types';

export type LlmProvider = 'deepseek' | 'minimax_cn' | 'minimax_io' | 'custom' | 'local';

export interface ProviderPreset {
  id: LlmProvider;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
  hint: string;
}

export const LLM_PRESETS: Record<LlmProvider, ProviderPreset> = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek V4.1 Flash (最新推荐)',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    keyPlaceholder: 'sk-xxxxxxxxxxxxxxxxxxxxxxxx',
    hint: '官方接口 deepseek-flash（底层为 DeepSeek-V4.1-Flash，响应极快）',
  },
  minimax_cn: {
    id: 'minimax_cn',
    label: 'MiniMax M3.1 (国内版)',
    defaultBaseUrl: 'https://api.minimaxi.com/v1',
    defaultModel: 'MiniMax-M3.1-Flash',
    keyPlaceholder: '输入 MiniMax 国内开放平台 API Key',
    hint: '中国大陆 platform.minimaxi.com 申请的 Key，可按需改为 MiniMax-M3.1',
  },
  minimax_io: {
    id: 'minimax_io',
    label: 'MiniMax M3.1 (国际版)',
    defaultBaseUrl: 'https://api.minimax.io/v1',
    defaultModel: 'MiniMax-M3.1-Flash',
    keyPlaceholder: '输入 MiniMax.io 国际版 API Key',
    hint: '国际版 minimax.io 申请的 API Key',
  },
  custom: {
    id: 'custom',
    label: '自定义 OpenAI 兼容模型',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    keyPlaceholder: '输入自定义 API Key',
    hint: '支持任何 OpenAI Chat Completions 兼容接口',
  },
  local: {
    id: 'local',
    label: '内置本地战术引擎 (免 API Key)',
    defaultBaseUrl: '',
    defaultModel: 'local-tactical-v1',
    keyPlaceholder: '无需 API Key',
    hint: '离线中文指令解析，无需联网或密钥，随时可用',
  },
};

export interface AiCommanderConfig {
  provider: LlmProvider;
  apiKeys: Record<string, string>;
  baseUrls: Record<string, string>;
  models: Record<string, string>;
}

export interface AiCommandResult {
  reply: string;
  orders: TacticalOrderInput[];
  source: string; // e.g. 'DeepSeek V4.1 Flash' | 'MiniMax M3.1' | '本地引擎'
  latencyMs: number;
  error?: string;
}

const STORAGE_KEY = 'hog_ai_commander_cfg_v1';

export class AiCommander {
  public config: AiCommanderConfig;

  constructor() {
    this.config = this.loadConfig();
  }

  private loadConfig(): AiCommanderConfig {
    const fallback: AiCommanderConfig = {
      provider: 'deepseek',
      apiKeys: {},
      baseUrls: {
        deepseek: LLM_PRESETS.deepseek.defaultBaseUrl,
        minimax_cn: LLM_PRESETS.minimax_cn.defaultBaseUrl,
        minimax_io: LLM_PRESETS.minimax_io.defaultBaseUrl,
        custom: LLM_PRESETS.custom.defaultBaseUrl,
      },
      models: {
        deepseek: LLM_PRESETS.deepseek.defaultModel,
        minimax_cn: LLM_PRESETS.minimax_cn.defaultModel,
        minimax_io: LLM_PRESETS.minimax_io.defaultModel,
        custom: LLM_PRESETS.custom.defaultModel,
      },
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        provider: parsed.provider || 'deepseek',
        apiKeys: { ...fallback.apiKeys, ...(parsed.apiKeys || {}) },
        baseUrls: { ...fallback.baseUrls, ...(parsed.baseUrls || {}) },
        models: { ...fallback.models, ...(parsed.models || {}) },
      };
    } catch {
      return fallback;
    }
  }

  public saveConfig(next: Partial<AiCommanderConfig>): void {
    this.config = {
      ...this.config,
      ...next,
      apiKeys: { ...this.config.apiKeys, ...(next.apiKeys || {}) },
      baseUrls: { ...this.config.baseUrls, ...(next.baseUrls || {}) },
      models: { ...this.config.models, ...(next.models || {}) },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
  }

  public getActiveApiKey(): string {
    return (this.config.apiKeys[this.config.provider] || '').trim();
  }

  public getActiveBaseUrl(): string {
    return (
      this.config.baseUrls[this.config.provider] ||
      LLM_PRESETS[this.config.provider]?.defaultBaseUrl ||
      ''
    ).trim();
  }

  public getActiveModel(): string {
    return (
      this.config.models[this.config.provider] ||
      LLM_PRESETS[this.config.provider]?.defaultModel ||
      ''
    ).trim();
  }

  public getStatusBadge(): string {
    if (this.config.provider === 'local') return '本地战术引擎';
    const key = this.getActiveApiKey();
    const label =
      this.config.provider === 'deepseek'
        ? 'DeepSeek V4.1'
        : this.config.provider.startsWith('minimax')
        ? 'MiniMax M3.1'
        : this.getActiveModel();
    return key ? `${label} · 已就绪` : `${label} (未设Key·本地兜底)`;
  }

  private buildSystemPrompt(snap: WorldSnapshot): string {
    const redHeroes = snap.heroes
      .filter((h) => h.team === 'red')
      .map(
        (h) =>
          `红${h.unitNumber}(heroIndex=${h.unitNumber}, ${HEROES[h.heroId].name}/${HEROES[h.heroId].role}, Lv${h.level}, HP ${Math.round((h.hp / Math.max(1, h.maxHp)) * 100)}%, 回城:${h.recallCooldown > 0 ? `冷却${Math.ceil(h.recallCooldown)}s` : '就绪'}, ${h.alive ? `坐标(${Math.round(h.x)},${Math.round(h.z)})` : '阵亡复活中'}, 当前状态:${h.activeOrder ? h.activeOrder.summary : h.aiStatusText})`
      )
      .join('\n');

    const blueHeroes = snap.heroes
      .filter((h) => h.team === 'blue')
      .map(
        (h) =>
          `蓝${h.unitNumber}(targetHeroIndex=${h.unitNumber}, ${HEROES[h.heroId].name}/${HEROES[h.heroId].role}, Lv${h.level}, HP ${Math.round((h.hp / Math.max(1, h.maxHp)) * 100)}%, ${h.alive ? `坐标(${Math.round(h.x)},${Math.round(h.z)})` : '阵亡'})`
      )
      .join('\n');

    const aliveTurrets = snap.turrets
      .filter((t) => t.alive)
      .map((t) => `${t.code}=${t.name}(HP ${Math.round((t.hp / t.maxHp) * 100)}%)`)
      .join(', ');

    const monsters = snap.monsters
      .map((m) => `${m.code}=${m.name}(${m.alive ? '存活' : `复活${Math.ceil(m.respawnTimer)}s`})`)
      .join(', ');

    const spots = MAP_LANDMARKS.filter((l) => l.category === 'bush' || l.category === 'zone' || l.category === 'fountain')
      .map((l) => `${l.code}=${l.name}`)
      .join(', ');

    return `你是《荣耀峡谷 3v3》红方总指挥官的AI战术副官。红方位于地图最下方(左下)，蓝方位于地图最上方(右上)。
用户通过语音或文字下达战略指令，你要精准解析用户意图，将指令转化为结构化JSON下发给红方1号、2号、3号英雄执行。

【我方红队3名英雄】
${redHeroes}

【敌方蓝队3名英雄】
${blueHeroes}

【当前存活防御塔与水晶代码】(1号塔=外塔, 2号塔=二塔, 3号塔=高地塔)
${aliveTurrets}

【野怪与河道大怪代码】
${monsters}

【关键战略点与草丛代码】
${spots}

【支持的 action 类型】
- "attack_hero": 攻击/集火/抓/偷袭指定敌方蓝队英雄。参数: targetHeroIndex(1|2|3), 可选 viaCode(先经由哪个塔/点位包抄，如 B-MID-3)
- "kill_monster": 打野/打龙/打大怪/拿红蓝Buff。参数: targetCode(如 BOSS-TYRANT、BOSS-OVERLORD、R-RED、R-BLUE、B-RED、B-BLUE、RIVER-SPIRIT)。若用户说"中间的大怪"优先选当前存活的 BOSS-TYRANT 或 BOSS-OVERLORD
- "push_turret": 推塔/拆塔/强拆水晶。参数: targetCode(如 B-MID-1、B-TOP-2、B-MID-3、B-BASE)
- "ambush": 去草丛埋伏/蹲人/偷袭。参数: targetCode(如 BUSH-MID-L、BUSH-MID-R、BUSH-TOP、BUSH-BOT), 可选 targetHeroIndex
- "defend": 回防/守塔/保水晶。参数: targetCode(如 R-MID-1、R-BASE)
- "move": 移动到指定点位集合/支援。参数: targetCode(如 MID-CENTER、B-MID-3)
- "follow_ally": 跟随/配合/掩护我方某号英雄。参数: targetHeroIndex(我方1|2|3)
- "recall": 回城补血回泉水。
- "auto": 取消指令、恢复英雄自由发挥自主AI。

【严格输出格式】只输出合法 JSON 对象，不要包含多余解释文字：
{
  "reply": "简短帅气的战地副官中文回复（30字以内）",
  "orders": [
    {
      "heroIndex": 1,
      "action": "attack_hero",
      "viaCode": "B-MID-3",
      "targetHeroIndex": 3,
      "summary": "经蓝中3塔集火蓝3"
    }
  ]
}

示例1：用户说"1号英雄以及2号英雄，你们去中路3号塔那里攻击他们的3号英雄"
-> orders包含 heroIndex=1 和 heroIndex=2，action="attack_hero"，viaCode="B-MID-3"，targetHeroIndex=3。
示例2：用户说"3号，你去中间把那个大怪打掉去"
-> orders包含 heroIndex=3，action="kill_monster"，targetCode="BOSS-TYRANT"(或当前存活的BOSS-OVERLORD)。
示例3：若用户未指定具体几号英雄（如"大家集合打暴君"或"全体推中"），则对 heroIndex=1,2,3 全部下达指令。`;
  }

  private async callLlmEndpoint(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: { role: string; content: string }[]
  ): Promise<string> {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const targetUrl = cleanBase.endsWith('/chat/completions')
      ? cleanBase
      : `${cleanBase}/chat/completions`;

    // 1. Try local Node server proxy first (eliminates browser CORS issues!)
    const canUseProxy = typeof location !== 'undefined' && location.protocol.startsWith('http');
    if (canUseProxy) {
      try {
        const proxyRes = await fetch('/api/llm/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetUrl, apiKey, model, messages }),
        });
        if (proxyRes.ok) {
          const data = await proxyRes.json();
          if (data.content) return data.content;
          if (data.error) throw new Error(data.error);
        } else if (proxyRes.status !== 404) {
          const errJson = await proxyRes.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${proxyRes.status}`);
        }
      } catch (err) {
        // Only fall through to direct fetch if proxy route doesn't exist (e.g. standalone APK)
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('Failed to fetch') && !msg.includes('404')) {
          throw err;
        }
      }
    }

    // 2. Direct browser/APK fetch fallback
    const directRes = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 512,
      }),
    });
    if (!directRes.ok) {
      const txt = await directRes.text().catch(() => '');
      throw new Error(`API 请求失败 (${directRes.status}): ${txt.slice(0, 140)}`);
    }
    const json = await directRes.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) throw new Error('模型返回内容为空');
    return content;
  }

  public async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const t0 = performance.now();
    if (this.config.provider === 'local') {
      return { ok: true, message: '内置本地中文战术引擎无需密钥，已就绪！', latencyMs: 1 };
    }
    const apiKey = this.getActiveApiKey();
    if (!apiKey) {
      return { ok: false, message: '请先填写 API Key', latencyMs: 0 };
    }
    try {
      const reply = await this.callLlmEndpoint(this.getActiveBaseUrl(), apiKey, this.getActiveModel(), [
        { role: 'user', content: '请只回复“通信正常”四个字。' },
      ]);
      const ms = Math.round(performance.now() - t0);
      return { ok: true, message: `连接成功 (${ms}ms): ${reply.slice(0, 40)}`, latencyMs: ms };
    } catch (err) {
      const ms = Math.round(performance.now() - t0);
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        latencyMs: ms,
      };
    }
  }

  public async processCommand(userText: string, snap: WorldSnapshot): Promise<AiCommandResult> {
    const t0 = performance.now();
    const text = userText.trim();
    if (!text) {
      return { reply: '请输入或说出你的战术指令。', orders: [], source: '系统', latencyMs: 0 };
    }

    const useLocalOnly = this.config.provider === 'local' || !this.getActiveApiKey();
    if (useLocalOnly) {
      const localRes = this.parseLocalCommand(text, snap);
      return {
        ...localRes,
        source: this.config.provider === 'local' ? '内置本地引擎' : '本地引擎(未配置Key)',
        latencyMs: Math.round(performance.now() - t0),
      };
    }

    const providerLabel =
      this.config.provider === 'deepseek'
        ? `DeepSeek (${this.getActiveModel()})`
        : this.config.provider.startsWith('minimax')
        ? `MiniMax (${this.getActiveModel()})`
        : this.getActiveModel();

    try {
      const sys = this.buildSystemPrompt(snap);
      const rawContent = await this.callLlmEndpoint(
        this.getActiveBaseUrl(),
        this.getActiveApiKey(),
        this.getActiveModel(),
        [
          { role: 'system', content: sys },
          { role: 'user', content: text },
        ]
      );

      const parsed = this.extractJsonPayload(rawContent);
      if (parsed && Array.isArray(parsed.orders)) {
        const cleanOrders: TacticalOrderInput[] = parsed.orders
          .map((o: any) => ({
            heroIndex: Number(o.heroIndex),
            action: (o.action || 'move') as TacticalAction,
            targetCode: o.targetCode ? String(o.targetCode).toUpperCase() : undefined,
            viaCode: o.viaCode ? String(o.viaCode).toUpperCase() : undefined,
            targetHeroIndex: o.targetHeroIndex ? Number(o.targetHeroIndex) : undefined,
            summary: o.summary ? String(o.summary) : undefined,
          }))
          .filter((o: TacticalOrderInput) => o.heroIndex >= 1 && o.heroIndex <= 3);

        return {
          reply: parsed.reply || '战术指令已下达！',
          orders: cleanOrders,
          source: providerLabel,
          latencyMs: Math.round(performance.now() - t0),
        };
      }
      throw new Error('模型输出无法解析为标准战术JSON');
    } catch (err) {
      // Seamless fallback to local Chinese parser so battle never stalls!
      const fallback = this.parseLocalCommand(text, snap);
      const errMsg = err instanceof Error ? err.message : String(err);
      return {
        ...fallback,
        reply: `${fallback.reply}（API降级为本地解析）`,
        source: '本地兜底引擎',
        latencyMs: Math.round(performance.now() - t0),
        error: errMsg,
      };
    }
  }

  private extractJsonPayload(raw: string): { reply?: string; orders?: any[] } | null {
    // Strip <think>...</think> reasoning blocks if present
    const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const first = stripped.indexOf('{');
    const last = stripped.lastIndexOf('}');
    if (first === -1 || last === -1 || last <= first) return null;
    try {
      return JSON.parse(stripped.slice(first, last + 1));
    } catch {
      return null;
    }
  }

  // Smart built-in Chinese NLP tactical parser (works offline with 0 API key!)
  public parseLocalCommand(text: string, snap: WorldSnapshot): { reply: string; orders: TacticalOrderInput[] } {
    const norm = text
      .replace(/一号/g, '1号')
      .replace(/二号/g, '2号')
      .replace(/三号/g, '3号')
      .replace(/一塔/g, '1号塔')
      .replace(/二塔/g, '2号塔')
      .replace(/三塔|高地塔/g, '3号塔');

    // 1. Identify which Red hero(es) are addressed (avoid counting "他们的3号" or "蓝3" as our hero!)
    const enemyPartMatch = norm.match(/(他们|敌方|对面|蓝方|蓝队|蓝)(的)?\s*([123])号?/);
    const enemyHeroIdx = enemyPartMatch ? Number(enemyPartMatch[3]) : undefined;
    const textWithoutEnemy = enemyPartMatch ? norm.replace(enemyPartMatch[0], '') : norm;

    const heroSet = new Set<number>();
    if (/全员|全体|大家|所有人|全部|一起/.test(textWithoutEnemy)) {
      heroSet.add(1);
      heroSet.add(2);
      heroSet.add(3);
    } else {
      for (const m of textWithoutEnemy.matchAll(/(?:红方?|我方)?([123])号/g)) {
        // Skip if followed by "塔" (e.g. "3号塔")
        const idx = m.index ?? 0;
        if (textWithoutEnemy[idx + m[0].length] === '塔') continue;
        heroSet.add(Number(m[1]));
      }
      // Also match by Red hero names (e.g., 骁勇/苏璃/沧澜)
      for (const h of snap.heroes.filter((x) => x.team === 'red')) {
        const def = HEROES[h.heroId];
        if (textWithoutEnemy.includes(def.name) || textWithoutEnemy.includes(def.title)) {
          heroSet.add(h.unitNumber);
        }
      }
    }
    const targetHeroes = heroSet.size > 0 ? Array.from(heroSet).sort() : [1, 2, 3];

    // 2. Check cancel / autonomous
    if (/取消|自由|自主|解除|算了|自己打/.test(norm)) {
      return {
        reply: `收到！红${targetHeroes.join('、红')}已恢复自主作战。`,
        orders: targetHeroes.map((heroIndex) => ({ heroIndex, action: 'auto' })),
      };
    }

    // 3. Detect explicit landmark code in text (e.g., B-MID-3, BOSS-TYRANT)
    let landmarkCode: string | undefined;
    for (const lm of MAP_LANDMARKS) {
      if (norm.toUpperCase().includes(lm.code)) {
        landmarkCode = lm.code;
        break;
      }
    }

    // Detect turret by Chinese lane + number ("中路3号塔", "红方上路1号塔")
    if (!landmarkCode) {
      const towerMatch = norm.match(/(红方|我方|蓝方|敌方|对面)?(上路|中路|下路|上|中|下)?([123])号?塔/);
      if (towerMatch) {
        const isRed = towerMatch[1] === '红方' || towerMatch[1] === '我方' || /回防|守/.test(norm);
        const side = isRed ? 'R' : 'B';
        const laneRaw = towerMatch[2] || '中';
        const lane = laneRaw.includes('上') ? 'TOP' : laneRaw.includes('下') ? 'BOT' : 'MID';
        const num = towerMatch[3];
        landmarkCode = `${side}-${lane}-${num}`;
      } else if (/蓝方?水晶|敌方?水晶|推水晶|拆水晶/.test(norm)) {
        landmarkCode = 'B-BASE';
      } else if (/红方?水晶|我方?水晶|守水晶|守家|回防基地/.test(norm)) {
        landmarkCode = 'R-BASE';
      } else if (/主宰|大龙/.test(norm)) {
        landmarkCode = 'BOSS-OVERLORD';
      } else if (/暴君|小龙/.test(norm)) {
        landmarkCode = 'BOSS-TYRANT';
      } else if (/大怪|boss|BOSS|中间.*怪/.test(norm)) {
        const aliveBoss =
          snap.monsters.find((m) => m.alive && (m.type === 'tyrant' || m.type === 'overlord')) ||
          snap.monsters.find((m) => m.type === 'tyrant');
        landmarkCode = aliveBoss?.code || 'BOSS-TYRANT';
      } else if (/河蟹|河道之灵/.test(norm)) {
        landmarkCode = 'RIVER-SPIRIT';
      } else if (/红\s*buff|绯红/i.test(norm)) {
        landmarkCode = /蓝方|敌方|对面|反/.test(norm) ? 'B-RED' : 'R-RED';
      } else if (/蓝\s*buff|苍蓝/i.test(norm)) {
        landmarkCode = /蓝方|敌方|对面|反/.test(norm) ? 'B-BLUE' : 'R-BLUE';
      } else if (/左草|上草丛|中路左/.test(norm)) {
        landmarkCode = 'BUSH-MID-L';
      } else if (/右草|下草丛|中路右/.test(norm)) {
        landmarkCode = 'BUSH-MID-R';
      } else if (/上路草/.test(norm)) {
        landmarkCode = 'BUSH-TOP';
      } else if (/下路草/.test(norm)) {
        landmarkCode = 'BUSH-BOT';
      } else if (/草丛/.test(norm)) {
        landmarkCode = 'BUSH-MID-L';
      } else if (/中路|中间/.test(norm)) {
        landmarkCode = 'MID-CENTER';
      }
    }

    // 4. Determine tactical action
    let action: TacticalAction = 'move';
    if (/回城|回家|补血|回泉/.test(norm)) {
      action = 'recall';
    } else if (/埋伏|蹲草|蹲人|潜伏|偷袭/.test(norm) && !enemyHeroIdx) {
      action = 'ambush';
      landmarkCode = landmarkCode || 'BUSH-MID-L';
    } else if (/打怪|打龙|打暴君|打主宰|拿.*buff|反野|打掉|清野|刷野/i.test(norm) || (landmarkCode && /^(BOSS-|RIVER-|R-RED|R-BLUE|B-RED|B-BLUE|R-WOLF|R-BOAR|B-WOLF|B-BOAR)/.test(landmarkCode))) {
      action = 'kill_monster';
      if (!landmarkCode) {
        const aliveBoss = snap.monsters.find((m) => m.alive && (m.type === 'tyrant' || m.type === 'overlord'));
        landmarkCode = aliveBoss?.code || 'BOSS-TYRANT';
      }
    } else if (enemyHeroIdx !== undefined || /攻击|集火|击杀|抓人|抓|杀|单挑|打他们|打蓝/.test(norm)) {
      action = 'attack_hero';
    } else if (/回防|守塔|防守|守家|保护/.test(norm)) {
      action = 'defend';
      landmarkCode = landmarkCode || 'R-BASE';
    } else if (/推塔|拆塔|推中|推上|推下|拆水晶|推水晶/.test(norm)) {
      action = 'push_turret';
      if (!landmarkCode) {
        const lane = /上/.test(norm) ? 'top' : /下/.test(norm) ? 'bot' : 'mid';
        const firstAlive = snap.turrets.find((t) => t.team === 'blue' && t.lane === lane && t.alive);
        landmarkCode = firstAlive?.code || 'B-MID-1';
      }
    } else if (/跟随|配合|保护|掩护/.test(norm)) {
      action = 'follow_ally';
    }

    const orders: TacticalOrderInput[] = targetHeroes.map((heroIndex) => {
      if (action === 'attack_hero') {
        return {
          heroIndex,
          action,
          viaCode: landmarkCode,
          targetHeroIndex: enemyHeroIdx || 1,
          summary: `${landmarkCode ? `经${landmarkCode}` : ''}集火蓝${enemyHeroIdx || 1}`,
        };
      }
      if (action === 'kill_monster') {
        const lm = MAP_LANDMARKS.find((l) => l.code === landmarkCode);
        return {
          heroIndex,
          action,
          targetCode: landmarkCode,
          summary: `击杀${lm?.name || '大怪'}`,
        };
      }
      if (action === 'push_turret') {
        return {
          heroIndex,
          action,
          targetCode: landmarkCode,
          summary: `强推${landmarkCode || '敌塔'}`,
        };
      }
      if (action === 'ambush') {
        return {
          heroIndex,
          action,
          targetCode: landmarkCode || 'BUSH-MID-L',
          targetHeroIndex: enemyHeroIdx,
          summary: `潜伏${landmarkCode || '草丛'}偷袭`,
        };
      }
      if (action === 'defend') {
        return {
          heroIndex,
          action,
          targetCode: landmarkCode || 'R-BASE',
          summary: `回防${landmarkCode || '基地'}`,
        };
      }
      if (action === 'recall') {
        return { heroIndex, action, targetCode: 'R-FONT', summary: '回城补给' };
      }
      return {
        heroIndex,
        action: 'move',
        targetCode: landmarkCode || 'MID-CENTER',
        summary: `前往${landmarkCode || '中路集合'}`,
      };
    });

    const heroNames = targetHeroes.map((n) => `红${n}`).join('、');
    const summary = orders[0]?.summary || '执行战术行动';
    return {
      reply: `收到指挥官！已调度 ${heroNames}：${summary}，路线已标注！`,
      orders,
    };
  }
}

export const aiCommander = new AiCommander();
