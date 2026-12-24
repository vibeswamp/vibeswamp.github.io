// Every number of the fight in one place (enhance 13.11): enemy health and damage, telegraphs, hitstop and
// knockback, the combo stages, the dodge, the focus and the boss. Times are seconds, distances metres.
// Rewards (flies, materials) are not here: they belong to the clicker's economy.

// Enemies. `hits` - wrench hits to defeat; `structureDamage` - what one strike takes from a barricade or the hut;
// `ram` - night raiders check the line to a structure before they hit it; `tell` - the windup the player sees
// before the strike lands (at least 0.4 s, the clip slows down to fit); `weight` divides the knockback;
// `rehit` - a staggered foe can be hit again after this long (so every hit of the combo lands).
export const FOES = Object.freeze({
  fly: Object.freeze({ armour: 0.6, hits: 3, cacheHits: 2, structureDamage: 12, tell: 0.55, weight: 0.8, rehit: 0.14 }),
  beggar: Object.freeze({ armour: 0.6, hits: 3, structureDamage: 19, tell: 0.5, weight: 1, rehit: 0.14 }),
  tinnik: Object.freeze({ armour: 0.6, hits: 2, structureDamage: 8, ram: true, tell: 0.5, weight: 0.9, rehit: 0.14 }),
  toplyak: Object.freeze({ armour: 0, hits: 4, structureDamage: 22, ram: true, tell: 0.72, weight: 1.6, rehit: 0.14 }),
  // A midge (see MIDGE): small and quick to swat, never touches the hut or a wall.
  midge: Object.freeze({ armour: 0.6, hits: 2, structureDamage: 0, tell: 0.55, weight: 0.5, rehit: 0.14 }),
  // The angry Fly (see BOSS): the smash of a Fly, slower and heavier.
  boss: Object.freeze({ hits: 12, structureDamage: 20, tell: 0.65, weight: 3, rehit: 0.14 }),
});

// The angry Fly guarding the exit - only with ?boss=1 until its own model comes from the mascot chat; until then
// the Fly model `scale`d and `tint`ed. It charges along a lane shown on the ground: `tell` to aim, then `speed`
// m/s for `length` metres, hurting Klyop if he is within `width` of its path; afterwards it hangs low for
// `recover` seconds - the moment to hit it. Below half health (`rage`) it chases faster, aims quicker, charges
// sooner and twice in a row.
export const BOSS = Object.freeze({
  scale: 1.55, tint: Object.freeze([1, 0.6, 0.5]), aggro: 9, leash: 7, chase: 2.4,
  charge: Object.freeze({ tell: 0.85, speed: 9, length: 6, width: 1.1, min: 2.4, max: 7, cooldown: 3.2, recover: 0.9 }),
  rage: Object.freeze({ chase: 1.3, tell: 0.6, cooldown: 1.8, twice: true }),
});

// Midges come in threes and after Klyop only: the Fly model `scale`d down. Their one attack is a short dash along a
// lane shown on the ground, and only one of them aims at a time, so three do not hit like three. They fly straight at
// him within `notice` metres and hover `standoff` away while they wait their turn.
export const MIDGE = Object.freeze({
  scale: 0.55, chase: 2.8, aggro: 6.8, leash: 5.6, notice: 6, standoff: 0.95,
  // Its hurt volume reaches down from the body: the wrench swings at waist height, under a small hovering midge.
  hurt: Object.freeze({ radius: 0.36, bottom: -0.34, top: 0.14 }),
  charge: Object.freeze({ tell: 0.55, speed: 4.6, length: 1.6, width: 0.5, min: 0, max: 1.3, cooldown: 1.6,
    recover: 0.9 }),
});

// Klyop: three hearts; after a hit he cannot be hurt again for `hurt` seconds.
export const HERO = Object.freeze({ health: 3, hurt: 0.65 });

// The combo, stage by stage: damage (doubled by the forged wrench), knockback distance, hitstop - how long the
// struck foe and Klyop's strike pose hold still at contact (the rest of the world keeps going) - and the step into
// the blow: Klyop follows the foe he pushed back, up to `lunge` metres, so that it stands `close` metres from his
// body again (at least `step`, the weight of the heavy third blow, even with nobody in front), and turns to it by
// at most `turn` radians. Clip timing (contact, chain window, playback rate) is data: public/swamp-walk/mvp/combat.json.
export const COMBO = Object.freeze([
  Object.freeze({ power: 1, knock: 0.32, hitstop: 0.07 }),
  Object.freeze({ power: 1, knock: 0.45, hitstop: 0.07, lunge: 0.4, close: 0.42, turn: 0.35 }),
  Object.freeze({ power: 1, knock: 1.05, hitstop: 0.1, lunge: 0.6, close: 0.42, turn: 0.35, step: 0.3 }),
]);

// Knockback slows down evenly: a push of d metres starts at sqrt(2 * decel * d) m/s.
export const KNOCK = Object.freeze({ decel: 14, step: 0.1 });

