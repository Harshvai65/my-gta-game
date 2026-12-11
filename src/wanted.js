/**
 * "Leaky Bucket" Wanted System:
 * - Crimes pour heat points into the bucket.
 * - Stars map directly to 20-point thresholds (0..5 stars).
 * - When no police officer has line-of-sight to the player, heat decays steadily.
 */
export function initWanted() {
  const wanted = {
    heat: 0,
    maxHeat: 115,
    stars: 0,
    policeSeePlayer: false,
    evadeCooldown: 0,

    addHeat(amount) {
      wanted.heat = Math.min(wanted.maxHeat, wanted.heat + amount);
      wanted.evadeCooldown = 3.5; // Brief grace delay before decay starts
      wanted.recomputeStars();
    },

    recomputeStars() {
      if (wanted.heat >= 100) wanted.stars = 5;
      else if (wanted.heat >= 80) wanted.stars = 4;
      else if (wanted.heat >= 60) wanted.stars = 3;
      else if (wanted.heat >= 40) wanted.stars = 2;
      else if (wanted.heat >= 20) wanted.stars = 1;
      else wanted.stars = 0;
    },

    reset() {
      wanted.heat = 0;
      wanted.stars = 0;
      wanted.policeSeePlayer = false;
      wanted.evadeCooldown = 0;
    }
  };

  return wanted;
}

export function updateWanted(wanted, dt, policeSeePlayer) {
  wanted.policeSeePlayer = policeSeePlayer;

  if (policeSeePlayer && wanted.stars > 0) {
    // Keep decay paused while actively spotted by law enforcement
    wanted.evadeCooldown = 3.0;
  } else if (wanted.heat > 0) {
    if (wanted.evadeCooldown > 0) {
      wanted.evadeCooldown -= dt;
    } else {
      // Leaky bucket drain rate (4.5 heat/sec when hidden)
      wanted.heat = Math.max(0, wanted.heat - 4.5 * dt);
      wanted.recomputeStars();
    }
  }
}