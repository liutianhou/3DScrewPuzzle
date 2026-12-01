import {
  Color,
  Layers,
  Material,
  Mesh,
  MeshRenderer,
  Node,
  primitives,
  Quat,
  utils,
  Vec3,
} from 'cc';
import { eulerXYZToQuat } from './levels';
import { hexToColor, SCREW_COLORS } from './palette';
import type { CorePartSpec, PlateMaterialKind, PlateShapeKind, PlateSpec, ScrewColorId } from './types';

export interface CocosSharedMeshes {
  screwHeadMesh: Mesh;
  screwDomeMesh: Mesh;
  screwWasherMesh: Mesh;
  screwShankMesh: Mesh;
  screwSlotMesh: Mesh;
  beaconRingMesh: Mesh;
  holeRingMesh: Mesh;
  sparkMesh: Mesh;
}

export function createStandardMaterial(
  color: Color,
  roughness: number,
  metallic: number,
  transparent = false,
): Material {
  const mat = new Material();
  mat.initialize({
    effectName: 'builtin-standard',
    technique: transparent ? 1 : 0,
  });
  mat.setProperty('albedo', color);
  mat.setProperty('roughness', roughness);
  mat.setProperty('metallic', metallic);
  return mat;
}

export function createSharedMeshes(): CocosSharedMeshes {
  const screwHeadMesh = utils.MeshUtils.createMesh(
    primitives.cylinder(0.185, 0.195, 0.11, { radialSegments: 20, heightSegments: 1, capped: true }),
  );
  const screwDomeMesh = utils.MeshUtils.createMesh(
    primitives.sphere(0.17, { segments: 16 }),
  );
  const screwWasherMesh = utils.MeshUtils.createMesh(
    primitives.cylinder(0.22, 0.23, 0.036, { radialSegments: 20, heightSegments: 1, capped: true }),
  );
  const screwShankMesh = utils.MeshUtils.createMesh(
    primitives.cylinder(0.082, 0.068, 0.44, { radialSegments: 12, heightSegments: 1, capped: true }),
  );
  const screwSlotMesh = utils.MeshUtils.createMesh(
    primitives.box({ width: 0.19, height: 0.046, length: 0.034 }),
  );
  const beaconRingMesh = utils.MeshUtils.createMesh(
    primitives.torus(0.255, 0.025, { radialSegments: 10, tubularSegments: 24 }),
  );
  const holeRingMesh = utils.MeshUtils.createMesh(
    primitives.cylinder(0.115, 0.115, 0.02, { radialSegments: 16, heightSegments: 1, capped: true }),
  );
  const sparkMesh = utils.MeshUtils.createMesh(
    primitives.box({ width: 0.09, height: 0.09, length: 0.09 }),
  );

  return {
    screwHeadMesh,
    screwDomeMesh,
    screwWasherMesh,
    screwShankMesh,
    screwSlotMesh,
    beaconRingMesh,
    holeRingMesh,
    sparkMesh,
  };
}

/** Build a custom extruded 2D convex polygon mesh centered at origin along Z axis */
function createExtrudedPolygonMesh(points2D: Array<[number, number]>, thickness: number): Mesh {
  const n = points2D.length;
  const hz = thickness * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  // Front face (+Z)
  const frontCenterIdx = positions.length / 3;
  positions.push(0, 0, hz);
  normals.push(0, 0, 1);
  for (let i = 0; i < n; i++) {
    positions.push(points2D[i][0], points2D[i][1], hz);
    normals.push(0, 0, 1);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.push(frontCenterIdx, frontCenterIdx + 1 + i, frontCenterIdx + 1 + next);
  }

  // Back face (-Z)
  const backCenterIdx = positions.length / 3;
  positions.push(0, 0, -hz);
  normals.push(0, 0, -1);
  for (let i = 0; i < n; i++) {
    positions.push(points2D[i][0], points2D[i][1], -hz);
    normals.push(0, 0, -1);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.push(backCenterIdx, backCenterIdx + 1 + next, backCenterIdx + 1 + i);
  }

  // Side walls
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const [x0, y0] = points2D[i];
    const [x1, y1] = points2D[next];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;

    const base = positions.length / 3;
    positions.push(x0, y0, hz, x1, y1, hz, x1, y1, -hz, x0, y0, -hz);
    normals.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0);
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  return utils.MeshUtils.createMesh({
    positions,
    normals,
    indices,
  });
}

