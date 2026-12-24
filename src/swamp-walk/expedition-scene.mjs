// The game day of «Первый причал» in the scene (candidate C, expedition-scene.mjs), on our HUD and controls:
// sortie board at the lantern -> near cache -> bag (I) -> stock -> amber at the radio hut -> defenses at dusk ->
// four night waves -> dawn and the reward. Every result is written into the clicker's save under its Web Lock
// (src/swamp/expedition-3d-save.mjs); a failed write keeps the day waiting on «Повторить сохранение».
// The kit (board post, cache, stock crate, barricade, trap, amber) loads when the board is first used.
// Between sorties Klyop can fish from the fishing pier; a bite comes in 6–15 s, and a fish hooked within the moment
// is counted in the same save (fishing.mjs, through the day's writer).
// An unfinished sortie is kept in the save: after a reload the board offers to take it up from the start of its phase.
// Economy of 13.11 (docs/design/economy.md): the board says what the hut still lacks and what the house gives the
// trip (bag, wrench, lantern); walls go to the clicker's save ("defense") and stand between days; after unloading at
// dusk the board offers «Домой до темноты».
import * as T from "./vendor/three.mjs";
import { gearOf } from "../swamp/engine.mjs";
import { nextHomeNeed, openExpeditionWriter, readSortie } from "../swamp/expedition-3d-save.mjs";
import { loadSave } from "../swamp/save.mjs";
import { THRESHOLD } from "../swamp/threshold.mjs";
import {
  active, advanceExpedition, BAG_SIZE, BUILDS, canGoHome, canSpend, COST, defenseList, dropMaterials, fail,
  fordAllowsMovement, gather, goHome, holdAmber, load, MOST_WALLS, PADS, restoreSortie, sortieSnapshot, spend,
  startDay, timeLeft, unload, validSortie, walls,
} from "./expedition.mjs";
import { createExpeditionCombat, distance } from "./expedition-combat.mjs";
import { barricadeYaw, kitSolids, kitSpots, standingBarricades } from "./expedition-solids.mjs";
import { createPorchPot, PORCH_POT } from "./porch-pot.mjs";
import { BUILD_CALM, DEFEAT, defeatStage, DODGE, incomingSide, SHOVE, shoveYaw, sortiePaused } from "./combat-tuning.mjs";
import { setSoundEnabled, soundEnabled } from "./feedback.mjs";
import { createPerfectDodge } from "./perfect-dodge.mjs";
import { WAVES as RAID_WAVES } from "./p01-waves.mjs";
import { createBagSlots, createSupplyVisuals } from "./expedition-art.mjs";
import { createFishing } from "./fishing.mjs";
import { createFishingArt } from "./fishing-art.mjs";
import { FOREST_ACTION_TEXT } from "./forest-curios.mjs";
import { SWIM_FLOOR, WATER } from "./land.mjs";
import { DODGE_BUFFER } from "./motion.mjs";
import { createSortieHud, edgeArrow, hitSide, pickWalkAction } from "./walk-hud.mjs";

const KIT = "/swamp-walk/mvp/expedition-kit.glb";
// Klyop stands still: a paused or lost sortie takes no input.
const STILL = Object.freeze({
  x: 0, z: 0, sprint: false, jumpHeld: false, jump: false, interact: false, attack: false, dodge: false,
  inventory: false, focus: false,
});
// Set by the first sortie; until then the arrow leads to the board in the free walk too.
const SORTIED = "vibeswamp-walk:sortied";
const WAVE_LINES = { shore: "waveShore", deck: "waveDeck", both: "waveBoth" };
const clock = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// The marker over the next place to go: a downward chevron in the lamp's colour with a dark edge.
function makeChevron(ink = "#ffc675") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  g.lineCap = g.lineJoin = "round";
  for (const [color, width] of [["rgba(30,22,10,.8)", 17], [ink, 9]]) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(13, 21);
    g.lineTo(32, 43);
    g.lineTo(51, 21);
    g.stroke();
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.name = "Goal marker";
  sprite.scale.set(0.46, 0.46, 1);
  return sprite;
}

// The lantern from the clicker: a warm glow at Klyop's side in the dusk and at night, seen from across the water.
function makeLanternGlow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgba(255,226,170,1)");
  fade.addColorStop(0.22, "rgba(255,190,104,.55)");
  fade.addColorStop(1, "rgba(255,160,70,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const sprite = (size, attenuate) => {
    const item = new T.Sprite(new T.SpriteMaterial({
      map, color: 0xffd08a, transparent: true, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: attenuate,
    }));
    item.scale.set(size, size, 1);
    item.renderOrder = 3;
    return item;
  };
  const glow = new T.Group();
  glow.name = "Lantern glow";
  // a halo around the lantern near by, and a spark that keeps its size on screen, so it reads from far away
  glow.add(sprite(1.15, true), sprite(0.028, false));
  glow.visible = false;
  return glow;
}

