import * as THREE from 'three';
import { SCREW_COLOR_LIST, STUDIO_PLATE_COLORS } from './palette';
import type {
  CorePartSpec,
  LevelDefinition,
  PlateMaterialKind,
  PlateShapeKind,
  PlateSpec,
  ScrewColorId,
  ScrewSpec,
  Vec3Tuple,
} from './types';

interface RawPlateDraft {
  id: string;
  shape: PlateShapeKind;
  width: number;
  height: number;
  thickness: number;
  cornerRadius?: number;
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  color: string;
  material: PlateMaterialKind;
  layer: number;
  holes: Array<{ x: number; y: number }>;
}

/** Deterministic PRNG (Mulberry32) so every level layout & color distribution is consistent */
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Given plate drafts, computes exact world-space screw placements at every hole,
 * assigns colors in exact multiples of 3, and builds a layer-aware solvable toolbox queue.
 */
function finalizeLevel(
  id: number,
  name: string,
  subtitle: string,
  difficulty: LevelDefinition['difficulty'],
  cameraDistance: number,
  coreParts: CorePartSpec[],
  plateDrafts: RawPlateDraft[],
  colorPalette: ScrewColorId[],
  seed: number,
): LevelDefinition {
  const rng = createRng(seed);
  const plates: PlateSpec[] = plateDrafts.map((d) => ({ ...d }));

  // Collect all hole anchors across all plates
  interface HoleAnchor {
    plateId: string;
    layer: number;
    position: Vec3Tuple;
    normal: Vec3Tuple;
  }

  const anchors: HoleAnchor[] = [];
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const localPos = new THREE.Vector3();
  const platePos = new THREE.Vector3();
  const normalVec = new THREE.Vector3();

  for (const plate of plates) {
    euler.set(plate.rotation.x, plate.rotation.y, plate.rotation.z, 'XYZ');
    quat.setFromEuler(euler);
    platePos.set(plate.position.x, plate.position.y, plate.position.z);
    normalVec.set(0, 0, 1).applyQuaternion(quat).normalize();

    for (const hole of plate.holes) {
      // Screw base rests right on the outer (+Z) surface of the plate
      localPos.set(hole.x, hole.y, plate.thickness * 0.5 + 0.015);
      localPos.applyQuaternion(quat).add(platePos);

      anchors.push({
        plateId: plate.id,
        layer: plate.layer,
        position: { x: localPos.x, y: localPos.y, z: localPos.z },
        normal: { x: normalVec.x, y: normalVec.y, z: normalVec.z },
      });
    }
  }

  // Ensure total anchors is divisible by 3 (safety trim if needed)
  const validTotal = Math.floor(anchors.length / 3) * 3;
  const trimmedAnchors = anchors.slice(0, validTotal);

  // Build exact multiple-of-3 color pool
  const numTriplets = validTotal / 3;
  const tripletColors: ScrewColorId[] = [];
  for (let i = 0; i < numTriplets; i++) {
    tripletColors.push(colorPalette[i % colorPalette.length]);
  }
  const colorPool: ScrewColorId[] = [];
  for (const c of tripletColors) {
    colorPool.push(c, c, c);
  }

  // Sort anchors by layer (outer first) with controlled shuffling inside each layer
  // so outer plates contain enough matching colors for early toolboxes
  const byLayer = new Map<number, HoleAnchor[]>();
  for (const a of trimmedAnchors) {
    const list = byLayer.get(a.layer) ?? [];
    list.push(a);
    byLayer.set(a.layer, list);
  }
  const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  const orderedAnchors: HoleAnchor[] = [];
  for (const layer of sortedLayers) {
    orderedAnchors.push(...shuffleWithRng(byLayer.get(layer)!, rng));
  }

  // Shuffle color pool in chunks of 9..12 so early toolboxes match outer-layer screws
  // while still providing rich color-matching puzzle decisions
  const chunkSize = Math.min(12, Math.max(6, Math.floor(validTotal / 2)));
  const orderedColors: ScrewColorId[] = [];
  for (let i = 0; i < colorPool.length; i += chunkSize) {
    orderedColors.push(...shuffleWithRng(colorPool.slice(i, i + chunkSize), rng));
  }

  const screws: ScrewSpec[] = orderedAnchors.map((anchor, idx) => ({
    id: `L${id}-S${idx}`,
    color: orderedColors[idx],
    position: anchor.position,
    normal: anchor.normal,
    plateIds: [anchor.plateId],
    layer: anchor.layer,
  }));

  // Build toolbox queue weighted by outer-layer availability so the player
  // ALWAYS has accessible matching screws right from move 1!
  const remainingCountByColor = new Map<ScrewColorId, number>();
  const outerWeightByColor = new Map<ScrewColorId, number>();
  for (const s of screws) {
    remainingCountByColor.set(s.color, (remainingCountByColor.get(s.color) ?? 0) + 1);
    const weight = s.layer === 0 ? 3 : s.layer === 1 ? 1.2 : 0.4;
    outerWeightByColor.set(s.color, (outerWeightByColor.get(s.color) ?? 0) + weight);
  }

  const toolboxQueue: ScrewColorId[] = [];
  const totalBoxes = validTotal / 3;
  // Track how many times each color has been queued
  const boxesRemainingByColor = new Map<ScrewColorId, number>();
  for (const [c, cnt] of remainingCountByColor.entries()) {
    boxesRemainingByColor.set(c, cnt / 3);
  }

  for (let b = 0; b < totalBoxes; b++) {
    const candidates = Array.from(boxesRemainingByColor.entries()).filter(([, left]) => left > 0);
    // Prefer colors with strong outer-layer presence early, and avoid 2 identical boxes right in a row if possible
    const lastColor = toolboxQueue[toolboxQueue.length - 1];
    candidates.sort((a, bPair) => {
      const scoreA =
        (outerWeightByColor.get(a[0]) ?? 0) * (b < totalBoxes * 0.5 ? 1.5 : 0.6) +
        a[1] * 2 +
        (a[0] === lastColor ? -4 : 0) +
        rng() * 1.4;
      const scoreB =
        (outerWeightByColor.get(bPair[0]) ?? 0) * (b < totalBoxes * 0.5 ? 1.5 : 0.6) +
        bPair[1] * 2 +
        (bPair[0] === lastColor ? -4 : 0) +
        rng() * 1.4;
      return scoreB - scoreA;
    });

    const chosen = candidates[0][0];
    toolboxQueue.push(chosen);
    boxesRemainingByColor.set(chosen, (boxesRemainingByColor.get(chosen) ?? 1) - 1);
    // Slightly reduce outer weight after queueing a box of this color
    outerWeightByColor.set(chosen, Math.max(0.2, (outerWeightByColor.get(chosen) ?? 1) - 4.5));
  }

  return {
    id,
    name,
    subtitle,
    difficulty,
    cameraDistance,
    coreParts,
    plates,
    screws,
    toolboxQueue,
  };
}

