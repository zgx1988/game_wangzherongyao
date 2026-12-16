export type Team = 'blue' | 'red';
export type Lane = 'top' | 'mid' | 'bot' | 'jungle';
export type HeroId =
  | 'arthur'
  | 'libai'
  | 'daji'
  | 'houyi'
  | 'lubu'
  | 'caiwenji'
  | 'zhangfei'
  | 'zhaoyun'
  | 'zhugeliang'
  | 'sunshangxiang'
  | 'lanling'
  | 'guanyu';
export type SummonerSkillId = 'flash' | 'smite' | 'heal';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export type TargetPriority = 'auto' | 'minion' | 'tower';

export type SkillTargetType = 'direction' | 'aoe' | 'self' | 'dash' | 'lock';
export type DamageType = 'physical' | 'magic' | 'true';

export interface Vec2 {
  x: number;
  z: number;
}

export type TacticalAction =
  | 'move'
  | 'attack_hero'
  | 'kill_monster'
  | 'push_turret'
  | 'ambush'
  | 'defend'
  | 'recall'
  | 'follow_ally'
  | 'auto';

export interface HeroTacticalOrder {
  id: string;
  action: TacticalAction;
  summary: string;
  targetCode?: string; // e.g. 'B-MID-3', 'BOSS-TYRANT', 'BUSH-MID-L'
  viaCode?: string; // optional intermediate landmark code
  targetUnitId?: string; // e.g. 'blue_2', 'tyrant', 'blue_mid_hg'
  targetX: number;
  targetZ: number;
  waypoints: Vec2[]; // dynamic planned route from hero to destination
  color: string;
  issuedAt: number;
  expiresAt: number;
  phase: 'moving' | 'engaging' | 'holding';
}

export interface MapLandmark {
  code: string;
  name: string;
  shortLabel: string;
  category: 'crystal' | 'fountain' | 'turret' | 'buff' | 'monster' | 'boss' | 'bush' | 'zone';
  team: Team | 'neutral';
  x: number;
  z: number;
  entityId?: string;
  aliases: string[];
}

export interface SkillDefinition {
  slot: 0 | 1 | 2;
  name: string;
  desc: string;
  cooldowns: number[];
  manaCost: number[];
  range: number;
  radius: number;
  targetType: SkillTargetType;
  maxLevel: number;
  color: string;
  icon: string;
}

export interface HeroDefinition {
  id: HeroId;
  name: string;
  title: string;
  role: '进攻' | '远攻' | '防卫' | '法师' | '刺客' | '辅助';
  defaultLane: Lane;
  difficulty: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  passiveName: string;
  passiveDesc: string;
  baseHp: number;
  hpPerLevel: number;
  baseMp: number;
  mpPerLevel: number;
  baseAd: number;
  adPerLevel: number;
  baseArmor: number;
  armorPerLevel: number;
  baseMr: number;
  mrPerLevel: number;
  moveSpeed: number;
  attackRange: number;
  attackInterval: number;
  isRanged: boolean;
  projectileSpeed: number;
  skills: [SkillDefinition, SkillDefinition, SkillDefinition];
  recommendedItems: string[];
}

export interface ItemDefinition {
  id: string;
  name: string;
  category: 'attack' | 'magic' | 'defense' | 'boots' | 'jungle';
  tier: 1 | 2 | 3;
  price: number;
  buildsFrom?: string[];
  icon: string;
  color: string;
  stats: {
    ad?: number;
    ap?: number;
    hp?: number;
    mp?: number;
    armor?: number;
    mr?: number;
    attackSpeed?: number;
    critChance?: number;
    critDamage?: number;
    lifesteal?: number;
    spellVamp?: number;
    cdr?: number;
    moveSpeed?: number;
    armorPen?: number;
    magicPen?: number;
  };
  passiveDesc?: string;
}

export interface StatusBuff {
  id: string;
  name: string;
  remaining: number;
  duration: number;
  color: string;
  stacks?: number;
}

export interface HeroState {
  id: string; // e.g. 'red_0'..'red_2', 'blue_0'..'blue_2'
  unitNumber: number; // 1, 2, 3
  unitCode: string; // 'R1', 'R2', 'R3', 'B1', 'B2', 'B3'
  playerId: string | null;
  playerName: string;
  isBot: boolean;
  team: Team;
  slotIndex: number; // 0..2
  heroId: HeroId;
  lane: Lane;
  summonerSkill: SummonerSkillId;

  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  radius: number;

  alive: boolean;
  respawnTimer: number;
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  skillPoints: number;
  skillLevels: [number, number, number];
  skillCooldowns: [number, number, number];
  summonerCooldown: number;
  healSpellCooldown: number;
  recallCooldown: number;

  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  shield: number;

  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number;
  critChance: number;
  critDamage: number;
  lifesteal: number;
  spellVamp: number;
  cdr: number;
  moveSpeed: number;
  attackRange: number;
  armorPen: number;
  magicPen: number;

  items: string[];

  // Strategic AI Command state
  activeOrder: HeroTacticalOrder | null;
  aiStatusText: string;

  // Combat & Action states
  attackCooldown: number;
  animState: 'idle' | 'run' | 'attack' | 'cast1' | 'cast2' | 'cast3' | 'dead' | 'recall';
  animTimer: number;
  recallTimer: number;
  inBush: boolean;
  revealedTimer: number;

  // CC timers
  stunTimer: number;
  silenceTimer: number;
  slowTimer: number;
  slowFactor: number;
  knockupTimer: number;
  untargetableTimer: number;

