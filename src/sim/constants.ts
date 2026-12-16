import { Lane, MapLandmark, MonsterType, Team, TurretTier, Vec2 } from './types';

// Expanded 240x240 Grand Canyon Map (2.25x area compared to 160x160!)
export const MAP_SIZE = 240;
export const HALF_MAP = MAP_SIZE / 2;
const S = 1.5; // Coordinate scale factor from 160 -> 240
const sc = (v: number) => Math.round(v * S * 10) / 10;

export const RECALL_CHANNEL_TIME = 4.2;
export const RECALL_COOLDOWN = 45; // 45s cooldown after recall!

// RED TEAM = Bottom-Left of map (Human AI-Commander side!)
export const RED_FOUNTAIN: Vec2 = { x: sc(11), z: sc(149) };
export const RED_CRYSTAL: Vec2 = { x: sc(21), z: sc(139) };

// BLUE TEAM = Top-Right of map (Pure AI Opponent!)
export const BLUE_FOUNTAIN: Vec2 = { x: sc(149), z: sc(11) };
export const BLUE_CRYSTAL: Vec2 = { x: sc(139), z: sc(21) };

export const FOUNTAIN_RADIUS = 13.5;
export const HERO_VISION_RANGE = 32;
export const MINION_VISION_RANGE = 20;
export const TURRET_VISION_RANGE = 24;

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

const scalePts = (pts: Vec2[]): Vec2[] => pts.map((p) => ({ x: sc(p.x), z: sc(p.z) }));

// Lane waypoints from RED Base (Bottom-Left) to BLUE Base (Top-Right)
export const LANE_WAYPOINTS_RED: Record<'top' | 'mid' | 'bot', Vec2[]> = {
  top: scalePts([
    { x: 21, z: 135 },
    { x: 14, z: 116 },
    { x: 14, z: 80 },
    { x: 14, z: 36 },
    { x: 18, z: 18 },
    { x: 38, z: 14 },
    { x: 80, z: 14 },
    { x: 116, z: 14 },
    { x: 139, z: 21 },
  ]),
  mid: scalePts([
    { x: 24, z: 136 },
    { x: 40, z: 120 },
    { x: 60, z: 100 },
    { x: 80, z: 80 },
    { x: 100, z: 60 },
    { x: 120, z: 40 },
    { x: 136, z: 24 },
  ]),
  bot: scalePts([
    { x: 25, z: 139 },
    { x: 44, z: 146 },
    { x: 80, z: 146 },
    { x: 124, z: 146 },
    { x: 142, z: 142 },
    { x: 146, z: 122 },
    { x: 146, z: 80 },
    { x: 146, z: 44 },
    { x: 139, z: 21 },
  ]),
};

export const LANE_WAYPOINTS_BLUE: Record<'top' | 'mid' | 'bot', Vec2[]> = {
  top: [...LANE_WAYPOINTS_RED.top].reverse(),
  mid: [...LANE_WAYPOINTS_RED.mid].reverse(),
  bot: [...LANE_WAYPOINTS_RED.bot].reverse(),
};

