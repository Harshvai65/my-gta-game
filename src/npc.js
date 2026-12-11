import * as THREE from 'three';
import { resolveCircleCollisions, hasLineOfSight } from './city.js';

const PED_SHIRT_COLORS = [
  0xf43f5e, 0x8b5cf6, 0x10b981, 0xf59e0b, 0xec4899, 0x14b8a6, 0xeab308, 0x6366f1
];

/**
 * Manages 34 pedestrians + 8+ police officers with a Finite State Machine:
 * - Pedestrian states: 'WALK' | 'FLEE' | 'DEAD'
 * - Police states: 'PATROL' | 'CHASE' | 'DEAD'
 * Dynamically spawns extra police reinforcements when wanted level >= 3 stars.
 */
export function initNPCs(scene, cityData) {
  const npcs = [];
  const { pedestrianWaypoints } = cityData;

  // Shared geometries & materials for crisp performance across 45+ NPCs
  const torsoGeo = new THREE.BoxGeometry(0.6, 0.82, 0.32);
  const headGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const limbGeo = new THREE.BoxGeometry(0.18, 0.72, 0.18);
  const hatGeo = new THREE.CylinderGeometry(0.24, 0.26, 0.12, 10);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0ac69, roughness: 0.75 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
  const copMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 });
  const copPantsMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });

  function createNPC(type, spawnPos) {
    const isCop = type === 'police';
    const root = new THREE.Group();
    root.position.copy(spawnPos);
    root.position.y = 0;

    const shirtMat = isCop
      ? copMat
      : new THREE.MeshStandardMaterial({
          color: PED_SHIRT_COLORS[Math.floor(Math.random() * PED_SHIRT_COLORS.length)],
          roughness: 0.7
        });

    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    torso.position.y = 1.22;
    torso.castShadow = true;
    root.add(torso);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.88;
    head.castShadow = true;
    root.add(head);

    if (isCop) {
      const hat = new THREE.Mesh(hatGeo, copPantsMat);
      hat.position.y = 2.08;
      root.add(hat);
    }

    const leftLeg = new THREE.Mesh(limbGeo, isCop ? copPantsMat : pantsMat);
    leftLeg.position.set(0.16, 0.44, 0);
    leftLeg.castShadow = true;
    root.add(leftLeg);

    const rightLeg = new THREE.Mesh(limbGeo, isCop ? copPantsMat : pantsMat);
    rightLeg.position.set(-0.16, 0.44, 0);
    rightLeg.castShadow = true;
    root.add(rightLeg);

    scene.add(root);

    const targetWp =
      pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];

    const npc = {
      type,
      mesh: root,
      leftLeg,
      rightLeg,
      position: root.position,
      velocity: new THREE.Vector3(),
      state: isCop ? 'PATROL' : 'WALK',
      health: isCop ? 75 : 40,
      isDead: false,
      deadTimer: 0,
      waypoint: targetWp.clone(),
      walkPhase: Math.random() * Math.PI * 2,
      shootCooldown: 0.8 + Math.random() * 0.8,
      panicTimer: 0,

      takeDamage(amount, knockbackVec) {
        if (npc.isDead) return;
        npc.health -= amount;
        if (knockbackVec) {
          npc.velocity.add(knockbackVec);
        }
        if (npc.health <= 0) {
          npc.health = 0;
          npc.isDead = true;
          npc.state = 'DEAD';
          npc.deadTimer = 8.0;
          root.rotation.x = Math.PI / 2;
          root.position.y = 0.25;
        } else if (!isCop) {
          npc.state = 'FLEE';
          npc.panicTimer = 8.0;
        }
      },

      alertViolence(sourcePos) {
        if (npc.isDead || isCop) return;
        if (npc.position.distanceTo(sourcePos) < 28) {
          npc.state = 'FLEE';
          npc.panicTimer = 7.5;
        }
      }
    };

    npcs.push(npc);
    return npc;
  }

  // Spawn 34 Pedestrians on sidewalk waypoints
  for (let i = 0; i < 34; i++) {
    const wp = pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
    createNPC('pedestrian', wp);
  }

  // Spawn 9 Police Officers
  for (let i = 0; i < 9; i++) {
    const wp = pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
    createNPC('police', wp);
  }

  return {
    list: npcs,
    spawnReinforcement() {
      // Pick a waypoint 35..65m away from player
      const wp = pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
      createNPC('police', wp);
    }
  };
}

