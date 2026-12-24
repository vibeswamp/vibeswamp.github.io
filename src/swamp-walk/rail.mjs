import { WATER, clamp, mix, smooth } from "./land.mjs";
import { distanceToSolid } from "./collisions.mjs";

export const BODY_RADIUS = 0.28;
const ALIGN_SPEED = 3.7;
const within = degrees => Math.cos(degrees * Math.PI / 180);
// What a vault asks of the approach: how far from the middle of the span and from its line Klyop may stand, how close,
// how squarely he faces it and how level the ground around must be. The pier's rail is met square. Klyop's own walls
// (expedition-solids.mjs, `wall`) are thicker and taller: a wider approach is taken, and the shore under them slopes.
// `headroom` is what must be empty above the span's ground: by a wall only the height he clears and his own, since the
// eave of the shack hangs over the landing of the nearest one.
const RAIL = { lateral: 0.15, near: () => 0, far: 0.70, facing: within(25), level: 0.025, headroom: () => 2.55 };
const WALL = { lateral: 0.4, near: wall => wall.depth / 2 + BODY_RADIUS - 0.08, far: 0.78, facing: within(40), level: 0.3,
  headroom: wall => wall.height + 0.09 + 1.25 };

function axes(rail) {
  const yaw = rail.yaw ?? 0;
  return { yaw, sin: Math.sin(yaw), cos: Math.cos(yaw) };
}

function local(rail, x, z) {
  const { sin, cos } = axes(rail);
  const dx = x - rail.x, dz = z - rail.z;
  return { lateral: dx * cos - dz * sin, side: dx * sin + dz * cos };
}

function world(rail, lateral, side) {
  const { sin, cos } = axes(rail);
  return { x: rail.x + lateral * cos + side * sin, z: rail.z - lateral * sin + side * cos };
}

export function railFloor(rail, ground, x, z) {
  if (!rail) return ground;
  const { lateral, side } = local(rail, x, z);
  if (Math.abs(lateral) > rail.width / 2 || Math.abs(side) > rail.depth / 2) return ground;
  return Math.max(ground, rail.y + rail.height);
}

export function railBlocks(rail, x, y, z) {
  if (!rail || y >= rail.y + rail.height) return false;
  const { lateral, side } = local(rail, x, z);
  const dx = Math.max(0, Math.abs(lateral) - rail.width / 2);
  const dz = Math.max(0, Math.abs(side) - rail.depth / 2);
  return dx * dx + dz * dz < BODY_RADIUS ** 2;
}

export function validRailProfile(rail, vault) {
  if (!rail || !vault || !Array.isArray(vault.trajectory) || vault.trajectory.length < 2) return false;
  if (![rail.x, rail.z, rail.width, rail.depth, rail.height, vault.duration, vault.entry, vault.exit].every(Number.isFinite)) return false;
  if (rail.yaw !== undefined && !Number.isFinite(rail.yaw)) return false;
  if (rail.width <= 0 || rail.depth <= 0 || rail.height <= 0 || vault.entry <= 0 || vault.exit <= 0) return false;
  const points = vault.trajectory;
  if (Math.abs(vault.duration - 2.1) > 0.001) return false;
  if (points.some((point, i) => !Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)
      || point[2] < 0 || (i > 0 && (point[0] <= points[i - 1][0] || point[1] < points[i - 1][1])))) return false;
  const [first, last] = [points[0], points.at(-1)];
  return first[0] === 0 && first[1] === -vault.entry && first[2] === 0
    && Math.abs(last[0] - vault.duration) < 1e-6 && Math.abs(last[1] - vault.exit) < 1e-6 && last[2] === 0;
}

// The profile's path was made for the rail; over something higher the whole rise is stretched to clear it.
const peakOf = vault => Math.max(...vault.trajectory.map(point => point[2]));
const liftFor = (rail, vault) => Math.max(1, (rail.height + 0.09) / peakOf(vault));

function clearPath(player, rail, vault, direction, floorAt, obstacles) {
  const rule = rail.wall ? WALL : RAIL, { level } = rule;
  const { lateral, side } = local(rail, player.x, player.z);
  const entry = -direction * vault.entry, exit = direction * vault.exit;
  const low = Math.min(side, entry, exit), high = Math.max(side, entry, exit);
  // Dry ground must support the entire footprint, including the recovery stance. On the pier it is level under all of
  // it; on the shore by a wall only the line he takes has to be, and the ground beside it dry.
  const dryDeck = (at, along, level) => {
    const point = world(rail, along, at);
    const floor = floorAt(point.x, point.z);
    return floor > WATER && Math.abs(floor - rail.y) <= level;
  };
  const beside = rail.wall ? Infinity : level;
  const steps = Math.ceil((high - low + BODY_RADIUS * 2) / 0.035);
  for (let i = 0; i <= steps; i++) {
    const at = mix(low - BODY_RADIUS, high + BODY_RADIUS, i / steps);
    if (!dryDeck(at, lateral - BODY_RADIUS, beside) || !dryDeck(at, lateral + BODY_RADIUS, beside)
        || (rail.wall && at >= low && at <= high && !dryDeck(at, lateral, level))) return false;
    if (at >= low && at <= high) {
      const point = world(rail, lateral, at);
      if (obstacles.some(solid => solid !== rail && (solid.minY ?? -Infinity) <= rail.y + rule.headroom(rail)
          && (solid.maxY ?? solid.top ?? Infinity) > rail.y
          && distanceToSolid(solid, point.x, point.z) < BODY_RADIUS + 0.018)) return false;
    }
  }
  // Each segment is linear. Check its lowest point while the body overlaps the expanded rail.
  const margin = rail.depth / 2 + BODY_RADIUS - 1e-6;
  const lift = liftFor(rail, vault);
  const points = vault.trajectory;
  for (let i = 1; i < points.length; i++) {
    const [, from, y0] = points[i - 1], [, to, y1] = points[i];
    if (to <= -margin || from >= margin) continue;
    const first = Math.max(from, -margin), last = Math.min(to, margin);
    const floor = to === from ? Math.min(y0, y1)
      : Math.min(mix(y0, y1, (first - from) / (to - from)), mix(y0, y1, (last - from) / (to - from)));
    if (floor * lift < rail.height + 0.015) return false;
  }
  // (a start or an end clear of the span's line is clear of it; the sum of depth and body is not an exact number)
  return [side, entry, exit].every(at => {
    const point = world(rail, lateral, at);
    return Math.abs(at) >= margin || !railBlocks(rail, point.x, rail.y, point.z);
  });
}

