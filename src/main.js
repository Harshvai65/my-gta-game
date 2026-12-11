import * as THREE from 'three';
import { initInput } from './input.js';
import { initWorld, updateWorld } from './world.js';
import { initPlayer, updatePlayer } from './player.js';
import { initCamera, updateCamera } from './camera.js';
import { initVehicles, updateVehicles, getNearbyVehicle } from './vehicles.js';
import { initWanted, updateWanted } from './wanted.js';
import { initNPCs, updateNPCs } from './npc.js';
import { initCombat, updateCombat, handlePoliceShot } from './combat.js';
import { initUI, updateUI, renderMinimap } from './ui.js';

const canvas = document.getElementById('game-canvas');

// Renderer setup with shadow maps
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();

// Initialize game subsystems
const input = initInput(canvas);
const world = initWorld(scene);
const player = initPlayer(scene);
const camState = initCamera(window.innerWidth / window.innerHeight);
const vehicles = initVehicles(scene);
const wanted = initWanted();
const npcSystem = initNPCs(scene, world.cityData);
const combat = initCombat(scene);
const ui = initUI(scene);

// Handle window resize
window.addEventListener('resize', () => {
  camState.camera.aspect = window.innerWidth / window.innerHeight;
  camState.camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastTime = performance.now();

function gameLoop(now) {
  requestAnimationFrame(gameLoop);

  // Clamp delta time to max 0.05s to prevent physics tunneling on tab switch
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // Handle respawn after WASTED timer finishes
  if (player.isDead && player.respawnTimer <= 0) {
    player.respawn();
    wanted.reset();
    combat.reset();
  }

  // Update simulation
  updatePlayer(player, dt, input, camState.yaw, world.cityData);
  updateVehicles(vehicles, dt, input, player, world.cityData, npcSystem.list, wanted);
  updateCamera(camState, dt, input, player);
  updateWorld(world, player.position);

  const policeSeePlayer = updateNPCs(
    npcSystem,
    dt,
    player,
    world.cityData,
    wanted,
    (cop, targetPlayer) => handlePoliceShot(combat, cop, targetPlayer)
  );

  updateWanted(wanted, dt, policeSeePlayer);
  updateCombat(
    combat,
    dt,
    input,
    player,
    camState.camera,
    npcSystem.list,
    world.cityData,
    wanted
  );

  const nearbyVehicle = getNearbyVehicle(player, vehicles);
  updateUI(ui, player, combat, wanted, nearbyVehicle);

  // 1. Main 3D camera pass
  renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  renderer.clear();
  renderer.render(scene, camState.camera);

  // 2. Top-left orthographic minimap pass
  renderMinimap(renderer, scene, ui, player, vehicles, npcSystem.list);

  // Clear one-shot input flags for next frame
  input.endFrame();
}

requestAnimationFrame(gameLoop);