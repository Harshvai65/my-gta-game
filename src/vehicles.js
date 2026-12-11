import * as THREE from 'three';
import { resolveCircleCollisions } from './city.js';

const CAR_SPAWNS = [
  { x: 14, z: 0, heading: 0, color: 0xe63946, name: 'Inferno GT' },
  { x: -14, z: 25, heading: Math.PI / 2, color: 0xfbbf24, name: 'Taxi Cab' },
  { x: 50, z: -50, heading: Math.PI, color: 0x3b82f6, name: 'Banshee' },
  { x: -50, z: -50, heading: -Math.PI / 2, color: 0x10b981, name: 'Sabre' },
  { x: 50, z: 50, heading: 0, color: 0xf8fafc, name: 'Cruiser' }
];

/**
 * Creates 5 procedural cars (chassis, cabin, headlights, 4 rotating wheels)
 * and implements 2D arcade bicycle/drift vehicle physics + NPC hit detection.
 */
export function initVehicles(scene) {
  const vehicles = [];

  for (const spec of CAR_SPAWNS) {
    const group = new THREE.Group();
    group.position.set(spec.x, 0, spec.z);
    group.rotation.y = spec.heading;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.3,
      metalness: 0.45
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.15,
      metalness: 0.8
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.85
    });

    // Lower chassis
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.68, 4.3), bodyMat);
    chassis.position.y = 0.65;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);

    // Cabin roof
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.58, 2.2), glassMat);
    cabin.position.set(0, 1.24, -0.2);
    cabin.castShadow = true;
    group.add(cabin);

    // Headlights
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const hlLeft = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.08), lightMat);
    hlLeft.position.set(0.68, 0.68, 2.16);
    const hlRight = hlLeft.clone();
    hlRight.position.x = -0.68;
    group.add(hlLeft, hlRight);

    // 4 Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 12);
    wheelGeo.rotateZ(Math.PI / 2);

    const wheelOffsets = [
      [1.05, 0.42, 1.35],
      [-1.05, 0.42, 1.35],
      [1.05, 0.42, -1.35],
      [-1.05, 0.42, -1.35]
    ];
    const wheels = wheelOffsets.map(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      group.add(w);
      return w;
    });

    scene.add(group);

    vehicles.push({
      name: spec.name,
      mesh: group,
      wheels,
      position: group.position,
      heading: spec.heading,
      velocity: new THREE.Vector3(), // World-space XZ velocity
      speed: 0, // Signed forward speed
      driver: null,
      radius: 1.75
    });
  }

  return vehicles;
}

export function updateVehicles(vehicles, dt, input, player, cityData, npcs, wanted) {
  // Handle Enter / Exit vehicle with [E]
  if (!player.isDead && input.consumePress('KeyE')) {
    if (player.inVehicle) {
      // Exit vehicle to the left side
      const car = player.inVehicle;
      const exitOffset = new THREE.Vector3(
        Math.cos(car.heading) * 2.3,
        0,
        -Math.sin(car.heading) * 2.3
      );
      player.position.copy(car.position).add(exitOffset);
      player.position.y = 0;
      resolveCircleCollisions(player.position, player.radius, cityData);
      car.driver = null;
      player.inVehicle = null;
    } else {
      // Find closest vehicle within 3.6m
      let nearest = null;
      let bestDist = 3.6;
      for (const car of vehicles) {
        const d = player.position.distanceTo(car.position);
        if (d < bestDist) {
          bestDist = d;
          nearest = car;
        }
      }
      if (nearest) {
        nearest.driver = player;
        player.inVehicle = nearest;
        // Grand Theft Auto adds +20 heat!
        wanted.addHeat(20);
      }
    }
  }

  // Update driving physics for each car
  for (const car of vehicles) {
    const forward = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
    const right = new THREE.Vector3(Math.cos(car.heading), 0, -Math.sin(car.heading));

    // Decompose world velocity into car-local forward and lateral components
    let forwardSpeed = car.velocity.dot(forward);
    let lateralSpeed = car.velocity.dot(right);

    if (car.driver === player && !player.isDead) {
      const accelInput = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
      const steerInput = (input.isDown('KeyA') ? 1 : 0) - (input.isDown('KeyD') ? 1 : 0);
      const handbrake = input.isDown('Space');

      const engineForce = 34.0;
      const brakeForce = 46.0;
      const maxSpeed = 32.0;
      const maxReverse = -13.0;

      if (accelInput > 0) {
        forwardSpeed += engineForce * dt;
      } else if (accelInput < 0) {
        if (forwardSpeed > 1.0) {
          forwardSpeed -= brakeForce * dt; // Braking
        } else {
          forwardSpeed -= engineForce * 0.65 * dt; // Reverse
        }
      } else {
        // Rolling resistance
        forwardSpeed *= Math.pow(0.35, dt);
      }

      if (handbrake) {
        forwardSpeed *= Math.pow(0.18, dt);
      }

      forwardSpeed = Math.max(maxReverse, Math.min(maxSpeed, forwardSpeed));

      // Speed-sensitive steering (reverses naturally when backing up)
      const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 7.5);
      const reverseSign = forwardSpeed >= -0.1 ? 1 : -1;
      const turnRate = (handbrake ? 2.85 : 2.25) * speedFactor * reverseSign;
      car.heading += steerInput * turnRate * dt;

      // Lateral tire grip: high grip normally, low grip on handbrake for drifting!
      const grip = handbrake ? 2.2 : 8.5;
      lateralSpeed *= Math.exp(-grip * dt);
    } else {
      // Unoccupied car slows down quickly
      forwardSpeed *= Math.exp(-5.0 * dt);
      lateralSpeed *= Math.exp(-8.0 * dt);
    }

    // Reconstruct world velocity from updated forward + lateral components
    const newForward = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
    const newRight = new THREE.Vector3(Math.cos(car.heading), 0, -Math.sin(car.heading));

    car.velocity
      .copy(newForward)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(newRight, lateralSpeed);

    const prevPos = car.position.clone();
    car.position.addScaledVector(car.velocity, dt);

    // Building & world border collision
    resolveCircleCollisions(car.position, car.radius, cityData);

    // Dampen velocity if wall pushed the car back
    const actualMove = car.position.clone().sub(prevPos);
    if (dt > 0.0001) {
      const actualVel = actualMove.divideScalar(dt);
      car.velocity.lerp(actualVel, 0.55);
    }

    car.speed = forwardSpeed;
    car.mesh.rotation.y = car.heading;

    // Spin wheels proportionally to forward speed
    const wheelSpin = (forwardSpeed * dt) / 0.42;
    for (const w of car.wheels) {
      w.rotation.x += wheelSpin;
    }

    // Vehicular impact against NPCs
    if (Math.abs(forwardSpeed) > 5.5) {
      for (const npc of npcs) {
        if (npc.isDead) continue;
        const dist = car.position.distanceTo(npc.position);
        if (dist < 2.2) {
          npc.takeDamage(100, car.velocity.clone().normalize().multiplyScalar(14));
          if (car.driver === player) {
            wanted.addHeat(30);
          }
        }
      }
    }
  }
}

/**
 * Returns the nearest enterable car if the player is on foot and within range.
 */
export function getNearbyVehicle(player, vehicles) {
  if (player.inVehicle || player.isDead) return null;
  let nearest = null;
  let bestDist = 3.6;
  for (const car of vehicles) {
    const d = player.position.distanceTo(car.position);
    if (d < bestDist) {
      bestDist = d;
      nearest = car;
    }
  }
  return nearest;
}