// The old sortie's trophy (a salvage crate by the door) stays for players who already carried it home.
function makeSalvage() {
  const crate = new T.Group();
  crate.name = "RecoveredSalvage";
  const plank = new T.MeshStandardMaterial({ color: 0x684c2d, roughness: 0.88 });
  const trim = new T.MeshStandardMaterial({ color: 0xa38449, roughness: 0.70 });
  const latch = new T.MeshStandardMaterial({ color: 0xb8bc78, emissive: 0x5c6231, emissiveIntensity: 0.28 });
  function part(material, x, y, z, width, height, depth) {
    const mesh = new T.Mesh(new T.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    crate.add(mesh);
  }
  part(plank, 0, 0.12, 0, 0.39, 0.24, 0.27);
  part(trim, 0, 0.25, 0, 0.41, 0.055, 0.29);
  for (const x of [-0.14, 0.14]) part(trim, x, 0.11, 0.14, 0.035, 0.23, 0.024);
  part(latch, 0, 0.20, 0.149, 0.074, 0.059, 0.033);
  return crate;
}

export function addExpedition({
  scene, layout, floorAt, day, character, clearAttack, cabin, saved, shelter, storage, text, ui, feedback, curios,
  tuneRadio, returnHome, refreshNeeded, refreshShelter, canReach, homeDoor = THRESHOLD.center, handheld = false,
  fishingSite, mapSpot, wake = () => {},
}) {
  const copy = text.expedition;
  const worldCopy = text.sortie;
  const { store: storePoint, bench: benchPoint, ford: fordPoint, amber: amberPoint, nearCache, resinCache } = day.stops;
  const [fordX, fordZ] = day.fordCrossing.entry;
  const fordEntry = { x: fordX, z: fordZ };
  const forestCopy = FOREST_ACTION_TEXT[document.documentElement.lang] ?? FOREST_ACTION_TEXT.en;
  const writer = openExpeditionWriter(storage, navigator.locks, text.economyData);
  const group = new T.Group();
  group.name = "First Landing expedition sites";
  scene.add(group);
  const porchPot = createPorchPot({ floorAt, writer, storage, data: text.economyData, words: text.porchPot, copy,
    lang: document.documentElement.lang, feedback });
  if (porchPot) group.add(porchPot.model);
  // A ripe pot says so from over Klyop's head: walking up to it, he stands between it and the camera.
  const ripeMark = porchPot && makeChevron("#efe7a6");
  if (ripeMark) {
    ripeMark.name = "Ripe pot marker";
    ripeMark.scale.set(0.32, 0.32, 1);
    ripeMark.visible = false;
    group.add(ripeMark);
  }
  let run, pendingWrite, notice = "", loading = false, armedAmber = false, served = false, lastKey = "";
  let shownBuild = false, dash = [], serial = 0, nextOperation = 0;
  let lastDash = -1, inFight = false, perfectDodge = null;
  let slotsFor = 0;
  const jumpLabel = ui.jump.textContent;
  // A day left unfinished (the page was closed or reloaded, or its foes did not load), as the save keeps it.
  const peek = () => {
    const saved = readSortie(storage, text.economyData);
    return saved && validSortie(saved) ? saved : null;
  };
  let unfinished = peek();
  // The day as it stands goes into the save. A write that fails here is not a failed day: the next one carries it.
  const keep = () => { if (active(run)) writer.checkpoint(run.id, sortieSnapshot(run)); };
  const focusButton = ui.focus ?? document.getElementById("swalk-focus");
  const dodgeLabel = ui.dodge.textContent;
  // A press with no roll left lights the button's edge once, so the tap is seen to have landed.
  let blink;
  const blinkEmpty = () => {
    ui.dodge.dataset.empty = "";
    clearTimeout(blink);
    blink = setTimeout(() => { delete ui.dodge.dataset.empty; }, 220);
  };

  const stamp = (point, tint, radius = 0.52) => {
    const mesh = new T.Mesh(new T.RingGeometry(radius - 0.025, radius, 24), new T.MeshBasicMaterial({
      color: tint, side: T.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false,
    }));
    mesh.position.set(point.x, floorAt(point.x, point.z) + 0.014, point.z);
    mesh.rotation.x = -Math.PI / 2;
    group.add(mesh);
    return mesh;
  };
  const board = stamp(storePoint, 0xffc675);
  const fordMark = stamp(fordPoint, 0x85ddd5, 0.65);
  const fordEntryMark = stamp(fordEntry, 0x85ddd5, 0.55);
  const amberMark = stamp(amberPoint, 0xffc76d, 0.9);
  const benchMark = stamp(benchPoint, 0xeec481);
  const padMarks = PADS.map(point => stamp(point, 0xeec481, 0.63));
  // In the order of dayCaches(): the bank, the resin stump, beyond the ford, the dam (with the workshop).
  const cacheMarks = [nearCache, resinCache, day.stops.fordCache, day.stops.damCache].map(point => stamp(point, 0xffcf7b));
  const lantern = makeLanternGlow();
  group.add(lantern);
  const fishingMark = fishingSite && stamp(fishingSite.action, 0x8cdbd3, .36);
  // A chevron floats over the next place to go; it hides when Klyop is there.
  const marker = makeChevron();
  group.add(marker);
  const salvage = makeSalvage();
  const home = cabin.spawn;
  salvage.position.set(home.x - 0.72, floorAt(home.x, home.z) + (cabin.tea ? 0.77 : 0), home.z - 1.12);
  salvage.rotation.y = -0.18;
  salvage.visible = Boolean(saved.trophy);
  group.add(salvage);

  const combat = createExpeditionCombat({
    scene, floorAt, day, character, canReach, clearAttack, feedback,
    onKill({ runId }) {
      // A dusk taken up again has the day's flies back: they were counted (or let be) in the day, not twice.
      if (run?.id === runId && run.replayFoes && run.phase === "dusk") run.kills--;
      if (run?.id !== runId || run.phase !== "day" || run.build || shownBuild) return;
      shownBuild = true;
      // offered once nothing is left to fight nearby, see step()
      buildDue = { calm: 0 };
    },
    // The roll came just in time: its charge returns, the moment slows and a ring lights up.
    onPerfect(player) {
      if (dash[lastDash] !== undefined) dash[lastDash] = 0;
      perfectDodge.start(player.x, player.y, player.z);
      feedback("perfect");
    },
  });

  // ---- The sortie's signs on the screen and the states that need them.
  const world = ui.panel.closest(".swalk");
  const hud = createSortieHud(world, ui.panel, ui.health);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  perfectDodge = createPerfectDodge({ T, scene: group, still });
  const coarse = matchMedia("(pointer: coarse)");
  // Fishing from the pier: the line's state (fishing.mjs) and its rod, float and splash (fishing-art.mjs).
  const angler = fishingSite && createFishing({ copy, shelter, site: fishingSite, feedback, wake,
    record: line => writer.record(line),
    available: () => Boolean(storage && navigator.locks && typeof crypto.randomUUID === "function") });
  const fishingArt = angler && createFishingArt(T, { group, character, site: fishingSite, water: WATER,
    panel: ui.panel, label: copy.fishCount, still });
  // The camera that draws the screen, taken from a mesh with nothing to show: the arrows and the side of a blow need
  // it. The water's mirror pass draws into a target and is skipped.
  let camera = null;
  const eye = new T.Mesh(new T.PlaneGeometry(0.01, 0.01),
    new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  eye.frustumCulled = false;
  eye.onBeforeRender = (renderer, _, current) => { if (renderer.getRenderTarget() === null) camera = current; };
  group.add(eye);
  const view = new T.Vector3();
  // The raiders go for the hut from the ends of both ways in.
  const ends = Object.values(day.approaches).map(list => list.at(-1));
  const hutPoint = { x: (ends[0][0] + ends[1][0]) / 2, z: (ends[0][1] + ends[1][1]) / 2 };
  let downed = null, buildDue = null, seenHits = 0, kitAsked = false, sortied = Boolean(saved.trophy);
  let shove = null, shovedHits = 0;
  try { sortied ||= Boolean(storage?.getItem(SORTIED)); } catch {}

  const paused = () => sortiePaused({
    running: active(run), map: world.hasAttribute("data-map-open"), look: world.hasAttribute("data-look-open"),
    // Any open window holds the input (the neighbour room has its own), so the sortie waits with it.
    dialog: ui.dialog.open || Boolean(world.querySelector("dialog[open]")),
  });

  // The step back after a blow: main.mjs moves Klyop by this intent, so solids and water rules stay where they are.
  function stepBack(intent, p, dt) {
    if (combat.hits !== shovedHits) {
      shovedHits = combat.hits;
      const yaw = still.matches ? null : shoveYaw(p, combat.hurtFrom, floorAt, WATER);
      shove = yaw === null ? null : { yaw, left: SHOVE.time };
      if (shove) {
        p.moveYaw = yaw;
        p.speed = SHOVE.speed;
      }
    }
    if (!shove) return intent;
    // A roll or a jump takes over at once.
    if (intent.dodge || intent.jump) {
      shove = null;
      return intent;
    }
    shove.left -= dt;
    if (shove.left <= 0) {
      shove = null;
      p.speed = 0;
      return intent;
    }
    return { ...intent, x: Math.sin(shove.yaw), z: Math.cos(shove.yaw), strafeYaw: p.heading, sprint: false };
  }

  // The arrows at the screen's edge: the goal, the hut at dusk and at night, raiders attacking out of sight.
  function edgeSigns(p, phase) {
    if (!camera || downed || ui.dialog.open
      || world.hasAttribute("data-map-open") || world.hasAttribute("data-look-open")) return [];
    const { width, height } = hud.size;
    const tanY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    const tan = { x: tanY * camera.aspect, y: tanY };
    const box = { width, height, top: Math.min(96, height * 0.24),
      bottom: Math.min(coarse.matches ? 190 : 72, height * 0.4), side: 26,
      // on a phone held sideways the thumbs' column reaches high up the right edge
      rightSide: coarse.matches && width > height && height < 500 ? 176 : 26 };
    const items = [];
    const sign = (kind, x, y, z, label) => {
      const at = edgeArrow(view.set(x, y, z).applyMatrix4(camera.matrixWorldInverse), tan, box);
      if (at) items.push({ kind, label, ...at });
    };
    const night = phase === "night";
    const wanted = phase === "free" ? !sortied || Boolean(unfinished)
      : night ? Boolean(load(run.bag)) && !run.discarded
        : phase === "day" || phase === "dusk" || (phase === "dawn" && Boolean(load(run.bag) || run.bag.amber));
    if (wanted) {
      const goal = target(), away = distance(p, goal);
      if (away > 1.3) sign("goal", goal.x, floorAt(goal.x, goal.z) + 1.2, goal.z, `${Math.round(away)} ${copy.meters}`);
    }
    if (run && (night || phase === "dusk")) sign("hut", hutPoint.x, floorAt(hutPoint.x, hutPoint.z) + 1.3, hutPoint.z, copy.base);
    if (night) for (const threat of combat.threats()) sign("threat", threat.x, threat.y, threat.z);
    return items;
  }

  // The defeat's result: why, what was in the bag, how many were driven off.
  function result(reason, bag, kills) {
    const lost = [[copy.wood, bag.wood], [copy.resin, bag.resin], [copy.amberWord, bag.amber ? 1 : 0]]
      .filter(([, count]) => count > 0).map(([word, count]) => `${word} ${count}`).join(", ");
    dialog(copy.lostTitle, [copy[reason], lost ? copy.lostBag.replace("{list}", lost) : copy.lostNothing,
      copy.lostKills.replace("{n}", kills)].join("\n"), [
      option(copy.again, begin, Boolean(pendingWrite)),
      option(copy.toClicker, () => leave(returnHome)),
    ]);
  }

  // Klyop is down: the hurt pose holds while the foes move on, the screen goes black, then the sortie ends under it
  // and the result opens. The false tells main.mjs to put Klyop back while nothing is seen.
  function fall(p, dt) {
    downed.age += dt;
    combat.step(run, p, { ...STILL }, dt);
    p.hurt = Math.min(DEFEAT.hurtAge, downed.age);
    p.swing = null;
    if (defeatStage(downed.age) !== "done") return true;
    const { reason, bag, kills } = downed;
    end(reason);
    result(reason, bag, kills);
    return false;
  }

  function pauseMenu() {
    if (ui.dialog.open) return;
    const sound = document.createElement("button");
    sound.type = "button";
    const paint = () => {
      sound.textContent = soundEnabled() ? copy.soundOn : copy.soundOff;
      sound.setAttribute("aria-pressed", String(soundEnabled()));
    };
    sound.addEventListener("click", () => {
      setSoundEnabled(!soundEnabled());
      paint();
      feedback("knock");
    });
    paint();
    dialog(copy.pauseTitle, "", [option(copy.resume, () => {}), sound, option(copy.toClicker, () => leave(returnHome))],
      undefined, null);
  }
  world.addEventListener("walk:pause", pauseMenu);

  // A dimmed roll or focus button keeps its place and does nothing; the wrench still takes a tap, to keep it for the
  // end of a blow.
  for (const type of ["pointerdown", "click"]) ui.dodge.parentElement.addEventListener(type, event => {
    const button = event.target.closest?.('[aria-disabled="true"]');
    if (!button || (button !== ui.dodge && button !== focusButton)) return;
    event.stopPropagation();
    event.preventDefault();
  }, true);

  // The kit: models for the board, caches, stock crate, stump, amber and the two defenses.
  let kit = null, kitLoad = null, storeModel, amberModel, cacheModels = [], paintSupplies = () => {}, shelfAmber;
  const spots = kitSpots(day.stops), cratePoint = spots.crate;
  const propSolids = kitSolids(spots, floorAt);
  function installMesh(name, point, rotation = 0) {
    const model = kit?.getObjectByName(name)?.clone(true);
    if (!model) return null;
    model.position.set(point.x, point.y ?? floorAt(point.x, point.z), point.z);
    model.rotation.y = rotation;
    group.add(model);
    return model;
  }
  function ensureKit() {
    kitLoad ??= new T.GLTFLoader().loadAsync(KIT).then(({ scene: pack }) => {
      kit = pack;
      storeModel = installMesh("SignalPost", spots.post, spots.post.yaw);
      const stockCrate = installMesh("StockCrate", cratePoint, cratePoint.yaw);
      installMesh("ForgeStump", spots.stump, spots.stump.yaw);
      amberModel = installMesh("Amber", { ...amberPoint, y: floorAt(amberPoint.x, amberPoint.z) + 0.26 });
      // Delivered amber rests on the stock crate's rim, a little smaller than the one at the radio hut.
      shelfAmber = installMesh("Amber", { x: cratePoint.x, z: cratePoint.z, y: floorAt(cratePoint.x, cratePoint.z) + 0.25 });
      shelfAmber?.scale.setScalar(0.7);
      cacheModels = cacheMarks.map(({ position }) => installMesh("Cache", position, 0.32));
      const padModels = PADS.map(point => ({
        wall: installMesh("Barricade", point, barricadeYaw(point)),
        trap: installMesh("DefenseTrap", point, 0.46),
      }));
      paintSupplies = createSupplyVisuals(stockCrate, padModels);
      lastKey = "";
    }).catch(error => {
      kitLoad = null;
      console.warn("First Landing kit:", error);
    });
    return kitLoad;
  }
  // What of the sortie stops Klyop: nothing until the models are there to be seen. The same arrays until a wall goes
  // up or falls (main.mjs joins them to the world's solids).
  let raisedKey = "", raised = [], standing = [];
  function refreshSolids() {
    const up = run && run.phase !== "lost" ? run.pads.map(pad => Number(pad.kind === "wall" && pad.hp > 0)).join("") : "";
    const key = kit ? `kit ${up}` : "";
    if (key === raisedKey) return;
    raisedKey = key;
    raised = kit ? standingBarricades(run, floorAt) : [];
    standing = kit ? [...propSolids, ...raised] : [];
  }
  // The bag's slots follow its size (8, 10 or 12 with the clicker's baskets); drawn again when the size changes.
  let paintBag = () => {};
  function bagSlots(size) {
    if (!ui.supply || size === slotsFor) return;
    ui.supply.querySelector(".walk-supply-art")?.remove();
    paintBag = createBagSlots(ui.supply, size);
    slotsFor = size;
  }
  bagSlots(BAG_SIZE);
  // Back to the scene after a choice, so the tapped button does not keep a focus ring.
  ui.dialog.addEventListener("close", () => document.getElementById("swalk-view")?.focus({ preventScroll: true }));

  function option(label, act, disabled = false, detail = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.disabled = disabled;
    if (detail) {
      const description = document.createElement("small");
      description.textContent = detail;
      button.append(description);
    }
    button.addEventListener("click", () => {
      ui.dialog.close();
      act();
    });
    return button;
  }

  function dialog(title, body, options, bag, close = copy.cancel) {
    ui.dialogTitle.textContent = title;
    ui.dialogBody.textContent = body;
    if (ui.supply) {
      ui.supply.hidden = !bag;
      if (bag) {
        bagSlots(run?.bagSize ?? BAG_SIZE);
        paintBag(bag);
      }
    }
    ui.options.replaceChildren(...options, ...(close ? [option(close, () => {})] : []));
    if (!ui.dialog.open) ui.dialog.showModal();
  }

  function showBuild() {
    dialog(copy.build, "", BUILDS.map(kind =>
      option(copy.builds[kind][0], () => { if (active(run)) { run.build = kind; keep(); } }, false, copy.builds[kind][1])));
  }

  // What both ways into a day need before the save is touched; 0 when it cannot go on.
  async function prepare() {
    if (loading || pendingWrite || active(run)) return 0;
    if (refreshNeeded()) { refreshShelter(); return 0; }
    if (!character.attack) { notice = copy.assetLost; return 0; }
    loading = true;
    notice = copy.preparing;
    const token = ++serial;
    ensureKit();
    try {
      await combat.prepare();
    } catch (error) {
      if (token !== serial) return 0;
      console.error("First Landing opponents:", error);
      notice = copy.assetLost;
      loading = false;
      return 0;
    }
    return token === serial ? token : 0;
  }

  function enter(next) {
    run = next;
    shelter.stock = run.stock;
    angler?.reset();
    pendingWrite = null;
    notice = "";
    armedAmber = shownBuild = served = false;
    downed = buildDue = shove = null;
    unfinished = null;
    sortied = true;
    try { storage?.setItem(SORTIED, "1"); } catch {}
    dash = Array.from({ length: run.extraDash ? 2 : 1 }, () => 0);
    combat.resetHealth();
    combat.day(run, layout.fly);
    keep();
    feedback("beacon");
  }

  // A day left unfinished (by this page before a reload, or by another tab since) is asked about, never written over.
  function offerUnfinished() {
    unfinished = peek();
    if (!unfinished) return false;
    dialog(copy.start, worldCopy.unfinished.replace("{phase}", copy.phases[unfinished.phase].toLowerCase()), [
      option(worldCopy.resumeSortie, resume, loading),
      option(worldCopy.dropSortie, dropSortie, loading),
    ]);
    return true;
  }

  async function begin() {
    if (!pendingWrite && !active(run) && offerUnfinished()) return;
    const token = await prepare();
    if (!token) return;
    try {
      const context = await writer.reserve();
      if (token !== serial) { writer.finish(); return; }
      if (!context) { notice = copy.busy; return; }
      // the dam cache opens once the hut's workshop step is built
      const workshop = (text.economyData?.stages ?? []).findIndex(stage => stage.id === "workshop");
      const next = startDay({ ...context, workshop: workshop >= 0 && context.stage > workshop }, day.stops);
      next.needs = context.needs;
      nextOperation = 0;
      enter(next);
    } catch {
      if (token !== serial) return;
      pendingWrite = begin;
      notice = copy.saveError;
    } finally {
      if (token === serial) loading = false;
    }
  }

  // Takes the unfinished day up again from the start of its phase. Nothing is reserved, paid or spent here: the same
  // receipt goes on, and the operation ids carry on from the ones it has used.
  async function resume() {
    if (!unfinished) return;
    const { id } = unfinished;
    const token = await prepare();
    if (!token) return;
    try {
      const saved = await writer.resume(id);
      if (token !== serial) { writer.finish(); return; }
      if (!saved) { notice = copy.busy; return; }
      const next = saved.stale ? null : restoreSortie(saved.sortie, saved.stock, day.stops);
      // gone in the meantime (finished or given up in another tab): the board starts over
      if (!next) { writer.finish(); unfinished = null; notice = ""; return; }
      next.replayFoes = next.phase === "dusk";
      nextOperation = saved.operations;
      enter(next);
    } catch {
      if (token !== serial) return;
      pendingWrite = resume;
      notice = copy.saveError;
    } finally {
      if (token === serial) loading = false;
    }
  }

  // Giving the unfinished day up: what was carried is lost, as when the page was closed; nothing is paid or broken.
  async function dropSortie() {
    if (loading || pendingWrite || active(run)) return;
    try {
      if (await writer.forget()) { unfinished = null; notice = ""; }
      else notice = copy.busy;
    } catch {
      notice = copy.saveError;
    }
  }

  // The foes of a wave did not load: not a defeat. Nothing is finished or paid and no wall breaks; the day waits on
  // the board and goes on from the start of its phase.
  function suspend() {
    keep();
    combat.clear();
    writer.finish();
    run = undefined;
    angler?.reset();
    armedAmber = false;
    downed = buildDue = shove = null;
    dash = [];
    notice = "";
    if (ui.dialog.open) ui.dialog.close();
    unfinished = peek();
    dialog(worldCopy.loadFailedTitle, worldCopy.loadFailed,
      unfinished ? [option(worldCopy.resumeSortie, resume)] : []);
  }

  function write(operation, done) {
    const attempt = () => {
      let value;
      try {
        value = operation();
      } catch {
        pendingWrite = attempt;
        notice = copy.saveError;
        return;
      }
      pendingWrite = null;
      notice = "";
      done?.(value);
    };
    attempt();
  }

  // The end of the day for the clicker. A won night and a trip home before dark first write the walls as they stand;
  // a night lost (only at night) breaks the last standing wall on the clicker's side. A day given up or lost before
  // the night goes as "skipped": no reward and no wall broken. The operation ids are taken once, so a retried write
  // repeats the same events and nothing is paid twice.
  function settle(lostAtNight = false) {
    const won = run.phase === "dawn", home = run.phase === "home";
    const runId = run.id, kills = run.kills, pads = defenseList(run);
    const defense = won || home ? ++nextOperation : 0;
    // A won night brings the bag home at once, so a page closed before the unloading loses nothing.
    const { wood, resin, amber } = run.bag;
    const result = won ? { won, kills, materials: { wood, resin }, amber }
      : { won: false, kills, ...(lostAtNight ? {} : { skipped: true }) };
    write(() => {
      if (defense) writer.settle(runId, "defense", { operationId: defense, pads });
      return writer.settle(runId, "finish", result);
    }, flies => {
      run.flies = flies;
      if (!won) writer.finish();
    });
  }

  // «Домой до темноты»: after unloading at dusk the day ends here, the night does not come.
  function homeBeforeDark() {
    if (pendingWrite || !goHome(run)) return;
    combat.clear();
    armedAmber = false;
    settle();
    feedback("win");
  }

  // What the board says before a day: what the hut's next step still lacks and what the house gives the trip.
  // Read from the save without taking it; the trip itself reads it again under the lock.
  function boardNotes() {
    const data = text.economyData;
    if (!storage || !data) return "";
    try {
      const state = loadSave(storage, data);
      const need = nextHomeNeed(state, data), gear = gearOf(state);
      const lack = need && [[copy.wood, need.wood], [copy.resin, need.resin], [copy.amberWord, need.amber]]
        .filter(([, n]) => n > 0).map(([word, n]) => `${word} ${n}`).join(", ");
      const kit = [
        gear.bag && copy.gearBag.replace("{n}", BAG_SIZE + 2 * gear.bag),
        gear.wrench && copy.gearWrench.replace("{n}", 20 * gear.wrench),
        gear.lantern && copy.gearLantern,
      ].filter(Boolean).join(", ");
      return [lack && copy.needs.replace("{list}", lack), kit && copy.gear.replace("{list}", kit)].filter(Boolean).join("\n");
    } catch {
      return "";
    }
  }

  // after a won night the save already has the bag (settle): the page only moves it to its own piles and shelf
  function bringIn() {
    const { amber } = run.bag;
    unload(run);
    if (amber) shelter.amber = true;
  }

  function deliver() {
    if (!run || !(load(run.bag) || run.bag.amber) || run.phase === "lost") return;
    const { amber, wood, resin } = run.bag;
    if (run.phase === "dawn") {
      if (run.flies === undefined) return;
      bringIn();
      feedback("win");
      return;
    }
    const runId = run.id, operationId = ++nextOperation;
    // the day with the bag already empty is written with the unloading, so a reload cannot unload it twice
    const after = { ...run, bag: { ...run.bag }, stock: { ...run.stock }, deliveredMaterials: { ...run.deliveredMaterials } };
    unload(after);
    write(() => writer.settle(runId, "deposit", { operationId, materials: { wood, resin }, amber },
      sortieSnapshot(after)), flies => {
      unload(run);
      if (flies) run.flies = (run.flies ?? 0) + flies;
      if (amber) shelter.amber = true;
      feedback("win");
    });
  }

  function end(reason) {
    const night = run.phase === "night";
    downed = buildDue = shove = null;
    if (reason) fail(run, reason);
    combat.clear();
    armedAmber = false;
    if (ui.dialog.open) ui.dialog.close();
    settle(Boolean(reason) && night);
  }

  function leave(reset) {
    if (loading) { serial++; loading = false; notice = ""; }
    const exit = () => {
      combat.clear();
      writer.finish();
      // leaving a won dawn without unloading
      if (run?.phase === "dawn" && run.flies !== undefined) bringIn();
      run = undefined;
      angler?.reset();
      pendingWrite = null;
      notice = "";
      dash = [];
      downed = buildDue = shove = null;
      reset?.();
    };
    if (!active(run)) {
      if (pendingWrite && run) {
        dialog(copy.saveError, "", [option(copy.retry, () => {
          retry();
          if (!pendingWrite) leave(reset);
        })]);
        return;
      }
      exit();
      return;
    }
    dialog(copy.leaveTitle, copy.leaveBody, [option(copy.leave, () => {
      end("leave");
      if (!pendingWrite) exit();
    })]);
  }

  function repairMenu(target, title, kinds) {
    dialog(title, copy.work, kinds.map(kind => {
      const cost = COST[kind];
      const label = `${copy[kind]} · ${copy.wood} ${cost.wood}${cost.resin ? `, ${copy.resin} ${cost.resin}` : ""}`;
      const full = kind === "wall" && walls(run) >= MOST_WALLS;
      return option(label, () => {
        if (pendingWrite || !canSpend(run, kind, target)) return;
        const runId = run.id, operationId = ++nextOperation;
        // A pad's change also goes to the clicker's list of walls, in the same write: the list is taken from a copy
        // with the change made, so a failed write leaves the day as it was.
        const index = run.pads.indexOf(target), pad = index >= 0 ? ++nextOperation : 0;
        write(() => {
          const trial = { ...run, stock: { ...run.stock }, base: { ...run.base }, pads: run.pads.map(item => ({ ...item })) };
          spend(trial, kind, pad ? trial.pads[index] : trial.base);
          const spent = writer.settle(runId, "spend", { operationId, materials: cost }, sortieSnapshot(trial));
          if (pad) writer.settle(runId, "defense", { operationId: pad, pads: defenseList(trial) });
          return spent;
        }, () => {
          spend(run, kind, target);
          feedback("knock");
        });
      }, !canSpend(run, kind, target), full ? copy.wallLimit : "");
    }));
  }

  function offer(point, radius, label, use) {
    return { point, radius, face: false, extraReach: handheld ? 0.22 : 0, action: { label, use } };
  }

  function actionAt(p, time) {
    // The desk leaves the 3D swamp on one press: from the porch it is offered only to a Klyop who faces the door, so
    // that walking past it to the pot never does.
    const candidates = [{ ...offer(homeDoor, 1.04, copy.desk, () => leave(returnHome)), face: p.x > homeDoor.x }];
    // Not in a night attack or with a foe at hand: the button would sit on top of the fight's buttons.
    if (mapSpot && run?.phase !== "night" && !inFight) candidates.push(offer(mapSpot.point, 0.72, mapSpot.label, mapSpot.open));
    const store = (label, use) => candidates.push(offer(storePoint, 1.05, label, use));
    const blocked = (a, b) => !clearAttack(a, b, 0.63);
    // Fishing is for any time no sortie is on, also after one has ended; a waiting write keeps its retry button.
    const bite = !active(run) && !(run && pendingWrite) && angler?.action(time);
    if (bite) return bite;
    if (pendingWrite) return { label: copy.retry, use: retry };
    if (!run || ["lost", "dawn", "home"].includes(run.phase)) {
      if (refreshNeeded()) store(copy.newProfile, refreshShelter);
      else if (run?.phase === "dawn" && (load(run.bag) || run.bag.amber)) store(copy.unload, deliver);
      else store(run ? copy.retryRun : copy.start, () => {
        ensureKit();
        if (offerUnfinished()) return;
        dialog(copy.start, [copy.task, boardNotes()].filter(Boolean).join("\n\n"), [
          option(copy.accept, begin, loading),
        ]);
      });
    } else if (load(run.bag) || run.bag.amber) store(copy.unload, deliver);
    else if (canGoHome(run)) store(copy.start, () => dialog(copy.start, copy.homeBody, [
      option(copy.goHome, homeBeforeDark, false, copy.goHomeDetail),
      ...(run.base.hp < run.base.maxHp ? [option(copy.repair, () => repairMenu(run.base, copy.base, ["repair"]))] : []),
    ]));

    if (run?.phase === "day") {
      for (const cache of run.caches) if (load(cache)) {
        candidates.push(offer(cache, 1.35, copy.take, () => { if (gather(run, cache)) { keep(); feedback("knock"); } }));
      }
      if (shownBuild && !run.build) store(copy.build, showBuild);
    }
    if (run && ["day", "dusk"].includes(run.phase) && !run.amberTaken) {
      candidates.push(offer(amberPoint, 1.35, holdLabel(), () => { armedAmber = true; }));
    }
    if (run && !["lost", "dawn"].includes(run.phase) && load(run.bag)) {
      const activeRun = run;
      const confirmFord = () => dialog(copy.dropTitle, copy.dropBody, [
        option(copy.drop, () => { if (run === activeRun && run.phase !== "lost") { dropMaterials(run); keep(); } }),
      ]);
      candidates.push(offer(fordEntry, 1.48, copy.drop, confirmFord));
      if (run.phase === "night") candidates.push(offer(fordPoint, 1.38, copy.drop, confirmFord));
    }
    if (run && ["dusk", "dawn"].includes(run.phase)) {
      if (run.phase === "dusk") candidates.push(offer(benchPoint, 0.83, copy.bench, () => repairMenu(null, copy.bench, ["forge"])));
      for (const pad of run.pads) {
        if (run.phase === "dawn" && !pad.kind) continue;
        candidates.push(offer(pad, 0.99, pad.kind ? copy.repair : copy.pad, () => repairMenu(pad, copy.pad,
          pad.kind ? ["repair"] : ["wall", "trap"])));
      }
    }
    // the pot competes by distance: standing at it gives its button, not the board's, which reaches as far
    const pot = porchPot?.action(run?.phase, time);
    if (pot) candidates.push(offer(PORCH_POT, PORCH_POT.radius, pot.label, pot.use));
    const first = pickWalkAction(p, candidates, floorAt, blocked);
    if (first) return first;
    const optional = [];
    if (!saved.radio) optional.push(offer(layout.radio, layout.radio.radius, worldCopy.radio, () => {
      saved.radio = saved.shortcut = true;
      tuneRadio();
      saved.save();
      feedback("radio");
    }));
    if (cabin.tea && !active(run) && (!served || combat.health < combat.maxHealth)) optional.push(offer(cabin.tea, 0.92, worldCopy.tea, () => {
      served = true;
      combat.resetHealth();
      feedback("tea");
    }));
    const pier = !active(run) && !loading && angler?.offer(p, time);
    if (pier) {
      const choice = offer(fishingSite.action, fishingSite.action.radius, pier.label, pier.use);
      choice.extraReach = 0;
      optional.push(choice);
    }
    const hollow = curios?.target(p, time);
    if (hollow) optional.push(offer(hollow, 1.08, forestCopy.knock, () => {
      if (curios.use(p, time)) feedback("knock");
    }));
    return pickWalkAction(p, optional, floorAt, blocked);
  }

  function retry() {
    const attempt = pendingWrite;
    pendingWrite = null;
    attempt?.();
  }

  const holdLabel = () => (run?.gear?.lantern ? copy.holdLantern : copy.hold);

  function objective(time) {
    if (notice) return notice;
    const fishingHint = angler?.hint(time);
    if (fishingHint) return fishingHint;
    // at dusk and at night the panel is for the wave: the pot has no say there
    if (run?.phase !== "dusk" && run?.phase !== "night" && porchPot?.hint(time)) return porchPot.hint(time);
    if (!run) return unfinished ? worldCopy.unfinishedHint : copy.free;
    if (run.phase === "lost") return copy[run.reason] ?? copy.leaveBody;
    if (run.phase === "home") return copy.homeDone;
    if (run.phase === "dawn") return copy.dawn;
    if (run.phase === "night") {
      if (load(run.bag) && !run.discarded) return copy.fordHint;
      return copy.night;
    }
    if (armedAmber) return `${holdLabel()} · ${Math.min(run.amberHold, Math.floor(run.amberProgress))}/${run.amberHold}`;
    if (run.bag.amber) return copy.amber;
    return run.phase === "day" ? copy.scavenge : copy.dusk;
  }

  const bagLabel = (title = true) => run && `${title ? `${copy.bag} ` : ""}${load(run.bag)}/${run.bagSize}: ${copy.wood} ${run.bag.wood}, ${copy.resin} ${run.bag.resin}${run.bag.amber ? " · ◆" : ""}`;
  // While the hut has its own bar, the stock line leaves it out.
  const stockLabel = (hut = true) => run && `${copy.stock}: ${copy.wood} ${run.stock.wood}, ${copy.resin} ${run.stock.resin}`
    + (hut ? ` · ${copy.base} ${run.base.hp}/${run.base.maxHp}` : "");

  function target() {
    if (!run || ["lost", "dawn", "home"].includes(run.phase)) return storePoint;
    if (run.phase === "night") return { ...storePoint, route: day.routes.lateDeck, waterRoute: day.routes.ford };
    if (run.bag.amber || run.phase === "dusk" || load(run.bag)) return storePoint;
    // the bank first, then whatever still has something and fits in the bag; the far caches lie on the way to the amber
    const cache = load(run.bag) < run.bagSize && run.caches.find(item => item.wood || item.resin);
    if (!cache) return { ...amberPoint, route: day.routes.amber };
    return { ...cache, route: cache === run.caches[0] || cache === run.caches[1] ? day.routes.near : day.routes.amber };
  }

  function draw(p, time, vault, bank, deckReady = false) {
    porchPot?.update();
    const action = actionAt(p, time);
    const phase = run?.phase ?? "free";
    const seconds = Math.ceil(timeLeft(run));
    // What Jump does here (the deck, the rail or a barricade, the bank): on a phone the button says it, with a keyboard
    // the line that names the key.
    const traversal = deckReady ? { line: worldCopy.deckReady, button: worldCopy.deckClimb }
      : vault ? { line: worldCopy.vaultReady, button: worldCopy.vaultClimb }
      : action ? null
      : bank ? { line: worldCopy.bankReady, button: worldCopy.bankClimb } : null;
    // Beside a wall its repair is offered too: the line names both, the action first with its own keys.
    const both = Boolean(vault && action && !deckReady);
    const label = both ? `${action.label} · ${traversal.line}` : traversal?.line || action?.label || "";
    const sortie = active(run);
    const hutShown = sortie && (phase === "dusk" || phase === "night");
    const bags = bagLabel(), stock = stockLabel(!hutShown);
    // after a won night what is still in the bag is home too: the save has it
    const banked = run?.phase === "dawn" && run.flies !== undefined;
    const broughtHome = kind => run.deliveredMaterials[kind] + (banked ? run.bag[kind] : 0);
    const carried = run && `${copy.recovered}: ${copy.wood} ${broughtHome("wood")}, ${copy.resin} ${broughtHome("resin")}`;
    const tally = run?.phase === "dawn" && run.flies !== undefined ? `${carried} · +${run.flies} ${copy.flies}`
      : run?.phase === "home" ? carried : "";
    const hint = objective(time);
    const injured = combat.hurt > 0;
    const readyDashes = dash.filter(n => n <= 0).length;
    const armed = combat.nearFoe(p) || p.swing != null;
    // A tap in the hurt window is kept for its end, so that window alone does not dim the button.
    const attackAvailable = Boolean(character.attack) && combat.steady(p);
    const dodgeAvailable = armed && !p.swimming && !p.traversal && !p.mantle && !p.shoreClimb;
    inFight = dodgeAvailable;
    const held = Boolean(combat.focus);
    const focusAvailable = held || (!p.swimming && combat.canFocus(p));

    const key = JSON.stringify([phase, seconds, hint, label, !!action, traversal?.button, combat.health, injured,
      bags, stock, tally, shelter.amber, readyDashes, attackAvailable, dodgeAvailable, p.dodgeCooldown > 0,
      focusAvailable, held, sortie, armed]);
    if (key !== lastKey) {
      lastKey = key;
      ui.panel.dataset.phase = phase;
      ui.panel.dataset.hit = String(injured);
      ui.phase.textContent = copy.phases[phase] + (active(run) ? ` · ${clock(seconds)}` : "");
      if (ui.objective.textContent !== hint) ui.objective.textContent = hint;
      hud.hearts(combat.health, combat.maxHealth, `${worldCopy.health} ${combat.health} / ${combat.maxHealth}`,
        active(run) || combat.health < combat.maxHealth);
      ui.bag.hidden = ui.stock.hidden = !run;
      ui.bag.textContent = bags ?? "";
      ui.stock.textContent = stock ?? "";
      ui.result.hidden = !(tally || shelter.amber);
      ui.result.textContent = [tally, shelter.amber ? copy.trophy : ""].filter(Boolean).join(" · ");
      ui.prompt.hidden = !label;
      ui.prompt.textContent = label;
      ui.prompt.toggleAttribute("data-vault", Boolean(traversal) && !both);
      ui.jump.textContent = traversal?.button || jumpLabel;
      // named for the deck climb, the first of these: walk-hud.css lights the button by it
      ui.jump.toggleAttribute("data-deck-climb", Boolean(traversal));
      ui.interact.hidden = !action;
      ui.interact.textContent = action?.label ?? "";
      ui.interact.toggleAttribute("data-bite", angler?.status === "bite");
      ui.inventory.hidden = !run;
      // In a sortie the fight's buttons keep their places and only dim.
      ui.attack.hidden = !sortie && !attackAvailable;
      ui.attack.setAttribute("aria-disabled", String(!attackAvailable));
      ui.attack.toggleAttribute("data-armed", armed && attackAvailable);
      ui.dodge.hidden = !sortie && !dodgeAvailable;
      ui.dodge.setAttribute("aria-disabled", String(!dodgeAvailable));
      // With the amber trophy there are two rolls in a row: the label says how many are ready.
      ui.dodge.textContent = active(run) && dash.length > 1 ? `${dodgeLabel} ${readyDashes}` : dodgeLabel;
      ui.dodge.toggleAttribute("data-cooling", (active(run) && !readyDashes) || p.dodgeCooldown > 0);
      if (focusButton) {
        focusButton.hidden = !sortie && !focusAvailable;
        focusButton.setAttribute("aria-disabled", String(!focusAvailable));
        focusButton.setAttribute("aria-pressed", String(held));
      }
    }
    if (fishingMark) fishingMark.visible = !active(run);
    fishingArt?.draw(time, angler, shelter, !active(run));
    lantern.visible = Boolean(run?.gear?.lantern && ["dusk", "night"].includes(phase));
    if (lantern.visible) {
      const side = (p.heading ?? 0) + Math.PI / 2;
      lantern.position.set(p.x + Math.sin(side) * .26, p.y + .78 + Math.sin(time * 3.1) * .02, p.z + Math.cos(side) * .26);
    }
    const goal = target();
    const goalY = floorAt(goal.x, goal.z);
    marker.visible = phase !== "night" && distance(p, goal) > 1.3;
    marker.position.set(goal.x, goalY + 1.24 + Math.sin(time * 2.2) * 0.12, goal.z);
    if (ripeMark) {
      ripeMark.visible = phase !== "dusk" && phase !== "night" && porchPot.ripe();
      ripeMark.position.set(PORCH_POT.x, floorAt(PORCH_POT.x, PORCH_POT.z) + 1.5 + Math.sin(time * 2.2) * 0.07, PORCH_POT.z);
    }
    board.material.opacity = 0.68 + 0.19 * Math.sin(time * 2.9);
    fordMark.visible = phase === "night";
    fordEntryMark.visible = Boolean(run && phase !== "lost" && phase !== "dawn" && load(run.bag));
    amberMark.visible = Boolean(run && ["day", "dusk"].includes(phase) && !run.amberTaken);
    if (amberModel) amberModel.visible = amberMark.visible;
    if (shelfAmber) shelfAmber.visible = Boolean(shelter.amber);
    benchMark.visible = phase === "dusk";
    for (let index = 0; index < cacheMarks.length; index++) {
      const cache = run?.caches[index];
      const visible = phase === "day" && Boolean(cache) && load(cache) > 0;
      cacheMarks[index].visible = visible;
      if (cacheModels[index]) cacheModels[index].visible = visible;
    }
    padMarks.forEach((mark, index) => {
      const pad = run?.pads[index];
      mark.visible = phase === "dusk" || Boolean(pad?.kind && pad.hp > 0 && phase !== "lost");
    });
    paintSupplies({ stock: run?.stock ?? shelter.stock, pads: run?.pads, phase });
    salvage.visible = Boolean(saved.trophy);
    if (combat.hits !== seenHits) {
      seenHits = combat.hits;
      hud.flash(hitSide(p, combat.hurtFrom, camera?.getWorldDirection(view)), time);
      if (!still.matches) navigator.vibrate?.(40);
    }
    hud.tick(time);
    hud.hut(hutShown ? run.base.hp : null, run?.base.maxHp, copy.base, time);
    const side = sortie && !downed ? incomingSide(run, RAID_WAVES, timeLeft(run)) : null;
    hud.wave(side ? copy[WAVE_LINES[side]] : "");
    hud.fade(Boolean(downed) && defeatStage(downed.age) !== "down");
    const signs = edgeSigns(p, phase);
    // A goal in the side strip has its arrow: the chevron over it, half cut by the screen's edge, gives way.
    if (signs.some(sign => sign.kind === "goal")) marker.visible = false;
    hud.arrows(signs);
    // The signal post's board should stand by the lantern before the first sortie, so the kit follows the scene.
    if (!kitAsked) {
      kitAsked = true;
      setTimeout(ensureKit, 300);
    }
  }

  addEventListener("pagehide", () => { serial++; angler?.reset(); combat.clear(); writer.close(); }, { once: true });
  // ?debug: the fight's state for automated checks, as window.__walkCombat and (once main.mjs made it) __walk.combat.
  if (new URLSearchParams(location.search).has("debug")) {
    window.__walkCombat = combat.debug;
    queueMicrotask(() => { if (window.__walk) window.__walk.combat = combat.debug; });
  }
  return {
    get phase() { return run?.phase ?? "free"; },
    get running() { return active(run); },
    get modal() { return ui.dialog.open; },
    get saving() { return Boolean(pendingWrite && active(run)); },
    get pending() { return Boolean(pendingWrite); },
    get run() { return run; },
    get loaded() { return Boolean(run && run.phase !== "lost" && load(run.bag) > 0); },
    get kitReady() { return Boolean(kit); },
    // Klyop's own solids and, among them, the walls Jump vaults (main.mjs).
    get solids() { refreshSolids(); return standing; },
    get barricades() { refreshSolids(); return raised; },
    get health() { return combat.health; },
    get lastContact() { return combat.lastContact; },
    get fishing() { return angler?.status ?? null; },
    // The sortie waits (map, look panel or a dialog); main.mjs may stop the input with it.
    get paused() { return paused(); },
    // The frame's share of game time (slow motion after a perfect roll).
    pace: dt => perfectDodge.pace(dt),
    draw, leave, target, focusTargets: combat.focusTargets,
    // The held target for the camera ({ x, y, z } or null), see controls.updateCamera(heading, dt, focusYaw).
    get focus() { return combat.focus; },
    resetHealth: combat.resetHealth,
    // The pond's own traps wait with a paused or lost sortie too.
    injure(p) { if (!downed && !paused()) combat.hitPlayer(p); },
    allowMovement(x, z) {
      return floorAt(x, z) >= SWIM_FLOOR - .02 && fordAllowsMovement(day.fordCrossing, x, z);
    },
    // Called by main.mjs every step before Klyop moves: the focus (strafe around the target), then the roll charges.
    dashIntent(intent, p, dt) {
      // A paused or lost sortie holds Klyop still, and the roll charges wait with it.
      if (downed || paused()) return { ...STILL };
      if (!ui.dialog.open) intent = combat.aim(intent, p);
      intent = stepBack(intent, p, dt);
      for (let i = 0; i < dash.length; i++) dash[i] = Math.max(0, dash[i] - dt);
      // holdDodge has the full wait only on the step of a press. A press it can still carry to the charge gets no blink.
      if (active(run) && p.dodgeWait === DODGE_BUFFER && Math.min(...dash) > DODGE_BUFFER) blinkEmpty();
      if (!intent.dodge || !active(run)) return intent;
      const index = dash.indexOf(0);
      if (index === -1) return { ...intent, dodge: false };
      if (p.grounded && !p.swimming && p.y >= WATER && !p.traversal && p.dodgeCooldown <= dt) {
        dash[index] = DODGE.recharge;
        lastDash = index;
      }
      return intent;
    },
    // ?debug: jump the day clock to just before a phase, so a check need not wait two minutes of daylight.
    skipTo(phase) {
      if (!active(run)) return false;
      const at = { dusk: 120, night: 150, dawn: 210 }[phase];
      if (at == null) return false;
      const tick = Math.round(at * 90) - 1;
      if (tick <= run.tick) return false;
      run.tick = tick;
      return true;
    },
    step(p, intent, dt, time) {
      if (ui.dialog.open || paused()) return true;
      if (downed) return fall(p, dt);
      if (intent.inventory && run && !pendingWrite) dialog(copy.bag, `${bagLabel(false)}\n${stockLabel()}`, [], run.bag);
      else if (intent.interact) {
        const action = actionAt(p, time);
        // A refused sortie's line ("busy", a model that did not load) gives way to whatever the player does next:
        // the bite and the pot speak from the same card.
        if (action && !loading && !pendingWrite) notice = "";
        action?.use();
      }
      if (ui.dialog.open) return true;
      if (!active(run)) {
        const covered = world.hasAttribute("data-map-open") || world.hasAttribute("data-look-open")
          || Boolean(world.querySelector("dialog[open]"));
        if (angler && !(run && pendingWrite)) intent = angler.step(p, intent, dt, time, covered);
        combat.step(null, p, intent, dt);
        return combat.health > 0 || run?.phase === "lost";
      }
      if (pendingWrite) return true;
      if (armedAmber) {
        const present = p.grounded && !p.swimming && distance(p, amberPoint) < 1.45
          && Math.abs(p.y - floorAt(amberPoint.x, amberPoint.z)) < 0.45;
        if (holdAmber(run, dt, present)) { armedAmber = false; keep(); feedback("win"); }
        else if (!present) armedAmber = false;
      }
      const was = run.phase;
      advanceExpedition(run, index => {
        if (index === 0) armedAmber = false;
        combat.wave(run, index);
      });
      if (run.phase === "dawn") { end(); return true; }
      if (run.phase !== was) keep();
      combat.step(run, p, intent, dt);
      if (run.combatError) {
        suspend();
        return false;
      }
      const reason = combat.health <= 0 ? "heroLost" : run.base.hp <= 0 ? "baseLost" : null;
      if (reason) {
        downed = { reason, age: 0, bag: { ...run.bag }, kills: run.kills };
        // beaten is beaten: a reload while Klyop falls does not bring the night back
        writer.checkpoint(run.id, null);
        armedAmber = false;
        feedback("lose");
      } else if (buildDue) {
        buildDue.calm = !combat.nearFoe(p) && p.swing == null ? buildDue.calm + dt : 0;
        if (run.build) buildDue = null;
        else if (buildDue.calm >= BUILD_CALM) {
          buildDue = null;
          showBuild();
        }
      }
      return true;
    },
  };
}
