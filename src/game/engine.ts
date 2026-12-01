import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DEFAULT_PLAYER_STATS, evaluateNewAchievements } from './achievements';
import { audio } from './audio';
import {
  createContactShadowTexture,
  createCoreChassisGroup,
  createMaterialBank,
  createPedestalRingTexture,
  createPlateGroup,
  createScrewGroup,
  createSharedScrewGeometries,
  type MaterialBank,
  type SharedScrewGeometries,
} from './geometry';
import { getLevelDefinition } from './levels';
import { SCREW_COLORS } from './palette';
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

const STORAGE_KEY = 'screw_master_3d_progress_v1';

interface RuntimePlate {
  id: string;
  layer: number;
  group: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  edgeLine: THREE.LineSegments;
  baseOpacity: number;
  baseColor: THREE.Color;
  originalPos: THREE.Vector3;
  originalRot: THREE.Euler;
  outwardNormal: THREE.Vector3;
  pinnedBy: Set<string>;
  detached: boolean;
  hiddenAfterFall: boolean;
  velocity: THREE.Vector3;
  angularVel: THREE.Vector3;
  fallTime: number;
  flashTimer: number;
  shakeTimer: number;
}

interface RuntimeScrew {
  id: string;
  color: ScrewColorId;
  layer: number;
  plateIds: string[];
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  headMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  normal: THREE.Vector3;
  baseQuat: THREE.Quaternion;
  state: 'attached' | 'unscrewing' | 'flying' | 'removed';
  animTime: number;
  flyStartPos: THREE.Vector3;
  flyTargetWorld: THREE.Vector3;
  blocked: boolean;
  hoverAmount: number;
  hinted: boolean;
  destination: { kind: 'toolbox'; boxUid: number } | { kind: 'spare'; slotIndex: number } | null;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  scale: number;
}

interface UndoRecord {
  screwId: string;
  destination: { kind: 'toolbox'; boxUid: number } | { kind: 'spare'; slotIndex: number };
  detachedPlateIds: string[];
}

// Reusable scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _scale = new THREE.Vector3();
const _spherical = new THREE.Spherical();
const _targetSpherical = new THREE.Spherical();

export function loadSavedProgress(): SavedProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore quota errors
  }
}

export class ScrewMasterEngine {
  private container: HTMLElement;
  private onHudChange: (snapshot: HudSnapshot) => void;
  private onAchievementsUnlocked?: (items: AchievementDefinition[]) => void;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  private matBank: MaterialBank;
  private screwGeos: SharedScrewGeometries;
  private modelRoot = new THREE.Group();
  private pedestalGroup = new THREE.Group();

  // Particle instanced pool
  private sparkPool: SparkParticle[] = [];
  private sparkInstanced: THREE.InstancedMesh;
  private readonly MAX_SPARKS = 140;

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

  // Camera smooth glide state (cancelled on user drag)
  private cameraGlideActive = false;
  private cameraGlideTargetPos = new THREE.Vector3();
  private cameraBaseDistance = 7.2;

  // Interaction state
  private pointerDownPos = { x: 0, y: 0 };
  private isPointerDown = false;
  private hoveredScrewId: string | null = null;
  private lastHoverRaycastTime = 0;

