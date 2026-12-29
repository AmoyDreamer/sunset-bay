import type { Obstacle, Point } from '../../../modules/simulation/sim.ts';
import type { Reply } from '../../../modules/simulation/lantern.ts';
type Base = ReturnType<typeof furnish>;
export type Furnishings = Base & {
  paint: typeof paint;
  grad: typeof grad;
  line: typeof line;
  disk: typeof disk;
  palm: typeof palm;
  lounge: typeof lounge;
};
import * as T from 'three';
import { t, onLocaleChange } from '../ui/locale.ts';
import { makeCar } from '../render/cars.ts';
import { makePerson } from '../render/people.ts';
import { outings } from './outings.ts';
import { scenes } from '../render/places.ts';

export const venues: (Point & {
  name: string;
  action: string;
  game?: string;
  reward?: number;
  accent?: number;
})[] = [
  { name: '鹈鹕酒店', x: -13, z: 35, action: '前台' },
  { name: '霓虹车坊', x: -103, z: -62, action: '检修台' },
  { name: '海风电台', x: -283, z: 118, action: '调音台' },
  ...outings,
];

const pi = Math.PI,
  tau = 2 * pi,
  half = pi / 2;
const { sin, cos } = Math;
const ink = 0x191925,
  navy = 0x1c2c41,
  brass = 0xe3a958,
  ivory = 0xffe6bb,
  peach = 0xff9380;
const cyan = 0x65efff,
  red = 0xff5149,
  mint = 0x3bbcb2,
  white = 0xfffbec,
  purple = 0xb88aff;
const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const geometries = {
  brick: new T.BoxGeometry(1, 1, 1),
  pillar: new T.CylinderGeometry(1, 1, 1, 24),
  pipe: new T.CylinderGeometry(1, 1, 1, 8),
  ball: new T.SphereGeometry(1, 12, 9),
  bud: new T.SphereGeometry(1, 7, 5),
  ring: new T.TorusGeometry(1, 0.034, 6, 44),
  trim: new T.TorusGeometry(1, 0.034, 4, 22),
  tire: new T.TorusGeometry(1, 0.31, 12, 28),
  quad: new T.PlaneGeometry(1, 1),
};
function dice(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
function paint(
  w: number,
  h: number,
  painter: (c: CanvasRenderingContext2D, w: number, h: number) => void,
  scale = 1,
  localized = false,
) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  painter(ctx, w, h);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  // Each shared label keeps its existing material and GPU allocation.
  // Decorative artwork and the room's moving objects stay untouched.
  if (localized) {
    const unsubscribe = onLocaleChange(() => {
      ctx.clearRect(0, 0, w, h);
      painter(ctx, w, h);
      map.needsUpdate = true;
    });
    map.addEventListener('dispose', unsubscribe);
  }
  return map;
}
function grad(c: CanvasRenderingContext2D, h: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, 0, 0, h);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  c.fillStyle = g;
}
function line(c: CanvasRenderingContext2D, color: string, width: number, ...pairs: number[]) {
  c.beginPath();
  c.strokeStyle = color;
  c.lineWidth = width;
  for (let i = 0; i < pairs.length; i += 2) c.lineTo(pairs[i]!, pairs[i + 1]!);
  c.stroke();
}
function disk(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function signTexture(text: string, sub: string, color: string, bg: string, style: number, scale = 1) {
  return paint(
    1024,
    256,
    (c, w, h) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.lineWidth = 3;
      c.strokeStyle = color;
      c.strokeRect(9, 9, w - 18, h - 18);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = color;
      c.shadowColor = color;
      c.shadowBlur = 12;
      const font = style === 0 ? 'Georgia, Songti SC, serif' : 'Arial, PingFang SC, sans-serif';
      const title = t(text);
      const size = sub ? 119 : 138;
      c.font = 'bold ' + size + 'px ' + font;
      const width = c.measureText(title)?.width;
      if (width > w - 220)
        c.font = 'bold ' + Math.max(70, Math.floor((size * (w - 220)) / width)) + 'px ' + font;
      c.fillText(title, w / 2, sub ? 105 : h / 2 + 4, w - 220);
      c.shadowBlur = 0;
      if (sub) {
        c.font = '600 37px ' + font;
        c.fillText(t(sub), w / 2, 205, w - 160);
      }
      for (const s of [-1, 1]) {
        const x = 512 + 453 * s;
        for (let i = -1; i <= 1; i++)
          line(c, color, 5, x - 22 * s, h * 0.47 + i * 14, x + 18 * s, h * 0.47 + i * 14);
      }
    },
    scale,
    true,
  );
}

// Painted horizon panels behind real mullions give the windows a distant skyline.
function vista(id: number) {
  const night = id === 2,
    random = dice(781 + id);
  return paint(1536, 640, (c, w, h) => {
    grad(
      c,
      h,
      ...(night
        ? ['#112145', '#473975', '#b34478', '#101b3d']
        : ['#89cbff', '#ffaaa5', '#ffdb89', '#45b2cc']),
    );
    c.fillRect(0, 0, w, h);
    c.shadowColor = night ? '#6ccaff' : '#ffe595';
    c.shadowBlur = 65;
    disk(c, 565, 183, night ? 43 : 92, night ? '#b7e1ff' : '#fff6d2');
    c.shadowBlur = 0;
    for (let j = 0; j < 3; j++) {
      for (let x = -12; x < w;) {
        const wd = 24 + random() * 76;
        const y = 185 + j * 72 + random() * 164;
        c.fillStyle = (night ? ['#5c4975', '#28274e', '#121e37'] : ['#ba859a', '#936a86', '#59627a'])[j]!;
        c.fillRect(x, y, wd, 488 - y);
        for (let i = x + 6; i < x + wd - 8; i += 12)
          for (let k = y + 6; k < 475; k += 15) {
            if (random() < 0.31) {
              c.fillStyle = night ? (random() < 0.5 ? '#ffa559' : '#76bffc') : '#ffc994';
              c.fillRect(i, k, 8, 5);
            }
          }
        x += wd + random() * 10;
      }
    }
    for (let j = 0; j < 410; j++) {
      c.fillStyle = night ? '#ff78ba77' : '#fff4be98';
      c.fillRect(random() * w, 490 + random() * 150, 6 + random() * 58, random() * 4);
    }
    const shade = night ? '#14112e' : '#273b4f';
    for (const x of [138, 870, 1320]) {
      const y = 95 + random() * 190;
      line(c, shade, 18, x - 47, h, x - 15, (h + y) * 0.5, x, y);
      for (let i = -5; i <= 5; i++) {
        const n = i * (32 + random() * 10);
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo(x + n * 0.64, y - 120, x + n, y + Math.abs(n) * 0.7 + 20);
        c.quadraticCurveTo(x + n * 0.6, y - 56, x, y + 14);
        c.fillStyle = shade;
        c.fill();
      }
    }
  });
}

