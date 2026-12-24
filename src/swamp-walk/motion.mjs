import { RADIUS, SPAWN, SWIM_FLOOR, WATER, clamp } from "./land.mjs";
import { BODY_RADIUS, advanceRailVault, railBlocks, railFloor, tryRailVault } from "./rail.mjs";
import { BODY_HEIGHT, distanceToSolid, overlapsSolid, solidNormal } from "./collisions.mjs";
import { advanceDeckClimb, planDeckClimb } from "./deck-climb.mjs";
import { advanceBankExit, findBankExit } from "./shore.mjs";

// On dry land a slow push walks (a run clip at that pace plays in slow motion); the gap keeps it from flickering.
const WALK_BELOW = 1.3, RUN_ABOVE = 1.7;
// A roll press a moment early (cooldown, recharge, just before landing) waits this long instead of vanishing.
export const DODGE_BUFFER = 0.18;

// Call before the charge check: returns the intent with `dodge` set only on the step the roll can happen, and keeps the
// press on `player.dodgeWait` until then. The caller clears it once the roll is let through.
export function holdDodge(player, intent, dt) {
  // A flick's direction (intent.aimYaw) waits with the press.
  if (intent.dodge) player.dodgeYaw = intent.dodgeYaw;
  else if (intent.aimYaw !== undefined) player.dodgeYaw = intent.aimYaw;
  player.dodgeWait = intent.dodge ? DODGE_BUFFER : Math.max(0, (player.dodgeWait ?? 0) - dt);
  const ready = player.dodgeWait > 0 && !intent.jump && player.grounded && !player.swimming && player.y >= WATER
    && !player.traversal && !player.shoreClimb && !player.mantle && player.dodgeCooldown <= dt;
  if (ready === Boolean(intent.dodge)) return intent;
  return ready ? { ...intent, dodge: true, dodgeYaw: player.dodgeYaw } : { ...intent, dodge: false };
}
import { DODGE, FOCUS } from "./combat-tuning.mjs";

const MAP_LIMIT = RADIUS - 2;
const RUN_SPEED = 3.7;
const WADE_SPEED = 1.15;
// Waist height measured from the Walk_Loop pelvis at the in-game model scale.
const WAIST_FLOOR = WATER - 0.56;
const SWIM_EXIT_HYSTERESIS = 0.03;
const SPRINT_SPEED = 6.55;
const STEP_HEIGHT = 0.16;
// Walking into a ledge up to this height (a low deck edge, a root, a stair) makes Klyop hop onto it by himself.
const HOP_HEIGHT = 0.36;
const GRAVITY = 15.2;
const COYOTE = 0.10;
const JUMP_BUFFER = 0.12;
export const JUMP_IMPULSE = 5.9;
const LUNGE_SPEED = 3.4;

function swimsAt(ground, wasSwimming) {
  return ground < WAIST_FLOOR + (wasSwimming ? SWIM_EXIT_HYSTERESIS : 0);
}

export function waterSupportHeight(ground, wasSwimming = false) {
  return swimsAt(ground, wasSwimming) ? SWIM_FLOOR : ground;
}

export function spawnPlayer(floorAt, point = SPAWN) {
  const { x, z } = point;
  return {
    x, z, y: floorAt(x, z), dy: 0, speed: 0, grounded: true,
    swimming: false, pose: "idle", heading: Math.PI, runningJump: false, traversal: null,
    coyote: 0, jumpBuffer: 0, swing: null, hurt: null, landing: null, airLimit: RUN_SPEED, airAge: null,
    dodge: null, dodgeCooldown: 0, shoreClimb: null, mantle: null, hitstop: 0, moveYaw: Math.PI, strafe: null, lunge: 0,
  };
}

