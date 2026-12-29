import type { tireFeedback } from '../tireFeedback.ts';
import type { Vehicle } from '../../../modules/simulation/sim.ts';
type Terrain = (x: number, z: number) => number;
interface Particle {
  type: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  age: number;
  size: number;
  life: number;
}
import * as T from 'three';

const { sin, cos, min, max, abs, random } = Math;
const SMOKE = 0,
  SPARK = 1,
  JET = 2,
  SPRAY = 3,
  CAPACITY = 218;
const between = (a: number, b: number) => a + (b - a) * random();
const smooth = (a: number, b: number, x: number) => T.MathUtils.smoothstep(x, a, b);

// Two overlapping low beams projected onto the road. Bake the falloff once and
// bend the grid to the street and pavement heights without changing scene lights.
function headlights(scene: T.Scene) {
  const w = 160,
    h = 256,
    pixels = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = ((i + 0.5) / w) * 18 - 9,
        z = ((j + 0.5) / h) * 26;
      const width = 0.215 + 0.255 * z;
      let gain = 0;
      for (const side of [-1, 1]) {
        const q = (x - side * (0.65 + 0.069 * z)) / width;
        gain += Math.exp(-q * q * 1.38) * (1 - smooth(9, 26, z + abs(q) * 1.9));
      }
      const k = (i + j * w) * 4;
      pixels[k] = 255;
      pixels[k + 1] = 238;
      pixels[k + 2] = 196;
      pixels[k + 3] = Math.round(255 * gain * smooth(0.12, 3.7, z) * (0.153 + 0.141 * Math.exp(-z * 0.17)));
    }
  const map = new T.DataTexture(pixels, w, h);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  const geo = new T.PlaneGeometry(18, 26, 16, 24).rotateX(-Math.PI / 2).translate(0, 0, -15.27);
  const mat = new T.MeshBasicMaterial({
    map,
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const light = new T.Mesh(geo, mat);
  scene.add(light);
  const pos = geo.attributes.position as T.BufferAttribute;
  pos.setUsage(T.DynamicDrawUsage);
  let prevYaw = NaN;
  return (car: Vehicle, level: Terrain, night: number) => {
    light.visible = night > 0.005;
    if (!light.visible) return;
    mat.opacity = night;
    if (light.position.x === car.x && light.position.z === car.z && prevYaw === car.yaw) return;
    prevYaw = car.yaw;
    light.position.set(car.x, 0, car.z);
    light.rotation.y = -car.yaw;
    const c = cos(car.yaw),
      s = sin(car.yaw);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      pos.setY(i, 0.033 + level(car.x + x * c - z * s, car.z + x * s + z * c));
    }
    pos.needsUpdate = true;
  };
}

