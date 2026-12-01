import {
  ChevronDown,
  ChevronUp,
  Eye,
  Grid2X2,
  Magnet,
  PackagePlus,
  Pause,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SCREW_COLORS } from '../game/palette';
import type { BoosterId, HudSnapshot } from '../game/types';
import { ColorEmblem, ScrewCapIcon } from './ColorEmblem';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  dockCollapsed: boolean;
  onToggleDock: () => void;
  onUseBooster: (id: BoosterId) => void;
  onUndo: () => void;
  onResetView: () => void;
  onToggleXray: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onOpenLevels: () => void;
  onOpenAchievements: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GameHud({
  hud,
  muted,
  dockCollapsed,
  onToggleDock,
  onUseBooster,
  onUndo,
  onResetView,
  onToggleXray,
  onToggleMute,
  onPause,
  onOpenLevels,
  onOpenAchievements,
}: GameHudProps) {
  const emptySpareCount = hud.spareSlots.filter((s) => s.color === null).length;
  const isBufferCritical = emptySpareCount <= 1;

  const boosterItems: Array<{
    id: BoosterId;
    label: string;
    hint: string;
    icon: typeof PlusCircle;
    disabled?: boolean;
  }> = [
    {
      id: 'addHole',
      label: '加孔位',
      hint: '扩展暂存孔',
      icon: PlusCircle,
      disabled: hud.spareSlots.length >= 7 || hud.boosters.addHole <= 0,
    },
    {
      id: 'clearHoles',
      label: '磁吸清孔',
      hint: '收纳暂存螺丝',
      icon: Magnet,
      disabled: hud.boosters.clearHoles <= 0 || hud.spareSlots.every((s) => s.color === null),
    },
    {
      id: 'addBox',
      label: '加工具盒',
      hint: '解锁新色盒',
      icon: PackagePlus,
      disabled: hud.maxToolboxes >= 4 || hud.remainingQueueCount === 0 || hud.boosters.addBox <= 0,
    },
    {
      id: 'hint',
      label: '透视提示',
      hint: '定位可拆螺丝',
      icon: Sparkles,
      disabled: hud.boosters.hint <= 0,
    },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 md:p-5">
      {/* TOP BAND: Minimal left spec, center Toolbox + Spare Rack, right compact icons */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Clean unboxed level spec & progress */}
        <div className="pointer-events-auto flex flex-col gap-0.5 rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 px-3.5 py-2 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              第 {hud.levelId} 关 · {hud.levelName}
            </span>
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              {hud.difficulty}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600 font-mono-num whitespace-nowrap">
            <span>
              螺丝 {hud.collectedScrews}/{hud.totalScrews}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              得分 {hud.score}
            </span>
            <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline">{formatTime(hud.elapsedSeconds)}</span>
          </div>
        </div>

        {/* Top-Right: Compact action buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!hud.canUndo}
            title="撤销上一步"
            aria-label="撤销上一步"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleXray}
            title="透视模式 (X)"
            aria-label="透视模式"
            className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-sm transition-transform duration-150 active:scale-95 cursor-pointer ${
              hud.xrayActive
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 hover:bg-white'
            }`}
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onResetView}
            title="重置视角 (R)"
            aria-label="重置视角"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenLevels}
            title="关卡列表"
            aria-label="关卡列表"
            className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 cursor-pointer"
          >
            <Grid2X2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenAchievements}
            title="工坊成就"
            aria-label="工坊成就"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-amber-600 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 cursor-pointer"
          >
            <Trophy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '开启音效 (M)' : '静音 (M)'}
            aria-label={muted ? '开启音效' : '静音'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            title="暂停 (Esc)"
            aria-label="暂停"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-[#F8FAFC]/95 text-slate-700 shadow-sm transition-transform duration-150 hover:bg-white active:scale-95 cursor-pointer"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* TOP-CENTER: Active Color Toolboxes + Spare Holding Holes (compact, zero viewport occlusion) */}
      <div className="pointer-events-none fixed left-1/2 top-16 z-10 flex -translate-x-1/2 flex-col items-center gap-2 md:top-4">
        {/* Active Toolboxes Row */}
        <div className="pointer-events-auto flex items-center gap-2.5">
          {hud.toolboxes.map((box) => {
            const theme = SCREW_COLORS[box.color];
            return (
              <div
                key={box.uid}
                className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-md transition-transform duration-200 ${
                  box.completing ? 'animate-box-complete' : ''
                }`}
                style={{ borderColor: theme.darkHex }}
              >
                {/* Colored toolbox lid/header */}
                <div
                  className="flex items-center justify-between gap-2 px-2.5 py-1 text-white"
                  style={{ backgroundColor: theme.hex }}
                >
                  <div className="flex items-center gap-1">
                    <ColorEmblem color={box.color} size={11} />
                    <span className="text-[11px] font-bold leading-none whitespace-nowrap">
                      {theme.label}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold leading-none font-mono-num opacity-90">
                    {box.filled}/3
                  </span>
                </div>

                {/* 3 machined screw sockets */}
                <div
                  className="flex items-center gap-1.5 px-2.5 py-2"
                  style={{ backgroundColor: theme.lightHex }}
                >
                  {[0, 1, 2].map((slotIdx) => {
                    const isFilled = slotIdx < box.filled;
                    return (
                      <div
                        key={slotIdx}
                        className="flex h-7 w-7 items-center justify-center rounded-full border shadow-inner"
                        style={{
                          backgroundColor: isFilled ? '#FFFFFF' : 'rgba(15, 23, 42, 0.14)',
                          borderColor: isFilled ? theme.hex : 'rgba(15, 23, 42, 0.18)',
                        }}
                      >
                        {isFilled && (
                          <div className="animate-screw-drop">
                            <ScrewCapIcon color={box.color} size={22} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Locked extra toolbox quick-unlock slot (if < 4 and queue still has boxes) */}
          {hud.maxToolboxes < 4 && hud.remainingQueueCount > 0 && (
            <button
              type="button"
              onClick={() => onUseBooster('addBox')}
              disabled={hud.boosters.addBox <= 0}
              title="解锁额外工具盒"
              className="flex h-[68px] w-14 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-400/90 bg-[#F8FAFC]/90 text-slate-600 transition-colors hover:border-slate-600 hover:bg-white disabled:opacity-45 cursor-pointer"
            >
              <PackagePlus className="h-4 w-4" />
              <span className="text-[10px] font-semibold whitespace-nowrap">+盒</span>
            </button>
          )}
        </div>

        {/* Spare Holding Holes Bar (machined aluminum rail) */}
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border bg-[#EDF2F7]/95 px-3 py-1.5 shadow-sm transition-colors duration-200"
          style={{
            borderColor: isBufferCritical ? '#F59E0B' : '#CBD5E1',
          }}
        >
          <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
            暂存孔
          </span>
          <div className="flex items-center gap-1.5">
            {hud.spareSlots.map((slot, idx) => (
              <div
                key={idx}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-400/70 bg-slate-300/70 shadow-inner"
              >
                {slot.color ? (
                  <div className={slot.justPlaced ? 'animate-screw-drop' : ''}>
                    <ScrewCapIcon color={slot.color} size={22} />
                  </div>
                ) : (
                  <div className="h-2.5 w-2.5 rounded-full bg-slate-400/60" />
                )}
              </div>
            ))}
          </div>
          {hud.remainingQueueCount > 0 && (
            <span className="pl-1 text-[11px] font-medium text-slate-500 font-mono-num whitespace-nowrap">
              待出 {hud.remainingQueueCount} 盒
            </span>
          )}
        </div>
      </div>

      {/* Transient non-blocking feedback toast */}
      {hud.toast && (
        <div
          key={hud.toast.id}
          className={`animate-toast pointer-events-none fixed left-1/2 bottom-28 z-20 rounded-lg border px-3.5 py-1.5 text-xs font-semibold shadow-md whitespace-nowrap ${
            hud.toast.tone === 'warn'
              ? 'border-amber-400 bg-amber-50 text-amber-900'
              : hud.toast.tone === 'good'
                ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-white text-slate-800'
          }`}
        >
          {hud.toast.text}
        </div>
      )}

      {/* BOTTOM-CENTER: Unified Collapsible Workshop Booster Dock */}
      <div className="flex flex-col items-center">
        <div
          className="pointer-events-auto flex flex-col items-center transition-transform duration-200 ease-out"
          style={{
            transform: dockCollapsed ? 'translateY(calc(100% - 28px))' : 'translateY(0)',
          }}
        >
          <button
            type="button"
            onClick={onToggleDock}
            aria-label={dockCollapsed ? '展开工具栏' : '收起工具栏'}
            className="mb-1 flex items-center gap-1 rounded-t-lg border border-b-0 border-slate-300/90 bg-[#F8FAFC]/95 px-3 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-white cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{dockCollapsed ? '展开工具栏 (H)' : '收起工具栏'}</span>
          </button>

          <div className="flex items-center gap-2 rounded-2xl border border-slate-300/90 bg-[#F8FAFC]/95 px-2.5 py-2 shadow-lg">
            {boosterItems.map((item) => {
              const Icon = item.icon;
              const count = hud.boosters[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onUseBooster(item.id)}
                  disabled={item.disabled}
                  title={item.hint}
                  className="group relative flex min-w-[72px] flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-800 transition-transform duration-150 hover:border-blue-400 hover:bg-blue-50/40 active:scale-95 disabled:opacity-45 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:cursor-not-allowed cursor-pointer sm:min-w-[84px]"
                >
                  <Icon className="h-5 w-5 text-slate-700 group-hover:text-blue-600" />
                  <span className="text-xs font-bold leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 font-mono-num leading-none">
                    ×{count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
