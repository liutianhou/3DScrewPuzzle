import * as THREE from 'three';
import { SCREW_COLORS } from './palette';
import type { CorePartSpec, PlateMaterialKind, PlateShapeKind, PlateSpec, ScrewColorId } from './types';

export interface MaterialBank {
  screwHeadMats: Record<ScrewColorId, THREE.MeshPhysicalMaterial>;
  screwWasherMats: Record<ScrewColorId, THREE.MeshStandardMaterial>;
  screwShankMat: THREE.MeshStandardMaterial;
  screwSlotMat: THREE.MeshStandardMaterial;
  brushedTexture: THREE.CanvasTexture;
  frostedRoughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/** Generate a crisp brushed-metal micro-grain CanvasTexture (linear data map for roughness/bump) */
function createBrushedMetalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const v = 185 + Math.floor(Math.sin(y * 0.7) * 14 + (Math.random() - 0.5) * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Subtle frosted-acrylic micro-speckle roughness texture */
function createFrostedTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const val = 195 + Math.floor((Math.random() - 0.5) * 36);
    img.data[i] = val;
    img.data[i + 1] = val;
    img.data[i + 2] = val;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Create procedural studio contact-shadow radial canvas texture */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  grad.addColorStop(0, 'rgba(20, 32, 52, 0.34)');
  grad.addColorStop(0.55, 'rgba(20, 32, 52, 0.14)');
  grad.addColorStop(1, 'rgba(20, 32, 52, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Create studio workbench turntable ring texture */
export function createPedestalRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Subtle architectural precision dial rings
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(71, 85, 105, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(256, 256, 178, 0, Math.PI * 2);
  ctx.stroke();

  // Degree tick marks around outer perimeter
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI * 2) / 72;
    const isMajor = i % 6 === 0;
    const r0 = isMajor ? 206 : 214;
    const r1 = 224;
    ctx.strokeStyle = isMajor ? 'rgba(51, 65, 85, 0.34)' : 'rgba(71, 85, 105, 0.16)';
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
    ctx.lineTo(256 + Math.cos(a) * r1, 256 + Math.sin(a) * r1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createMaterialBank(maxAnisotropy: number): MaterialBank {
  const brushedTexture = createBrushedMetalTexture(maxAnisotropy);
  const frostedRoughnessMap = createFrostedTexture(maxAnisotropy);

  const screwHeadMats = {} as Record<ScrewColorId, THREE.MeshPhysicalMaterial>;
  const screwWasherMats = {} as Record<ScrewColorId, THREE.MeshStandardMaterial>;

  (Object.keys(SCREW_COLORS) as ScrewColorId[]).forEach((cid) => {
    const theme = SCREW_COLORS[cid];
    screwHeadMats[cid] = new THREE.MeshPhysicalMaterial({
      color: theme.threeHex,
      metalness: 0.48,
      roughness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      roughnessMap: brushedTexture,
    });
    screwWasherMats[cid] = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme.darkHex),
      metalness: 0.72,
      roughness: 0.34,
    });
  });

  const screwShankMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    metalness: 0.88,
    roughness: 0.26,
    roughnessMap: brushedTexture,
  });

  const screwSlotMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.4,
    roughness: 0.65,
  });

  return {
    screwHeadMats,
    screwWasherMats,
    screwShankMat,
    screwSlotMat,
    brushedTexture,
    frostedRoughnessMap,
    dispose: () => {
      Object.values(screwHeadMats).forEach((m) => m.dispose());
      Object.values(screwWasherMats).forEach((m) => m.dispose());
      screwShankMat.dispose();
      screwSlotMat.dispose();
      brushedTexture.dispose();
      frostedRoughnessMap.dispose();
    },
  };
}

/** Shared reusable geometries for every screw (minimal draw calls, crisp multi-part silhouette) */
export interface SharedScrewGeometries {
  headGeo: THREE.LatheGeometry;
  washerGeo: THREE.CylinderGeometry;
  shankGeo: THREE.LatheGeometry;
  slotBarGeo: THREE.BoxGeometry;
  hitProxyGeo: THREE.SphereGeometry;
  beaconRingGeo: THREE.RingGeometry;
  dispose: () => void;
}

