import { clamp } from "./land.mjs";

export const BODY_HEIGHT = 1.25;

// A solid is a box ({ minX, maxX, minZ, maxZ }), a turned box ({ x, z, width, depth, yaw }: width along its own x,
// yaw as three.js rotation.y) or a round post ({ x, z, radius }). The point of a box nearest to (x, z):
function nearest(solid, x, z) {
  if (solid.minX !== undefined) return [clamp(x, solid.minX, solid.maxX), clamp(z, solid.minZ, solid.maxZ)];
  const sin = Math.sin(solid.yaw ?? 0), cos = Math.cos(solid.yaw ?? 0);
  const dx = x - solid.x, dz = z - solid.z;
  const lateral = clamp(dx * cos - dz * sin, -solid.width / 2, solid.width / 2);
  const side = clamp(dx * sin + dz * cos, -solid.depth / 2, solid.depth / 2);
  return [solid.x + lateral * cos + side * sin, solid.z - lateral * sin + side * cos];
}

const round = solid => solid.radius !== undefined;

export function distanceToSolid(solid, x, z) {
  if (round(solid)) return Math.hypot(x - solid.x, z - solid.z) - solid.radius;
  const [nx, nz] = nearest(solid, x, z);
  return Math.hypot(x - nx, z - nz);
}

export function overlapsSolid(solid, x, y, z, radius, height) {
  return y < (solid.maxY ?? solid.top ?? Infinity) && y + height > (solid.minY ?? -Infinity)
    && distanceToSolid(solid, x, z) < radius;
}

export function solidNormal(solid, x, z) {
  const [nx, nz] = round(solid) ? [solid.x, solid.z] : nearest(solid, x, z);
  const dx = x - nx, dz = z - nz;
  const length = Math.hypot(dx, dz);
  return length > 1e-8 ? [dx / length, dz / length] : [0, 0];
}
