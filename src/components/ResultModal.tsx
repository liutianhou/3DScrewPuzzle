import {
  ArrowRight,
  Grid2X2,
  Lock,
  Magnet,
  Play,
  PlusCircle,
  RotateCcw,
  Star,
  X,
} from 'lucide-react';
import { CAMPAIGN_SUMMARIES } from '../game/levels';
import type { BoosterId, HudSnapshot } from '../game/types';

interface ResultModalProps {
  hud: HudSnapshot;
  showLevelSelect: boolean;
  onCloseLevelSelect: () => void;
  onSelectLevel: (levelId: number) => void;
  onResume: () => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onUseRescueBooster: (id: BoosterId) => void;
  onReturnTitle: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}分 ${String(s).padStart(2, '0')}秒`;
}

export function ResultModal({
  hud,
  showLevelSelect,
  onCloseLevelSelect,
  onSelectLevel,
  onResume,
  onRestart,
  onNextLevel,
  onUseRescueBooster,
  onReturnTitle,
}: ResultModalProps) {
  // 1. Level Select Modal
  if (showLevelSelect) {
    const endlessStart = CAMPAIGN_SUMMARIES.length + 1;
    const unlockedEndless = Math.max(0, hud.highLevelUnlocked - CAMPAIGN_SUMMARIES.length);

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-extrabold text-slate-900">选择关卡</h2>
              <p className="text-xs text-slate-500">
                逐级挑战 6 座手工立体模型，通关后解锁无尽大师工坊
              </p>
            </div>
            <button
              type="button"
              onClick={onCloseLevelSelect}
              aria-label="关闭"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {CAMPAIGN_SUMMARIES.map((lvl) => {
              const unlocked = lvl.id <= hud.highLevelUnlocked;
              const best = hud.bestScores[lvl.id];
              const isCurrent = lvl.id === hud.levelId;

              return (
                <button
                  key={lvl.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => onSelectLevel(lvl.id)}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-transform duration-150 active:scale-[0.98] ${
                    !unlocked
                      ? 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                      : isCurrent
                        ? 'border-blue-600 bg-blue-50/60 text-slate-900 cursor-pointer'
                        : 'border-slate-200 bg-white text-slate-900 hover:border-slate-400 cursor-pointer'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 font-mono-num">
                      第 {lvl.id} 关
                    </span>
                    {!unlocked ? (
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3].map((st) => (
                          <Star
                            key={st}
                            className={`h-3.5 w-3.5 ${
                              (best?.stars ?? 0) >= st
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="text-sm font-bold leading-snug">{lvl.name}</div>
                  <div className="text-[11px] text-slate-500 font-mono-num">
                    {lvl.difficulty} · {lvl.screws} 颗螺丝
                  </div>
                </button>
              );
            })}

            {/* Show unlocked endless master level card */}
            {unlockedEndless > 0 && (
              <button
                type="button"
                onClick={() => onSelectLevel(hud.highLevelUnlocked)}
                className="flex flex-col items-start gap-2 rounded-xl border border-amber-400 bg-amber-50/70 p-3.5 text-left text-slate-900 transition-transform duration-150 hover:border-amber-500 active:scale-[0.98] cursor-pointer"
              >
                <span className="text-xs font-bold text-amber-700 font-mono-num">
                  无尽挑战 #{Math.max(endlessStart, hud.highLevelUnlocked)}
                </span>
                <div className="text-sm font-bold">大师工坊</div>
                <div className="text-[11px] text-amber-800/80">高密度立体拆解</div>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. Pause Modal
  if (hud.phase === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
          <h2 className="text-2xl font-extrabold text-slate-900">游戏已暂停</h2>
          <p className="mt-1 text-sm text-slate-500">
            第 {hud.levelId} 关 · {hud.levelName}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>继续游戏</span>
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>重新开始本关</span>
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <span>返回主界面</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Victory Modal
  if (hud.phase === 'victory') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-2xl">
          {/* 3-Star Showcase */}
          <div className="mb-3 flex items-center justify-center gap-2">
            {[1, 2, 3].map((st) => (
              <Star
                key={st}
                className={`h-10 w-10 ${
                  hud.starsEarned >= st
                    ? 'fill-amber-400 text-amber-400 drop-shadow-sm'
                    : 'text-slate-200'
                }`}
              />
            ))}
          </div>

          <h2 className="text-2xl font-black text-slate-900">完美拆解！</h2>
          <p className="mt-1 text-sm text-slate-600">
            第 {hud.levelId} 关 · {hud.levelName} 已全部收纳完成
          </p>

          {/* Clean unboxed metrics row */}
          <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 py-3">
            <div className="px-2">
              <div className="text-[11px] font-medium text-slate-500">本关得分</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 font-mono-num">
                {hud.score}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[11px] font-medium text-slate-500">用时</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 font-mono-num">
                {formatDuration(hud.elapsedSeconds)}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[11px] font-medium text-slate-500">道具使用</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 font-mono-num">
                {hud.boostersUsedThisLevel} 次
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onNextLevel}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-base font-bold text-white shadow-md hover:bg-blue-700 cursor-pointer"
            >
              <span>进入第 {hud.levelId + 1} 关</span>
              <ArrowRight className="h-5 w-5" />
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onRestart}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>重玩本关</span>
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Grid2X2 className="h-4 w-4" />
                <span>主界面</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. Defeat (Buffer Full) Modal — with instant booster rescue options!
  if (hud.phase === 'defeat') {
    const canClear = hud.boosters.clearHoles > 0;
    const canAddHole = hud.boosters.addHole > 0 && hud.spareSlots.length < 7;

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/45 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
          <h2 className="text-2xl font-black text-slate-900">暂存孔位已满</h2>
          <p className="mt-1.5 text-sm text-slate-600">
            当前没有可匹配上方工具盒的外露螺丝。使用道具救援或重新规划顺序！
          </p>

          <div className="mt-5 flex flex-col gap-2.5">
            {canClear && (
              <button
                type="button"
                onClick={() => onUseRescueBooster('clearHoles')}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Magnet className="h-4 w-4" />
                <span>磁吸清孔继续游戏 (剩余 ×{hud.boosters.clearHoles})</span>
              </button>
            )}

            {canAddHole && (
              <button
                type="button"
                onClick={() => onUseRescueBooster('addHole')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-5 py-3 text-sm font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
              >
                <PlusCircle className="h-4 w-4" />
                <span>扩展 1 个暂存孔继续 (剩余 ×{hud.boosters.addHole})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRestart}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>重新挑战本关</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