  // Timers & loop handles
  private frameId = 0;
  private lastFrameTime = performance.now();
  private disposed = false;
  private pendingTimeouts = new Set<number>();
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    onHudChange: (snapshot: HudSnapshot) => void,
    onAchievementsUnlocked?: (items: AchievementDefinition[]) => void,
  ) {
    this.container = container;
    this.onHudChange = onHudChange;
    this.onAchievementsUnlocked = onAchievementsUnlocked;
    this.progress = loadSavedProgress();
    audio.setMuted(this.progress.muted);

    // 1. Software WebGL probe (per threejs skill)
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 3. Scene & studio atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#E6EDF5');
    this.scene.fog = new THREE.Fog('#E6EDF5', 14, 30);

    // Mandatory studio environment reflections (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 4. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    this.camera.position.set(4.2, 3.1, 5.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 15.0;
    this.controls.rotateSpeed = 0.85;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => {
      // Cancel any scripted glide immediately so we never fight the user
      this.cameraGlideActive = false;
    });

    // 5. Balanced 3-Point Warm/Cool Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xf0f7ff, 0xcbd5e1, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff6eb, 1.85);
    keyLight.position.set(5.5, 8.5, 6.2);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fillLight.position.set(-6, 2.5, -4);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.8);
    rimLight.position.set(-2, 5.5, -7);
    this.scene.add(rimLight);

    // 6. Materials, shared geometries, pedestal & particles
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.matBank = createMaterialBank(maxAniso);
    this.screwGeos = createSharedScrewGeometries();
    this.scene.add(this.modelRoot);

    this.buildStudioPedestal(maxAniso);
    this.scene.add(this.pedestalGroup);

    // Pooled instanced spark particles
    const sparkGeo = new THREE.OctahedronGeometry(0.065, 0);
    const sparkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.5,
      emissive: 0x222222,
    });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, this.MAX_SPARKS);
    this.sparkInstanced.frustumCulled = false;
    this.sparkInstanced.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(this.MAX_SPARKS * 3),
      3,
    );
    for (let i = 0; i < this.MAX_SPARKS; i++) {
      this.sparkPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        age: 0,
        maxAge: 0.5,
        scale: 1,
      });
      _mat4.makeScale(0, 0, 0);
      this.sparkInstanced.setMatrixAt(i, _mat4);
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    this.scene.add(this.sparkInstanced);

    // 7. Load initial showcase level & bind events
    this.loadLevel(this.progress.currentLevel, 'title');

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 8. Start paced render loop
    this.lastFrameTime = performance.now();
    this.scheduleNextTick();
  }

  private buildStudioPedestal(maxAniso: number) {
    // Soft radial contact shadow plane
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.02;
    this.pedestalGroup.add(shadowMesh);

    // Subtle precision workbench turntable dial
    const ringTex = createPedestalRingTexture(maxAniso);
    const ringGeo = new THREE.PlaneGeometry(5.8, 5.8);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      map: ringTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.04;
    this.pedestalGroup.add(ringMesh);

    // Wide subtle studio sweep floor to receive directional shadow
    const floorGeo = new THREE.CircleGeometry(14, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      roughness: 0.92,
      metalness: 0.0,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    this.pedestalGroup.add(floorMesh);

    this.pedestalGroup.position.y = -2.35;
  }

  private bindEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onContextRestored = () => {
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
  };

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private scheduleTimeout(cb: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.pendingTimeouts.delete(id);
      if (!this.disposed) cb();
    }, ms);
    this.pendingTimeouts.add(id);
  }

  private clearPendingTimeouts() {
    this.pendingTimeouts.forEach((id) => window.clearTimeout(id));
    this.pendingTimeouts.clear();
  }

  /** Load a level and reset all puzzle runtime state */
  public loadLevel(levelId: number, targetPhase: GamePhase = 'playing') {
    this.clearPendingTimeouts();
    this.clearCurrentModel();

    const def = getLevelDefinition(levelId);
    this.currentLevelDef = def;
    this.phase = targetPhase;
    this.progress.currentLevel = levelId;
    saveProgress(this.progress);

    // Reset state
    this.plates.clear();
    this.screws.clear();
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
    this.hoveredScrewId = null;
    this.toast = null;

    // Pull initial 2 toolboxes
    for (let i = 0; i < this.maxToolboxes; i++) {
      this.spawnNextToolbox();
    }

    // Build 3D core chassis
    const coreGroup = createCoreChassisGroup(def.coreParts, this.matBank);
    this.modelRoot.add(coreGroup);

    // Build 3D beveled plates
    for (const pSpec of def.plates) {
      const built = createPlateGroup(pSpec, this.matBank, this.isSoftwareGl);
      this.modelRoot.add(built.group);

      const rotEuler = new THREE.Euler(pSpec.rotation.x, pSpec.rotation.y, pSpec.rotation.z, 'XYZ');
      const outward = new THREE.Vector3(0, 0, 1).applyEuler(rotEuler).normalize();

      this.plates.set(pSpec.id, {
        id: pSpec.id,
        layer: pSpec.layer,
        group: built.group,
        mesh: built.mesh,
        material: built.material,
        edgeLine: built.edgeLine,
        baseOpacity: built.baseOpacity,
        baseColor: built.material.color.clone(),
        originalPos: built.group.position.clone(),
        originalRot: built.group.rotation.clone(),
        outwardNormal: outward,
        pinnedBy: new Set(),
        detached: false,
        hiddenAfterFall: false,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        fallTime: 0,
        flashTimer: 0,
        shakeTimer: 0,
      });
    }

    // Build 3D composite screws
    for (const sSpec of def.screws) {
      const built = createScrewGroup(sSpec.id, sSpec.color, this.screwGeos, this.matBank);
      const basePos = new THREE.Vector3(sSpec.position.x, sSpec.position.y, sSpec.position.z);
      const normal = new THREE.Vector3(sSpec.normal.x, sSpec.normal.y, sSpec.normal.z).normalize();
      const baseQuat = new THREE.Quaternion().setFromUnitVectors(_zAxis, normal);

      built.group.position.copy(basePos);
      built.group.quaternion.copy(baseQuat);
      this.modelRoot.add(built.group);

      for (const pid of sSpec.plateIds) {
        this.plates.get(pid)?.pinnedBy.add(sSpec.id);
      }

      this.screws.set(sSpec.id, {
        id: sSpec.id,
        color: sSpec.color,
        layer: sSpec.layer,
        plateIds: [...sSpec.plateIds],
        group: built.group,
        hitMesh: built.hitMesh,
        beaconMesh: built.beaconMesh,
        headMesh: built.headMesh,
        basePos,
        normal,
        baseQuat,
        state: 'attached',
        animTime: 0,
        flyStartPos: new THREE.Vector3(),
        flyTargetWorld: new THREE.Vector3(),
        blocked: false,
        hoverAmount: 0,
        hinted: false,
        destination: null,
      });
    }

    // Position pedestal just beneath model bounding box
    this.modelRoot.rotation.set(0, 0, 0);
    this.modelRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.modelRoot);
    this.pedestalGroup.position.y = Math.min(-2.1, box.min.y - 0.65);

    // Compute initial screw occlusion
    this.recomputeOcclusion();

    // Frame camera nicely
    this.cameraBaseDistance = def.cameraDistance;
    this.resetCameraView(targetPhase === 'title');

    this.emitHud();
  }

  private clearCurrentModel() {
    this.modelRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Avoid disposing shared screw geometries or shared material bank items
        const isSharedGeo =
          obj.geometry === this.screwGeos.headGeo ||
          obj.geometry === this.screwGeos.washerGeo ||
          obj.geometry === this.screwGeos.shankGeo ||
          obj.geometry === this.screwGeos.slotBarGeo ||
          obj.geometry === this.screwGeos.hitProxyGeo ||
          obj.geometry === this.screwGeos.beaconRingGeo;
        if (!isSharedGeo) {
          obj.geometry.dispose();
        }
        const mat = obj.material;
        const isSharedMat =
          mat === this.matBank.screwShankMat ||
          mat === this.matBank.screwSlotMat ||
          Object.values(this.matBank.screwWasherMats).includes(mat as THREE.MeshStandardMaterial);
        if (!isSharedMat) {
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      } else if (obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.modelRoot.clear();
  }

  public startGame(levelId?: number) {
    if (levelId !== undefined && levelId !== this.currentLevelDef.id) {
      this.loadLevel(levelId, 'playing');
    } else if (this.phase === 'title') {
      this.phase = 'playing';
      // Gently reset showcase rotation to crisp isometric angle
      this.modelRoot.rotation.y = 0;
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
    const d = this.cameraBaseDistance;
    // Slight vertical offset so the model sits harmoniously in the unobstructed center below the top toolboxes
    const targetPos = new THREE.Vector3(d * 0.56, d * 0.42, d * 0.72);
    this.controls.target.set(0, 0.12, 0);
    if (immediate) {
      this.camera.position.copy(targetPos);
      this.controls.update();
      this.cameraGlideActive = false;
    } else {
      this.cameraGlideTargetPos.copy(targetPos);
      this.cameraGlideActive = true;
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

  /** Recompute which attached screws are physically occluded by an outer attached plate */
  private recomputeOcclusion() {
    this.modelRoot.updateMatrixWorld(true);
    const attachedPlateMeshes: THREE.Object3D[] = [];
    for (const p of this.plates.values()) {
      if (!p.detached) attachedPlateMeshes.push(p.mesh);
    }

    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const tangentA = new THREE.Vector3();
    const tangentB = new THREE.Vector3();
    const probeOrigin = new THREE.Vector3();

    for (const screw of this.screws.values()) {
      if (screw.state !== 'attached') {
        screw.blocked = false;
        continue;
      }

      // World-space screw head position and outward normal
      screw.group.getWorldPosition(origin);
      dir.copy(screw.normal).transformDirection(this.modelRoot.matrixWorld).normalize();

      // Build perpendicular basis for 4-point perimeter check around screw head
      const refAxis = Math.abs(dir.y) < 0.9 ? _up : new THREE.Vector3(1, 0, 0);
      tangentA.crossVectors(dir, refAxis).normalize();
      tangentB.crossVectors(dir, tangentA).normalize();

      const offsets = [
        [0, 0],
        [0.08, 0],
        [-0.08, 0],
        [0, 0.08],
        [0, -0.08],
      ];

      let isBlocked = false;
      for (const [ox, oy] of offsets) {
        probeOrigin
          .copy(origin)
          .addScaledVector(dir, 0.09)
          .addScaledVector(tangentA, ox)
          .addScaledVector(tangentB, oy);
        this.raycaster.set(probeOrigin, dir);
        this.raycaster.near = 0;
        this.raycaster.far = 2.4;

        const hits = this.raycaster.intersectObjects(attachedPlateMeshes, false);
        for (const h of hits) {
          const hitPlateId = h.object.userData?.plateId as string | undefined;
          if (hitPlateId && !screw.plateIds.includes(hitPlateId)) {
            isBlocked = true;
            break;
          }
        }
        if (isBlocked) break;
      }

      screw.blocked = isBlocked;
      const headMat = screw.headMesh.material as THREE.MeshPhysicalMaterial;
      headMat.roughness = isBlocked ? 0.52 : 0.22;
      headMat.clearcoat = isBlocked ? 0.25 : 0.9;
    }
  }

  /** Find the blocking plate for a given screw (used for visual flash feedback) */
  private findBlockingPlate(screw: RuntimeScrew): RuntimePlate | null {
    this.modelRoot.updateMatrixWorld(true);
    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3();
    screw.group.getWorldPosition(origin);
    dir.copy(screw.normal).transformDirection(this.modelRoot.matrixWorld).normalize();
    origin.addScaledVector(dir, 0.09);

    const attachedMeshes: THREE.Object3D[] = [];
    for (const p of this.plates.values()) {
      if (!p.detached && !screw.plateIds.includes(p.id)) attachedMeshes.push(p.mesh);
    }

    this.raycaster.set(origin, dir);
    this.raycaster.near = 0;
    this.raycaster.far = 2.4;
    const hits = this.raycaster.intersectObjects(attachedMeshes, false);
    if (hits.length > 0) {
      const pid = hits[0].object.userData?.plateId as string | undefined;
      if (pid) return this.plates.get(pid) ?? null;
    }
    return null;
  }

  private updatePointerNdc(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickScrewAtPointer(): { screw: RuntimeScrew | null; blockingPlate: RuntimePlate | null } {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    this.raycaster.near = 0.1;
    this.raycaster.far = 40;

    const hitTargets: THREE.Object3D[] = [];
    for (const s of this.screws.values()) {
      if (s.state === 'attached') hitTargets.push(s.hitMesh);
    }
    for (const p of this.plates.values()) {
      if (!p.detached) hitTargets.push(p.mesh);
    }

    const hits = this.raycaster.intersectObjects(hitTargets, false);
    if (hits.length === 0) return { screw: null, blockingPlate: null };

    // Walk intersections from front to back
    const firstHit = hits[0];
    if (firstHit.object.userData?.screwId) {
      const screw = this.screws.get(firstHit.object.userData.screwId) ?? null;
      return { screw, blockingPlate: null };
    }

    // If first hit is a plate, check if a screw sits right next to it (within 0.25u) or behind it
    const firstPlateId = firstHit.object.userData?.plateId as string | undefined;
    for (let i = 1; i < Math.min(hits.length, 4); i++) {
      const h = hits[i];
      if (h.object.userData?.screwId) {
        const screw = this.screws.get(h.object.userData.screwId);
        if (!screw) continue;
        // If screw belongs to that very plate (user tapped slightly off-center onto plate rim)
        if (firstPlateId && screw.plateIds.includes(firstPlateId) && h.distance - firstHit.distance < 0.28) {
          return { screw, blockingPlate: null };
        }
        // Otherwise user clicked an inner screw seen through translucent outer plate -> report blocked!
        if (screw.blocked && firstPlateId) {
          return { screw, blockingPlate: this.plates.get(firstPlateId) ?? null };
        }
      }
    }

    return { screw: null, blockingPlate: null };
  }

  private onPointerDown = (e: PointerEvent) => {
    this.isPointerDown = true;
    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.phase !== 'playing') {
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }
    if (this.isPointerDown) {
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }

    const now = performance.now();
    if (now - this.lastHoverRaycastTime < 36) return;
    this.lastHoverRaycastTime = now;

    this.updatePointerNdc(e);
    const { screw } = this.pickScrewAtPointer();
    if (screw && !screw.blocked) {
      this.hoveredScrewId = screw.id;
      this.renderer.domElement.style.cursor = 'pointer';
    } else if (screw && screw.blocked) {
      this.hoveredScrewId = null;
      this.renderer.domElement.style.cursor = 'not-allowed';
    } else {
      this.hoveredScrewId = null;
      this.renderer.domElement.style.cursor = 'grab';
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    if (this.phase !== 'playing') return;

    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (Math.hypot(dx, dy) > 7) return; // User was orbiting camera

    this.updatePointerNdc(e);
    const { screw, blockingPlate } = this.pickScrewAtPointer();
    if (!screw) return;

    this.handleScrewClick(screw, blockingPlate);
  };

  private handleScrewClick(screw: RuntimeScrew, explicitBlocker: RuntimePlate | null) {
    if (screw.state !== 'attached') return;

    // 1. Check occlusion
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

    // 2. Determine destination (active matching toolbox vs empty spare hole)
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
        // All spare holes are full and this screw does not match an active toolbox!
        audio.playBlocked();
        if (!this.hasAnyValidMove()) {
          this.triggerDefeat();
        } else {
          this.showToast('暂存孔位已满！请选择与上方工具盒同色的螺丝', 'warn');
        }
        return;
      }
    }

    // Clear hint highlight once player acts
    for (const s of this.screws.values()) s.hinted = false;

    // Reserve slot immediately to avoid race conditions on rapid clicking
    if (destination.kind === 'toolbox') {
      const box = this.toolboxes.find((b) => b.uid === destination.boxUid)!;
      box.filled += 1;
      this.collectedScrews += 1;
      this.score += 35;
    } else {
      this.spareSlots[destination.slotIndex] = { color: screw.color, justPlaced: true };
    }

    // Remove screw from its plates & check detachments
    const detachedNow: string[] = [];
    for (const pid of screw.plateIds) {
      const plate = this.plates.get(pid);
      if (!plate) continue;
      plate.pinnedBy.delete(screw.id);
      if (plate.pinnedBy.size === 0 && !plate.detached) {
        detachedNow.push(pid);
      }
    }

    this.undoStack.push({
      screwId: screw.id,
      destination,
      detachedPlateIds: detachedNow,
    });
    if (this.undoStack.length > 15) this.undoStack.shift();

    // Begin 3D unscrewing animation
    screw.state = 'unscrewing';
    screw.animTime = 0;
    screw.destination = destination;
    screw.hinted = false;
    this.hoveredScrewId = null;

    audio.playUnscrew();

    // Update persistent cumulative screw count & evaluate screw-count achievements immediately
    this.progress.stats.totalScrewsRemoved += 1;
    saveProgress(this.progress);
    this.checkAchievements();

    // Spawn metallic spark burst at screw hole
    const worldPos = new THREE.Vector3();
    screw.group.getWorldPosition(worldPos);
    this.spawnSparks(worldPos, SCREW_COLORS[screw.color].threeHex, 8, 2.4);

    // Schedule plate detachment right as screw clears the plate
    if (detachedNow.length > 0) {
      this.scheduleTimeout(() => {
        for (const pid of detachedNow) {
          this.detachPlate(pid);
        }
        this.recomputeOcclusion();
        this.emitHud();
      }, 170);
    }

    // Schedule arrival sound & toolbox completion check
    this.scheduleTimeout(() => {
      if (destination.kind === 'toolbox') {
        const box = this.toolboxes.find((b) => b.uid === destination.boxUid);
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
          this.scheduleTimeout(() => {
            if (this.phase === 'playing' && !this.hasAnyValidMove()) {
              this.triggerDefeat();
            }
          }, 360);
        }
      }
      this.emitHud();
    }, 240);

    this.emitHud();
  }

  private detachPlate(plateId: string) {
    const plate = this.plates.get(plateId);
    if (!plate || plate.detached) return;
    plate.detached = true;
    plate.fallTime = 0;
    this.detachedPlates += 1;
    this.score += 60;

    // Pop outward along plate normal + upward hop + gentle tumble
    plate.velocity
      .copy(plate.outwardNormal)
      .multiplyScalar(2.4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.8, (Math.random() - 0.5) * 0.8));
    plate.angularVel.set(
      (Math.random() - 0.5) * 4.5,
      (Math.random() - 0.5) * 4.5,
      (Math.random() - 0.5) * 4.5,
    );

    audio.playPlateDetach();
    const wp = new THREE.Vector3();
    plate.group.getWorldPosition(wp);
    this.spawnSparks(wp, plate.baseColor.getHex(), 12, 3.2);
  }

  private completeToolbox(box: ToolboxState) {
    box.completing = true;
    this.combo += 1;
    this.score += 150 + Math.min(this.combo, 8) * 35;
    // Clear undo stack once a box finishes & cycles out to preserve clean state
    this.undoStack = [];
    audio.playBoxComplete(this.combo);
    this.spawnSparks(new THREE.Vector3(0, 1.8, 0), SCREW_COLORS[box.color].threeHex, 18, 4.4);
    this.emitHud();

    this.scheduleTimeout(() => {
      const idx = this.toolboxes.findIndex((b) => b.uid === box.uid);
      if (idx !== -1) {
        this.toolboxes.splice(idx, 1);
      }
      // Refill up to maxToolboxes from queue
      while (this.toolboxes.length < this.maxToolboxes && this.toolboxQueue.length > 0) {
        this.spawnNextToolbox();
      }
      this.emitHud();

      // Trigger cascade auto-transfer from spare holes!
      this.scheduleTimeout(() => {
        this.cascadeTransferSpareHoles();
      }, 120);

      // Check victory
      this.checkVictory();
    }, 340);
  }

  private spawnNextToolbox() {
    while (this.toolboxQueue.length > 0 && this.toolboxes.length < this.maxToolboxes) {
      const nextColor = this.toolboxQueue.shift()!;
      const preFilled = Math.min(3, this.preFilledQueueCounts[nextColor]);
      this.preFilledQueueCounts[nextColor] -= preFilled;

      if (preFilled >= 3) {
        // Already completely filled by magnet booster! Score & skip to next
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

  /** Automatically move matching screws from spare holes into newly available active toolboxes */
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
        // Stagger next spare transfer for satisfying cascade feel
        this.scheduleTimeout(() => this.cascadeTransferSpareHoles(), 110);
        return;
      }
    }

    // Check victory or deadlock after all transfers settle
    if (!this.checkVictory() && !this.hasAnyValidMove()) {
      this.triggerDefeat();
    }
  }

  private hasAnyValidMove(): boolean {
    const hasEmptyHole = this.spareSlots.some((s) => s.color === null);
    if (hasEmptyHole) return true;

    const activeColors = new Set(
      this.toolboxes.filter((b) => !b.completing && b.filled < 3).map((b) => b.color),
    );
    for (const s of this.screws.values()) {
      if (s.state === 'attached' && !s.blocked && activeColors.has(s.color)) {
        return true;
      }
    }
    // Also check if any screw is still mid-animation (could finish a box or free a plate)
    for (const s of this.screws.values()) {
      if (s.state === 'unscrewing' || s.state === 'flying') return true;
    }
    if (this.toolboxes.some((b) => b.completing)) return true;

    return false;
  }

  private checkVictory(): boolean {
    const remainingAttached = Array.from(this.screws.values()).some(
      (s) => s.state !== 'removed',
    );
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
      // Star rating: 3 stars (0-1 boosters), 2 stars (2-3 boosters), 1 star (4+)
      this.starsEarned =
        this.boostersUsedThisLevel <= 1 ? 3 : this.boostersUsedThisLevel <= 3 ? 2 : 1;
      const timeBonus = Math.max(0, 300 - this.elapsedSeconds * 2);
      this.score += timeBonus;

      // Persist best score & unlock next level
      const lvl = this.currentLevelDef.id;
      const prevBest = this.progress.bestScores[lvl];
      if (!prevBest || this.score > prevBest.score || this.starsEarned > prevBest.stars) {
        this.progress.bestScores[lvl] = {
          score: Math.max(this.score, prevBest?.score ?? 0),
          stars: Math.max(this.starsEarned, prevBest?.stars ?? 0),
        };
      }
      this.progress.highestUnlocked = Math.max(this.progress.highestUnlocked, lvl + 1);

      // Update speed & consecutive win-streak statistics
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
      // Multi-color celebratory confetti burst
      const colors = Object.values(SCREW_COLORS).map((c) => c.threeHex);
      colors.forEach((hex, idx) => {
        this.scheduleTimeout(() => {
          this.spawnSparks(
            new THREE.Vector3((Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2),
            hex,
            16,
            5.2,
          );
        }, idx * 80);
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
      this.progress.unlockedAchievements[def.id] = {
        id: def.id,
        unlockedAt: now,
      };
    }
    saveProgress(this.progress);
    audio.playAchievement();
    this.onAchievementsUnlocked?.(newlyUnlocked);
  }

  private triggerDefeat() {
    if (this.phase !== 'playing') return;
    this.phase = 'defeat';
    this.progress.stats.currentWinStreak = 0;
    saveProgress(this.progress);
    audio.playDefeat();
    this.emitHud();
  }

  /** Undo the last screw action if its toolbox hasn't completed */
  public undoLastMove() {
    if (this.phase !== 'playing' || this.undoStack.length === 0) return;
    const last = this.undoStack.pop()!;
    const screw = this.screws.get(last.screwId);
    if (!screw) return;

    // Reverse destination accounting
    if (last.destination.kind === 'toolbox') {
      const targetBoxUid = last.destination.boxUid;
      const box = this.toolboxes.find((b) => b.uid === targetBoxUid && !b.completing);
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

    // Re-attach screw
    screw.state = 'attached';
    screw.animTime = 0;
    screw.destination = null;
    screw.group.visible = true;
    screw.group.position.copy(screw.basePos);
    screw.group.quaternion.copy(screw.baseQuat);
    screw.group.scale.setScalar(1);

    // Re-attach any plates that detached on that move
    for (const pid of screw.plateIds) {
      const plate = this.plates.get(pid);
      if (!plate) continue;
      plate.pinnedBy.add(screw.id);
      if (last.detachedPlateIds.includes(pid) && plate.detached) {
        plate.detached = false;
        plate.hiddenAfterFall = false;
        plate.group.visible = true;
        plate.group.position.copy(plate.originalPos);
        plate.group.rotation.copy(plate.originalRot);
        plate.material.opacity = plate.baseOpacity;
        this.detachedPlates = Math.max(0, this.detachedPlates - 1);
        this.score = Math.max(0, this.score - 60);
      }
    }

    this.progress.stats.totalScrewsRemoved = Math.max(
      0,
      this.progress.stats.totalScrewsRemoved - 1,
    );
    saveProgress(this.progress);

    this.recomputeOcclusion();
    audio.playSparePark();
    this.showToast('已撤销上一步', 'neutral');
    this.emitHud();
  }

  /** Activate one of the 4 workshop boosters */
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

      // Credit every cleared spare screw directly to active or queued toolboxes (keeps exact multiples of 3!)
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
          if (activeMatch.filled >= 3) {
            this.completeToolbox(activeMatch);
          }
        } else {
          this.preFilledQueueCounts[c] += 1;
          // If 3 screws of this color were magnet-cleared ahead of time, consume 1 queued box of that color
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
      this.spawnSparks(new THREE.Vector3(0, 1.2, 0), 0x38bdf8, 18, 4.0);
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
      this.scheduleTimeout(() => this.cascadeTransferSpareHoles(), 140);
      return;
    }

    if (id === 'hint') {
      // Find optimal accessible screw matching active toolbox, or any accessible outer screw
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
      for (const s of this.screws.values()) s.hinted = false;
      target.hinted = true;
      this.xrayActive = true;
      this.xrayTimer = 5.0;

      // Smoothly glide camera to face the hinted screw
      const worldNormal = target.normal
        .clone()
        .transformDirection(this.modelRoot.matrixWorld)
        .normalize();
      const dist = Math.max(5.2, this.camera.position.length());
      this.cameraGlideTargetPos
        .copy(worldNormal)
        .multiplyScalar(dist)
        .add(new THREE.Vector3(0, 0.45, 0));
      this.cameraGlideActive = true;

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

  private spawnSparks(origin: THREE.Vector3, colorHex: number, count: number, speed: number) {
    let spawned = 0;
    for (let i = 0; i < this.MAX_SPARKS && spawned < count; i++) {
      const p = this.sparkPool[i];
      if (!p.active) {
        p.active = true;
        p.pos.copy(origin);
        p.vel.set(
          (Math.random() - 0.5) * 2,
          Math.random() * 1.4 + 0.3,
          (Math.random() - 0.5) * 2,
        )
          .normalize()
          .multiplyScalar(speed * (0.55 + Math.random() * 0.7));
        p.color.setHex(colorHex);
        p.age = 0;
        p.maxAge = 0.36 + Math.random() * 0.28;
        p.scale = 0.7 + Math.random() * 0.8;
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

  /** Paced frame scheduler (Software WebGL uses fenceSync afterDraw) */
  private scheduleNextTick() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = window.requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick() {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    this.updateSimulation(dt, now * 0.001);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this.scheduleNextTick();
  }

  private updateSimulation(dt: number, elapsed: number) {
    // 1. Title screen gentle turntable showcase rotation
    if (this.phase === 'title') {
      this.modelRoot.rotation.y += dt * 0.28;
    }

    // 2. Active play clock
    if (this.phase === 'playing') {
      this.secondAccumulator += dt;
      if (this.secondAccumulator >= 1) {
        this.secondAccumulator -= 1;
        this.elapsedSeconds += 1;
        this.emitHud();
      }
    }

    // 3. Toast & X-Ray auto-expiry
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

    // 4. Smooth camera glide via damped spherical interpolation
    if (this.cameraGlideActive) {
      _spherical.setFromVector3(_v1.copy(this.camera.position).sub(this.controls.target));
      _targetSpherical.setFromVector3(
        _v2.copy(this.cameraGlideTargetPos).sub(this.controls.target),
      );

      // Shortest angular delta for theta
      let dTheta = _targetSpherical.theta - _spherical.theta;
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;

      const alpha = 1 - Math.exp(-7.5 * dt);
      _spherical.theta += dTheta * alpha;
      _spherical.phi += (_targetSpherical.phi - _spherical.phi) * alpha;
      _spherical.radius += (_targetSpherical.radius - _spherical.radius) * alpha;

      this.camera.position.setFromSpherical(_spherical).add(this.controls.target);

      if (this.camera.position.distanceTo(this.cameraGlideTargetPos) < 0.05) {
        this.cameraGlideActive = false;
      }
    }

    // 5. Update screws (hover lift, hint beacon, unscrewing spin & flight)
    for (const screw of this.screws.values()) {
      if (screw.state === 'removed') continue;

      if (screw.state === 'attached') {
        const targetHover = this.hoveredScrewId === screw.id && !screw.blocked ? 1 : 0;
        screw.hoverAmount = THREE.MathUtils.damp(screw.hoverAmount, targetHover, 14, dt);

        // Gentle proud elevation on hover
        _v1.copy(screw.basePos).addScaledVector(screw.normal, screw.hoverAmount * 0.09);
        screw.group.position.copy(_v1);
        const s = 1 + screw.hoverAmount * 0.11;
        screw.group.scale.setScalar(s);

        // Beacon ring for hovered or hinted screw
        const beaconMat = screw.beaconMesh.material as THREE.MeshBasicMaterial;
        if (screw.hinted) {
          const pulse = 0.55 + Math.sin(elapsed * 7) * 0.35;
          beaconMat.color.setHex(0xfacc15);
          beaconMat.opacity = pulse;
          screw.beaconMesh.scale.setScalar(1.0 + Math.sin(elapsed * 7) * 0.14);
        } else if (screw.hoverAmount > 0.02) {
          beaconMat.color.setHex(0xffffff);
          beaconMat.opacity = screw.hoverAmount * 0.85;
          screw.beaconMesh.scale.setScalar(1.04);
        } else {
          beaconMat.opacity = 0;
        }
      } else if (screw.state === 'unscrewing') {
        screw.animTime += dt;
        const duration = 0.22;
        const t = Math.min(1, screw.animTime / duration);
        const eased = 1 - Math.pow(1 - t, 3);

        // Back out along normal while spinning rapidly
        _v1.copy(screw.basePos).addScaledVector(screw.normal, eased * 0.62);
        screw.group.position.copy(_v1);
        _quat.setFromAxisAngle(_zAxis, eased * Math.PI * 3.5);
        screw.group.quaternion.copy(screw.baseQuat).multiply(_quat);

        const beaconMat = screw.beaconMesh.material as THREE.MeshBasicMaterial;
        beaconMat.opacity = 0;

        if (t >= 1) {
          screw.state = 'flying';
          screw.animTime = 0;
          screw.flyStartPos.copy(screw.group.position);
          // Fly upward toward camera-top-center where the toolboxes sit
          _v2.set(0, 0.86, 0.35).unproject(this.camera);
          this.modelRoot.worldToLocal(_v2);
          screw.flyTargetWorld.copy(_v2);
        }
      } else if (screw.state === 'flying') {
        screw.animTime += dt;
        const duration = 0.22;
        const t = Math.min(1, screw.animTime / duration);
        const eased = t * t * (3 - 2 * t);

        screw.group.position.lerpVectors(screw.flyStartPos, screw.flyTargetWorld, eased);
        screw.group.scale.setScalar(Math.max(0.05, 1 - eased * 0.85));
        screw.group.rotateZ(dt * 12);

        if (t >= 1) {
          screw.state = 'removed';
          screw.group.visible = false;
        }
      }
    }

    // 6. Update plates (X-ray translucency, blocked flash/wobble, detachment gravity physics)
    for (const plate of this.plates.values()) {
      if (plate.hiddenAfterFall) continue;

      if (!plate.detached) {
        // X-ray transparency target
        const targetOpacity = this.xrayActive ? 0.24 : plate.baseOpacity;
        plate.material.transparent = this.xrayActive || plate.baseOpacity < 0.99;
        plate.material.opacity = THREE.MathUtils.damp(plate.material.opacity, targetOpacity, 10, dt);

        // Blocked flash red tint & micro-wobble
        if (plate.flashTimer > 0) {
          plate.flashTimer = Math.max(0, plate.flashTimer - dt);
          const f = plate.flashTimer / 0.45;
          plate.material.emissive.setRGB(0.65 * f, 0.12 * f, 0.12 * f);
        } else {
          plate.material.emissive.setRGB(0, 0, 0);
        }

        if (plate.shakeTimer > 0) {
          plate.shakeTimer = Math.max(0, plate.shakeTimer - dt);
          const amp = (plate.shakeTimer / 0.32) * 0.045;
          const jitter = Math.sin(plate.shakeTimer * 65) * amp;
          plate.group.position.copy(plate.originalPos).addScaledVector(plate.outwardNormal, jitter);
        } else {
          plate.group.position.copy(plate.originalPos);
        }
      } else {
        // Freefall physics
        plate.fallTime += dt;
        plate.velocity.y -= 16.5 * dt;
        plate.group.position.addScaledVector(plate.velocity, dt);
        plate.group.rotation.x += plate.angularVel.x * dt;
        plate.group.rotation.y += plate.angularVel.y * dt;
        plate.group.rotation.z += plate.angularVel.z * dt;

        if (plate.fallTime > 0.55) {
          const fade = Math.max(0, 1 - (plate.fallTime - 0.55) / 0.45);
          plate.material.transparent = true;
          plate.material.opacity = plate.baseOpacity * fade;
          (plate.edgeLine.material as THREE.LineBasicMaterial).opacity = 0.3 * fade;
          if (fade <= 0.01) {
            plate.hiddenAfterFall = true;
            plate.group.visible = false;
          }
        }
      }
    }

    // 7. Update pooled spark particles
    let anySparkUpdated = false;
    for (let i = 0; i < this.MAX_SPARKS; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      anySparkUpdated = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.sparkInstanced.setMatrixAt(i, _mat4);
        continue;
      }

      p.vel.y -= 9.8 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const life = 1 - p.age / p.maxAge;
      _scale.setScalar(p.scale * life);
      _quat.setFromEuler(new THREE.Euler(p.age * 8, p.age * 6, 0));
      _mat4.compose(p.pos, _quat, _scale);
      this.sparkInstanced.setMatrixAt(i, _mat4);
      this.sparkInstanced.setColorAt(i, p.color);
    }

    if (anySparkUpdated) {
      this.sparkInstanced.instanceMatrix.needsUpdate = true;
      if (this.sparkInstanced.instanceColor) {
        this.sparkInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.clearPendingTimeouts();
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.clearCurrentModel();
    this.controls.dispose();
    this.screwGeos.dispose();
    this.matBank.dispose();
    this.sparkInstanced.geometry.dispose();
    (this.sparkInstanced.material as THREE.Material).dispose();
    if (this.scene.environment) this.scene.environment.dispose();
    this.renderer.dispose();

    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
