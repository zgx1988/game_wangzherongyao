import {
  BLUE_CRYSTAL,
  BLUE_FOUNTAIN,
  LANE_WAYPOINTS_BLUE,
  LANE_WAYPOINTS_RED,
  MAP_SIZE,
  RED_CRYSTAL,
  RED_FOUNTAIN,
} from './constants';
import { HEROES } from './heroes';
import { getQuickBuySuggestions } from './items';
import { findPath } from './Pathfinding';
import {
  AiDifficulty,
  HeroState,
  MinionState,
  MonsterState,
  PlayerInput,
  TurretState,
  Vec2,
} from './types';

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export interface BotContext {
  time: number;
  difficulty: AiDifficulty;
  heroes: HeroState[];
  minions: MinionState[];
  turrets: TurretState[];
  monsters: MonsterState[];
}

function tryChooseSkillOnTarget(
  bot: HeroState,
  targetX: number,
  targetZ: number,
  targetHpRatio: number,
  skillChance: number
): PlayerInput['castSkill'] {
  if (Math.random() > skillChance) return null;
  const def = HEROES[bot.heroId];
  const d = dist(bot.x, bot.z, targetX, targetZ);
  const dx = targetX - bot.x;
  const dz = targetZ - bot.z;
  const inv = 1 / (d || 1);
  const dirX = dx * inv;
  const dirZ = dz * inv;

  const trySlots: (0 | 1 | 2)[] =
    bot.heroId === 'daji'
      ? [1, 2, 0]
      : bot.heroId === 'arthur'
      ? [0, 1, 2]
      : [2, 1, 0];

  for (const slot of trySlots) {
    const sk = def.skills[slot];
    const lv = bot.skillLevels[slot];
    if (lv <= 0 || bot.skillCooldowns[slot] > 0) continue;
    const mana = sk.manaCost[Math.min(lv - 1, sk.manaCost.length - 1)] || 0;
    if (bot.mp < mana) continue;
    if (slot === 2 && bot.heroId === 'arthur' && targetHpRatio > 0.72) continue;
    if (d <= Math.min(sk.range, 22)) {
      return { slot, dirX, dirZ, targetX, targetZ };
    }
  }
  return null;
}

function moveAlongWaypoints(bot: HeroState, waypoints: Vec2[], input: PlayerInput): boolean {
  while (waypoints.length > 0 && dist(bot.x, bot.z, waypoints[0].x, waypoints[0].z) < 2.6) {
    waypoints.shift();
  }
  if (waypoints.length === 0) return true; // Arrived!
  const wp = waypoints[0];
  const dx = wp.x - bot.x;
  const dz = wp.z - bot.z;
  const d = Math.hypot(dx, dz) || 1;
  input.moveX = dx / d;
  input.moveZ = dz / d;
  return false;
}

