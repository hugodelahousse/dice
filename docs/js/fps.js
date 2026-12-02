// A small performance meter for the previewer: press F (or add ?fps to the URL) to toggle it.
// Shows frames drawn per second, CPU time to submit a frame, draw calls and render passes per frame, pixel ratio.
// (fps is the real number: GPU cost shows up there, not in the cpu ms.)
export function installFpsMeter(scene) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;font:11px/1.35 ui-monospace,Menlo,monospace;'
    + 'color:#d8ffd8;background:rgba(0,0,0,.72);padding:5px 8px;border-radius:6px;pointer-events:none;white-space:pre;display:none';
  document.body.appendChild(el);

  // count whole frames (with bloom on, one frame is several renderer.render calls), and every draw call in them
  const renderer = scene.renderer;
  const render = renderer.render.bind(renderer);
  let frames = 0, calls = 0, frameCalls = 0, passes = 0, framePasses = 0, last = performance.now(), worst = 0, costSum = 0;
  renderer.render = (...a) => { render(...a); frameCalls += renderer.info.render.calls; framePasses++; };
  const draw = scene._render.bind(scene);
  scene._render = () => {
    const t0 = performance.now();
    frameCalls = 0; framePasses = 0;
    draw();
    const dt = performance.now() - t0;
    worst = Math.max(worst, dt); costSum += dt;
    calls = frameCalls; passes = framePasses; frames++;
  };

  let on = false;
  try { on = localStorage.getItem('forge.fps') === '1'; } catch {}
  if (new URLSearchParams(location.search).has('fps')) on = true;
  const show = (v) => { on = v; el.style.display = on ? 'block' : 'none'; try { localStorage.setItem('forge.fps', on ? '1' : '0'); } catch {} };
  show(on);

  addEventListener('keydown', (e) => {
    if (e.key !== 'f' && e.key !== 'F') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    // only skip when typing text (a focused dropdown or button after picking a theme still toggles it)
    const typing = t && (t.isContentEditable || t.tagName === 'TEXTAREA'
      || (t.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(t.type)));
    if (typing) return;
    show(!on);
  });

  setInterval(() => {
    const now = performance.now(), secs = (now - last) / 1000;
    const fps = frames / secs;
    if (on) {
      const col = fps >= 50 ? '#8f8' : fps >= 30 ? '#fd6' : '#f77';
      el.style.color = col;
      el.textContent = `${fps.toFixed(0).padStart(3)} fps   cpu ${(frames ? costSum / frames : 0).toFixed(1)} ms (worst ${worst.toFixed(0)})\n${String(calls).padStart(3)} draws in ${passes} passes  ×${renderer.getPixelRatio().toFixed(2)} px\nF to hide`;
    }
    frames = 0; worst = 0; costSum = 0; last = now;
  }, 500);
}
