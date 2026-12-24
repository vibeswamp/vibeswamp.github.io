// Enemies of the game day (candidate C, expedition-combat.mjs) on our W6 combat: the combo from combo.mjs
// and hits only where the wrench head really passes (wrench-reach.mjs), checked against each enemy's hurt volume.
// Fly and Beggar use the light models from quality.mjs; their code and files load when a day starts. Tinnik and
// Toplyak (p02-raid-models.mjs, actors.mjs) load when night comes. Every number of the fight: combat-tuning.mjs.
// A hit (enhance 13.11): the struck foe and Klyop's strike pose hold still for the hitstop, then the foe is pushed
// back along the blow and slows down (only where it could walk), flashes and staggers; a ring opens at the contact.
// Night raiders rise out of the water or the boards before they act (EMERGE), the second on a path walks beside the
// first (FLANK), day foes left at dusk fade out, and nobody stands inside Klyop or another foe (SPACE).
import * as T from "./vendor/three.mjs";
import { RAID_LIMIT, WAVES as RAID_WAVES } from "./p01-waves.mjs";
import { WATER } from "./land.mjs";
import { advanceCombo } from "./combo.mjs";
import { inPerfectWindow, PERFECT } from "./perfect-dodge.mjs";
import { MODELS } from "./quality.mjs";
import { barricadeSide } from "./expedition-solids.mjs";
import { closeSwingHeading, firstSwingHeading, wrenchReaches } from "./wrench-reach.mjs";
import { BOSS, bufferAttack, CLOSE_AIM, COMBO, EMERGE, emergeLift, emerging, FADE, FLANK, FOCUS, FOES, giveWay, HERO, KNOCK,
  MIDGE, offsetRoute, REGAIN, SPACE } from "./combat-tuning.mjs";

export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const COMBAT_PACK = "/swamp-walk/mvp/combat.json";
// Hurt volumes in metres above the actor's feet; `lift` is the eye height for the line-of-sight check.
// Fly: a ball around its hover point; Beggar: his chest (the W6 sizes, checked against the real swing).
const DAY_KINDS = {
  fly: { url: MODELS.fly, create: async options => (await import("./fly.mjs")).createFly(options),
    lift: 0, radius: 0.46, bottom: 0.04, top: 0.04 },
  beggar: { url: MODELS.beggar, create: async options => (await import("./beggar.mjs")).createBeggar(options),
    lift: 0.84, radius: 0.42, bottom: 0.75, top: 0.75 },
  // Midges (combat-tuning.mjs MIDGE): the Fly model again, small; nothing extra to download.
  midge: { url: MODELS.fly, create: async options => (await import("./fly.mjs")).createFly({ ...options, midge: MIDGE }),
    lift: 0, ...MIDGE.hurt },
  // The angry Fly (combat-tuning.mjs BOSS): the Fly model, bigger and redder, until its own model arrives.
  boss: { url: MODELS.fly, create: async options => (await import("./fly.mjs")).createFly({ ...options, boss: BOSS }),
    lift: 0, radius: 0.46 * BOSS.scale, bottom: 0.06, top: 0.06 },
};
// ?boss=1: the angry Fly takes the place of the Fly at the dam path in the day; not in the normal game yet.
const BOSS_DAY = typeof location === "object" && new URLSearchParams(location.search).get("boss") === "1";
const FLASH_TIME = 0.12;
// How close to a barricade Klyop must stand, and how far past it his blow then goes.
const OVER = { near: 1, reach: 1.75 };
// Warm emissive of a night raider, so it reads against the dark water.
const NIGHT_WARMTH = 0.45; // times the texel: about 0.18 of light on a mid-bright one
// Flies and midges hang in the air; everyone else stands on the boards.
const flying = kind => kind === "fly" || kind === "midge";
const hoverOf = kind => flying(kind) ? 0.94 : 0;
// The floor under a foe: the angry Fly hovers as high as the small one.
const feetOf = (y, kind) => y - (kind === "boss" ? hoverOf("fly") : hoverOf(kind));
const pathPoints = route => route.map(([x, z]) => ({ x, z }));

function cloneRig(gltf) {
  const scene = gltf.scene.clone(true);
  const originals = [], clones = [];
  gltf.scene.traverse(node => originals.push(node));
  scene.traverse(node => clones.push(node));
  const counterpart = new Map(originals.map((node, index) => [node, clones[index]]));
  for (const [index, original] of originals.entries()) {
    if (!original.isSkinnedMesh) continue;
    const copy = clones[index];
    copy.skeleton = original.skeleton.clone();
    copy.skeleton.bones = original.skeleton.bones.map(bone => counterpart.get(bone));
    copy.bind(copy.skeleton, original.bindMatrix);
  }
  return { ...gltf, scene };
}

