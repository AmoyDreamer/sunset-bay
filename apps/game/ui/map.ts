import type { Game } from '../state.ts';
import type { Point } from '../../../modules/simulation/sim.ts';
import { venues } from '../gameplay/interiors.ts';
import {
  destinations,
  tapes,
  route,
  missions,
  wrap,
  clamp,
  cityBounds,
} from '../../../modules/simulation/sim.ts';
import { parcel } from '../render/expansion.ts';
import { t, locale } from './locale.ts';

const { west, east, north, south, beach, verge } = cityBounds;
const largeRadius = Math.max(beach - west, south - north) * 0.5 + 70,
  center = { x: (west + beach) * 0.5, z: (north + south) * 0.5 },
  tau = 2 * Math.PI;
const cells: (Point & { kind: ReturnType<typeof parcel> })[] = [];
for (let x = west + 45; x < east; x += 90)
  for (let z = north + 45; z < south; z += 90) {
    cells.push({ x, z, kind: parcel(x, z) });
  }
const green = new Set([
  'park',
  'reservoir',
  'orchard',
  'forest',
  'garden',
  'glasshouse',
  'lighthouse',
  'plaza',
]);
const cargo = new Set(['tanks', 'depot', 'crane', 'warehouse', 'solar', 'wind', 'industrialStacks']);
const canyon = new Set(['arch', 'mesa', 'scrub', 'butte', 'lodge']);
const airport = new Set(['terminal', 'runway', 'hangar', 'apron', 'control', 'cargoBay']);
const sports = new Set(['tennis', 'pool', 'stadium']);

