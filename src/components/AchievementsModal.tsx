import { CheckCircle2, Flame, Lock, Trophy, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { ACHIEVEMENTS, getAchievementProgress } from '../game/achievements';
import type { AchievementCategory, HudSnapshot } from '../game/types';

interface AchievementsModalProps {
  hud: HudSnapshot;
  open: boolean;
  onClose: () => void;
}

type FilterTab = 'all' | AchievementCategory;

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: '全部成就' },
  { id: 'screws', label: '拆除总数' },
  { id: 'speed', label: '通关速度' },
  { id: 'streak', label: '连续通关' },
];

const TIER_LABELS = {
  bronze: { text: '铜牌', bg: '#FEF3C7', color: '#92400E' },
  silver: { text: '银牌', bg: '#E2E8F0', color: '#334155' },
  gold: { text: '金牌', bg: '#FEF08A', color: '#854D0E' },
} as const;

function formatSpeed(sec: number | null): string {
  if (sec === null) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}分${String(s).padStart(2, '0')}秒` : `${s} 秒`;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${min}`;
}

export function AchievementsModal({ hud, open, onClose }: AchievementsModalProps) {
  const [filter, setFilter] = useState<FilterTab>('all');

  if (!open) return null;

  const unlockedCount = Object.keys(hud.unlockedAchievements).length;
  const filtered =
    filter === 'all'
      ? ACHIEVEMENTS
      : ACHIEVEMENTS.filter((a) => a.category === filter);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">工坊成就</h2>
            <p className="mt-0.5 text-xs text-slate-500 font-mono-num">
              已解锁 {unlockedCount} / {ACHIEVEMENTS.length} 项 · 追踪累计拆解、极速通关与连胜纪录
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭成就面板"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3-Column Live Player Stats Summary */}
        <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/90 py-3.5">
          <div className="px-4 text-center">
            <div className="text-[11px] font-medium text-slate-500">累计拆除螺丝</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 font-mono-num">
              {hud.stats.totalScrewsRemoved}
            </div>
          </div>
          <div className="px-4 text-center">
            <div className="text-[11px] font-medium text-slate-500">最快通关速度</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 font-mono-num">
              {formatSpeed(hud.stats.fastestLevelSeconds)}
            </div>
          </div>
          <div className="px-4 text-center">
            <div className="text-[11px] font-medium text-slate-500">连续通关 (当前 / 最高)</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 font-mono-num">
              {hud.stats.currentWinStreak} / {hud.stats.bestWinStreak}
            </div>
          </div>
        </div>

        {/* Interactive Category Segmented Filter */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="hidden text-xs text-slate-500 font-mono-num sm:inline">
            累计通关 {hud.stats.totalLevelsCleared} 关
          </span>
        </div>

        {/* Scrollable Achievements Grid */}
        <div className="grid grid-cols-1 gap-3 overflow-y-auto p-6 sm:grid-cols-2">
          {filtered.map((def) => {
            const record = hud.unlockedAchievements[def.id];
            const unlocked = Boolean(record);
            const progress = getAchievementProgress(def, hud.stats, unlocked);
            const tier = TIER_LABELS[def.tier];
            const Icon =
              def.category === 'speed' ? Zap : def.category === 'streak' ? Flame : Trophy;

            return (
              <div
                key={def.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${
                  unlocked
                    ? 'border-slate-300 bg-white shadow-xs'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-black/5"
                    style={{
                      backgroundColor: unlocked ? tier.bg : '#E2E8F0',
                      color: unlocked ? tier.color : '#94A3B8',
                    }}
                  >
                    {unlocked ? <Icon className="h-5 w-5" /> : <Lock className="h-4 w-4" />}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-sm font-bold ${
                          unlocked ? 'text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {def.title}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                        {tier.text}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{def.description}</p>
                  </div>
                </div>

                {/* Progress bar + explicit status text */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium font-mono-num">
                    <span className={unlocked ? 'text-emerald-700 flex items-center gap-1' : 'text-slate-500'}>
                      {unlocked && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {unlocked ? `已解锁 · ${formatDate(record.unlockedAt)}` : '未解锁'}
                    </span>
                    <span className="text-slate-600">{progress.label}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full transition-transform duration-300 origin-left"
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, progress.ratio))})`,
                        backgroundColor: unlocked ? '#10B981' : '#3B82F6',
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
