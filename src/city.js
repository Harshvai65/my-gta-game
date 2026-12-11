import * as THREE from 'three';

export const CITY_CONFIG = {
  worldSize: 360,
  halfWorld: 180,
  blockSize: 36,
  roadWidth: 14,
  sidewalkWidth: 3.2,
  gridCount: 7 // 7x7 blocks => 8 roads per axis
};

/**
 * Generates a tileable procedural asphalt + lane-marking texture on an offscreen canvas.
 */
function createAsphaltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Dark asphalt base
  ctx.fillStyle = '#23262b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle mineral grain
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 25 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${shade},${shade},${shade + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dashed road guidelines
  ctx.strokeStyle = 'rgba(235, 195, 65, 0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 18]);
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(24, 24);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Generates a procedural building facade window texture so InstancedMesh buildings
 * look rich without extra draw calls.
 */
function createBuildingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#d8dee9';
  ctx.fillRect(0, 0, 256, 512);

  const cols = 6;
  const rows = 14;
  const padX = 10;
  const padY = 8;
  const winW = (256 - padX * (cols + 1)) / cols;
  const winH = (512 - padY * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = Math.random() > 0.68;
      ctx.fillStyle = lit ? '#fef08a' : '#1e293b';
      const x = padX + c * (winW + padX);
      const y = padY + r * (winH + padY);
      ctx.fillRect(x, y, winW, winH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Deterministic pseudo-random helper so city layout and spawn points align reliably.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the ground plane, road grid, sidewalks, instanced buildings, streetlights,
 * trees, and returns AABB colliders + road/sidewalk waypoints.
 */
export function buildCity(scene) {
  const rand = mulberry32(42069);
  const { worldSize, blockSize, roadWidth, sidewalkWidth, gridCount } = CITY_CONFIG;
  const cellPitch = blockSize + roadWidth; // 50 units per cell
  const totalSpan = gridCount * cellPitch + roadWidth; // 364
  const startCoord = -totalSpan / 2;

  // 1. Ground plane (asphalt)
  const groundGeo = new THREE.PlaneGeometry(worldSize + 80, worldSize + 80);
  const groundMat = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(),
    roughness: 0.9,
    metalness: 0.05
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 2. Road lane markings (instanced white dashes along road centers)
  const roadCenters = [];
  for (let i = 0; i <= gridCount; i++) {
    roadCenters.push(startCoord + roadWidth / 2 + i * cellPitch);
  }

  const dashMatrices = [];
  const dummy = new THREE.Object3D();

  for (const rx of roadCenters) {
    for (let z = startCoord + 4; z < -startCoord - 4; z += 8) {
      dummy.position.set(rx, 0.02, z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(0.35, 3.2, 1);
      dummy.updateMatrix();
      dashMatrices.push(dummy.matrix.clone());
    }
  }
  for (const rz of roadCenters) {
    for (let x = startCoord + 4; x < -startCoord - 4; x += 8) {
      dummy.position.set(x, 0.02, rz);
      dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      dummy.scale.set(0.35, 3.2, 1);
      dummy.updateMatrix();
      dashMatrices.push(dummy.matrix.clone());
    }
  }

  const dashGeo = new THREE.PlaneGeometry(1, 1);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashMatrices.length);
  dashMatrices.forEach((m, idx) => dashInst.setMatrixAt(idx, m));
  scene.add(dashInst);

  // 3. City blocks: raised sidewalks, buildings (InstancedMesh), streetlights, trees
  const buildingColliders = [];
  const buildingSpecs = [];
  const sidewalkMatrices = [];
  const poleMatrices = [];
  const lampMatrices = [];
  const trunkMatrices = [];
  const foliageMatrices = [];
  const pedestrianWaypoints = [];

  const palette = [
    0x7c8b99, 0x9aa5b1, 0x64748b, 0xb89f8d, 0x8d99ae, 0xa3b18a, 0x7f5539, 0x5c6b73
  ];

  for (let gx = 0; gx < gridCount; gx++) {
    for (let gz = 0; gz < gridCount; gz++) {
      const blockMinX = startCoord + roadWidth + gx * cellPitch;
      const blockMinZ = startCoord + roadWidth + gz * cellPitch;
      const blockCenterX = blockMinX + blockSize / 2;
      const blockCenterZ = blockMinZ + blockSize / 2;

      // Raised sidewalk slab
      dummy.position.set(blockCenterX, 0.12, blockCenterZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(blockSize, 0.24, blockSize);
      dummy.updateMatrix();
      sidewalkMatrices.push(dummy.matrix.clone());

      // Sidewalk corner waypoints for pedestrian AI
      const wpInset = 1.6;
      const corners = [
        [blockMinX + wpInset, blockMinZ + wpInset],
        [blockMinX + blockSize - wpInset, blockMinZ + wpInset],
        [blockMinX + blockSize - wpInset, blockMinZ + blockSize - wpInset],
        [blockMinX + wpInset, blockMinZ + blockSize - wpInset]
      ];
      for (const [wx, wz] of corners) {
        pedestrianWaypoints.push(new THREE.Vector3(wx, 0.24, wz));
      }

      // Leave center block (3, 3) as an open downtown plaza / spawn park
      const isCentralPlaza = gx === 3 && gz === 3;

      if (!isCentralPlaza) {
        // Subdivide each block into 2x2 lots for varied skyline
        const innerSize = blockSize - sidewalkWidth * 2;
        const subLot = innerSize / 2;
        const lotStartX = blockMinX + sidewalkWidth;
        const lotStartZ = blockMinZ + sidewalkWidth;

        for (let lx = 0; lx < 2; lx++) {
          for (let lz = 0; lz < 2; lz++) {
            // 15% chance of open courtyard lot
            if (rand() < 0.15) continue;

            const pad = 1.0 + rand() * 1.2;
            const w = subLot - pad * 2;
            const d = subLot - pad * 2;
            const isDowntown = Math.abs(gx - 3) <= 1 && Math.abs(gz - 3) <= 1;
            const h = isDowntown
              ? 18 + rand() * 34
              : 10 + rand() * 20;

            const cx = lotStartX + lx * subLot + subLot / 2;
            const cz = lotStartZ + lz * subLot + subLot / 2;

            const colorHex = palette[Math.floor(rand() * palette.length)];
            buildingSpecs.push({ x: cx, z: cz, w, h, d, color: colorHex });

            buildingColliders.push({
              minX: cx - w / 2,
              maxX: cx + w / 2,
              minZ: cz - d / 2,
              maxZ: cz + d / 2,
              height: h
            });
          }
        }
      } else {
        // Trees inside central plaza
        const plazaOffsets = [-10, 0, 10];
        for (const ox of plazaOffsets) {
          for (const oz of plazaOffsets) {
            if (Math.abs(ox) < 4 && Math.abs(oz) < 4) continue;
            addTree(blockCenterX + ox, blockCenterZ + oz, 0.24);
          }
        }
      }

      // Streetlights at two opposite sidewalk corners per block
      addStreetlight(blockMinX + 1.2, blockMinZ + 1.2);
      addStreetlight(blockMinX + blockSize - 1.2, blockMinZ + blockSize - 1.2);

      // Perimeter trees on other two corners
      if (rand() > 0.35) {
        addTree(blockMinX + blockSize - 1.5, blockMinZ + 1.5, 0.24);
      }
      if (rand() > 0.35) {
        addTree(blockMinX + 1.5, blockMinZ + blockSize - 1.5, 0.24);
      }
    }
  }

  function addStreetlight(x, z) {
    dummy.position.set(x, 3.2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMatrices.push(dummy.matrix.clone());

    dummy.position.set(x, 6.3, z);
    dummy.updateMatrix();
    lampMatrices.push(dummy.matrix.clone());
  }

  function addTree(x, z, baseY) {
    dummy.position.set(x, baseY + 1.4, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    dummy.position.set(x, baseY + 4.0, z);
    dummy.updateMatrix();
    foliageMatrices.push(dummy.matrix.clone());
  }

  // Sidewalks InstancedMesh
  const sidewalkGeo = new THREE.BoxGeometry(1, 1, 1);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x8a929a,
    roughness: 0.85
  });
  const sidewalkInst = new THREE.InstancedMesh(
    sidewalkGeo,
    sidewalkMat,
    sidewalkMatrices.length
  );
  sidewalkInst.receiveShadow = true;
  sidewalkMatrices.forEach((m, i) => sidewalkInst.setMatrixAt(i, m));
  scene.add(sidewalkInst);

  // Buildings InstancedMesh
  const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  const buildingMat = new THREE.MeshStandardMaterial({
    map: createBuildingTexture(),
    roughness: 0.65,
    metalness: 0.15
  });
  const buildingInst = new THREE.InstancedMesh(
    buildingGeo,
    buildingMat,
    buildingSpecs.length
  );
  buildingInst.castShadow = true;
  buildingInst.receiveShadow = true;

  const tempColor = new THREE.Color();
  buildingSpecs.forEach((b, i) => {
    dummy.position.set(b.x, b.h / 2 + 0.24, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    buildingInst.setMatrixAt(i, dummy.matrix);

    tempColor.setHex(b.color);
    buildingInst.setColorAt(i, tempColor);
  });
  buildingInst.instanceMatrix.needsUpdate = true;
  if (buildingInst.instanceColor) buildingInst.instanceColor.needsUpdate = true;
  scene.add(buildingInst);

  // Streetlight Poles & Bulbs InstancedMesh
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, metalness: 0.6 });
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
  poleInst.castShadow = true;
  poleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
  scene.add(poleInst);

  const lampGeo = new THREE.BoxGeometry(0.65, 0.25, 0.65);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, lampMatrices.length);
  lampMatrices.forEach((m, i) => lampInst.setMatrixAt(i, m));
  scene.add(lampInst);

  // Trees (Cylinder trunk + Cone foliage) InstancedMesh
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2.8, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMatrices.length);
  trunkInst.castShadow = true;
  trunkMatrices.forEach((m, i) => trunkInst.setMatrixAt(i, m));
  scene.add(trunkInst);

  const foliageGeo = new THREE.ConeGeometry(1.9, 4.4, 7);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2f6f3e, roughness: 0.8 });
  const foliageInst = new THREE.InstancedMesh(
    foliageGeo,
    foliageMat,
    foliageMatrices.length
  );
  foliageInst.castShadow = true;
  foliageMatrices.forEach((m, i) => foliageInst.setMatrixAt(i, m));
  scene.add(foliageInst);

  return {
    buildingColliders,
    pedestrianWaypoints,
    roadCenters,
    halfWorld: CITY_CONFIG.halfWorld
  };
}