export function createSharedScrewGeometries(): SharedScrewGeometries {
  // Chamfered domed pan-head profile via LatheGeometry (axis = +Y, later rotated to +Z)
  const headPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.185, 0.0),
    new THREE.Vector2(0.195, 0.03),
    new THREE.Vector2(0.19, 0.09),
    new THREE.Vector2(0.15, 0.14),
    new THREE.Vector2(0.09, 0.155),
    new THREE.Vector2(0.0, 0.158),
  ];
  const headGeo = new THREE.LatheGeometry(headPoints, 24);
  headGeo.rotateX(Math.PI / 2); // Align screw axis along +Z

  // Knurled/anodized collar washer right beneath the head
  const washerGeo = new THREE.CylinderGeometry(0.22, 0.23, 0.036, 24);
  washerGeo.rotateX(Math.PI / 2);

  // Threaded metallic shank extending along -Z (into the plate & core)
  const shankPoints: THREE.Vector2[] = [new THREE.Vector2(0.0, -0.44), new THREE.Vector2(0.045, -0.41)];
  for (let i = 0; i < 7; i++) {
    const y0 = -0.39 + i * 0.055;
    shankPoints.push(new THREE.Vector2(0.088, y0));
    shankPoints.push(new THREE.Vector2(0.064, y0 + 0.028));
  }
  shankPoints.push(new THREE.Vector2(0.082, 0.01));
  const shankGeo = new THREE.LatheGeometry(shankPoints, 16);
  shankGeo.rotateX(Math.PI / 2);

  // Phillips cross slot bar
  const slotBarGeo = new THREE.BoxGeometry(0.19, 0.046, 0.032);

  // Generous invisible hit sphere for forgiving mobile/mouse clicking
  const hitProxyGeo = new THREE.SphereGeometry(0.27, 12, 12);

  // Golden hint / hover ring
  const beaconRingGeo = new THREE.RingGeometry(0.22, 0.28, 28);

  return {
    headGeo,
    washerGeo,
    shankGeo,
    slotBarGeo,
    hitProxyGeo,
    beaconRingGeo,
    dispose: () => {
      headGeo.dispose();
      washerGeo.dispose();
      shankGeo.dispose();
      slotBarGeo.dispose();
      hitProxyGeo.dispose();
      beaconRingGeo.dispose();
    },
  };
}

/** Build a composite 6-part 3D screw (local +Z points outward from head) */
export function createScrewGroup(
  screwId: string,
  colorId: ScrewColorId,
  geos: SharedScrewGeometries,
  mats: MaterialBank,
): {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  headMesh: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.name = `screw-${screwId}`;

  // Clone material per screw so individual hover/blocked emissive feedback works cleanly
  const headMat = mats.screwHeadMats[colorId].clone();
  const headMesh = new THREE.Mesh(geos.headGeo, headMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  group.add(headMesh);

  const washerMesh = new THREE.Mesh(geos.washerGeo, mats.screwWasherMats[colorId]);
  washerMesh.position.z = -0.012;
  washerMesh.castShadow = true;
  group.add(washerMesh);

  const shankMesh = new THREE.Mesh(geos.shankGeo, mats.screwShankMat);
  group.add(shankMesh);

  // Phillips '+' cross-slot embedded slightly proud on crown
  const slotH = new THREE.Mesh(geos.slotBarGeo, mats.screwSlotMat);
  slotH.position.z = 0.148;
  group.add(slotH);

  const slotV = new THREE.Mesh(geos.slotBarGeo, mats.screwSlotMat);
  slotV.rotation.z = Math.PI / 2;
  slotV.position.z = 0.148;
  group.add(slotV);

  // Subtle hover / hint halo ring
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const beaconMesh = new THREE.Mesh(geos.beaconRingGeo, beaconMat);
  beaconMesh.position.z = 0.175;
  group.add(beaconMesh);

  // Invisible raycast hit proxy on layer 1 (and default 0 off so raycaster targets cleanly)
  const hitMesh = new THREE.Mesh(
    geos.hitProxyGeo,
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.z = 0.08;
  hitMesh.userData = { screwId };
  group.add(hitMesh);

  return { group, hitMesh, beaconMesh, headMesh };
}

/** Build a 2D THREE.Shape for a plate perimeter */
function buildPlateOutlineShape(
  shapeKind: PlateShapeKind,
  width: number,
  height: number,
  cornerRadius = 0.16,
): THREE.Shape {
  const hw = width / 2;
  const hh = height / 2;
  const shape = new THREE.Shape();

  if (shapeKind === 'rect') {
    const r = Math.min(cornerRadius, hw * 0.45, hh * 0.45);
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return shape;
  }

  if (shapeKind === 'hex') {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      const x = Math.cos(a) * hw;
      const y = Math.sin(a) * hh;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return shape;
  }

  if (shapeKind === 'octagon') {
    const cutX = hw * 0.36;
    const cutY = hh * 0.36;
    const pts: Array<[number, number]> = [
      [-hw + cutX, -hh],
      [hw - cutX, -hh],
      [hw, -hh + cutY],
      [hw, hh - cutY],
      [hw - cutX, hh],
      [-hw + cutX, hh],
      [-hw, hh - cutY],
      [-hw, -hh + cutY],
    ];
    pts.forEach(([x, y], idx) => (idx === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
    shape.closePath();
    return shape;
  }

  if (shapeKind === 'trapezoid') {
    const topHalf = hw * 0.72;
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(topHalf, hh);
    shape.lineTo(-topHalf, hh);
    shape.closePath();
    return shape;
  }

  if (shapeKind === 'arch') {
    const archStart = hh * 0.15;
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, archStart);
    shape.absarc(0, archStart, hw, 0, Math.PI, false);
    shape.lineTo(-hw, -hh);
    return shape;
  }

  // 'fin' fallback
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw * 0.35, hh);
  shape.lineTo(-hw, hh * 0.5);
  shape.closePath();
  return shape;
}

/** Build a beveled 3D extruded plate with genuine circular holes punched for every screw */
export function createPlateGroup(
  spec: PlateSpec,
  mats: MaterialBank,
  isSoftwareGl: boolean,
): {
  group: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  edgeLine: THREE.LineSegments;
  baseOpacity: number;
} {
  const shape = buildPlateOutlineShape(spec.shape, spec.width, spec.height, spec.cornerRadius);

  // Punch actual circular screw holes into the plate geometry
  for (const h of spec.holes) {
    const holePath = new THREE.Path();
    holePath.absarc(h.x, h.y, 0.115, 0, Math.PI * 2, true);
    shape.holes.push(holePath);
  }

  const bevelSize = 0.032;
  const bevelThickness = 0.028;
  const innerDepth = Math.max(0.04, spec.thickness - bevelThickness * 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
    curveSegments: 16,
  });
  // Center extrusion around Z = 0 so +thickness/2 is exact outer surface
  geo.translate(0, 0, -innerDepth / 2);
  geo.computeVertexNormals();

  const material = createPlateMaterial(spec.color, spec.material, mats, isSoftwareGl);
  const baseOpacity = material.opacity;

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { plateId: spec.id };

  // Crisp subtle edge highlight so frosted translucent plates separate cleanly from inner layers
  const edgeGeo = new THREE.EdgesGeometry(geo, 32);
  const edgeColor = spec.material === 'acrylic' ? 0xffffff : 0x334155;
  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: spec.material === 'acrylic' ? 0.42 : 0.2,
  });
  const edgeLine = new THREE.LineSegments(edgeGeo, edgeMat);

  const group = new THREE.Group();
  group.name = `plate-${spec.id}`;
  group.position.set(spec.position.x, spec.position.y, spec.position.z);
  group.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z, 'XYZ');
  group.add(mesh);
  group.add(edgeLine);

  return { group, mesh, material, edgeLine, baseOpacity };
}