export function updateNPCs(npcSystem, dt, player, cityData, wanted, onPoliceShoot) {
  const npcs = npcSystem.list;
  const { pedestrianWaypoints } = cityData;
  let anyPoliceSeePlayer = false;
  let activePoliceCount = 0;

  for (let i = npcs.length - 1; i >= 0; i--) {
    const npc = npcs[i];

    if (npc.isDead) {
      npc.deadTimer -= dt;
      npc.position.addScaledVector(npc.velocity, dt);
      npc.velocity.multiplyScalar(Math.exp(-6 * dt));
      if (npc.deadTimer <= 0) {
        npc.mesh.parent?.remove(npc.mesh);
        npcs.splice(i, 1);
        // Respawn a fresh pedestrian to keep the city lively
        if (npc.type === 'pedestrian') {
          const wp =
            pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
          npc.mesh.rotation.set(0, 0, 0);
          npc.position.set(wp.x, 0, wp.z);
          npc.health = 40;
          npc.isDead = false;
          npc.state = 'WALK';
          npc.velocity.set(0, 0, 0);
          npc.mesh.parent || player.mesh.parent?.add(npc.mesh);
          npcs.push(npc);
        }
      }
      continue;
    }

    const distToPlayer = npc.position.distanceTo(player.position);

    if (npc.type === 'pedestrian') {
      // FSM Transitions for Pedestrians
      if (wanted.stars >= 3 && distToPlayer < 35) {
        npc.state = 'FLEE';
        npc.panicTimer = 4.0;
      }

      if (npc.state === 'FLEE') {
        npc.panicTimer -= dt;
        if (npc.panicTimer <= 0 && wanted.stars < 3) {
          npc.state = 'WALK';
        }
      }

      const desiredDir = new THREE.Vector3();
      let moveSpeed = 2.6;

      if (npc.state === 'FLEE') {
        desiredDir.subVectors(npc.position, player.position).setY(0).normalize();
        moveSpeed = 6.2;
      } else {
        // Walk toward current sidewalk waypoint
        desiredDir.subVectors(npc.waypoint, npc.position).setY(0);
        if (desiredDir.length() < 1.5) {
          const nextWp =
            pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
          npc.waypoint.copy(nextWp);
        } else {
          desiredDir.normalize();
        }
      }

      npc.velocity.x = THREE.MathUtils.lerp(npc.velocity.x, desiredDir.x * moveSpeed, 8 * dt);
      npc.velocity.z = THREE.MathUtils.lerp(npc.velocity.z, desiredDir.z * moveSpeed, 8 * dt);
      npc.position.addScaledVector(npc.velocity, dt);
      resolveCircleCollisions(npc.position, 0.4, cityData);

      if (desiredDir.lengthSq() > 0.01) {
        npc.mesh.rotation.y = Math.atan2(desiredDir.x, desiredDir.z);
      }

      // Leg swing
      npc.walkPhase += dt * moveSpeed * 2.4;
      const swing = Math.sin(npc.walkPhase) * 0.55;
      npc.leftLeg.rotation.x = swing;
      npc.rightLeg.rotation.x = -swing;
    } else {
      // Police FSM: PATROL vs CHASE
      activePoliceCount++;

      if (wanted.stars > 0 && !player.isDead) {
        npc.state = 'CHASE';
      } else {
        npc.state = 'PATROL';
      }

      const desiredDir = new THREE.Vector3();
      let moveSpeed = 3.2;

      if (npc.state === 'CHASE') {
        const canSee =
          distToPlayer < 55 && hasLineOfSight(npc.position, player.position, cityData);
        if (canSee) {
          anyPoliceSeePlayer = true;
        }

        desiredDir.subVectors(player.position, npc.position).setY(0);
        const stopDist = canSee ? 11.0 : 2.0;

        if (desiredDir.length() > stopDist) {
          desiredDir.normalize();
          moveSpeed = wanted.stars >= 3 ? 7.6 : 6.4;
        } else {
          desiredDir.set(0, 0, 0);
          moveSpeed = 0;
        }

        // Face player when in chase range
        const lookVec = new THREE.Vector3()
          .subVectors(player.position, npc.position)
          .setY(0);
        if (lookVec.lengthSq() > 0.01) {
          npc.mesh.rotation.y = Math.atan2(lookVec.x, lookVec.z);
        }

        // Shoot at player when within range and line-of-sight
        if (canSee && distToPlayer < 32) {
          npc.shootCooldown -= dt;
          if (npc.shootCooldown <= 0) {
            npc.shootCooldown = Math.max(0.45, 1.35 - wanted.stars * 0.16);
            onPoliceShoot(npc, player);
          }
        }
      } else {
        // Patrol between waypoints
        desiredDir.subVectors(npc.waypoint, npc.position).setY(0);
        if (desiredDir.length() < 1.5) {
          const nextWp =
            pedestrianWaypoints[Math.floor(Math.random() * pedestrianWaypoints.length)];
          npc.waypoint.copy(nextWp);
        } else {
          desiredDir.normalize();
        }
        if (desiredDir.lengthSq() > 0.01) {
          npc.mesh.rotation.y = Math.atan2(desiredDir.x, desiredDir.z);
        }
      }

      npc.velocity.x = THREE.MathUtils.lerp(npc.velocity.x, desiredDir.x * moveSpeed, 8 * dt);
      npc.velocity.z = THREE.MathUtils.lerp(npc.velocity.z, desiredDir.z * moveSpeed, 8 * dt);
      npc.position.addScaledVector(npc.velocity, dt);
      resolveCircleCollisions(npc.position, 0.42, cityData);

      npc.walkPhase += dt * (moveSpeed + 0.5) * 2.2;
      const swing = moveSpeed > 0.2 ? Math.sin(npc.walkPhase) * 0.6 : 0;
      npc.leftLeg.rotation.x = swing;
      npc.rightLeg.rotation.x = -swing;
    }
  }

  // Coordinate reinforcements at 3+ stars (target up to 14 active cops)
  const desiredCops = wanted.stars >= 3 ? 9 + (wanted.stars - 2) * 2 : 9;
  if (activePoliceCount < desiredCops && Math.random() < dt * 0.6) {
    npcSystem.spawnReinforcement();
  }

  return anyPoliceSeePlayer;
}