export function computeBotInput(bot: HeroState, ctx: BotContext): PlayerInput {
  const input: PlayerInput = {
    moveX: 0,
    moveZ: 0,
    basicAttack: false,
    targetPriority: 'auto',
    castSkill: null,
    castSummoner: null,
    castHeal: false,
    recall: false,
    upgradeSkill: null,
    buyItemId: null,
  };

  if (!bot.alive) {
    bot.aiStatusText = `复活中 (${Math.ceil(bot.respawnTimer)}s)`;
    return input;
  }

  const def = HEROES[bot.heroId];
  const ownFountain = bot.team === 'red' ? RED_FOUNTAIN : BLUE_FOUNTAIN;
  const enemyCrystal = bot.team === 'red' ? BLUE_CRYSTAL : RED_CRYSTAL;
  const ownCrystal = bot.team === 'red' ? RED_CRYSTAL : BLUE_CRYSTAL;

  // 1. Auto-upgrade skill points (priority: Ult > S1 > S2)
  if (bot.skillPoints > 0) {
    const canUlt =
      (bot.level >= 4 && bot.skillLevels[2] === 0) ||
      (bot.level >= 8 && bot.skillLevels[2] === 1) ||
      (bot.level >= 12 && bot.skillLevels[2] === 2);
    if (canUlt) input.upgradeSkill = 2;
    else if (bot.skillLevels[0] <= bot.skillLevels[1] && bot.skillLevels[0] < 6) input.upgradeSkill = 0;
    else if (bot.skillLevels[1] < 6) input.upgradeSkill = 1;
    else if (bot.skillLevels[0] < 6) input.upgradeSkill = 0;
  }

  // 2. Auto-buy recommended items
  const quickBuys = getQuickBuySuggestions(def.recommendedItems, bot.items, bot.gold);
  if (quickBuys.length > 0) {
    input.buyItemId = quickBuys[0].item.id;
  }

  const hpPct = bot.hp / Math.max(1, bot.maxHp);
  if (hpPct < 0.65 && bot.healSpellCooldown <= 0) {
    input.castHeal = true;
  }

  // Support healing nearby injured allies anytime!
  if (bot.heroId === 'caiwenji') {
    const hurtAllies = ctx.heroes.filter(
      (h) => h.alive && h.team === bot.team && h.id !== bot.id && dist(bot.x, bot.z, h.x, h.z) < 11.5 && h.hp / h.maxHp < 0.72
    );
    if (hurtAllies.length > 0) {
      if (bot.skillLevels[0] > 0 && bot.skillCooldowns[0] <= 0 && bot.mp >= 65) {
        input.castSkill = { slot: 0, dirX: 0, dirZ: 0, targetX: bot.x, targetZ: bot.z };
      } else if (
        hurtAllies.some((a) => a.hp / a.maxHp < 0.48) &&
        bot.skillLevels[2] > 0 &&
        bot.skillCooldowns[2] <= 0 &&
        bot.mp >= 100
      ) {
        input.castSkill = { slot: 2, dirX: 0, dirZ: 0, targetX: bot.x, targetZ: bot.z };
      }
    }
  }

  const enemyTurrets = ctx.turrets.filter((t) => t.alive && t.team !== bot.team);
  const skillChance = ctx.difficulty === 'easy' ? 0.25 : ctx.difficulty === 'normal' ? 0.52 : 0.82;

  // =========================================================================
  // 3. HUMAN COMMANDER TACTICAL ORDER EXECUTION (HIGHEST STRATEGIC PRIORITY!)
  // =========================================================================
  if (bot.activeOrder) {
    const order = bot.activeOrder;

    // Order timeout check
    if (ctx.time >= order.expiresAt) {
      bot.activeOrder = null;
    } else {
      // Emergency self-preservation if critically low (<14% HP) unless explicitly recalling
      if (order.action !== 'recall' && hpPct < 0.14) {
        if (bot.summonerSkill === 'heal' && bot.summonerCooldown <= 0) {
          input.castSummoner = { dirX: 0, dirZ: 0 };
        }
      }

      if (order.action === 'recall') {
        if (dist(bot.x, bot.z, ownFountain.x, ownFountain.z) < 13) {
          bot.aiStatusText = '泉水补给恢复';
          if (hpPct > 0.92) bot.activeOrder = null;
          return input;
        }
        const threat = ctx.heroes.find(
          (e) => e.alive && e.team !== bot.team && dist(bot.x, bot.z, e.x, e.z) < 14
        );
        // If recall is on cooldown or enemy nearby, walk safely back toward fountain!
        if (threat || bot.recallCooldown > 0) {
          bot.aiStatusText =
            bot.recallCooldown > 0
              ? `回城冷却(${Math.ceil(bot.recallCooldown)}s) 徒步返城`
              : '脱离交战准备回城';
          const rx = ownFountain.x - bot.x;
          const rz = ownFountain.z - bot.z;
          const rLen = Math.hypot(rx, rz) || 1;
          input.moveX = rx / rLen;
          input.moveZ = rz / rLen;
        } else {
          bot.aiStatusText = '执行指令：正在回城';
          input.recall = true;
        }
        return input;
      }

      if (order.action === 'kill_monster') {
        const mon =
          ctx.monsters.find((m) => m.id === order.targetUnitId || m.code === order.targetCode) ||
          ctx.monsters.find((m) => m.alive && (m.type === 'tyrant' || m.type === 'overlord'));

        if (!mon || (!mon.alive && mon.respawnTimer > 15)) {
          bot.activeOrder = null;
        } else {
          order.targetX = mon.x;
          order.targetZ = mon.z;
          const d = dist(bot.x, bot.z, mon.x, mon.z);
          if (d > def.attackRange + mon.radius + 1.2) {
            order.phase = 'moving';
            bot.aiStatusText = `指令前往：${mon.name}`;
            if (order.waypoints.length === 0) {
              order.waypoints = findPath(bot.x, bot.z, mon.x, mon.z);
            }
            moveAlongWaypoints(bot, order.waypoints, input);
          } else {
            order.phase = 'engaging';
            bot.aiStatusText = `指令击杀：${mon.name}`;
            order.waypoints = [{ x: mon.x, z: mon.z }];
            if (mon.alive) {
              input.basicAttack = true;
              input.attackTargetId = mon.id;
              input.targetPriority = 'minion';
              if (bot.summonerSkill === 'smite' && bot.summonerCooldown <= 0 && mon.hp < 1400) {
                input.castSummoner = { dirX: (mon.x - bot.x) / (d || 1), dirZ: (mon.z - bot.z) / (d || 1) };
              }
              if (!input.castSkill) {
                input.castSkill = tryChooseSkillOnTarget(bot, mon.x, mon.z, mon.hp / mon.maxHp, 0.7);
              }
            }
          }
          return input;
        }
      }

      if (order.action === 'attack_hero') {
        const targetHero =
          ctx.heroes.find((h) => h.id === order.targetUnitId && h.team !== bot.team) ||
          ctx.heroes
            .filter((h) => h.alive && h.team !== bot.team)
            .sort((a, b) => dist(order.targetX, order.targetZ, a.x, a.z) - dist(order.targetX, order.targetZ, b.x, b.z))[0];

        if (!targetHero || !targetHero.alive) {
          // Target defeated -> mission accomplished!
          bot.activeOrder = null;
        } else {
          // If still traveling to a specified staging landmark first (e.g. via B-MID-3)
          const hasMultiStops = order.waypoints.length > 1;
          const dTarget = dist(bot.x, bot.z, targetHero.x, targetHero.z);

          if (dTarget <= Math.max(def.attackRange + 5, 13)) {
            order.phase = 'engaging';
            order.targetX = targetHero.x;
            order.targetZ = targetHero.z;
            order.waypoints = [{ x: targetHero.x, z: targetHero.z }];
            bot.aiStatusText = `指令集火：${targetHero.unitCode} ${HEROES[targetHero.heroId].name}`;

            const desired = def.isRanged ? def.attackRange * 0.85 : def.attackRange * 0.78;
            const dx = targetHero.x - bot.x;
            const dz = targetHero.z - bot.z;
            const inv = 1 / (dTarget || 1);
            if (dTarget > desired + 0.6) {
              input.moveX = dx * inv;
              input.moveZ = dz * inv;
            } else if (def.isRanged && dTarget < desired * 0.6) {
              input.moveX = -dx * inv;
              input.moveZ = -dz * inv;
            }
            if (dTarget <= def.attackRange + 2.5) {
              input.basicAttack = true;
              input.attackTargetId = targetHero.id;
            }
            if (!input.castSkill) {
              input.castSkill = tryChooseSkillOnTarget(bot, targetHero.x, targetHero.z, targetHero.hp / targetHero.maxHp, 0.85);
            }
          } else {
            order.phase = 'moving';
            bot.aiStatusText = `指令包抄：${order.summary}`;
            // Refresh trailing path toward moving target every ~1s when close to final leg
            if (!hasMultiStops && (order.waypoints.length === 0 || Math.floor(ctx.time * 2) % 3 === 0)) {
              order.targetX = targetHero.x;
              order.targetZ = targetHero.z;
              order.waypoints = findPath(bot.x, bot.z, targetHero.x, targetHero.z);
            }
            moveAlongWaypoints(bot, order.waypoints, input);
            // Fight back if another enemy hero blocks us closely
            const blocker = ctx.heroes.find(
              (e) => e.alive && e.team !== bot.team && dist(bot.x, bot.z, e.x, e.z) <= def.attackRange + 1.5
            );
            if (blocker) input.basicAttack = true;
          }
          return input;
        }
      }

      if (order.action === 'push_turret') {
        const tower = ctx.turrets.find((t) => t.id === order.targetUnitId || t.code === order.targetCode);
        if (!tower || !tower.alive) {
          bot.activeOrder = null;
        } else {
          order.targetX = tower.x;
          order.targetZ = tower.z;
          const d = dist(bot.x, bot.z, tower.x, tower.z);
          const minionsTanking = ctx.minions.some(
            (m) => m.team === bot.team && dist(m.x, m.z, tower.x, tower.z) < tower.range
          );

          // Step back if turret focuses us without minions
          if (d < tower.range + 1 && (tower.targetId === bot.id || !minionsTanking) && hpPct < 0.72) {
            const awayX = ownFountain.x - bot.x;
            const awayZ = ownFountain.z - bot.z;
            const len = Math.hypot(awayX, awayZ) || 1;
            input.moveX = awayX / len;
            input.moveZ = awayZ / len;
            bot.aiStatusText = `等待兵线推塔：${tower.code}`;
            return input;
          }

          if (d > def.attackRange + 3.2) {
            order.phase = 'moving';
            bot.aiStatusText = `指令推进：${tower.code}`;
            if (order.waypoints.length === 0) {
              order.waypoints = findPath(bot.x, bot.z, tower.x, tower.z);
            }
            moveAlongWaypoints(bot, order.waypoints, input);
            // Clear blocking enemy minions on the way
            const closeEnemy = ctx.heroes.find(
              (e) => e.alive && e.team !== bot.team && dist(bot.x, bot.z, e.x, e.z) <= def.attackRange + 2
            );
            if (closeEnemy) {
              input.basicAttack = true;
              if (!input.castSkill) {
                input.castSkill = tryChooseSkillOnTarget(bot, closeEnemy.x, closeEnemy.z, closeEnemy.hp / closeEnemy.maxHp, 0.75);
              }
            }
          } else {
            order.phase = 'engaging';
            bot.aiStatusText = `指令推塔：${tower.code}`;
            input.basicAttack = true;
            input.attackTargetId = tower.id;
            input.targetPriority = 'tower';
          }
          return input;
        }
      }

      if (order.action === 'ambush') {
        const dSpot = dist(bot.x, bot.z, order.targetX, order.targetZ);
        if (dSpot > 3.2 && order.phase === 'moving') {
          bot.aiStatusText = `指令潜行埋伏：${order.targetCode || '草丛'}`;
          if (order.waypoints.length === 0) {
            order.waypoints = findPath(bot.x, bot.z, order.targetX, order.targetZ);
          }
          const arrived = moveAlongWaypoints(bot, order.waypoints, input);
          if (arrived) order.phase = 'holding';
          return input;
        } else {
          // Hidden in bush! Strike hard when enemy steps close!
          order.phase = 'holding';
          const prey = ctx.heroes
            .filter(
              (e) =>
                e.alive &&
                e.team !== bot.team &&
                dist(bot.x, bot.z, e.x, e.z) <= Math.max(def.attackRange + 5.5, 11.5) &&
                (!order.targetUnitId || e.id === order.targetUnitId || dist(bot.x, bot.z, e.x, e.z) <= 8)
            )
            .sort((a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z))[0];

          if (prey) {
            bot.aiStatusText = `草丛突袭：${prey.unitCode}！`;
            const dp = dist(bot.x, bot.z, prey.x, prey.z);
            if (dp > def.attackRange * 0.85) {
              input.moveX = (prey.x - bot.x) / (dp || 1);
              input.moveZ = (prey.z - bot.z) / (dp || 1);
            }
            input.basicAttack = true;
            if (!input.castSkill) {
              input.castSkill = tryChooseSkillOnTarget(bot, prey.x, prey.z, prey.hp / prey.maxHp, 0.95);
            }
          } else {
            bot.aiStatusText = `草丛埋伏待命 (${order.targetCode || '隐身'})`;
          }
          return input;
        }
      }

      if (order.action === 'defend') {
        const dSpot = dist(bot.x, bot.z, order.targetX, order.targetZ);
        const nearbyThreat = ctx.heroes
          .filter((e) => e.alive && e.team !== bot.team && dist(order.targetX, order.targetZ, e.x, e.z) <= 18)
          .sort((a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z))[0];

        if (dSpot > 9 && !nearbyThreat) {
          bot.aiStatusText = `指令回防：${order.targetCode || '防线'}`;
          if (order.waypoints.length === 0) order.waypoints = findPath(bot.x, bot.z, order.targetX, order.targetZ);
          moveAlongWaypoints(bot, order.waypoints, input);
        } else if (nearbyThreat) {
          bot.aiStatusText = `守卫拦截：${nearbyThreat.unitCode}`;
          const dp = dist(bot.x, bot.z, nearbyThreat.x, nearbyThreat.z);
          if (dp > def.attackRange * 0.85) {
            input.moveX = (nearbyThreat.x - bot.x) / (dp || 1);
            input.moveZ = (nearbyThreat.z - bot.z) / (dp || 1);
          }
          input.basicAttack = true;
          if (!input.castSkill) {
            input.castSkill = tryChooseSkillOnTarget(bot, nearbyThreat.x, nearbyThreat.z, nearbyThreat.hp / nearbyThreat.maxHp, 0.85);
          }
        } else {
          // Clear nearby enemy minions threatening tower
          const enemyMin = ctx.minions.find(
            (m) => m.team !== bot.team && dist(order.targetX, order.targetZ, m.x, m.z) <= 16
          );
          if (enemyMin) {
            bot.aiStatusText = `守塔清兵：${order.targetCode || ''}`;
            const dm = dist(bot.x, bot.z, enemyMin.x, enemyMin.z);
            if (dm > def.attackRange * 0.85) {
              input.moveX = (enemyMin.x - bot.x) / (dm || 1);
              input.moveZ = (enemyMin.z - bot.z) / (dm || 1);
            }
            input.basicAttack = true;
            input.targetPriority = 'minion';
          } else {
            bot.aiStatusText = `驻守警戒：${order.targetCode || '防线'}`;
          }
        }
        return input;
      }

      if (order.action === 'follow_ally') {
        const ally = ctx.heroes.find((h) => h.id === order.targetUnitId && h.team === bot.team && h.alive);
        if (!ally) {
          bot.activeOrder = null;
        } else {
          order.targetX = ally.x;
          order.targetZ = ally.z;
          const d = dist(bot.x, bot.z, ally.x, ally.z);
          bot.aiStatusText = `协同配合：跟随 ${ally.unitCode}`;
          if (d > 5.5) {
            if (order.waypoints.length === 0 || Math.floor(ctx.time * 2) % 3 === 0) {
              order.waypoints = findPath(bot.x, bot.z, ally.x, ally.z);
            }
            moveAlongWaypoints(bot, order.waypoints, input);
          }
          const enemyNearAlly = ctx.heroes.find(
            (e) => e.alive && e.team !== bot.team && dist(ally.x, ally.z, e.x, e.z) <= 14
          );
          if (enemyNearAlly) {
            const de = dist(bot.x, bot.z, enemyNearAlly.x, enemyNearAlly.z);
            if (de <= def.attackRange + 3) input.basicAttack = true;
            if (!input.castSkill) {
              input.castSkill = tryChooseSkillOnTarget(bot, enemyNearAlly.x, enemyNearAlly.z, enemyNearAlly.hp / enemyNearAlly.maxHp, 0.85);
            }
          }
          return input;
        }
      }

      if (order.action === 'move') {
        bot.aiStatusText = `指令移动：${order.targetCode || order.summary}`;
        const arrived = moveAlongWaypoints(bot, order.waypoints, input);
        if (arrived) {
          // Once arrived, hold briefly & engage any nearby enemies, then auto-release
          const nearEnemy = ctx.heroes.find(
            (e) => e.alive && e.team !== bot.team && dist(bot.x, bot.z, e.x, e.z) <= def.attackRange + 4
          );
          if (nearEnemy) {
            input.basicAttack = true;
            if (!input.castSkill) {
              input.castSkill = tryChooseSkillOnTarget(bot, nearEnemy.x, nearEnemy.z, nearEnemy.hp / nearEnemy.maxHp, 0.8);
            }
          } else {
            bot.activeOrder = null;
          }
        }
        return input;
      }
    }
  }

  // =========================================================================
  // 4. DEFAULT AUTONOMOUS MOBA AI (Farming, Jungling, Ganking, Pushing!)
  // =========================================================================

  // Wait in fountain until healed
  if (dist(bot.x, bot.z, ownFountain.x, ownFountain.z) < 11 && hpPct < 0.88) {
    bot.aiStatusText = '泉水补给恢复';
    return input;
  }

  const nearbyEnemies = ctx.heroes.filter(
    (h) =>
      h.alive &&
      h.team !== bot.team &&
      dist(bot.x, bot.z, h.x, h.z) < 23 &&
      (!h.inBush || dist(bot.x, bot.z, h.x, h.z) < 5)
  );
  if (bot.recallTimer > 0 && nearbyEnemies.length === 0) {
    bot.aiStatusText = '回城中...';
    return input;
  }

  // Avoid diving enemy turret without minions tanking
  for (const t of enemyTurrets) {
    const d = dist(bot.x, bot.z, t.x, t.z);
    if (d < t.range + 2.5) {
      const alliedMinionsInTower = ctx.minions.filter(
        (m) => m.team === bot.team && dist(m.x, m.z, t.x, t.z) < t.range - 0.5
      );
      if (t.targetId === bot.id || alliedMinionsInTower.length === 0) {
        const awayX = ownFountain.x - bot.x;
        const awayZ = ownFountain.z - bot.z;
        const len = Math.hypot(awayX, awayZ) || 1;
        input.moveX = awayX / len;
        input.moveZ = awayZ / len;
        bot.aiStatusText = '撤出敌方塔圈';
        return input;
      }
    }
  }

  // Low HP retreat & recall
  const retreatThreshold = ctx.difficulty === 'easy' ? 0.18 : ctx.difficulty === 'normal' ? 0.24 : 0.28;
  if (hpPct < retreatThreshold) {
    bot.aiStatusText = '残血撤退回城';
    if (bot.summonerSkill === 'heal' && bot.summonerCooldown <= 0) {
      input.castSummoner = { dirX: 0, dirZ: 0 };
    }
    if (
      nearbyEnemies.length === 0 &&
      bot.recallCooldown <= 0 &&
      dist(bot.x, bot.z, ownFountain.x, ownFountain.z) > 32
    ) {
      input.recall = true;
      return input;
    }
    const rx = ownFountain.x - bot.x;
    const rz = ownFountain.z - bot.z;
    const rLen = Math.hypot(rx, rz) || 1;
    input.moveX = rx / rLen;
    input.moveZ = rz / rLen;
    if (hpPct < 0.16 && nearbyEnemies.length > 0 && bot.summonerSkill === 'flash' && bot.summonerCooldown <= 0) {
      input.castSummoner = { dirX: input.moveX, dirZ: input.moveZ };
    }
    return input;
  }

  // Engage visible nearby enemy heroes
  const nearestEnemyHero = nearbyEnemies.sort(
    (a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z)
  )[0];

  if (nearestEnemyHero) {
    const d = dist(bot.x, bot.z, nearestEnemyHero.x, nearestEnemyHero.z);
    const dx = nearestEnemyHero.x - bot.x;
    const dz = nearestEnemyHero.z - bot.z;
    const inv = 1 / (d || 1);
    const dirX = dx * inv;
    const dirZ = dz * inv;

    const insideEnemyTower = enemyTurrets.some(
      (t) => dist(nearestEnemyHero.x, nearestEnemyHero.z, t.x, t.z) < t.range + 1
    );
    const alliedMinionsAtTower = enemyTurrets.some(
      (t) =>
        dist(nearestEnemyHero.x, nearestEnemyHero.z, t.x, t.z) < t.range + 1 &&
        ctx.minions.some((m) => m.team === bot.team && dist(m.x, m.z, t.x, t.z) < t.range)
    );

    if (!insideEnemyTower || alliedMinionsAtTower || nearestEnemyHero.hp / nearestEnemyHero.maxHp < 0.24) {
      bot.aiStatusText = `自主交战：${nearestEnemyHero.unitCode}`;
      if (!input.castSkill) {
        input.castSkill = tryChooseSkillOnTarget(
          bot,
          nearestEnemyHero.x,
          nearestEnemyHero.z,
          nearestEnemyHero.hp / nearestEnemyHero.maxHp,
          skillChance
        );
      }
      const desiredRange = def.isRanged ? def.attackRange * 0.84 : def.attackRange * 0.78;
      if (d > desiredRange + 0.8) {
        input.moveX = dirX;
        input.moveZ = dirZ;
      } else if (def.isRanged && d < desiredRange * 0.62) {
        input.moveX = -dirX;
        input.moveZ = -dirZ;
      }
      if (d <= def.attackRange + 2.5) input.basicAttack = true;
      return input;
    }
  }

  // Jungler clears jungle camps & contests river spirit/bosses
  if (bot.lane === 'jungle' && ctx.time < 260) {
    const aliveCamps = ctx.monsters
      .filter((m) => {
        if (!m.alive) return false;
        if (m.type === 'tyrant' || m.type === 'overlord') return bot.level >= 6 && hpPct > 0.72;
        const ownHalf = bot.team === 'red' ? m.homeX + m.homeZ >= MAP_SIZE - 15 : m.homeX + m.homeZ <= MAP_SIZE + 15;
        return ownHalf || m.type === 'river_spirit';
      })
      .sort((a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z));

    if (aliveCamps.length > 0) {
      const camp = aliveCamps[0];
      bot.aiStatusText = `自主打野：${camp.name}`;
      const d = dist(bot.x, bot.z, camp.x, camp.z);
      const dx = camp.x - bot.x;
      const dz = camp.z - bot.z;
      const inv = 1 / (d || 1);
      if (d > def.attackRange + camp.radius * 0.5) {
        input.moveX = dx * inv;
        input.moveZ = dz * inv;
      } else {
        input.basicAttack = true;
        if (bot.summonerSkill === 'smite' && bot.summonerCooldown <= 0 && camp.hp < 1200) {
          input.castSummoner = { dirX: dx * inv, dirZ: dz * inv };
        }
        if (!input.castSkill) {
          input.castSkill = tryChooseSkillOnTarget(bot, camp.x, camp.z, camp.hp / camp.maxHp, 0.32);
        }
      }
      return input;
    }
  }

  // Defend own Crystal if under threat
  const crystalThreats = ctx.heroes.filter(
    (h) => h.alive && h.team !== bot.team && dist(h.x, h.z, ownCrystal.x, ownCrystal.z) < 28
  );
  if (crystalThreats.length > 0) {
    const target = crystalThreats[0];
    bot.aiStatusText = '紧急回防基地';
    const d = dist(bot.x, bot.z, target.x, target.z);
    input.moveX = (target.x - bot.x) / (d || 1);
    input.moveZ = (target.z - bot.z) / (d || 1);
    if (d <= def.attackRange + 2) input.basicAttack = true;
    return input;
  }

  // Attack nearby enemy minions
  const nearbyMinion = ctx.minions
    .filter((m) => m.team !== bot.team && dist(bot.x, bot.z, m.x, m.z) < 17)
    .sort((a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z))[0];

  if (nearbyMinion) {
    const d = dist(bot.x, bot.z, nearbyMinion.x, nearbyMinion.z);
    const inTower = enemyTurrets.some((t) => dist(nearbyMinion.x, nearbyMinion.z, t.x, t.z) < t.range);
    const safeMinion =
      !inTower ||
      ctx.minions.some((m) => m.team === bot.team && dist(m.x, m.z, nearbyMinion.x, nearbyMinion.z) < 10);
    if (safeMinion) {
      bot.aiStatusText = '清兵发育升级';
      if (d > def.attackRange * 0.88) {
        input.moveX = (nearbyMinion.x - bot.x) / (d || 1);
        input.moveZ = (nearbyMinion.z - bot.z) / (d || 1);
      } else {
        input.basicAttack = true;
        input.targetPriority = 'minion';
      }
      return input;
    }
  }

  // Push enemy turret if allied minions are tanking
  const pushableTower = enemyTurrets
    .filter((t) => {
      const d = dist(bot.x, bot.z, t.x, t.z);
      const minionsTanking = ctx.minions.some(
        (m) => m.team === bot.team && dist(m.x, m.z, t.x, t.z) < t.range - 0.5
      );
      return d < 22 && minionsTanking;
    })
    .sort((a, b) => dist(bot.x, bot.z, a.x, a.z) - dist(bot.x, bot.z, b.x, b.z))[0];

  if (pushableTower) {
    bot.aiStatusText = `带兵推塔：${pushableTower.code}`;
    const d = dist(bot.x, bot.z, pushableTower.x, pushableTower.z);
    if (d > def.attackRange + 1.5) {
      input.moveX = (pushableTower.x - bot.x) / (d || 1);
      input.moveZ = (pushableTower.z - bot.z) / (d || 1);
    } else {
      input.basicAttack = true;
      input.targetPriority = 'tower';
    }
    return input;
  }

  // Advance along assigned lane (in 3v3: top, mid, bot/jungle -> group mid late game)
  let assignedLane: 'top' | 'mid' | 'bot' = bot.lane === 'jungle' ? 'bot' : bot.lane;
  if (ctx.time > 280) assignedLane = 'mid';

  const laneLabel = assignedLane === 'top' ? '上路' : assignedLane === 'mid' ? '中路' : '下路';
  bot.aiStatusText = `${laneLabel}带线推进`;

  const waypoints: Vec2[] =
    bot.team === 'red' ? LANE_WAYPOINTS_RED[assignedLane] : LANE_WAYPOINTS_BLUE[assignedLane];

  let bestWpIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const d = dist(bot.x, bot.z, waypoints[i].x, waypoints[i].z);
    if (d < bestDist) {
      bestDist = d;
      bestWpIdx = i;
    }
  }
  const targetWp = waypoints[Math.min(bestWpIdx + 1, waypoints.length - 1)] || enemyCrystal;

  // Wait outside enemy turret if no minions
  const nextEnemyTower = enemyTurrets.find(
    (t) => (t.lane === assignedLane || t.lane === 'base') && dist(bot.x, bot.z, t.x, t.z) < t.range + 5
  );
  if (nextEnemyTower) {
    const hasAlliedMinions = ctx.minions.some(
      (m) => m.team === bot.team && dist(m.x, m.z, nextEnemyTower.x, nextEnemyTower.z) < nextEnemyTower.range
    );
    if (!hasAlliedMinions) {
      bot.aiStatusText = '等待兵线进塔';
      const holdX = bot.x - nextEnemyTower.x;
      const holdZ = bot.z - nextEnemyTower.z;
      const hLen = Math.hypot(holdX, holdZ) || 1;
      if (dist(bot.x, bot.z, nextEnemyTower.x, nextEnemyTower.z) < nextEnemyTower.range + 3.5) {
        input.moveX = holdX / hLen;
        input.moveZ = holdZ / hLen;
      }
      return input;
    }
  }

  const dx = targetWp.x - bot.x;
  const dz = targetWp.z - bot.z;
  const d = Math.hypot(dx, dz) || 1;
  input.moveX = dx / d;
  input.moveZ = dz / d;
  return input;
}
