import { Award, Flame, Trophy, X, Zap } from 'lucide-react';
import type { AchievementDefinition } from '../game/types';

interface AchievementToastProps {
  achievement: AchievementDefinition | null;
  onDismiss: () => void;
}

const TIER_STYLES = {
  bronze: {
    label: '铜牌成就',
    iconBg: '#FDE68A',
    iconColor: '#92400E',
    accent: '#D97706',
  },
  silver: {
    label: '银牌成就',
    iconBg: '#E2E8F0',
    iconColor: '#334155',
    accent: '#475569',
  },
  gold: {
    label: '金牌成就',
    iconBg: '#FEF08A',
    iconColor: '#854D0E',
    accent: '#CA8A04',
  },
} as const;

export function AchievementToast({ achievement, onDismiss }: AchievementToastProps) {
  if (!achievement) return null;

  const tier = TIER_STYLES[achievement.tier];
  const CategoryIcon =
    achievement.category === 'speed'
      ? Zap
      : achievement.category === 'streak'
        ? Flame
        : Trophy;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 top-16 z-40 w-[310px] max-w-[calc(100vw-2rem)] animate-[screwDropIn_220ms_cubic-bezier(0.16,1,0.3,1)_forwards] md:right-5 md:top-[72px]"
    >
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xl">
        <div className="flex items-start gap-3 p-3.5">
          {/* Tier emblem icon */}
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-black/10"
            style={{ backgroundColor: tier.iconBg, color: tier.iconColor }}
          >
            <CategoryIcon className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
              <Award className="h-3.5 w-3.5 shrink-0" style={{ color: tier.accent }} />
              <span>成就解锁</span>
              <span aria-hidden="true">·</span>
              <span style={{ color: tier.accent }}>{tier.label}</span>
            </div>
            <div className="mt-0.5 truncate text-sm font-extrabold text-slate-900">
              {achievement.title}
            </div>
            <p className="mt-0.5 text-xs leading-snug text-slate-600">
              {achievement.description}
            </p>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭通知"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Crisp bottom accent rule */}
        <div className="h-1 w-full" style={{ backgroundColor: tier.accent }} />
      </div>
    </div>
  );
}
