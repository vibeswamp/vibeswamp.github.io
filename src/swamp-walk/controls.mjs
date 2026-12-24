import { clamp } from "./land.mjs";
import * as T from "./vendor/three.mjs";

const KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight",
  "ShiftLeft", "ShiftRight", "Space", "KeyR", "KeyE", "Enter", "KeyF", "KeyQ", "KeyV", "KeyI", "KeyG",
]);
const START_PITCH = 0.32;
// Phones look flatter from a little further back: horizon in the upper quarter, Klyop in the lower third.
const TOUCH_PITCH = 0.30;
// After a swipe the camera waits, then eases back behind Klyop: quickly while he runs, slowly while he stands,
// so a player who stopped to look at the sunset is not pulled away at once.
const FOLLOW_AFTER_MOVE = 0.9;
const FOLLOW_AFTER_IDLE = 3.2;
const FOLLOW_RATE = 2.1;
const PITCH_RETURN = 1.3;
const CENTER_RATE = 13;
const DEADZONE = 0.10;
// A press on the view that barely moves and lifts at once is a hit: any mouse click, or a tap on the right half of a
// touch screen. Anything longer or wider turns the camera, as before. `x` is measured from the left edge of the view.
export const isTapHit = ({ mouse, ms, far, x, width }) => mouse ? ms < 350 && far < 5 : ms < 180 && far < 10 && x >= width / 2;
// The roll button rolls on the press; a quick flick off it turns that roll toward the flick (the spare control of
// docs/design/world-map.md: a flick on the view itself could not be told from a quick turn of the camera).
export const SWIPE = { ms: 180, travel: 18 };
export const isRollFlick = ({ ms, travel }) => ms < SWIPE.ms && travel > SWIPE.travel;
// The world direction of a flick (screen right, screen down) seen by a camera turned by `yaw`; same frame as the stick.
export const swipeYaw = (dx, dy, yaw) => Math.atan2(dx * Math.cos(yaw) + dy * Math.sin(yaw),
  dy * Math.cos(yaw) - dx * Math.sin(yaw));
// The lightest push of the stick is a quarter of the run (about 0.9 m/s), so the walk clip never all but freezes.
const SLOWEST = 0.25;
export const stickStrength = magnitude => magnitude > DEADZONE
  ? SLOWEST + (1 - SLOWEST) * Math.min(1, (magnitude - DEADZONE) / (1 - DEADZONE)) : 0;
const ACTIONS = { Space: "jump", TouchJump: "jump", KeyE: "interact", Enter: "interact", KeyF: "attack", KeyQ: "dodge",
  KeyI: "inventory", KeyG: "focus" };
// With a target held the camera turns to look past Klyop at it, on phones and computers alike.
const FOCUS_RATE = 4.2;

// Camera numbers for main.mjs, kept here so they can be tested without a browser.
export const damp = (value, goal, rate, dt) => value + (goal - value) * -Math.expm1(-rate * dt);

// Klyop's body as the camera has to see it: shins, chest and hair, down the middle and `side` metres out each way.
export function bodyPoints(eye, pose, side) {
  const away = Math.hypot(pose.x - eye.x, pose.z - eye.z) || 1;
  const rx = (pose.z - eye.z) / away * side, rz = (eye.x - pose.x) / away * side;
  return [0.3, 0.75, 1.15].flatMap(height => [-1, 0, 1]
    .map(k => new T.Vector3(pose.x + rx * k, pose.y + height, pose.z + rz * k)));
}

// True when one of the boxes stands anywhere across him: the middle of his body or either flank, up to his hair.
export function boxesScreen(eye, pose, boxes) {
  const line = new T.Ray(), hit = new T.Vector3();
  return [...bodyPoints(eye, pose, 0.6), new T.Vector3(pose.x, pose.y + 1.82, pose.z)].some(point => {
    const distance = line.direction.copy(point).sub(eye).length();
    line.origin.copy(eye);
    line.direction.normalize();
    return boxes.some(box => line.intersectBox(box, hit) !== null && hit.distanceTo(eye) < distance);
  });
}