// The rail or the wall Jump would take him over from here, and which way: { rail, direction } or null.
function findVault(player, intent, parkour, floorAt, obstacles) {
  if (!parkour?.vault || !player.grounded || player.swimming || player.traversal || player.mantle) return null;
  const strength = Math.hypot(intent.x, intent.z);
  for (const rail of [parkour.rail, ...(parkour.walls ?? [])]) {
    if (!rail) continue;
    const rule = rail.wall ? WALL : RAIL;
    const { lateral, side } = local(rail, player.x, player.z);
    if (Math.abs(side) > rule.far || Math.abs(side) < rule.near(rail) || Math.abs(lateral) > rule.lateral) continue;
    if (!rail.wall && Math.abs(player.y - rail.y) > 0.025) continue;
    const direction = side < 0 ? 1 : -1;
    const { yaw, sin, cos } = axes(rail);
    const facing = strength > 0.05 ? (intent.x * sin + intent.z * cos) / strength : Math.cos(player.heading - yaw);
    if (direction * facing >= rule.facing
        && clearPath(player, rail, parkour.vault, direction, floorAt, obstacles)) return { rail, direction };
  }
  return null;
}

export function railDirection(player, intent, parkour, floorAt, obstacles) {
  return findVault(player, intent, parkour, floorAt, obstacles)?.direction ?? 0;
}

export function tryRailVault(player, intent, parkour, floorAt, obstacles) {
  if (!intent.jump) return false;
  const found = findVault(player, intent, parkour, floorAt, obstacles);
  if (!found) return false;
  const { rail, direction } = found, { vault } = parkour;
  const { lateral, side } = local(rail, player.x, player.z);
  const entry = -direction * vault.entry;
  const aligning = (entry - side) * direction > 0;
  const ground = at => {
    const point = world(rail, lateral, at);
    return floorAt(point.x, point.z);
  };
  player.traversal = {
    rail, lift: liftFor(rail, vault), peak: peakOf(vault), direction, lateral, entry, time: 0, segment: 0, aligning,
    startOffset: aligning ? 0 : side - entry,
    rate: intent.sprint && player.speed > 4.25 ? 2.25 : 1,
    // the ground he leaves and the ground he lands on: they differ where a wall stands on a slope
    ...(rail.wall && { from: ground(entry), to: ground(direction * vault.exit) }),
  };
  return true;
}

export function advanceRailVault(player, parkour, dt) {
  const { vault } = parkour;
  const traversal = player.traversal;
  const rail = traversal.rail ?? parkour.rail;
  player.heading = (rail.yaw ?? 0) + (traversal.direction > 0 ? 0 : Math.PI);
  player.dy = 0;
  if (traversal.aligning) {
    const { side } = local(rail, player.x, player.z);
    const gap = traversal.entry - side;
    const step = clamp(gap, -ALIGN_SPEED * dt, ALIGN_SPEED * dt);
    Object.assign(player, world(rail, traversal.lateral, side + step));
    if (rail.wall) player.y = traversal.from;
    traversal.aligning = Math.abs(gap - step) > 1e-8;
    if (Math.abs(step) > 1e-8) {
      player.pose = "run";
      return Math.abs(step);
    }
  }
  const time = Math.min(traversal.time + dt * traversal.rate, vault.duration);
  traversal.time = time;
  const points = vault.trajectory;
  while (traversal.segment < points.length - 2 && points[traversal.segment + 1][0] < time) traversal.segment++;
  const [fromT, fromS, fromY] = points[traversal.segment];
  const [toT, toS, toY] = points[traversal.segment + 1];
  const alpha = clamp((time - fromT) / (toT - fromT), 0, 1);
  const side = traversal.direction * mix(fromS, toS, alpha) + traversal.startOffset * (1 - smooth(0, 0.23, time));
  Object.assign(player, world(rail, traversal.lateral, side));
  const rise = mix(fromY, toY, alpha);
  let base = rail.y;
  if (rail.wall) {
    // from his own ground to the other side's; the higher he is, the more it is the wall's foot he clears
    const across = clamp((traversal.direction * side + vault.entry) / (vault.entry + vault.exit), 0, 1);
    base = mix(mix(traversal.from, traversal.to, across), rail.y, clamp(rise / traversal.peak, 0, 1));
  }
  player.y = base + rise * traversal.lift;
  player.grounded = time === vault.duration;
  player.pose = player.grounded ? "idle" : "vault";
  if (player.grounded) player.traversal = null;
  return 0;
}
