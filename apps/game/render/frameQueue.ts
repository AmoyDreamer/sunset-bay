import type { Camera, Object3D, Scene, WebGLRenderer } from 'three';

// Limit software rendering to one outstanding world frame. A zero timeout
// probes the previous submission without waiting for it on the UI thread.
export function frameQueue(gl: WebGL2RenderingContext, observed?: (ok: boolean) => void) {
  let fence: WebGLSync | null = null;
  let launchUntil = -Infinity;
  let launching = false;
  let reveal = false;
  let refreshAt = Infinity;
  // Match the camera catch-up limit in simulationClock.drawDelta.
  const staleMs = 350;
  const moving = (speed: number) => Math.abs(speed) * 3.6 >= 0.5;
  let warmup: { fence: WebGLSync; check: () => void } | undefined;

  function release() {
    if (fence) gl.deleteSync(fence);
    fence = null;
  }

  return {
    // Start after the opening view is submitted, without delaying the HUD.
    // Three reflects uniforms on first use. Resolve
    // only this batch, leaving programs added during the wait to their owner.
    async prepareLaunch(renderer: WebGLRenderer, scene: Scene, camera: Camera, effects: readonly Object3D[]) {
      const prior = new Set(renderer.info.programs);
      const pending = effects.map((mesh) => renderer.compileAsync(mesh, camera, scene));
      const launch = renderer.info.programs?.filter((p) => !prior.has(p)) ?? [];
      await Promise.all(pending);
      if (gl.isContextLost()) return;
      for (const program of launch) if (renderer.info.programs?.includes(program)) program.getUniforms();
    },
    prepareDirect(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
      // Three selects program variants synchronously, then waits for links
      // asynchronously. Restore shadows before the current view can draw.
      const enabled = renderer.shadowMap.enabled;
      try {
        renderer.shadowMap.enabled = false;
        return this.prepareStreet(renderer, scene, camera);
      } finally {
        renderer.shadowMap.enabled = enabled;
      }
    },
    // Actual peers bring additional vehicle and pedestrian materials.
    async prepareStreet(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
      const pending = renderer.compileAsync(scene, camera);
      const programs = new Set(renderer.info.programs);
      await pending;
      if (gl.isContextLost()) return;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return;
      // A newer roster supersedes any earlier lobby pass.
      if (warmup) gl.deleteSync(warmup.fence);
      warmup = {
        fence: sync,
        check() {
          // Peers may have arrived or left since this batch was compiled.
          for (const program of renderer.info.programs ?? [])
            if (programs.has(program)) program.getUniforms();
        },
      };
      gl.flush();
    },
    // Poll once from the existing animation loop, including in the lobby.
    pollPreparation(allowReflection = true) {
      if (!warmup) return;
      // Program reflection is synchronous even when this context's fence
      // has signalled. Do not let a late lobby pass run inside a drive.
      if (!allowReflection) {
        gl.deleteSync(warmup.fence);
        warmup = undefined;
        return;
      }
      // A newer world draw can already be queued behind the shader fence.
      // Do not let getUniforms synchronously wait for that draw either.
      if (!this.ready()) return;
      const status = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(warmup.fence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return;
      const batch = warmup;
      warmup = undefined;
      gl.deleteSync(batch.fence);
      if (status === gl.CONDITION_SATISFIED || status === gl.ALREADY_SIGNALED) {
        try {
          batch.check();
        } catch {
          console.warn('Street shader diagnostics deferred until first use.');
        }
      }
    },
    // A chapter can put a parked car on a new street just before the
    // throttle event. Give immediate input 50 ms to arrive. If the engine
    // is already responding, allow another 50 ms for visible motion.
    // The bound is relative to the transition, even with a stuck pedal.
    beginDrive(now: number, fromLobby = false) {
      // A stalled compositor can deliver the first callback after the
      // entire input window. Give the uncovered HUD one turn before a
      // parked draw takes the only slot. Moving input always goes first.
      reveal = fromLobby;
      refreshAt = Infinity;
      launching = true;
      launchUntil = now + 50;
    },
    cancelDrive() {
      reveal = false;
      refreshAt = Infinity;
      launching = false;
      launchUntil = -Infinity;
    },
    deferStationary(now: number, speed: number, throttle = 0) {
      const deadline = launchUntil + (throttle > 0 ? 50 : 0);
      const first = reveal;
      reveal = false;
      if ((first || now < deadline) && !moving(speed)) return true;
      launchUntil = -Infinity;
      return false;
    },
    ready() {
      if (!fence) return true;
      const status = gl.clientWaitSync(fence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return false;
      observed?.(status === gl.CONDITION_SATISFIED || status === gl.ALREADY_SIGNALED);
      release();
      return true;
    },
    // A busy GPU is not a stalled compositor. While animation callbacks
    // keep coming, let them own the fence. Retain just the latest request.
    deferred(now: number) {
      if (!launching) refreshAt = now + staleMs;
    },
    // A parked view ends the short hold, but the throttle can arrive later.
    // Either path can spend the single launch on the first moving draw.
    launchReady(speed: number, now = performance.now()) {
      if (launching) return moving(speed) && this.ready();
      if (now < refreshAt) return false;
      if (this.ready()) return true;
      // Reuse the same quiet interval instead of polling at input speed.
      refreshAt = now + staleMs;
      return false;
    },
    submitted(speed: number, now = performance.now()) {
      // The first moving pose can go stale before the next callback even
      // arrives. All later refreshes require a real, deferred request.
      reveal = false;
      const started = launching && moving(speed);
      refreshAt = started ? now + staleMs : Infinity;
      if (started) launching = false;
      launchUntil = -Infinity;
      release();
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) observed?.(false);
    },
  };
}
