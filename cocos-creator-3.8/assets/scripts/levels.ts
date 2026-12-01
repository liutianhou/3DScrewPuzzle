import { Quat, Vec3 } from 'cc';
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

/** Exact intrinsic XYZ Euler (radians) to Cocos Quat (q = qx * qy * qz) */
export function eulerXYZToQuat(rx: number, ry: number, rz: number, out = new Quat()): Quat {
  const qx = new Quat();
  const qy = new Quat();
  const qz = new Quat();
  Quat.fromAxisAngle(qx, Vec3.UNIT_X, rx);
  Quat.fromAxisAngle(qy, Vec3.UNIT_Y, ry);
  Quat.fromAxisAngle(qz, Vec3.UNIT_Z, rz);
  Quat.multiply(out, qx, qy);
  Quat.multiply(out, out, qz);
  return out;
}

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

  interface HoleAnchor {
    plateId: string;
    layer: number;
    position: Vec3Tuple;
    normal: Vec3Tuple;
  }

  const anchors: HoleAnchor[] = [];
  const quat = new Quat();
  const localPos = new Vec3();
  const platePos = new Vec3();
  const normalVec = new Vec3();

  for (const plate of plates) {
    eulerXYZToQuat(plate.rotation.x, plate.rotation.y, plate.rotation.z, quat);
    platePos.set(plate.position.x, plate.position.y, plate.position.z);
    Vec3.transformQuat(normalVec, Vec3.UNIT_Z, quat);
    normalVec.normalize();

    for (const hole of plate.holes) {
      localPos.set(hole.x, hole.y, plate.thickness * 0.5 + 0.015);
      Vec3.transformQuat(localPos, localPos, quat);
      localPos.add(platePos);

      anchors.push({
        plateId: plate.id,
        layer: plate.layer,
        position: { x: localPos.x, y: localPos.y, z: localPos.z },
        normal: { x: normalVec.x, y: normalVec.y, z: normalVec.z },
      });
    }
  }

  const validTotal = Math.floor(anchors.length / 3) * 3;
  const trimmedAnchors = anchors.slice(0, validTotal);

  const numTriplets = validTotal / 3;
  const tripletColors: ScrewColorId[] = [];
  for (let i = 0; i < numTriplets; i++) {
    tripletColors.push(colorPalette[i % colorPalette.length]);
  }
  const colorPool: ScrewColorId[] = [];
  for (const c of tripletColors) {
    colorPool.push(c, c, c);
  }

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

  const remainingCountByColor = new Map<ScrewColorId, number>();
  const outerWeightByColor = new Map<ScrewColorId, number>();
  for (const s of screws) {
    remainingCountByColor.set(s.color, (remainingCountByColor.get(s.color) ?? 0) + 1);
    const weight = s.layer === 0 ? 3 : s.layer === 1 ? 1.2 : 0.4;
    outerWeightByColor.set(s.color, (outerWeightByColor.get(s.color) ?? 0) + weight);
  }

  const toolboxQueue: ScrewColorId[] = [];
  const totalBoxes = validTotal / 3;
  const boxesRemainingByColor = new Map<ScrewColorId, number>();
  for (const [c, cnt] of remainingCountByColor.entries()) {
    boxesRemainingByColor.set(c, cnt / 3);
  }

  for (let b = 0; b < totalBoxes; b++) {
    const candidates = Array.from(boxesRemainingByColor.entries()).filter(([, left]) => left > 0);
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
    { id: 'p-front', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: 0, y: 0, z: offset }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.iceBlue, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-back', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: 0, y: 0, z: -offset }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.roseGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-right', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: offset, y: 0, z: 0 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.amberGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-left', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: -offset, y: 0, z: 0 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.mintGlass, material: 'acrylic', layer: 0, holes: triHoles },
    { id: 'p-top', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: 0, y: offset, z: 0 }, rotation: { x: -Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.frostWhite, material: 'matte', layer: 0, holes: triHoles },
    { id: 'p-bottom', shape: 'rect', width: 1.72, height: 1.72, thickness: 0.16, position: { x: 0, y: -offset, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.lavenderGlass, material: 'acrylic', layer: 0, holes: triHoles },
  ];

  return finalizeLevel(1, '棱镜魔方', '旋转立方体，拆下六面亚克力护板', '入门', 6.4, coreParts, plates, ['red', 'blue', 'yellow'], 101);
}