/**
 * Resolves circle-vs-AABB collisions against all buildings and clamps to world bounds.
 * Pushing along the shallowest penetration axis allows smooth wall sliding.
 */
export function resolveCircleCollisions(position, radius, cityData) {
  const { buildingColliders, halfWorld } = cityData;

  for (let i = 0; i < buildingColliders.length; i++) {
    const b = buildingColliders[i];
    const closestX = Math.max(b.minX, Math.min(position.x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(position.z, b.maxZ));

    const dx = position.x - closestX;
    const dz = position.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const overlap = radius - dist;
        position.x += (dx / dist) * overlap;
        position.z += (dz / dist) * overlap;
      } else {
        // Fallback if center is strictly inside box
        const penLeft = Math.abs(position.x - b.minX);
        const penRight = Math.abs(b.maxX - position.x);
        const penTop = Math.abs(position.z - b.minZ);
        const penBottom = Math.abs(b.maxZ - position.z);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);

        if (minPen === penLeft) position.x = b.minX - radius;
        else if (minPen === penRight) position.x = b.maxX + radius;
        else if (minPen === penTop) position.z = b.minZ - radius;
        else position.z = b.maxZ + radius;
      }
    }
  }

  // World boundary clamp
  const bound = halfWorld - radius;
  position.x = Math.max(-bound, Math.min(bound, position.x));
  position.z = Math.max(-bound, Math.min(bound, position.z));
}

/**
 * Checks if a line segment in XZ intersects any building AABB (used for police line-of-sight).
 */
export function hasLineOfSight(posA, posB, cityData) {
  const { buildingColliders } = cityData;
  const x1 = posA.x;
  const z1 = posA.z;
  const x2 = posB.x;
  const z2 = posB.z;
  const dx = x2 - x1;
  const dz = z2 - z1;

  for (let i = 0; i < buildingColliders.length; i++) {
    const b = buildingColliders[i];
    let t0 = 0;
    let t1 = 1;

    const checks = [
      [-dx, x1 - b.minX],
      [dx, b.maxX - x1],
      [-dz, z1 - b.minZ],
      [dz, b.maxZ - z1]
    ];

    let intersects = true;
    for (let c = 0; c < 4; c++) {
      const p = checks[c][0];
      const q = checks[c][1];
      if (Math.abs(p) < 1e-6) {
        if (q < 0) {
          intersects = false;
          break;
        }
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) {
            intersects = false;
            break;
          }
          if (r > t0) t0 = r;
        } else {
          if (r < t0) {
            intersects = false;
            break;
          }
          if (r < t1) t1 = r;
        }
      }
    }

    if (intersects && t0 <= t1) {
      return false;
    }
  }

  return true;
}