/** LEVEL 1: 棱镜魔方 — 18 screws (3 colors x 6), 6 beveled acrylic face plates around a machined metal core */
function buildLevel1(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'box', position: { x: 0, y: 0, z: 0 }, scale: { x: 1.78, y: 1.78, z: 1.78 }, color: '#CBD5E1', metalness: 0.55, roughness: 0.35 },
    { kind: 'ring', position: { x: 0, y: 0, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.15, y: 1.15, z: 0.25 }, color: '#475569', metalness: 0.8, roughness: 0.22 },
    { kind: 'cylinder', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.55, y: 2.04, z: 0.55 }, color: '#94A3B8', metalness: 0.78, roughness: 0.24 },
    { kind: 'cylinder', position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: Math.PI / 2 }, scale: { x: 0.55, y: 2.04, z: 0.55 }, color: '#94A3B8', metalness: 0.78, roughness: 0.24 },
  ];

  const offset = 1.03;
  const triHoles = [
    { x: -0.58, y: 0.52 },
    { x: 0.58, y: 0.52 },
    { x: 0, y: -0.56 },
  ];

  const plates: RawPlateDraft[] = [
    { id: 'p-front', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: 0, y: 0, z: offset }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.iceBlue, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-back', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: 0, y: 0, z: -offset }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.roseGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-right', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: offset, y: 0, z: 0 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.amberGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-left', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: -offset, y: 0, z: 0 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.mintGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-top', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: 0, y: offset, z: 0 }, rotation: { x: -Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.frostWhite, material: 'matte', layer: 0, holes: triHoles },
    { id: 'p-bottom', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, cornerRadius: 0.24, position: { x: 0, y: -offset, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.lavenderGlass, material: 'acrylic', layer: 0, holes: triHoles },
  ];

  return finalizeLevel(
    1,
    '棱镜魔方',
    '旋转立方体，拆下六面亚克力护板',
    '入门',
    6.4,
    coreParts,
    plates,
    ['red', 'blue', 'yellow'],
    101,
  );
}