const ray = new T.Raycaster(), hits = [];
// How many of those sight lines the meshes cross, hidden or not.
export function sightHits(eye, pose, meshes, side = 0.35) {
  let count = 0;
  for (const point of bodyPoints(eye, pose, side)) {
    ray.set(eye, point.sub(eye));
    ray.far = ray.ray.direction.length();
    ray.ray.direction.normalize();
    if (meshes.some(mesh => {
      hits.length = 0;
      mesh.raycast(ray, hits);
      return hits.length > 0;
    })) count++;
  }
  return count;
}

// What a mesh wore before it turned see-through (module-wide, for solidClone).
const worn = new WeakMap();

// A copy of `source` as it looks with nothing in the way: without the see-through shell it may be wearing just now.
export function solidClone(source) {
  const copy = source.clone();
  for (const child of copy.children.filter(child => child.name === "see-through veil")) copy.remove(child);
  const own = worn.get(source);
  if (own) Object.assign(copy, { material: own.material, renderOrder: own.order });
  return copy;
}

// Turns `meshes` into a thin shell Klyop shows through while `test` (by default the same meshes) stands between the
// eye and him. Starting takes two sight lines and ending takes none of a wider set, so an edge does not flicker.
export function createSeeThrough(meshes, { test = meshes, opacity = 0.2 } = {}) {
  const ghosts = new Map(), veils = [];
  let hold = 0, value = 1, veil = null;

  function ghost(material) {
    let copy = ghosts.get(material);
    if (!copy) {
      copy = material.clone();
      copy.onBeforeCompile = material.onBeforeCompile;
      copy.customProgramCacheKey = material.customProgramCacheKey;
      copy.transparent = true;
      copy.depthWrite = false;
      ghosts.set(material, copy);
    }
    copy.opacity = material.opacity * value;
    return copy;
  }
  const dress = material => Array.isArray(material) ? material.map(ghost) : ghost(material);

  // Depth first, colour second: only the nearest face is blended, so boards behind boards do not add up.
  function addVeils() {
    veil = new T.MeshBasicMaterial({
      colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    for (const mesh of meshes) {
      const copy = mesh.isInstancedMesh ? new T.InstancedMesh(mesh.geometry, veil, mesh.count)
        : new T.Mesh(mesh.geometry, veil);
      if (mesh.isInstancedMesh) copy.instanceMatrix = mesh.instanceMatrix;
      // a thing that moves by its shapes (the flytrap's jaws) moves its veil with it
      if (mesh.morphTargetInfluences) {
        copy.morphTargetInfluences = mesh.morphTargetInfluences;
        copy.morphTargetDictionary = mesh.morphTargetDictionary;
      }
      copy.name = "see-through veil";
      copy.renderOrder = 1;
      mesh.add(copy);
      veils.push(copy);
    }
  }

  function apply() {
    const faded = value < 0.98;
    if (faded && !veil) addVeils();
    for (const copy of veils) copy.visible = faded;
    for (const mesh of meshes) {
      if (faded) {
        if (!worn.has(mesh)) worn.set(mesh, { material: mesh.material, order: mesh.renderOrder });
        mesh.material = dress(worn.get(mesh).material);
        mesh.renderOrder = 2;
      } else if (worn.has(mesh)) {
        ({ material: mesh.material, order: mesh.renderOrder } = worn.get(mesh));
        worn.delete(mesh);
      }
    }
  }

  return {
    // The shell worn or taken off at once, for the loading card to build its shaders.
    warm(on) { hold = 0; value = on ? opacity : 1; apply(); },
    // True while something of `test` is (or a moment ago was) in the way; `forced` fades it regardless.
    update(eye, pose, dt, snap, forced = false) {
      // Starting takes two sight lines, staying takes any one of them or of a wider fan, so an edge cannot flicker it.
      const holding = !snap && hold > 0;
      const blocked = forced || (test.length > 0 && (holding
        ? sightHits(eye, pose, test) > 0 || sightHits(eye, pose, test, 0.5) > 0
        : sightHits(eye, pose, test) >= 2));
      hold = blocked ? 0.35 : snap ? 0 : Math.max(0, hold - dt);
      const goal = hold > 0 ? opacity : 1;
      value = snap ? goal : damp(value, goal, 14, dt);
      apply();
      return hold > 0;
    },
  };
}

// True when a rise of the ground hides Klyop's chest from the eye by less than `margin` to spare, or more.
export function groundHides(heightAt, eye, pose, margin = 0) {
  const dx = pose.x - eye.x, dy = pose.y + 0.6 - eye.y, dz = pose.z - eye.z;
  const length = Math.hypot(dx, dy, dz);
  // the last third of a metre is the ground he stands on
  for (let t = 0.25; t < length - 0.35; t += 0.2) {
    const k = t / length;
    if (heightAt(eye.x + dx * k, eye.z + dz * k) > eye.y + dy * k - margin) return true;
  }
  return false;
}

// How much further down the camera has to look to see his chest over a rise; 0 when it already does, or cannot.
// `eyeAt` gives the eye for that much more pitch. A lift already made (`now`) is only taken back with room to spare.
export function ridgeLift(heightAt, pose, eyeAt, now = 0) {
  for (let extra = 0; extra <= 0.61; extra += 0.12) {
    if (!groundHides(heightAt, eyeAt(extra), pose, extra < now - 0.06 ? 0.15 : 0)) return extra;
  }
  return 0;
}

// The boom for this frame. `clear` is the room up to the first thing on the line, `wall` up to the first thing that must
// never come between (ground, walls, thick trunks). Out gently and in fast: thin posts ease the camera, walls clamp it.
export function followBoom(boom, clear, wall, dt) {
  if (clear >= boom) return damp(boom, clear, 12, dt);
  if (clear < 1) return clear;
  return Math.min(wall, damp(boom, clear, 20, dt));
}

export function createControls(canvas, { stick, jump, interact, attack, dodge, inventory, focus }, onReset, onCenter,
  touchLayout) {
  // The focus button is made by walk-hud.mjs; main.mjs does not need to pass it.
  focus ??= canvas.ownerDocument.getElementById("swalk-focus");
  const keys = new Set();
  const queue = [];
  let drag = null, touch = null, stickSprinting = false;
  let stickX = 0, stickZ = 0, currentX = 0, currentZ = 0, currentSprint = false;
  const restingPitch = () => touchLayout.matches ? TOUCH_PITCH : START_PITCH;
  const camera = { yaw: 0, pitch: restingPitch() };
  let sinceSwipe = Infinity, centerYaw = null;
  function turnBy(dx, dy) {
    camera.yaw -= dx * 0.006;
    camera.pitch = clamp(camera.pitch + dy * 0.005, 0.10, 0.94);
  }

  function clearStick() {
    touch = null;
    stickX = stickZ = 0;
    stickSprinting = false;
    stick.style.removeProperty("--stick-x");
    stick.style.removeProperty("--stick-y");
    stick.style.removeProperty("--stick-origin-x");
    stick.style.removeProperty("--stick-origin-y");
    stick.removeAttribute("data-active");
  }
  function clearInput() {
    keys.clear();
    if (touch && stick.hasPointerCapture(touch.id)) stick.releasePointerCapture(touch.id);
    clearStick();
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null;
    queue.length = 0;
    currentX = currentZ = 0;
    currentSprint = false;
  }
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearInput(); });
  window.addEventListener("keydown", (event) => {
    if (!KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    // typing a nickname in the room window: the letters go to the field, not to Klyop
    if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if ((event.code === "Space" || event.code === "Enter") && event.target.closest?.("button, a")) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.code === "KeyR") onReset();
    else if (event.code === "KeyV") onCenter();
    else queue.push({ time: event.timeStamp, code: event.code, pressed: true });
  });
  window.addEventListener("keyup", (event) => {
    if (KEYS.has(event.code)) queue.push({ time: event.timeStamp, code: event.code, pressed: false });
  });
  jump.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    jump.setPointerCapture(event.pointerId);
    queue.push({ time: event.timeStamp, code: "TouchJump", pressed: true });
  });
  jump.addEventListener("lostpointercapture", event => {
    queue.push({ time: event.timeStamp, code: "TouchJump", pressed: false });
  });
  jump.addEventListener("click", event => {
    if (event.detail === 0) queue.push({ time: event.timeStamp, action: "jump" });
  });
  // A finger acts on the press: quicker in a fight, and a tap that follows a short stick touch sometimes gets no
  // click from the browser at all. Mouse and keyboard keep the click; a click right after a press is the same tap.
  for (const [action, button] of Object.entries({ interact, attack, dodge, inventory, focus })) {
    if (!button) continue;
    let pressedAt = -Infinity;
    button.addEventListener("pointerdown", event => {
      if (event.pointerType === "mouse" || event.button !== 0) return;
      pressedAt = event.timeStamp;
      queue.push({ time: event.timeStamp, action });
    });
    button.addEventListener("click", event => {
      if (event.timeStamp - pressedAt < 900) return;
      queue.push({ time: event.timeStamp, action });
    });
  }

  let flick = null;
  dodge?.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" || event.button !== 0) return;
    flick = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
    dodge.setPointerCapture(event.pointerId);
  });
  dodge?.addEventListener("pointermove", event => {
    if (flick?.id !== event.pointerId) return;
    const dx = event.clientX - flick.x, dy = event.clientY - flick.y;
    if (!isRollFlick({ ms: event.timeStamp - flick.time, travel: Math.hypot(dx, dy) })) return;
    queue.push({ time: event.timeStamp, action: "aim", yaw: swipeYaw(dx, dy, camera.yaw) });
    flick = null;
  });
  for (const name of ["pointerup", "pointercancel"]) dodge?.addEventListener(name, () => { flick = null; });

  canvas.addEventListener("pointerdown", (event) => {
    if (drag || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, far: 0,
      startX: event.clientX, startY: event.clientY, startTime: event.timeStamp };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.far = Math.max(drag.far, Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY));
    if (dx || dy) {
      centerYaw = null;
      drag.moved = true;
      turnBy(dx, dy);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  function endCameraDrag(event) {
    if (drag?.id !== event.pointerId) return;
    const bounds = canvas.getBoundingClientRect();
    const press = { mouse: event.pointerType === "mouse", ms: event.timeStamp - drag.startTime,
      x: drag.startX - bounds.left, width: bounds.width };
    if (event.type === "pointerup" && isTapHit({ ...press, far: drag.far })) {
      queue.push({ time: event.timeStamp, action: "attack" });
    } else if (drag.moved) sinceSwipe = 0;
    drag = null;
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(name, endCameraDrag);
  }

  function moveStick(event) {
    const x = (event.clientX - touch.x) / 35, z = (event.clientY - touch.y) / 35;
    const scale = Math.max(1, Math.hypot(x, z));
    stickX = x / scale;
    stickZ = z / scale;
    const magnitude = Math.hypot(stickX, stickZ);
    stickSprinting = stickSprinting ? magnitude > 0.80 : magnitude >= 0.87;
    queue.push({ time: event.timeStamp, x: stickX, z: stickZ, sprint: stickSprinting });
    stick.style.setProperty("--stick-x", `${stickX * 29}px`);
    stick.style.setProperty("--stick-y", `${stickZ * 29}px`);
  }
  stick.addEventListener("pointerdown", (event) => {
    if (touch || event.button !== 0) return;
    const bounds = stick.getBoundingClientRect();
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stick.style.setProperty("--stick-origin-x", `${event.clientX - bounds.left}px`);
    stick.style.setProperty("--stick-origin-y", `${event.clientY - bounds.top}px`);
    stick.setAttribute("data-active", "");
    stick.setPointerCapture(event.pointerId);
    moveStick(event);
  });
  stick.addEventListener("pointermove", (event) => {
    if (touch?.id === event.pointerId) moveStick(event);
  });
  function releaseStick(event) {
    if (touch?.id !== event.pointerId) return;
    clearStick();
    queue.push({ time: event.timeStamp, x: 0, z: 0, sprint: false });
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    stick.addEventListener(name, releaseStick);
  }

  function center(heading) {
    centerYaw = heading + Math.PI;
    sinceSwipe = Infinity;
  }

  // `focusYaw`: the direction from Klyop to the held target (main.mjs may pass it); without it, a pressed focus
  // button means Klyop already faces the target, so his heading is used.
  function updateCamera(heading, dt, focusYaw) {
    const locked = Number.isFinite(focusYaw) ? focusYaw
      : focus?.getAttribute("aria-pressed") === "true" ? heading : null;
    if (locked !== null) {
      centerYaw = null;
      if (drag) return;
      const delta = locked + Math.PI - camera.yaw;
      camera.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * -Math.expm1(-FOCUS_RATE * dt);
      camera.pitch += (restingPitch() - camera.pitch) * -Math.expm1(-3 * dt);
      return;
    }
    if (centerYaw !== null) {
      const weight = -Math.expm1(-CENTER_RATE * dt);
      const delta = centerYaw - camera.yaw;
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
      camera.yaw += turn * weight;
      const pitchDelta = restingPitch() - camera.pitch;
      camera.pitch += pitchDelta * weight;
      if (Math.abs(turn) < .008 && Math.abs(pitchDelta) < .008) {
        camera.yaw = centerYaw;
        camera.pitch = restingPitch();
        centerYaw = null;
      }
      return;
    }
    // Only phones ease back behind Klyop by themselves; with a mouse the view stays where it was put.
    if (!touchLayout.matches || drag) return;
    sinceSwipe += dt;
    const magnitude = Math.hypot(currentX, currentZ);
    if (sinceSwipe < (magnitude > DEADZONE ? FOLLOW_AFTER_MOVE : FOLLOW_AFTER_IDLE)) return;
    // Camera-relative movement would keep turning the actor if we chased a sideways or backward stick.
    if (magnitude > DEADZONE && (currentZ >= 0 || Math.abs(currentX) > .07)) return;
    const delta = heading + Math.PI - camera.yaw;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    camera.yaw += turn * -Math.expm1(-FOLLOW_RATE * dt);
    camera.pitch += (restingPitch() - camera.pitch) * -Math.expm1(-PITCH_RETURN * dt);
  }
  return {
    camera,
    center,
    updateCamera,
    resetCamera(heading) {
      clearInput();
      centerYaw = null;
      sinceSwipe = Infinity;
      camera.pitch = restingPitch();
      camera.yaw = heading + Math.PI;
    },
    sample(time) {
      const tapped = new Set();
      const actions = { jump: false, interact: false, attack: false, dodge: false, inventory: false, focus: false };
      while (queue.length && queue[0].time <= time + 1e-5) {
        const event = queue.shift();
        if (event.action) {
          actions[event.action] = true;
          // A flick off the roll button carries its own direction; a plain press and Q follow the stick.
          if (event.action === "aim") {
            actions.aimYaw = event.yaw;
            if (actions.dodge) actions.dodgeYaw = event.yaw;
          }
        }
        else if (event.code) {
          if (event.pressed) {
            const action = ACTIONS[event.code];
            if (action) {
              actions[action] = true;
              if (action === "jump") keys.add(event.code);
            } else {
              keys.add(event.code);
              tapped.add(event.code);
            }
          } else keys.delete(event.code);
        } else {
          currentX = event.x;
          currentZ = event.z;
          currentSprint = event.sprint;
        }
      }
      const down = code => keys.has(code) || tapped.has(code);
      const held = (a, b) => Number(down(a) || down(b));
      const magnitude = Math.hypot(currentX, currentZ);
      const analog = magnitude > DEADZONE ? stickStrength(magnitude) / magnitude : 0;
      const x = currentX * analog + held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft");
      const z = currentZ * analog + held("KeyS", "ArrowDown") - held("KeyW", "ArrowUp");
      const length = Math.max(1, Math.hypot(x, z));
      const cos = Math.cos(camera.yaw), sin = Math.sin(camera.yaw);
      return {
        x: (x * cos + z * sin) / length,
        z: (z * cos - x * sin) / length,
        sprint: down("ShiftLeft") || down("ShiftRight") || currentSprint,
        jumpHeld: keys.has("Space") || keys.has("TouchJump"),
        ...actions,
      };
    },
  };
}