  // Hero-specific mechanics
  arthurS1Empowered: number;
  arthurS2Timer: number;
  libaiStacks: number;
  libaiS1Stage: number;
  libaiS1Window: number;
  libaiShadowX: number;
  libaiShadowZ: number;
  houyiStacks: number;
  houyiS1Timer: number;
  lubuEnchantTimer: number;
  dajiMrShred: number;
  caiwenjiS1Timer: number;
  caiwenjiS3Timer: number;
  caiwenjiPassiveCd: number;

  // Buff timers
  redBuffTimer: number;
  blueBuffTimer: number;
  tyrantBuffTimer: number;
  overlordBuffTimer: number;
  speedBoostTimer: number;
  speedBoostFactor: number;

  // Stats
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  damageDealt: number;
  damageTaken: number;
  killStreak: number;
  multiKillCount: number;
  multiKillTimer: number;
  lastDamagedBy: Record<string, number>;
  buffs: StatusBuff[];
}

export type MinionType = 'melee' | 'ranged' | 'cannon' | 'super' | 'vanguard';

export interface MinionState {
  id: string;
  team: Team;
  lane: 'top' | 'mid' | 'bot';
  type: MinionType;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  radius: number;
  attackRange: number;
  attackCooldown: number;
  waypointIndex: number;
  animState: 'run' | 'attack';
  animTimer: number;
}

export type TurretTier = 'outer' | 'inner' | 'highground' | 'crystal';

export interface TurretState {
  id: string;
  code: string;
  name: string;
  team: Team;
  lane: 'top' | 'mid' | 'bot' | 'base';
  tier: TurretTier;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  range: number;
  alive: boolean;
  targetId: string | null;
  attackCooldown: number;
  consecutiveHeroHits: number;
  underAttackTimer: number;
}

export type MonsterType = 'red_buff' | 'blue_buff' | 'wolf' | 'boar' | 'river_spirit' | 'tyrant' | 'overlord';

export interface MonsterState {
  id: string;
  code: string;
  type: MonsterType;
  name: string;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  radius: number;
  alive: boolean;
  respawnTimer: number;
  aggroTargetId: string | null;
  attackCooldown: number;
  animState: 'idle' | 'run' | 'attack';
  animTimer: number;
  goldReward: number;
  xpReward: number;
}

export interface ProjectileState {
  id: string;
  ownerId: string;
  team: Team;
  kind:
    | 'arrow'
    | 'magic_orb'
    | 'turret_orb'
    | 'minion_orb'
    | 'daji_s1'
    | 'daji_s2'
    | 'daji_s3'
    | 'houyi_ult'
    | 'caiwenji_s2'
    | 'zhuge_s1'
    | 'zhuge_ult'
    | 'sun_s1'
    | 'sun_ult'
    | 'lanling_s2';
  x: number;
  z: number;
  vx: number;
  vz: number;
  targetId?: string;
  radius: number;
  speed: number;
  damage: number;
  damageType: DamageType;
  maxDist: number;
  traveled: number;
  color: string;
  hitIds: string[];
  bouncesLeft?: number;
  stunDuration?: number;
  pierce?: boolean;
}

export interface GroundZoneState {
  id: string;
  ownerId: string;
  team: Team;
  kind: 'arthur_ult' | 'libai_s2' | 'houyi_s2' | 'lubu_ult' | 'caiwenji_s3';
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
  tickTimer: number;
  color: string;
  triggered?: boolean;
}

export interface GameEvent {
  id: number;
  time: number;
  type:
    | 'damage'
    | 'heal'
    | 'kill'
    | 'turret_destroy'
    | 'boss_kill'
    | 'vfx'
    | 'sfx'
    | 'announce'
    | 'chat'
    | 'gold'
    | 'level_up'
    | 'order';
  x?: number;
  z?: number;
  targetX?: number;
  targetZ?: number;
  value?: number;
  damageType?: DamageType;
  crit?: boolean;
  text?: string;
  subText?: string;
  color?: string;
  team?: Team;
  heroId?: HeroId;
  victimHeroId?: HeroId;
  vfxKind?: string;
  sfxKind?: string;
  radius?: number;
  angle?: number;
  unitId?: string;
}

export interface PlayerInput {
  moveX: number;
  moveZ: number;
  moveTarget?: Vec2 | null;
  basicAttack: boolean;
  attackTargetId?: string | null;
  targetPriority: TargetPriority;
  castSkill?: {
    slot: 0 | 1 | 2;
    dirX: number;
    dirZ: number;
    targetX: number;
    targetZ: number;
  } | null;
  castSummoner?: {
    dirX: number;
    dirZ: number;
  } | null;
  castHeal?: boolean;
  recall?: boolean;
  upgradeSkill?: 0 | 1 | 2 | null;
  buyItemId?: string | null;
  sellSlot?: number | null;
  quickChat?: string | null;
}

export interface WorldSnapshot {
  tick: number;
  time: number;
  phase: 'countdown' | 'playing' | 'ended';
  winner: Team | null;
  blueKills: number;
  redKills: number;
  heroes: HeroState[];
  minions: MinionState[];
  turrets: TurretState[];
  monsters: MonsterState[];
  projectiles: ProjectileState[];
  zones: GroundZoneState[];
  events: GameEvent[];
}

export interface RoomSlot {
  team: Team;
  slotIndex: number;
  playerId: string | null;
  playerName: string;
  isBot: boolean;
  heroId: HeroId;
  summonerSkill: SummonerSkillId;
  ready: boolean;
}

export interface RoomInfo {
  id: string;
  name: string;
  hostId: string;
  status: 'lobby' | 'playing';
  difficulty: AiDifficulty;
  slots: RoomSlot[];
  humanCount: number;
}

export interface ServerInfo {
  lanUrls: string[];
  port: number;
  rooms: RoomInfo[];
}