/** LEVEL 2: 积木小屋 — 24 screws (4 colors x 6), dual-layer walls + pitched roof plates */
function buildLevel2(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    // Foundation plinth
    { kind: 'box', position: { x: 0, y: -1.08, z: 0 }, scale: { x: 2.35, y: 0.24, z: 2.15 }, color: '#64748B', metalness: 0.35, roughness: 0.55 },
    // Main cabin wooden core
    { kind: 'box', position: { x: 0, y: -0.15, z: 0 }, scale: { x: 1.86, y: 1.62, z: 1.66 }, color: '#E2E8F0', metalness: 0.2, roughness: 0.5 },
    // Gable roof ridge support
    { kind: 'cylinder', position: { x: 0, y: 0.98, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 0.26, y: 1.9, z: 0.26 }, color: '#475569', metalness: 0.72, roughness: 0.28 },
    // Chimney
    { kind: 'box', position: { x: 0.62, y: 1.25, z: -0.35 }, scale: { x: 0.38, y: 0.72, z: 0.38 }, color: '#9A6B46', metalness: 0.15, roughness: 0.65 },
  ];

  const plates: RawPlateDraft[] = [
    // Inner walls (layer 1)
    {
      id: 'c-front-in',
      shape: 'rect',
      width: 1.74,
      height: 1.48,
      thickness: 0.14,
      cornerRadius: 0.14,
      position: { x: 0, y: -0.15, z: 0.93 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.creamMatte,
      material: 'matte',
      layer: 1,
      holes: [
        { x: -0.58, y: 0.42 },
        { x: 0.58, y: 0.42 },
        { x: 0, y: -0.42 },
      ],
    },
    {
      id: 'c-back-in',
      shape: 'rect',
      width: 1.74,
      height: 1.48,
      thickness: 0.14,
      cornerRadius: 0.14,
      position: { x: 0, y: -0.15, z: -0.93 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.creamMatte,
      material: 'matte',
      layer: 1,
      holes: [
        { x: -0.58, y: 0.42 },
        { x: 0.58, y: 0.42 },
        { x: 0, y: -0.42 },
      ],
    },
    // Outer front porch arch & back terrace plate (layer 0 — directly overlapping inner wall!)
    {
      id: 'c-front-out',
      shape: 'arch',
      width: 1.38,
      height: 1.12,
      thickness: 0.14,
      cornerRadius: 0.14,
      position: { x: 0, y: -0.16, z: 1.15 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.iceBlue,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.44, y: -0.22 },
        { x: 0.44, y: -0.22 },
        { x: 0, y: 0.34 },
      ],
    },
    {
      id: 'c-back-out',
      shape: 'rect',
      width: 1.36,
      height: 1.08,
      thickness: 0.14,
      cornerRadius: 0.18,
      position: { x: 0, y: -0.14, z: -1.15 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.mintGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.44, y: 0.25 },
        { x: 0.44, y: 0.25 },
        { x: 0, y: -0.28 },
      ],
    },
    // Side walls (layer 0)
    {
      id: 'c-right',
      shape: 'rect',
      width: 1.54,
      height: 1.44,
      thickness: 0.15,
      cornerRadius: 0.16,
      position: { x: 1.03, y: -0.15, z: 0 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      color: STUDIO_PLATE_COLORS.warmOak,
      material: 'wood',
      layer: 0,
      holes: [
        { x: -0.48, y: 0.42 },
        { x: 0.48, y: 0.42 },
        { x: 0, y: -0.42 },
      ],
    },
    {
      id: 'c-left',
      shape: 'rect',
      width: 1.54,
      height: 1.44,
      thickness: 0.15,
      cornerRadius: 0.16,
      position: { x: -1.03, y: -0.15, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      color: STUDIO_PLATE_COLORS.warmOak,
      material: 'wood',
      layer: 0,
      holes: [
        { x: -0.48, y: 0.42 },
        { x: 0.48, y: 0.42 },
        { x: 0, y: -0.42 },
      ],
    },
    // Pitched roof slopes (layer 0)
    {
      id: 'c-roof-r',
      shape: 'rect',
      width: 2.08,
      height: 1.46,
      thickness: 0.15,
      cornerRadius: 0.14,
      position: { x: 0.62, y: 1.05, z: 0 },
      rotation: { x: -Math.PI / 2, y: -0.58, z: -Math.PI / 2 },
      color: STUDIO_PLATE_COLORS.terracotta,
      material: 'matte',
      layer: 0,
      holes: [
        { x: -0.66, y: 0.34 },
        { x: 0.66, y: 0.34 },
        { x: 0, y: -0.34 },
      ],
    },
    {
      id: 'c-roof-l',
      shape: 'rect',
      width: 2.08,
      height: 1.46,
      thickness: 0.15,
      cornerRadius: 0.14,
      position: { x: -0.62, y: 1.05, z: 0 },
      rotation: { x: -Math.PI / 2, y: 0.58, z: Math.PI / 2 },
      color: STUDIO_PLATE_COLORS.coralMatte,
      material: 'matte',
      layer: 0,
      holes: [
        { x: -0.66, y: 0.34 },
        { x: 0.66, y: 0.34 },
        { x: 0, y: -0.34 },
      ],
    },
  ];

  return finalizeLevel(
    2,
    '积木小屋',
    '先卸下外层屋檐与门廊，解锁内层墙板',
    '入门',
    7.2,
    coreParts,
    plates,
    ['red', 'blue', 'yellow', 'green'],
    202,
  );
}

/** LEVEL 3: 复古机甲 — 30 screws (5 colors x 6), layered armored torso, visor, pauldrons, & leg shields */
function buildLevel3(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    // Torso chassis
    { kind: 'box', position: { x: 0, y: 0.15, z: 0 }, scale: { x: 1.65, y: 1.75, z: 1.12 }, color: '#475569', metalness: 0.65, roughness: 0.32 },
    // Head core
    { kind: 'box', position: { x: 0, y: 1.48, z: 0 }, scale: { x: 1.04, y: 0.78, z: 0.92 }, color: '#64748B', metalness: 0.6, roughness: 0.3 },
    // Antenna
    { kind: 'cylinder', position: { x: 0, y: 2.02, z: 0 }, scale: { x: 0.08, y: 0.45, z: 0.08 }, color: '#F59E0B', metalness: 0.85, roughness: 0.2 },
    // Shoulder axle
    { kind: 'cylinder', position: { x: 0, y: 0.68, z: 0 }, rotation: { x: 0, y: 0, z: Math.PI / 2 }, scale: { x: 0.32, y: 2.45, z: 0.32 }, color: '#94A3B8', metalness: 0.8, roughness: 0.25 },
    // Left & right legs
    { kind: 'box', position: { x: -0.52, y: -1.25, z: 0 }, scale: { x: 0.56, y: 1.05, z: 0.72 }, color: '#334155', metalness: 0.55, roughness: 0.4 },
    { kind: 'box', position: { x: 0.52, y: -1.25, z: 0 }, scale: { x: 0.56, y: 1.05, z: 0.72 }, color: '#334155', metalness: 0.55, roughness: 0.4 },
  ];

  const plates: RawPlateDraft[] = [
    // Inner chest core plate (layer 1)
    {
      id: 'm-chest-in',
      shape: 'rect',
      width: 1.56,
      height: 1.58,
      thickness: 0.14,
      cornerRadius: 0.16,
      position: { x: 0, y: 0.15, z: 0.65 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.steelMatte,
      material: 'anodized',
      layer: 1,
      holes: [
        { x: -0.52, y: 0.46 },
        { x: 0.52, y: 0.46 },
        { x: 0, y: -0.46 },
      ],
    },
    // Outer translucent chest shield covering inner chest (layer 0)
    {
      id: 'm-chest-out',
      shape: 'octagon',
      width: 1.38,
      height: 1.24,
      thickness: 0.15,
      position: { x: 0, y: 0.16, z: 0.88 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.iceBlue,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.38, y: -0.26 },
        { x: 0.38, y: -0.26 },
        { x: 0, y: 0.32 },
      ],
    },
    // Inner back reactor plate (layer 1)
    {
      id: 'm-back-in',
      shape: 'rect',
      width: 1.56,
      height: 1.58,
      thickness: 0.14,
      cornerRadius: 0.16,
      position: { x: 0, y: 0.15, z: -0.65 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.slateAnodized,
      material: 'anodized',
      layer: 1,
      holes: [
        { x: -0.52, y: 0.46 },
        { x: 0.52, y: 0.46 },
        { x: 0, y: -0.46 },
      ],
    },
    // Outer jetpack cover (layer 0)
    {
      id: 'm-back-out',
      shape: 'trapezoid',
      width: 1.36,
      height: 1.22,
      thickness: 0.15,
      position: { x: 0, y: 0.18, z: -0.88 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.amberGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.36, y: 0.26 },
        { x: 0.36, y: 0.26 },
        { x: 0, y: -0.32 },
      ],
    },
    // Head visor plate (layer 0)
    {
      id: 'm-visor',
      shape: 'rect',
      width: 1.18,
      height: 0.72,
      thickness: 0.14,
      cornerRadius: 0.18,
      position: { x: 0, y: 1.48, z: 0.56 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.peachGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.38, y: 0 },
        { x: 0, y: 0.16 },
        { x: 0.38, y: 0 },
      ],
    },
    // Head rear plate (layer 0)
    {
      id: 'm-head-back',
      shape: 'rect',
      width: 1.12,
      height: 0.72,
      thickness: 0.14,
      cornerRadius: 0.16,
      position: { x: 0, y: 1.48, z: -0.56 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.lavenderGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.36, y: 0 },
        { x: 0, y: -0.14 },
        { x: 0.36, y: 0 },
      ],
    },
    // Left & Right shoulder pauldrons (layer 0)
    {
      id: 'm-shoulder-r',
      shape: 'hex',
      width: 1.16,
      height: 1.12,
      thickness: 0.16,
      position: { x: 1.28, y: 0.52, z: 0 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      color: STUDIO_PLATE_COLORS.roseGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.32, y: 0.22 },
        { x: 0.32, y: 0.22 },
        { x: 0, y: -0.32 },
      ],
    },
    {
      id: 'm-shoulder-l',
      shape: 'hex',
      width: 1.16,
      height: 1.12,
      thickness: 0.16,
      position: { x: -1.28, y: 0.52, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      color: STUDIO_PLATE_COLORS.mintGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.32, y: 0.22 },
        { x: 0.32, y: 0.22 },
        { x: 0, y: -0.32 },
      ],
    },
    // Front & Back lower leg shin guards (layer 0)
    {
      id: 'm-legs-front',
      shape: 'rect',
      width: 1.62,
      height: 0.88,
      thickness: 0.14,
      cornerRadius: 0.16,
      position: { x: 0, y: -1.25, z: 0.46 },
      rotation: { x: 0, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.sageMatte,
      material: 'matte',
      layer: 0,
      holes: [
        { x: -0.52, y: 0.14 },
        { x: 0.52, y: 0.14 },
        { x: 0, y: -0.18 },
      ],
    },
    {
      id: 'm-legs-back',
      shape: 'rect',
      width: 1.62,
      height: 0.88,
      thickness: 0.14,
      cornerRadius: 0.16,
      position: { x: 0, y: -1.25, z: -0.46 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      color: STUDIO_PLATE_COLORS.navyMatte,
      material: 'matte',
      layer: 0,
      holes: [
        { x: -0.52, y: 0.14 },
        { x: 0.52, y: 0.14 },
        { x: 0, y: -0.18 },
      ],
    },
  ];

  return finalizeLevel(
    3,
    '复古机甲',
    '逐层拆解装甲护盾、肩甲与头部面罩',
    '进阶',
    8.2,
    coreParts,
    plates,
    ['red', 'blue', 'yellow', 'green', 'purple'],
    303,
  );
}