const RED_TURRETS_RAW: Omit<TurretBlueprint, 'team'>[] = [
  { id: 'red_crystal', code: 'R-BASE', name: '红方水晶', lane: 'base', tier: 'crystal', x: RED_CRYSTAL.x, z: RED_CRYSTAL.z },
  { id: 'red_top_hg', code: 'R-TOP-3', name: '红方上路3号塔', lane: 'top', tier: 'highground', x: sc(14), z: sc(112) },
  { id: 'red_top_in', code: 'R-TOP-2', name: '红方上路2号塔', lane: 'top', tier: 'inner', x: sc(14), z: sc(84) },
  { id: 'red_top_out', code: 'R-TOP-1', name: '红方上路1号塔', lane: 'top', tier: 'outer', x: sc(14), z: sc(54) },
  { id: 'red_mid_hg', code: 'R-MID-3', name: '红方中路3号塔', lane: 'mid', tier: 'highground', x: sc(37), z: sc(123) },
  { id: 'red_mid_in', code: 'R-MID-2', name: '红方中路2号塔', lane: 'mid', tier: 'inner', x: sc(50), z: sc(110) },
  { id: 'red_mid_out', code: 'R-MID-1', name: '红方中路1号塔', lane: 'mid', tier: 'outer', x: sc(64), z: sc(96) },
  { id: 'red_bot_hg', code: 'R-BOT-3', name: '红方下路3号塔', lane: 'bot', tier: 'highground', x: sc(48), z: sc(146) },
  { id: 'red_bot_in', code: 'R-BOT-2', name: '红方下路2号塔', lane: 'bot', tier: 'inner', x: sc(76), z: sc(146) },
  { id: 'red_bot_out', code: 'R-BOT-1', name: '红方下路1号塔', lane: 'bot', tier: 'outer', x: sc(106), z: sc(146) },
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

const HALF_WALLS: Omit<WallCollider, 'id'>[] = [
  { x: sc(25), z: sc(116), w: sc(12), d: sc(3.4), rot: 0.45, height: 6.0, kind: 'base_wall' },
  { x: sc(44), z: sc(135), w: sc(12), d: sc(3.4), rot: 1.12, height: 6.0, kind: 'base_wall' },

  { x: sc(31), z: sc(86), w: sc(13), d: sc(4.5), rot: 0.25, height: 5.2, kind: 'jungle_rock' },
  { x: sc(42), z: sc(72), w: sc(11), d: sc(4.2), rot: -0.65, height: 5.2, kind: 'jungle_rock' },
  { x: sc(27), z: sc(60), w: sc(9), d: sc(4.0), rot: 1.35, height: 5.0, kind: 'jungle_rock' },

  { x: sc(74), z: sc(129), w: sc(13), d: sc(4.5), rot: 1.32, height: 5.2, kind: 'jungle_rock' },
  { x: sc(88), z: sc(118), w: sc(11), d: sc(4.2), rot: -0.92, height: 5.2, kind: 'jungle_rock' },
  { x: sc(100), z: sc(133), w: sc(9), d: sc(4.0), rot: 0.22, height: 5.0, kind: 'jungle_rock' },

  { x: sc(56), z: sc(86), w: sc(8.5), d: sc(3.6), rot: -0.78, height: 4.6, kind: 'jungle_rock' },
  { x: sc(74), z: sc(104), w: sc(8.5), d: sc(3.6), rot: -0.78, height: 4.6, kind: 'jungle_rock' },

  { x: sc(42), z: sc(42), w: sc(12), d: sc(3.6), rot: -0.785, height: 5.8, kind: 'pit_wall' },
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

const HALF_BUSHES: Omit<BushZone, 'id'>[] = [
  { code: 'BUSH-MID-L', name: '中路左草丛', x: sc(69), z: sc(75), rx: sc(4.2), rz: sc(2.2), rot: -0.785 },
  { code: 'BUSH-MID-R', name: '中路右草丛', x: sc(85), z: sc(91), rx: sc(4.2), rz: sc(2.2), rot: -0.785 },
  { code: 'BUSH-TOP', name: '上路草丛', x: sc(6.5), z: sc(36), rx: sc(2.3), rz: sc(5.5), rot: 0 },
  { x: sc(25), z: sc(34), rx: sc(2.6), rz: sc(4.0), rot: 0.4 },
  { code: 'BUSH-BOT', name: '下路草丛', x: sc(124), z: sc(153.5), rx: sc(5.5), rz: sc(2.3), rot: 0 },
  { x: sc(126), z: sc(135), rx: sc(4.0), rz: sc(2.6), rot: 0.4 },
  { x: sc(46), z: sc(95), rx: sc(3.6), rz: sc(2.2), rot: -0.6 },
  { x: sc(65), z: sc(114), rx: sc(3.6), rz: sc(2.2), rot: -0.6 },
  { x: sc(34), z: sc(68), rx: sc(3.4), rz: sc(2.2), rot: 0.7 },
  { x: sc(92), z: sc(126), rx: sc(3.4), rz: sc(2.2), rot: 0.7 },
  { x: sc(58), z: sc(58), rx: sc(2.8), rz: sc(4.4), rot: 0.785 },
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

export const MONSTER_BLUEPRINTS: MonsterBlueprint[] = [
  {
    id: 'red_side_blue',
    code: 'R-BLUE',
    type: 'blue_buff',
    name: '红方蓝Buff',
    x: sc(41),
    z: sc(84),
    maxHp: 3500,
    ad: 125,
    armor: 130,
    radius: 2.5,
    gold: 135,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_red',
    code: 'R-RED',
    type: 'red_buff',
    name: '红方红Buff',
    x: sc(76),
    z: sc(119),
    maxHp: 3500,
    ad: 135,
    armor: 130,
    radius: 2.5,
    gold: 135,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_wolf',
    code: 'R-WOLF',
    type: 'wolf',
    name: '红方魔狼',
    x: sc(36),
    z: sc(101),
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.8,
    gold: 95,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'red_side_boar',
    code: 'R-BOAR',
    type: 'boar',
    name: '红方野猪',
    x: sc(91),
    z: sc(131),
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.8,
    gold: 95,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_blue',
    code: 'B-BLUE',
    type: 'blue_buff',
    name: '蓝方蓝Buff',
    x: MAP_SIZE - sc(41),
    z: MAP_SIZE - sc(84),
    maxHp: 3500,
    ad: 125,
    armor: 130,
    radius: 2.5,
    gold: 135,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_red',
    code: 'B-RED',
    type: 'red_buff',
    name: '蓝方红Buff',
    x: MAP_SIZE - sc(76),
    z: MAP_SIZE - sc(119),
    maxHp: 3500,
    ad: 135,
    armor: 130,
    radius: 2.5,
    gold: 135,
    xp: 290,
    respawnTime: 80,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_wolf',
    code: 'B-WOLF',
    type: 'wolf',
    name: '蓝方魔狼',
    x: MAP_SIZE - sc(36),
    z: MAP_SIZE - sc(101),
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.8,
    gold: 95,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'blue_side_boar',
    code: 'B-BOAR',
    type: 'boar',
    name: '蓝方野猪',
    x: MAP_SIZE - sc(91),
    z: MAP_SIZE - sc(131),
    maxHp: 2000,
    ad: 88,
    armor: 90,
    radius: 1.8,
    gold: 95,
    xp: 195,
    respawnTime: 60,
    firstSpawnTime: 14,
  },
  {
    id: 'river_spirit',
    code: 'RIVER-SPIRIT',
    type: 'river_spirit',
    name: '河道之灵',
    x: sc(68),
    z: sc(68),
    maxHp: 2400,
    ad: 55,
    armor: 75,
    radius: 1.8,
    gold: 165,
    xp: 240,
    respawnTime: 75,
    firstSpawnTime: 20,
  },
  {
    id: 'tyrant',
    code: 'BOSS-TYRANT',
    type: 'tyrant',
    name: '暗影暴君(下龙)',
    x: sc(110),
    z: sc(110),
    maxHp: 7600,
    ad: 205,
    armor: 160,
    radius: 3.6,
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
    x: sc(50),
    z: sc(50),
    maxHp: 8800,
    ad: 225,
    armor: 175,
    radius: 3.8,
    gold: 360,
    xp: 640,
    respawnTime: 135,
    firstSpawnTime: 35,
  },
];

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
    x: HALF_MAP,
    z: HALF_MAP,
    aliases: ['中路中间', '河道中心', '中路', '正中间'],
  },
  {
    code: 'BUSH-MID-L',
    name: '中路左草丛',
    shortLabel: 'BUSH-MID-L 左草',
    category: 'bush',
    team: 'neutral',
    x: sc(69),
    z: sc(75),
    aliases: ['左草', '上河道草丛', '中路草丛'],
  },
  {
    code: 'BUSH-MID-R',
    name: '中路右草丛',
    shortLabel: 'BUSH-MID-R 右草',
    category: 'bush',
    team: 'neutral',
    x: sc(85),
    z: sc(91),
    aliases: ['右草', '下河道草丛'],
  },
  {
    code: 'BUSH-TOP',
    name: '上路草丛',
    shortLabel: 'BUSH-TOP 上草',
    category: 'bush',
    team: 'neutral',
    x: sc(6.5),
    z: sc(36),
    aliases: ['上路草'],
  },
  {
    code: 'BUSH-BOT',
    name: '下路草丛',
    shortLabel: 'BUSH-BOT 下草',
    category: 'bush',
    team: 'neutral',
    x: sc(124),
    z: sc(153.5),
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

export const DEFAULT_3V3_LANES: Lane[] = ['top', 'mid', 'jungle'];

export const HERO_SPAWN_OFFSETS: Vec2[] = [
  { x: -4.2, z: -2.8 },
  { x: 0.6, z: -4.2 },
  { x: 4.2, z: 0.8 },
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
  return perpDist < 12 && along > 30 && along < MAP_SIZE - 30;
}
