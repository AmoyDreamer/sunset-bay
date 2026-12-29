import type { Furnishings } from '../gameplay/interiors.ts';
import * as T from 'three';
import { t } from '../ui/locale.ts';
import { paintBay } from '../ui/venueBoard.ts';

const pi = Math.PI,
  tau = pi * 2,
  half = pi / 2;
const { sin, cos } = Math;
const night = 0x14192e,
  navy = 0x253449,
  oak = 0xb56645,
  cream = 0xffecd3,
  brass = 0xe8a849,
  cyan = 0x71faff,
  rose = 0xff6796,
  peach = 0xff9646,
  indigo = 0x827af2,
  mint = 0x48c3ad,
  cherry = 0xcf4142,
  jade = 0x195949;

function dais(f: Furnishings, x: number, y: number, z: number, r: number, color: number) {
  f.cyl(navy, x, y / 2, z, r, y);
  f.cyl(color, x, y, z, r + 0.04, 0.068, true);
  f.cyl(night, x, y + 0.052, z, r + 0.07, 0.067);
  f.block(x, z, 2 * r, 2 * r, y);
}
function wall(
  f: Furnishings,
  color: number,
  trim: number,
  x: number,
  z: number,
  w: number,
  h: number,
  y = 0,
) {
  f.box(color, x, y + h / 2, z, w, h, 0.36);
  if (y === 0) f.block(x, z, w, 0.37, h);
  for (let s of [-1, 1])
    f.box(trim, x + s * (w * 0.5 - 0.13), y + h * 0.5, z + 0.2, 0.053, h - 0.1, 0.056, true);
}
function cafe(f: Furnishings) {
  const { box, cyl, ring, rod, sign, lamp, plane, paint, pool, block, random, person } = f;
  const coffee = 0x69332b;
  function cup(x: number, y: number, z: number, tone = cream) {
    cyl(tone, x, y + 0.109, z, 0.106, 0.218);
    cyl(coffee, x, y + 0.221, z, 0.092, 0.008);
    ring(tone, x + 0.088, y + 0.108, z, 0.068);
    cyl(tone, x, y + 0.015, z, 0.154, 0.026);
  }
  // Opal-glass pendants, cane shades, a tiled bar and an espresso machine.
  for (let x = -6; x <= 6; x += 2) {
    if (x === 0) continue;
    const y = 3.94 - 0.34 * cos(x * 3.1);
    rod(coffee, [x, 5.57, -0.41], [x, y, -0.41], 0.018);
    cyl(brass, x, y, -0.41, 0.095, 0.24);
    f.ball(0xffefb7, x, y - 0.22, -0.41, 0.196, 0.235, 0.196, true);
    for (let j = 0; j < 8; j++) ring(oak, x, y - 0.069 * j, -0.41, 0.12 + 0.046 * j, half);
  }
  wall(f, jade, brass, 0, -5.15, 12.4, 5.53);
  for (let j = -33; j <= 33; j++)
    box(j % 2 === 0 ? 0x337369 : 0x245849, j * 0.18, 2.7, -4.91, 0.046, 5.35, 0.087);
  sign('潮 汐 咖 啡', '海 岸 烘 焙 所', 0, 3.57, -4.79, 5.05, '#ffe9b6', '#14382b');
  const board = paint(
    448,
    392,
    (c: CanvasRenderingContext2D, w, h) => {
      c.fillStyle = '#102a2b';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff4cd';
      c.font = 'bold 46px PingFang SC,sans-serif';
      c.fillText(t('今日手冲'), 39, 75, 365);
      ['冰滴咖啡', '椰香拿铁', '海盐焦糖'].forEach((name, j) => {
        c.font = '34px PingFang SC,sans-serif';
        c.fillText(t(name), 39, 161 + j * 78, 268);
        c.fillText(['18', '32', '26'][j]!, 330, 161 + j * 78);
        c.fillRect(36, 178 + j * 78, w - 72, 2);
      });
    },
    1,
    true,
  );
  for (const s of [-1, 1]) {
    plane(board, s * 4.23, 3.43, -4.75, 2.36, 2.07);
    for (let j = 0; j < 2; j++) {
      const y = 1.13 + j * 0.64;
      box(oak, s * 3.94, y, -4.62, 3.62, 0.102, 0.56);
      for (let k = -4; k <= 4; k++) {
        const x = s * 3.94 + k * 0.361;
        if (j === 0) cup(x, y + 0.061, -4.59, k % 3 === 0 ? peach : cream);
        else {
          const jarHeight = 0.3 + random() * 0.17;
          cyl(k % 2 ? brass : coffee, x, y + 0.056 + jarHeight * 0.5, -4.59, 0.124, jarHeight);
          cyl(cream, x, y + 0.063 + jarHeight, -4.59, 0.129, 0.04);
        }
      }
    }
    f.lounge(f, s * 7.15, 1.06, s, s > 0 ? jade : cherry);
    f.palm(f, s * 5.14, -2.15, 0.99);
    f.palm(f, s * 7.45, 6.34, 0.78);
    for (const z of [5.06, -6.89]) {
      const x = s * 4.4;
      cyl(brass, x, 0.43, z, 0.085, 0.82);
      cyl(oak, x, 0.864, z, 0.784, 0.115);
      ring(brass, x, 0.891, z, 0.784, half);
      block(x, z, 1.52, 1.52, 0.91);
      cup(x - 0.155, 0.917, z + 0.147);
      cup(x + 0.31, 0.917, z - 0.14, mint);
      for (const k of [-1, 1]) {
        const cx = x + k * 1.32;
        cyl(jade, cx, 0.512, z, 0.39, 0.162);
        cyl(brass, cx, 0.25, z, 0.063, 0.49);
        cyl(brass, cx, 0.081, z, 0.31, 0.082);
        block(cx, z, 0.75, 0.75, 0.65);
      }
    }
    sign(s > 0 ? '单 品 烘 焙' : '今 日 鲜 奶', '', s * 3.1, 2.39, -9.72, 4.4, '#fff6c7', '#973d33');
  }
  block(0, -1.73, 7.34, 1.33, 1.19);
  box(cherry, 0, 0.557, -1.73, 7.22, 1.08, 1.12);
  for (let i = -17; i <= 17; i++)
    for (let j = 0; j < 5; j++)
      box((i + j) % 2 ? 0xd95543 : 0xda5e47, i * 0.206, 0.11 + 0.201 * j, -1.151, 0.192, 0.188, 0.056);
  box(cream, 0, 1.11, -1.73, 7.4, 0.164, 1.36);
  box(0xffbe67, 0, 0.975, -1.096, 7.28, 0.057, 0.059, true);
  sign('取 餐', '', 0, 0.55, -1.079, 1.52, '#ffe5b8', '#7c2520');
  box(jade, -1.64, 1.67, -1.77, 1.89, 0.91, 0.78);
  box(brass, -1.64, 1.992, -1.359, 1.8, 0.147, 0.074);
  box(navy, -1.64, 1.505, -1.353, 1.66, 0.452, 0.124);
  for (let j = 0; j < 3; j++) {
    const x = -2.18 + j * 0.546;
    cyl(brass, x, 1.849, -1.226, 0.079, 0.16, false, half);
    cup(x, 1.201, -1.197);
    cup(x, 2.131, -1.76);
  }
  for (let i = 0; i < 4; i++) cup(0.071 + i * 0.434, 1.192, -1.58, i % 2 ? mint : cream);
  box(oak, 0.78, 0.082, -2.97, 1.37, 0.164, 1.14);
  person(1, 0.78, -2.95, pi - 0.19).position.y = 0.164;
  pool(0, -1.3, 8.2, 3.42, peach, true);
  lamp(0xffc77e, 0, 3.18, -1.22, 16, 8);
  lamp(0xffce81, -4.41, 3.65, 1.71, 16, 7);
  lamp(0xffe183, 4.51, 3.13, 2, 14, 7);
}