// One instanced billboard batch. Premultiplied blending allows both translucent
// smoke and additive light streaks (zero coverage) in the same draw.
function particleBatch(scene: T.Scene, prime: boolean) {
  const meshGeo = new T.InstancedBufferGeometry();
  const tile = new T.PlaneGeometry(2, 2);
  meshGeo.index = tile.index;
  meshGeo.setAttribute('position', tile.attributes.position!);
  function attribute(name: string, size: number) {
    const attr = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
    meshGeo.setAttribute(name, attr.setUsage(T.DynamicDrawUsage));
    return attr;
  }
  const centers = attribute('centerPos', 3),
    motion = attribute('drift', 3),
    params = attribute('params', 4);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    vertexShader: `
      attribute vec3 centerPos,drift;
      attribute vec4 params;
      varying vec2 coord;
      varying vec4 tint;
      varying float coverage;
      void main(){
        vec4 p=modelViewMatrix*vec4(centerPos,1.);
        float age=params.x;
        float life=1.-age;
        float r=params.y;
        coord=position.xy;
        coverage=step(params.z,.5);
        if(params.z>2.5){
          coverage=1.;
          p.xy+=coord*vec2(1.34,.87)*r*(.33+age*1.15);
          tint=vec4(mix(vec3(.73,.75,.81),vec3(.31,.43,.72),params.w),life*life*.24);
        }else if(params.z<.5){
          p.xy+=coord*r*(.55+age*1.85);
          tint=vec4(mix(vec3(.89,.84,.81),vec3(.53,.58,.69),params.w),life*life*.31);
        }else{
          vec2 axis=(mat3(modelViewMatrix)*drift).xy;
          float speed=length(axis);
          axis=speed>.001?axis/speed:vec2(1.,0.);
          vec2 side=vec2(-axis.y,axis.x);
          if(params.z<1.5){
            p.xy+=axis*coord.x*(r+speed*.011)+side*coord.y*r;
            tint=vec4(mix(vec3(1.,.97,.61),vec3(1.,.22,.035),age),life*1.8);
          }else{
            p.xy+=axis*coord.x*(r+speed*.0045)+side*coord.y*r*(1.+age*.67);
            tint=vec4(mix(vec3(.49,1.,1.),vec3(.055,.19,1.),sqrt(age)),life*life*.88);
          }
        }
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 coord;
      varying vec4 tint;
      varying float coverage;
      void main(){
        float f=max(0.,1.-dot(coord,coord));
        float opacity=tint.a*f*f;
        gl_FragColor=vec4(tint.rgb*opacity,coverage*opacity);
      }`,
  });
  const mesh = new T.Mesh(meshGeo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  meshGeo.instanceCount = 0;
  scene.add(mesh);
  return {
    mesh,
    write(i: number, p: Particle, night: number) {
      centers.setXYZ(i, p.x, p.y, p.z);
      motion.setXYZ(i, p.ax, p.ay, p.az);
      params.setXYZW(i, p.age / p.life, p.size, p.type, night);
    },
    finish(n: number) {
      meshGeo.instanceCount = n;
      // The opening hardware pass selects the actual street shader variant.
      // Zero instances produce no pixels. Software links it after the first draw.
      mesh.visible = prime || n > 0;
      prime = false;
      if (n) centers.needsUpdate = motion.needsUpdate = params.needsUpdate = true;
    },
  };
}

