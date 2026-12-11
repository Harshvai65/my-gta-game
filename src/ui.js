import * as THREE from 'three';

/**
 * Manages the HTML HUD (health bar, ammo counter, wanted stars, heat bar, context prompts,
 * WASTED screen) and renders a live top-down OrthographicCamera minimap in the top-left corner.
 */
export function initUI(scene) {
  // Orthographic top-down radar camera
  const viewHalf = 58;
  const minimapCam = new THREE.OrthographicCamera(
    -viewHalf,
    viewHalf,
    viewHalf,
    -viewHalf,
    1,
    250
  );
  minimapCam.position.set(0, 120, 0);
  minimapCam.up.set(0, 0, -1); // North (-Z) is up on radar
  minimapCam.lookAt(0, 0, 0);

  // Layer 1 icons visible ONLY to the minimap camera (so giant dots don't appear in 3D view)
  minimapCam.layers.enable(1);

  const markerGeo = new THREE.CircleGeometry(2.4, 12);
  markerGeo.rotateX(-Math.PI / 2);

  const playerBlip = new THREE.Mesh(
    markerGeo,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  playerBlip.layers.set(1);
  scene.add(playerBlip);

  // Pool of blips for cars & police
  const carBlips = [];
  const copBlips = [];
  const carBlipMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const copBlipMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(markerGeo, carBlipMat);
    m.layers.set(1);
    scene.add(m);
    carBlips.push(m);
  }
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(markerGeo, copBlipMat);
    m.layers.set(1);
    scene.add(m);
    copBlips.push(m);
  }

  // Fade out controls legend after 10 seconds
  const legend = document.getElementById('controls-legend');
  if (legend) {
    setTimeout(() => {
      legend.classList.add('fade-out');
    }, 10000);
  }

  return {
    minimapCam,
    playerBlip,
    carBlips,
    copBlips,
    els: {
      healthFill: document.getElementById('health-bar-fill'),
      healthText: document.getElementById('health-text'),
      ammoDisplay: document.getElementById('ammo-display'),
      heatFill: document.getElementById('heat-bar-fill'),
      stars: Array.from(document.querySelectorAll('#stars-row .star')),
      promptBanner: document.getElementById('prompt-banner'),
      wastedOverlay: document.getElementById('wasted-overlay')
    }
  };
}

export function updateUI(ui, player, combat, wanted, nearbyVehicle) {
  const { els } = ui;

  // Health
  const hpPct = Math.max(0, (player.health / player.maxHealth) * 100);
  els.healthFill.style.width = `${hpPct}%`;
  els.healthFill.style.background =
    hpPct > 35
      ? 'linear-gradient(90deg, #28a745, #5cd679)'
      : 'linear-gradient(90deg, #dc2626, #f87171)';
  els.healthText.textContent = Math.ceil(player.health);

  // Ammo
  if (combat.reloadTimer > 0) {
    els.ammoDisplay.innerHTML = `RELOADING...`;
  } else {
    els.ammoDisplay.innerHTML = `${combat.ammo} <span id="ammo-sub">/ ${combat.maxAmmo} [R]</span>`;
  }

  // Wanted Stars & Heat Bar
  const heatPct = Math.min(100, (wanted.heat / 100) * 100);
  els.heatFill.style.width = `${heatPct}%`;

  els.stars.forEach((starEl, idx) => {
    const active = idx < wanted.stars;
    starEl.classList.toggle('active', active);
    starEl.classList.toggle('alert', active && wanted.policeSeePlayer);
  });

  // Vehicle enter/exit prompt
  if (player.inVehicle) {
    els.promptBanner.textContent = `Driving ${player.inVehicle.name} — Press [E] to exit`;
    els.promptBanner.classList.add('visible');
  } else if (nearbyVehicle) {
    els.promptBanner.textContent = `Press [E] to enter ${nearbyVehicle.name}`;
    els.promptBanner.classList.add('visible');
  } else {
    els.promptBanner.classList.remove('visible');
  }

  // WASTED overlay
  els.wastedOverlay.classList.toggle('visible', player.isDead);
}

/**
 * Renders the top-left orthographic minimap in a scissor viewport after the main scene pass.
 */
export function renderMinimap(renderer, scene, ui, player, vehicles, npcs) {
  const { minimapCam, playerBlip, carBlips, copBlips } = ui;

  // Sync radar camera & blip positions
  minimapCam.position.set(player.position.x, 120, player.position.z);
  minimapCam.lookAt(player.position.x, 0, player.position.z);

  playerBlip.position.set(player.position.x, 70, player.position.z);

  carBlips.forEach((blip, i) => {
    if (i < vehicles.length) {
      blip.visible = true;
      blip.position.set(vehicles[i].position.x, 68, vehicles[i].position.z);
    } else {
      blip.visible = false;
    }
  });

  let copIdx = 0;
  for (const npc of npcs) {
    if (npc.type === 'police' && !npc.isDead && copIdx < copBlips.length) {
      copBlips[copIdx].visible = true;
      copBlips[copIdx].position.set(npc.position.x, 69, npc.position.z);
      copIdx++;
    }
  }
  for (let i = copIdx; i < copBlips.length; i++) {
    copBlips[i].visible = false;
  }

  // Match the CSS #minimap-frame box (top: 20px, left: 20px, 180x180)
  const canvasHeight = renderer.domElement.clientHeight;
  const size = 180;
  const left = 20;
  const bottom = canvasHeight - 20 - size;

  renderer.clearDepth();
  renderer.setScissorTest(true);
  renderer.setViewport(left, bottom, size, size);
  renderer.setScissor(left, bottom, size, size);
  renderer.render(scene, minimapCam);
  renderer.setScissorTest(false);
}