/** LEVEL 4: 星际火箭 — 36 screws (6 colors x 6), dual-stage hull + 4 outer tail/booster shields */
function buildLevel4(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    // Main fuselage cylinder
    { kind: 'cylinder', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.96, y: 3.1, z: 0.96 }, color: '#E2E8F0', metalness: 0.6, roughness: 0.28 },
    // Nose cone
    { kind: 'cone', position: { x: 0, y: 2.15, z: 0 }, scale: { x: 0.96, y: 1.25, z: 0.96 }, color: '#E07A5F', metalness: 0.35, roughness: 0.35 },
    // Mid stage separation ring
    { kind: 'ring', position: { x: 0, y: 0.1, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.06, y: 1.06, z: 0.2 }, color: '#334155', metalness: 0.8, roughness: 0.22 },
    // Engine nozzle bell
    { kind: 'cone', position: { x: 0, y: -1.85, z: 0 }, scale: { x: 0.72, y: 0.68, z: 0.72 }, color: '#475569', metalness: 0.85, roughness: 0.25 },
  ];

  const plates: RawPlateDraft[] = [];
  const lowerColors = [
    STUDIO_PLATE_COLORS.frostWhite,
    STUDIO_PLATE_COLORS.steelMatte,
    STUDIO_PLATE_COLORS.frostWhite,
    STUDIO_PLATE_COLORS.steelMatte,
  ];
  const outerColors = [
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.amberGlass,
    STUDIO_PLATE_COLORS.roseGlass,
    STUDIO_PLATE_COLORS.mintGlass,
  ];
  const upperColors = [
    STUDIO_PLATE_COLORS.lavenderGlass,
    STUDIO_PLATE_COLORS.peachGlass,
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.amberGlass,
  ];

  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);

    // Inner lower stage hull (layer 1)
    plates.push({
      id: `r-low-in-${i}`,
      shape: 'rect',
      width: 1.26,
      height: 1.42,
      thickness: 0.14,
      cornerRadius: 0.14,
      position: { x: sin * 1.06, y: -0.78, z: cos * 1.06 },
      rotation: { x: 0, y: angle, z: 0 },
      color: lowerColors[i],
      material: 'matte',
      layer: 1,
      holes: [
        { x: -0.38, y: 0.42 },
        { x: 0.38, y: 0.42 },
        { x: 0, y: -0.42 },
      ],
    });

    // Outer booster fairing covering lower stage (layer 0)
    plates.push({
      id: `r-low-out-${i}`,
      shape: 'trapezoid',
      width: 1.12,
      height: 1.16,
      thickness: 0.14,
      position: { x: sin * 1.28, y: -0.82, z: cos * 1.28 },
      rotation: { x: 0, y: angle, z: 0 },
      color: outerColors[i],
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.32, y: -0.26 },
        { x: 0.32, y: -0.26 },
        { x: 0, y: 0.32 },
      ],
    });

    // Upper payload stage fairing (layer 0)
    plates.push({
      id: `r-up-${i}`,
      shape: 'trapezoid',
      width: 1.16,
      height: 1.22,
      thickness: 0.14,
      position: { x: sin * 1.06, y: 0.82, z: cos * 1.06 },
      rotation: { x: 0, y: angle, z: 0 },
      color: upperColors[i],
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.32, y: 0.28 },
        { x: 0.32, y: 0.28 },
        { x: 0, y: -0.32 },
      ],
    });
  }

  return finalizeLevel(
    4,
    '星际火箭',
    '先分离外层助推器罩，再拆解上下两级箭体',
    '进阶',
    8.6,
    coreParts,
    plates,
    SCREW_COLOR_LIST,
    404,
  );
}