function arcade(f: Furnishings) {
  const { box, ball, sign, block, plane, paint, person, pool, lamp } = f;
  const screens = [cyan, rose, peach].map((color, k) =>
    paint(416, 352, (c: CanvasRenderingContext2D, w, h) => {
      c.fillStyle = '#10122c';
      c.fillRect(0, 0, w, h);
      c.fillStyle = ['#47edff', '#fe55b3', '#ffc64a'][k]!;
      c.font = 'italic 900 34px Arial';
      c.fillText(['TURBO 88', 'STAR DRIFT', 'LAGOON'][k]!, 28, 55);
      for (let i = 0; i < 18; i++) {
        c.fillRect((i * 137) % w, ((i * 59) % 155) + 56, 4, 4);
        const y = 181 + i * i * 0.48;
        c.fillRect(0, y, w, 2);
      }
      c.beginPath();
      c.lineWidth = 3;
      for (let i = -5; i <= 5; i++) {
        c.moveTo(202 + i * 19, 181);
        c.lineTo(202 + i * 184, 352);
      }
      c.strokeStyle = c.fillStyle;
      c.stroke();
      c.fillStyle = '#fff4da';
      for (let j = 0; j < 10; j++) c.fillRect(w * 0.5 - 69 + j * 2, 97 + j * 6, 138 - j * 4, 5);
      for (let y = 0; y < h; y += 4) {
        c.fillStyle = '#0600174d';
        c.fillRect(0, y, w, 1.5);
      }
    }),
  );
  function cabinet(x: number, z: number, k: number, yaw: number) {
    const tone = [cyan, rose, peach][k],
      c = cos(yaw),
      s = sin(yaw);
    const part = (
      col: number,
      dx: number,
      y: number,
      dz: number,
      w: number,
      h: number,
      d: number,
      lit = false,
      rx = 0,
    ) => box(col, x + dx * c + dz * s, y, z + dz * c - dx * s, w, h, d, lit, yaw, rx);
    part(night, 0, 1.23, 0, 1.6, 2.46, 1.03);
    part(navy, 0, 1.1, 0.647, 1.66, 0.216, 0.59);
    part(tone!, 0, 1.012, 0.942, 1.57, 0.036, 0.055, true);
    part(tone!, 0, 2.31, 0.551, 1.42, 0.15, 0.11, true);
    for (const j of [-1, 1]) {
      part(tone!, j * 0.763, 1.25, 0.533, 0.048, 2.37, 0.056, true);
      part(navy, j * 0.101, 0.632, 0.531, 0.081, 0.184, 0.047);
    }
    plane(screens[k]!, x + s * 0.55, 1.748, z + c * 0.55, 1.31, 0.948, yaw);
    part(cream, -0.37, 1.297, 0.73, 0.039, 0.24, 0.039);
    ball(cherry, x - 0.37 * c + 0.73 * s, 1.439, z + 0.37 * s + 0.73 * c, 0.092);
    for (let i = 0; i < 3; i++)
      part(i % 2 ? peach : rose, 0.12 + i * 0.16, 1.238, 0.73, 0.112, 0.078, 0.112, true);
    const side = Math.abs(s) > 0.5;
    block(x + s * 0.21, z + c * 0.21, side ? 1.54 : 1.63, side ? 1.63 : 1.54, 2.46);
    pool(x + s * 0.71, z + c * 0.71, 2.67, 2.67, tone, true);
  }
  wall(f, navy, rose, 0, -6.86, 13.21, 5.38);
  for (let i = -6; i <= 6; i++)
    box(i % 2 ? indigo : rose, i * 0.96, 2.59, -6.618, 0.062, 5.05, 0.09, true, 0, 0, -0.48);
  sign('幻光街机厅', '锁 定 光 标', 0, 4.058, -6.39, 6.76, '#f583da', '#161234');
  for (let j = -2; j <= 2; j++) cabinet(j * 1.99, -5.72, (j + 3) % 3, 0);
  cabinet(0, -2.08, 1, 0);
  person(4, -1.65, -1.41, pi + 0.42);
  for (let s of [-1, 1]) {
    for (let j = 0; j < 5; j++) cabinet(6.88 * s, -3.54 + j * 2.13, j % 3, -s * half);
    for (let j = 0; j < 5; j++) {
      box(j % 2 ? rose : cyan, s * (0.84 + j * 1.38), 5.36, -0.46, 0.152, 0.054, 16.7, true);
    }
    lamp(s < 0 ? 0x294aff : 0xff35bf, s * 4, 2.9, 0.5, 26, 7);
  }
  lamp(0xfa75e6, 0.38, 3.34, -1.38, 14, 8);
  // Lane grid and wall-high 8-bit skyline.
  for (let j = -4; j <= 4; j++) box(indigo, j * 1.4, 0.017, 1.17, 0.022, 0.01, 14.43, true);
  for (let j = 0; j < 10; j++) box(indigo, 0, 0.018, -4.64 + j * 1.39, 12, 0.01, 0.023, true);
}