function getPolygonOutline(kind: PlateShapeKind, width: number, height: number): Array<[number, number]> {
  const hw = width * 0.5;
  const hh = height * 0.5;

  if (kind === 'hex') {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      pts.push([Math.cos(a) * hw, Math.sin(a) * hh]);
    }
    return pts;
  }

  if (kind === 'octagon') {
    const cx = hw * 0.35;
    const cy = hh * 0.35;
    return [
      [-hw + cx, -hh],
      [hw - cx, -hh],
      [hw, -hh + cy],
      [hw, hh - cy],
      [hw - cx, hh],
      [-hw + cx, hh],
      [-hw, hh - cy],
      [-hw, -hh + cy],
    ];
  }

  if (kind === 'trapezoid') {
    const topHalf = hw * 0.72;
    return [
      [-hw, -hh],
      [hw, -hh],
      [topHalf, hh],
      [-topHalf, hh],
    ];
  }

  if (kind === 'arch') {
    const pts: Array<[number, number]> = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh * 0.15],
    ];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const a = (i * Math.PI) / segs;
      pts.push([Math.cos(a) * hw, hh * 0.15 + Math.sin(a) * (hh * 0.85)]);
    }
    return pts;
  }

  // Chamfered rectangle
  const r = Math.min(0.14, hw * 0.25, hh * 0.25);
  return [
    [-hw + r, -hh],
    [hw - r, -hh],
    [hw, -hh + r],
    [hw, hh - r],
    [hw - r, hh],
    [-hw + r, hh],
    [-hw, hh - r],
    [-hw, -hh + r],
  ];
}

function attachMesh(parent: Node, name: string, mesh: Mesh, material: Material): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.DEFAULT;
  const mr = n.addComponent(MeshRenderer);
  mr.mesh = mesh;
  mr.setMaterial(material, 0);
  parent.addChild(n);
  return n;
}

/** Build a composite 6-part 3D screw aligned along local +Z */
export function createScrewNode(
  screwId: string,
  colorId: ScrewColorId,
  meshes: CocosSharedMeshes,
): { node: Node; headMat: Material; beaconNode: Node } {
  const theme = SCREW_COLORS[colorId];
  const root = new Node(`Screw-${screwId}`);
  root.layer = Layers.Enum.DEFAULT;

  const headMat = createStandardMaterial(hexToColor(theme.hex), 0.24, 0.55, false);
  const washerMat = createStandardMaterial(hexToColor(theme.darkHex), 0.34, 0.72, false);
  const shankMat = createStandardMaterial(new Color(215, 224, 234, 255), 0.26, 0.88, false);
  const slotMat = createStandardMaterial(new Color(28, 38, 54, 255), 0.65, 0.35, false);
  const beaconMat = createStandardMaterial(new Color(250, 204, 21, 255), 0.2, 0.1, false);

  // Cylinders in Cocos are Y-up, so rotate +90deg around X to align with +Z
  const rotToZ = new Quat();
  Quat.fromAxisAngle(rotToZ, Vec3.UNIT_X, Math.PI * 0.5);

  const head = attachMesh(root, 'Head', meshes.screwHeadMesh, headMat);
  head.setPosition(0, 0, 0.055);
  head.setRotation(rotToZ);

  const dome = attachMesh(root, 'Dome', meshes.screwDomeMesh, headMat);
  dome.setPosition(0, 0, 0.085);
  dome.setScale(1.0, 1.0, 0.48);

  const washer = attachMesh(root, 'Washer', meshes.screwWasherMesh, washerMat);
  washer.setPosition(0, 0, -0.012);
  washer.setRotation(rotToZ);

  const shank = attachMesh(root, 'Shank', meshes.screwShankMesh, shankMat);
  shank.setPosition(0, 0, -0.22);
  shank.setRotation(rotToZ);

  const slotH = attachMesh(root, 'SlotH', meshes.screwSlotMesh, slotMat);
  slotH.setPosition(0, 0, 0.155);

  const slotV = attachMesh(root, 'SlotV', meshes.screwSlotMesh, slotMat);
  slotV.setPosition(0, 0, 0.155);
  const rot90Z = new Quat();
  Quat.fromAxisAngle(rot90Z, Vec3.UNIT_Z, Math.PI * 0.5);
  slotV.setRotation(rot90Z);

  const beaconNode = attachMesh(root, 'Beacon', meshes.beaconRingMesh, beaconMat);
  beaconNode.setPosition(0, 0, 0.17);
  beaconNode.setRotation(rotToZ);
  beaconNode.active = false;

  return { node: root, headMat, beaconNode };
}

function getPlateMaterialParams(kind: PlateMaterialKind): {
  roughness: number;
  metallic: number;
  alpha: number;
} {
  if (kind === 'acrylic') return { roughness: 0.18, metallic: 0.05, alpha: 200 };
  if (kind === 'anodized') return { roughness: 0.36, metallic: 0.65, alpha: 255 };
  if (kind === 'wood') return { roughness: 0.7, metallic: 0.02, alpha: 255 };
  return { roughness: 0.5, metallic: 0.06, alpha: 255 };
}

