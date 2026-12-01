export type ScrewColorId = 'red' | 'blue' | 'yellow' | 'green' | 'purple' | 'orange';

export type PlateShapeKind = 'rect' | 'hex' | 'trapezoid' | 'arch' | 'fin' | 'octagon';

export type PlateMaterialKind = 'acrylic' | 'matte' | 'wood' | 'anodized';

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'defeat';

export type BoosterId = 'addHole' | 'clearHoles' | 'addBox' | 'hint';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface ScrewSpec {
  id: string;
  color: ScrewColorId;
  /** World-space position of screw base sitting on outer face of its primary plate */
  position: Vec3Tuple;
  /** Outward unit normal pointing away from the plate (direction screw unscrews) */
  normal: Vec3Tuple;
  /** Plate IDs pinned by this screw */
  plateIds: string[];
  /** Depth layer (0 = outermost, 1 = middle, 2 = inner) used for smart toolbox ordering */
  layer: number;
}

export interface PlateSpec {
  id: string;
  shape: PlateShapeKind;
  width: number;
  height: number;
  thickness: number;
  cornerRadius?: number;
  /** Center position of plate in model space */
  position: Vec3Tuple;
  /** Euler XYZ rotation in radians */
  rotation: Vec3Tuple;
  /** Hex color for plate body */
  color: string;
  material: PlateMaterialKind;
  /** Layer depth (0 = outer, 1 = inner) */
  layer: number;
  /** Local 2D coordinates of screw holes punched in this plate */
  holes: Array<{ x: number; y: number }>;
}

export interface CorePartSpec {
  kind: 'box' | 'cylinder' | 'octaPrism' | 'cone' | 'ring';
  position: Vec3Tuple;
  rotation?: Vec3Tuple;
  scale: Vec3Tuple;
  color: string;
  metalness?: number;
  roughness?: number;
}

export interface LevelDefinition {
  id: number;
  name: string;
  subtitle: string;
  difficulty: '入门' | '进阶' | '专家' | '大师';
  cameraDistance: number;
  coreParts: CorePartSpec[];
  plates: PlateSpec[];
  screws: ScrewSpec[];
  toolboxQueue: ScrewColorId[];
}

export interface ToolboxState {
  uid: number;
  color: ScrewColorId;
  filled: number; // 0..3
  completing: boolean;
}

export interface SpareSlotState {
  color: ScrewColorId | null;
  justPlaced?: boolean;
}

export type AchievementCategory = 'screws' | 'speed' | 'streak';

export type AchievementTier = 'bronze' | 'silver' | 'gold';

export interface PlayerStats {
  totalScrewsRemoved: number;
  fastestLevelSeconds: number | null;
  currentWinStreak: number;
  bestWinStreak: number;
  totalLevelsCleared: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  tier: AchievementTier;
  target: number;
}

export interface UnlockedAchievementRecord {
  id: string;
  unlockedAt: number;
}

export interface HudSnapshot {
  levelId: number;
  levelName: string;
  levelSubtitle: string;
  difficulty: LevelDefinition['difficulty'];
  phase: GamePhase;
  toolboxes: ToolboxState[];
  maxToolboxes: number;
  remainingQueueCount: number;
  spareSlots: SpareSlotState[];
  totalScrews: number;
  collectedScrews: number;
  totalPlates: number;
  detachedPlates: number;
  score: number;
  combo: number;
  elapsedSeconds: number;
  boosters: Record<BoosterId, number>;
  xrayActive: boolean;
  canUndo: boolean;
  toast: { id: number; text: string; tone: 'neutral' | 'warn' | 'good' } | null;
  starsEarned: number;
  boostersUsedThisLevel: number;
  highLevelUnlocked: number;
  bestScores: Record<number, { score: number; stars: number }>;
  stats: PlayerStats;
  unlockedAchievements: Record<string, UnlockedAchievementRecord>;
}

export interface SavedProgress {
  highestUnlocked: number;
  currentLevel: number;
  bestScores: Record<number, { score: number; stars: number }>;
  muted: boolean;
  stats: PlayerStats;
  unlockedAchievements: Record<string, UnlockedAchievementRecord>;
}
