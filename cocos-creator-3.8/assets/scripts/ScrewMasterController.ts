import {
  Camera,
  Color,
  EventMouse,
  EventTouch,
  geometry,
  Input,
  input,
  Layers,
  Mat3,
  Material,
  math,
  MeshRenderer,
  Node,
  Quat,
  sys,
  Vec3,
} from 'cc';
import { DEFAULT_PLAYER_STATS, evaluateNewAchievements } from './achievements';
import { audio } from './audio';
import {
  type CocosSharedMeshes,
  createCoreChassisNode,
  createPedestalNode,
  createPlateNode,
  createScrewNode,
  createSharedMeshes,
  createStandardMaterial,
} from './geometry';
import { eulerXYZToQuat, getLevelDefinition } from './levels';
import { hexToColor, SCREW_COLORS } from './palette';
import type {
  AchievementDefinition,
  BoosterId,
  GamePhase,
  HudSnapshot,
  LevelDefinition,
  SavedProgress,
  ScrewColorId,
  SpareSlotState,
  ToolboxState,
} from './types';

const STORAGE_KEY = 'screw_master_3d_cocos_progress_v1';

interface RuntimePlate {
  id: string;
  layer: number;
  width: number;
  height: number;
  thickness: number;
  node: Node;
  material: Material;
  baseColor: Color;
  baseAlpha: number;
  originalPos: Vec3;
  originalRot: Quat;
  outwardNormal: Vec3;
  pinnedBy: Set<string>;
  detached: boolean;
  hiddenAfterFall: boolean;
  velocity: Vec3;
  angularVel: Vec3;
  fallTime: number;
  flashTimer: number;
  shakeTimer: number;
}

interface RuntimeScrew {
  id: string;
  color: ScrewColorId;
  layer: number;
  plateIds: string[];
  node: Node;
  headMat: Material;
  beaconNode: Node;
  basePos: Vec3;
  normal: Vec3;
  baseQuat: Quat;
  state: 'attached' | 'unscrewing' | 'flying' | 'removed';
  animTime: number;
  flyStartPos: Vec3;
  flyTargetLocal: Vec3;
  blocked: boolean;
  hinted: boolean;
  destination: { kind: 'toolbox'; boxUid: number } | { kind: 'spare'; slotIndex: number } | null;
}

interface SparkItem {
  node: Node;
  mat: Material;
  active: boolean;
  pos: Vec3;
  vel: Vec3;
  age: number;
  maxAge: number;
  scale: number;
}

interface UndoRecord {
  screwId: string;
  destination: { kind: 'toolbox'; boxUid: number } | { kind: 'spare'; slotIndex: number };
  detachedPlateIds: string[];
}

interface ScheduledTask {
  delay: number;
  cb: () => void;
}