// The dodge roll: `time` long, invulnerable for the first `guard` seconds, `speed` (reached at `accel` m/s2) until
// the last `settle` seconds; another roll after `gap`. In a sortie each roll uses a charge (one, two with the amber
// trophy) that comes back in `recharge` seconds - no stamina bar.
export const DODGE = Object.freeze({ time: 0.42, guard: 0.28, speed: 6.6, accel: 60, settle: 0.12, gap: 0.08,
  recharge: 0.9, aim: 0.18 });

// A swing from a standstill that would meet nothing turns Klyop to the nearest foe this close (wrench-reach.mjs).
export const CLOSE_AIM = 1.6;

// Focus on a foe (G, the phone button «Цель»): the nearest one within `range`, the one in front preferred; it
// lets go past `keep`; when the target falls, the next one within `retarget` is taken. Klyop faces it and steps
// around it at `strafe` m/s.
export const FOCUS = Object.freeze({ range: 7.2, keep: 8.6, retarget: 6, strafe: 2.9 });

// Super armour: past this share of the wind-up (FOES.*.armour, 0..1) a blow that does not kill neither staggers the
// foe nor pushes it; it still hurts. The wind-ups are 0.5-0.72 s, so the value is a share of the wind-up, not seconds.
export function armoured(tuning, attacking, age, windup, health, damage) {
  return Boolean(attacking) && tuning?.armour != null && age >= tuning.armour * windup && health > damage;
}

// A night foe comes out of the water or from under the boards: `time` to rise by `depth`; it cannot act or be struck
// for the first `lock` seconds. A day foe still standing when night falls fades for `fade` seconds.
export const EMERGE = Object.freeze({ time: 1.2, lock: 1.0, depth: 0.8 });
export const FADE = 0.6;

export function emergeLift(age) {
  const k = Math.min(1, Math.max(0, age / EMERGE.time));
  return -EMERGE.depth * (1 - k * k * (3 - 2 * k));
}

export const emerging = age => age != null && age < EMERGE.lock;

// The second foe of a wave on the same path walks `side` metres beside the first and sets off `delay` later.
export const FLANK = Object.freeze({ side: 0.52, delay: 0.35 });

// The path moved sideways, point by point; the last point (the hut) stays, so march() indexes and aims the same.
// A moved point that does not `fit` (off the boards) keeps its own place.
export function offsetRoute(route, side = FLANK.side, fits = () => true) {
  return route.map((point, i) => {
    if (i === route.length - 1) return { ...point };
    const before = route[Math.max(0, i - 1)], after = route[i + 1];
    const dx = after.x - before.x, dz = after.z - before.z, length = Math.hypot(dx, dz) || 1;
    const moved = { ...point, x: point.x - dz / length * side, z: point.z + dx / length * side };
    return fits(moved, point) ? moved : { ...point };
  });
}

// An attack tapped while Klyop reels from a hit is kept and struck when the window ends. `state` is any object.
export function bufferAttack(state, pressed, hurt) {
  if (hurt > 0) {
    if (pressed) state.queued = true;
    return false;
  }
  const attack = Boolean(pressed || state.queued);
  state.queued = false;
  return attack;
}

// Nobody is drawn inside anybody (metres between centres). `foe` - how far a foe stays from Klyop, unless its kind
// has its own; each is inside that kind's striking distance, so it can still attack. `body` - the half-width of what
// is drawn: two foes keep at least the sum. Overlaps are eased away at `ease + pull * overlap` m/s, never jumped;
// foes whose feet differ by more than `level` pass over each other.
export const SPACE = Object.freeze({
  foe: 0.82, fly: 0.85, tinnik: 0.75, toplyak: 0.85, midge: 0.75, boss: 1.1,
  body: Object.freeze({ fly: 0.45, beggar: 0.42, tinnik: 0.36, toplyak: 0.48, midge: 0.3, boss: 0.7 }),
  ease: 3, pull: 8, level: 0.9,
});

// Where a foe should stand to keep `gap` from Klyop, or null when it is already far enough.
export function keepApart(foe, player, gap) {
  let dx = foe.x - player.x, dz = foe.z - player.z;
  const length = Math.hypot(dx, dz);
  if (length >= gap) return null;
  if (length < 1e-4) {
    dx = Math.sin(player.heading ?? 0);
    dz = Math.cos(player.heading ?? 0);
  } else {
    dx /= length;
    dz /= length;
  }
  return { x: player.x + dx * gap, z: player.z + dz * gap };
}

// A crowd is never pushed back from where it is heading (Klyop, the hut): a foe behind another goes round its side.
function aside(foe, x, z, length) {
  const gx = foe.x - (foe.goal?.x ?? foe.x), gz = foe.z - (foe.goal?.z ?? foe.z), far = Math.hypot(gx, gz);
  const back = far > 1e-4 ? (x * gx + z * gz) / far : 0;
  if (back <= 0) return [x * length, z * length];
  let sx = x - gx / far * back, sz = z - gz / far * back, side = Math.hypot(sx, sz);
  // Straight behind: pick the side it already leans to.
  if (side < 0.3) {
    const lean = z * gx - x * gz < 0 ? -1 : 1;
    sx = -gz / far * lean;
    sz = gx / far * lean;
    side = 1;
  }
  return [sx / side * length, sz / side * length];
}

