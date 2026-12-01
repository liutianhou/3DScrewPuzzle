import { useCallback, useEffect, useRef, useState } from 'react';
import { AchievementsModal } from './components/AchievementsModal';
import { AchievementToast } from './components/AchievementToast';
import { GameHud } from './components/GameHud';
import { ResultModal } from './components/ResultModal';
import { TitleOverlay } from './components/TitleOverlay';
import { loadSavedProgress, ScrewMasterEngine } from './game/engine';
import type { AchievementDefinition, BoosterId, HudSnapshot } from './game/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ScrewMasterEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [muted, setMuted] = useState<boolean>(() => loadSavedProgress().muted);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showLevelSelect, setShowLevelSelect] = useState(false);
  const [showAchievements, setShowAchievements] = useState(false);
  const [achievementQueue, setAchievementQueue] = useState<AchievementDefinition[]>([]);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Mount isolated Three.js engine once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    try {
      const engine = new ScrewMasterEngine(
        container,
        (snapshot) => {
          setHud(snapshot);
        },
        (unlockedItems) => {
          setAchievementQueue((prev) => [...prev, ...unlockedItems]);
        },
      );
      engineRef.current = engine;
      setHud(engine.getHudSnapshot());
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL 初始化失败');
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Auto-advance achievement popup queue every 3.8s
  const activeAchievement = achievementQueue[0] ?? null;
  useEffect(() => {
    if (!activeAchievement) return;
    const timer = window.setTimeout(() => {
      setAchievementQueue((prev) => prev.slice(1));
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [activeAchievement]);

  const handleDismissAchievement = useCallback(() => {
    setAchievementQueue((prev) => prev.slice(1));
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || !hud) return;

      if (e.code === 'Escape') {
        if (showAchievements) {
          setShowAchievements(false);
        } else if (showLevelSelect) {
          setShowLevelSelect(false);
        } else if (hud.phase === 'playing') {
          engine.setPhase('paused');
        } else if (hud.phase === 'paused') {
          engine.setPhase('playing');
        }
        return;
      }

      if (
        hud.phase === 'title' &&
        !showLevelSelect &&
        !showAchievements &&
        (e.code === 'Enter' || e.code === 'Space')
      ) {
        e.preventDefault();
        engine.startGame();
        return;
      }

      if (hud.phase === 'playing' && !showLevelSelect && !showAchievements) {
        if (e.code === 'KeyR') {
          engine.resetCameraView(false);
        } else if (e.code === 'KeyX') {
          engine.toggleXray();
        } else if (e.code === 'KeyM') {
          setMuted(engine.toggleMute());
        } else if (e.code === 'KeyH') {
          setDockCollapsed((prev) => !prev);
        } else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
          engine.undoLastMove();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud, showLevelSelect, showAchievements]);

  const handleStart = useCallback(() => {
    engineRef.current?.startGame();
  }, []);

  const handleSelectLevel = useCallback((levelId: number) => {
    setShowLevelSelect(false);
    engineRef.current?.loadLevel(levelId, 'playing');
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  }, []);

  const handleUseBooster = useCallback((id: BoosterId) => {
    engineRef.current?.useBooster(id);
  }, []);

  const handleUndo = useCallback(() => {
    engineRef.current?.undoLastMove();
  }, []);

  const handleResetView = useCallback(() => {
    engineRef.current?.resetCameraView(false);
  }, []);

  const handleToggleXray = useCallback(() => {
    engineRef.current?.toggleXray();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setPhase('paused');
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPhase('playing');
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.restartLevel();
  }, []);

  const handleNextLevel = useCallback(() => {
    engineRef.current?.nextLevel();
  }, []);

  const handleReturnTitle = useCallback(() => {
    setShowLevelSelect(false);
    engineRef.current?.setPhase('title');
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#E6EDF5]">
      {/* Isolated WebGL viewport container — never re-rendered by React HUD updates */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="3D 螺丝大师立体模型画布"
      />

      {/* Graceful fallback if WebGL is unavailable */}
      {webglError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#E6EDF5] p-6">
          <div className="max-w-sm rounded-2xl border border-slate-300 bg-white p-6 text-center shadow-lg">
            <h1 className="text-lg font-bold text-slate-900">无法启动 3D 渲染</h1>
            <p className="mt-2 text-sm text-slate-600">
              当前浏览器环境未启用 WebGL（{webglError}）。请启用硬件加速或更换现代浏览器后重试。
            </p>
          </div>
        </div>
      )}

      {/* Title Screen Shell over live 3D rotating showcase */}
      {hud && hud.phase === 'title' && (
        <TitleOverlay
          hud={hud}
          muted={muted}
          onStart={handleStart}
          onOpenLevels={() => setShowLevelSelect(true)}
          onOpenAchievements={() => setShowAchievements(true)}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Active Gameplay HUD */}
      {hud && hud.phase !== 'title' && (
        <GameHud
          hud={hud}
          muted={muted}
          dockCollapsed={dockCollapsed}
          onToggleDock={() => setDockCollapsed((c) => !c)}
          onUseBooster={handleUseBooster}
          onUndo={handleUndo}
          onResetView={handleResetView}
          onToggleXray={handleToggleXray}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
          onOpenLevels={() => setShowLevelSelect(true)}
          onOpenAchievements={() => setShowAchievements(true)}
        />
      )}

      {/* Achievement unlock popup banner */}
      <AchievementToast
        achievement={activeAchievement}
        onDismiss={handleDismissAchievement}
      />

      {/* Achievements showcase modal */}
      {hud && (
        <AchievementsModal
          hud={hud}
          open={showAchievements}
          onClose={() => setShowAchievements(false)}
        />
      )}

      {/* Modals: Level Select, Pause, Victory, Defeat */}
      {hud && (
        <ResultModal
          hud={hud}
          showLevelSelect={showLevelSelect}
          onCloseLevelSelect={() => setShowLevelSelect(false)}
          onSelectLevel={handleSelectLevel}
          onResume={handleResume}
          onRestart={handleRestart}
          onNextLevel={handleNextLevel}
          onUseRescueBooster={handleUseBooster}
          onReturnTitle={handleReturnTitle}
        />
      )}
    </main>
  );
}
