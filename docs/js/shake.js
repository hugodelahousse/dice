const valid = a => a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

// Acceleration is in m/s². Look for repeated reversals along the first
// strong stroke's axis, regardless of how the phone is held.
export class ShakeDetector {
  reset() {
    this.last = this.gravity = this.axis = null;
    this.activeAt = -Infinity;
    this.locked = false;
  }

  sample(event, ready = true) {
    const t = event.timeStamp;
    const dt = this.last == null ? 0 : t - this.last;
    if (dt <= 0 || dt > 180) this.reset();
    this.last = t;
    let a = event.acceleration;
    if (!valid(a)) {
      a = event.accelerationIncludingGravity;
      if (!valid(a)) { this.axis = null; return false; }
      // Estimate gravity only on devices without linear acceleration.
      const g = this.gravity ??= { x: a.x, y: a.y, z: a.z };
      const blend = 1 - Math.exp(-dt / 320);
      for (const k of ['x', 'y', 'z']) g[k] += (a[k] - g[k]) * blend;
      a = { x: a.x - g.x, y: a.y - g.y, z: a.z - g.z };
    }
    const magnitude = Math.hypot(a.x, a.y, a.z);
    if (magnitude > 4) this.activeAt = t;
    if (!ready) {
      this.axis = null;
      this.locked = t - this.activeAt < 600;
      return false;
    }
    if (this.locked && t - this.activeAt >= 600) this.reset();
    if (this.locked && (!this.axis || t - this.strokeAt > 230)) return false;
    // Require more than isolated peaks on high-rate sensors. Sharp taps
    // can briefly exceed the threshold without a sustained stroke.
    if (this.axis && magnitude > 7 && t - this.strokeAt <= 60 && t - this.strokeAt >= 12) {
      this.sustained = true;
    }
    if (magnitude < 14) return false;
    if (!this.axis || t - this.strokeAt > 230) {
      this.axis = { x: a.x / magnitude, y: a.y / magnitude, z: a.z / magnitude };
      this.started = this.strokeAt = t;
      this.peak = magnitude;
      this.strokes = 1;
      this.sustained = dt >= 60;
      this.confirmed = 0;
      return false;
    }
    const along = a.x*this.axis.x + a.y*this.axis.y + a.z*this.axis.z;
    if (along > .75*magnitude) this.peak = Math.max(this.peak, magnitude);
    // Require clear reversals to start. Once confirmed, a sideways stroke
    // can redirect the roll without starting a second gesture.
    const turned = this.locked ? along < .35*magnitude : -along >= Math.max(12, .75*magnitude);
    if (!turned || t - this.strokeAt < 65) return false;
    // The reversal itself is often just above threshold. Measure the peak
    // of the completed stroke so deliberate harder shakes throw harder.
    const strength = Math.min(1, (this.peak - 14) / 26);
    this.peak = magnitude;
    this.axis = { x: a.x / magnitude, y: a.y / magnitude, z: a.z / magnitude };
    if (this.sustained) this.confirmed++;
    this.sustained = dt >= 60;
    this.strokeAt = t;
    if (++this.strokes < 4 || this.confirmed < 2 || t - this.started < 240) return false;
    const start = !this.locked;
    this.locked = true;
    return { start, strength, ...this.axis };
  }
}

// Device axes are fixed in the phone's natural orientation. Map the
// reaction opposite the tray's acceleration to screen right and up.
export function trayStroke(stroke, degrees) {
  const angle = degrees * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    right: -stroke.x*c + stroke.y*s,
    up: -stroke.x*s - stroke.y*c,
    lift: Math.abs(stroke.z),
    strength: stroke.strength,
  };
}

export function installShake(scene, roll) {
  const Motion = window.DeviceMotionEvent;
  if (!window.isSecureContext || !Motion || !navigator.maxTouchPoints) return;
  const toggle = document.querySelector('#shake');
  const hint = document.querySelector('#shake-hint');
  toggle.closest('div').hidden = false;
  const detector = new ShakeDetector();
  let timeout, shakeGeneration;
  function stop(message = '') {
    clearTimeout(timeout);
    window.removeEventListener('devicemotion', motion);
    detector.reset();
    shakeGeneration = undefined;
    toggle.checked = false;
    hint.textContent = message;
  }
  function motion(event) {
    if (!event.isTrusted || document.hidden) return;
    if (!valid(event.acceleration) && !valid(event.accelerationIncludingGravity)) return;
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
      hint.textContent = 'Shake twice to roll. Keep shaking to tumble the dice.';
    }
    const following = scene.rolling && detector.locked && shakeGeneration === scene.motionGeneration;
    const ready = scene.dice.length && (!scene.rolling || following) && !scene.dragging && scene.controls.enabled && !scene.compiling;
    const sample = detector.sample(event, ready);
    if (!sample) return;
    const stroke = trayStroke(sample, window.screen.orientation?.angle ?? window.orientation ?? 0);
    if (sample.start && !scene.rolling) {
      roll(stroke);
      shakeGeneration = scene.motionGeneration;
    } else if (!sample.start && following) scene.shakeDice(stroke);
  }
  document.addEventListener('visibilitychange', () => detector.reset());
  toggle.checked = false;
  toggle.onchange = async () => {
    if (!toggle.checked) return stop();
    toggle.disabled = true;
    try {
      // Safari requires the permission request within this user gesture.
      if (Motion.requestPermission && await Motion.requestPermission() !== 'granted')
        return stop('Allow motion access in your browser to shake to roll.');
      scene.sounds.enable();
      hint.textContent = 'Checking motion sensor…';
      window.addEventListener('devicemotion', motion);
      timeout = setTimeout(() => stop('No motion sensor data. Check your browser permissions.'), 5000);
    } catch {
      stop('Motion access is unavailable. You can still tap Roll.');
    } finally {
      toggle.disabled = false;
    }
  };
}
