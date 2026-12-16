import { Lane, MapLandmark, MonsterType, Team, TurretTier, Vec2 } from './types';

export const MAP_SIZE = 160;
export const HALF_MAP = MAP_SIZE / 2;

// RED TEAM = Bottom-Left of map (Human AI-Commander side!)
export const RED_FOUNTAIN: Vec2 = { x: 11, z: 149 };
export const RED_CRYSTAL: Vec2 = { x: 21, z: 139 };

// BLUE TEAM = Top-Right of map (Pure AI Opponent!)
export const BLUE_FOUNTAIN: Vec2 = { x: 149, z: 11 };
export const BLUE_CRYSTAL: Vec2 = { x: 139, z: 21 };

export const FOUNTAIN_RADIUS = 10.5;
export const HERO_VISION_RANGE = 26;
export const MINION_VISION_RANGE = 16;
export const TURRET_VISION_RANGE = 20;

export const RED_HERO_COLORS = ['#facc15', '#fb7185', '#2dd4bf'];

export interface WallCollider {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  height: number;
  kind: 'cliff' | 'base_wall' | 'jungle_rock' | 'pit_wall';
}

export interface BushZone {
  id: string;
  code?: string;
  name?: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
}

export interface TurretBlueprint {
  id: string;
  code: string;
  name: string;
  team: Team;
  lane: 'top' | 'mid' | 'bot' | 'base';
  tier: TurretTier;
  x: number;
  z: number;
}

export interface MonsterBlueprint {
  id: string;
  code: string;
  type: MonsterType;
  name: string;
  x: number;
  z: number;
  maxHp: number;
  ad: number;
  armor: number;
  radius: number;
  gold: number;
  xp: number;
  respawnTime: number;
  firstSpawnTime: number;
}

export function mirrorPoint(p: Vec2): Vec2 {
  return { x: MAP_SIZE - p.x, z: MAP_SIZE - p.z };
}

// Lane waypoints from RED Base (Bottom-Left) to BLUE Base (Top-Right)
export const LANE_WAYPOINTS_RED: Record<'top' | 'mid' | 'bot', Vec2[]> = {
  top: [
    { x: 21, z: 135 },
    { x: 14, z: 116 },
    { x: 14, z: 80 },
    { x: 14, z: 36 },
    { x: 18, z: 18 },
    { x: 38, z: 14 },
    { x: 80, z: 14 },
    { x: 116, z: 14 },
    { x: 139, z: 21 },
  ],
  mid: [
    { x: 24, z: 136 },
    { x: 40, z: 120 },
    { x: 60, z: 100 },
    { x: 80, z: 80 },
    { x: 100, z: 60 },
    { x: 120, z: 40 },
    { x: 136, z: 24 },
  ],
  bot: [
    { x: 25, z: 139 },
    { x: 44, z: 146 },
    { x: 80, z: 146 },
    { x: 124, z: 146 },
    { x: 142, z: 142 },
    { x: 146, z: 122 },
    { x: 146, z: 80 },
    { x: 146, z: 44 },
    { x: 139, z: 21 },
  ],
};

// Lane waypoints from BLUE Base (Top-Right) to RED Base (Bottom-Left)
export const LANE_WAYPOINTS_BLUE: Record<'top' | 'mid' | 'bot', Vec2[]> = {
  top: [...LANE_WAYPOINTS_RED.top].reverse(),
  mid: [...LANE_WAYPOINTS_RED.mid].reverse(),
  bot: [...LANE_WAYPOINTS_RED.bot].reverse(),
};