function flooring(id: number) {
  return paint(
    1536,
    1536,
    (c, w, h) => {
      const random = dice(381);
      c.fillStyle = ['#e9d0b8', '#687182', '#773e3b'][id]!;
      c.fillRect(0, 0, w, h);
      const dx = id === 2 ? 33 : 112,
        dy = id === 2 ? 180 : 112;
      for (let x = 0; x < w; x += dx)
        for (let y = id === 2 ? -random() * dy : 0; y < h; y += dy) {
          c.fillStyle = 'rgba(20,13,41,' + random() * 0.14 + ')';
          c.fillRect(x, y, dx, dy);
          c.strokeStyle = id === 0 ? '#ad887b' : '#322e4655';
          c.lineWidth = 1.2;
          c.strokeRect(x, y, dx, dy);
          if (id === 0) {
            c.save();
            c.translate(x, y);
            c.rotate(pi * 0.25);
            c.fillStyle = '#50434c';
            c.fillRect(-6, -6, 12, 12);
            c.restore();
          }
        }
      for (let i = 0; i < 52000; i++) {
        c.fillStyle = random() < 0.5 ? '#fff4d52b' : '#2c1d3425';
        c.fillRect(random() * w, random() * h, id === 2 ? 0.9 : random() * 3, id === 2 ? 11 : random() * 2);
      }
      const shade = c.createRadialGradient(768, 768, 380, 768, 768, 976);
      shade.addColorStop(0, '#160b3100');
      shade.addColorStop(1, '#1e1129a8');
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
    },
    0.75,
  );
}

function lightingFalloff() {
  return paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [x, a] of [
      [0, 1],
      [0.29, 0.74],
      [0.61, 0.24],
      [1, 0],
    ])
      g.addColorStop(x!, 'rgba(255,255,255,' + a + ')');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

