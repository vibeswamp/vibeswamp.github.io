export const BEAVER = Object.freeze({
  x: 27.75, z: -0.75, yaw: -1.7231149675460231, scale: 2.86,
  width: 13.18, entranceWidth: 2.6598,
});
export const BEAVER_APPROACH = Object.freeze({ x: 21.18, z: -1.76, marker: "beaver" });

const angle = .31;
const front = 1.884;
const rampHeight = (z) => .47 + Math.tan(angle) * (.93 - z) + (.055 + .039) / Math.cos(angle);
const c = Math.cos(BEAVER.yaw), s = Math.sin(BEAVER.yaw);
const parts = [
  { x: [-2.25, 2.27], z: [-1.40, .65], bottom: -.24, top: 2.12, strips: 8 },
  { x: [-1.91, -.49], z: [.65, 1.30], bottom: -.19, top: 1.73, strips: 4 },
  { x: [.49, 1.92], z: [.65, 1.29], bottom: -.19, top: 1.73, strips: 4 },
  { x: [1.24, 2.35], z: [.60, 1.18], bottom: -.20, top: .80, strips: 3 },
];
const footprint = [...parts, { x: [-.50, .50], z: [.65, front + .10] }];
// What stops Klyop: boxes that follow the visible logs (footprint above only keeps trees and grass off the dam).
// The dam is turned about 9 degrees off the world axes, so each box is short both ways: one long turned strip
// becomes an axis box that reaches up to half a metre past the logs.
const walls = [
  // the body between the two rounded ends, then the rear face with its corners cut off
  { x: [-1.92, 1.88], z: [-1.10, .65], bottom: -.24, top: 2.12, strips: 8, pieces: 4 },
  { x: [-1.55, 1.55], z: [-1.36, -1.10], bottom: -.24, top: 2.12, strips: 6, pieces: 1 },
  // the front wings either side of the entrance ramp
  { x: [-1.80, -.49], z: [.65, 1.24], bottom: -.19, top: 1.73, strips: 4, pieces: 2 },
  { x: [.49, 1.92], z: [.65, 1.27], bottom: -.19, top: 1.73, strips: 4, pieces: 2 },
  { x: [1.24, 2.26], z: [.60, 1.14], bottom: -.20, top: .80, strips: 3, pieces: 2 },
];

export function beaverPoint(base, x, y, z) {
  return [BEAVER.x + BEAVER.scale * (c * x + s * z),
    base + BEAVER.scale * y, BEAVER.z + BEAVER.scale * (-s * x + c * z)];
}

function localAt(x, z) {
  const dx = x - BEAVER.x, dz = z - BEAVER.z;
  return [(c * dx - s * dz) / BEAVER.scale, (s * dx + c * dz) / BEAVER.scale];
}

export function beaverBaseY(heightAt) {
  const [x, , z] = beaverPoint(0, 0, 0, front);
  return heightAt(x, z) + .034 - BEAVER.scale * rampHeight(front);
}

export function createBeaverSite(heightAt) {
  const y = beaverBaseY(heightAt);
  const obstacles = walls.flatMap(({ x: [left, right], z: [rear, fore], bottom, top, strips, pieces }) => {
    const width = (right - left) / strips, depth = (fore - rear) / pieces;
    return Array.from({ length: strips * pieces }, (_, i) => {
      const x0 = left + (i % strips) * width, z0 = rear + Math.floor(i / strips) * depth;
      const corners = [x0, x0 + width].flatMap(x => [z0, z0 + depth].map(z => beaverPoint(y, x, 0, z)));
      const xs = corners.map(p => p[0]), zs = corners.map(p => p[2]);
      return {
        id: "beaver", minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
        minY: y + BEAVER.scale * bottom, maxY: y + BEAVER.scale * top,
      };
    });
  });
  const outside = (u, v, [a, b], [d, e]) => Math.hypot(Math.max(a - u, 0, u - b), Math.max(d - v, 0, v - e));
  const occupied = (x, z, margin = 0) => {
    const [u, v] = localAt(x, z);
    return footprint.some(part => outside(u, v, part.x, part.z) * BEAVER.scale <= margin);
  };
  return {
    ...BEAVER, y, obstacles, occupied,
    rampAt(x, z) {
      const [u, v] = localAt(x, z);
      return Math.abs(u) <= .465 && v >= .62 && v <= front ? y + BEAVER.scale * rampHeight(v) : -Infinity;
    },
  };
}
