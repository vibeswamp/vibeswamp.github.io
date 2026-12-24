const applied = new WeakMap();

// How far each vertex gives to the breeze: the loose ends of the crown and back hair, and the fold of the hood.
// The hair is welded to the skull, so "loose" means standing off the innermost surface in the same direction from the
// middle of the head; the skull, the face, the hands and the rest of the body stay at zero.
export function breezeMask(position, headness, smooth) {
  const skull = new Float32Array(16 * 8).fill(Infinity), give = new Float32Array(position.count);
  const spot = (i) => {
    const x = position.getX(i), y = position.getY(i) - .98, z = position.getZ(i), far = Math.hypot(x, y, z) || 1;
    const around = Math.min(15, Math.floor((Math.atan2(x, z) / Math.PI + 1) * 8));
    return [around * 8 + Math.min(7, Math.floor((Math.asin(y / far) / Math.PI + .5) * 8)), far];
  };
  for (let i = 0; i < position.count; i++) if (headness[i] >= .6) {
    const [bin, far] = spot(i);
    skull[bin] = Math.min(skull[bin], far);
  }
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), back = -position.getZ(i), head = headness[i], [bin, far] = spot(i);
    const region = Math.max(smooth(y, 1.1, 1.22), smooth(back, .07, .18) * smooth(y, .88, 1.02));
    const hair = head >= .6 ? smooth(far - skull[bin], .016, .075) * region : 0;
    const hood = (1 - smooth(head, .2, .6)) * smooth(back, .13, .19) * smooth(y, .7, .78) * (1 - smooth(Math.abs(position.getX(i)), .13, .2)) * .6;
    give[i] = Math.min(1, hair + hood);
  }
  return give;
}

/**
 * Local finish for the dusk walk. Reuses the skinned body and existing gear meshes.
 */