function observatory(f: Furnishings) {
  const { scene, box, ball, sign, plane, paint, block, disk, person, animations, random, lamp, pool } = f;
  const sky = paint(1536, 512, (c: CanvasRenderingContext2D, w, h) => {
    f.grad(c, h, '#060f26', '#271e58', '#502570', '#1d1541');
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4100; i++) {
      const x = random() * w;
      const y = i < 1000 ? random() * h : 86 + x * 0.16 + (random() + random() - 1) * 168;
      disk(c, x, y, random() ** 3 * 2.7, 'rgba(163,198,255,' + (0.2 + random() * 0.8) + ')');
    }
    for (let j = 0; j < 8; j++) {
      const x = 71 + j * 201,
        y = 101 + random() * 330;
      let x0 = x,
        y0 = y;
      for (let k = 0; k < 6; k++) {
        const x1 = x0 + (random() - 0.35) * 107,
          y1 = y0 + (random() - 0.5) * 137;
        f.line(c, '#92cfff9b', 1, x0, y0, x1, y1);
        disk(c, x1, y1, random() * 2 + 2, '#fff8e2');
        x0 = x1;
        y0 = y1;
      }
    }
  });
  plane(sky, 0, 2.82, -9.709, 17.86, 5.48);
  for (const s of [-1, 1]) {
    plane(sky, 8.68 * s, 2.82, -0.51, 18.68, 5.47, -s * half);
    block(s * 8.76, -0.51, 0.21, 18.55, 5.5, false);
    for (let j = 0; j < 3; j++) {
      const x = s * 6.64,
        z = 4.63 - j * 3.52;
      dais(f, x, 0.94, z, 0.746, [indigo, cyan, peach][j]!);
      ball([peach, indigo, mint][j]!, x, 1.77, z, 0.571, 0.571, 0.571, true);
      f.put('ring', brass, x, 1.77, z, 0.831, 0.831, 0.831, 1.38, 0, 0.12, 'glow');
      pool(x, z, 3.4, 3.4, [peach, indigo, mint][j], true);
    }
  }
  // The orbit plane is tilted toward the visitor like a mechanical astrolabe.
  const system = new T.Group();
  system.position.set(0, 2.95, -5.69);
  system.rotation.x = -0.53;
  scene.add(system);
  const sphere = new T.SphereGeometry(1, 32, 18);
  const body = (r: number, color: number, parent: T.Object3D) => {
    const b = new T.Mesh(sphere, new T.MeshBasicMaterial({ color }));
    b.scale.setScalar(r);
    parent.add(b);
    return b;
  };
  body(0.628, 0xffda80, system);
  const halo = paint(256, 256, (c: CanvasRenderingContext2D) => {
    const gradient = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, '#ffea8f');
    gradient.addColorStop(0.39, '#ff993766');
    gradient.addColorStop(1, '#ff452000');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 256, 256);
  });
  const star = new T.Sprite(
    new T.SpriteMaterial({ map: halo, transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
  );
  star.scale.set(4.41, 4.41, 1);
  system.add(star);
  for (let i = 0; i < 3; i++) {
    const radius = 1.4 + i * 0.987;
    const orbit = new T.Mesh(
      new T.TorusGeometry(radius, 0.018, 6, 84),
      new T.MeshBasicMaterial({ color: [0xffb34f, 0x62dbe3, 0xc986fa][i]! }),
    );
    orbit.rotation.x = half;
    system.add(orbit);
    const planet = body(0.182 + i * 0.088, [0xff8151, 0x6aeede, 0xd2a3ff][i]!, system);
    animations.push((dt, t) => {
      const phase = t * (0.61 - i * 0.175) + 2.13 * i;
      planet.position.set(radius * cos(phase), 0, radius * sin(phase));
    });
  }
  sign('星港天文馆', '三 星 连 珠', -6.67, 3.9, -9.58, 3.45, '#c4ddff', '#152555');
  box(night, 0, 0.672, -5.93, 6.42, 1.32, 3.51);
  box(indigo, 0, 1.3, -5.93, 6.56, 0.071, 3.59, true);
  block(0, -5.93, 6.51, 3.55, 3.89);
  dais(f, 0, 1.07, -2.29, 1.21, cyan);
  for (let i = 0; i < 3; i++) f.ring([peach, cyan, indigo][i]!, 0, 1.213, -2.29, 0.36 + i * 0.31, half, true);
  for (let j = -1; j <= 1; j++) ball(cream, j * 0.43, 1.31, -1.64, 0.083, 0.083, 0.083, true);
  person(4, 1.84, -2.41, pi - 0.48);
  lamp(0xff8548, 0, 2.82, -4.28, 19, 7);
  lamp(0x5267fd, -3.11, 3.88, 1.52, 25, 8);
  lamp(0x8d9afd, 3.74, 3.28, 0.32, 21, 7);
}

function aquarium(f: Furnishings) {
  const { box, ball, block, sign, plane, paint, random, animations, pool, person, lamp, scene } = f;
  const blue = 0x124563;
  const reef = paint(1536, 512, (c: CanvasRenderingContext2D, w, h) => {
    f.grad(c, h, '#50e0ef', '#0d81ac', '#0c426d', '#091e3c');
    c.fillRect(0, 0, w, h);
    for (let j = 0; j < 64; j++) {
      const x = random() * w;
      c.fillStyle = '#71e6ea16';
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + random() * 120, 0);
      c.lineTo(x - 76, random() * 440 + 70);
      c.fill();
    }
    for (let j = 0; j < 180; j++) {
      const x = random() * w,
        y = 145 + random() * 232;
      c.fillStyle = '#073e6499';
      c.beginPath();
      c.ellipse(x, y, 4 + random() * 14, 6, 0, 0, tau);
      c.fill();
      c.beginPath();
      c.moveTo(x - 8, y);
      c.lineTo(x - 22, y - 6);
      c.lineTo(x - 22, y + 6);
      c.fill();
    }
    for (let i = 0; i < 480; i++) f.disk(c, random() * w, random() * h, 1 + random() ** 3 * 3, '#bbfffd66');
  });
  plane(reef, 0, 2.65, -9.58, 17.58, 5.24);
  for (const s of [-1, 1]) {
    plane(reef, s * 8.58, 2.68, -0.45, 18.04, 5.25, -s * half);
    block(s * 8.19, -0.45, 1.31, 18.24, 5.6);
    // Tall acrylic viewing windows behind brass railings.
    for (let j = 0; j < 6; j++) box(blue, s * 7.49, 2.78, j * 3.281 - 8.65, 0.25, 5.57, 0.31);
    for (let y of [0.45, 5.19]) box(blue, s * 7.49, y, -0.49, 0.35, 0.87, 18.55);
    box(cyan, s * 7.37, 0.9, -0.52, 0.152, 0.067, 18.48, true);
    for (let j = 0; j < 22; j++) {
      const x = s * 7.98,
        z = random() * 16.8 - 8.32;
      ball(j % 2 ? mint : 0x0e7b95, x, 1.2, z, 0.145, 0.71 + random() * 0.54, 0.115, false, 0.24 * sin(j));
    }
    pool(6.91 * s, -0.46, 4.6, 18.1, cyan, true);
  }
  block(0, -7.11, 15.12, 5.13, 5.53);
  box(blue, 0, 0.535, -4.692, 15.23, 1.069, 0.66);
  box(cyan, 0, 1.086, -4.692, 15.27, 0.058, 0.71, true);
  box(blue, 0, 5.12, -4.68, 15.56, 0.95, 0.67);
  sign('潜 蓝 水 族 馆', '水 母 救 护 站', 0, 5.01, -4.28, 4.27, '#92fff0', '#0a394f');
  for (let i = 0; i < 46; i++) {
    const x = random() * 14.1 - 7.05,
      z = -4.92 - random() * 3.37;
    const h = 0.41 + random() * 0.94;
    ball([0x0b536a, 0x1a758b, 0x35587d][i % 3]!, x, 0.64, z, 0.69, h, 0.66);
    for (let j = -1; j <= 1; j++)
      ball(
        [peach, rose, mint, indigo][i % 4]!,
        x + 0.22 * j,
        h + 0.71,
        z,
        0.069,
        0.192 + random() * 0.38,
        0.076,
        false,
        -0.46 * j,
      );
  }
  // Instanced bells and tendrils use the same swim phase for each jellyfish.
  const bells = new T.InstancedMesh(
    new T.SphereGeometry(1, 20, 12, 0, tau, 0, half + 0.19),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.85, side: T.DoubleSide }),
    15,
  );
  const arms = new T.InstancedMesh(
    new T.CylinderGeometry(0.035, 0.012, 1, 6),
    new T.MeshBasicMaterial(),
    15 * 8,
  );
  bells.frustumCulled = arms.frustumCulled = false;
  scene.add(bells, arms);
  const all = Array.from({ length: 15 }, (_, i) => {
    const color = new T.Color([0xff80e1, 0xb4eaff, 0x93ffdd, 0xffadd2][i % 4]);
    bells.setColorAt(i, color);
    for (let j = 0; j < 8; j++) arms.setColorAt(i * 8 + j, color);
    return {
      x: ((i % 8) - 3.5) * 1.83 + random() * 0.49,
      y: 2.89 + 0.63 * cos(i * 3.86),
      z: -5.55 - random() * 2.64,
      r: 0.23 + random() * 0.281,
    };
  });
  const dummy = new T.Object3D();
  animations.push((_, t) => {
    all.forEach(({ x, y, z, r }, i) => {
      x += 0.34 * cos(t * 0.51 + i);
      y += 0.37 * sin(t * 0.64 + i * 1.87);
      const size = r * (1 + 0.12 * cos(t * 2.2 + i));
      dummy.position.set(x, y, z);
      dummy.rotation.z = 0;
      dummy.scale.set(size, r * 0.86, size);
      dummy.updateMatrix();
      bells.setMatrixAt(i, dummy.matrix);
      for (let j = 0; j < 8; j++) {
        const a = (j * tau) / 8,
          len = r * (1.4 + 0.34 * cos(t * 2 + j));
        dummy.position.set(x + r * 0.57 * cos(a), y - len * 0.5, z + r * 0.55 * sin(a));
        dummy.rotation.z = sin(t * 2 + i + j) * 0.23;
        dummy.scale.set(0.76, len, 0.76);
        dummy.updateMatrix();
        arms.setMatrixAt(i * 8 + j, dummy.matrix);
      }
    });
    bells.instanceMatrix.needsUpdate = arms.instanceMatrix.needsUpdate = true;
  });
  box(blue, 0, 0.58, -1.92, 3.7, 1.16, 1.38);
  box(cyan, 0, 1.19, -1.92, 3.84, 0.06, 1.44, true);
  box(night, 0, 1.23, -1.92, 3.82, 0.07, 1.4);
  block(0, -1.92, 3.84, 1.44, 1.3);
  for (let j = -3; j <= 3; j++) f.cyl(j % 2 ? rose : cyan, j * 0.407, 1.278, -1.78, 0.085, 0.045, true);
  sign('观 测 台', '', 0, 0.658, -1.207, 2.03, '#78eaff', '#172c42');
  person(2, -2.48, -1.97, pi + 0.41);
  const blueLight = lamp(0x16eafc, -3, 3.22, -3.36, 27, 9);
  animations.push((_, t) => (blueLight.intensity = 26 + 3 * sin(t * 1.39)));
  lamp(0x2c9fff, 3.61, 3.41, -3.44, 25, 8);
  lamp(0x78bdff, 0.87, 3.73, 3.39, 19, 8);
  pool(0, -3.93, 14.29, 4.8, cyan, true);
}