export function createExpeditionCombat({ scene, floorAt, day, character, canReach, clearAttack, feedback, onKill,
  onPerfect = () => {} }) {
  const kinds = { ...DAY_KINDS };
  const models = new Map(), entries = new Map(), queue = [], hitActors = new Set(), buffer = { queued: false };
  const fading = [];
  let currentRun = null;
  let runId = null, nextActorId = 0, health = HERO.health, hurt = 0, sinceHit = Infinity, nutCooldown = 0, madeContact = false, lastContact = null;
  let fx = null, fxLoad = null, impacts = null, lastHit = null, evaded = 0, perfects = 0, focusId = null, focusRing = null;
  let rings = null, ripples = null, hits = 0, hurtFrom = null;
  const approaches = { deck: pathPoints(day.approaches.deck), shore: pathPoints(day.approaches.shore) };
  const loader = new T.GLTFLoader();

  // One download per file: the boss shares the Fly's.
  function getModel(kind) {
    const { url } = kinds[kind];
    if (!models.has(url)) models.set(url, loader.loadAsync(url).catch(error => {
      models.delete(url);
      throw error;
    }));
    return models.get(url);
  }
  // Hit effects are a nicety: if their module fails to load, the fight goes on without them.
  function loadFx() {
    fxLoad ??= import("./combat-fx.mjs").then(module => {
      fx = module;
      impacts = module.createImpacts(T, scene);
      focusRing = module.createFocusRing(T, scene, floorAt);
      rings = module.createFoeRings(T, scene);
      ripples = module.createRipples(T, scene);
    }).catch(error => console.warn("Combat effects:", error));
    return fxLoad;
  }
  // The day needs the Fly and the Beggar and the combo; all of it loads when the sortie starts.
  const prepare = () => Promise.all([getModel("fly"), getModel("beggar"), character.loadCombat?.(COMBAT_PACK), loadFx()]);
  // The night kinds: their code and files are fetched when the first wave starts, 15 s before Tinnik comes.
  let night = null;
  function loadNight() {
    night ??= import("./p02-raid-models.mjs").then(({ P02_RAID_MODELS }) => {
      Object.assign(kinds, P02_RAID_MODELS);
      return Promise.all(Object.keys(P02_RAID_MODELS).map(getModel));
    }).catch(error => {
      night = null;
      throw error;
    });
    return night;
  }

  function remove(entry) {
    entry.ring?.removeFromParent();
    entry.ring = null;
    entry.tint?.dispose();
    entry.tint = null;
    if (entry.rig && !entry.rig.parent) entry.group.add(entry.rig);
    entry.group.traverse(node => {
      if (node.isSkinnedMesh) node.skeleton.dispose();
      // The cloned rig shares its source geometry and materials.
      if (node.isMesh && !node.userData.sharedRig) {
        node.geometry.dispose();
        for (const material of [].concat(node.material)) material.dispose();
      }
    });
    entry.group.removeFromParent();
    entry.group.clear();
  }

  function clearActors() {
    const old = [...entries.values()];
    entries.clear();
    queue.length = 0;
    for (const entry of old) if (entry.actor) remove(entry);
    for (const { entry } of fading.splice(0)) remove(entry);
  }

  // Night falls on a day foe still standing: it stops fighting and fades, the Fly upward, the others down.
  function dismiss() {
    const old = [...entries.values()];
    entries.clear();
    queue.length = 0;
    for (const entry of old) {
      if (!entry.actor) continue;
      if (!entry.group.visible) { remove(entry); continue; }
      // Only the body fades; its shadow and strike mark go at once.
      const body = new Set();
      entry.rig?.traverse(node => body.add(node));
      entry.group.traverse(node => { if (node.isMesh && !body.has(node)) node.visible = false; });
      entry.ring?.removeFromParent();
      fading.push({ entry, age: 0 });
    }
  }

  function fade(dt) {
    for (let i = fading.length - 1; i >= 0; i--) {
      const item = fading[i], { entry } = item;
      item.age += dt;
      const k = Math.min(1, item.age / FADE);
      entry.group.position.y = flying(entry.kind) || entry.kind === "boss" ? 1.3 * k * k : -0.7 * k;
      entry.tint?.fade(1 - k);
      if (k >= 1) { fading.splice(i, 1); remove(entry); }
    }
  }

  // A raider coming up: hidden until its turn, then out of the water with a splash. False while it may not act.
  function rise(entry, player, dt) {
    const before = entry.emerge, { group } = entry, p = entry.actor.position;
    entry.emerge += dt;
    if (entry.emerge <= 0) { group.visible = false; return false; }
    if (before <= 0) {
      const y = Math.max(WATER, floorAt(p.x, p.z)) + 0.02;
      ripples?.spawn(p.x, y, p.z, 0.9);
      ripples?.spawn(p.x, y, p.z, 1.4, 0.18);
      impacts?.spawn(p.x, y + 0.25, p.z, 0.8);
      feedback("splash", Math.max(0.35, 1 - distance(p, player) / 24));
    }
    if (entry.emerge < EMERGE.time) {
      group.position.y = emergeLift(entry.emerge);
      return !emerging(entry.emerge);
    }
    group.position.y = 0;
    entry.emerge = null;
    return true;
  }

  function clear() {
    runId = null;
    focusId = null;
    focusRing?.place(null);
    hitActors.clear();
    clearActors();
  }

  // Once per roll (expedition-scene.mjs answers with the slow motion and the charge back).
  function perfect(player) {
    if (!player.dodge || player.dodge.perfect) return;
    player.dodge.perfect = true;
    perfects++;
    onPerfect(player);
  }
  // A blow about to land where the roll starts; raiders busy with the hut or a wall do not count.
  const threatens = (entry, player) => entry.group.visible && !entry.actor.defeated && !(entry.freeze > 0)
    && !entry.lock?.structure && inPerfectWindow(entry.actor.impactIn?.(player));

  // A blow that meets Klyop inside the invulnerable part of his roll is dodged (a soft whoosh tells so).
  function hitPlayer(player, from = null) {
    if (hurt > 0 || !health) return false;
    if (player?.dodge?.guard > 0) {
      evaded++;
      feedback("evade");
      // A ram or a charge has no set moment: the roll counts if the hit arrives that soon after it started.
      if (player.dodge.age <= PERFECT.window) perfect(player);
      return false;
    }
    health--;
    hurt = HERO.hurt;
    sinceHit = 0;
    hits++;
    hurtFrom = from ? { x: from.x, z: from.z } : null;
    feedback("hit");
    return true;
  }

  async function spawn({ run, kind, point, approach = null, hits, path = null, delay = 0, flock = null }) {
    if (run.id !== runId) return;
    const group = new T.Group();
    const route = path ?? approaches[approach], actorId = ++nextActorId;
    const entry = { runId: run.id, actorId, kind, group, approach, route, index: 0, counted: false, lock: null,
      freeze: 0, flash: 0, push: null, tint: null, ring: null, emerge: route ? -delay : null, flock };
    // Out of sight until the first step lifts it out of the water.
    if (route) { group.visible = false; group.position.y = -EMERGE.depth; }
    entries.set(actorId, entry);
    const current = () => entry.runId === runId && entries.get(actorId) === entry;
    try {
      // One more try before the night is given up: a failed load is dropped, so it is fetched afresh.
      if (!kinds[kind]) await loadNight().catch(loadNight);
      const source = await getModel(kind).catch(() => getModel(kind));
      if (!current()) return;
      const model = cloneRig(source);
      entry.rig = model.scene;
      model.scene.traverse(node => { if (node.isMesh) node.userData.sharedRig = true; });
      entry.tint = fx?.createTintable(T, model.scene, kind === "boss" ? new T.Color(...BOSS.tint) : null,
        route ? NIGHT_WARMTH : 0) ?? null;
      const { create, lift } = kinds[kind];
      const foe = FOES[kind];
      entry.actor = await create({
        THREE: T, GLTFLoader: T.GLTFLoader, scene: group, model, ...point, raid: Boolean(route),
        hits: hits ?? foe.hits, tuning: foe, canReach,
        runId: entry.runId, actorId,
        floorAt: flying(kind) ? (x, z) => Math.max(WATER, floorAt(x, z)) : floorAt,
        // One midge of the flock at a time.
        mayDash: kind === "midge"
          ? () => ![...entries.values()].some(other => other !== entry && other.kind === "midge" && other.actor?.dashing)
          : null,
        onHit(target) {
          if (!current() || !entry.actor || entry.actor.defeated || !target) return;
          if (target.structure) {
            if (!foe.structureDamage) return;
            if (foe.ram && (target.structure.hp <= 0 || !clearAttack(entry.actor.position, target, lift))) return;
            target.structure.hp = Math.max(0, target.structure.hp - foe.structureDamage);
            // The hut knocks like wood, so it is heard from across the swamp; a board wall keeps the old thud.
            if (target.structure === run.base) feedback("hut");
            else feedback("contact", 0.52);
          } else if (clearAttack(entry.actor.position, target, lift)) hitPlayer(target, entry.actor.position);
        },
      });
      if (!current()) { remove(entry); return; }
      if (route) entry.ring = rings?.add(kinds[kind].radius + 0.14) ?? null;
      scene.add(group);
    } catch (error) {
      remove(entry);
      if (current()) {
        entries.delete(actorId);
        console.error("First Landing wave:", error);
        run.combatError = true;
      }
    }
  }

  function pumpSpawns() {
    while (queue.length) {
      // A flock of midges takes one of the raid's places, not three.
      const places = new Set([...entries.values()].map(entry => entry.flock ?? entry));
      if (places.size >= RAID_LIMIT && !places.has(queue[0].flock)) return;
      void spawn(queue.shift());
    }
  }

  function resetHealth() { health = HERO.health; hurt = nutCooldown = 0; sinceHit = Infinity; madeContact = buffer.queued = false; }

  function march(run, entry, player) {
    const { actor, route, approach, kind } = entry, p = actor.position;
    const end = route.at(-1);
    let waypoint = route[entry.index];
    // Midges are after Klyop, never the hut: at him once he is near, otherwise along their path to wait by the door.
    if (kind === "midge") {
      if (waypoint && distance(p, waypoint) <= 0.28) waypoint = route[++entry.index];
      const near = !player.swimming && distance(p, player) < MIDGE.notice;
      return { target: player, waypoint: near ? undefined : waypoint ?? end };
    }
    const structure = (point, target) => ({ ...point, y: floorAt(point.x, point.z), structure: target });
    const pad = run.pads.find(item => item.approach === approach && item.kind === "wall"
      && item.hp > 0 && distance(p, item) < 2.45);
    if (actor.attacking && entry.lock) {
      return entry.lock.structure ? entry.lock : player;
    }
    if (waypoint && distance(p, waypoint) <= 0.28) waypoint = route[++entry.index];
    const { lift } = kinds[kind];
    const playerClose = !player.swimming && distance(p, player) < 2.3 &&
      Math.abs(p.y - player.y - hoverOf(kind)) < 0.65 &&
      (distance(p, player) > 2 || clearAttack(p, player, lift));
    const target = pad ? structure(pad, pad) : playerClose ? player : structure(end, run.base);
    entry.lock = target;
    return { target, waypoint: pad || playerClose ? undefined : waypoint };
  }

  function targetVolume({ actor, actorId, kind }) {
    const { x, y, z } = actor.position;
    const { radius, bottom, top } = kinds[kind];
    const volume = { x, z, radius, minY: y + bottom, maxY: y + top };
    return { actorId, kind, volume, x, y: (volume.minY + volume.maxY) / 2, z };
  }

  const living = () => [...entries.values()].filter(({ actor, group, emerge }) => actor && !actor.defeated
    && group.visible && !emerging(emerge));
  const focusTargets = () => living().map(targetVolume);
  // A foe close by, or the boss aiming its charge from further away (so the phone shows «Рывок» in time).
  const nearFoe = player => living().some(({ actor }) => distance(actor.position, player) < (actor.charging ? 8 : 4.8));
  const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

  // The foe to focus on: close, and the one in front of Klyop before one behind him.
  function pickFocus(player, range = FOCUS.range) {
    let best = null, score = Infinity;
    for (const target of focusTargets()) {
      const gap = distance(target, player);
      if (gap > range || Math.abs(target.y - player.y) > 2.2) continue;
      const off = Math.abs(turnTo(player.heading, Math.atan2(target.x - player.x, target.z - player.z)));
      const value = gap * (1 + 0.7 * off / Math.PI);
      if (value < score) { best = target; score = value; }
    }
    return best;
  }

  // Each step, before Klyop moves: toggles the focus on G / «Цель», keeps it while the target stands and is close,
  // moves it to the next foe when the target falls, and turns the intent into a strafe around the target.
  function aim(intent, player) {
    if (intent.focus) {
      focusId = focusId == null ? pickFocus(player)?.actorId ?? null : null;
      feedback("focus");
    }
    if (focusId == null) return intent;
    let target = focusTargets().find(item => item.actorId === focusId);
    if (!target) target = pickFocus(player, FOCUS.retarget);
    if (!target || distance(target, player) > FOCUS.keep || player.swimming) target = null;
    focusId = target?.actorId ?? null;
    if (!target) return intent;
    return { ...intent, sprint: false, strafeYaw: Math.atan2(target.x - player.x, target.z - player.z), focusId };
  }
  const heldTarget = () => focusId == null ? null : focusTargets().find(item => item.actorId === focusId) ?? null;

  // A chained blow steps after the foe the last one pushed away (the held target first, else the nearest one in
  // front within 2.4 m) and turns to it a little; returns how far Klyop lunges.
  function stepIn(player, blow) {
    if (!blow?.lunge) return 0;
    const ahead = target => Math.abs(turnTo(player.heading, Math.atan2(target.x - player.x, target.z - player.z))) < Math.PI / 3;
    const foe = heldTarget() ?? focusTargets().filter(target => distance(target, player) < 2.4 && ahead(target))
      .sort((a, b) => distance(a, player) - distance(b, player))[0];
    if (!foe) return blow.step ?? 0;
    // A foe still sliding from the last blow is followed to where it will stop.
    const push = entries.get(foe.actorId)?.push, slide = push ? push.speed ** 2 / (2 * KNOCK.decel) : 0;
    const to = { x: foe.x + (push?.x ?? 0) * slide, z: foe.z + (push?.z ?? 0) * slide };
    const turn = turnTo(player.heading, Math.atan2(to.x - player.x, to.z - player.z));
    player.heading += Math.max(-blow.turn, Math.min(blow.turn, turn));
    const gap = distance(to, player) - foe.volume.radius - blow.close;
    return Math.max(blow.step ?? 0, Math.min(blow.lunge, gap));
  }

  // The blow lands: hold the foe still, then push it away from Klyop along the blow; flash and a ring at contact.
  // `armoured`: it took the damage deep in its own strike, so it is not pushed back.
  function react(entry, player, blow, armoured = false) {
    const p = entry.actor.position, { volume } = targetVolume(entry);
    let dx = p.x - player.x, dz = p.z - player.z;
    const gap = Math.hypot(dx, dz);
    if (gap < 0.05) { dx = Math.sin(player.heading); dz = Math.cos(player.heading); } else { dx /= gap; dz /= gap; }
    const knock = armoured ? 0 : blow.knock / (FOES[entry.kind]?.weight ?? 1);
    entry.freeze = blow.hitstop;
    entry.flash = 1;
    entry.push = armoured ? null : { x: dx, z: dz, speed: Math.sqrt(2 * KNOCK.decel * knock) };
    lastHit = entry.hit = { kind: entry.kind, stage: player.swingIndex ?? 0, power: blow.power, hitstop: blow.hitstop,
      knock: +knock.toFixed(2), from: { x: p.x, z: p.z }, moved: null, armoured };
    const reach = volume.radius * 0.7;
    impacts?.spawn(p.x - dx * reach, (volume.minY + volume.maxY) / 2, p.z - dz * reach, 0.24 + blow.knock * 0.12);
  }

  // Bodies no longer overlap, and the second blow sweeps past Klyop's right: a thin foe (Tinnik) squarely at arm's
  // length would stand inside the sweep untouched, so whoever is there is hit.
  const atArm = (player, { actor, kind }) => {
    const p = actor.position;
    return distance(p, player) <= (SPACE[kind] ?? SPACE.foe) + 0.02 && Math.abs(feetOf(p.y, kind) - player.y) < SPACE.level
      && Math.abs(turnTo(player.heading, Math.atan2(p.x - player.x, p.z - player.z))) < Math.PI / 6;
  };

  // A raider chewing a barricade stands further out than the wrench can follow across it (the boards are solid for
  // Klyop alone), so a swing from close behind them reaches over.
  const overWall = (player, { actor, kind, lock }) => {
    const wall = lock?.structure, p = actor.position;
    return wall?.kind === "wall" && wall.hp > 0 && distance(wall, player) < OVER.near && distance(p, player) <= OVER.reach
      && barricadeSide(wall, player) * barricadeSide(wall, p) < 0 && Math.abs(feetOf(p.y, kind) - player.y) < SPACE.level
      && Math.abs(turnTo(player.heading, Math.atan2(p.x - player.x, p.z - player.z))) < Math.PI / 4;
  };

  function strike(run, player, stage, enemies) {
    const at = { x: player.x, y: player.y, z: player.z };
    const blow = COMBO[player.swingIndex ?? 0] ?? COMBO[0];
    let connected = false;
    for (const entry of enemies) {
      if (entry.actor.defeated || hitActors.has(entry.actorId)) continue;
      const { volume } = targetVolume(entry);
      if (!(wrenchReaches(stage, player, volume) || atArm(player, entry) || overWall(player, entry))
        || !clearAttack(entry.actor.position, at, kinds[entry.kind].lift)) continue;
      const result = entry.actor.harm(blow.power * (run?.forged ? 2 : 1) * (run?.damage ?? 1));
      if (!result) continue;
      hitActors.add(entry.actorId);
      connected = true;
      react(entry, player, blow, result === "armoured");
    }
    if (connected) player.hitstop = blow.hitstop;
    return connected;
  }

  // Knockback slows down evenly; it moves the foe in short steps and stops at anything it could not walk onto.
  function shove(entry, dt) {
    const { push, actor } = entry, p = actor.position;
    const travel = push.speed * dt;
    push.speed = Math.max(0, push.speed - KNOCK.decel * dt);
    const count = Math.max(1, Math.ceil(travel / KNOCK.step));
    for (let i = 0; i < count; i++) {
      const x = p.x + push.x * travel / count, z = p.z + push.z * travel / count;
      const y = actor.standAt?.(x, z);
      if (y == null || !Number.isFinite(y)) { push.speed = 0; break; }
      p.set(x, y, z);
    }
    if (push.speed > 0) return;
    entry.push = null;
    if (entry.hit) entry.hit.moved = +distance(entry.hit.from, p).toFixed(2);
  }

  function passives(run, player, dt, enemies) {
    const near = enemies.filter(({ actor, kind }) => !actor.defeated && distance(actor.position, player) < 4.8
      && Math.abs(actor.position.y - player.y - hoverOf(kind)) < 0.9);
    if (run.build === "tongue" && madeContact) {
      const fly = near.find(({ kind, actor }) => flying(kind) && distance(actor.position, player) > 1);
      if (fly) fly.actor.pullToward(player);
    }
    if (run.build === "slam" && player.landing?.age === 0 && player.landing.impact > 4.8 && !player.swimming) {
      for (const { actor, kind } of near) if (distance(actor.position, player) <= 1.95
          && clearAttack(actor.position, player, flying(kind) ? 0 : 0.84)) {
        if (actor.harm(1) === "armoured") continue;
        actor.pullToward?.({ x: 2 * actor.position.x - player.x, z: 2 * actor.position.z - player.z, y: player.y });
      }
      feedback("contact", 0.6);
    }
    nutCooldown = Math.max(0, nutCooldown - dt);
    if (run.build === "nut" && nutCooldown === 0 && player.speed > 1.6 && !player.swimming) {
      const foe = near.find(({ actor }) => distance(actor.position, player) <= 2 && clearAttack(actor.position, player, 0.48));
      if (foe?.actor.harm(1)) { nutCooldown = 1.8; feedback("contact", 0.36); }
    }
  }

  function traps(run, dt, enemies) {
    for (const pad of run.pads) {
      if (pad.kind !== "trap" || !pad.hp) continue;
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (pad.cooldown) continue;
      const near = enemies.find(({ actor }) => !actor.defeated && distance(pad, actor.position) < 2.55);
      if (near?.actor.harm(run.support.flytrap >= 2 ? 3 : 2)) {
        pad.cooldown = 1.22 - run.support.flytrap * 0.17;
        feedback("contact", 0.55);
      }
    }
  }

  // Nobody stands inside Klyop or another foe: the crowd eases apart, each only where it could walk or fly.
  function space(enemies, player, dt) {
    // A dash along its lane passes through (the aim before it does not).
    const crowd = enemies.filter(({ actor, group, emerge }) => !actor.defeated && group.visible && !emerging(emerge)
      && !(actor.charging && actor.telegraph == null));
    const bodies = crowd.map(({ actor, kind, freeze, lock }) => {
      const { x, y, z } = actor.position;
      return { x, z, y: feetOf(y, kind), body: SPACE.body[kind],
        gap: SPACE[kind] ?? SPACE.foe, goal: lock?.structure ? lock : player,
        busy: freeze > 0 || Boolean(actor.attacking || actor.charging),
        // A raider swinging at the hut or a wall keeps its aim: the others go round it.
        still: freeze > 0 || Boolean(lock?.structure && actor.attacking) };
    });
    giveWay(bodies, player.swimming ? null : player, dt).forEach((to, i) => {
      if (!to) return;
      const { actor } = crowd[i], p = actor.position;
      // At an edge or a wall it slides along instead.
      for (const [x, z] of [[to.x, to.z], [to.x, p.z], [p.x, to.z]]) {
        const y = actor.standAt?.(x, z);
        if (y == null || !Number.isFinite(y)) continue;
        p.set(x, y, z);
        break;
      }
    });
  }

  // Klyop's feet and hands are free. A swing also waits out the hurt window, the tap for it is kept meanwhile.
  function steady(player) {
    return Boolean(health && player.grounded && !player.swimming && !player.traversal
      && !player.mantle && !player.shoreClimb && !player.landing?.mode && !player.dodge);
  }

  function canSwing(player) {
    return !hurt && steady(player);
  }

  return {
    prepare, clear, resetHealth, hitPlayer, focusTargets, canSwing, steady, nearFoe, aim,
    // The held target ({ x, y, z } of its body centre, actorId, kind) or null; for the camera (main.mjs).
    get focus() { return heldTarget(); },
    // Blows that got through so far and where the last one came from (null: not from a foe); for the screen edge.
    get hits() { return hits; },
    get hurtFrom() { return hurtFrom; },
    // Night raiders about to strike, for the phone's edge arrows.
    threats: () => living().filter(({ route, actor }) => route && actor.attacking)
      .map(({ actor }) => ({ x: actor.position.x, y: actor.position.y + 0.8, z: actor.position.z })),
    canFocus: player => focusId != null || Boolean(pickFocus(player)),
    maxHealth: HERO.health,
    get health() { return health; },
    // ?debug (window.__walkCombat): what the checks read - the last blow and every live foe's state.
    debug: {
      get lastHit() { return lastHit; },
      get impacts() { return impacts?.active ?? 0; },
      get evaded() { return evaded; },
      get perfect() { return perfects; },
      get fading() { return fading.length; },
      get focus() { return heldTarget(); },
      get foes() {
        return [...entries.values()].filter(({ actor }) => actor).map(({ actorId, kind, freeze, flash, push, actor,
          emerge, group, index, route }) => ({
          actorId, kind, freeze: +freeze.toFixed(3), flash: +flash.toFixed(2), pushed: Boolean(push),
          emerge: emerge == null ? null : +emerge.toFixed(2), lift: +group.position.y.toFixed(2), seen: group.visible,
          waypoint: index, left: route ? route.length - index : 0,
          attacking: actor.attacking, tell: actor.telegraph ?? null, defeated: actor.defeated,
          x: actor.position.x, y: actor.position.y, z: actor.position.z,
        }));
      },
      // The angry Fly placed last (spawnBoss), else the one at the dam path.
      get boss() {
        const entry = [...entries.values()].filter(item => item.kind === "boss" && item.actor).at(-1);
        return entry ? { actorId: entry.actorId, health: entry.actor.health, phase: entry.actor.phase,
          charging: entry.actor.charging, defeated: entry.actor.defeated, x: entry.actor.position.x, z: entry.actor.position.z } : null;
      },
      // ?debug&boss=1: put the angry Fly at (x, z) in the running day.
      spawnBoss(x, z) {
        if (!BOSS_DAY || !currentRun || currentRun.id !== runId) return false;
        queue.push({ run: currentRun, kind: "boss", point: { x, z } });
        pumpSpawns();
        return true;
      },
    },
    get hurt() { return hurt; },
    get lastContact() { return lastContact; },
    day(run, fly) {
      clear();
      runId = run.id;
      currentRun = run;
      const cache = day.stops.nearCache;
      queue.push({ run, kind: "fly", point: { x: cache.x - 0.92, z: cache.z + 1.19 }, hits: FOES.fly.cacheHits },
        { run, kind: BOSS_DAY ? "boss" : "fly", point: fly });
      pumpSpawns();
    },
    wave(run, index) {
      if (run.id !== runId) return;
      const wave = RAID_WAVES[index];
      if (!wave) return;
      if (index === 0) {
        dismiss();
        void loadNight().catch(() => {});
      }
      const taken = {}, flock = { left: 0 };
      for (const { kind, approach } of wave.entrants) {
        // Midges string out along the middle of the path: a side place would run them into the posts.
        const midge = kind === "midge", n = midge ? flock.left++ : taken[approach] = (taken[approach] ?? -1) + 1;
        // Beside the first, not inside it; a point that would leave the boards or the path stays where it was.
        const path = midge || n === 0 ? approaches[approach] : offsetRoute(approaches[approach], FLANK.side * (n % 2 ? 1 : -1),
          (moved, point) => Math.abs(floorAt(moved.x, moved.z) - floorAt(point.x, point.z)) < 0.2);
        queue.push({ run, kind, approach, path, point: path[0], delay: n * FLANK.delay,
          flock: midge ? flock : null });
      }
      pumpSpawns();
    },
    step(run, player, intent, dt) {
      hurt = Math.max(0, hurt - dt);
      sinceHit += dt;
      player.hurt = hurt > 0 ? Math.min(0.29, HERO.hurt - hurt) : null;
      // Hitstop holds Klyop's strike pose: the combo clock waits, the rest of the world does not.
      const held = player.hitstop > 0;
      player.hitstop = Math.max(0, (player.hitstop ?? 0) - dt);
      impacts?.update(dt);
      ripples?.update(dt);
      fade(dt);
      const rolled = player.dodge && player.dodge.age <= dt + 1e-6;
      if (rolled) feedback("roll");
      if (run && run.id !== runId) return;
      madeContact = false;
      const enemies = [...entries.values()].filter(({ actor }) => actor);
      if (rolled && enemies.some(entry => threatens(entry, player))) perfect(player);
      // Raiders still coming up can be neither struck nor trapped.
      const open = enemies.filter(entry => !emerging(entry.emerge));
      const attack = bufferAttack(buffer, intent.attack, hurt);
      const ready = canSwing(player) && !intent.jump;
      const stages = character.attack?.stages ?? [];
      const armed = nearFoe(player);
      if (ready && armed && player.swing == null && attack && stages[0]) {
        const held = heldTarget();
        const meets = (heading, target) => wrenchReaches(stages[0], { ...player, heading }, target.volume);
        // A stick that is pushed stays the player's aim.
        if (!held && !intent.x && !intent.z) {
          player.heading = closeSwingHeading(player, pickFocus(player, CLOSE_AIM),
            heading => focusTargets().some(target => meets(heading, target)));
        }
        const focus = held ?? focusTargets().sort((a, b) => distance(a, player) - distance(b, player))[0];
        player.heading = firstSwingHeading(player, focus, heading => meets(heading, focus));
      }
      const event = advanceCombo(player, stages, attack, ready, ready, held ? 0 : dt);
      if (event?.started) {
        hitActors.clear();
        feedback("swing", 1 + (player.swingIndex ?? 0) * 0.2);
        // A blow pushed Klyop back out of reach: the next first swing steps in as the second one does.
        const back = player.swingIndex || (sinceHit < REGAIN ? 1 : 0);
        player.lunge = back ? stepIn(player, COMBO[back]) : 0;
      }
      if (event?.contact) {
        const stage = stages[player.swingIndex ?? 0];
        madeContact = strike(run, player, stage, open);
        const nearest = focusTargets().sort((a, b) => distance(a, player) - distance(b, player))[0];
        lastContact = { stage: stage?.state, path: Boolean(stage?.tip), hit: madeContact,
          gap: nearest ? +distance(nearest, player).toFixed(2) : null, kind: nearest?.kind ?? null,
          hitstop: madeContact ? player.hitstop : 0 };
        if (madeContact) feedback("contact", 1 + (player.swingIndex ?? 0) * 0.25);
      }
      focusRing?.place(heldTarget(), dt);
      if (!run) return;
      const target = { ...player, yaw: player.heading };
      if (run.phase === "night") traps(run, dt, open);
      if (run.build) passives(run, player, dt, open);
      for (const entry of enemies) {
        const { actor, route, actorId, kind } = entry;
        entry.group.visible = Boolean(route) || distance(actor.position, player) < 23;
        const acts = entry.emerge == null || rise(entry, player, dt);
        if (entry.ring) {
          const { x, z } = actor.position;
          entry.ring.visible = entry.group.visible && !actor.defeated;
          entry.ring.position.set(x, Math.max(WATER, floorAt(x, z)) + 0.025, z);
        }
        if (!entry.group.visible || !acts) continue;
        entry.flash = Math.max(0, entry.flash - dt / FLASH_TIME);
        if (entry.freeze > 0) {
          entry.freeze -= dt;
          entry.tint?.set(entry.flash);
          continue;
        }
        if (entry.push) shove(entry, dt);
        let to = target, waypoint;
        if (route && !actor.defeated) {
          const order = march(run, entry, target);
          if (order.target) { to = order.target; waypoint = order.waypoint; }
          else to = order;
        }
        const slowed = route && distance(actor.position, approaches.deck.at(-1)) < 9 ? 1 - run.support.radio * 0.075 : 1;
        actor.update(dt * slowed, to, waypoint);
        // A strike winding up: the body warms with the windup, and a soft note sounds when Klyop is close.
        const tell = actor.telegraph ?? null;
        if (tell != null && entry.tell == null && distance(actor.position, player) < 3.2) feedback("tell");
        entry.tell = tell;
        entry.tint?.set(entry.flash, tell ?? 0, actor.phase === 2 ? 1 : 0);
        if (actor.phase === 2 && !entry.raged) { entry.raged = true; feedback("rage"); }
        if (actor.defeated && !entry.counted) {
          entry.counted = true;
          // Three midges pay as the one raider they replace: when the last of them falls.
          if (!entry.flock || --entry.flock.left === 0) {
            run.kills++;
            onKill({ runId: entry.runId, actorId, kind });
          }
        }
        if (actor.gone) { entries.delete(actorId); remove(entry); }
      }
      space(enemies, player, dt);
      pumpSpawns();
    },
  };
}
