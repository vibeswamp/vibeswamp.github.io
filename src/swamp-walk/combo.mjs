// Stage format (character.mjs, from combat.json): { state, duration, contact, chain: [from, to] | null, cancel, tip }.
// A press inside `chain`, or shortly before it, queues exactly one next stage.
// It starts at `cancel` (or at the end of this one); interruptions discard the tap.
export const COMBO_BUFFER = 0.14;

export function advanceCombo(player, stages, pressed, canStart, canContinue, dt) {
  if (!canContinue || !stages.length) {
    player.swing = null;
    player.swingQueued = false;
    player.swingBuffer = 0;
    return null;
  }
  let started = false;
  if (player.swing == null) {
    player.swingIndex = 0;
    player.swingQueued = false;
    player.swingBuffer = 0;
    if (!pressed || !canStart || !canContinue || !stages.length) return null;
    player.swing = 0;
    started = true;
  }

  const current = stages[player.swingIndex ?? 0];
  const before = player.swing;
  player.swingBuffer = Math.max(0, (player.swingBuffer ?? 0) - dt);
  if (!started && pressed && stages[player.swingIndex + 1] && current.chain
      && before <= current.chain[1]) player.swingBuffer = COMBO_BUFFER;
  if (player.swingBuffer > 0 && current.chain && before + dt >= current.chain[0]
      && before <= current.chain[1]) {
    player.swingQueued = true;
    player.swingBuffer = 0;
  }
  player.swing += dt;
  const contact = before < current.contact && player.swing >= current.contact;
  if (player.swing >= (player.swingQueued ? current.cancel ?? current.duration : current.duration)) {
    if (player.swingQueued) {
      player.swingIndex++;
      player.swing = 0;
      player.swingQueued = false;
      player.swingBuffer = 0;
      started = true;
    } else player.swing = null;
  }
  return { started, contact };
}
