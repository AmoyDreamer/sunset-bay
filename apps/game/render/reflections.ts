import * as T from 'three';

// Capture the actual intersection from roof height. Amortise a cube over six
// frames and commit a filtered environment only when every face is current.
// The wet street is rendered without its projected reflection in this pass.
export function paintProbe(renderer: T.WebGLRenderer, scene: T.Scene) {
  let selected: T.Object3D,
    materials: T.MeshStandardMaterial[] = [],
    face = 0,
    completed = -Infinity,
    origin = new T.Vector3(),
    resting = false;
  const cube = new T.WebGLCubeRenderTarget(128, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    generateMipmaps: false,
    minFilter: T.LinearFilter,
  });
  const camera = new T.CubeCamera(0.4, 235, cube);
  camera.coordinateSystem = renderer.coordinateSystem;
  camera.updateCoordinateSystem();
  const surface = scene.userData.surface;
  function bind(texture: T.Texture | null) {
    for (const m of materials) {
      if (m.envMap === texture) continue;
      m.envMap = texture;
      m.needsUpdate = true;
    }
  }
  function reset() {
    face = 0;
    completed = -Infinity;
    resting = false;
  }
  return function update(
    hero: T.Object3D,
    q: number,
    car: { x: number; z: number; speed: number },
    focus: boolean,
    skyTime: number,
    photo: boolean,
  ) {
    if (selected !== hero) {
      bind(null);
      selected = hero;
      materials = ['bodywork', 'glazing']
        .map(
          (name) =>
            (hero.getObjectByName(name) as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> | undefined)
              ?.material,
        )
        .filter((m) => m !== undefined);
      reset();
    }
    if (!q || !focus || !materials.length) {
      bind(null);
      reset();
      return;
    }
    const now = performance.now(),
      dist = origin.distanceTo(hero.position);
    if (dist > 65) reset();
    // Always leave one frame for the main camera, including on fast drives
    // where the car has already crossed the recapture distance in six frames.
    if (resting) {
      resting = false;
      return;
    }
    if (!face) {
      const dwell = photo ? 1050 : Math.abs(car.speed) > 7 ? (q > 1 ? 105 : 235) : q > 1 ? 530 : 1050;
      if (
        now - completed < dwell &&
        dist < (q > 1 ? 7 : 12) &&
        Math.abs(skyTime - camera.userData.light) < 0.15
      )
        return;
      origin.copy(hero.position);
      camera.position.copy(origin);
      camera.position.y += 1.24;
      camera.userData.light = skyTime;
      camera.updateMatrixWorld(true);
    }
    const prev = renderer.getRenderTarget(),
      vis = hero.visible,
      auto = renderer.shadowMap.autoUpdate;
    const strength = surface.reflectionStrength.value;
    try {
      surface.reflectionStrength.value = 0;
      hero.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(cube, face);
      renderer.render(scene, camera.children[face] as T.PerspectiveCamera);
    } finally {
      renderer.setRenderTarget(prev);
      renderer.shadowMap.autoUpdate = auto;
      hero.visible = vis;
      surface.reflectionStrength.value = strength;
    }
    if (++face === 6) {
      face = 0;
      completed = performance.now();
      resting = true;
      cube.texture.needsPMREMUpdate = true;
      bind(cube.texture);
    }
  };
}
