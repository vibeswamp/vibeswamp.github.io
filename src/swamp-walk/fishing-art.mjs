// The rod in Klyop's hand, the two-segment line, the float, the splash and the landed fish, all drawn by code; and the
// small fish count on the task card. The state comes from fishing.mjs, the hand from the character.
import { CAST_SECONDS } from "./fishing.mjs";

const ROD = { length: 1.5, butt: .16 };
const DROPS = 8, SPLASH_SECONDS = .45, CATCH_SECONDS = 1.2, FLIGHT_SECONDS = .7;
const ramp = (from, to, u) => from + (to - from) * Math.min(1, Math.max(0, u));

// The rod's lift in degrees: back over the shoulder, a flick forward, then held over the water.
function lift(line, time) {
  if (!line) return 50;
  if (line.status === "saving") return 70;
  if (line.status === "bite") return 40 + Math.sin(time * 23) * 4;
  const u = line.age / CAST_SECONDS;
  if (u < .3) return ramp(50, 112, u / .3);
  if (u < .65) return ramp(112, 26, (u - .3) / .35);
  return ramp(26, 50, (u - .65) / .35);
}

function fishIcon(doc) {
  const chip = doc.createElement("span");
  chip.className = "walk-fish";
  chip.hidden = true;
  chip.innerHTML = `<svg viewBox="0 0 22 12" aria-hidden="true"><path d="M1 6c3.4-6 11-6 14 0-3 6-10.6 6-14 0zm13 0 7-5v10z"/><circle cx="5" cy="5" r="1.1"/></svg><b></b>`;
  return chip;
}

// The landed fish, nose along +z: a spindle darker on the back, a forked tail that grows out of it, a back fin, two eyes.
function caughtFish(T, skin) {
  const fish = new T.Group();
  fish.name = "Fishing catch";
  fish.visible = false;
  fish.scale.setScalar(1.55);
  const profile = [[.012, -.13], [.022, -.09], [.05, -.03], [.064, .035], [.054, .1], [.031, .145], [.002, .17]];
  const body = new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), 12);
  body.rotateX(Math.PI / 2);
  body.scale(.55, 1.15, 1);
  body.computeVertexNormals();
  const at = body.attributes.position, colors = new Float32Array(at.count * 3), tint = new T.Color();
  const back = new T.Color(0x5f7a57), belly = new T.Color(0xdfe0c2);
  for (let i = 0; i < at.count; i++) {
    tint.lerpColors(belly, back, T.MathUtils.smoothstep(at.getY(i), -.035, .045)).toArray(colors, i * 3);
  }
  body.setAttribute("color", new T.BufferAttribute(colors, 3));
  fish.add(new T.Mesh(body, skin(0xffffff, { vertexColors: true, emissive: 0x1d2b20, roughness: .45, metalness: .2 })));
  // tail (two lobes and the notch between them) and back fin, flat in the fish's upright plane
  const fins = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([
    0, .014, -.115, 0, .08, -.21, 0, 0, -.165,
    0, 0, -.165, 0, -.08, -.21, 0, -.014, -.115,
    0, .014, -.115, 0, 0, -.165, 0, -.014, -.115,
    0, .06, .055, 0, .115, -.03, 0, .045, -.065,
  ], 3));
  fins.computeVertexNormals();
  fish.add(new T.Mesh(fins, skin(0xc7925a, { emissive: 0x2a1c0c, side: T.DoubleSide })));
  const eye = new T.SphereGeometry(.012, 8, 6), dark = new T.MeshBasicMaterial({ color: 0x14180f });
  for (const side of [-1, 1]) {
    const dot = new T.Mesh(eye, dark);
    dot.position.set(side * .025, .018, .11);
    fish.add(dot);
  }
  return fish;
}

