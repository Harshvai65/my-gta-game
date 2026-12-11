import * as THREE from 'three';
import { resolveCircleCollisions } from './city.js';

const SPAWN_POS = new THREE.Vector3(0, 0.24, 0);

/**
 * Builds a stylized humanoid character from primitives (torso, head, arms, legs)
 * and manages walking, sprinting, jumping, limb swing animation, and health.
 */
export function initPlayer(scene) {
  const root = new THREE.Group();
  root.position.copy(SPAWN_POS);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.65 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.85, 0.34), shirtMat);
  torso.position.y = 1.25;
  torso.castShadow = true;
  root.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), skinMat);
  head.position.y = 1.94;
  head.castShadow = true;
  root.add(head);

  // Sunglasses visor for flair
  const glasses = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.08, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.2 })
  );
  glasses.position.set(0, 1.96, 0.2);
  root.add(glasses);

  // Helper to create limbs pivoting cleanly from shoulders/hips
  function makeLimb(w, h, d, mat, offsetY) {
    const pivot = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.y = offsetY;
    mesh.castShadow = true;
    pivot.add(mesh);
    return pivot;
  }

  const leftArm = makeLimb(0.2, 0.72, 0.2, skinMat, -0.32);
  leftArm.position.set(0.46, 1.62, 0);
  root.add(leftArm);

  const rightArm = makeLimb(0.2, 0.72, 0.2, skinMat, -0.32);
  rightArm.position.set(-0.46, 1.62, 0);
  root.add(rightArm);

  // Simple pistol prop in right hand
  const gun = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.14, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.7, roughness: 0.3 })
  );
  gun.position.set(0, -0.64, 0.14);
  rightArm.add(gun);

  const leftLeg = makeLimb(0.24, 0.82, 0.24, pantsMat, -0.4);
  leftLeg.position.set(0.18, 0.84, 0);
  root.add(leftLeg);

  const rightLeg = makeLimb(0.24, 0.82, 0.24, pantsMat, -0.4);
  rightLeg.position.set(-0.18, 0.84, 0);
  root.add(rightLeg);

  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.34), shoeMat);
  leftShoe.position.set(0, -0.78, 0.05);
  leftLeg.add(leftShoe);

  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.34), shoeMat);
  rightShoe.position.set(0, -0.78, 0.05);
  rightLeg.add(rightShoe);

  scene.add(root);

  const player = {
    mesh: root,
    position: root.position,
    velocity: new THREE.Vector3(),
    yaw: 0,
    radius: 0.45,
    grounded: true,
    health: 100,
    maxHealth: 100,
    isDead: false,
    respawnTimer: 0,
    inVehicle: null,
    walkCycle: 0,
    punchAnimTimer: 0,
    aimTimer: 0,

    takeDamage(amount) {
      if (player.isDead) return;
      player.health = Math.max(0, player.health - amount);
      const flash = document.getElementById('damage-flash');
      if (flash) {
        flash.style.opacity = '1';
        setTimeout(() => {
          flash.style.opacity = '0';
        }, 120);
      }
      if (player.health <= 0) {
        player.isDead = true;
        player.respawnTimer = 3.0;
        root.rotation.x = -Math.PI / 2;
        root.position.y = 0.35;
      }
    },

    respawn() {
      player.isDead = false;
      player.health = player.maxHealth;
      player.inVehicle = null;
      root.visible = true;
      root.rotation.set(0, 0, 0);
      root.position.copy(SPAWN_POS);
      player.velocity.set(0, 0, 0);
    }
  };

  return player;
}

export function updatePlayer(player, dt, input, cameraYaw, cityData) {
  if (player.isDead) {
    player.respawnTimer -= dt;
    return;
  }

  // While driving, hide character mesh and sync position to vehicle
  if (player.inVehicle) {
    player.mesh.visible = false;
    player.position.copy(player.inVehicle.position);
    return;
  }
  player.mesh.visible = true;

  // Camera-relative horizontal basis vectors
  const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
  const right = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));

  const moveDir = new THREE.Vector3();
  if (input.isDown('KeyW')) moveDir.add(forward);
  if (input.isDown('KeyS')) moveDir.sub(forward);
  if (input.isDown('KeyD')) moveDir.add(right);
  if (input.isDown('KeyA')) moveDir.sub(right);

  const isMoving = moveDir.lengthSq() > 0.001;
  if (isMoving) {
    moveDir.normalize();
  }

  const sprinting = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
  const speed = sprinting ? 12.5 : 7.0;

  player.velocity.x = moveDir.x * speed;
  player.velocity.z = moveDir.z * speed;

  // Jump & gravity
  const groundY = 0.0;
  if (input.consumePress('Space') && player.grounded) {
    player.velocity.y = 9.2;
    player.grounded = false;
  }

  player.velocity.y -= 24.0 * dt;
  player.position.addScaledVector(player.velocity, dt);

  if (player.position.y <= groundY) {
    player.position.y = groundY;
    player.velocity.y = 0;
    player.grounded = true;
  }

  // Smooth wall-sliding AABB collision
  resolveCircleCollisions(player.position, player.radius, cityData);

  // Face movement direction, or face camera aim direction when shooting
  if (player.aimTimer > 0) {
    player.aimTimer -= dt;
    const targetYaw = cameraYaw + Math.PI;
    player.yaw = lerpAngle(player.yaw, targetYaw, 18 * dt);
  } else if (isMoving) {
    const targetYaw = Math.atan2(moveDir.x, moveDir.z);
    player.yaw = lerpAngle(player.yaw, targetYaw, 14 * dt);
  }
  player.mesh.rotation.y = player.yaw;

  // Procedural limb-swing animation
  const [torso, , , leftArm, rightArm, leftLeg, rightLeg] = player.mesh.children;
  if (isMoving && player.grounded) {
    player.walkCycle += dt * (sprinting ? 14 : 9.5);
    const swing = Math.sin(player.walkCycle) * (sprinting ? 0.85 : 0.55);
    leftLeg.rotation.x = swing;
    rightLeg.rotation.x = -swing;
    leftArm.rotation.x = -swing * 0.85;
    rightArm.rotation.x = player.aimTimer > 0 ? -Math.PI / 2 : swing * 0.85;
    torso.position.y = 1.25 + Math.abs(Math.cos(player.walkCycle)) * 0.05;
  } else {
    leftLeg.rotation.x *= 0.8;
    rightLeg.rotation.x *= 0.8;
    leftArm.rotation.x *= 0.8;
    rightArm.rotation.x =
      player.aimTimer > 0 ? -Math.PI / 2 : rightArm.rotation.x * 0.8;
  }

  // Melee punch animation
  if (player.punchAnimTimer > 0) {
    player.punchAnimTimer -= dt;
    rightArm.rotation.x = -Math.PI * 0.65;
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}