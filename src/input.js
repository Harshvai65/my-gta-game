/**
 * Handles keyboard state, one-shot key presses, mouse delta (with pointer lock
 * or drag fallback), mouse buttons, and scroll wheel zoom.
 */
export function initInput(canvas) {
  const keys = new Set();
  const justPressed = new Set();

  const state = {
    keys,
    mouseDeltaX: 0,
    mouseDeltaY: 0,
    wheelDelta: 0,
    mouseDown: false,
    justClicked: false,
    isPointerLocked: false,

    isDown(code) {
      return keys.has(code);
    },

    consumePress(code) {
      if (justPressed.has(code)) {
        justPressed.delete(code);
        return true;
      }
      return false;
    },

    consumeClick() {
      if (state.justClicked) {
        state.justClicked = false;
        return true;
      }
      return false;
    },

    endFrame() {
      state.mouseDeltaX = 0;
      state.mouseDeltaY = 0;
      state.wheelDelta = 0;
      justPressed.clear();
      state.justClicked = false;
    }
  };

  window.addEventListener('keydown', (e) => {
    if (!keys.has(e.code)) {
      justPressed.add(e.code);
    }
    keys.add(e.code);

    // Prevent browser scrolling on space/arrows
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    justPressed.clear();
    state.mouseDown = false;
  });

  // Pointer lock on canvas click
  canvas.addEventListener('click', () => {
    if (document.pointerLockElement !== canvas) {
      canvas.requestPointerLock?.();
    }
  });

  const lockHint = document.getElementById('lock-hint');
  document.addEventListener('pointerlockchange', () => {
    state.isPointerLocked = document.pointerLockElement === canvas;
    if (lockHint) {
      lockHint.classList.toggle('hidden', state.isPointerLocked);
    }
  });

  // Mouse look (supports pointer lock + click-drag fallback)
  let lastMouseX = 0;
  let lastMouseY = 0;

  window.addEventListener('mousemove', (e) => {
    if (state.isPointerLocked) {
      state.mouseDeltaX += e.movementX || 0;
      state.mouseDeltaY += e.movementY || 0;
    } else if (state.mouseDown) {
      state.mouseDeltaX += e.clientX - lastMouseX;
      state.mouseDeltaY += e.clientY - lastMouseY;
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  window.addEventListener('mousedown', (e) => {
    if (e.button === 0) {
      state.mouseDown = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      // Register shot when pointer locked or already interacting with canvas
      if (state.isPointerLocked || e.target === canvas) {
        state.justClicked = true;
      }
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
      state.mouseDown = false;
    }
  });

  window.addEventListener(
    'wheel',
    (e) => {
      state.wheelDelta += Math.sign(e.deltaY);
    },
    { passive: true }
  );

  return state;
}