/** LEVEL 5: 精密齿轮塔 — 42 screws (6 colors), hexagonal two-layer tower + crown cap */
function buildLevel5(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'octaPrism', position: { x: 0, y: -0.35, z: 0 }, scale: { x: 1.38, y: 2.1, z: 1.38 }, color: '#334155', metalness: 0.72, roughness: 0.28 },
    { kind: 'cylinder', position: { x: 0, y: 1.05, z: 0 }, scale: { x: 0.92, y: 0.95, z: 0.92 }, color: '#64748B', metalness: 0.78, roughness: 0.24 },
    { kind: 'ring', position: { x: 0, y: -1.45, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.56, y: 1.56, z: 0.22 }, color: '#D6A77A', metalness: 0.65, roughness: 0.3 },
    { kind: 'ring', position: { x: 0, y: 0.72, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.25, y: 1.25, z: 0.18 }, color: '#D6A77A', metalness: 0.65, roughness: 0.3 },
  ];

  const plates: RawPlateDraft[] = [];
  const hexColors = [
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.mintGlass,
    STUDIO_PLATE_COLORS.amberGlass,
    STUDIO_PLATE_COLORS.roseGlass,
    STUDIO_PLATE_COLORS.lavenderGlass,
    STUDIO_PLATE_COLORS.peachGlass,
  ];

  // 6 inner hexagonal faces (layer 1) + 6 outer shields on every face (layer 0) = 12 plates * 3 = 36 screws
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);

    plates.push({
      id: `t-in-${i}`,
      shape: 'rect',
      width: 1.28,
      height: 1.78,
      thickness: 0.13,
      cornerRadius: 0.14,
      position: { x: sin * 1.36, y: -0.35, z: cos * 1.36 },
      rotation: { x: 0, y: angle, z: 0 },
      color: i % 2 === 0 ? STUDIO_PLATE_COLORS.creamMatte : STUDIO_PLATE_COLORS.steelMatte,
      material: 'matte',
      layer: 1,
      holes: [
        { x: -0.36, y: 0.56 },
        { x: 0.36, y: 0.56 },
        { x: 0, y: -0.58 },
      ],
    });

    plates.push({
      id: `t-out-${i}`,
      shape: 'arch',
      width: 1.12,
      height: 1.32,
      thickness: 0.14,
      position: { x: sin * 1.58, y: -0.32, z: cos * 1.58 },
      rotation: { x: 0, y: angle, z: 0 },
      color: hexColors[i],
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.32, y: -0.28 },
        { x: 0.32, y: -0.28 },
        { x: 0, y: 0.36 },
      ],
    });
  }

  // Top crown cap (layer 0, 3 screws) + bottom base seal (layer 0, 3 screws) = +6 -> 42 screws total!
  plates.push({
    id: 't-top-cap',
    shape: 'hex',
    width: 1.72,
    height: 1.72,
    thickness: 0.16,
    position: { x: 0, y: 1.62, z: 0 },
    rotation: { x: -Math.PI / 2, y: 0, z: 0 },
    color: STUDIO_PLATE_COLORS.amberGlass,
    material: 'acrylic',
    layer: 0,
    holes: [
      { x: 0, y: 0.48 },
      { x: -0.44, y: -0.3 },
      { x: 0.44, y: -0.3 },
    ],
  });

  plates.push({
    id: 't-bot-cap',
    shape: 'hex',
    width: 1.92,
    height: 1.92,
    thickness: 0.16,
    position: { x: 0, y: -1.56, z: 0 },
    rotation: { x: Math.PI / 2, y: 0, z: 0 },
    color: STUDIO_PLATE_COLORS.sageMatte,
    material: 'matte',
    layer: 0,
    holes: [
      { x: 0, y: 0.54 },
      { x: -0.48, y: -0.34 },
      { x: 0.48, y: -0.34 },
    ],
  });

  return finalizeLevel(
    5,
    '精密齿轮塔',
    '六棱双层塔体结构，需要精准规划色彩收纳顺序',
    '专家',
    9.2,
    coreParts,
    plates,
    SCREW_COLOR_LIST,
    505,
  );
}