function createPlateMaterial(
  hexColor: string,
  kind: PlateMaterialKind,
  mats: MaterialBank,
  isSoftwareGl: boolean,
): THREE.MeshPhysicalMaterial {
  const color = new THREE.Color(hexColor);
  if (kind === 'acrylic') {
    return new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.04,
      roughness: 0.16,
      roughnessMap: mats.frostedRoughnessMap,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: isSoftwareGl ? 0.8 : 0.78,
      depthWrite: true,
    });
  }
  if (kind === 'anodized') {
    return new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.65,
      roughness: 0.36,
      roughnessMap: mats.brushedTexture,
      clearcoat: 0.3,
      transparent: false,
      opacity: 1,
    });
  }
  if (kind === 'wood') {
    return new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.02,
      roughness: 0.68,
      roughnessMap: mats.brushedTexture,
      transparent: false,
      opacity: 1,
    });
  }
  // matte polymer
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.06,
    roughness: 0.48,
    clearcoat: 0.15,
    transparent: false,
    opacity: 1,
  });
}

/** Build the composite multi-part core chassis of a level */
export function createCoreChassisGroup(parts: CorePartSpec[], mats: MaterialBank): THREE.Group {
  const group = new THREE.Group();
  group.name = 'core-chassis';

  for (const p of parts) {
    let geo: THREE.BufferGeometry;
    if (p.kind === 'cylinder') {
      geo = new THREE.CylinderGeometry(p.scale.x * 0.5, p.scale.z * 0.5, p.scale.y, 28);
    } else if (p.kind === 'octaPrism') {
      geo = new THREE.CylinderGeometry(p.scale.x * 0.5, p.scale.z * 0.5, p.scale.y, 6);
    } else if (p.kind === 'cone') {
      geo = new THREE.ConeGeometry(p.scale.x * 0.5, p.scale.y, 28);
    } else if (p.kind === 'ring') {
      geo = new THREE.TorusGeometry(p.scale.x * 0.5, p.scale.z * 0.32, 14, 36);
    } else {
      geo = new THREE.BoxGeometry(p.scale.x, p.scale.y, p.scale.z);
    }

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.color),
      metalness: p.metalness ?? 0.5,
      roughness: p.roughness ?? 0.38,
      roughnessMap: mats.brushedTexture,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.position.x, p.position.y, p.position.z);
    if (p.rotation) {
      mesh.rotation.set(p.rotation.x, p.rotation.y, p.rotation.z, 'XYZ');
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}