export function loadSavedProgress(): SavedProgress {
  try {
    const raw = sys.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedProgress>;
      return {
        highestUnlocked: Math.max(1, parsed.highestUnlocked ?? 1),
        currentLevel: Math.max(1, parsed.currentLevel ?? 1),
        bestScores: parsed.bestScores ?? {},
        muted: Boolean(parsed.muted),
        stats: {
          ...DEFAULT_PLAYER_STATS,
          ...(parsed.stats ?? {}),
        },
        unlockedAchievements: parsed.unlockedAchievements ?? {},
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    highestUnlocked: 1,
    currentLevel: 1,
    bestScores: {},
    muted: false,
    stats: { ...DEFAULT_PLAYER_STATS },
    unlockedAchievements: {},
  };
}

function saveProgress(progress: SavedProgress) {
  try {
    sys.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage write errors
  }
}

export class ScrewMasterController {
  private rootNode: Node;
  private camera: Camera;
  private onHudChange: (snapshot: HudSnapshot) => void;
  private onAchievementsUnlocked: (items: AchievementDefinition[]) => void;

  private meshes: CocosSharedMeshes;
  private modelRoot: Node;
  private pedestalNode: Node;
  private sparksRoot: Node;
  private sparkPool: SparkItem[] = [];

  // Orbit camera spherical state
  private orbitYaw = 0.65;
  private orbitPitch = 0.42;
  private orbitDistance = 7.2;
  private targetYaw = 0.65;
  private targetPitch = 0.42;
  private targetDistance = 7.2;
  private cameraTarget = new Vec3(0, 0.1, 0);

  // Touch / Mouse drag state
  private dragging = false;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerMovedDist = 0;
  private uiConsumedTouch = false;

  // Game state
  private progress: SavedProgress;
  private currentLevelDef!: LevelDefinition;
  private phase: GamePhase = 'title';
  private plates = new Map<string, RuntimePlate>();
  private screws = new Map<string, RuntimeScrew>();

  private toolboxes: ToolboxState[] = [];
  private maxToolboxes = 2;
  private toolboxQueue: ScrewColorId[] = [];
  private preFilledQueueCounts: Record<ScrewColorId, number> = {
    red: 0,
    blue: 0,
    yellow: 0,
    green: 0,
    purple: 0,
    orange: 0,
  };
  private nextBoxUid = 1;
  private spareSlots: SpareSlotState[] = [];
  private totalScrews = 0;
  private collectedScrews = 0;
  private totalPlates = 0;
  private detachedPlates = 0;
  private score = 0;
  private combo = 0;
  private elapsedSeconds = 0;
  private secondAccumulator = 0;
  private boosters: Record<BoosterId, number> = {
    addHole: 2,
    clearHoles: 2,
    addBox: 2,
    hint: 3,
  };
  private boostersUsedThisLevel = 0;
  private starsEarned = 3;
  private xrayActive = false;
  private xrayTimer = 0;
  private undoStack: UndoRecord[] = [];
  private toast: HudSnapshot['toast'] = null;
  private toastSeq = 1;
  private toastTimer = 0;
  private elapsedClock = 0;
  private scheduledTasks: ScheduledTask[] = [];

  // Reusable math helpers
  private _ray = new geometry.Ray();
  private _sphere = new geometry.Sphere();
  private _obb = new geometry.OBB();
  private _mat3 = new Mat3();
  private _v1 = new Vec3();
  private _v2 = new Vec3();
  private _q1 = new Quat();

  constructor(
    rootNode: Node,
    camera: Camera,
    onHudChange: (snapshot: HudSnapshot) => void,
    onAchievementsUnlocked: (items: AchievementDefinition[]) => void,
  ) {
    this.rootNode = rootNode;
    this.camera = camera;
    this.onHudChange = onHudChange;
    this.onAchievementsUnlocked = onAchievementsUnlocked;

    this.progress = loadSavedProgress();
    audio.setMuted(this.progress.muted);

    this.meshes = createSharedMeshes();

    this.modelRoot = new Node('ModelRoot');
    this.modelRoot.layer = Layers.Enum.DEFAULT;
    this.rootNode.addChild(this.modelRoot);

    this.pedestalNode = createPedestalNode();
    this.pedestalNode.setPosition(0, -2.4, 0);
    this.rootNode.addChild(this.pedestalNode);

    this.sparksRoot = new Node('SparksRoot');
    this.sparksRoot.layer = Layers.Enum.DEFAULT;
    this.rootNode.addChild(this.sparksRoot);
    this.initSparkPool();

    this.bindInput();
    this.loadLevel(this.progress.currentLevel, 'title');
  }

  public markUiConsumedTouch() {
    this.uiConsumedTouch = true;
  }

  private initSparkPool() {
    for (let i = 0; i < 64; i++) {
      const n = new Node(`Spark-${i}`);
      n.layer = Layers.Enum.DEFAULT;
      const mr = n.addComponent(MeshRenderer);
      mr.mesh = this.meshes.sparkMesh;
      const mat = createStandardMaterial(new Color(255, 255, 255, 255), 0.3, 0.4, false);
      mr.setMaterial(mat, 0);
      n.active = false;
      this.sparksRoot.addChild(n);
      this.sparkPool.push({
        node: n,
        mat,
        active: false,
        pos: new Vec3(),
        vel: new Vec3(),
        age: 0,
        maxAge: 0.45,
        scale: 1,
      });
    }
  }

  private bindInput() {
    input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
    input.on(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
    input.on(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    input.on(Input.EventType.MOUSE_WHEEL, this.onMouseWheel, this);
  }

  public dispose() {
    input.off(Input.EventType.TOUCH_START, this.onTouchStart, this);
    input.off(Input.EventType.TOUCH_MOVE, this.onTouchMove, this);
    input.off(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    input.off(Input.EventType.MOUSE_WHEEL, this.onMouseWheel, this);
    this.scheduledTasks = [];
  }

  private schedule(cb: () => void, delaySeconds: number) {
    this.scheduledTasks.push({ delay: delaySeconds, cb });
  }

  public loadLevel(levelId: number, targetPhase: GamePhase = 'playing') {
    this.scheduledTasks = [];
    this.modelRoot.destroyAllChildren();
    this.plates.clear();
    this.screws.clear();

    const def = getLevelDefinition(levelId);
    this.currentLevelDef = def;
    this.phase = targetPhase;
    this.progress.currentLevel = levelId;
    saveProgress(this.progress);

    this.undoStack = [];
    this.maxToolboxes = 2;
    this.toolboxQueue = [...def.toolboxQueue];
    this.preFilledQueueCounts = { red: 0, blue: 0, yellow: 0, green: 0, purple: 0, orange: 0 };
    this.toolboxes = [];
    this.spareSlots = Array.from({ length: 5 }, () => ({ color: null }));
    this.totalScrews = def.screws.length;
    this.collectedScrews = 0;
    this.totalPlates = def.plates.length;
    this.detachedPlates = 0;
    this.score = 0;
    this.combo = 0;
    this.elapsedSeconds = 0;
    this.secondAccumulator = 0;
    this.boosters = { addHole: 2, clearHoles: 2, addBox: 2, hint: 3 };
    this.boostersUsedThisLevel = 0;
    this.starsEarned = 3;
    this.xrayActive = false;
    this.xrayTimer = 0;
    this.toast = null;

    for (let i = 0; i < this.maxToolboxes; i++) {
      this.spawnNextToolbox();
    }

    this.modelRoot.setRotation(Quat.IDENTITY);

    // Core chassis
    const core = createCoreChassisNode(def.coreParts);
    this.modelRoot.addChild(core);

    // Plates
    let minY = -1.6;
    for (const pSpec of def.plates) {
      const built = createPlateNode(pSpec, this.meshes);
      this.modelRoot.addChild(built.node);

      const rotQuat = eulerXYZToQuat(pSpec.rotation.x, pSpec.rotation.y, pSpec.rotation.z);
      const outward = new Vec3();
      Vec3.transformQuat(outward, Vec3.UNIT_Z, rotQuat);
      outward.normalize();

      minY = Math.min(minY, pSpec.position.y - pSpec.height * 0.5);

      this.plates.set(pSpec.id, {
        id: pSpec.id,
        layer: pSpec.layer,
        width: pSpec.width,
        height: pSpec.height,
        thickness: pSpec.thickness,
        node: built.node,
        material: built.material,
        baseColor: built.baseColor,
        baseAlpha: built.baseAlpha,
        originalPos: new Vec3(pSpec.position.x, pSpec.position.y, pSpec.position.z),
        originalRot: rotQuat,
        outwardNormal: outward,
        pinnedBy: new Set(),
        detached: false,
        hiddenAfterFall: false,
        velocity: new Vec3(),
        angularVel: new Vec3(),
        fallTime: 0,
        flashTimer: 0,
        shakeTimer: 0,
      });
    }

    // Screws
    for (const sSpec of def.screws) {
      const built = createScrewNode(sSpec.id, sSpec.color, this.meshes);
      const basePos = new Vec3(sSpec.position.x, sSpec.position.y, sSpec.position.z);
      const normal = new Vec3(sSpec.normal.x, sSpec.normal.y, sSpec.normal.z).normalize();
      const baseQuat = new Quat();
      Quat.rotationTo(baseQuat, Vec3.UNIT_Z, normal);

      built.node.setPosition(basePos);
      built.node.setRotation(baseQuat);
      this.modelRoot.addChild(built.node);

      for (const pid of sSpec.plateIds) {
        this.plates.get(pid)?.pinnedBy.add(sSpec.id);
      }

      this.screws.set(sSpec.id, {
        id: sSpec.id,
        color: sSpec.color,
        layer: sSpec.layer,
        plateIds: [...sSpec.plateIds],
        node: built.node,
        headMat: built.headMat,
        beaconNode: built.beaconNode,
        basePos,
        normal,
        baseQuat,
        state: 'attached',
        animTime: 0,
        flyStartPos: new Vec3(),
        flyTargetLocal: new Vec3(),
        blocked: false,
        hinted: false,
        destination: null,
      });
    }

    this.pedestalNode.setPosition(0, Math.min(-2.15, minY - 0.65), 0);

    this.recomputeOcclusion();
    this.resetCameraView(targetPhase === 'title');
    this.emitHud();
  }

  public startGame(levelId?: number) {
    if (levelId !== undefined && levelId !== this.currentLevelDef.id) {
      this.loadLevel(levelId, 'playing');
    } else if (this.phase === 'title') {
      this.phase = 'playing';
      this.modelRoot.setRotation(Quat.IDENTITY);
      this.resetCameraView(false);
      this.emitHud();
    } else {
      this.loadLevel(this.currentLevelDef.id, 'playing');
    }
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    this.emitHud();
  }

  public restartLevel() {
    this.loadLevel(this.currentLevelDef.id, 'playing');
  }

  public nextLevel() {
    this.loadLevel(this.currentLevelDef.id + 1, 'playing');
  }

  public resetCameraView(immediate = false) {
    this.targetYaw = 0.65;
    this.targetPitch = 0.42;
    this.targetDistance = this.currentLevelDef.cameraDistance;
    if (immediate) {
      this.orbitYaw = this.targetYaw;
      this.orbitPitch = this.targetPitch;
      this.orbitDistance = this.targetDistance;
      this.applyCameraTransform();
    }
  }

  public toggleMute(): boolean {
    const next = !this.progress.muted;
    this.progress.muted = next;
    audio.setMuted(next);
    saveProgress(this.progress);
    return next;
  }

  public isMuted(): boolean {
    return this.progress.muted;
  }

  public toggleXray() {
    this.xrayActive = !this.xrayActive;
    this.xrayTimer = this.xrayActive ? 8.0 : 0;
    this.emitHud();
  }

  private applyCameraTransform() {
    const cosPitch = Math.cos(this.orbitPitch);
    const x = Math.sin(this.orbitYaw) * cosPitch * this.orbitDistance;
    const y = Math.sin(this.orbitPitch) * this.orbitDistance + this.cameraTarget.y;
    const z = Math.cos(this.orbitYaw) * cosPitch * this.orbitDistance;
    this.camera.node.setWorldPosition(x, y, z);
    this.camera.node.lookAt(this.cameraTarget);
  }

  private onTouchStart(e: EventTouch) {
    if (this.uiConsumedTouch) {
      this.uiConsumedTouch = false;
      return;
    }
    const loc = e.getLocation();
    this.dragging = true;
    this.pointerStartX = loc.x;
    this.pointerStartY = loc.y;
    this.pointerMovedDist = 0;
  }

  private onTouchMove(e: EventTouch) {
    if (!this.dragging) return;
    if (this.phase !== 'playing' && this.phase !== 'title') return;
    const delta = e.getDelta();
    this.pointerMovedDist += Math.hypot(delta.x, delta.y);
    this.targetYaw -= delta.x * 0.0085;
    this.targetPitch = math.clamp(this.targetPitch - delta.y * 0.0085, -1.25, 1.25);
  }

  private onTouchEnd(e: EventTouch) {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.uiConsumedTouch) {
      this.uiConsumedTouch = false;
      return;
    }
    if (this.phase !== 'playing') return;
    if (this.pointerMovedDist > 12) return;

    const loc = e.getLocation();
    this.handleScreenTap(loc.x, loc.y);
  }

  private onMouseWheel(e: EventMouse) {
    if (this.phase !== 'playing' && this.phase !== 'title') return;
    const scroll = e.getScrollY();
    this.targetDistance = math.clamp(this.targetDistance - scroll * 0.004, 4.2, 14.5);
  }

  private fillPlateOBB(plate: RuntimePlate, out: geometry.OBB) {
    plate.node.getWorldPosition(out.center);
    out.halfExtents.set(plate.width * 0.5, plate.height * 0.5, plate.thickness * 0.5);
    plate.node.getWorldRotation(this._q1);
    Mat3.fromQuat(out.orientation, this._q1);
  }

  /** True 3D occlusion detection using ray-OBB intersection along each screw's outward normal */
  private recomputeOcclusion() {
    const modelWorldRot = new Quat();
    this.modelRoot.getWorldRotation(modelWorldRot);
    const origin = new Vec3();
    const dir = new Vec3();
    const tangentA = new Vec3();
    const tangentB = new Vec3();
    const probe = new Vec3();
    const ray = new geometry.Ray();

    for (const screw of this.screws.values()) {
      if (screw.state !== 'attached') {
        screw.blocked = false;
        continue;
      }

      screw.node.getWorldPosition(origin);
      Vec3.transformQuat(dir, screw.normal, modelWorldRot);
      dir.normalize();

      const refAxis = Math.abs(dir.y) < 0.9 ? Vec3.UNIT_Y : Vec3.UNIT_X;
      Vec3.cross(tangentA, dir, refAxis);
      tangentA.normalize();
      Vec3.cross(tangentB, dir, tangentA);
      tangentB.normalize();

      const offsets = [
        [0, 0],
        [0.08, 0],
        [-0.08, 0],
        [0, 0.08],
        [0, -0.08],
      ];

      let isBlocked = false;
      for (const [ox, oy] of offsets) {
        Vec3.scaleAndAdd(probe, origin, dir, 0.09);
        Vec3.scaleAndAdd(probe, probe, tangentA, ox);
        Vec3.scaleAndAdd(probe, probe, tangentB, oy);
        ray.o.set(probe);
        ray.d.set(dir);

        for (const plate of this.plates.values()) {
          if (plate.detached || screw.plateIds.includes(plate.id)) continue;
          this.fillPlateOBB(plate, this._obb);
          const dist = geometry.intersect.rayOBB(ray, this._obb);
          if (dist > 0 && dist < 2.4) {
            isBlocked = true;
            break;
          }
        }
        if (isBlocked) break;
      }

      screw.blocked = isBlocked;
      screw.headMat.setProperty('roughness', isBlocked ? 0.56 : 0.24);
    }
  }

  private findBlockingPlate(screw: RuntimeScrew): RuntimePlate | null {
    const origin = new Vec3();
    const dir = new Vec3();
    const modelWorldRot = new Quat();
    this.modelRoot.getWorldRotation(modelWorldRot);
    screw.node.getWorldPosition(origin);
    Vec3.transformQuat(dir, screw.normal, modelWorldRot);
    dir.normalize();
    Vec3.scaleAndAdd(origin, origin, dir, 0.09);

    this._ray.o.set(origin);
    this._ray.d.set(dir);

    let closestPlate: RuntimePlate | null = null;
    let closestDist = 999;
    for (const plate of this.plates.values()) {
      if (plate.detached || screw.plateIds.includes(plate.id)) continue;
      this.fillPlateOBB(plate, this._obb);
      const dist = geometry.intersect.rayOBB(this._ray, this._obb);
      if (dist > 0 && dist < 2.4 && dist < closestDist) {
        closestDist = dist;
        closestPlate = plate;
      }
    }
    return closestPlate;
  }

  private handleScreenTap(screenX: number, screenY: number) {
    this.camera.screenPointToRay(screenX, screenY, this._ray);

    interface HitRecord {
      dist: number;
      kind: 'screw' | 'plate';
      screw?: RuntimeScrew;
      plate?: RuntimePlate;
    }
    const hits: HitRecord[] = [];

    for (const screw of this.screws.values()) {
      if (screw.state !== 'attached') continue;
      screw.node.getWorldPosition(this._sphere.center);
      this._sphere.radius = 0.28;
      const d = geometry.intersect.raySphere(this._ray, this._sphere);
      if (d > 0) hits.push({ dist: d, kind: 'screw', screw });
    }

    for (const plate of this.plates.values()) {
      if (plate.detached) continue;
      this.fillPlateOBB(plate, this._obb);
      const d = geometry.intersect.rayOBB(this._ray, this._obb);
      if (d > 0) hits.push({ dist: d, kind: 'plate', plate });
    }

    if (hits.length === 0) return;
    hits.sort((a, b) => a.dist - b.dist);

    const first = hits[0];
    if (first.kind === 'screw' && first.screw) {
      this.handleScrewClick(first.screw, null);
      return;
    }

    // If closest hit is a plate, check if a screw is right on its surface or directly behind it
    if (first.kind === 'plate' && first.plate) {
      for (let i = 1; i < Math.min(hits.length, 4); i++) {
        const h = hits[i];
        if (h.kind === 'screw' && h.screw) {
          if (h.screw.plateIds.includes(first.plate.id) && h.dist - first.dist < 0.3) {
            this.handleScrewClick(h.screw, null);
            return;
          }
          if (h.screw.blocked) {
            this.handleScrewClick(h.screw, first.plate);
            return;
          }
        }
      }
    }
  }

  private handleScrewClick(screw: RuntimeScrew, explicitBlocker: RuntimePlate | null) {
    if (screw.state !== 'attached') return;

    if (screw.blocked) {
      audio.playBlocked();
      const blocker = explicitBlocker ?? this.findBlockingPlate(screw);
      if (blocker) {
        blocker.flashTimer = 0.45;
        blocker.shakeTimer = 0.32;
      }
      this.showToast('被外层挡板遮挡，请先拆除外层', 'warn');
      return;
    }

    const matchBox = this.toolboxes.find(
      (b) => !b.completing && b.color === screw.color && b.filled < 3,
    );

    let destination: RuntimeScrew['destination'] = null;
    if (matchBox) {
      destination = { kind: 'toolbox', boxUid: matchBox.uid };
    } else {
      const emptyIdx = this.spareSlots.findIndex((s) => s.color === null);
      if (emptyIdx !== -1) {
        destination = { kind: 'spare', slotIndex: emptyIdx };
      } else {
        audio.playBlocked();
        if (!this.hasAnyValidMove()) {
          this.triggerDefeat();
        } else {
          this.showToast('暂存孔位已满！请选择与上方工具盒同色的螺丝', 'warn');
        }
        return;
      }
    }

    for (const s of this.screws.values()) {
      s.hinted = false;
      s.beaconNode.active = false;
    }

    if (destination.kind === 'toolbox') {
      const targetUid = destination.boxUid;
      const box = this.toolboxes.find((b) => b.uid === targetUid)!;
      box.filled += 1;
      this.collectedScrews += 1;
      this.score += 35;
    } else {
      this.spareSlots[destination.slotIndex] = { color: screw.color };
    }

    const detachedNow: string[] = [];
    for (const pid of screw.plateIds) {
      const plate = this.plates.get(pid);
      if (!plate) continue;
      plate.pinnedBy.delete(screw.id);
      if (plate.pinnedBy.size === 0 && !plate.detached) {
        detachedNow.push(pid);
      }
    }

    this.undoStack.push({ screwId: screw.id, destination, detachedPlateIds: detachedNow });
    if (this.undoStack.length > 15) this.undoStack.shift();

    screw.state = 'unscrewing';
    screw.animTime = 0;
    screw.destination = destination;
    screw.hinted = false;
    screw.beaconNode.active = false;

    audio.playUnscrew();

    // Update cumulative removed screw stat & check achievements immediately
    this.progress.stats.totalScrewsRemoved += 1;
    saveProgress(this.progress);
    this.checkAchievements();

    const wp = new Vec3();
    screw.node.getWorldPosition(wp);
    this.spawnSparks(wp, hexToColor(SCREW_COLORS[screw.color].hex), 8, 2.5);

    if (detachedNow.length > 0) {
      this.schedule(() => {
        for (const pid of detachedNow) {
          this.detachPlate(pid);
        }
        this.recomputeOcclusion();
        this.emitHud();
      }, 0.17);
    }

    const destSnapshot = destination;
    this.schedule(() => {
      if (destSnapshot.kind === 'toolbox') {
        const box = this.toolboxes.find((b) => b.uid === destSnapshot.boxUid);
        if (box) {
          audio.playBoxSlot(box.filled - 1);
          if (box.filled >= 3 && !box.completing) {
            this.completeToolbox(box);
          }
        }
      } else {
        audio.playSparePark();
        const emptyLeft = this.spareSlots.filter((s) => s.color === null).length;
        if (emptyLeft === 1) {
          this.showToast('仅剩 1 个暂存孔位', 'warn');
        } else if (emptyLeft === 0 && !this.hasAnyValidMove()) {
          this.schedule(() => {
            if (this.phase === 'playing' && !this.hasAnyValidMove()) {
              this.triggerDefeat();
            }
          }, 0.36);
        }
      }
      this.emitHud();
    }, 0.24);

    this.emitHud();
  }

  private detachPlate(plateId: string) {
    const plate = this.plates.get(plateId);
    if (!plate || plate.detached) return;
    plate.detached = true;
    plate.fallTime = 0;
    this.detachedPlates += 1;
    this.score += 60;

    Vec3.multiplyScalar(plate.velocity, plate.outwardNormal, 2.4);
    plate.velocity.x += (Math.random() - 0.5) * 0.8;
    plate.velocity.y += 1.8;
    plate.velocity.z += (Math.random() - 0.5) * 0.8;
    plate.angularVel.set(
      (Math.random() - 0.5) * 180,
      (Math.random() - 0.5) * 180,
      (Math.random() - 0.5) * 180,
    );

    audio.playPlateDetach();
    const wp = new Vec3();
    plate.node.getWorldPosition(wp);
    this.spawnSparks(wp, plate.baseColor, 10, 3.0);
  }

  private completeToolbox(box: ToolboxState) {
    box.completing = true;
    this.combo += 1;
    this.score += 150 + Math.min(this.combo, 8) * 35;
    this.undoStack = [];
    audio.playBoxComplete(this.combo);
    this.spawnSparks(new Vec3(0, 1.8, 0), hexToColor(SCREW_COLORS[box.color].hex), 14, 4.2);
    this.emitHud();

    const completedUid = box.uid;
    this.schedule(() => {
      const idx = this.toolboxes.findIndex((b) => b.uid === completedUid);
      if (idx !== -1) this.toolboxes.splice(idx, 1);
      while (this.toolboxes.length < this.maxToolboxes && this.toolboxQueue.length > 0) {
        this.spawnNextToolbox();
      }
      this.emitHud();
      this.schedule(() => this.cascadeTransferSpareHoles(), 0.12);
      this.checkVictory();
    }, 0.34);
  }

  private spawnNextToolbox() {
    while (this.toolboxQueue.length > 0 && this.toolboxes.length < this.maxToolboxes) {
      const nextColor = this.toolboxQueue.shift()!;
      const preFilled = Math.min(3, this.preFilledQueueCounts[nextColor]);
      this.preFilledQueueCounts[nextColor] -= preFilled;

      if (preFilled >= 3) {
        this.score += 150;
        continue;
      }

      this.toolboxes.push({
        uid: this.nextBoxUid++,
        color: nextColor,
        filled: preFilled,
        completing: false,
      });
    }
  }

  private cascadeTransferSpareHoles() {
    if (this.phase !== 'playing') return;

    for (let i = 0; i < this.spareSlots.length; i++) {
      const slotColor = this.spareSlots[i].color;
      if (!slotColor) continue;

      const matchBox = this.toolboxes.find(
        (b) => !b.completing && b.color === slotColor && b.filled < 3,
      );
      if (matchBox) {
        this.spareSlots[i] = { color: null };
        matchBox.filled += 1;
        this.collectedScrews += 1;
        this.score += 40;
        audio.playBoxSlot(matchBox.filled - 1);
        this.emitHud();

        if (matchBox.filled >= 3) {
          this.completeToolbox(matchBox);
          return;
        }
        this.schedule(() => this.cascadeTransferSpareHoles(), 0.11);
        return;
      }
    }

    if (!this.checkVictory() && !this.hasAnyValidMove()) {
      this.triggerDefeat();
    }
  }

  private hasAnyValidMove(): boolean {
    if (this.spareSlots.some((s) => s.color === null)) return true;

    const activeColors = new Set(
      this.toolboxes.filter((b) => !b.completing && b.filled < 3).map((b) => b.color),
    );
    for (const s of this.screws.values()) {
      if (s.state === 'attached' && !s.blocked && activeColors.has(s.color)) return true;
      if (s.state === 'unscrewing' || s.state === 'flying') return true;
    }
    if (this.toolboxes.some((b) => b.completing)) return true;
    return false;
  }

  private checkVictory(): boolean {
    const remainingAttached = Array.from(this.screws.values()).some((s) => s.state !== 'removed');
    const remainingSpares = this.spareSlots.some((s) => s.color !== null);
    const activeIncompleteBoxes = this.toolboxes.some((b) => !b.completing);

    if (
      !remainingAttached &&
      !remainingSpares &&
      !activeIncompleteBoxes &&
      this.toolboxQueue.length === 0 &&
      this.phase === 'playing'
    ) {
      this.phase = 'victory';
      this.starsEarned =
        this.boostersUsedThisLevel <= 1 ? 3 : this.boostersUsedThisLevel <= 3 ? 2 : 1;
      const timeBonus = Math.max(0, 300 - this.elapsedSeconds * 2);
      this.score += timeBonus;

      const lvl = this.currentLevelDef.id;
      const prevBest = this.progress.bestScores[lvl];
      if (!prevBest || this.score > prevBest.score || this.starsEarned > prevBest.stars) {
        this.progress.bestScores[lvl] = {
          score: Math.max(this.score, prevBest?.score ?? 0),
          stars: Math.max(this.starsEarned, prevBest?.stars ?? 0),
        };
      }
      this.progress.highestUnlocked = Math.max(this.progress.highestUnlocked, lvl + 1);

      const clearTime = Math.max(1, this.elapsedSeconds);
      this.progress.stats.totalLevelsCleared += 1;
      this.progress.stats.currentWinStreak += 1;
      this.progress.stats.bestWinStreak = Math.max(
        this.progress.stats.bestWinStreak,
        this.progress.stats.currentWinStreak,
      );
      this.progress.stats.fastestLevelSeconds =
        this.progress.stats.fastestLevelSeconds === null
          ? clearTime
          : Math.min(this.progress.stats.fastestLevelSeconds, clearTime);

      saveProgress(this.progress);
      this.checkAchievements(clearTime);

      audio.playVictory();
      Object.values(SCREW_COLORS).forEach((c, idx) => {
        this.schedule(() => {
          this.spawnSparks(
            new Vec3((Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2),
            hexToColor(c.hex),
            12,
            4.8,
          );
        }, idx * 0.08);
      });

      this.emitHud();
      return true;
    }
    return false;
  }

  private checkAchievements(lastClearSeconds?: number) {
    const newlyUnlocked = evaluateNewAchievements(
      this.progress.stats,
      this.progress.unlockedAchievements,
      lastClearSeconds,
    );
    if (newlyUnlocked.length === 0) return;

    const now = Date.now();
    for (const def of newlyUnlocked) {
      this.progress.unlockedAchievements[def.id] = { id: def.id, unlockedAt: now };
    }
    saveProgress(this.progress);
    audio.playAchievement();
    this.onAchievementsUnlocked(newlyUnlocked);
  }

  private triggerDefeat() {
    if (this.phase !== 'playing') return;
    this.phase = 'defeat';
    this.progress.stats.currentWinStreak = 0;
    saveProgress(this.progress);
    audio.playDefeat();
    this.emitHud();
  }

  public undoLastMove() {
    if (this.phase !== 'playing' || this.undoStack.length === 0) return;
    const last = this.undoStack.pop()!;
    const screw = this.screws.get(last.screwId);
    if (!screw) return;

    if (last.destination.kind === 'toolbox') {
      const targetUid = last.destination.boxUid;
      const box = this.toolboxes.find((b) => b.uid === targetUid && !b.completing);
      if (!box || box.filled <= 0) {
        this.showToast('当前收纳盒已封装，无法撤销该步', 'neutral');
        return;
      }
      box.filled -= 1;
      this.collectedScrews = Math.max(0, this.collectedScrews - 1);
      this.score = Math.max(0, this.score - 35);
    } else {
      if (this.spareSlots[last.destination.slotIndex]?.color !== screw.color) return;
      this.spareSlots[last.destination.slotIndex] = { color: null };
    }

    screw.state = 'attached';
    screw.animTime = 0;
    screw.destination = null;
    screw.node.active = true;
    screw.node.setPosition(screw.basePos);
    screw.node.setRotation(screw.baseQuat);
    screw.node.setScale(1, 1, 1);

    for (const pid of screw.plateIds) {
      const plate = this.plates.get(pid);
      if (!plate) continue;
      plate.pinnedBy.add(screw.id);
      if (last.detachedPlateIds.includes(pid) && plate.detached) {
        plate.detached = false;
        plate.hiddenAfterFall = false;
        plate.node.active = true;
        plate.node.setPosition(plate.originalPos);
        plate.node.setRotation(plate.originalRot);
        plate.material.setProperty('albedo', plate.baseColor);
        this.detachedPlates = Math.max(0, this.detachedPlates - 1);
        this.score = Math.max(0, this.score - 60);
      }
    }

    this.progress.stats.totalScrewsRemoved = Math.max(0, this.progress.stats.totalScrewsRemoved - 1);
    saveProgress(this.progress);
    this.recomputeOcclusion();
    audio.playSparePark();
    this.showToast('已撤销上一步', 'neutral');
    this.emitHud();
  }

  public useBooster(id: BoosterId) {
    if (this.phase !== 'playing' && !(this.phase === 'defeat' && (id === 'clearHoles' || id === 'addHole'))) {
      return;
    }
    if (this.boosters[id] <= 0) {
      this.showToast('该道具次数已用完', 'warn');
      return;
    }

    if (id === 'addHole') {
      if (this.spareSlots.length >= 7) {
        this.showToast('暂存孔位已达上限 (7 个)', 'neutral');
        return;
      }
      this.boosters.addHole -= 1;
      this.boostersUsedThisLevel += 1;
      this.spareSlots.push({ color: null });
      if (this.phase === 'defeat') this.phase = 'playing';
      audio.playBooster();
      this.showToast('已扩展 1 个暂存孔位', 'good');
      this.emitHud();
      return;
    }

    if (id === 'clearHoles') {
      const occupied = this.spareSlots.filter((s) => s.color !== null);
      if (occupied.length === 0) {
        this.showToast('暂存孔位当前为空', 'neutral');
        return;
      }
      this.boosters.clearHoles -= 1;
      this.boostersUsedThisLevel += 1;
      this.undoStack = [];

      for (let i = 0; i < this.spareSlots.length; i++) {
        const c = this.spareSlots[i].color;
        if (!c) continue;
        this.spareSlots[i] = { color: null };
        this.collectedScrews += 1;
        this.score += 30;

        const activeMatch = this.toolboxes.find(
          (b) => !b.completing && b.color === c && b.filled < 3,
        );
        if (activeMatch) {
          activeMatch.filled += 1;
          if (activeMatch.filled >= 3) this.completeToolbox(activeMatch);
        } else {
          this.preFilledQueueCounts[c] += 1;
          if (this.preFilledQueueCounts[c] >= 3) {
            const qIdx = this.toolboxQueue.indexOf(c);
            if (qIdx !== -1) {
              this.toolboxQueue.splice(qIdx, 1);
              this.preFilledQueueCounts[c] -= 3;
              this.score += 150;
            }
          }
        }
      }

      if (this.phase === 'defeat') this.phase = 'playing';
      audio.playBooster();
      this.spawnSparks(new Vec3(0, 1.2, 0), new Color(56, 189, 248, 255), 14, 3.8);
      this.showToast(`强力磁吸已收纳 ${occupied.length} 颗暂存螺丝`, 'good');
      this.checkVictory();
      this.emitHud();
      return;
    }

    if (id === 'addBox') {
      if (this.maxToolboxes >= 4) {
        this.showToast('工具盒槽位已达上限 (4 个)', 'neutral');
        return;
      }
      if (this.toolboxQueue.length === 0) {
        this.showToast('所有颜色工具盒已全部出场', 'neutral');
        return;
      }
      this.boosters.addBox -= 1;
      this.boostersUsedThisLevel += 1;
      this.maxToolboxes += 1;
      this.spawnNextToolbox();
      audio.playBooster();
      this.showToast('已解锁 1 个额外工具盒槽位', 'good');
      this.emitHud();
      this.schedule(() => this.cascadeTransferSpareHoles(), 0.14);
      return;
    }

    if (id === 'hint') {
      const activeColors = new Set(
        this.toolboxes.filter((b) => !b.completing && b.filled < 3).map((b) => b.color),
      );
      let target: RuntimeScrew | null = null;
      for (const s of this.screws.values()) {
        if (s.state === 'attached' && !s.blocked && activeColors.has(s.color)) {
          target = s;
          break;
        }
      }
      if (!target) {
        for (const s of this.screws.values()) {
          if (s.state === 'attached' && !s.blocked) {
            target = s;
            break;
          }
        }
      }
      if (!target) return;

      this.boosters.hint -= 1;
      this.boostersUsedThisLevel += 1;
      for (const s of this.screws.values()) {
        s.hinted = false;
        s.beaconNode.active = false;
      }
      target.hinted = true;
      target.beaconNode.active = true;
      this.xrayActive = true;
      this.xrayTimer = 5.0;

      // Smoothly orbit camera to face the hinted screw
      const n = target.normal;
      this.targetYaw = Math.atan2(n.x, n.z);
      this.targetPitch = math.clamp(Math.asin(math.clamp(n.y, -0.95, 0.95)) + 0.15, -1.1, 1.1);

      audio.playBooster();
      this.showToast(`已定位推荐螺丝（${SCREW_COLORS[target.color].label}）并开启透视`, 'good');
      this.emitHud();
    }
  }

  private showToast(text: string, tone: 'neutral' | 'warn' | 'good') {
    this.toast = { id: this.toastSeq++, text, tone };
    this.toastTimer = 1.65;
    this.emitHud();
  }

  private spawnSparks(origin: Vec3, color: Color, count: number, speed: number) {
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < count; i++) {
      const p = this.sparkPool[i];
      if (!p.active) {
        p.active = true;
        p.pos.set(origin);
        p.vel.set((Math.random() - 0.5) * 2, Math.random() * 1.4 + 0.3, (Math.random() - 0.5) * 2);
        p.vel.normalize().multiplyScalar(speed * (0.55 + Math.random() * 0.65));
        p.age = 0;
        p.maxAge = 0.36 + Math.random() * 0.24;
        p.scale = 0.7 + Math.random() * 0.7;
        p.mat.setProperty('albedo', color);
        p.node.setWorldPosition(p.pos);
        p.node.setScale(p.scale, p.scale, p.scale);
        p.node.active = true;
        spawned++;
      }
    }
  }

  public getHudSnapshot(): HudSnapshot {
    return {
      levelId: this.currentLevelDef.id,
      levelName: this.currentLevelDef.name,
      levelSubtitle: this.currentLevelDef.subtitle,
      difficulty: this.currentLevelDef.difficulty,
      phase: this.phase,
      toolboxes: this.toolboxes.map((b) => ({ ...b })),
      maxToolboxes: this.maxToolboxes,
      remainingQueueCount: this.toolboxQueue.length,
      spareSlots: this.spareSlots.map((s) => ({ ...s })),
      totalScrews: this.totalScrews,
      collectedScrews: this.collectedScrews,
      totalPlates: this.totalPlates,
      detachedPlates: this.detachedPlates,
      score: this.score,
      combo: this.combo,
      elapsedSeconds: this.elapsedSeconds,
      boosters: { ...this.boosters },
      xrayActive: this.xrayActive,
      canUndo: this.undoStack.length > 0,
      toast: this.toast,
      starsEarned: this.starsEarned,
      boostersUsedThisLevel: this.boostersUsedThisLevel,
      highLevelUnlocked: this.progress.highestUnlocked,
      bestScores: { ...this.progress.bestScores },
      stats: { ...this.progress.stats },
      unlockedAchievements: { ...this.progress.unlockedAchievements },
    };
  }

  private emitHud() {
    this.onHudChange(this.getHudSnapshot());
  }

  public tick(rawDt: number) {
    const dt = Math.min(rawDt, 0.05);
    this.elapsedClock += dt;

    // 1. Run scheduled timers
    for (let i = this.scheduledTasks.length - 1; i >= 0; i--) {
      this.scheduledTasks[i].delay -= dt;
      if (this.scheduledTasks[i].delay <= 0) {
        const task = this.scheduledTasks.splice(i, 1)[0];
        task.cb();
      }
    }

    // 2. Title screen turntable showcase
    if (this.phase === 'title') {
      this.targetYaw += dt * 0.28;
    }

    // 3. Smooth damped orbit camera
    const alpha = 1 - Math.exp(-9.0 * dt);
    this.orbitYaw += (this.targetYaw - this.orbitYaw) * alpha;
    this.orbitPitch += (this.targetPitch - this.orbitPitch) * alpha;
    this.orbitDistance += (this.targetDistance - this.orbitDistance) * alpha;
    this.applyCameraTransform();

    // 4. Play timer, toast, and X-ray auto-expiry
    if (this.phase === 'playing') {
      this.secondAccumulator += dt;
      if (this.secondAccumulator >= 1) {
        this.secondAccumulator -= 1;
        this.elapsedSeconds += 1;
        this.emitHud();
      }
    }

    if (this.toast && this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toast = null;
        this.emitHud();
      }
    }
    if (this.xrayActive && this.xrayTimer > 0) {
      this.xrayTimer -= dt;
      if (this.xrayTimer <= 0) {
        this.xrayActive = false;
        this.emitHud();
      }
    }

    // 5. Update screws
    for (const screw of this.screws.values()) {
      if (screw.state === 'removed') continue;

      if (screw.state === 'attached') {
        if (screw.hinted) {
          const pulse = 1.0 + Math.sin(this.elapsedClock * 7) * 0.14;
          screw.beaconNode.setScale(pulse, pulse, pulse);
        }
      } else if (screw.state === 'unscrewing') {
        screw.animTime += dt;
        const t = Math.min(1, screw.animTime / 0.22);
        const eased = 1 - Math.pow(1 - t, 3);

        Vec3.scaleAndAdd(this._v1, screw.basePos, screw.normal, eased * 0.62);
        screw.node.setPosition(this._v1);
        Quat.fromAxisAngle(this._q1, Vec3.UNIT_Z, eased * Math.PI * 3.5);
        Quat.multiply(this._q1, screw.baseQuat, this._q1);
        screw.node.setRotation(this._q1);

        if (t >= 1) {
          screw.state = 'flying';
          screw.animTime = 0;
          screw.flyStartPos.set(screw.node.position);
          // Fly upward in camera-up direction
          screw.flyTargetLocal.set(0, 3.6, 0);
        }
      } else if (screw.state === 'flying') {
        screw.animTime += dt;
        const t = Math.min(1, screw.animTime / 0.22);
        const eased = t * t * (3 - 2 * t);
        Vec3.lerp(this._v1, screw.flyStartPos, screw.flyTargetLocal, eased);
        screw.node.setPosition(this._v1);
        const sc = Math.max(0.05, 1 - eased * 0.85);
        screw.node.setScale(sc, sc, sc);

        if (t >= 1) {
          screw.state = 'removed';
          screw.node.active = false;
        }
      }
    }

    // 6. Update plates (X-ray translucency, blocked flash/shake, gravity detachment)
    for (const plate of this.plates.values()) {
      if (plate.hiddenAfterFall) continue;

      if (!plate.detached) {
        const targetAlpha = this.xrayActive ? 64 : plate.baseAlpha;
        let r = plate.baseColor.r;
        let g = plate.baseColor.g;
        let b = plate.baseColor.b;
        if (plate.flashTimer > 0) {
          plate.flashTimer = Math.max(0, plate.flashTimer - dt);
          const f = plate.flashTimer / 0.45;
          r = Math.min(255, Math.round(r + (230 - r) * f));
          g = Math.round(g * (1 - 0.55 * f));
          b = Math.round(b * (1 - 0.55 * f));
        }
        plate.material.setProperty('albedo', new Color(r, g, b, targetAlpha));

        if (plate.shakeTimer > 0) {
          plate.shakeTimer = Math.max(0, plate.shakeTimer - dt);
          const amp = (plate.shakeTimer / 0.32) * 0.045;
          const jitter = Math.sin(plate.shakeTimer * 65) * amp;
          Vec3.scaleAndAdd(this._v1, plate.originalPos, plate.outwardNormal, jitter);
          plate.node.setPosition(this._v1);
        } else {
          plate.node.setPosition(plate.originalPos);
        }
      } else {
        plate.fallTime += dt;
        plate.velocity.y -= 16.5 * dt;
        plate.node.getPosition(this._v1);
        Vec3.scaleAndAdd(this._v1, this._v1, plate.velocity, dt);
        plate.node.setPosition(this._v1);

        plate.node.getRotation(this._q1);
        const euler = plate.node.eulerAngles;
        plate.node.setRotationFromEuler(
          euler.x + plate.angularVel.x * dt,
          euler.y + plate.angularVel.y * dt,
          euler.z + plate.angularVel.z * dt,
        );

        if (plate.fallTime > 0.55) {
          const fade = Math.max(0, 1 - (plate.fallTime - 0.55) / 0.45);
          plate.material.setProperty(
            'albedo',
            new Color(plate.baseColor.r, plate.baseColor.g, plate.baseColor.b, Math.round(plate.baseAlpha * fade)),
          );
          if (fade <= 0.02) {
            plate.hiddenAfterFall = true;
            plate.node.active = false;
          }
        }
      }
    }

    // 7. Update sparks
    for (const p of this.sparkPool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.node.active = false;
        continue;
      }
      p.vel.y -= 9.8 * dt;
      Vec3.scaleAndAdd(p.pos, p.pos, p.vel, dt);
      p.node.setWorldPosition(p.pos);
      const s = p.scale * (1 - p.age / p.maxAge);
      p.node.setScale(s, s, s);
    }
  }
}