export function createFishingArt(T, { group, character, site, water, panel, label, still }) {
  const up = new T.Vector3(0, 1, 0);
  const rig = new T.Group();
  rig.name = "Fishing gear";
  const skin = (color, extra) => new T.MeshStandardMaterial({ color, roughness: .8, ...extra });
  const part = (geometry, material, name) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.name = name;
    mesh.visible = false;
    rig.add(mesh);
    return mesh;
  };

  // The rod's parts share one group that is laid along the aim every frame; y runs from the butt to the tip.
  const rod = new T.Group();
  rod.name = "Fishing rod";
  rod.visible = false;
  const shaft = new T.Mesh(new T.CylinderGeometry(.009, .021, ROD.length, 6), skin(0xc08f4e, { emissive: 0x2a1c0c }));
  shaft.position.y = ROD.length / 2 - ROD.butt;
  const grip = new T.Mesh(new T.CylinderGeometry(.027, .027, .17, 8), skin(0x3b2a1c));
  const reel = new T.Mesh(new T.TorusGeometry(.03, .011, 6, 12), skin(0x59635a, { metalness: .55, roughness: .5 }));
  reel.position.set(0, .12, .026);
  reel.rotation.y = Math.PI / 2;
  rod.add(shaft, grip, reel);
  rig.add(rod);

  const thread = new T.Line(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(9), 3)),
    new T.LineBasicMaterial({ color: 0xd9e6d2, transparent: true, opacity: .72 }));
  thread.name = "Fishing line";
  thread.visible = false;
  thread.frustumCulled = false;
  rig.add(thread);

  const float = part(new T.SphereGeometry(.078, 10, 8), new T.MeshBasicMaterial({ color: 0xf2ead2 }), "Fishing float");
  float.scale.y = 1.35;
  const cap = new T.Mesh(new T.SphereGeometry(.081, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xe0673f }));
  float.add(cap);

  const ring = part(new T.RingGeometry(.86, 1, 28), new T.MeshBasicMaterial({ color: 0xfff0c4, transparent: true,
    depthWrite: false, side: T.DoubleSide }), "Fishing bite ring");
  ring.rotation.x = -Math.PI / 2;

  const drops = new T.InstancedMesh(new T.SphereGeometry(.018, 5, 4),
    new T.MeshBasicMaterial({ color: 0xd8efe6 }), DROPS);
  drops.name = "Fishing splash";
  drops.visible = false;
  drops.frustumCulled = false;
  rig.add(drops);

  const fish = caughtFish(T, skin);
  rig.add(fish);
  group.add(rig);

  const chip = panel && fishIcon(panel.ownerDocument);
  if (chip) panel.querySelector(".walk-sortie-title strong")?.after(chip);
  let chipText = null;

  const hand = new T.Vector3(), aim = new T.Vector3(), along = new T.Vector3(), tip = new T.Vector3();
  const rest = new T.Vector3(site.cast.x, water + .02, site.cast.z), end = new T.Vector3(), mid = new T.Vector3();
  const heldUp = new T.Vector3(), dummy = new T.Object3D();
  let seen = 0, landedAt = -Infinity, bitAt = -Infinity, wasBiting = false, held = false;

  return {
    // `shelter.fish` is the saved total; `free` says whether the count belongs on the card right now.
    draw(time, fishing, shelter, free) {
      const line = fishing.line;
      if (chip) {
        const count = shelter.fish ?? 0;
        chip.hidden = !free || !(count > 0 || line);
        const text = `${count}|${label}`;
        if (text !== chipText) {
          chipText = text;
          chip.querySelector("b").textContent = String(count);
          chip.title = label.replace("{n}", count);
          chip.setAttribute("aria-label", chip.title);
          chip.setAttribute("role", "img");
        }
      }
      if (fishing.catches > seen) { seen = fishing.catches; landedAt = time; }
      const catching = time - landedAt < CATCH_SECONDS;
      const out = Boolean(line && line.status !== "retry");
      const showing = out || catching;
      if (showing !== held) { held = showing; character.holdRod?.(showing); }
      rod.visible = showing;
      thread.visible = float.visible = out;
      const biting = line?.status === "bite";
      if (biting && !wasBiting) bitAt = time;
      wasBiting = biting;

      if (showing) {
        character.handPoint(hand);
        aim.set(rest.x - hand.x, 0, rest.z - hand.z).normalize();
        const angle = T.MathUtils.degToRad(lift(line, time));
        along.copy(aim).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
        rod.position.copy(hand);
        rod.quaternion.setFromUnitVectors(up, along);
        tip.copy(hand).addScaledVector(along, ROD.length - ROD.butt);
      }
      if (out) {
        const flight = line.status === "waiting" ? line.age / CAST_SECONDS : 1;
        let slack = .2;
        if (flight < .5) {
          // still hanging from the tip while he winds back
          end.set(tip.x, tip.y - .24, tip.z);
          slack = 0;
        } else if (flight < 1) {
          const v = (flight - .5) / .5;
          end.lerpVectors(tip, rest, v);
          end.y += Math.sin(Math.PI * v) * .4;
          slack = .05;
        } else if (biting) {
          end.copy(rest);
          end.y += -.12 * Math.min(1, line.bitten / .09) + Math.sin(time * 23) * .014;
          slack = 0;
        } else {
          end.copy(rest);
          end.y += Math.sin(time * 2.6) * .012;
        }
        float.position.copy(end);
        mid.lerpVectors(tip, end, .5);
        mid.y -= slack;
        const at = thread.geometry.attributes.position;
        at.setXYZ(0, tip.x, tip.y, tip.z);
        at.setXYZ(1, mid.x, mid.y, mid.z);
        at.setXYZ(2, end.x, end.y, end.z);
        at.needsUpdate = true;
      }

      ring.visible = biting;
      if (biting) {
        const u = still.matches ? .5 : ((time - bitAt) * 1.7) % 1;
        ring.position.set(rest.x, water + .012, rest.z);
        ring.scale.setScalar(.1 + u * .24);
        ring.material.opacity = .95 - u * .7;
      }
      const splash = time - bitAt;
      drops.visible = !still.matches && splash >= 0 && splash < SPLASH_SECONDS;
      if (drops.visible) {
        for (let i = 0; i < DROPS; i++) {
          const around = i / DROPS * Math.PI * 2, reach = .05 + splash * (.45 + (i % 3) * .12);
          dummy.position.set(rest.x + Math.cos(around) * reach,
            water + splash * (1.25 + (i % 2) * .4) - 3.6 * splash * splash, rest.z + Math.sin(around) * reach);
          dummy.scale.setScalar(1 - splash / SPLASH_SECONDS * .7);
          dummy.updateMatrix();
          drops.setMatrixAt(i, dummy.matrix);
        }
        drops.instanceMatrix.needsUpdate = true;
      }

      fish.visible = catching;
      if (catching) {
        // out of the water, over, and held up past the hand, clear of his body; no flight with reduced motion
        const u = still.matches ? 1 : Math.min(1, (time - landedAt) / FLIGHT_SECONDS), wag = still.matches ? 0 : 1;
        heldUp.copy(hand).addScaledVector(aim, .22).addScaledVector(up, .28);
        fish.position.lerpVectors(rest, heldUp, u);
        fish.position.y += Math.sin(Math.PI * u) * .65;
        fish.rotation.set(Math.sin(time * 17) * .2 * wag, Math.atan2(-aim.x, -aim.z) + Math.sin(time * 21) * .35 * wag, 0);
      }
    },
  };
}
