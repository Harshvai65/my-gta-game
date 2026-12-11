import * as THREE from 'three';
import { buildCity } from './city.js';

/**
 * Sets up the Three.js scene, gradient sky dome, distance fog, hemisphere + directional
 * sunlight with shadows, and builds the procedural city.
 */
export function initWorld(scene) {
  // Atmospheric fog hides world edges smoothly
  const fogColor = new THREE.Color(0x9ec5e6);
  scene.background = fogColor;
  scene.fog = new THREE.FogExp2(0x9ec5e6, 0.0042);

  // Gradient Sky Dome
  const skyGeo = new THREE.SphereGeometry(450, 24, 16);
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 16;
  skyCanvas.height = 256;
  const ctx = skyCanvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1e4e8c');
  grad.addColorStop(0.45, '#5da3dc');
  grad.addColorStop(0.55, '#b8dcf5');
  grad.addColorStop(1.0, '#dceaf7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);

  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Hemisphere ambient fill (sky blue + warm asphalt bounce)
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b4252, 0.85);
  hemiLight.position.set(0, 80, 0);
  scene.add(hemiLight);

  // Sun DirectionalLight with real-time shadows
  const sunLight = new THREE.DirectionalLight(0xfff5e4, 1.85);
  sunLight.position.set(95, 140, 75);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 420;
  const d = 175;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const cityData = buildCity(scene);

  return {
    sunLight,
    cityData
  };
}

export function updateWorld(world, focusPos) {
  // Keep shadow frustum centered near the player/vehicle for crisp shadows everywhere
  world.sunLight.position.set(focusPos.x + 95, 140, focusPos.z + 75);
  world.sunLight.target.position.copy(focusPos);
}