// Batch the repeated solids by geometry and surface, including contact shadows.
function furnish(scene: T.Scene, id: number) {
  const colliders: Obstacle[] = [],
    animations: ((dt: number, time: number) => void)[] = [],
    batches = new Map<
      string,
      {
        form: keyof typeof geometries;
        surface: keyof typeof finishes;
        cast: boolean;
        objects: [T.Matrix4, T.Color][];
      }
    >();
  const random = dice(100 + id);
  const falloff = lightingFalloff();
  const finishes = {
    paint: new T.MeshStandardMaterial({ roughness: 0.67, metalness: 0.07 }),
    glow: new T.MeshBasicMaterial(),
    shade: new T.MeshBasicMaterial({ map: falloff, transparent: true, depthWrite: false, opacity: 0.54 }),
    light: new T.MeshBasicMaterial({
      map: falloff,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: 0.27,
    }),
  };
  const dummy = new T.Object3D();
  function put(
    form: keyof typeof geometries,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx: number | T.Quaternion = 0,
    ry = 0,
    rz = 0,
    surface: keyof typeof finishes = 'paint',
    cast = true,
  ) {
    const key = form + surface + cast;
    let batch = batches.get(key);
    if (!batch) {
      batch = { form, surface, cast, objects: [] };
      batches.set(key, batch);
    }
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    if (typeof rx !== 'number') dummy.quaternion.copy(rx);
    else dummy.rotation.set(rx, ry, rz, 'YXZ');
    dummy.updateMatrix();
    batch.objects.push([dummy.matrix.clone(), new T.Color(c)]);
  }
  function box(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    glow = false,
    ry = 0,
    rx = 0,
    rz = 0,
    cast = true,
  ) {
    put('brick', c, x, y, z, w, h, d, rx, ry, rz, glow ? 'glow' : 'paint', cast);
  }
  function cyl(
    c: number,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    glow = false,
    rx = 0,
    rz = 0,
  ) {
    put('pillar', c, x, y, z, r, h, r, rx, 0, rz, glow ? 'glow' : 'paint');
  }
  function ball(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
    glow = false,
    rz = 0,
    ry = 0,
  ) {
    put(id >= 3 && w < 0.18 ? 'bud' : 'ball', c, x, y, z, w, h, d, 0, ry, rz, glow ? 'glow' : 'paint');
  }
  function ring(c: number, x: number, y: number, z: number, r: number, rx = 0, glow = false) {
    put(r < 0.42 ? 'trim' : 'ring', c, x, y, z, r, r, r, rx, 0, 0, glow ? 'glow' : 'paint');
  }
  function rod(c: number, a: number[], b: number[], r: number, glow = false) {
    const A = vec(a[0]!, a[1]!, a[2]!),
      B = vec(b[0]!, b[1]!, b[2]!),
      q = new T.Quaternion().setFromUnitVectors(vec(0, 1, 0), B.clone().sub(A).normalize());
    const length = A.distanceTo(B);
    A.lerp(B, 0.5);
    put('pipe', c, A.x, A.y, A.z, r, length, r, q, 0, 0, glow ? 'glow' : 'paint');
  }
  function plane(
    map: T.Texture,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    ry = 0,
    rx = 0,
    lit = true,
  ) {
    const mat = lit ? new T.MeshBasicMaterial({ map }) : new T.MeshStandardMaterial({ map, roughness: 0.42 });
    const mesh = new T.Mesh(geometries.quad, mat);
    mesh.scale.set(w, h, 1);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0, 'YXZ');
    mesh.receiveShadow = !lit;
    scene.add(mesh);
    return mesh;
  }
  function sign(
    label: string,
    sub: string,
    x: number,
    y: number,
    z: number,
    w: number,
    ink: string,
    bg: string,
    ry = 0,
  ) {
    const key = [label, sub, ink, bg, id === 0, w < 3].join('/');
    if (!letters.has(key)) letters.set(key, signTexture(label, sub, ink, bg, id, w < 3 ? 0.5 : 1));
    return plane(letters.get(key), x, y, z, w, w * 0.25, ry);
  }
  function pool(x: number, z: number, w: number, d: number, c = 0x160c1c, lit = false, y = 0.019) {
    put('quad', c, x, y, z, w, d, 1, -half, 0, 0, lit ? 'light' : 'shade', false);
  }
  function block(x: number, z: number, w: number, d: number, h = 1, ao = true) {
    colliders.push({ x, z, w, d, h });
    if (ao) pool(x, z, w * 1.42 + 0.52, d * 1.46 + 0.52);
  }
  function lamp(color: number, x: number, y: number, z: number, power: number, reach: number) {
    const l = new T.PointLight(color, power, reach, 2);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  }
  function person(n: number, x: number, z: number, face = pi) {
    const p = makePerson(n);
    p.position.set(x, 0, z);
    p.rotation.y = face;
    scene.add(p);
    block(x, z, 0.5, 0.45, 1.78);
    animations.push((dt, time) => p.userData.update(dt, 0, time + 0.72 * n));
    return p;
  }
  function finish() {
    for (const { form, surface, cast, objects } of batches.values()) {
      const mesh = new T.InstancedMesh(geometries[form], finishes[surface], objects.length);
      objects.forEach(([matrix, color], i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
      mesh.receiveShadow = surface === 'paint';
      mesh.castShadow = cast && mesh.receiveShadow;
      if (surface === 'light') mesh.renderOrder = 2;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
    batches.clear();
  }
  return {
    scene,
    box,
    cyl,
    ball,
    ring,
    put,
    rod,
    plane,
    sign,
    pool,
    block,
    lamp,
    person,
    finish,
    random,
    animations,
    colliders,
  };
}

// Rooms with the same architectural finish share their largest textures.
const floors = new Map(),
  skylines = new Map(),
  letters = new Map();
function shell(f: Base, id: number) {
  const { scene, plane, box, block, sign, pool } = f;
  const tone = [0xffdea8, 0x87dfff, 0xff829a][id]!;
  const day = id === 0;
  scene.background = new T.Color(0x101322);
  scene.add(new T.HemisphereLight(day ? 0xfff2dc : 0xc5deff, day ? 0xffc593 : 0xef94cb, day ? 1.45 : 1.24));
  const key = new T.DirectionalLight(day ? 0xffe0ae : 0xaddfff, day ? 1.48 : 0.92);
  key.position.set(-6, 9, 4);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 0.2, far: 36 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.00031;
  key.shadow.normalBias = 0.029;
  // Keep shadows live for the visitor and any peers walking in the room.
  scene.add(key);
  if (!floors.has(id)) floors.set(id, flooring(id));
  plane(floors.get(id), 0, 0, -0.5, 18, 19, 0, -half, false);
  const wall = [0xf5cfa4, 0x485568, 0x473344][id]!;
  const trim = [brass, 0x192e40, 0xbe734e][id]!;
  box(day ? ivory : ink, 0, 5.72, -0.5, 18.4, 0.24, 19.4, false, 0, 0, 0, false);
  if (!skylines.has(id)) skylines.set(id, vista(id));
  const windows = skylines.get(id);
  for (const side of [-1, 1]) {
    const x = 9 * side,
      z = side > 0 ? 9 : -10;
    box(wall, x * 1.012, 2.8, -0.5, 0.22, 5.6, 19.25, false, 0, 0, 0, false);
    box(wall, 0, 2.8, z + side * 0.105, 18.2, 5.6, 0.21, false, 0, 0, 0, false);
    block(x * 1.012, -0.5, 0.22, 19.25, 5.6, false);
    block(0, z + side * 0.105, 18.2, 0.21, 5.6, false);
    for (let y of [0.17, 5.32]) {
      box(trim, x * 0.993, y, -0.5, 0.144, 0.29, 19.1);
      box(trim, 0, y, z - side * 0.07, 18, 0.29, 0.15);
    }
    box(tone, x * 0.986, 5.14, -0.5, 0.051, 0.065, 18.85, true);
    box(tone, 0, 5.14, z - side * 0.16, 17.68, 0.065, 0.048, true);
    // Frames, transoms, shading fins and illuminated sills.
    const mid = id === 1 ? 4.95 : 1.81,
      w = id === 1 ? 5.5 : 10.76;
    const high = id === 1 ? 1.59 : 3.57,
      cy = id === 1 ? 3.51 : 2.71;
    plane(windows, side * 8.962, cy, mid, w, high, -half * side);
    for (let j = 0; j <= 6; j++)
      box(trim, side * 8.89, cy, mid - w * 0.5 + (w * j) / 6, 0.15, high + 0.19, 0.084);
    for (const y of [cy - high * 0.5, cy + high * 0.5, cy + high * 0.25])
      box(trim, side * 8.89, y, mid, 0.18, 0.09, w + 0.12);
    box(tone, side * 8.79, cy - high * 0.5, mid, 0.05, 0.064, w, true);
    pool(side * 8.12, mid, 2.6, w, day ? 0xffbe6d : 0x7546bb, true);
  }
  // Central doorway at the positive-Z wall.
  box(ink, 0, 1.82, 8.93, 4.53, 3.64, 0.14);
  for (let s of [-1, 1]) {
    box(trim, s * 1.04, 1.72, 8.82, 2.02, 3.44, 0.12);
    box(day ? 0x397b7d : 0x283c5c, s * 1.04, 1.85, 8.73, 1.72, 2.72, 0.077);
    box(tone, s * 1.04, 3.25, 8.66, 1.78, 0.064, 0.08, true);
    box(trim, s * 0.28, 1.33, 8.58, 0.065, 0.68, 0.1);
    box(tone, s * 2.19, 1.74, 8.8, 0.055, 3.47, 0.06, true);
  }
  sign('出 口', '返 回 街 道', 0, 4.12, 8.79, 2.74, '#9affe7', '#123647', pi);
}

function palm(f: Base, x: number, z: number, size = 1) {
  const { cyl, rod, ball, ring, block, random } = f;
  block(x, z, 0.94, 0.94, 2.6);
  cyl(0x2f6568, x, 0.46, z, 0.42, 0.9);
  for (const y of [0.1, 0.76, 0.91]) ring(brass, x, y, z, 0.435, half);
  cyl(0x4c382c, x, 0.93, z, 0.385, 0.057);
  for (let i = 0; i < 15; i++) {
    const a = i * 2.399,
      reach = size * (0.38 + random() * 0.58),
      h = size * (0.4 + random() * 1.23);
    const dx = cos(a) * reach,
      dz = sin(a) * reach;
    rod(0x32633c, [x, 0.93, z], [x + dx, 0.95 + h, z + dz], 0.023);
    ball(
      [0x146046, 0x207958, 0x47a565, 0x85b34c][i % 4]!,
      x + dx * 0.82,
      0.96 + h * 0.93,
      z + dz * 0.82,
      0.184,
      0.56 * size,
      0.053,
      false,
      -Math.atan2(reach, h),
      -a,
    );
  }
}

function lounge(f: Base, x: number, z: number, side: number, tint: number) {
  const { box, block, ball, cyl, ring } = f;
  block(x, z, 1.5, 3.74, 1.25);
  box(ink, x, 0.24, z, 1.14, 0.29, 3.6);
  box(tint, x, 0.46, z, 1.38, 0.41, 3.71);
  box(tint, x + side * 0.57, 0.82, z, 0.34, 0.91, 3.69);
  for (let i = -1; i <= 1; i++) {
    box(tint, x, 0.69, z + 1.086 * i, 0.93, 0.18, 1.05);
    ball(i === 0 ? peach : ivory, x + side * 0.3, 0.945, z + 1.09 * i, 0.19, 0.31, 0.42, false, side * 0.29);
  }
  for (let s of [-1, 1]) box(tint, x, 0.74, z + s * 1.74, 1.46, 0.48, 0.24);
  const tx = x - side * 1.86;
  block(tx, z, 1.33, 1.33, 0.68);
  cyl(brass, tx, 0.31, z, 0.12, 0.56);
  cyl(brass, tx, 0.085, z, 0.4, 0.09);
  cyl(0xa45b4c, tx, 0.62, z, 0.69, 0.095);
  ring(brass, tx, 0.656, z, 0.69, half);
  box(ivory, tx, 0.682, z, 0.4, 0.027, 0.31, false, 0.14);
  box(mint, tx, 0.703, z, 0.32, 0.024, 0.28, false, -0.11);
  cyl(ivory, tx + 0.31, 0.77, z - 0.09, 0.081, 0.2);
}

// Beside the ledger, clear of the player's head in the normal walking camera.
// These two faces belong to this hotel, never to a shared furniture batch.
function deskReplies({ plane }: Base) {
  const tape = paint(384, 256, (c, w, h) => {
    grad(c, h, '#4fc6bc', '#114452');
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff0c9';
    c.fillRect(12, 12, 360, 178);
    c.fillStyle = '#f56e44';
    c.fillRect(12, 12, 360, 14);
    c.fillStyle = '#142c3b';
    c.font = 'bold 94px monospace';
    c.fillText('03', 25, 115);
    for (const x of [166, 327]) disk(c, x, 136, 42, '#142c3b');
    c.fillRect(166, 94, 161, 84);
    for (const x of [166, 327]) {
      disk(c, x, 136, 29, '#f8dfb6');
      disk(c, x, 136, 14, '#142c3b');
    }
    line(c, '#78ddd0', 10, 78, 251, 94, 213, 290, 213, 306, 251);
    for (const x of [26, 358]) disk(c, x, 228, 9, '#bbfff4');
    line(c, '#6e3930', 15, 0, 248, w, 248);
    line(c, '#f5c87b', 6, 0, 241, w, 241);
  });
  const lamp = paint(384, 256, (c, w, h) => {
    // The steady glass panes repeat the timing of the light over the entrance.
    c.fillStyle = '#51292b';
    c.fillRect(12, 84, 360, 148);
    c.fillRect(0, 228, w, 28);
    line(c, '#f6b354', 12, 0, 239, w, 239);
    line(c, '#46252a', 34, 9, 99, 192, 22, 375, 99);
    line(c, '#ffca6e', 11, 9, 99, 192, 22, 375, 99);
    grad(c, h, '#bb5934', '#ffad39', '#fff395', '#ff9725');
    for (const x of [27, 109, 191]) c.fillRect(x, 104, x === 191 ? 166 : 66, 106);
    line(c, '#ffdb86', 5, 27, 220, 357, 220);
  });
  const message = plane(tape, 0.69, 1.394, -2.12, 0.79, 0.53, -0.13, -0.15);
  const porch = plane(lamp, 1.3, 1.47, -1.93, 1.02, 0.68, -0.23);
  porch.material.alphaTest = 0.5;
  message.name = 'reply-message';
  porch.name = 'reply-porch';
  message.visible = porch.visible = false;
  return { message, porch };
}

function hotel(f: Base) {
  const { box, cyl, ring, ball, rod, sign, plane, block, pool, lamp, person, random } = f;
  const sea = 0x125451,
    rose = 0xc64757;
  // Inlaid runner leads from the doors to the reception desk.
  const carpet = paint(384, 960, (c, w, h) => {
    c.fillStyle = '#9d3442';
    c.fillRect(0, 0, w, h);
    for (const x of [8, 24, 39, w - 8, w - 24, w - 39]) line(c, '#f3c278', 4, x, 0, x, h);
    for (let y = -24; y < h + 100; y += 112)
      for (let x of [92, 192, 292]) {
        line(c, '#df8a61', 2, x, y - 48, x + 42, y, x, y + 48, x - 42, y, x, y - 48);
        disk(c, x, y, 5, '#ffc984');
      }
  });
  plane(carpet, 0, 0.009, 3.7, 3.6, 9.42, 0, -half, false);
  // Reeded jade backdrop with a rising-sun brass rosette.
  box(sea, 0, 2.76, -4.85, 10.1, 5.52, 0.65);
  block(0, -4.85, 10.1, 0.65, 5.52);
  for (let i = -33; i <= 33; i++) {
    box(i % 5 === 0 ? 0x5a8985 : 0x246960, i * 0.15, 2.75, -4.47, 0.052, 5.4, 0.15);
  }
  for (let i = 0; i < 29; i++) {
    const a = (i * pi) / 28;
    const d = 2.1 + (i % 2) * 0.38;
    rod(brass, [0.48 * cos(a), 2.53 + 0.48 * sin(a), -4.31], [d * cos(a), 2.53 + d * sin(a), -4.31], 0.034);
  }
  cyl(0xffb05e, 0, 2.88, -4.28, 1.22, 0.085, true, half);
  ring(brass, 0, 2.88, -4.21, 1.33);
  sign('鹈 鹕 酒 店', '海 滨 大 堂', 0, 2.68, -4.12, 5.22, '#ffdb94', '#183939');
  for (let s of [-1, 1]) {
    const x = s * 3.78;
    box(0x8b523a, x, 2.29, -4.21, 1.42, 2.66, 0.35);
    for (let i = -2; i <= 2; i++) box(brass, x + i * 0.31, 2.3, -4.005, 0.042, 2.64, 0.05);
    for (let i = 0; i < 8; i++) {
      const y = 1.12 + i * 0.33;
      box(brass, x, y, -4, 1.42, 0.042, 0.1);
      for (let k = -1; k <= 1; k++)
        if (random() < 0.7) ball(0xfad79e, x + k * 0.31, y + 0.165, -3.96, 0.047, 0.075, 0.024);
    }
  }
  // Desk, brass bell, logbook, room keys and the clerk.
  block(0, -1.74, 5.96, 1.29, 1.15);
  box(0x3a2327, 0, 0.51, -1.74, 5.82, 0.97, 1.12);
  for (let i = -29; i <= 29; i++)
    box(i % 4 === 0 ? brass : 0xaf623c, i * 0.097, 0.52, -1.152, 0.066, 0.86, 0.07);
  for (const y of [0.1, 0.92]) box(brass, 0, y, -1.119, 5.85, 0.064, 0.074);
  box(ivory, 0, 1.052, -1.74, 6, 0.165, 1.3);
  box(0xffce64, 0, 0.966, -1.078, 5.82, 0.044, 0.03, true);
  box(sea, 0, 0.56, -1.081, 1.62, 0.51, 0.058);
  sign('前 台', '', 0, 0.567, -1.046, 1.46, '#ffc678', '#153d3e');
  cyl(brass, -0.85, 1.168, -1.48, 0.147, 0.062);
  ball(brass, -0.85, 1.218, -1.48, 0.119, 0.085, 0.119);
  cyl(brass, -0.85, 1.327, -1.48, 0.022, 0.052);
  box(0x583234, 0.75, 1.164, -1.71, 0.68, 0.05, 0.47, false, 0.29);
  box(ivory, 0.75, 1.196, -1.71, 0.59, 0.018, 0.409, false, 0.29);
  // The desk recorder is part of the existing furniture batches.
  box(navy, -0.07, 1.224, -1.52, 0.65, 0.17, 0.39);
  box(ink, -0.07, 1.32, -1.54, 0.59, 0.026, 0.34);
  box(cyan, -0.24, 1.24, -1.32, 0.18, 0.045, 0.009, true);
  for (let i = 0; i < 7; i++) box(brass, 0.02 + 0.028 * i, 1.23, -1.32, 0.008, 0.07, 0.012);
  for (let i = 0; i < 3; i++)
    box(i === 2 ? red : ivory, -0.27 + i * 0.106, 1.344, -1.45, 0.076, 0.03, 0.046, true);
  person(1, -1.02, -2.89, pi + 0.25);
  for (let s of [-1, 1]) {
    const x = s * 2.3;
    cyl(brass, x, 1.45, -1.66, 0.036, 0.59);
    cyl(brass, x, 1.16, -1.66, 0.2, 0.042);
    cyl(0xffdb8c, x, 1.83, -1.66, 0.266, 0.424, true);
    ring(brass, x, 1.62, -1.66, 0.266, half);
    pool(x, -0.93, 2.1, 1.9, 0xff9940, true);
    // Veined columns, lounge seating and brass luggage carts.
    for (const z of [-3.51, 5.89]) {
      const cx = s * 4.81;
      block(cx, z, 1.04, 1.04, 5.6);
      cyl(ivory, cx, 2.8, z, 0.466, 5.6);
      for (let j = 0; j < 12; j++)
        cyl(0xdcb986, cx + 0.463 * cos((tau * j) / 12), 2.8, z + 0.463 * sin((tau * j) / 12), 0.027, 4.71);
      for (const y of [0.18, 0.48, 5.02, 5.31]) cyl(brass, cx, y, z, 0.566, 0.14);
    }
    palm(f, s * 3.85, -1.89, 1.16);
    palm(f, s * 7.22, 6.93, 0.92);
    lounge(f, s * 7.18, 1.56, s, s === 1 ? rose : sea);
    const cx = s * 6.79,
      z = -5.57;
    block(cx, z, 1.7, 0.82, 2.12);
    box(rose, cx, 0.25, z, 1.68, 0.16, 0.85);
    for (let k of [-1, 1]) {
      cyl(brass, cx + k * 0.77, 1.057, z, 0.047, 1.76);
      for (let t of [-1, 1]) ball(ink, cx + k * 0.72, 0.134, z + t * 0.31, 0.125);
    }
    rod(brass, [cx - 0.77, 1.92, z], [cx + 0.77, 1.92, z], 0.05);
    for (let k = 0; k < 3; k++) {
      box([sea, rose, 0x916240][k]!, cx - 0.32 + k * 0.25, 0.486 + k * 0.336, z, 1.04, 0.316, 0.68);
      for (let t of [-1, 1])
        box(brass, cx - 0.32 + k * 0.25 + t * 0.34, 0.487 + k * 0.336, z, 0.065, 0.319, 0.69);
    }
  }
  // Tiered glass chandelier suspended over the carpet.
  for (let k = 0; k < 3; k++) {
    const r = 1.48 - k * 0.45,
      y = 4.98 - k * 0.37;
    ring(brass, 0, y, 1.52, r, half);
    for (let j = 0; j < 22 - 4 * k; j++) {
      const a = (j * tau) / (22 - 4 * k);
      const x = r * cos(a),
        z = 1.52 + r * sin(a);
      cyl(0xffedb8, x, y - 0.19, z, 0.046, 0.374, true);
      ball(0xffce82, x, y - 0.4, z, 0.056, 0.094, 0.056, true);
      if (j % 4 === 0) rod(brass, [x, y, z], [0, 5.5, 1.52], 0.02);
    }
  }
  cyl(brass, 0, 4.92, 1.52, 0.054, 1.38);
  // Rear lift gallery.
  for (const x of [-5.8, 0, 5.8]) {
    box(brass, x, 1.82, -9.89, 3.18, 3.64, 0.2);
    for (const s of [-1, 1]) box(0x694747, x + s * 0.683, 1.6, -9.76, 1.334, 3.2, 0.14);
    sign('客 房 电 梯', '', x, 3.94, -9.73, 2.15, '#ffcb72', '#4d2635');
  }
  lamp(0xffbd74, 0, 3.64, 1.6, 19, 8);
  lamp(0xffce96, -0.3, 3.36, -1.28, 12, 6);
  lamp(0x5ddbd7, 0, 3.91, -6.15, 15, 7);
  pool(0, 1.5, 6.85, 6.85, 0xffbd69, true);
}

function workshop(f: Base) {
  const { scene, box, cyl, ball, rod, put, block, sign, pool, lamp, person, random } = f;
  const yellow = 0xffb926,
    steel = 0x708399,
    scarlet = 0xc92e43;
  // Shop strip lights also appear in the paintwork as long white reflections.
  scene.environment = paint(512, 256, (c, w, h) => {
    grad(c, h, '#27304c', '#85a7c5', '#50607b', '#191a28');
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 86) {
      c.fillStyle = '#efffff';
      c.fillRect(x, 73, 61, 17);
      c.fillStyle = '#ff315c';
      c.fillRect(x, 120, 21, 53);
    }
  });
  scene.environment.mapping = T.EquirectangularReflectionMapping;
  scene.environmentIntensity = 0.64;
  for (const s of [-1, 1]) {
    for (const y of [0.62, 0.96]) box(y === 0.62 ? yellow : ink, s * 8.86, y, -0.5, 0.065, 0.23, 18.8);
    for (let i = 0; i < 5; i++) {
      const z = -8.75 + i * 3.85;
      box(ink, s * 8.63, 2.8, z, 0.4, 5.5, 0.34);
      block(s * 8.65, z, 0.42, 0.39, 5.5);
      for (let j = 0; j < 3; j++) box(yellow, s * 8.63, 0.46 + j * 0.31, z, 0.43, 0.127, 0.353);
      box(steel, s * 4.4, 5.24, z, 8.7, 0.2, 0.21);
      box(ink, s * 3.95, 4.92, z, 5.68, 0.24, 0.49);
      for (let k of [-1, 1]) box(0xeaffff, s * 3.95, 4.79, z + k * 0.131, 5.54, 0.054, 0.097, true);
    }
    for (const x of [1.87, 2.03, 2.19])
      rod(x === 2.03 ? scarlet : steel, [s * x, 5.42, -9.75], [s * x, 5.42, 8.77], 0.069);
  }
  // Scissor lift, warning lines and the customer's custom coupe.
  const z = -4.92;
  block(0, z, 6.84, 3.67, 3.36);
  box(ink, 0, 0.111, z, 6.72, 0.2, 3.52);
  box(steel, 0, 1.288, z, 5.48, 0.25, 2.66);
  box(yellow, 0, 1.186, z, 5.51, 0.15, 2.69);
  for (const s of [-1, 1]) {
    box(ink, s * 3.045, 1.79, z, 0.44, 3.54, 0.57);
    box(yellow, s * 3.045, 1.83, z + 0.304, 0.29, 3.34, 0.061);
    box(cyan, s * 3.045, 3.46, z, 0.531, 0.15, 0.612, true);
    box(ink, 0, 1.422, z + s * 0.87, 5.56, 0.077, 0.53);
    rod(scarlet, [-1.8, 0.18, z + s * 1.02], [1.8, 1.25, z + s * 1.02], 0.11);
    rod(scarlet, [1.8, 0.18, z + s * 0.92], [-1.8, 1.25, z + s * 0.92], 0.11);
    box(yellow, s * 3.68, 0.014, z, 0.096, 0.018, 4.68);
    for (let j = -9; j <= 9; j++) box(yellow, j * 0.375, 0.015, z + s * 2.24, 0.146, 0.02, 0.5, false, 0.58);
  }
  const coupe = makeCar('#12bfc1', 'coupe', true);
  coupe.position.set(0, 1.455, z);
  coupe.rotation.y = half;
  coupe.userData.update(0);
  scene.add(coupe);
  sign('霓 虹 车 坊', '赛 道 检 修', 0, 4.09, -9.67, 6.87, '#6cfaff', '#142436');
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++)
      box(i % 2 === 0 ? red : cyan, s * (4.75 + i * 0.561), 3.2, -9.73, 0.189, 3.2, 0.103, true, 0, 0, -0.52);
    for (let k = 0; k < 4; k++) {
      // Tool drawers and pegboard along both workshop walls.
      const pz = -7.73 + k * 3.52;
      block(s * 8.04, pz, 1.35, 2.98, 2.8);
      box(k % 2 === 0 ? scarlet : navy, s * 8.06, 0.64, pz, 1.26, 1.25, 2.95);
      box(steel, s * 8.06, 1.295, pz, 1.47, 0.093, 3.05);
      for (let i = 0; i < 5; i++) {
        box(ink, s * 7.426, 0.215 + i * 0.22, pz, 0.046, 0.049, 2.76);
        box(steel, s * 7.4, 0.154 + i * 0.22, pz, 0.051, 0.063, 0.61);
      }
      if (k === 3) continue;
      box(ink, s * 8.61, 2.24, pz, 0.18, 1.88, 2.98);
      box(cyan, s * 8.49, 3.091, pz, 0.12, 0.044, 2.79, true);
      for (let i = -3; i <= 3; i++) {
        const len = 0.31 + random() * 0.46;
        cyl(steel, s * 8.427, 2.58 - len * 0.5, pz + i * 0.35, 0.036, len);
        cyl(i % 2 ? yellow : red, s * 8.427, 2.77, pz + i * 0.35, 0.08, 0.34);
        if (i % 2) box(steel, s * 8.429, 2.56 - len, pz + i * 0.35, 0.047, 0.132, 0.15);
      }
    }
    // Tyres, enamel rims, portable compressor.
    for (let j = 0; j < 3; j++) {
      const x = s * (4.98 + j * 0.81),
        pz = j === 1 ? -6.27 : -7.37;
      const n = j === 0 ? 6 : j === 1 ? 3 : 4;
      block(x, pz, 0.91, 0.91, n * 0.244);
      for (let k = 0; k < n; k++) {
        put('tire', ink, x, 0.135 + k * 0.255, pz, 0.393, 0.393, 0.384, half);
        cyl(steel, x, 0.135 + k * 0.255, pz, 0.289, 0.184);
        cyl(navy, x, 0.231 + k * 0.255, pz, 0.164, 0.012);
      }
    }
    const ax = s * 5.81;
    block(ax, 4.35, 1.7, 0.84, 1.3);
    cyl(scarlet, ax, 0.54, 4.35, 0.39, 1.47, false, 0, half);
    for (let k of [-1, 1]) {
      ball(scarlet, ax + 0.74 * k, 0.54, 4.35, 0.19, 0.39, 0.39);
      cyl(ink, ax + 0.49 * k, 0.18, 4.35, 0.17, 0.81, false, half);
    }
    box(steel, ax, 1.06, 4.35, 0.89, 0.34, 0.44);
    for (let i = -2; i <= 2; i++) box(ink, ax + i * 0.151, 1.08, 4.35, 0.064, 0.39, 0.485);
  }
  // Diagnostic bench, hand tools, clipboard, spare parts.
  block(0, -1.64, 3.92, 1.18, 1.18);
  box(scarlet, 0, 0.58, -1.64, 3.8, 1.08, 1.01);
  box(ink, 0, 1.11, -1.64, 4, 0.144, 1.18);
  box(cyan, 0, 1.082, -1.035, 3.83, 0.047, 0.032, true);
  for (let i = 0; i < 4; i++)
    for (const x of [-1.26, 1.26]) box(steel, x, 0.194 + i * 0.231, -1.094, 0.879, 0.058, 0.082);
  sign('检 修 台', '', 0, 0.618, -1.087, 1.43, '#ffc463', '#1d263e');
  box(ivory, 0.28, 1.195, -1.55, 0.52, 0.021, 0.39, false, 0.13);
  for (const x of [-1.52, -1.17, 1.27]) {
    cyl(x > 0 ? yellow : scarlet, x, 1.393, -1.75, 0.108, 0.42);
    cyl(ink, x, 1.611, -1.75, 0.073, 0.066);
  }
  person(6, -0.86, -2.663, pi + 0.22);
  lamp(0x63edff, 0, 3.95, -2.82, 31, 8);
  lamp(0xff286a, -4.6, 2.72, -5.78, 32, 7);
  lamp(0xffd390, 0.84, 2.85, 1.38, 20, 7);
  for (const s of [-1, 1]) {
    pool(s * 3.74, z, 2.93, 6.83, s > 0 ? cyan : red, true);
    for (let j = 0; j < 5; j++) box(ivory, s * 3, 0.011, 1.86 + j * 1.42, 0.123, 0.013, 0.82);
  }
}