// One step of the crowd easing apart. `foes`: { x, z, y (feet), body, gap (from Klyop), goal, busy (striking or
// aiming: the other one gives way), still (held by a hit: not moved at all) }. `klyop` is null while he swims.
// Returns for each foe where to go now, or null; the host checks the ground there. All pushes on a foe are averaged
// (Klyop's counts twice), so a foe squeezed between two settles between them instead of shaking.
export function giveWay(foes, klyop, dt) {
  const sums = foes.map(() => ({ x: 0, z: 0, n: 0 }));
  const add = (i, x, z, weight = 1) => {
    sums[i].x += x * weight;
    sums[i].z += z * weight;
    sums[i].n += weight;
  };
  foes.forEach((a, i) => {
    const out = klyop && Math.abs(a.y - klyop.y) <= SPACE.level && keepApart(a, klyop, a.gap);
    if (out) add(i, out.x - a.x, out.z - a.z, 2);
    for (let j = i + 1; j < foes.length; j++) {
      const b = foes[j];
      let x = a.x - b.x, z = a.z - b.z;
      const apart = Math.hypot(x, z), over = a.body + b.body - apart;
      if (over <= 0 || Math.abs(a.y - b.y) > SPACE.level) continue;
      if (apart > 1e-4) { x /= apart; z /= apart; }
      else { x = 1; z = 0; }
      const share = Boolean(a.busy) === Boolean(b.busy) ? 0.5 : a.busy ? 0 : 1;
      if (share > 0) add(i, ...aside(a, x, z, over * share));
      if (share < 1) add(j, ...aside(b, -x, -z, over * (1 - share)));
    }
  });
  return foes.map((foe, i) => {
    const { x, z, n } = sums[i];
    const length = n ? Math.hypot(x, z) / n : 0;
    if (foe.still || length < 1e-4) return null;
    const step = Math.min(length, (SPACE.ease + SPACE.pull * length) * dt) / (length * n);
    return { x: foe.x + x * step, z: foe.z + z * step };
  });
}

// A blow pushes Klyop a step back from whoever struck: `speed` (m/s) for `time` seconds, about 0.35 m. It is played as
// a strafing step, so he keeps facing the same way and walls stop him as they stop any step.
export const SHOVE = Object.freeze({ speed: 2.9, time: 0.12, probe: 0.6, drop: 0.25 });
// For this long after a hit (s), the first swing steps in as the second one does, so the push does not leave him
// out of reach.
export const REGAIN = 1.5;

// The heading of that step, or null when a push would look wrong or be unsafe: in the air, in water, mid-roll or
// mid-climb, or with a ledge right behind him.
export function shoveYaw(player, from, floorAt, water) {
  if (!from || !player.grounded || player.swimming || player.dodge || player.traversal || player.y < water) return null;
  const yaw = Math.atan2(player.x - from.x, player.z - from.z);
  const here = floorAt(player.x, player.z);
  const there = floorAt(player.x + Math.sin(yaw) * SHOVE.probe, player.z + Math.cos(yaw) * SHOVE.probe);
  return Math.abs(there - here) < SHOVE.drop ? yaw : null;
}

// The sortie's clocks and questions that need no scene.

// The first-win build is offered this long after the last foe nearby and the last swing are gone.
export const BUILD_CALM = 1;

// Defeat: Klyop holds the hurt pose, the screen goes black, then the sortie ends under it and the result opens.
// `hurtAge` is where the hurt clip stops.
export const DEFEAT = Object.freeze({ pose: 1.2, fade: 0.4, hold: 0.1, hurtAge: 0.29 });
export const defeatStage = age => age < DEFEAT.pose ? "down"
  : age < DEFEAT.pose + DEFEAT.fade + DEFEAT.hold ? "fade" : "done";

// A running sortie waits while the player cannot watch it: the map, the look panel or a dialog is open.
export const sortiePaused = ({ running, map = false, look = false, dialog = false }) =>
  Boolean(running && (map || look || dialog));

// A wave is announced this many seconds ahead; the beaver's radio adds its tier on top.
export const WAVE_LEAD = 2;

// The side of the wave about to arrive ("shore", "deck" or "both"), or null when none is that close. `waves` is the
// night's table and `duskLeft` the seconds of dusk left, so the first wave is announced before the night.
export function incomingSide(run, waves, duskLeft = 0) {
  const dusk = run?.phase === "dusk";
  const next = dusk ? waves[0] : run?.phase === "night" ? waves[run.nextWave] : undefined;
  if (!next) return null;
  const wait = next.at - (dusk ? -duskLeft : run.elapsed);
  if (wait <= 0 || wait > WAVE_LEAD + (run.support?.radio ?? 0)) return null;
  const sides = new Set(next.entrants.map(entrant => entrant.approach));
  return sides.size > 1 ? "both" : [...sides][0];
}
