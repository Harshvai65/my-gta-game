import * as THREE from 'three';

/**
 * Third-person orbit & follow camera that smoothly tracks either the player on foot
 * or the active vehicle, supporting mouse orbit and scroll-wheel zoom.
 */
export function initCamera(aspect) {
  const camera = new THREE.PerspectiveCamera(62, aspect, 0.2, 650);

  return {
    camera,
    yaw: 0,
    pitch: 0.28,
    distance: 7.5,
    currentLookAt: new THREE.Vector3(0, 1.5, 0)
  };
}

export function updateCamera(camState, dt, input, player) {
  const { camera } = camState;

  // Mouse orbit
  const sensitivity = 0.0026;
  camState.yaw -= input.mouseDeltaX * sensitivity;
  camState.pitch += input.mouseDeltaY * sensitivity;
  camState.pitch = Math.max(-0.15, Math.min(1.18, camState.pitch));

  // Scroll zoom
  if (input.wheelDelta !== 0) {
    camState.distance += input.wheelDelta * 0.85;
    const minDist = player.inVehicle ? 5.5 : 3.2;
    const maxDist = player.inVehicle ? 18.0 : 14.0;
    camState.distance = Math.max(minDist, Math.min(maxDist, camState.distance));
  }

  // Target point & distance adjust automatically when driving
  const target = new THREE.Vector3();
  let effectiveDist = camState.distance;

  if (player.inVehicle) {
    const car = player.inVehicle;
    target.copy(car.position).add(new THREE.Vector3(0, 1.6, 0));
    effectiveDist = Math.max(camState.distance, 9.2);

    // Gently auto-align camera behind vehicle when player isn't actively moving mouse
    if (Math.abs(input.mouseDeltaX) < 1 && Math.abs(car.speed) > 2) {
      const behindCarYaw = car.heading + Math.PI;
      camState.yaw = lerpAngle(camState.yaw, behindCarYaw, 1.8 * dt);
    }
  } else {
    target.copy(player.position).add(new THREE.Vector3(0, 1.75, 0));
  }

  camState.currentLookAt.lerp(target, Math.min(1, 14 * dt));

  const horizDist = effectiveDist * Math.cos(camState.pitch);
  const vertDist = effectiveDist * Math.sin(camState.pitch);

  const desiredPos = new THREE.Vector3(
    camState.currentLookAt.x + Math.sin(camState.yaw) * horizDist,
    Math.max(0.6, camState.currentLookAt.y + vertDist),
    camState.currentLookAt.z + Math.cos(camState.yaw) * horizDist
  );

  camera.position.lerp(desiredPos, Math.min(1, 16 * dt));
  camera.lookAt(camState.currentLookAt);
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}