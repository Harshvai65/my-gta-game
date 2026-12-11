import * as THREE from 'three';

/**
 * Handles player ranged shooting (raycast from screen center, tracer beam, muzzle flash,
 * ammo & reload), melee punch [F], and enemy police gunfire tracers.
 */
export function initCombat(scene) {
  const tracers = [];

  // PointLight for brief muzzle flash illumination
  const muzzleLight = new THREE.PointLight(0xffaa33, 0, 14);
  scene.add(muzzleLight);

  const combat = {
    ammo: 50,
    maxAmmo: 50,
    fireCooldown: 0,
    reloadTimer: 0,
    muzzleTimer: 0,

    spawnTracer(start, end, color = 0xffe066) {
      const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95
      });
      const line = new THREE.Line(geo, mat);
      scene.add(line);
      tracers.push({ line, life: 0.09 });
    },

    reset() {
      combat.ammo = combat.maxAmmo;
      combat.reloadTimer = 0;
      combat.fireCooldown = 0;
    }
  };

  combat.updateTracers = (dt) => {
    if (combat.muzzleTimer > 0) {
      combat.muzzleTimer -= dt;
      if (combat.muzzleTimer <= 0) muzzleLight.intensity = 0;
    }

    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / 0.09);
      if (t.life <= 0) {
        scene.remove(t.line);
        t.line.geometry.dispose();
        t.line.material.dispose();
        tracers.splice(i, 1);
      }
    }
  };

  combat.triggerMuzzleFlash = (pos) => {
    muzzleLight.position.copy(pos);
    muzzleLight.intensity = 4.5;
    combat.muzzleTimer = 0.06;
  };

  return combat;
}

export function updateCombat(combat, dt, input, player, camera, npcs, cityData, wanted) {
  combat.updateTracers(dt);

  if (player.isDead || player.inVehicle) return;

  if (combat.fireCooldown > 0) combat.fireCooldown -= dt;

  // Reload [R]
  if (input.consumePress('KeyR') && combat.ammo < combat.maxAmmo && combat.reloadTimer <= 0) {
    combat.reloadTimer = 1.1;
  }

  if (combat.reloadTimer > 0) {
    combat.reloadTimer -= dt;
    if (combat.reloadTimer <= 0) {
      combat.ammo = combat.maxAmmo;
    }
    return;
  }

  // Shoot (Left-Click)
  if (input.consumeClick() && combat.fireCooldown <= 0) {
    if (combat.ammo <= 0) {
      combat.reloadTimer = 1.1;
      return;
    }

    combat.ammo--;
    combat.fireCooldown = 0.16;
    player.aimTimer = 0.55;

    // Raycast from screen center
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    raycaster.far = 90;

    const muzzlePos = player.position
      .clone()
      .add(new THREE.Vector3(0, 1.45, 0));
    combat.triggerMuzzleFlash(muzzlePos);

    // Check hits against living NPCs
    let closestHitDist = 90;
    let hitNPC = null;

    // Clip ray distance against building AABBs so bullets don't pass through walls
    for (const b of cityData.buildingColliders) {
      const box = new THREE.Box3(
        new THREE.Vector3(b.minX, 0, b.minZ),
        new THREE.Vector3(b.maxX, b.height, b.maxZ)
      );
      const hitPt = new THREE.Vector3();
      if (raycaster.ray.intersectBox(box, hitPt)) {
        const d = raycaster.ray.origin.distanceTo(hitPt);
        if (d < closestHitDist) closestHitDist = d;
      }
    }

    for (const npc of npcs) {
      if (npc.isDead) continue;
      // Generous capsule-like sphere around NPC center for responsive shooting
      const npcCenter = npc.position.clone().add(new THREE.Vector3(0, 1.1, 0));
      const sphere = new THREE.Sphere(npcCenter, 0.65);
      const hitPt = new THREE.Vector3();
      if (raycaster.ray.intersectSphere(sphere, hitPt)) {
        const d = raycaster.ray.origin.distanceTo(hitPt);
        if (d < closestHitDist) {
          closestHitDist = d;
          hitNPC = npc;
        }
      }
    }

    const endPoint = raycaster.ray.origin
      .clone()
      .addScaledVector(raycaster.ray.direction, closestHitDist);
    combat.spawnTracer(muzzlePos, endPoint, 0xffe066);

    // Alert nearby pedestrians to gunfire
    for (const npc of npcs) {
      npc.alertViolence(player.position);
    }

    if (hitNPC) {
      const wasAlive = !hitNPC.isDead;
      const knockDir = raycaster.ray.direction.clone().setY(0).normalize().multiplyScalar(5);
      hitNPC.takeDamage(35, knockDir);

      if (wasAlive && hitNPC.isDead) {
        wanted.addHeat(40); // Lethal force
      } else {
        wanted.addHeat(15); // Assault
      }
    }
  }

  // Melee Punch [F]
  if (input.consumePress('KeyF')) {
    player.punchAnimTimer = 0.25;
    const forward = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));

    for (const npc of npcs) {
      if (npc.isDead) continue;
      const toNPC = npc.position.clone().sub(player.position);
      const dist = toNPC.length();
      if (dist < 2.2 && toNPC.normalize().dot(forward) > 0.25) {
        const wasAlive = !npc.isDead;
        npc.takeDamage(25, forward.clone().multiplyScalar(7));
        if (wasAlive && npc.isDead) {
          wanted.addHeat(40);
        } else {
          wanted.addHeat(15);
        }
        break;
      }
    }
  }
}

/**
 * Callback invoked by police AI when firing at the player.
 */
export function handlePoliceShot(combat, cop, player) {
  const start = cop.position.clone().add(new THREE.Vector3(0, 1.4, 0));
  const target = player.position.clone().add(new THREE.Vector3(0, 1.2, 0));

  // Slight accuracy spread
  target.x += (Math.random() - 0.5) * 1.4;
  target.z += (Math.random() - 0.5) * 1.4;

  combat.spawnTracer(start, target, 0xff4d4d);

  // 65% hit chance when in range
  if (Math.random() < 0.65) {
    player.takeDamage(player.inVehicle ? 5 : 10);
  }
}