function buildLevel2(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'box', position: { x: 0, y: -1.08, z: 0 }, scale: { x: 2.35, y: 0.24, z: 2.15 }, color: '#64748B', metalness: 0.35, roughness: 0.55 },
    { kind: 'box', position: { x: 0, y: -0.15, z: 0 }, scale: { x: 1.86, y: 1.62, z: 1.66 }, color: '#E2E8F0', metalness: 0.2, roughness: 0.5 },
    { kind: 'cylinder', position: { x: 0, y: 0.98, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 0.26, y: 1.9, z: 0.26 }, color: '#475569', metalness: 0.72, roughness: 0.28 },
    { kind: 'box', position: { x: 0.62, y: 1.25, z: -0.35 }, scale: { x: 0.38, y: 0.72, z: 0.38 }, color: '#9A6B46', metalness: 0.15, roughness: 0.65 },
  ];

  const plates: RawPlateDraft[] = [
    { id: 'c-front-in', shape: 'rect', width: 1.74, height: 1.48, thickness: 0.14, position: { x: 0, y: -0.15, z: 0.93 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.creamMatte, material: 'matte', layer: 1, holes: [{ x: -0.58, y: 0.42 }, { x: 0.58, y: 0.42 }, { x: 0, y: -0.42 }] },
    { id: 'c-back-in', shape: 'rect', width: 1.74, height: 1.48, thickness: 0.14, position: { x: 0, y: -0.15, z: -0.93 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.creamMatte, material: 'matte', layer: 1, holes: [{ x: -0.58, y: 0.42 }, { x: 0.58, y: 0.42 }, { x: 0, y: -0.42 }] },
    { id: 'c-front-out', shape: 'arch', width: 1.38, height: 1.12, thickness: 0.14, position: { x: 0, y: -0.16, z: 1.15 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.iceBlue, material: 'acrylic', layer: 0, holes: [{ x: -0.44, y: -0.22 }, { x: 0.44, y: -0.22 }, { x: 0, y: 0.34 }] },
    { id: 'c-back-out', shape: 'rect', width: 1.36, height: 1.08, thickness: 0.14, position: { x: 0, y: -0.14, z: -1.15 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.mintGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.44, y: 0.25 }, { x: 0.44, y: 0.25 }, { x: 0, y: -0.28 }] },
    { id: 'c-right', shape: 'rect', width: 1.54, height: 1.44, thickness: 0.15, position: { x: 1.03, y: -0.15, z: 0 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.warmOak, material: 'wood', layer: 0, holes: [{ x: -0.48, y: 0.42 }, { x: 0.48, y: 0.42 }, { x: 0, y: -0.42 }] },
    { id: 'c-left', shape: 'rect', width: 1.54, height: 1.44, thickness: 0.15, position: { x: -1.03, y: -0.15, z: 0 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.warmOak, material: 'wood', layer: 0, holes: [{ x: -0.48, y: 0.42 }, { x: 0.48, y: 0.42 }, { x: 0, y: -0.42 }] },
    { id: 'c-roof-r', shape: 'rect', width: 2.08, height: 1.46, thickness: 0.15, position: { x: 0.62, y: 1.05, z: 0 }, rotation: { x: -Math.PI / 2, y: -0.58, z: -Math.PI / 2 }, color: STUDIO_PLATE_COLORS.terracotta, material: 'matte', layer: 0, holes: [{ x: -0.66, y: 0.34 }, { x: 0.66, y: 0.34 }, { x: 0, y: -0.34 }] },
    { id: 'c-roof-l', shape: 'rect', width: 2.08, height: 1.46, thickness: 0.15, position: { x: -0.62, y: 1.05, z: 0 }, rotation: { x: -Math.PI / 2, y: 0.58, z: Math.PI / 2 }, color: STUDIO_PLATE_COLORS.coralMatte, material: 'matte', layer: 0, holes: [{ x: -0.66, y: 0.34 }, { x: 0.66, y: 0.34 }, { x: 0, y: -0.34 }] },
  ];

  return finalizeLevel(2, '积木小屋', '先卸下外层屋檐与门廊，解锁内层墙板', '入门', 7.2, coreParts, plates, ['red', 'blue', 'yellow', 'green'], 202);
}

function buildLevel3(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'box', position: { x: 0, y: 0.15, z: 0 }, scale: { x: 1.65, y: 1.75, z: 1.12 }, color: '#475569', metalness: 0.65, roughness: 0.32 },
    { kind: 'box', position: { x: 0, y: 1.48, z: 0 }, scale: { x: 1.04, y: 0.78, z: 0.92 }, color: '#64748B', metalness: 0.6, roughness: 0.3 },
    { kind: 'cylinder', position: { x: 0, y: 2.02, z: 0 }, scale: { x: 0.08, y: 0.45, z: 0.08 }, color: '#F59E0B', metalness: 0.85, roughness: 0.2 },
    { kind: 'cylinder', position: { x: 0, y: 0.68, z: 0 }, rotation: { x: 0, y: 0, z: Math.PI / 2 }, scale: { x: 0.32, y: 2.45, z: 0.32 }, color: '#94A3B8', metalness: 0.8, roughness: 0.25 },
    { kind: 'box', position: { x: -0.52, y: -1.25, z: 0 }, scale: { x: 0.56, y: 1.05, z: 0.72 }, color: '#334155', metalness: 0.55, roughness: 0.4 },
    { kind: 'box', position: { x: 0.52, y: -1.25, z: 0 }, scale: { x: 0.56, y: 1.05, z: 0.72 }, color: '#334155', metalness: 0.55, roughness: 0.4 },
  ];

  const plates: RawPlateDraft[] = [
    { id: 'm-chest-in', shape: 'rect', width: 1.56, height: 1.58, thickness: 0.14, position: { x: 0, y: 0.15, z: 0.65 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.steelMatte, material: 'anodized', layer: 1, holes: [{ x: -0.52, y: 0.46 }, { x: 0.52, y: 0.46 }, { x: 0, y: -0.46 }] },
    { id: 'm-chest-out', shape: 'octagon', width: 1.38, height: 1.24, thickness: 0.15, position: { x: 0, y: 0.16, z: 0.88 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.iceBlue, material: 'acrylic', layer: 0, holes: [{ x: -0.38, y: -0.26 }, { x: 0.38, y: -0.26 }, { x: 0, y: 0.32 }] },
    { id: 'm-back-in', shape: 'rect', width: 1.56, height: 1.58, thickness: 0.14, position: { x: 0, y: 0.15, z: -0.65 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.slateAnodized, material: 'anodized', layer: 1, holes: [{ x: -0.52, y: 0.46 }, { x: 0.52, y: 0.46 }, { x: 0, y: -0.46 }] },
    { id: 'm-back-out', shape: 'trapezoid', width: 1.36, height: 1.22, thickness: 0.15, position: { x: 0, y: 0.18, z: -0.88 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.amberGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.36, y: 0.26 }, { x: 0.36, y: 0.26 }, { x: 0, y: -0.32 }] },
    { id: 'm-visor', shape: 'rect', width: 1.18, height: 0.72, thickness: 0.14, position: { x: 0, y: 1.48, z: 0.56 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.peachGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.38, y: 0 }, { x: 0, y: 0.16 }, { x: 0.38, y: 0 }] },
    { id: 'm-head-back', shape: 'rect', width: 1.12, height: 0.72, thickness: 0.14, position: { x: 0, y: 1.48, z: -0.56 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.lavenderGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.36, y: 0 }, { x: 0, y: -0.14 }, { x: 0.36, y: 0 }] },
    { id: 'm-shoulder-r', shape: 'hex', width: 1.16, height: 1.12, thickness: 0.16, position: { x: 1.28, y: 0.52, z: 0 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.roseGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.32, y: 0.22 }, { x: 0.32, y: 0.22 }, { x: 0, y: -0.32 }] },
    { id: 'm-shoulder-l', shape: 'hex', width: 1.16, height: 1.12, thickness: 0.16, position: { x: -1.28, y: 0.52, z: 0 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, color: STUDIO_PLATE_COLORS.mintGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.32, y: 0.22 }, { x: 0.32, y: 0.22 }, { x: 0, y: -0.32 }] },
    { id: 'm-legs-front', shape: 'rect', width: 1.62, height: 0.88, thickness: 0.14, position: { x: 0, y: -1.25, z: 0.46 }, rotation: { x: 0, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.sageMatte, material: 'matte', layer: 0, holes: [{ x: -0.52, y: 0.14 }, { x: 0.52, y: 0.14 }, { x: 0, y: -0.18 }] },
    { id: 'm-legs-back', shape: 'rect', width: 1.62, height: 0.88, thickness: 0.14, position: { x: 0, y: -1.25, z: -0.46 }, rotation: { x: 0, y: Math.PI, z: 0 }, color: STUDIO_PLATE_COLORS.navyMatte, material: 'matte', layer: 0, holes: [{ x: -0.52, y: 0.14 }, { x: 0.52, y: 0.14 }, { x: 0, y: -0.18 }] },
  ];

  return finalizeLevel(3, '复古机甲', '逐层拆解装甲护盾、肩甲与头部面罩', '进阶', 8.2, coreParts, plates, ['red', 'blue', 'yellow', 'green', 'purple'], 303);
}

