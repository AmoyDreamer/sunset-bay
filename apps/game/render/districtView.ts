import * as T from 'three';
import { updatePrefix, type StreetView } from './streetView.ts';

// Only solid, front-facing rectangles authored with the building can block
// another face. Collision bounds include setbacks and do not describe glass.
interface Wall {
  alongX: boolean;
  sign: number;
  plane: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export class DistrictView {
  private readonly walls: Wall[] = [];
  private readonly box = new T.Box3();
  private readonly blockers: Wall[] = [];
  private readonly corner = new T.Vector3();
  private active = 0;
  private readonly first = new T.Vector3();
  private readonly edge = new T.Vector3();
  private readonly other = new T.Vector3();
  private masks = new Int32Array(0);

  // Registered from an opaque, axis-aligned wall in world coordinates.
  add(x: number, z: number, r: number, t: number, y: number, h: number) {
    // Shop podiums start at the pavement. They cover the height of
    // the chase camera even though they are shorter than the upper walls.
    if ((x !== r && z !== t) || h < (y === 0 ? 4 : 5) || Math.abs(r - x) + Math.abs(t - z) < 10) return;
    const alongX = z === t;
    const a = alongX ? x : z,
      b = alongX ? r : t;
    const sign = Math.sign(alongX ? r - x : z - t),
      plane = alongX ? z : x,
      left = Math.min(a, b),
      right = Math.max(a, b);
    // Only union rectangles if their entire horizontal spans coincide
    // and they overlap vertically. A setback or a real gap stays open.
    const wall = this.walls.find(
      (w) =>
        w.alongX === alongX &&
        w.sign === sign &&
        w.plane === plane &&
        w.left === left &&
        w.right === right &&
        w.top >= y &&
        w.bottom <= y + h,
    );
    if (wall) {
      wall.bottom = Math.min(wall.bottom, y);
      wall.top = Math.max(wall.top, y + h);
    } else this.walls.push({ alongX, sign, plane, left, right, bottom: y, top: y + h });
  }

  prepare(view: StreetView) {
    const { eye, frustum } = view;
    let count = 0;
    for (const wall of this.walls) {
      const { alongX, sign, plane, left, right, bottom, top } = wall;
      const distance = sign * ((alongX ? eye.z : eye.x) - plane);
      if (distance < 1 || distance > 175) continue;
      const origin = alongX ? eye.x : eye.z;
      if (left > origin + 175 || right < origin - 175) continue;
      this.box.min.set(alongX ? left : plane, bottom, alongX ? plane : left);
      this.box.max.set(alongX ? right : plane, top, alongX ? plane : right);
      if (!frustum.intersectsBox(this.box)) continue;
      const b = (this.blockers[count] ??= { ...wall });
      b.alongX = alongX;
      b.sign = sign;
      b.plane = distance + 0.2;
      b.left = (left + 0.08 - origin) / distance;
      b.right = (right - 0.08 - origin) / distance;
      b.bottom = (bottom + 0.08 - eye.y) / distance;
      b.top = (top - 0.08 - eye.y) / distance;
      if (++count === 16) break;
    }
    this.active = count;
    if (view.software) view.walls = this;
  }

  // Enclose the sphere in a cube, including half a metre for animated
  // fronds. For each edge test the worst lateral and depth offset together.
  // A gap between walls must stay open even if both sides hide part of a lamp.
  hides(eye: T.Vector3, sphere: T.Sphere) {
    const x = sphere.center.x - eye.x,
      y = sphere.center.y - eye.y,
      z = sphere.center.z - eye.z,
      r = sphere.radius + 0.5;
    for (let i = 0; i < this.active; i++) {
      const b = this.blockers[i]!;
      const d = -b.sign * (b.alongX ? z : x);
      if (d - r <= b.plane) continue;
      const u = b.alongX ? x : z;
      if (
        u - b.left * d > r * (1 + Math.abs(b.left)) &&
        b.right * d - u > r * (1 + Math.abs(b.right)) &&
        y - b.bottom * d > r * (1 + Math.abs(b.bottom)) &&
        b.top * d - y > r * (1 + Math.abs(b.top))
      )
        return true;
    }
    return false;
  }

  // Every bit denotes one convex exclusion volume. Discard a triangle only
  // if all three corners share a bit. In particular, vertices hidden behind
  // different buildings do not imply that the span between them is hidden.
  filter(view: StreetView, geometry: T.BufferGeometry, source: T.BufferAttribute, target: T.BufferAttribute) {
    const { eye, frustum } = view;
    const p = geometry.attributes.position!;
    if (this.masks.length < p.count) this.masks = new Int32Array(p.count);
    const masks = this.masks;
    // The compact index references only a fraction of the full atlas.
    // Visit corners on demand. Once a corner is inside all six planes
    // and unobstructed the triangle cannot be rejected by another corner.
    masks.fill(-1, 0, p.count);
    const maskAt = (i: number) => {
      if (masks[i] !== -1) return masks[i]!;
      const v = this.corner.fromBufferAttribute(p, i);
      const x = v.x - eye.x,
        y = v.y - eye.y,
        z = v.z - eye.z;
      let mask = 0;
      for (let j = 0; j < 6; j++) if (frustum.planes[j]!.distanceToPoint(v) < -0.04) mask |= 1 << j;
      for (let j = 0; j < this.active; j++) {
        const b = this.blockers[j]!;
        const d = -b.sign * (b.alongX ? z : x);
        if (d <= b.plane) continue;
        const u = b.alongX ? x : z;
        if (u > b.left * d && u < b.right * d && y > b.bottom * d && y < b.top * d) mask |= 64 << j;
      }
      masks[i] = mask;
      return mask;
    };
    const index = source.array,
      out = target.array;
    let count = 0,
      changed = false;
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!,
        b = index[i + 1]!,
        c = index[i + 2]!;
      // Panels on curved roofs have shared lighting normals. Determine
      // sidedness from the actual winding of each opaque triangle.
      const start = this.first.fromBufferAttribute(p, a);
      const normal = this.edge
        .fromBufferAttribute(p, b)
        .sub(start)
        .cross(this.other.fromBufferAttribute(p, c).sub(start));
      const facing = normal.dot(start.sub(eye));
      if (facing > 0 && facing * facing > 0.03 ** 2 * normal.lengthSq()) continue;
      const mask = maskAt(a);
      if (mask && mask & maskAt(b) & maskAt(c)) continue;
      if (out[count] !== a || out[count + 1] !== b || out[count + 2] !== c) {
        out[count] = a;
        out[count + 1] = b;
        out[count + 2] = c;
        changed = true;
      }
      count += 3;
    }
    if (changed) updatePrefix(target, count);
    return count;
  }
}
