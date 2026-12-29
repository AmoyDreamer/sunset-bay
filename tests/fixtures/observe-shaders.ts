declare global {
  interface Window {
    auditShaders: () => { checked: number; logReads: number };
  }
}

// Audit live programs after the scenario, outside the game's draw loop.
// Retain neither sources nor logs in the test results.
export function observeShaders() {
  const gl = WebGL2RenderingContext.prototype;
  const { linkProgram, deleteProgram, getProgramInfoLog, getShaderInfoLog } = gl;
  const programs = new Set<WebGLProgram>();
  let logReads = 0;
  gl.linkProgram = function (p) {
    if (this.canvas === document.getElementById('world')) programs.add(p);
    linkProgram.call(this, p);
  };
  gl.deleteProgram = function (p) {
    if (p) programs.delete(p);
    deleteProgram.call(this, p);
  };
  gl.getProgramInfoLog = function (p) {
    logReads++;
    return getProgramInfoLog.call(this, p);
  };
  gl.getShaderInfoLog = function (s) {
    logReads++;
    return getShaderInfoLog.call(this, s);
  };
  window.auditShaders = () => {
    const ctx = document.querySelector<HTMLCanvasElement>('#world')!.getContext('webgl2')!;
    for (const p of programs) {
      if (!ctx.getProgramParameter(p, ctx.LINK_STATUS)) throw new Error('WebGL program did not link');
    }
    if (ctx.isContextLost() || ctx.getError() !== ctx.NO_ERROR) throw new Error('WebGL audit failed');
    return { checked: programs.size, logReads };
  };
}