function buildLevel4(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'cylinder', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.96, y: 3.1, z: 0.96 }, color: '#E2E8F0', metalness: 0.6, roughness: 0.28 },
    { kind: 'cone', position: { x: 0, y: 2.15, z: 0 }, scale: { x: 0.96, y: 1.25, z: 0.96 }, color: '#E07A5F', metalness: 0.35, roughness: 0.35 },
    { kind: 'ring', position: { x: 0, y: 0.1, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.06, y: 1.06, z: 0.2 }, color: '#334155', metalness: 0.8, roughness: 0.22 },
    { kind: 'cone', position: { x: 0, y: -1.85, z: 0 }, scale: { x: 0.72, y: 0.68, z: 0.72 }, color: '#475569', metalness: 0.85, roughness: 0.25 },
  ];

  const plates: RawPlateDraft[] = [];
  const lowerColors = [STUDIO_PLATE_COLORS.frostWhite, STUDIO_PLATE_COLORS.steelMatte, STUDIO_PLATE_COLORS.frostWhite, STUDIO_PLATE_COLORS.steelMatte];
  const outerColors = [STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.amberGlass, STUDIO_PLATE_COLORS.roseGlass, STUDIO_PLATE_COLORS.mintGlass];
  const upperColors = [STUDIO_PLATE_COLORS.lavenderGlass, STUDIO_PLATE_COLORS.peachGlass, STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.amberGlass];

  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    plates.push(
      { id: `r-low-in-${i}`, shape: 'rect', width: 1.26, height: 1.42, thickness: 0.14, position: { x: sin * 1.06, y: -0.78, z: cos * 1.06 }, rotation: { x: 0, y: angle, z: 0 }, color: lowerColors[i], material: 'matte', layer: 1, holes: [{ x: -0.38, y: 0.42 }, { x: 0.38, y: 0.42 }, { x: 0, y: -0.42 }] },
      { id: `r-low-out-${i}`, shape: 'trapezoid', width: 1.12, height: 1.16, thickness: 0.14, position: { x: sin * 1.28, y: -0.82, z: cos * 1.28 }, rotation: { x: 0, y: angle, z: 0 }, color: outerColors[i], material: 'acrylic', layer: 0, holes: [{ x: -0.32, y: -0.26 }, { x: 0.32, y: -0.26 }, { x: 0, y: 0.32 }] },
      { id: `r-up-${i}`, shape: 'trapezoid', width: 1.16, height: 1.22, thickness: 0.14, position: { x: sin * 1.06, y: 0.82, z: cos * 1.06 }, rotation: { x: 0, y: angle, z: 0 }, color: upperColors[i], material: 'acrylic', layer: 0, holes: [{ x: -0.32, y: 0.28 }, { x: 0.32, y: 0.28 }, { x: 0, y: -0.32 }] },
    );
  }

  return finalizeLevel(4, '星际火箭', '先分离外层助推器罩，再拆解上下两级箭体', '进阶', 8.6, coreParts, plates, SCREW_COLOR_LIST, 404);
}