export function applyKlyopPresentation(T, rig) {
  if (applied.has(rig)) return applied.get(rig);
  const body = rig.getObjectByName("Klyop_Body");
  const belt = rig.getObjectByName("Electrician_Rig_T2");
  const lantern = rig.getObjectByName("Darkwater_Lantern_T2");
  const glasses = rig.getObjectByName("Klyop_Glasses");
  if (!body?.isSkinnedMesh || !belt || !lantern) throw new Error("Missing Klyop v002 meshes");

  const { position, skinIndex, skinWeight } = body.geometry.attributes;
  const mask = new Float32Array(position.count * 4);
  const coatCoverage = new Float32Array(position.count);
  const headness = new Float32Array(position.count);
  const handNames = new Set(["hand_r", "hand_l"]);
  const forearmNames = new Set(["lowerarm_r", "lowerarm_l"]);
  const boneNames = body.skeleton.bones.map(bone => bone.name);
  const smooth = T.MathUtils.smoothstep;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)), y = position.getY(i), z = position.getZ(i);
    let wrist = 0, arm = 0, head = 0;
    for (let slot = 0; slot < 4; slot++) {
      const bone = boneNames[skinIndex.getComponent(i, slot)];
      const weight = skinWeight.getComponent(i, slot);
      if (handNames.has(bone)) wrist += weight;
      if (forearmNames.has(bone)) arm += weight;
      if (bone === "Head") head += weight;
    }
    mask[4 * i] = smooth(y, .875, .96) * (1 - smooth(y, 1.087, 1.18)) * smooth(z, .025, .12);
    mask[4 * i + 1] = smooth(wrist + .62 * arm * smooth(x, .28, .41), .25, .86);
    mask[4 * i + 2] = 1 - smooth(y, .065, .128);
    mask[4 * i + 3] = y;
    // The face and hair share the body mesh and texture, but follow the head bone.
    coatCoverage[i] = 1 - smooth(head, .2, .85);
    headness[i] = head;
  }
  const give = breezeMask(position, headness, smooth);
  body.geometry.setAttribute("walkSkinFinish", new T.BufferAttribute(mask, 4));
  body.geometry.setAttribute("walkCoatCoverage", new T.BufferAttribute(coatCoverage, 1));
  body.geometry.setAttribute("walkGive", new T.BufferAttribute(give, 1));
  // x: phase of the flutter, y: how wide it is, z: how far it trails behind a run. Lengths are in model units.
  const sway = { value: new T.Vector3() };
  const setSway = (phase, width, trail) => sway.value.set(phase, width, trail);
  const clothWetness = { value: 0 };
  const coatTint = { value: new T.Vector3(1, 1, 1) };
  const skinTint = { value: new T.Vector3(1, 1, 1) };
  const setClothWetness = value => { clothWetness.value = T.MathUtils.clamp(value, 0, 1); };
  const finish = body.material.clone();
  finish.roughness = .98;
  finish.onBeforeCompile = shader => {
    shader.uniforms.klyopClothWetness = clothWetness;
    shader.uniforms.klyopCoatTint = coatTint;
    shader.uniforms.klyopSkinTint = skinTint;
    shader.uniforms.klyopSway = sway;
    shader.vertexShader = "attribute vec4 walkSkinFinish; attribute float walkCoatCoverage, walkGive; uniform vec3 klyopSway; varying vec4 vWalkSkinFinish; varying float vWalkCoatCoverage;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        // before skinning, so the drift turns with the head and the shoulders; neighbouring locks are out of step
        float flutter = sin(klyopSway.x + position.y * 19.0 + position.x * 13.0);
        transformed.x += walkGive * klyopSway.y * flutter;
        transformed.z += walkGive * (klyopSway.y * .5 * cos(klyopSway.x * .8 + position.x * 17.0) - klyopSway.z);
        transformed.y += walkGive * klyopSway.z * .3 * flutter;
        vWalkSkinFinish = walkSkinFinish;
        vWalkCoatCoverage = walkCoatCoverage;
      `);
    shader.fragmentShader = "uniform float klyopClothWetness; uniform vec3 klyopCoatTint, klyopSkinTint; varying vec4 vWalkSkinFinish; varying float vWalkCoatCoverage;\n" + shader.fragmentShader
      .replace("#include <color_fragment>", `
        #include <color_fragment>
        float skinCoverage = clamp(max(vWalkSkinFinish.x, max(vWalkSkinFinish.y, vWalkSkinFinish.z)), 0.0, 1.0);
        float warmTexel = smoothstep(.012, .065, diffuseColor.r - diffuseColor.b);
        vec3 skinBalance = vec3(-.14, .28, .15) * vWalkSkinFinish.x
          + vec3(-.17, .43, .11) * vWalkSkinFinish.y
          + vec3(-.20, .27, -.03) * vWalkSkinFinish.z;
        diffuseColor.rgb *= 1.0 + skinBalance * warmTexel;
        diffuseColor.rgb *= mix(vec3(1.0), klyopSkinTint, skinCoverage);
        float coatMask = (1.0 - skinCoverage) * vWalkCoatCoverage;
        float coatActive = clamp(length(klyopCoatTint - vec3(1.0)) * 4.0, 0.0, 1.0);
        float clothLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 dyedCloth = klyopCoatTint * (0.05 + 2.8 * clothLuma);
        diffuseColor.rgb = mix(diffuseColor.rgb, dyedCloth, coatActive * coatMask);
        float lowerCloth = (1.0 - skinCoverage) * (1.0 - smoothstep(.29, .46, vWalkSkinFinish.w));
        diffuseColor.rgb *= 1.0 - (1.0 - skinCoverage) * klyopClothWetness * .16 - lowerCloth * .13;
      `)
      .replace("#include <roughnessmap_fragment>", `
        #include <roughnessmap_fragment>
        // Dry skin is matte; it turns glossy only in the water or the rain.
        roughnessFactor *= mix(1.0 - .37 * klyopClothWetness, mix(.93, .62, klyopClothWetness), skinCoverage);
      `)
      .replace("#include <normal_fragment_maps>", `
        #include <normal_fragment_maps>
        float textureRelief = mix(.42 + .43 * klyopClothWetness, .88, skinCoverage);
        normal = normalize(mix(nonPerturbedNormal, normal, textureRelief));
      `)
      .replace("#include <lights_physical_fragment>", `
        #include <lights_physical_fragment>
        float gloss = mix(.18 + .56 * klyopClothWetness, mix(.36, .80, klyopClothWetness), skinCoverage);
        material.specularColor *= gloss;
        material.specularColorBlended *= gloss;
        material.specularF90 *= mix(.32 + .40 * klyopClothWetness, mix(.52, .88, klyopClothWetness), skinCoverage);
      `)
      .replace("#include <opaque_fragment>", `
        float duskEdge = pow(1.0 - clamp(abs(dot(nonPerturbedNormal, normalize(vViewPosition))), 0.0, 1.0), 3.8);
        float skinLift = dot(vWalkSkinFinish.xyz, vec3(.08, .13, .18));
        float hoodEdge = smoothstep(.70, .98, vWalkSkinFinish.w) * (1.0 - skinCoverage);
        outgoingLight += (vec3(.030, .042, .049) + hoodEdge * vec3(.038, .039, .040)) * duskEdge;
        outgoingLight += diffuseColor.rgb * (.061 + skinLift);
        #include <opaque_fragment>
      `);
  };
  finish.customProgramCacheKey = () => "vibeswamp-klyop-dusk-v7";
  body.material = finish;

  belt.traverse(object => {
    if (!object.isMesh || !/GearPilot-Wire$/.test(object.material.name)) return;
    object.material = object.material.clone();
    object.material.color.multiplyScalar(.55);
  });
  const lanternGlowMats = [];
  lantern.traverse(object => {
    if (!object.isMesh) return;
    const matName = object.material?.name ?? "";
    if (/GearPilot-Amber|Lantern_Glow/.test(matName)) {
      object.material = object.material.clone();
      if (/GearPilot-Amber/.test(matName)) object.material.emissiveIntensity *= 1.62;
      lanternGlowMats.push({
        material: object.material,
        baseEmissive: object.material.emissive?.clone(),
        baseColor: object.material.color?.clone(),
      });
    }
  });
  const glassesMats = [];
  glasses?.traverse(object => {
    if (!object.isMesh || !object.material) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    const cloned = list.map(mat => {
      const copy = mat.clone();
      glassesMats.push({ material: copy, baseColor: copy.color?.clone(), baseRoughness: copy.roughness });
      return copy;
    });
    object.material = Array.isArray(object.material) ? cloned : cloned[0];
  });

  function setAppearance({ coatRgb = [1, 1, 1], skinRgb = [1, 1, 1], glassesMode = "default", lanternHex = null } = {}) {
    coatTint.value.set(coatRgb[0], coatRgb[1], coatRgb[2]);
    skinTint.value.set(skinRgb[0], skinRgb[1], skinRgb[2]);
    if (glasses) {
      glasses.visible = glassesMode !== "none";
      for (const { material, baseColor, baseRoughness } of glassesMats) {
        if (!baseColor) continue;
        if (glassesMode === "dark") {
          material.color.setHex(0x16191f);
          material.roughness = 0.16;
        } else if (glassesMode === "gold") {
          material.color.setHex(0xdcb056);
          material.roughness = 0.28;
        } else {
          material.color.copy(baseColor);
          material.roughness = baseRoughness;
        }
      }
    }
    if (lanternHex != null) {
      for (const { material } of lanternGlowMats) {
        material.color?.setHex(lanternHex);
        material.emissive?.setHex(lanternHex);
      }
    }
  }

  const handle = { setClothWetness, setAppearance, setSway };
  applied.set(rig, handle);
  return handle;
}