// `allowMovement(x, z)` (the game day) can forbid ground: with planks in the bag Klyop does not swim.
export function advancePlayer(player, intent, floorAt, obstacles, dt, parkour, exits = [], allowMovement) {
  if (player.mantle) return advanceDeckClimb(player, dt, floorAt, obstacles);
  if (intent.jump) {
    player.swing = null;
    player.swingQueued = false;
    player.swingBuffer = player.hitstop = 0;
  }
  player.jumpBuffer = intent.jump ? JUMP_BUFFER : Math.max(0, player.jumpBuffer - dt);
  if (player.traversal || tryRailVault(player, intent, parkour, floorAt, obstacles)) {
    player.speed = player.jumpBuffer = player.coyote = 0;
    player.dodge = null;
    return advanceRailVault(player, parkour, dt);
  }
  if (intent.jump && (player.swimming || player.grounded)) {
    player.mantle = planDeckClimb(player, parkour?.mantle, floorAt, obstacles);
    if (player.mantle) {
      player.dy = player.speed = player.jumpBuffer = player.coyote = 0;
      player.runningJump = false;
      player.airAge = player.landing = null;
      return advanceDeckClimb(player, dt, floorAt, obstacles);
    }
  }
  if (intent.jump && player.swimming) {
    const exit = findBankExit(player, intent, exits, floorAt, obstacles);
    if (exit) {
      player.shoreClimb = { from: { x: player.x, y: player.y, z: player.z }, to: exit, time: 0 };
      player.dy = player.speed = player.jumpBuffer = player.coyote = 0;
      player.runningJump = false;
      player.airAge = null;
    }
  }
  if (player.shoreClimb) return advanceBankExit(player, dt);

  const x0 = player.x, z0 = player.z;
  const rail = parkour?.rail;
  const groundAt = (x, z) => railFloor(rail, floorAt(x, z), x, z);
  const restingFloor = (x, z) => waterSupportHeight(groundAt(x, z), player.swimming);
  const fromFloor = restingFloor(x0, z0);
  if (player.landing !== null) player.landing.age += dt;
  const magnitude = clamp(Math.hypot(intent.x, intent.z), 0, 1);
  const wading = player.grounded && player.y < WATER;
  // The dodge roll (combat-tuning.mjs): toward the stick, or straight back without it; it cancels a swing.
  // `guard` counts down the invulnerable part, the last `settle` seconds slow down into the next step.
  player.dodgeCooldown = Math.max(0, player.dodgeCooldown - dt);
  if (intent.dodge && !intent.jump && player.grounded && !wading && player.dodgeCooldown === 0) {
    player.dodge = {
      angle: Number.isFinite(intent.dodgeYaw) ? intent.dodgeYaw
        : magnitude > 0 ? Math.atan2(intent.x, intent.z) : player.heading + Math.PI,
      age: 0, guard: DODGE.guard,
    };
    // The roll starts at once in its direction (no turning on the spot first).
    player.heading = player.dodge.angle;
    player.dodgeCooldown = DODGE.time + DODGE.gap;
    player.swing = null;
    player.hitstop = 0;
  }
  if (player.dodge) {
    // The flick off the roll button comes a few steps after the press: the roll that has just begun turns to it.
    if (Number.isFinite(intent.aimYaw) && player.dodge.age < DODGE.aim) {
      player.dodge.angle = player.heading = intent.aimYaw;
    }
    player.dodge.age += dt;
    player.dodge.guard = Math.max(0, DODGE.guard - player.dodge.age);
    if (player.dodge.age >= DODGE.time || !player.grounded || intent.jump) player.dodge = null;
  }
  const strength = player.dodge ? 1 : magnitude;
  const sprinting = intent.sprint && !player.swimming && !wading;
  const rollSpeed = player.dodge && player.dodge.age < DODGE.time - DODGE.settle ? DODGE.speed : RUN_SPEED * 0.5;
  // Focus (expedition-combat.mjs sets `strafeYaw`): Klyop keeps facing the target and steps where the stick says.
  const strafing = Number.isFinite(intent.strafeYaw) && player.grounded && !player.dodge && !player.swimming && !wading;
  const topSpeed = player.dodge ? rollSpeed : strafing ? FOCUS.strafe : !player.grounded ? player.airLimit
    : player.swimming ? 2.75 : wading ? WADE_SPEED : sprinting ? SPRINT_SPEED : RUN_SPEED;
  if (player.grounded) player.coyote = player.swimming ? 0 : COYOTE;
  else player.coyote = Math.max(0, player.coyote - dt);

  const takeoff = player.jumpBuffer > 0 && player.coyote > 0;
  const takeoffSpeed = player.speed;
  if (takeoff) {
    player.dy = JUMP_IMPULSE;
    player.airLimit = Math.max(RUN_SPEED, player.speed);
    player.airAge = 0;
    player.grounded = false;
    player.jumpBuffer = player.coyote = 0;
    player.landing = null;
  }
  if (!takeoff && player.airAge !== null && player.airAge < 0.22 && intent.jumpHeld === false && player.dy > 3.15) {
    player.dy = 3.15;
  }

  let alignment = 1;
  const strikeHeld = player.hitstop > 0 && player.swing !== null && player.grounded && !player.dodge;
  if (strafing && !strikeHeld) {
    const face = intent.strafeYaw - player.heading;
    player.heading += clamp(Math.atan2(Math.sin(face), Math.cos(face)), -12 * dt, 12 * dt);
    const toward = (strength > 0 ? Math.atan2(intent.x, intent.z) : player.heading) - player.moveYaw;
    player.moveYaw += clamp(Math.atan2(Math.sin(toward), Math.cos(toward)), -18 * dt, 18 * dt);
  } else if (strength > 0 && !strikeHeld) {
    const angle = (player.dodge?.angle ?? Math.atan2(intent.x, intent.z)) - player.heading;
    const delta = Math.atan2(Math.sin(angle), Math.cos(angle));
    const turnRate = player.dodge ? 24 : player.grounded ? 16 : 8;
    const turn = clamp(delta, -turnRate * dt, turnRate * dt);
    player.heading += turn;
    alignment = clamp(Math.cos(delta - turn) * 1.35, 0, 1);
  }
  // During a swing Klyop barely moves; at the hitstop of a landed blow he holds still.
  // The heavy third blow carries Klyop forward `lunge` metres (combat-tuning.mjs) whatever the stick does.
  const lunging = player.lunge > 0 && player.swing !== null && player.grounded && !(player.hitstop > 0);
  if (!strafing || lunging) player.moveYaw = player.heading;
  const desiredSpeed = lunging ? LUNGE_SPEED : strength * Math.min(topSpeed, player.grounded ? Infinity : player.airLimit)
    * alignment * (player.swing === null ? 1 : player.hitstop > 0 ? 0 : 0.35);
  const acceleration = player.dodge ? DODGE.accel : player.grounded ? (desiredSpeed > player.speed ? 23 : 31) : 9;
  player.speed += clamp(desiredSpeed - player.speed, -acceleration * dt, acceleration * dt);
  if (strikeHeld) player.speed = 0;
  const dx = Math.sin(player.moveYaw) * player.speed * dt;
  const dz = Math.cos(player.moveYaw) * player.speed * dt;
  const stepHeight = player.grounded ? STEP_HEIGHT : 0.025;
  const solidAt = (x, z) => obstacles.find(solid =>
    overlapsSolid(solid, x, player.y, z, BODY_RADIUS, BODY_HEIGHT)
      && distanceToSolid(solid, x, z) < distanceToSolid(solid, x0, z0) - 1e-8);
  function canStep(x, z) {
    const base = player.grounded ? Math.max(fromFloor, player.y) : player.y;
    const floor = restingFloor(x, z);
    if (floor > base + stepHeight || railBlocks(rail, x, player.y, z) || solidAt(x, z)) return false;
    if (allowMovement && !allowMovement(x, z)) return false;
    const travel = Math.hypot(x - x0, z - z0);
    if (!player.grounded || travel < 1e-7 || floor - base <= 1.15 * travel) return true;
    const further = restingFloor(x + 0.14 * (x - x0) / travel, z + 0.14 * (z - z0) / travel);
    return further - floor <= 0.16;
  }

  const x1 = clamp(x0 + dx, -MAP_LIMIT, MAP_LIMIT);
  const z1 = clamp(z0 + dz, -MAP_LIMIT, MAP_LIMIT);
  if (canStep(x1, z1)) {
    player.x = x1;
    player.z = z1;
  } else if (dx || dz) {
    const solid = solidAt(x1, z1);
    let slid = false;
    if (solid) {
      const [nx, nz] = solidNormal(solid, x0, z0);
      const inward = Math.min(0, dx * nx + dz * nz);
      const x = clamp(x0 + dx - inward * nx, -MAP_LIMIT, MAP_LIMIT);
      const z = clamp(z0 + dz - inward * nz, -MAP_LIMIT, MAP_LIMIT);
      if (canStep(x, z)) {
        player.x = x;
        player.z = z;
        slid = true;
      }
    }
    if (!slid) {
      const xTravel = x1 !== x0 && canStep(x1, z0) ? Math.abs(x1 - x0) : 0;
      const zTravel = z1 !== z0 && canStep(x0, z1) ? Math.abs(z1 - z0) : 0;
      if (xTravel > zTravel + 1e-8) player.x = x1;
      else if (zTravel > xTravel + 1e-8) player.z = z1;
    }
  }
  const step = Math.hypot(player.x - x0, player.z - z0);
  if (player.swing === null) player.lunge = 0;
  else if (lunging) player.lunge = step > 1e-6 ? Math.max(0, player.lunge - step) : 0;
  if (takeoff) player.runningJump = step > 1e-7 && (takeoffSpeed >= 1.2 || strength >= 0.65);
  if (player.grounded && step + 1e-8 < Math.hypot(dx, dz)) player.speed = step / dt;
  if (!takeoff && player.grounded && !player.swimming && !player.dodge && player.swing === null
      && player.y >= WATER - 0.2 && strength > 0.4 && step < 0.5 * Math.hypot(dx, dz)) {
    const ahead = 0.3 / Math.max(1e-6, Math.hypot(dx, dz));
    const hx = clamp(x0 + dx * ahead, -MAP_LIMIT, MAP_LIMIT), hz = clamp(z0 + dz * ahead, -MAP_LIMIT, MAP_LIMIT);
    const rise = restingFloor(hx, hz) - Math.max(fromFloor, player.y);
    if (rise > STEP_HEIGHT && rise <= HOP_HEIGHT && !railBlocks(rail, hx, player.y + rise, hz)
        && !obstacles.some(solid => overlapsSolid(solid, hx, player.y + rise + 0.02, hz, BODY_RADIUS, BODY_HEIGHT))) {
      player.dy = Math.sqrt(2 * GRAVITY * (rise + 0.07));
      player.airLimit = RUN_SPEED;
      player.airAge = 0;
      player.grounded = false;
      player.landing = null;
    }
  }

  const ground = groundAt(player.x, player.z);
  const floor = waterSupportHeight(ground, player.swimming);
  if (player.grounded && player.y - floor <= 0.125) {
    player.y = floor;
  } else {
    if (player.grounded) player.airLimit = Math.max(RUN_SPEED, player.speed);
    player.grounded = false;
    player.dy -= GRAVITY * dt;
    if (player.dy > 0) {
      const head = player.y + BODY_HEIGHT;
      for (const solid of obstacles) {
        if (solid.minY >= head && solid.minY < head + player.dy * dt
            && distanceToSolid(solid, player.x, player.z) < BODY_RADIUS) {
          player.y = solid.minY - BODY_HEIGHT;
          player.dy = 0;
          break;
        }
      }
    }
    player.y += player.dy * dt;
    if (player.y <= floor && player.dy <= 0) {
      player.landing = { age: 0, impact: -player.dy };
      player.y = floor;
      player.dy = 0;
      player.grounded = true;
    }
  }
  if (player.grounded) player.runningJump = false;
  if (player.grounded) player.airAge = null;
  else if (player.airAge !== null) player.airAge += dt;
  // Kept past the end of the land clip's fade (0.22 s held + 0.15 s blend).
  if (player.landing?.age > 0.40) player.landing = null;
  player.swimming = player.grounded && swimsAt(ground, player.swimming);
  const moving = step > 1e-7;
  if (player.swimming) player.pose = moving ? "swim" : "float";
  else if (!player.grounded) player.pose = "air";
  else if (!moving) player.pose = "idle";
  else if (strafing && player.y >= WATER) player.pose = "strafe";
  else player.pose = player.y < WATER || step / dt < (player.pose === "walk" ? RUN_ABOVE : WALK_BELOW) ? "walk"
    : step / dt > 4.25 ? "sprint" : "run";
  // The direction of a step relative to the facing, for the strafe clips (0 ahead, positive to the left).
  player.strafe = player.pose === "strafe"
    ? Math.atan2(Math.sin(player.moveYaw - player.heading), Math.cos(player.moveYaw - player.heading)) : null;
  return step;
}
