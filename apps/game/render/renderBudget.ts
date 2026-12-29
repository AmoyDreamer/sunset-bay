import type { PerspectiveCamera, WebGLRenderer } from 'three';

// Check once at initialization. A masked renderer name is inconclusive, so
// use the player's normal preset and let frame times decide in that case.
export function softwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return softwareRendererName(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
}

export function softwareRendererName(name: string) {
  return /swiftshader|llvmpipe|lavapipe|softpipe|swrast|software (renderer|rasterizer)|microsoft (basic render driver|warp)/i.test(
    name,
  );
}

// Benchmarks require positive evidence. Privacy-masked names and unfamiliar
// renderers must not count as hardware or change the game's graphics policy.
export function rendererClass(name: string) {
  if (softwareRendererName(name)) return 'software';
  return /\b(apple (?:gpu|[am]\d+)|nvidia|geforce|radeon|amd|intel|adreno|mali|powervr|xclipse|immortalis)\b/i.test(
    name,
  )
    ? 'hardware'
    : 'unknown';
}

export function rendererBackend(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  if (info) return rendererClass(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  return softwareRendererName(gl.getParameter(gl.RENDERER)) ? 'software' : 'unknown';
}

const directRatio = 0.86;

// An automatic switch to direct drawing already removes the shadow and
// post-processing passes. Avoid synchronizing the GPU on canvas width AND
// height while the existing surface still fits the new pixel budget.
// Return true only if a smaller surface remains available under pressure.
export function fitBuffer(
  renderer: Pick<WebGLRenderer, 'getPixelRatio' | 'setDrawingBufferSize'>,
  width: number,
  height: number,
  tier: number,
  density: number,
  adaptive: boolean,
) {
  const pixels = [1.45e6, 3.35e6, 6.6e6][tier]!;
  const target = Math.min(density, [directRatio, 1.3, 2][tier]!, Math.sqrt(pixels / (width * height)));
  const current = renderer.getPixelRatio();
  if (adaptive && tier === 0 && current > target && width * height * current * current <= pixels) return true;
  if (!adaptive || current !== target) renderer.setDrawingBufferSize(width, height, target);
  return false;
}

// Only for a retained, in-budget canvas on the direct path. Draw into
// its lower-left corner and fit that rectangle to the screen. The HUD
// is a separate element. Never resize the backing store during this step.
export function directViewport(
  renderer: Pick<WebGLRenderer, 'getPixelRatio' | 'setViewport' | 'domElement'>,
  camera: PerspectiveCamera,
  width: number,
  height: number,
  compact: boolean,
) {
  const canvas = renderer.domElement;
  if (!compact) {
    camera.clearViewOffset();
    canvas.style.transform = '';
    renderer.setViewport(0, 0, width, height);
    return 0;
  }
  const w = Math.max(1, Math.floor(width * directRatio));
  const h = Math.max(1, Math.floor(height * directRatio));
  const ratio = renderer.getPixelRatio();
  // Linear filtering would blend the top and right edges with undrawn
  // pixels. Extend the projection into a one-pixel border where space
  // permits. Keep the original aspect even with a fractional pixel ratio.
  const drawW = Math.min(canvas.width, w + 1);
  const drawH = Math.min(canvas.height, h + 1);
  camera.setViewOffset(w, h, 0, h - drawH, drawW, drawH);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // Three rounds the initial viewport but floors it on rebind. Stay
  // inside the same integer pixel for both, including fractional DPR.
  renderer.setViewport(0, 0, (drawW + 0.25) / ratio, (drawH + 0.25) / ratio);
  canvas.style.transform = `scale(${canvas.width / w}, ${canvas.height / h})`;
  return drawH;
}

// Session-only. Keep the chosen preset for photos and an explicit selection
// in Settings, even on a device that started with software rendering.
export function renderBudget(preferred: number, software: boolean, prepareDirect?: () => void) {
  let current = software ? 0 : preferred,
    manual = false,
    pressure = software,
    elapsed = 0,
    frames = 0,
    slow = 0,
    fast = 0,
    streak = 0;

  function reset() {
    elapsed = frames = slow = fast = streak = 0;
  }

  function select(q: number) {
    preferred = current = q;
    manual = true;
    reset();
  }

  // Share a single preparation between an idle multiplayer lobby and
  // the first slow window. This does not spend a sample or change quality.
  function prepare() {
    if (manual || software || current !== 1 || !prepareDirect) return;
    const start = prepareDirect;
    prepareDirect = undefined;
    start();
  }

  // Count actual frame intervals, independent of the physics timestep. One
  // long task can contribute at most a fifth of a sampling window.
  function sample(ms: number) {
    if (manual || !Number.isFinite(ms) || ms <= 0) return false;
    elapsed += Math.min(ms, 200);
    frames++;
    if (ms > 40) slow++;
    if (ms < 22) fast++;
    if (elapsed < 1000) return false;

    // Drop a single tier after two slow windows. Require twelve windows
    // with sustained headroom before trying a higher tier again.
    if ((current > 0 || !pressure) && slow >= frames * 0.6) streak = Math.min(0, streak) - 1;
    else if ((current < preferred || (pressure && !software)) && fast >= frames * 0.9)
      streak = Math.max(0, streak) + 1;
    else streak = 0;
    elapsed = frames = slow = fast = 0;
    // Only the 1 → 0 transition changes from a shadowed target to the
    // canvas. Start linking one slow window early, once per session.
    if (streak === -1) prepare();
    if (streak > -2 && streak < 12) return false;
    // A low preset can still overload a masked GPU. Switch geometry only,
    // without reallocating render targets or changing the saved preset.
    if (!current && !software) {
      pressure = streak < 0;
      if (pressure || !preferred) {
        streak = 0;
        return false;
      }
    }
    current += Math.sign(streak);
    streak = 0;
    return true;
  }

  return {
    compact: (photo = false) => !photo && !manual && current === 0 && pressure,
    quality: (photo = false) => (photo ? preferred : current),
    reset,
    select,
    prepare,
    sample,
  };
}