// Bottom-left side = RED team turrets (1号塔=外塔, 2号塔=二塔, 3号塔=高地塔)
const RED_TURRETS_RAW: Omit<TurretBlueprint, 'team'>[] = [
  { id: 'red_crystal', code: 'R-BASE', name: '红方水晶', lane: 'base', tier: 'crystal', x: RED_CRYSTAL.x, z: RED_CRYSTAL.z },
  // Top Lane
  { id: 'red_top_hg', code: 'R-TOP-3', name: '红方上路3号塔', lane: 'top', tier: 'highground', x: 14, z: 112 },
  { id: 'red_top_in', code: 'R-TOP-2', name: '红方上路2号塔', lane: 'top', tier: 'inner', x: 14, z: 84 },
  { id: 'red_top_out', code: 'R-TOP-1', name: '红方上路1号塔', lane: 'top', tier: 'outer', x: 14, z: 54 },
  // Mid Lane
  { id: 'red_mid_hg', code: 'R-MID-3', name: '红方中路3号塔', lane: 'mid', tier: 'highground', x: 37, z: 123 },
  { id: 'red_mid_in', code: 'R-MID-2', name: '红方中路2号塔', lane: 'mid', tier: 'inner', x: 50, z: 110 },
  { id: 'red_mid_out', code: 'R-MID-1', name: '红方中路1号塔', lane: 'mid', tier: 'outer', x: 64, z: 96 },
  // Bot Lane
  { id: 'red_bot_hg', code: 'R-BOT-3', name: '红方下路3号塔', lane: 'bot', tier: 'highground', x: 48, z: 146 },
  { id: 'red_bot_in', code: 'R-BOT-2', name: '红方下路2号塔', lane: 'bot', tier: 'inner', x: 76, z: 146 },
  { id: 'red_bot_out', code: 'R-BOT-1', name: '红方下路1号塔', lane: 'bot', tier: 'outer', x: 106, z: 146 },
];

export const TURRET_BLUEPRINTS: TurretBlueprint[] = [
  ...RED_TURRETS_RAW.map((t) => ({ ...t, team: 'red' as Team })),
  ...RED_TURRETS_RAW.map((t) => ({
    ...t,
    id: t.id.replace('red_', 'blue_'),
    code: t.code.replace('R-', 'B-'),
    name: t.name.replace('红方', '蓝方'),
    team: 'blue' as Team,
    x: MAP_SIZE - t.x,
    z: MAP_SIZE - t.z,
  })),
];

// Jungle walls & canyon terrain blocks (symmetrically mirrored)
const HALF_WALLS: Omit<WallCollider, 'id'>[] = [
  { x: 25, z: 116, w: 12, d: 3.4, rot: 0.45, height: 5.0, kind: 'base_wall' },
  { x: 44, z: 135, w: 12, d: 3.4, rot: 1.12, height: 5.0, kind: 'base_wall' },

  { x: 31, z: 86, w: 13, d: 4.5, rot: 0.25, height: 4.4, kind: 'jungle_rock' },
  { x: 42, z: 72, w: 11, d: 4.2, rot: -0.65, height: 4.4, kind: 'jungle_rock' },
  { x: 27, z: 60, w: 9, d: 4.0, rot: 1.35, height: 4.2, kind: 'jungle_rock' },

  { x: 74, z: 129, w: 13, d: 4.5, rot: 1.32, height: 4.4, kind: 'jungle_rock' },
  { x: 88, z: 118, w: 11, d: 4.2, rot: -0.92, height: 4.4, kind: 'jungle_rock' },
  { x: 100, z: 133, w: 9, d: 4.0, rot: 0.22, height: 4.2, kind: 'jungle_rock' },

  { x: 56, z: 86, w: 8.5, d: 3.6, rot: -0.78, height: 3.8, kind: 'jungle_rock' },
  { x: 74, z: 104, w: 8.5, d: 3.6, rot: -0.78, height: 3.8, kind: 'jungle_rock' },

  { x: 42, z: 42, w: 12, d: 3.6, rot: -0.785, height: 4.8, kind: 'pit_wall' },
];

export const MAP_WALLS: WallCollider[] = [
  ...HALF_WALLS.map((w, i) => ({ ...w, id: `wall_r_${i}` })),
  ...HALF_WALLS.map((w, i) => ({
    ...w,
    id: `wall_b_${i}`,
    x: MAP_SIZE - w.x,
    z: MAP_SIZE - w.z,
    rot: w.rot + Math.PI,
  })),
];