export function mapTarget(u: number, v: number) {
  return {
    x: clamp(center.x + largeRadius * (u * 2 - 1), west - verge + 3, beach - 1),
    z: clamp(center.z + largeRadius * (v * 2 - 1), north - verge + 4, south + verge - 4),
  };
}
export function mapDraw(
  canvas: HTMLCanvasElement,
  g: Omit<Game, 'p'> & { p: Point & { speed?: number; yaw?: number } },
  big = false,
) {
  const ctx = canvas.getContext('2d')!;
  const r = canvas.width / 2,
    scale = r / (big ? largeRadius : 108 + Math.abs(g.p.speed ?? 0) * 0.64),
    focus = big ? center : g.p;
  const yaw = big ? 0 : g.cameraYaw;
  ctx.clearRect(0, 0, r * 2, r * 2);
  ctx.save();
  ctx.translate(r, r);
  function disc(x: number, z: number, r: number, c: string | null, stroke?: string | null, w?: number) {
    ctx.beginPath();
    ctx.arc(x, z, r, 0, tau);
    if (c) {
      ctx.fillStyle = c;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w!;
      ctx.stroke();
    }
  }
  if (!big) {
    disc(0, 0, r - 13, '#16162ab0', '#ffffffaa', 3);
    disc(0, 0, r - 21, '#16283f', null);
    ctx.clip();
  }
  ctx.rotate(-yaw);
  ctx.scale(scale, scale);
  ctx.translate(-focus.x, -focus.z);
  ctx.fillStyle = '#195367';
  ctx.fillRect(west - 670, north - 670, east - west + 1340, south - north + 1340);
  if (big) {
    ctx.fillStyle = '#ffffff0a';
    for (let x = west - 180; x <= east + 180; x += 90) ctx.fillRect(x, north - 200, 1.4, south - north + 400);
    for (let z = north - 180; z <= south + 180; z += 90) ctx.fillRect(west - 200, z, east - west + 400, 1.4);
  }
  ctx.fillStyle = '#207083';
  ctx.fillRect(west - 41, north - 35, beach - west + 67, south - north + 70);
  ctx.fillStyle = '#aa8f74';
  ctx.fillRect(10, north - 14, 37, south - north + 28);
  ctx.fillRect(44, -52, 53, 23);
  ctx.fillStyle = '#545468';
  ctx.fillRect(west - 14, north - 14, east - west + 28, south - north + 28);
  const span = big ? 2000 : r / scale + 62;
  for (const { x, z, kind } of cells) {
    if (Math.abs(x - focus.x) > span || Math.abs(z - focus.z) > span) continue;
    ctx.fillStyle = '#38364a';
    ctx.fillRect(x - 36, z - 36, 72, 72);
    if (airport.has(kind!)) {
      ctx.fillStyle = '#495366';
      ctx.fillRect(x - 34, z - 34, 68, 68);
      if (kind === 'runway') {
        ctx.fillStyle = '#222d42';
        ctx.fillRect(x - 22, z - 35, 44, 70);
        ctx.fillStyle = '#ccd1c8';
        for (const s of [-1, 1]) {
          ctx.fillRect(x + 16 * s, z - 33, 1.38, 66);
          ctx.fillRect(x - 1, z + 16 * s, 2.4, 12);
        }
      } else if (kind === 'apron' || kind === 'cargoBay') {
        ctx.fillStyle = '#becfdd';
        ctx.fillRect(x - 3, z - 25, 6, 50);
        ctx.fillRect(x - 24, z - 4, 48, 7);
        ctx.fillRect(x - 11, z + 17, 22, 4);
      } else {
        ctx.fillStyle = '#27334c';
        ctx.fillRect(x - 23, z - 27, 46, 54);
        if (kind === 'control') disc(x, z, 13, '#c2c6af');
      }
    } else if (canyon.has(kind!)) {
      const size = kind === 'scrub' ? 8 : kind === 'butte' ? 27 : 20;
      ctx.fillStyle = '#855744';
      ctx.fillRect(x - 34, z - 34, 68, 68);
      disc(x + 8, z - 6, size, '#b4704b', '#ca9267', 2);
      disc(x - 9, z + 10, size * 0.81, '#754839', '#9e614c', 2);
      if (kind === 'arch') {
        ctx.fillStyle = '#f2b386';
        ctx.fillRect(x - 7, z - 21, 14, 42);
      }
    } else if (kind === 'canal' || kind === 'twins') {
      ctx.fillStyle = '#277b98';
      ctx.fillRect(x - 35, z - 11, 70, 22);
      ctx.fillStyle = '#b8b3a8';
      ctx.fillRect(x - 3.2, z - 15, 6.4, 30);
      ctx.fillStyle = '#203148';
      for (const s of [-1, 1]) ctx.fillRect(x - 20, z + s * 22 - 9, 40, 18);
    } else if (green.has(kind!)) {
      ctx.fillStyle = '#2f6256';
      ctx.fillRect(x - 34, z - 34, 68, 68);
      ctx.fillStyle = '#416f61';
      for (const a of [-1, 1])
        for (const b of [-1, 1]) ctx.fillRect(x + a * 17 - 14, z + b * 17 - 14, 28, 28);
      if (kind === 'reservoir') disc(x, z, 12, '#477989');
      if (kind === 'lighthouse') disc(x, z, 11, '#c09b7e', '#e6e0d2', 3);
    } else if (cargo.has(kind!)) {
      ctx.fillStyle = '#2b3945';
      ctx.fillRect(x - 32, z - 32, 64, 64);
      for (const i of [-1, 0, 1]) {
        ctx.fillStyle = '#4f5158';
        ctx.fillRect(x + i * 18 - 6, z - 23, 12, 46);
      }
      if (kind === 'wind') {
        disc(x, z, 6, '#99ded9');
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          ctx.moveTo(x, z);
          ctx.lineTo(x + 27 * Math.cos((i * tau) / 3), z + 27 * Math.sin((i * tau) / 3));
        }
        ctx.strokeStyle = '#bcece8';
        ctx.lineWidth = 3.27;
        ctx.stroke();
      }
    } else if (sports.has(kind!)) {
      ctx.fillStyle = kind === 'pool' ? '#367786' : '#426950';
      ctx.fillRect(x - 23, z - 28, 46, 56);
      ctx.strokeStyle = '#9cb7ad';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 20, z - 25, 40, 50);
      ctx.fillStyle = '#9cb7ad';
      ctx.fillRect(x - 20, z - 1, 40, 1.5);
    } else if (kind === 'core' || kind === 'villas') {
      ctx.fillStyle = kind === 'villas' ? '#344743' : '#29283d';
      const size = kind === 'villas' ? 24 : 31;
      for (const a of [-1, 1])
        for (const b of [-1, 1]) ctx.fillRect(x + a * 16.5 - size / 2, z + b * 16.5 - size / 2, size, size);
    } else {
      ctx.fillStyle = '#252d42';
      ctx.fillRect(x - 27, z - 27, 54, 54);
      ctx.fillStyle = '#313d53';
      ctx.fillRect(x - 19, z - 19, 38, 38);
    }
  }
  ctx.fillStyle = big ? '#9698a7' : '#9d9ba2';
  const w = big ? 6.3 : 11;
  for (let x = west; x <= east; x += 90) ctx.fillRect(x - w / 2, north - 5, w, south - north + 10);
  for (let z = north; z <= south; z += 90) ctx.fillRect(west - 5, z - w / 2, east - west + 10, w);
  ctx.lineJoin = ctx.lineCap = 'round';
  function line(path: Point[], col: string, w: number, dash: number[] = []) {
    ctx.beginPath();
    ctx.setLineDash(dash);
    path.forEach((pt) => ctx.lineTo(pt.x, pt.z));
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const english = locale() === 'en';
  const gridTask = g.team?.kind === 'grid' && g.path?.length === 3;
  const relayTask = g.team?.kind === 'relay' && g.path?.length;
  if (big) {
    ctx.save();
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f3f2f2';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#172338';
    for (const [x, z, label] of [
      [-458, -82, '老城西街'],
      [-245, 24, '日耀中心'],
      [-231, 308, '棕榈南区'],
      [-249, -303, '北港新区'],
      [-835, -491, '北岬货港'],
      [-158, -457, '灯塔海岸'],
      [-791, 26, '西桥广场'],
      [-766, -189, '西桥球场'],
      [-985, 86, '长风公园'],
      [-680, 404, '松岭花园'],
      [-140, 471, '白帆南湾'],
      [-1376, 92, '滨河新城'],
      [-1371, 330, '赤岩峡谷'],
      [english ? -228 : -266, -624, '海角工业区'],
      [-878, 653, '南湾度假区'],
    ] as const) {
      const name = t(label);
      ctx.strokeText(name, x, z, 236);
      ctx.fillText(name, x, z, 236);
    }
    for (const d of destinations) {
      if (gridTask && d.name === '海角风电场') continue;
      const name = t(d.name);
      ctx.font = 'bold 29px sans-serif';
      // Keep full landmark names readable without touching adjacent markers.
      const width = english ? Math.min(268, Math.ceil(ctx.measureText?.(name)?.width ?? 250) + 18) : 166;
      ctx.fillStyle = '#102037ef';
      ctx.fillRect(d.x - width / 2, d.z - 65, width, 48);
      ctx.fillStyle = '#ffd689';
      ctx.fillText(name, d.x, d.z - 31, width - 16);
      disc(d.x, d.z, 12, '#ffcb66', '#182236', 4);
      disc(d.x, d.z, 4, '#1b2b3a');
    }
    ctx.fillStyle = '#c5f2f8';
    ctx.font = '800 46px sans-serif';
    ctx.fillText(t('落日湾'), west + (english ? 130 : 75), north - 78, 260);
    ctx.font = 'bold 35px sans-serif';
    ctx.fillText('N ↑', east + 15, north - 78);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillRect(west, south + 96, 180, 4);
    for (const x of [west, west + 180]) ctx.fillRect(x, south + 82, 4, 18);
    ctx.fillText('180 m', west + 90, south + 78);
    ctx.restore();
    if (g.run.id >= 0 && !g.run.ended) {
      const path = missions[g.run.id]!.path.slice(g.run.stage);
      line(path, '#ffda668a', 4, [8, 9]);
      for (const pt of path) disc(pt.x, pt.z, 6, '#ffda66', '#382d24', 2);
    }
  }
  // Each teammate can be sent to a different station. Keep that personal
  // route gold and the shared plan mint, with no line between alternatives.
  if ((gridTask || relayTask) && g.team && g.path) {
    const gate = g.team.gate || 0;
    function station(pt: Point, caption: string, done: boolean, dx: number, dz: number) {
      const color = done ? '#97adbc' : '#68ffe5';
      disc(pt.x, pt.z, big ? 17 : 6.8, '#13233e', color, big ? 5.5 : 1.55);
      disc(pt.x, pt.z, big ? 7 : 2.63, color);
      if (!big) return;
      const width = english ? (dx ? 136 : 154) : caption.length * 33 + 21;
      ctx.save();
      ctx.fillStyle = '#0a1b31f0';
      ctx.fillRect(pt.x + dx - width / 2, pt.z + dz - 23, width, 48);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = english ? 'bold 32px sans-serif' : 'bold 36px sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(caption, pt.x + dx, pt.z + dz, width - 12);
      ctx.restore();
    }
    if (gridTask) {
      for (let i = 0; i < 2; i++) {
        const done = gate > 0 || !!g.team.pads?.[i];
        station(g.path[i]!, t(i ? '东站' : '西站') + (done ? ' ✓' : ''), done, (i ? 1 : -1) * 93, 3);
      }
      station(g.path[2]!, t('会合点'), false, 0, -54);
    } else {
      line(g.path.slice(gate), '#77fce0d9', big ? 6 : 3, big ? [19, 12] : [6, 5]);
      // Leave room for the Riverside Towers pin beside the third gate.
      for (let i = gate; i < g.path.length; i++)
        station(g.path[i]!, t('第{leg}棒', { leg: i + 1 }), false, 132, 12);
    }
  } else if (g.path) line(g.path.slice(g.attempt?.index || 0), '#ffda66af', big ? 5 : 2.8, [6, 5]);
  const target = g.goal;
  if (target) {
    const next = missions[g.run.id]?.path[g.run.stage + 1];
    if (!big && next) line([target, next], '#ffda439c', 3.6);
    const path = route(g.p, target),
      color = '#ffda43';
    line(path, '#39263d', big ? 9 : 6);
    line(path, color, big ? 5 : 3.8);
    disc(target.x, target.z, big ? 9 : 6, color, '#241427', 2);
  }
  tapes.forEach((pt, i) => {
    if (g.save.tapes.includes(i)) return;
    ctx.save();
    ctx.translate(pt.x, pt.z);
    ctx.rotate(Math.PI / 4);
    const s = big ? 13 : 6;
    ctx.fillStyle = '#ff81e9';
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.restore();
  });
  venues.forEach((v, i) => {
    const stamped = g.save.venueStamps?.includes(i);
    const radius = big ? 23 : 8;
    disc(v.x, v.z, radius, stamped ? '#7bffe8' : '#1a2240', '#7bffe8', big ? 2 : 1.2);
    ctx.save();
    ctx.translate(v.x, v.z);
    ctx.rotate(yaw);
    ctx.fillStyle = stamped ? '#152239' : '#a8fff1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + (big ? 32 : 11.5) + 'px Arial';
    ctx.fillText(String(i + 1), 0, 0.5);
    ctx.restore();
  });
  if (!big)
    for (const d of destinations) {
      if (Math.abs(d.x - focus.x) < span && Math.abs(d.z - focus.z) < span)
        disc(d.x, d.z, 5.8, '#ffcd6b', '#14243a', 1.45);
    }
  for (const peer of g.network?.peers?.values() || []) {
    if (peer.inside == null) disc(peer.x, peer.z, big ? 8 : 5, '#3d99fc', '#ffffff', 1.8);
  }
  if (g.foot) disc(g.car.x, g.car.z, big ? 8 : 5, '#6eedd4', '#2b203c', 2);
  g.life.police.forEach((c) => {
    if (c.body.visible) disc(c.x, c.z, big ? 8 : 5, g.time % 0.4 < 0.2 ? '#49abff' : '#ff465d', '#fff', 1.4);
  });
  // A moving hand-off is independent of the yellow mission route. The mint
  // envelope also appears on the rim when the recipient leaves the viewport.
  const recipient = g.social?.target;
  function envelope(x: number, z: number, size: number, rotation: number) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(rotation);
    ctx.scale(size, size);
    disc(0, 0, 1.15 + Math.sin(g.time * 4) * 0.11, '#76ffcf4f');
    disc(0, 0, 1, '#76ffcf', '#142840', 0.17);
    ctx.strokeStyle = '#142840';
    ctx.lineWidth = 0.13;
    ctx.strokeRect(-0.59, -0.39, 1.18, 0.78);
    ctx.beginPath();
    ctx.moveTo(-0.57, -0.34);
    ctx.lineTo(0, 0.08);
    ctx.lineTo(0.57, -0.34);
    ctx.stroke();
    ctx.restore();
  }
  if (recipient) envelope(recipient.x, recipient.z, big ? 18 : 9, yaw);
  ctx.translate(g.p.x, g.p.z);
  ctx.rotate(g.p.yaw || 0);
  ctx.scale((big ? 1.07 : 2.04) / scale, (big ? 1.07 : 2.04) / scale);
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(11, 12);
  ctx.lineTo(0, 7);
  ctx.lineTo(-11, 12);
  ctx.closePath();
  ctx.fillStyle = 'white';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#18142d';
  ctx.stroke();
  ctx.fill();
  ctx.restore();
  if (!big) {
    ctx.save();
    ctx.translate(r, r);
    if (target) {
      let ang = wrap(Math.atan2(target.x - focus.x, focus.z - target.z) - yaw);
      if (Math.hypot(target.x - focus.x, target.z - focus.z) * scale > r - 28) {
        ctx.save();
        ctx.rotate(ang);
        disc(0, 30 - r, 14, '#ffdb46', '#292638', 4);
        ctx.restore();
      }
    }
    if (recipient && Math.hypot(recipient.x - focus.x, recipient.z - focus.z) * scale > r - 46) {
      const ang = Math.atan2(recipient.x - focus.x, focus.z - recipient.z) - yaw;
      const d = r - 59;
      envelope(d * Math.sin(ang), -d * Math.cos(ang), 16, 0);
    }
    ctx.rotate(-yaw);
    ctx.translate(0, 24 - r);
    ctx.rotate(yaw);
    disc(0, 0, 21, '#181628', '#ffffff94', 2);
    ctx.font = 'bold 25px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'white';
    ctx.fillText('N', 0, 1);
    ctx.restore();
  }
}
