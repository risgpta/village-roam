// Looking after the walk while you're away from it, and when the graphics fail under it:
//  - the tab hidden (another tab, the window minimised): the world stops — no frames drawn or updated — and the
//    sound fades out and its engine is suspended; coming back, the sound fades in and the next frame carries on
//    from where it stopped (no jump: trains, traffic and timers pick up exactly where they were)
//  - the graphics context lost (a driver reset, the GPU taken by something else): the world pauses under a
//    note to click to reload (even when the browser hands the graphics back: see below)
import { showScreen, hideScreen } from './screen.js';

export function installGuard({ canvas, audio, onResume, onRestored }) {
  const state = { hidden: document.hidden, lost: false, get paused() { return this.hidden || this.lost; } };

  let suspendT = 0;
  const fadeOut = () => {
    const ctx = audio.ctx; if (!ctx || !audio.out) return;
    audio.out.gain.cancelScheduledValues(ctx.currentTime);
    audio.out.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
    clearTimeout(suspendT);
    suspendT = setTimeout(() => { if (document.hidden && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 350);
  };
  const fadeIn = () => {
    const ctx = audio.ctx; if (!ctx || !audio.out) return;
    clearTimeout(suspendT);
    const up = () => { audio.out.gain.cancelScheduledValues(ctx.currentTime); audio.out.gain.setTargetAtTime(audio.muted ? 0 : 0.9, ctx.currentTime, 0.35); };
    if (ctx.state === 'suspended') ctx.resume().then(up, up); else up();
  };

  document.addEventListener('visibilitychange', () => {
    const was = state.paused;
    state.hidden = document.hidden;
    if (document.hidden) fadeOut(); else { fadeIn(); if (was && !state.paused) onResume(); }
  });

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // (lets the browser hand the context back, if it can)
    state.lost = true;
    const el = showScreen(`<h1>Gaon</h1><div class="gs-sub">a village in Marigold Vale</div>
      <h2 style="margin-top:22px">Graphics were reset — click to reload</h2>
      <p>Your computer’s graphics took a break (a driver reset, or another app needed them). The walk is paused.
      Click anywhere to reload the village.</p>`, { dim: true });
    el.addEventListener('click', () => location.reload());
    if (document.pointerLockElement) document.exitPointerLock();
  });
  // The browser can hand the graphics back, but much of the world (the ground, the grass, the baked textures)
  // was sent to the old context once and can't be rebuilt in place — so the walk stays paused under the same
  // note, with a quiet way to carry on regardless.
  canvas.addEventListener('webglcontextrestored', () => {
    const el = document.getElementById('gscreen');
    if (!el) return;
    const p = el.querySelector('p');
    if (p) p.innerHTML = 'The graphics are back, but the village needs a reload to look right. Click anywhere to reload.<a class="gs-try" id="gs-carry" role="button" style="display:block">or carry on as it is (parts may be missing)</a>';
    el.querySelector('#gs-carry')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.lost = false;
      hideScreen();
      onRestored?.();
      if (!state.paused) onResume();
    });
  });
  return state;
}