// Iconic Honor of Kings Bushes (草丛) — stealth ambush zones!
const HALF_BUSHES: Omit<BushZone, 'id'>[] = [
  { code: 'BUSH-MID-L', name: '中路左草丛', x: 69, z: 75, rx: 4.2, rz: 2.2, rot: -0.785 },
  { code: 'BUSH-MID-R', name: '中路右草丛', x: 85, z: 91, rx: 4.2, rz: 2.2, rot: -0.785 },
  { code: 'BUSH-TOP', name: '上路草丛', x: 6.5, z: 36, rx: 2.3, rz: 5.5, rot: 0 },
  { x: 25, z: 34, rx: 2.6, rz: 4.0, rot: 0.4 },
  { code: 'BUSH-BOT', name: '下路草丛', x: 124, z: 153.5, rx: 5.5, rz: 2.3, rot: 0 },
  { x: 126, z: 135, rx: 4.0, rz: 2.6, rot: 0.4 },
  { x: 46, z: 95, rx: 3.6, rz: 2.2, rot: -0.6 },
  { x: 65, z: 114, rx: 3.6, rz: 2.2, rot: -0.6 },
  { x: 34, z: 68, rx: 3.4, rz: 2.2, rot: 0.7 },
  { x: 92, z: 126, rx: 3.4, rz: 2.2, rot: 0.7 },
  { x: 58, z: 58, rx: 2.8, rz: 4.4, rot: 0.785 },
];

export const MAP_BUSHES: BushZone[] = [
  ...HALF_BUSHES.map((b, i) => ({ ...b, id: `bush_r_${i}` })),
  ...HALF_BUSHES.map((b, i) => ({
    ...b,
    id: `bush_b_${i}`,
    code: undefined,
    name: undefined,
    x: MAP_SIZE - b.x,
    z: MAP_SIZE - b.z,
    rot: b.rot,
  })),
];

// Jungle Monster Camps (Red bottom-left side, Blue top-right side, Center River Bosses)
export const MONSTER_BLUEPRINTS: MonsterBlueprint[] = [
  // Red side jungle (Bottom-Left)
  {
    id: 'red_side_blue',
    code: 'R-BLUE',
    type: 'blue_buff',
    name: '红方蓝Buff',
    x: 41,
    z: 84,
    maxHp: 3500,
    ad: 125,
    armor: 130,
    radius: 2.3,
    gold: 130,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_red',
    code: 'R-RED',
    type: 'red_buff',
    name: '红方红Buff',
    x: 76,
    z: 119,
    maxHp: 3500,
    ad: 135,
    armor: 130,
    radius: 2.3,
    gold: 130,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_wolf',
    code: 'R-WOLF',
    type: 'wolf',
    name: '红方魔狼',
    x: 36,
    z: 101,
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.7,
    gold: 90,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_boar',
    code: 'R-BOAR',
    type: 'boar',
    name: '红方野猪',
    x: 91,
    z: 131,
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.7,
    gold: 90,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },

  // Blue side jungle (Top-Right)
  {
    id: 'blue_side_blue',
    code: 'B-BLUE',
    type: 'blue_buff',
    name: '蓝方蓝Buff',
    x: MAP_SIZE - 41,
    z: MAP_SIZE - 84,
    maxHp: 3500,
    ad: 125,
    armor: 130,
    radius: 2.3,
    gold: 130,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_red',
    code: 'B-RED',
    type: 'red_buff',
    name: '蓝方红Buff',
    x: MAP_SIZE - 76,
    z: MAP_SIZE - 119,
    maxHp: 3500,
    ad: 135,
    armor: 130,
    radius: 2.3,
    gold: 130,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_wolf',
    code: 'B-WOLF',
    type: 'wolf',
    name: '蓝方魔狼',
    x: MAP_SIZE - 36,
    z: MAP_SIZE - 101,
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.7,
    gold: 90,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_boar',
    code: 'B-BOAR',
    type: 'boar',
    name: '蓝方野猪',
    x: MAP_SIZE - 91,
    z: MAP_SIZE - 131,
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.7,
    gold: 90,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },

  // River Center Objectives (spawn early so commander can call boss plays right away!)
  {
    id: 'river_spirit',
    code: 'RIVER-SPIRIT',
    type: 'river_spirit',
    name: '河道之灵',
    x: 68,
    z: 68,
    maxHp: 2400,
    ad: 55,
    armor: 75,
    radius: 1.6,
    gold: 160,
    xp: 240,
    respawnTime: 75,
    firstSpawnTime: 20,
  },
  {
    id: 'tyrant',
    code: 'BOSS-TYRANT',
    type: 'tyrant',
    name: '暗影暴君(下龙)',
    x: 110,
    z: 110,
    maxHp: 7600,
    ad: 205,
    armor: 160,
    radius: 3.3,
    gold: 300,
    xp: 560,
    respawnTime: 120,
    firstSpawnTime: 25,
  },
  {
    id: 'overlord',
    code: 'BOSS-OVERLORD',
    type: 'overlord',
    name: '暗影主宰(大龙)',
    x: 50,
    z: 50,
    maxHp: 8800,
    ad: 225,
    armor: 175,
    radius: 3.5,
    gold: 360,
    xp: 640,
    respawnTime: 135,
    firstSpawnTime: 35,
  },
];