function buildLevel5(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'octaPrism', position: { x: 0, y: -0.35, z: 0 }, scale: { x: 1.38, y: 2.1, z: 1.38 }, color: '#334155', metalness: 0.72, roughness: 0.28 },
    { kind: 'cylinder', position: { x: 0, y: 1.05, z: 0 }, scale: { x: 0.92, y: 0.95, z: 0.92 }, color: '#64748B', metalness: 0.78, roughness: 0.24 },
    { kind: 'ring', position: { x: 0, y: -1.45, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.56, y: 1.56, z: 0.22 }, color: '#D6A77A', metalness: 0.65, roughness: 0.3 },
    { kind: 'ring', position: { x: 0, y: 0.72, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: 1.25, y: 1.25, z: 0.18 }, color: '#D6A77A', metalness: 0.65, roughness: 0.3 },
  ];

  const plates: RawPlateDraft[] = [];
  const hexColors = [STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.mintGlass, STUDIO_PLATE_COLORS.amberGlass, STUDIO_PLATE_COLORS.roseGlass, STUDIO_PLATE_COLORS.lavenderGlass, STUDIO_PLATE_COLORS.peachGlass];

  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    plates.push(
      { id: `t-in-${i}`, shape: 'rect', width: 1.28, height: 1.78, thickness: 0.13, position: { x: sin * 1.36, y: -0.35, z: cos * 1.36 }, rotation: { x: 0, y: angle, z: 0 }, color: i % 2 === 0 ? STUDIO_PLATE_COLORS.creamMatte : STUDIO_PLATE_COLORS.steelMatte, material: 'matte', layer: 1, holes: [{ x: -0.36, y: 0.56 }, { x: 0.36, y: 0.56 }, { x: 0, y: -0.58 }] },
      { id: `t-out-${i}`, shape: 'arch', width: 1.12, height: 1.32, thickness: 0.14, position: { x: sin * 1.58, y: -0.32, z: cos * 1.58 }, rotation: { x: 0, y: angle, z: 0 }, color: hexColors[i], material: 'acrylic', layer: 0, holes: [{ x: -0.32, y: -0.28 }, { x: 0.32, y: -0.28 }, { x: 0, y: 0.36 }] },
    );
  }

  plates.push(
    { id: 't-top-cap', shape: 'hex', width: 1.72, height: 1.72, thickness: 0.16, position: { x: 0, y: 1.62, z: 0 }, rotation: { x: -Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.amberGlass, material: 'acrylic', layer: 0, holes: [{ x: 0, y: 0.48 }, { x: -0.44, y: -0.3 }, { x: 0.44, y: -0.3 }] },
    { id: 't-bot-cap', shape: 'hex', width: 1.92, height: 1.92, thickness: 0.16, position: { x: 0, y: -1.56, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.sageMatte, material: 'matte', layer: 0, holes: [{ x: 0, y: 0.54 }, { x: -0.48, y: -0.34 }, { x: 0.48, y: -0.34 }] },
  );

  return finalizeLevel(5, '精密齿轮塔', '六棱双层塔体结构，需要精准规划色彩收纳顺序', '专家', 9.2, coreParts, plates, SCREW_COLOR_LIST, 505);
}

function buildLevel6(): LevelDefinition {
  const coreParts: CorePartSpec[] = [
    { kind: 'box', position: { x: 0, y: 0, z: 0 }, scale: { x: 1.9, y: 2.1, z: 1.9 }, color: '#1E293B', metalness: 0.68, roughness: 0.3 },
    { kind: 'octaPrism', position: { x: 0, y: 1.48, z: 0 }, scale: { x: 1.05, y: 0.65, z: 1.05 }, color: '#D6A77A', metalness: 0.72, roughness: 0.25 },
    { kind: 'box', position: { x: 0, y: -1.32, z: 0 }, scale: { x: 2.42, y: 0.34, z: 2.42 }, color: '#475569', metalness: 0.5, roughness: 0.4 },
  ];

  const plates: RawPlateDraft[] = [];
  const sideAccents = [STUDIO_PLATE_COLORS.roseGlass, STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.mintGlass, STUDIO_PLATE_COLORS.lavenderGlass];
  const outerAccents = [STUDIO_PLATE_COLORS.amberGlass, STUDIO_PLATE_COLORS.peachGlass, STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.roseGlass];

  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    plates.push(
      { id: `p6-in-${i}`, shape: 'rect', width: 1.84, height: 1.92, thickness: 0.13, position: { x: sin * 1.06, y: 0, z: cos * 1.06 }, rotation: { x: 0, y: angle, z: 0 }, color: STUDIO_PLATE_COLORS.creamMatte, material: 'matte', layer: 2, holes: [{ x: -0.58, y: 0.62 }, { x: 0.58, y: 0.62 }, { x: 0, y: -0.62 }] },
      { id: `p6-mid-${i}`, shape: 'octagon', width: 1.56, height: 1.56, thickness: 0.13, position: { x: sin * 1.26, y: 0, z: cos * 1.26 }, rotation: { x: 0, y: angle, z: 0 }, color: sideAccents[i], material: 'acrylic', layer: 1, holes: [{ x: -0.44, y: -0.34 }, { x: 0.44, y: -0.34 }, { x: 0, y: 0.42 }] },
      { id: `p6-out-${i}`, shape: 'hex', width: 1.18, height: 1.18, thickness: 0.14, position: { x: sin * 1.46, y: 0, z: cos * 1.46 }, rotation: { x: 0, y: angle, z: 0 }, color: outerAccents[i], material: 'acrylic', layer: 0, holes: [{ x: 0, y: 0.34 }, { x: -0.32, y: -0.22 }, { x: 0.32, y: -0.22 }] },
    );
  }

  plates.push(
    { id: 'p6-top-in', shape: 'rect', width: 1.84, height: 1.84, thickness: 0.14, position: { x: 0, y: 1.9, z: 0 }, rotation: { x: -Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.warmOak, material: 'wood', layer: 1, holes: [{ x: -0.56, y: 0.56 }, { x: 0.56, y: 0.56 }, { x: 0, y: -0.56 }] },
    { id: 'p6-top-out', shape: 'octagon', width: 1.38, height: 1.38, thickness: 0.14, position: { x: 0, y: 2.1, z: 0 }, rotation: { x: -Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.amberGlass, material: 'acrylic', layer: 0, holes: [{ x: -0.36, y: -0.28 }, { x: 0.36, y: -0.28 }, { x: 0, y: 0.38 }] },
    { id: 'p6-bot-in', shape: 'rect', width: 2.1, height: 2.1, thickness: 0.14, position: { x: 0, y: -1.58, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.steelMatte, material: 'anodized', layer: 1, holes: [{ x: -0.62, y: 0.62 }, { x: 0.62, y: 0.62 }, { x: 0, y: -0.62 }] },
    { id: 'p6-bot-out', shape: 'hex', width: 1.48, height: 1.48, thickness: 0.14, position: { x: 0, y: -1.78, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, color: STUDIO_PLATE_COLORS.mintGlass, material: 'acrylic', layer: 0, holes: [{ x: 0, y: 0.42 }, { x: -0.38, y: -0.28 }, { x: 0.38, y: -0.28 }] },
  );

  return finalizeLevel(6, '机械神殿', '三层嵌套精密机关，考验全局色彩排布策略', '大师', 9.6, coreParts, plates, SCREW_COLOR_LIST, 606);
}

function buildProceduralLevel(levelNum: number): LevelDefinition {
  const rng = createRng(levelNum * 7919);
  const sides = levelNum % 2 === 1 ? 6 : 4;
  const coreRadius = sides === 6 ? 1.32 : 1.15;

  const coreParts: CorePartSpec[] = [
    { kind: sides === 6 ? 'octaPrism' : 'box', position: { x: 0, y: 0, z: 0 }, scale: { x: coreRadius * 1.45, y: 2.55, z: coreRadius * 1.45 }, color: '#334155', metalness: 0.68, roughness: 0.3 },
    { kind: 'ring', position: { x: 0, y: 0, z: 0 }, rotation: { x: Math.PI / 2, y: 0, z: 0 }, scale: { x: coreRadius * 1.15, y: coreRadius * 1.15, z: 0.22 }, color: '#D6A77A', metalness: 0.72, roughness: 0.25 },
  ];

  const paletteKeys = [STUDIO_PLATE_COLORS.iceBlue, STUDIO_PLATE_COLORS.roseGlass, STUDIO_PLATE_COLORS.amberGlass, STUDIO_PLATE_COLORS.mintGlass, STUDIO_PLATE_COLORS.lavenderGlass, STUDIO_PLATE_COLORS.peachGlass];
  const shapes: PlateShapeKind[] = ['rect', 'octagon', 'hex', 'arch', 'trapezoid'];
  const plates: RawPlateDraft[] = [];

  for (let t = 0; t < 2; t++) {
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
        position: { x: sin * baseDist, y, z: cos * baseDist },
        rotation: { x: 0, y: angle, z: 0 },
        color: STUDIO_PLATE_COLORS.creamMatte,
        material: 'matte',
        layer: 1,
        holes: [{ x: -0.34, y: 0.32 }, { x: 0.34, y: 0.32 }, { x: 0, y: -0.34 }],
      });

      if (t === 0 || i % 2 === 0) {
        plates.push({
          id: `proc-${levelNum}-out-${t}-${i}`,
          shape: shapes[Math.floor(rng() * shapes.length)],
          width: sides === 6 ? 1.02 : 1.24,
          height: 0.98,
          thickness: 0.14,
          position: { x: sin * (baseDist + 0.22), y, z: cos * (baseDist + 0.22) },
          rotation: { x: 0, y: angle, z: 0 },
          color: paletteKeys[(i + t + levelNum) % paletteKeys.length],
          material: 'acrylic',
          layer: 0,
          holes: [{ x: -0.28, y: -0.22 }, { x: 0.28, y: -0.22 }, { x: 0, y: 0.28 }],
        });
      }
    }
  }

  return finalizeLevel(levelNum, `大师工坊 #${levelNum}`, '高密度多层立体拆解挑战', '大师', 9.8, coreParts, plates, SCREW_COLOR_LIST, levelNum * 1337);
}

export function getLevelDefinition(levelId: number): LevelDefinition {
  switch (levelId) {
    case 1: return buildLevel1();
    case 2: return buildLevel2();
    case 3: return buildLevel3();
    case 4: return buildLevel4();
    case 5: return buildLevel5();
    case 6: return buildLevel6();
    default: return buildProceduralLevel(Math.max(7, levelId));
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