/** Build a 3D plate node with machined hole sockets and transparent/opaque PBR material */
export function createPlateNode(
  spec: PlateSpec,
  meshes: CocosSharedMeshes,
): { node: Node; material: Material; baseColor: Color; baseAlpha: number } {
  const root = new Node(`Plate-${spec.id}`);
  root.layer = Layers.Enum.DEFAULT;
  root.setPosition(spec.position.x, spec.position.y, spec.position.z);
  root.setRotation(eulerXYZToQuat(spec.rotation.x, spec.rotation.y, spec.rotation.z));

  const params = getPlateMaterialParams(spec.material);
  const baseColor = hexToColor(spec.color, params.alpha);
  // Use transparent technique for all plates so X-ray translucency toggles seamlessly at runtime
  const material = createStandardMaterial(baseColor.clone(), params.roughness, params.metallic, true);

  const outline = getPolygonOutline(spec.shape, spec.width, spec.height);
  const plateMesh = createExtrudedPolygonMesh(outline, spec.thickness);
  attachMesh(root, 'Body', plateMesh, material);

  // Recessed machined hole collars on outer surface
  const holeMat = createStandardMaterial(new Color(45, 58, 78, 220), 0.55, 0.6, true);
  const rotToZ = new Quat();
  Quat.fromAxisAngle(rotToZ, Vec3.UNIT_X, Math.PI * 0.5);
  for (let i = 0; i < spec.holes.length; i++) {
    const h = spec.holes[i];
    const holeNode = attachMesh(root, `Hole-${i}`, meshes.holeRingMesh, holeMat);
    holeNode.setPosition(h.x, h.y, spec.thickness * 0.5 + 0.002);
    holeNode.setRotation(rotToZ);
  }

  return { node: root, material, baseColor, baseAlpha: params.alpha };
}

/** Build the composite inner core chassis of a level */
export function createCoreChassisNode(parts: CorePartSpec[]): Node {
  const root = new Node('CoreChassis');
  root.layer = Layers.Enum.DEFAULT;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    let mesh: Mesh;
    if (p.kind === 'cylinder') {
      mesh = utils.MeshUtils.createMesh(
        primitives.cylinder(p.scale.x * 0.5, p.scale.z * 0.5, p.scale.y, { radialSegments: 24 }),
      );
    } else if (p.kind === 'octaPrism') {
      mesh = utils.MeshUtils.createMesh(
        primitives.cylinder(p.scale.x * 0.5, p.scale.z * 0.5, p.scale.y, { radialSegments: 6 }),
      );
    } else if (p.kind === 'cone') {
      mesh = utils.MeshUtils.createMesh(
        primitives.cone(p.scale.x * 0.5, p.scale.y, { radialSegments: 24 }),
      );
    } else if (p.kind === 'ring') {
      mesh = utils.MeshUtils.createMesh(
        primitives.torus(p.scale.x * 0.5, p.scale.z * 0.3, { radialSegments: 12, tubularSegments: 28 }),
      );
    } else {
      mesh = utils.MeshUtils.createMesh(
        primitives.box({ width: p.scale.x, height: p.scale.y, length: p.scale.z }),
      );
    }

    const mat = createStandardMaterial(
      hexToColor(p.color),
      p.roughness ?? 0.38,
      p.metalness ?? 0.5,
      false,
    );
    const n = attachMesh(root, `CorePart-${i}`, mesh, mat);
    n.setPosition(p.position.x, p.position.y, p.position.z);
    if (p.rotation) {
      n.setRotation(eulerXYZToQuat(p.rotation.x, p.rotation.y, p.rotation.z));
    }
  }

  return root;
}

/** Build a clean architectural studio turntable pedestal below the 3D puzzle */
export function createPedestalNode(): Node {
  const root = new Node('StudioPedestal');
  root.layer = Layers.Enum.DEFAULT;

  const discMesh = utils.MeshUtils.createMesh(
    primitives.cylinder(2.65, 2.78, 0.14, { radialSegments: 48 }),
  );
  const discMat = createStandardMaterial(new Color(214, 224, 236, 255), 0.72, 0.12, false);
  attachMesh(root, 'Disc', discMesh, discMat);

  const trimMesh = utils.MeshUtils.createMesh(
    primitives.torus(2.68, 0.035, { radialSegments: 10, tubularSegments: 48 }),
  );
  const trimMat = createStandardMaterial(new Color(148, 163, 184, 255), 0.32, 0.65, false);
  const trim = attachMesh(root, 'Trim', trimMesh, trimMat);
  trim.setPosition(0, 0.075, 0);

  return root;
}