// Complete Named & Coded Map Landmarks Catalog for 3D labels, Minimap & AI LLM!
export const MAP_LANDMARKS: MapLandmark[] = [
  {
    code: 'R-FONT',
    name: '红方泉水',
    shortLabel: 'R-FONT 泉水',
    category: 'fountain',
    team: 'red',
    x: RED_FOUNTAIN.x,
    z: RED_FOUNTAIN.z,
    aliases: ['红泉', '我方泉水', '基地回血'],
  },
  {
    code: 'B-FONT',
    name: '蓝方泉水',
    shortLabel: 'B-FONT 泉水',
    category: 'fountain',
    team: 'blue',
    x: BLUE_FOUNTAIN.x,
    z: BLUE_FOUNTAIN.z,
    aliases: ['蓝泉', '敌方泉水'],
  },
  ...TURRET_BLUEPRINTS.map((t): MapLandmark => ({
    code: t.code,
    name: t.name,
    shortLabel: `${t.code} ${t.tier === 'crystal' ? (t.team === 'red' ? '红水晶' : '蓝水晶') : t.name.replace('方', '').replace('号塔', '塔')}`,
    category: t.tier === 'crystal' ? 'crystal' : 'turret',
    team: t.team,
    x: t.x,
    z: t.z,
    entityId: t.id,
    aliases: [t.code.toLowerCase(), t.name],
  })),
  ...MONSTER_BLUEPRINTS.map((m): MapLandmark => ({
    code: m.code,
    name: m.name,
    shortLabel: `${m.code} ${m.name.replace(/\(.*\)/, '')}`,
    category: m.type === 'tyrant' || m.type === 'overlord' ? 'boss' : m.type === 'red_buff' || m.type === 'blue_buff' ? 'buff' : 'monster',
    team: m.code.startsWith('R-') ? 'red' : m.code.startsWith('B-') ? 'blue' : 'neutral',
    x: m.x,
    z: m.z,
    entityId: m.id,
    aliases:
      m.type === 'tyrant'
        ? ['暴君', '小龙', '大怪', '下龙', '暗影暴君']
        : m.type === 'overlord'
        ? ['主宰', '大龙', '大怪', '中间大怪', '暗影主宰']
        : m.type === 'river_spirit'
        ? ['河蟹', '河道之灵']
        : [m.name],
  })),
  {
    code: 'MID-CENTER',
    name: '中路河道中心',
    shortLabel: 'MID-CENTER 中央',
    category: 'zone',
    team: 'neutral',
    x: 80,
    z: 80,
    aliases: ['中路中间', '河道中心', '中路', '正中间'],
  },
  {
    code: 'BUSH-MID-L',
    name: '中路左草丛',
    shortLabel: 'BUSH-MID-L 左草',
    category: 'bush',
    team: 'neutral',
    x: 69,
    z: 75,
    aliases: ['左草', '上河道草丛', '中路草丛'],
  },
  {
    code: 'BUSH-MID-R',
    name: '中路右草丛',
    shortLabel: 'BUSH-MID-R 右草',
    category: 'bush',
    team: 'neutral',
    x: 85,
    z: 91,
    aliases: ['右草', '下河道草丛'],
  },
  {
    code: 'BUSH-TOP',
    name: '上路草丛',
    shortLabel: 'BUSH-TOP 上草',
    category: 'bush',
    team: 'neutral',
    x: 6.5,
    z: 36,
    aliases: ['上路草'],
  },
  {
    code: 'BUSH-BOT',
    name: '下路草丛',
    shortLabel: 'BUSH-BOT 下草',
    category: 'bush',
    team: 'neutral',
    x: 124,
    z: 153.5,
    aliases: ['下路草'],
  },
];

