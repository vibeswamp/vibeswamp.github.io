// Keep the last strike pose while the upper body returns to locomotion. The
// limits are relative to the character, so walking and camera motion add no lag.
export function createStrikeRecovery(T, rig, wrench) {
  const root = rig.getObjectByName("spine_01");
  const bones = [];
  root.traverse(node => { if (node.isBone) bones.push(node); });
  let previous = null, target = null, wasStrike = false, age = null;
  let entry = null, entryAge = 0, lastClock = 0;
  const keyPose = () => ({
    point: rig.worldToLocal(wrench.localToWorld(new T.Vector3(0, .309, 0))),
    rotation: rig.getWorldQuaternion(new T.Quaternion()).invert()
      .multiply(wrench.getWorldQuaternion(new T.Quaternion())).normalize(),
  });
  function capture() {
    return { bones: bones.map(bone => ({ point: bone.position.clone(), rotation: bone.quaternion.clone(), scale: bone.scale.clone() })),
      point: rig.worldToLocal(root.getWorldPosition(new T.Vector3())),
      rotation: rig.getWorldQuaternion(new T.Quaternion()).invert().multiply(root.getWorldQuaternion(new T.Quaternion())).normalize(),
      key: keyPose() };
  }
  function apply(from, to, weight) {
    bones.forEach((bone, i) => {
      bone.position.copy(from.bones[i].point).lerp(to.bones[i].point, weight);
      bone.quaternion.copy(from.bones[i].rotation).slerp(to.bones[i].rotation, weight);
      bone.scale.copy(from.bones[i].scale).lerp(to.bones[i].scale, weight);
    });
    root.position.copy(root.parent.worldToLocal(rig.localToWorld(from.point.clone().lerp(to.point, weight))));
    root.quaternion.copy(root.parent.getWorldQuaternion(new T.Quaternion()).invert()
      .multiply(rig.getWorldQuaternion(new T.Quaternion()))
      .multiply(from.rotation.clone().slerp(to.rotation, weight))).normalize();
    rig.updateMatrixWorld(true);
  }
  return {
    restore() {
      if (target) bones.forEach((bone, i) => {
        bone.position.copy(target.bones[i].point);
        bone.quaternion.copy(target.bones[i].rotation);
        bone.scale.copy(target.bones[i].scale);
      });
      target = null;
    },
    update(dt, strike, locomotion, snap = false, clock = 0) {
      // A new stage, or a fresh attack during recovery, starts from the pose
      // actually displayed. The bridge finishes before the first hit marker.
      if (strike && previous && !snap && ((!wasStrike && age !== null) || (wasStrike && clock < lastClock))) {
        entry = previous; entryAge = 0;
      }
      if (snap || !strike) entry = null;
      lastClock = clock;
      if (wasStrike && !strike && locomotion && previous && !snap) age = 0;
      if (snap || strike || !locomotion || wrench.parent.name !== "hand_r") age = null;
      wasStrike = strike;
      if (entry) {
        target = capture();
        entryAge += dt;
        const weight = T.MathUtils.smoothstep(entryAge, 0, .1);
        apply(entry, target, weight);
        if (weight === 1) entry = null;
      } else if (age !== null && previous) {
        target = capture();
        const desired = dt > 0 ? Math.min(1, dt / Math.max(.15 - age, dt)) : 0;
        const scale = rig.matrixWorld.getMaxScaleOnAxis();
        const fits = weight => {
          apply(previous, target, weight);
          const key = keyPose();
          return key.point.distanceTo(previous.key.point) * scale <= 2.4 * dt + 1e-8
            && key.rotation.angleTo(previous.key.rotation) <= 11 * dt + 1e-8;
        };
        let weight = desired;
        if (!fits(weight)) {
          let low = 0, high = weight;
          for (let i = 0; i < 12; i++) {
            const mid = (low + high) / 2;
            if (fits(mid)) low = mid; else high = mid;
          }
          weight = low;
          apply(previous, target, weight);
        }
        age += dt;
        if (weight === 1) age = null;
      }
      previous = strike || age !== null ? capture() : null;
    },
  };
}
