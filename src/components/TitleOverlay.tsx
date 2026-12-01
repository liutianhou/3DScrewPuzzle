import { Grid2X2, Play, Trophy, Volume2, VolumeX } from 'lucide-react';
import { ACHIEVEMENTS } from '../game/achievements';
import type { HudSnapshot } from '../game/types';

interface TitleOverlayProps {
  hud: HudSnapshot;
  muted: boolean;
  onStart: () => void;
  onOpenLevels: () => void;
  onOpenAchievements: () => void;
  onToggleMute: () => void;
}

export function TitleOverlay({
  hud,
  muted,
  onStart,
  onOpenLevels,
  onOpenAchievements,
  onToggleMute,
}: TitleOverlayProps) {
  const isReturning = hud.highLevelUnlocked > 1 || Object.keys(hud.bestScores).length > 0;
  const totalStars = Object.values(hud.bestScores).reduce((sum, s) => sum + s.stars, 0);
  const unlockedAchCount = Object.keys(hud.unlockedAchievements).length;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10">
      {/* Top header band — leaves the central 3D rotating model completely unobstructed */}
      <div className="flex items-start justify-between">
        <div className="pointer-events-auto flex flex-col gap-1.5">
          {/* Bespoke inline SVG Title Lockup */}
          <svg
            viewBox="0 0 380 86"
            className="h-16 w-auto max-w-[82vw] md:h-20"
            role="img"
            aria-label="3D 螺丝大师"
          >
            {/* Tactile precision screw head emblem */}
            <g transform="translate(8, 10)">
              <circle cx="32" cy="32" r="30" fill="#1E293B" />
              <circle cx="32" cy="32" r="25" fill="#2563EB" />
              <path
                d="M 14 23 A 20 20 0 0 1 50 23"
                fill="none"
                stroke="#93C5FD"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <rect x="17" y="27.5" width="30" height="9" rx="3" fill="#0F172A" />
              <rect x="27.5" y="17" width="9" height="30" rx="3" fill="#0F172A" />
              {/* Small accent brass bolt */}
              <circle cx="56" cy="10" r="7.5" fill="#F59E0B" stroke="#1E293B" strokeWidth="2.2" />
              <line x1="52.5" y1="10" x2="59.5" y2="10" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
            </g>

            {/* Primary title typography */}
            <text
              x="84"
              y="46"
              fill="#0F172A"
              fontFamily="Outfit, 'Noto Sans SC', sans-serif"
              fontWeight="900"
              fontSize="36"
              letterSpacing="-0.5"
            >
              3D 螺丝大师
            </text>
            <text
              x="86"
              y="70"
              fill="#475569"
              fontFamily="Outfit, sans-serif"
              fontWeight="600"
              fontSize="13.5"
              letterSpacing="2.8"
            >
              SCREW MASTER · 空间拆解工坊
            </text>
          </svg>

          {isReturning && (
            <div className="pl-2 text-xs font-medium text-slate-600 font-mono-num">
              <span>已解锁至第 {hud.highLevelUnlocked} 关</span>
              <span className="mx-2 text-slate-400" aria-hidden="true">
                ·
              </span>
              <span>累计获得 {totalStars} 颗星</span>
            </div>
          )}
        </div>

        {/* Clean mute icon button */}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? '开启音效' : '静音'}
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300/90 bg-white/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-slate-50 active:scale-95 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>

      {/* Bottom centered CTA & single flat control hint — keeps center 3D model 100% open */}
      <div className="flex flex-col items-center gap-4 pb-2">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStart}
            className="flex items-center gap-2.5 rounded-xl bg-slate-900 px-8 py-3.5 text-base font-bold text-white shadow-lg shadow-slate-900/20 transition-transform duration-150 hover:bg-slate-800 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-5 w-5 fill-current" />
            <span>{isReturning ? `继续第 ${hud.levelId} 关` : '开始拆解'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenLevels}
            className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white/95 px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-sm transition-transform duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Grid2X2 className="h-4 w-4 text-slate-600" />
            <span>选择关卡</span>
          </button>

          <button
            type="button"
            onClick={onOpenAchievements}
            className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white/95 px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-sm transition-transform duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trophy className="h-4 w-4 text-amber-600" />
            <span>
              成就 <span className="font-mono-num text-slate-500">{unlockedAchCount}/{ACHIEVEMENTS.length}</span>
            </span>
          </button>
        </div>

        {/* Single flat genre-matched control hint */}
        <p className="text-center text-xs font-medium text-slate-600">
          点击螺丝拧出收纳 · 拖动 360° 旋转模型 · 滚轮缩放 · 空格 / 回车快速开始
        </p>
      </div>
    </div>
  );
}