export const LANDMARK_BY_CODE = new Map<string, MapLandmark>(
  MAP_LANDMARKS.map((lm) => [lm.code.toUpperCase(), lm])
);

export function findLandmarkByCodeOrName(query?: string): MapLandmark | undefined {
  if (!query) return undefined;
  const q = query.trim().toUpperCase();
  if (LANDMARK_BY_CODE.has(q)) return LANDMARK_BY_CODE.get(q);
  const lower = query.trim().toLowerCase();
  return MAP_LANDMARKS.find(
    (lm) =>
      lm.name.toLowerCase().includes(lower) ||
      lower.includes(lm.name.toLowerCase()) ||
      lm.aliases.some((a) => lower.includes(a.toLowerCase()) || a.toLowerCase().includes(lower))
  );
}

// 3v3 Lane distribution: Hero 1 -> Top/Clash, Hero 2 -> Mid, Hero 3 -> Jungle/Bot roam!
export const DEFAULT_3V3_LANES: Lane[] = ['top', 'mid', 'jungle'];

export const HERO_SPAWN_OFFSETS: Vec2[] = [
  { x: -3.2, z: -2.0 },
  { x: 0.4, z: -3.2 },
  { x: 3.2, z: 0.6 },
];

export const XP_TABLE: number[] = [
  0,
  210, 320, 440, 580, 740, 920, 1120, 1340, 1580, 1840, 2120, 2420, 2750, 3100, 99999,
];

export const QUICK_CHAT_MESSAGES: string[] = [
  '请求集合！',
  '发起进攻！',
  '开始撤退！',
  '小心草丛！',
  '稳住，我们能赢！',
  '干得漂亮！',
];

export function pointInOrientedBox(
  px: number,
  pz: number,
  bx: number,
  bz: number,
  halfW: number,
  halfD: number,
  rot: number
): boolean {
  const dx = px - bx;
  const dz = pz - bz;
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) <= halfW && Math.abs(lz) <= halfD;
}

export function resolveCircleWall(
  x: number,
  z: number,
  radius: number,
  wall: WallCollider
): { x: number; z: number; collided: boolean } {
  const dx = x - wall.x;
  const dz = z - wall.z;
  const cos = Math.cos(-wall.rot);
  const sin = Math.sin(-wall.rot);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  const hw = wall.w * 0.5;
  const hd = wall.d * 0.5;

  const cx = Math.max(-hw, Math.min(hw, lx));
  const cz = Math.max(-hd, Math.min(hd, lz));

  const ox = lx - cx;
  const oz = lz - cz;
  const distSq = ox * ox + oz * oz;

  if (distSq >= radius * radius) {
    return { x, z, collided: false };
  }

  let pushLx = 0;
  let pushLz = 0;
  if (distSq < 1e-6) {
    const penX = hw - Math.abs(lx);
    const penZ = hd - Math.abs(lz);
    if (penX < penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * (penX + radius);
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * (penZ + radius);
    }
  } else {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist;
    pushLx = (ox / dist) * overlap;
    pushLz = (oz / dist) * overlap;
  }

  const rCos = Math.cos(wall.rot);
  const rSin = Math.sin(wall.rot);
  const wx = pushLx * rCos - pushLz * rSin;
  const wz = pushLx * rSin + pushLz * rCos;

  return { x: x + wx, z: z + wz, collided: true };
}

export function isInRiver(x: number, z: number): boolean {
  const perpDist = Math.abs(x - z) / Math.SQRT2;
  const along = (x + z) * 0.5;
  return perpDist < 8.5 && along > 22 && along < 138;
}