export function makeEffects(scene: T.Scene, primeParticles = false) {
  const beams = headlights(scene),
    batch = particleBatch(scene, primeParticles);
  const pool = Array.from({ length: CAPACITY }, () => ({
    type: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ax: 0,
    ay: 0,
    az: 0,
    age: 0,
    size: 0,
    life: 0,
  }));
  let count = 0,
    sprayClock = -1,
    smokeClock = -1,
    jetClock = 0;
  let ground: Terrain = () => 0;
  function spawn(
    type: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
  ) {
    const p = pool[min(count, CAPACITY - 1)];
    count = min(count + 1, CAPACITY);
    p!.type = type;
    p!.x = x;
    p!.y = y;
    p!.z = z;
    p!.vx = p!.ax = vx;
    p!.vy = p!.ay = vy;
    p!.vz = p!.az = vz;
    p!.age = 0;
    p!.size = size;
    p!.life = life;
    return p;
  }
  function impact(car: Vehicle, speed: number) {
    const power = smooth(3, 36, abs(speed));
    const c = cos(car.yaw),
      s = sin(car.yaw),
      { side, lead } = car.contact!;
    const y = ground(car.x, car.z);
    const n = 7 + Math.round(20 * power);
    for (let i = 0; i < n; i++) {
      const lateral = side * 0.93 + between(-0.12, 0.12);
      const push = between(-2.5, 2.5) - side * between(1, 3 + power * 4),
        bounce = between(-1.8, 1.8) - lead * between(0.3, 2 + power * 3);
      const longitudinal = lead + between(-0.18, 0.18);
      spawn(
        SPARK,
        car.x + longitudinal * s + lateral * c,
        y + between(0.21, 0.63),
        car.z - longitudinal * c + lateral * s,
        bounce * s + push * c,
        between(0.38, 2.35 + power * 2.55),
        -bounce * c + push * s,
        between(0.013, 0.034),
        between(0.18, 0.43 + power * 0.14),
      );
    }
  }
  function moveParticle(p: Particle, dt: number) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.type === SPRAY) {
      const fall = 5.9 * dt;
      p.y -= 0.5 * fall * dt;
      p.vy -= fall;
    }
  }
  function step(dt: number, level: Terrain) {
    for (let i = 0; i < count;) {
      const p = pool[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        pool[i] = pool[--count]!;
        pool[count] = p;
        continue;
      }
      if (p.type === SPARK) {
        p.vy -= dt * 13.7;
        const floor = level(p.x, p.z) + 0.046;
        if (p.y <= floor && p.vy < 0) {
          p.vy *= -0.32;
          p.y = floor;
          p.ax = p.vx *= 0.74;
          p.az = p.vz *= 0.74;
        }
        p.ay = p.vy;
      }
      moveParticle(p, dt);
      i++;
    }
  }
  // Emit a first pair on contact, then integrate pairs/second. Backdate each
  // pair along the sliding car's path, including its own motion until now.
  function tiresAt(
    car: Vehicle,
    dt: number,
    type: number,
    strength: number,
    phase: number,
    s: number,
    c: number,
  ) {
    if (!dt) return phase;
    if (!strength) return -1;
    const dry = type === SMOKE;
    const rate = (dry ? min(47, 18 + abs(car.speed)) : 73) * strength;
    const slide = car.slide || 0;
    const size = 0.38 + 0.62 * Math.sqrt(strength);
    phase = (phase < 0 ? 1 : phase) + rate * dt;
    // Allow for rounding when a pair lands exactly on a frame boundary.
    while (phase >= 1 - 1e-10) {
      phase = max(0, phase - 1);
      const age = phase / rate;
      const distance = car.speed * age;
      const back = 1.36 + distance * cos(slide);
      for (let side = -1; side <= 1; side += 2) {
        const lateral = side * between(0.8, 0.96) + distance * sin(slide);
        const x = car.x - back * s + lateral * c,
          z = car.z + back * c + lateral * s;
        const spread = side * (dry ? between(0.21, 0.98) : between(1, 2.8)) - slide * 1.9;
        const carry = car.speed * (dry ? 0.087 : between(0.31, 0.7));
        const p = spawn(
          type,
          x,
          ground(x, z) + (dry ? 0.145 : 0.09),
          z,
          s * carry + spread * c,
          dry ? between(0.52, 1.1) : between(0.73, 2.46),
          -c * carry + spread * s,
          size * (dry ? between(0.195, 0.364) : between(0.23, 0.55)),
          dry ? between(0.47, 0.87) : between(0.22, 0.54),
        );
        p!.age = age;
        moveParticle(p!, age);
      }
    }
    return phase;
  }
  function update(
    dt: number,
    car: Vehicle,
    tires: ReturnType<typeof tireFeedback>,
    level: Terrain,
    night = 0,
    time = 0,
  ) {
    dt = min(max(dt, 0), 0.1);
    ground = level;
    beams(car, level, night);
    step(dt, level);
    const v = abs(car.speed),
      s = sin(car.yaw),
      c = cos(car.yaw);
    smokeClock = tiresAt(car, dt, SMOKE, tires.smoke, smokeClock, s, c);
    sprayClock = tiresAt(car, dt, SPRAY, tires.spray, sprayClock, s, c);
    if (car.boost) {
      jetClock += dt * 91;
      const y = level(car.x, car.z) + 0.243;
      while (jetClock >= 1) {
        jetClock--;
        const delay = jetClock / 91;
        for (let side = -1; side <= 1; side += 2) {
          const x = side * (random() < 0.5 ? 0.633 : 0.793);
          const exhaust = between(6.5, 11.7) + 0.09 * v,
            spread = between(-0.89, 0.89);
          const back = 2.415 + delay * exhaust;
          const p = spawn(
            JET,
            car.x - back * s + x * c,
            y + between(-0.03, 0.03),
            car.z + back * c + x * s,
            s * (car.speed - exhaust) + c * spread,
            between(-0.57, 0.69),
            -c * (car.speed - exhaust) + s * spread,
            between(0.041, 0.096) * (0.91 + 0.13 * sin(time * 71)),
            between(0.057, 0.126),
          );
          p!.age = min(delay, p!.life);
          p!.ax = -s * exhaust;
          p!.az = c * exhaust;
        }
      }
    } else jetClock = 0;
    for (let i = 0; i < count; i++) batch.write(i, pool[i]!, night);
    batch.finish(count);
  }
  return { update, impact, particles: batch.mesh };
}