function gallery(f: Furnishings) {
  const { plane, paint, box, ball, block, sign, person, lamp, pool } = f;
  const walls = 0xfff5da;
  const paintings = [0, 1, 2].map((i) =>
    paint(1024, 256, (c: CanvasRenderingContext2D, w, h) => paintBay(c, w, h, i)),
  );
  wall(f, walls, brass, 0, -5.24, 12.5, 5.49);
  box(night, 0, 2.79, -4.94, 11.19, 2.91, 0.17);
  plane(paintings[0]!, 0, 2.79, -4.81, 10.99, 2.75);
  sign('环 湾 美 术 馆', '', 0, 4.832, -4.95, 3.28, '#ffe6c4', '#59242f');
  plane(paintings[1]!, 0, 2.87, -9.68, 11.56, 2.89);
  plane(paintings[2]!, 0, 2.85, -5.471, 10.8, 2.7, pi);
  const scarlet = 0xf95b39;
  for (const s of [-1, 1]) {
    // Curved mobile sculptures, cast shadows, spotlight tracks and plinths.
    for (let i = 0; i < 2; i++) {
      const x = 5.7 * s,
        z = i === 1 ? 3.16 : -1.83;
      block(x, z, 1.89, 1.89, 3.65);
      box(walls, x, 0.51, z, 1.89, 1.02, 1.89);
      box(night, x, 1.048, z, 1.6, 0.077, 1.6);
      const tone = i === 0 ? scarlet : jade;
      for (let j = 0; j < 3; j++) {
        f.put('ring', tone, x + (j - 1) * 0.29, 2.38, z, 1.27, 1.27, 2.53, 0.24 * s, j * 0.68, 0.614);
      }
      ball(brass, x, 2.427, z, 0.598);
      pool(x, z, 3.13, 3.13, peach, true);
    }
    for (let j = -2; j <= 2; j++) {
      f.cyl(night, s * 2.84, 5.24, j * 3, 0.174, 0.54);
      f.cyl(cream, s * 2.84, 4.945, j * 3, 0.17, 0.053, true);
    }
    box(night, s * 2.84, 5.49, 0, 0.078, 0.11, 16);
    box(oak, s * 5.6, 0.47, -7.32, 3.52, 0.15, 0.79);
    block(s * 5.6, -7.32, 3.52, 0.79, 0.55);
    for (let j of [-1, 1]) box(night, s * 5.6 + j * 1.39, 0.213, -7.32, 0.175, 0.433, 0.67);
  }
  block(0, -1.962, 3.16, 1.42, 1.1);
  box(walls, 0, 0.571, -1.962, 3.069, 1.143, 1.37);
  box(oak, 0, 1.172, -1.962, 3.153, 0.078, 1.426);
  plane(paintings[0]!, 0, 1.222, -1.962, 2.76, 0.69, 0, -half);
  for (let x of [-0.694, 0, 0.694]) box(night, x, 1.231, -1.962, 0.023, 0.016, 0.724);
  sign('修 复 区', '', 0, 0.675, -1.246, 1.69, '#fff4d8', '#733f24');
  person(7, 2.1, -2.29, pi - 0.63);
  lamp(0xffe2bd, -2, 4, -3.41, 13, 7);
  lamp(0xffd5b7, 2, 4, -3.41, 13, 7);
  lamp(0xffebd6, 0, 4.3, 2.93, 18, 7);
}