// Small emissive meshes animate independently of the fixed console batch.
function spectrum(f: Base, x: number, y: number, z: number, w: number, h: number, count: number) {
  const bars = new T.InstancedMesh(geometries.brick, new T.MeshBasicMaterial(), count);
  const matrix = new T.Matrix4();
  bars.position.set(x, y, z);
  for (let i = 0; i < count; i++)
    bars.setColorAt(i, new T.Color(i % 7 < 3 ? cyan : i % 7 < 5 ? purple : peach));
  bars.frustumCulled = false;
  const dance = (_: number, t: number) => {
    for (let i = 0; i < count; i++) {
      const amplitude =
        h * (0.17 + 0.58 * (0.5 + 0.5 * sin(t * 4 + i * 0.56)) + 0.23 * (0.5 + 0.5 * sin(t * 9 - i * 0.78)));
      matrix.makeScale((w / count) * 0.67, amplitude, 0.023);
      matrix.setPosition(w * ((i + 0.5) / count - 0.5), amplitude * 0.5, 0);
      bars.setMatrixAt(i, matrix);
    }
    bars.instanceMatrix.needsUpdate = true;
  };
  dance(0, 0);
  f.animations.push(dance);
  f.scene.add(bars);
}

function studio(f: Base) {
  const { box, cyl, ring, ball, rod, block, sign, pool, lamp, person, random } = f;
  const oak = 0xac5e45,
    foam = 0x302844,
    pink = 0xff4a85;
  const fabric = 0x754362;
  // Suspended absorbers, ribbed wood and illuminated rear broadcast wall.
  for (let i = -7; i <= 7; i++) {
    box(foam, i * 1.16, 5.36, -0.49, 0.77, 0.416, 17.87);
    if (i % 2 === 0) box(i === 0 ? pink : purple, i * 1.16, 5.13, -0.5, 0.046, 0.032, 17.19, true);
  }
  box(ink, 0, 2.77, -5.71, 10.5, 5.49, 0.51);
  block(0, -5.71, 10.5, 0.51, 5.49);
  for (let i = -29; i <= 29; i++) {
    box(i % 3 === 0 ? 0xbf7957 : oak, i * 0.177, 2.74, -5.404, 0.09, 5.39, 0.113);
  }
  box(0x161326, 0, 2.89, -5.286, 6.9, 3.88, 0.12);
  box(pink, 0, 4.77, -5.172, 6.89, 0.064, 0.082, true);
  box(cyan, 0, 0.98, -5.172, 6.89, 0.064, 0.082, true);
  sign('海 风 电 台', '调 频   9 8 . 6', 0, 3.76, -5.128, 5.08, '#ffa2bc', '#21162f');
  spectrum(f, 0, 1.362, -5.158, 6.27, 1.39, 51);
  for (const s of [-1, 1]) {
    const x = s * 4.3;
    // Pair of monitor towers with separate cones, tweeters and case hardware.
    block(x, -4.85, 1.49, 0.82, 3.6);
    box(navy, x, 1.98, -4.786, 1.41, 3.42, 0.73);
    for (let i = 0; i < 3; i++) {
      const y = 0.96 + i * 1.09,
        r = i === 2 ? 0.243 : 0.496;
      cyl(ink, x, y, -4.37, r, 0.187, false, half);
      cyl(0x37364c, x, y, -4.27, r * 0.72, 0.135, false, half);
      ball(ink, x, y, -4.195, r * 0.41, r * 0.41, r * 0.15);
      ring(i === 2 ? pink : cyan, x, y, -4.24, r, 0, true);
    }
    for (let i = 0; i < 3; i++) {
      const pz = -8.6 + i * 1.96;
      box(ink, s * 8.79, 2.68, pz, 0.33, 4.72, 1.82);
      for (let k = 0; k < 8; k++)
        box(k % 2 ? foam : 0x564569, s * 8.491, 2.57, pz - 0.763 + k * 0.216, 0.41, 4.37, 0.16);
    }
    lounge(f, s * 7.17, 2.02, s, fabric);
    palm(f, s * 6.79, 6.44, 0.84);
    // Floor lamps beside the curved listening area.
    const lx = s * 7.6;
    block(lx, -0.72, 0.58, 0.58, 1.93);
    cyl(ink, lx, 0.064, -0.72, 0.31, 0.112);
    cyl(brass, lx, 0.81, -0.72, 0.034, 1.52);
    ball(s === 1 ? peach : purple, lx, 1.66, -0.72, 0.293, 0.293, 0.293, true);
    pool(lx, -0.72, 3, 3, s === 1 ? peach : purple, true);
  }
  // Vinyl library behind the broadcast wall.
  for (const group of [-1, 0, 1]) {
    const x = group * 5.45;
    block(x, -9.53, 5.17, 0.85, 3.15);
    box(ink, x, 1.48, -9.547, 5.12, 2.96, 0.83);
    for (let j = 0; j < 5; j++) {
      const y = 0.12 + 0.57 * j;
      box(oak, x, y, -9.5, 5.2, 0.08, 0.88);
      for (let i = 0; i < 54; i++)
        box(
          [peach, ivory, mint, brass, fabric, navy][Math.floor(random() * 6)]!,
          x - 2.437 + i * 0.092,
          y + 0.277,
          -9.111,
          0.071,
          0.414 + random() * 0.051,
          0.103,
        );
    }
    cyl(ink, x, 4, -9.821, 0.844, 0.145, false, half);
    cyl(group ? pink : cyan, x, 4, -9.69, 0.276, 0.137, false, half);
    for (let k = 0; k < 5; k++) ring(0x3e3c53, x, 4, -9.724, 0.44 + k * 0.084);
  }
  // Mixing console, channel strips, talkback mic and twin meters.
  block(0, -1.89, 5.45, 1.72, 1.48);
  box(ink, 0, 0.51, -1.89, 5.05, 0.94, 1.46);
  box(oak, 0, 1.002, -1.89, 5.44, 0.137, 1.72);
  box(pink, 0, 0.937, -1.037, 5.28, 0.054, 0.056, true);
  box(navy, 0, 1.101, -1.876, 4.88, 0.105, 1.24);
  for (let i = 0; i < 30; i++) {
    const x = (i - 14.5) * 0.156;
    box(ink, x, 1.17, -1.63, 0.038, 0.022, 0.376);
    box(i % 5 === 0 ? peach : white, x, 1.192, -1.51 - random() * 0.22, 0.098, 0.041, 0.073);
    for (let k = 0; k < 3; k++) cyl([ivory, mint, pink][k]!, x, 1.189, -1.96 - k * 0.146, 0.045, 0.076);
    box(i % 4 ? cyan : pink, x, 1.19, -1.341, 0.077, 0.02, 0.042, true);
  }
  for (const s of [-1, 1]) {
    const x = 1.68 * s;
    box(ink, x, 1.515, -2.346, 1.166, 0.644, 0.162);
    spectrum(f, x, 1.274, -2.252, 1.074, 0.481, 15);
    cyl(0x6b849c, x, 1.163, -2.34, 0.042, 0.206);
  }
  rod(ink, [-0.465, 1.12, -2.33], [-0.258, 1.91, -2.41], 0.027);
  rod(ink, [-0.258, 1.91, -2.41], [0.504, 1.63, -2.73], 0.027);
  ball(ink, 0.504, 1.63, -2.73, 0.081, 0.124, 0.086);
  ring(pink, 0.504, 1.64, -2.683, 0.088, 0, true);
  sign('直 播 中', '', 0, 0.62, -1.142, 1.63, '#ff7798', '#512038');
  person(5, 0.845, -3.18, pi - 0.22);
  lamp(0xff237a, -2.32, 3.06, -2.34, 28, 7);
  lamp(0x50e0ff, 3.46, 3.52, -1.82, 25, 8);
  lamp(0xffaf8e, 0, 3.64, 1.32, 18, 8);
  pool(0, -1.07, 8.34, 2.71, pink, true);
}
export function makeInterior(id: number) {
  if (!Number.isInteger(id) || !venues[id]) throw new RangeError(t('未知场馆'));
  const scene = new T.Scene();
  const f = furnish(scene, id);
  shell(f, [0, 1, 2, 0, 2, 2, 1, 0, 0][id]!);
  [hotel, workshop, studio, ...scenes][id]!({ ...f, paint, grad, line, disk, palm, lounge });
  const replies = id === 0 ? deskReplies(f) : null;
  f.finish();
  const { animations, colliders } = f;
  return {
    scene,
    spawn: { x: 0, z: 6, yaw: 0 },
    exit: { x: 0, z: 7.6 },
    spot: { x: 0, z: 0 },
    colliders,
    update(dt: number, time: number, reply: Reply | null = null) {
      if (replies) {
        replies.message.visible = reply === 'message';
        replies.porch.visible = reply === 'porch';
      }
      for (const animate of animations) animate(dt, time);
    },
  };
}
