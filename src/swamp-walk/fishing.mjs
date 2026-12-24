// Fishing from the pier: cast, wait, hook the bite within a moment, or the fish leaves and the line goes out again.
// Only a hooked fish is saved. `record` must be safe to repeat for the same line (recordCatch is): the line carries
// its id and the count it was cast at. Drawing is in fishing-art.mjs.

// A fish bites somewhere between 6 and 15 seconds after the cast (economy, 13.11).
export const BITE = { soonest: 6, latest: 15 };
export const CAST_SECONDS = .6;
export const HOOK_SECONDS = 1.2;
// He stands a little side-on to the water: the camera follows behind him, and a line cast straight ahead would be
// hidden by his own back.
export const SIDE_ON = .65;
// The breath after a catch: the second tap of a double tap neither throws the line out again nor swings the wrench.
export const REST_SECONDS = 1.2;

export function createFishing({ copy, shelter, site, record, feedback = () => {}, wake = () => {},
  available = () => true, newId = () => crypto.randomUUID(), random = Math.random }) {
  let line = null, note = null, catches = 0, restUntil = 0;
  const point = site.action;
  const say = (text, time, seconds = 7) => { note = { text, until: time + seconds }; };
  const fresh = () => ({ id: newId(), before: shelter.fish, age: 0, bitten: 0, status: "waiting",
    biteAt: BITE.soonest + random() * (BITE.latest - BITE.soonest) });
  const standing = p => p.grounded && !p.swimming && Math.hypot(p.x - point.x, p.z - point.z) <= point.radius
    && Math.abs(p.y - point.y) <= .32;

  function cast(player, time) {
    if (!available()) { say(copy.storageUnavailable, time); return; }
    if (player) player.heading = Math.atan2(site.cast.x - player.x, site.cast.z - player.z) + SIDE_ON;
    note = null;
    line = fresh();
    feedback("knock");
  }

  async function save(time) {
    const held = line;
    held.status = "saving";
    try {
      const result = await record(held);
      if (line !== held) return;
      if (!result) {
        held.status = "retry";
        say(copy.busy, time);
        return;
      }
      shelter.fish = result.count;
      line = null;
      restUntil = time + REST_SECONDS;
      if (result.stale) say(copy.fishingStale, time);
      else {
        catches++;
        wake(site.cast, time);
        feedback("win");
        say(copy.fishingCatch.replace("{n}", result.count), time);
      }
    } catch {
      if (line !== held) return;
      held.status = "retry";
      say(copy.saveError, time);
    }
  }

  const hook = time => { if (line?.status === "bite") return save(time); };

  return {
    get status() { return line?.status ?? null; },
    get line() { return line; },
    // Fish landed since the page opened: the drawing plays the catch when it grows.
    get catches() { return catches; },
    cast,
    hook,
    // A bite takes the button ahead of anything else in reach.
    action(time) {
      return line?.status === "bite" ? { label: copy.fishingHook, use: () => hook(time) } : null;
    },
    // What the button does on the pier: cast, or save a catch that did not get through.
    offer(player, time) {
      if (!line) return time < restUntil ? null : { label: copy.fishing, use: () => cast(player, time) };
      return line.status === "retry" ? { label: copy.retry, use: () => save(time) } : null;
    },
    // Runs the line's clock and returns the intent the rest of the game may see.
    // `held` while the map, the look panel or a window covers the float: the fish waits with them.
    step(player, intent, dt, time, held = false) {
      if (intent.attack && (line?.status === "saving" || time < restUntil)) intent = { ...intent, attack: false };
      if (line?.status !== "waiting" && line?.status !== "bite") return intent;
      if (!standing(player)) {
        line = null;
        say(copy.fishingCancel, time);
        return intent;
      }
      // With the rod in his hand a tap on the view hooks instead of swinging the wrench.
      if (intent.attack) {
        hook(time);
        intent = { ...intent, attack: false };
      }
      if (held) return intent;
      if (line?.status === "waiting") {
        const before = line.age;
        line.age += dt;
        if (before < CAST_SECONDS && line.age >= CAST_SECONDS) {
          wake(site.cast, time);
          feedback("water", .7);
        }
        if (line.age >= line.biteAt) {
          line.status = "bite";
          wake(site.cast, time);
          feedback("splash");
          feedback("bite");
        }
      } else if (line?.status === "bite" && (line.bitten += dt) > HOOK_SECONDS) {
        line = fresh();
        feedback("knock", .6);
        say(copy.fishingMissed, time, 4);
      }
      return intent;
    },
    // The task card's line, or undefined when fishing has nothing to say.
    hint(time) {
      if (line?.status === "bite") return copy.fishingBite;
      if (line?.status === "saving") return copy.fishingSaving;
      if (note && time < note.until) return note.text;
      return line?.status === "waiting" ? copy.fishingWait : undefined;
    },
    reset() { line = note = null; restUntil = 0; },
  };
}