/** LEVEL 6: 机械神殿 — 48 screws (6 colors), three-layer interlocking architectural cube-pavilion */
function buildLevel6(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'box', position: { x: 0, y: 0, z: 0 }, scale: { x: 1.9, y: 2.1, z: 1.9 }, color: '#1E293B', metalness: 0.68, roughness: 0.3 },
    { kind: 'octaPrism', position: { x: 0, y: 1.48, z: 0 }, scale: { x: 1.05, y: 0.65, z: 1.05 }, color: '#D6A77A', metalness: 0.72, roughness: 0.25 },
    { kind: 'box', position: { x: 0, y: -1.32, z: 0 }, scale: { x: 2.42, y: 0.34, z: 2.42 }, color: '#475569', metalness: 0.5, roughness: 0.4 },
  ];

  const plates: RawPlateDraft[] = [];
  const sideAccents = [
    STUDIO_PLATE_COLORS.roseGlass,
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.mintGlass,
    STUDIO_PLATE_COLORS.lavenderGlass,
  ];
  const outerAccents = [
    STUDIO_PLATE_COLORS.amberGlass,
    STUDIO_PLATE_COLORS.peachGlass,
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.roseGlass,
  ];

  // 4 faces x 3 stacked layers (inner -> mid -> outer) = 12 plates * 3 = 36 screws
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);

    plates.push({
      id: `p6-in-${i}`,
      shape: 'rect',
      width: 1.84,
      height: 1.92,
      thickness: 0.13,
      cornerRadius: 0.14,
      position: { x: sin * 1.06, y: 0, z: cos * 1.06 },
      rotation: { x: 0, y: angle, z: 0 },
      color: STUDIO_PLATE_COLORS.creamMatte,
      material: 'matte',
      layer: 2,
      holes: [
        { x: -0.58, y: 0.62 },
        { x: 0.58, y: 0.62 },
        { x: 0, y: -0.62 },
      ],
    });

    plates.push({
      id: `p6-mid-${i}`,
      shape: 'octagon',
      width: 1.56,
      height: 1.56,
      thickness: 0.13,
      position: { x: sin * 1.26, y: 0, z: cos * 1.26 },
      rotation: { x: 0, y: angle, z: 0 },
      color: sideAccents[i],
      material: 'acrylic',
      layer: 1,
      holes: [
        { x: -0.44, y: -0.34 },
        { x: 0.44, y: -0.34 },
        { x: 0, y: 0.42 },
      ],
    });

    plates.push({
      id: `p6-out-${i}`,
      shape: 'hex',
      width: 1.18,
      height: 1.18,
      thickness: 0.14,
      position: { x: sin * 1.46, y: 0, z: cos * 1.46 },
      rotation: { x: 0, y: angle, z: 0 },
      color: outerAccents[i],
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: 0, y: 0.34 },
        { x: -0.32, y: -0.22 },
        { x: 0.32, y: -0.22 },
      ],
    });
  }

  // Top inner + top outer + bottom inner + bottom outer = 4 plates * 3 = 12 screws -> 48 total!
  plates.push(
    {
      id: 'p6-top-in',
      shape: 'rect',
      width: 1.84,
      height: 1.84,
      thickness: 0.14,
      cornerRadius: 0.18,
      position: { x: 0, y: 1.9, z: 0 },
      rotation: { x: -Math.PI / 2, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.warmOak,
      material: 'wood',
      layer: 1,
      holes: [
        { x: -0.56, y: 0.56 },
        { x: 0.56, y: 0.56 },
        { x: 0, y: -0.56 },
      ],
    },
    {
      id: 'p6-top-out',
      shape: 'octagon',
      width: 1.38,
      height: 1.38,
      thickness: 0.14,
      position: { x: 0, y: 2.1, z: 0 },
      rotation: { x: -Math.PI / 2, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.amberGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: -0.36, y: -0.28 },
        { x: 0.36, y: -0.28 },
        { x: 0, y: 0.38 },
      ],
    },
    {
      id: 'p6-bot-in',
      shape: 'rect',
      width: 2.1,
      height: 2.1,
      thickness: 0.14,
      cornerRadius: 0.18,
      position: { x: 0, y: -1.58, z: 0 },
      rotation: { x: Math.PI / 2, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.steelMatte,
      material: 'anodized',
      layer: 1,
      holes: [
        { x: -0.62, y: 0.62 },
        { x: 0.62, y: 0.62 },
        { x: 0, y: -0.62 },
      ],
    },
    {
      id: 'p6-bot-out',
      shape: 'hex',
      width: 1.48,
      height: 1.48,
      thickness: 0.14,
      position: { x: 0, y: -1.78, z: 0 },
      rotation: { x: Math.PI / 2, y: 0, z: 0 },
      color: STUDIO_PLATE_COLORS.mintGlass,
      material: 'acrylic',
      layer: 0,
      holes: [
        { x: 0, y: 0.42 },
        { x: -0.38, y: -0.28 },
        { x: 0.38, y: -0.28 },
      ],
    },
  );

  return finalizeLevel(
    6,
    '机械神殿',
    '三层嵌套精密机关，考验全局色彩排布策略',
    '大师',
    9.6,
    coreParts,
    plates,
    SCREW_COLOR_LIST,
    606,
  );
}

