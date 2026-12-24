// The perfect roll (docs/design/world-map.md, controls): one that starts within 0.12 s before a blow would land gives
// a short slow motion and a ring of light at Klyop's feet; expedition-scene.mjs gives the roll charge back.
export const PERFECT = { window: 0.12, hold: 0.08, rate: 0.25, ring: 0.36 };
export const inPerfectWindow = seconds => seconds != null && seconds >= 0 && seconds <= PERFECT.window;

// `still`: the reduced-motion media query. With it there is no slow motion and the ring only fades, without growing.
export function createPerfectDodge({ T, scene, still = { matches: false } }) {
  const ring = new T.Mesh(new T.RingGeometry(0.8, 1, 40), new T.MeshBasicMaterial({
    color: 0xf6dc94, transparent: true, depthWrite: false, fog: false, side: T.DoubleSide,
  }));
  ring.name = "Perfect roll ring";
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 4;
  ring.visible = false;
  scene.add(ring);
  let slow = 0, age = 0;
  function shape() {
    const part = age / PERFECT.ring;
    ring.scale.setScalar(still.matches ? 0.9 : 0.45 + 0.85 * (1 - (1 - part) ** 2));
    ring.material.opacity = 0.9 * (1 - part);
  }
  return {
    ring,
    start(x, y, z) {
      slow = still.matches ? 0 : PERFECT.hold;
      age = 0;
      ring.position.set(x, y + 0.06, z);
      ring.visible = true;
      shape();
    },
    // Once a frame: real seconds in, game seconds out.
    pace(dt) {
      if (ring.visible) {
        age += dt;
        if (age >= PERFECT.ring) ring.visible = false;
        else shape();
      }
      const held = Math.min(slow, dt);
      slow -= held;
      return dt - held * (1 - PERFECT.rate);
    },
  };
}
