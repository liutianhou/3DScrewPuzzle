import type {
  AchievementDefinition,
  PlayerStats,
  UnlockedAchievementRecord,
} from './types';

export const DEFAULT_PLAYER_STATS: PlayerStats = {
  totalScrewsRemoved: 0,
  fastestLevelSeconds: null,
  currentWinStreak: 0,
  bestWinStreak: 0,
  totalLevelsCleared: 0,
};

export const ACHIEVEMENTS: AchievementDefinition[] = [
  // Category 1: Total screws removed
  {
    id: 'screw_first',
    title: '初次拧动',
    description: '在游戏中成功拆除第 1 颗螺丝',
    category: 'screws',
    tier: 'bronze',
    target: 1,
  },
  {
    id: 'screw_18',
    title: '熟能生巧',
    description: '累计拆除 18 颗螺丝',
    category: 'screws',
    tier: 'bronze',
    target: 18,
  },
  {
    id: 'screw_60',
    title: '精密技师',
    description: '累计拆除 60 颗螺丝',
    category: 'screws',
    tier: 'silver',
    target: 60,
  },
  {
    id: 'screw_150',
    title: '工坊大师',
    description: '累计拆除 150 颗螺丝',
    category: 'screws',
    tier: 'gold',
    target: 150,
  },

  // Category 2: Level completion speed
  {
    id: 'speed_90',
    title: '迅捷拆解',
    description: '在 90 秒内完成任意一个关卡',
    category: 'speed',
    tier: 'bronze',
    target: 90,
  },
  {
    id: 'speed_45',
    title: '闪电巧手',
    description: '在 45 秒内完成任意一个关卡',
    category: 'speed',
    tier: 'silver',
    target: 45,
  },
  {
    id: 'speed_25',
    title: '极速神匠',
    description: '在 25 秒内完成任意一个关卡',
    category: 'speed',
    tier: 'gold',
    target: 25,
  },

  // Category 3: Consecutive win streak
  {
    id: 'streak_2',
    title: '乘胜追击',
    description: '连续通关 2 个关卡不失败',
    category: 'streak',
    tier: 'bronze',
    target: 2,
  },
  {
    id: 'streak_4',
    title: '势如破竹',
    description: '连续通关 4 个关卡不失败',
    category: 'streak',
    tier: 'silver',
    target: 4,
  },
  {
    id: 'streak_6',
    title: '无瑕连胜',
    description: '连续通关 6 个关卡不失败',
    category: 'streak',
    tier: 'gold',
    target: 6,
  },
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDefinition> = Object.fromEntries(
  ACHIEVEMENTS.map((a) => [a.id, a]),
);

export function isAchievementConditionMet(
  def: AchievementDefinition,
  stats: PlayerStats,
  lastClearSeconds?: number,
): boolean {
  if (def.category === 'screws') {
    return stats.totalScrewsRemoved >= def.target;
  }
  if (def.category === 'speed') {
    const candidate =
      lastClearSeconds !== undefined
        ? lastClearSeconds
        : stats.fastestLevelSeconds;
    return candidate !== null && candidate <= def.target;
  }
  // streak
  return Math.max(stats.currentWinStreak, stats.bestWinStreak) >= def.target;
}

/**
 * Evaluates all locked achievements against the latest stats and returns newly unlocked definitions.
 */
export function evaluateNewAchievements(
  stats: PlayerStats,
  unlocked: Record<string, UnlockedAchievementRecord>,
  lastClearSeconds?: number,
): AchievementDefinition[] {
  const newlyUnlocked: AchievementDefinition[] = [];
  for (const def of ACHIEVEMENTS) {
    if (unlocked[def.id]) continue;
    if (isAchievementConditionMet(def, stats, lastClearSeconds)) {
      newlyUnlocked.push(def);
    }
  }
  return newlyUnlocked;
}

export function getAchievementProgress(
  def: AchievementDefinition,
  stats: PlayerStats,
  isUnlocked: boolean,
): { ratio: number; label: string } {
  if (def.category === 'screws') {
    const current = Math.min(stats.totalScrewsRemoved, def.target);
    return {
      ratio: isUnlocked ? 1 : Math.min(1, current / def.target),
      label: `${current} / ${def.target} 颗`,
    };
  }
  if (def.category === 'speed') {
    if (isUnlocked) {
      return {
        ratio: 1,
        label:
          stats.fastestLevelSeconds !== null
            ? `最快 ${stats.fastestLevelSeconds} 秒`
            : `≤ ${def.target} 秒`,
      };
    }
    if (stats.fastestLevelSeconds === null) {
      return { ratio: 0, label: `目标 ≤ ${def.target} 秒` };
    }
    // Show closeness ratio as fastest time approaches target
    const ratio = Math.min(0.95, Math.max(0.1, def.target / stats.fastestLevelSeconds));
    return {
      ratio,
      label: `当前最快 ${stats.fastestLevelSeconds} 秒 / 目标 ≤ ${def.target} 秒`,
    };
  }
  // streak
  const best = Math.max(stats.currentWinStreak, stats.bestWinStreak);
  const current = Math.min(best, def.target);
  return {
    ratio: isUnlocked ? 1 : Math.min(1, current / def.target),
    label: `${current} / ${def.target} 连胜`,
  };
}