/** Endless deterministic generator for Levels 7+ */
function buildProceduralLevel(levelNum: number): LevelDefinition {
  const rng = createRng(levelNum * 7919);
  const sides = levelNum % 2 === 1 ? 6 : 4;
  const tiers = 2;
  const coreRadius = sides === 6 ? 1.32 : 1.15;

  const coreParts: CorePartSpec[] = [
    {
      kind: sides === 6 ? 'octaPrism' : 'box',
      position: { x: 0, y: 0, z: 0 },
      scale: { x: coreRadius * 1.45, y: 2.55, z: coreRadius * 1.45 },
      color: '#334155',
      metalness: 0.68,
      roughness: 0.3,
    },
    {
      kind: 'ring',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: Math.PI / 2, y: 0, z: 0 },
      scale: { x: coreRadius * 1.15, y: coreRadius * 1.15, z: 0.22 },
      color: '#D6A77A',
      metalness: 0.72,
      roughness: 0.25,
    },
  ];

  const paletteKeys = [
    STUDIO_PLATE_COLORS.iceBlue,
    STUDIO_PLATE_COLORS.roseGlass,
    STUDIO_PLATE_COLORS.amberGlass,
    STUDIO_PLATE_COLORS.mintGlass,
    STUDIO_PLATE_COLORS.lavenderGlass,
    STUDIO_PLATE_COLORS.peachGlass,
  ];
  const shapes: PlateShapeKind[] = ['rect', 'octagon', 'hex', 'arch', 'trapezoid'];
  const plates: RawPlateDraft[] = [];

  for (let t = 0; t < tiers; t++) {
    const y = t === 0 ? -0.68 : 0.68;
    for (let i = 0; i < sides; i++) {
      const angle = (i * Math.PI * 2) / sides;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      const baseDist = sides === 6 ? 1.34 : 1.12;

      plates.push({
        id: `proc-${levelNum}-in-${t}-${i}`,
        shape: 'rect',
        width: sides === 6 ? 1.16 : 1.54,
        height: 1.16,
        thickness: 0.13,
        cornerRadius: 0.14,
        position: { x: sin * baseDist, y, z: cos * baseDist },
        rotation: { x: 0, y: angle, z: 0 },
        color: STUDIO_PLATE_COLORS.creamMatte,
        material: 'matte',
        layer: 1,
        holes: [
          { x: -0.34, y: 0.32 },
          { x: 0.34, y: 0.32 },
          { x: 0, y: -0.34 },
        ],
      });

      if (t === 0 || i % 2 === 0) {
        plates.push({
          id: `proc-${levelNum}-out-${t}-${i}`,
          shape: shapes[Math.floor(rng() * shapes.length)],
          width: sides === 6 ? 1.02 : 1.24,
          height: 0.98,
          thickness: 0.14,
          cornerRadius: 0.16,
          position: { x: sin * (baseDist + 0.22), y, z: cos * (baseDist + 0.22) },
          rotation: { x: 0, y: angle, z: 0 },
          color: paletteKeys[(i + t + levelNum) % paletteKeys.length],
          material: 'acrylic',
          layer: 0,
          holes: [
            { x: -0.28, y: -0.22 },
            { x: 0.28, y: -0.22 },
            { x: 0, y: 0.28 },
          ],
        });
      }
    }
  }

  return finalizeLevel(
    levelNum,
    `大师工坊 #${levelNum}`,
    '高密度多层立体拆解挑战',
    '大师',
    9.8,
    coreParts,
    plates,
    SCREW_COLOR_LIST,
    levelNum * 1337,
  );
}

export const CAMPAIGN_LEVEL_COUNT = 6;

export function getLevelDefinition(levelId: number): LevelDefinition {
  switch (levelId) {
    case 1:
      return buildLevel1();
    case 2:
      return buildLevel2();
    case 3:
      return buildLevel3();
    case 4:
      return buildLevel4();
    case 5:
      return buildLevel5();
    case 6:
      return buildLevel6();
    default:
      return buildProceduralLevel(Math.max(7, levelId));
  }
}

export const CAMPAIGN_SUMMARIES = [
  { id: 1, name: '棱镜魔方', difficulty: '入门' as const, screws: 18 },
  { id: 2, name: '积木小屋', difficulty: '入门' as const, screws: 24 },
  { id: 3, name: '复古机甲', difficulty: '进阶' as const, screws: 30 },
  { id: 4, name: '星际火箭', difficulty: '进阶' as const, screws: 36 },
  { id: 5, name: '精密齿轮塔', difficulty: '专家' as const, screws: 42 },
  { id: 6, name: '机械神殿', difficulty: '大师' as const, screws: 48 },
];