function nursery(f: Furnishings) {
  const { box, cyl, ball, rod, block, sign, lamp, person, random, pool } = f;
  const bark = 0x703c32;
  function bloom(x: number, y: number, z: number, tone: number, r: number) {
    for (let j = 0; j < 5; j++)
      ball(
        tone,
        x + 0.82 * r * cos((j * tau) / 5),
        y + 0.82 * r * sin((j * tau) / 5),
        z,
        r * 0.62,
        r * 0.62,
        r * 0.34,
      );
    ball(brass, x, y, z + 0.03, r * 0.553);
  }
  function bed(x: number, z: number, w: number, d: number, n: number) {
    block(x, z, w, d, 1.36);
    box(oak, x, 0.4, z, w, 0.8, d);
    box(bark, x, 0.81, z, w - 0.11, 0.073, d - 0.12);
    box(brass, x, 0.682, z, w + 0.012, 0.084, d + 0.01);
    for (let j = 0; j < n; j++) {
      const X = x + (random() - 0.5) * (w - 0.28),
        Z = z + (random() - 0.5) * (d - 0.33),
        h = 0.34 + random() * 0.68;
      rod(jade, [X, 0.8, Z], [X, 0.8 + h, Z], 0.027);
      for (const s of [-1, 1])
        ball(
          s > 0 ? 0x338469 : 0x87b345,
          X + 0.117 * s,
          0.84 + 0.46 * h,
          Z,
          0.082,
          0.193,
          0.058,
          false,
          -s * 0.86,
        );
      bloom(X, 0.84 + h, Z, [rose, cream, peach, cherry, indigo][j % 5]!, 0.08 + random() * 0.096);
    }
  }
  // Trusses and translucent roof panels catch reflected amber sunlight.
  for (let i = -4; i <= 4; i++) {
    box(jade, i * 2, 5.412, -0.45, 0.131, 0.23, 18.79);
    box(i % 2 ? 0xffe2aa : 0xcbe5c1, i * 2, 5.489, -0.34, 1.92, 0.038, 18.51, true);
  }
  for (let i = -4; i <= 4; i++) box(jade, 0, 5.193, i * 2, 17.72, 0.184, 0.163);
  for (const s of [-1, 1]) {
    for (const z of [-5, 1.42, 6.4]) f.palm(f, s * 7.48, z, 1.27);
    for (let j = 0; j < 3; j++) {
      const x = s * (3.75 + j * 1.32),
        y = 3.25 + random() * 0.74,
        z = s * 1.05;
      cyl(oak, x, y, z, 0.314, 0.325);
      for (const k of [-1, 1]) rod(bark, [x + 0.28 * k, y, z], [x, 5.38, z], 0.016);
      for (let k = 0; k < 9; k++)
        ball(
          k % 2 ? 0x57ab5a : jade,
          x + 0.344 * sin(k * 1.29),
          y + 0.13 * cos(k),
          z + 0.178 * cos(k * 2),
          0.15,
          0.394,
          0.092,
          false,
          k,
        );
    }
    for (let j = 0; j < 3; j++) bed(s * 4.78, -5.58 + j * 4.81, 2.78, 2.48, 10);
    pool(s * 4.78, 1, 5, 11, 0xe6a54f, true);
  }
  wall(f, jade, brass, 0, -7.62, 12.34, 5.41);
  for (let j = -12; j <= 12; j++) {
    const h = 1.97 + random() * 1.45;
    box(j % 2 ? 0x4f994e : 0x296a56, j * 0.458, h * 0.5, -7.249, 0.423, h, 0.284);
    bloom(j * 0.458, h - 0.352, -7.039, j % 2 ? peach : cream, 0.155);
  }
  sign('云 岭 花 房', '一 枝 一 夏', 0, 4.05, -7.255, 5.33, '#ffe9bd', '#19392f');
  bed(0, -2.13, 3.94, 1.61, 6);
  sign('育 苗 台', '', 0, 0.469, -1.29, 1.627, '#f9ffe2', '#183e2b');
  person(3, -2.39, -1.821, pi + 0.49);
  lamp(0xffdf97, -2.28, 4.26, -2.67, 16, 7);
  lamp(0xc6ffdc, 2.53, 4.36, 1.32, 21, 9);
}
export const scenes = [cafe, arcade, observatory, aquarium, gallery, nursery];
