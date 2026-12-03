// =====================================================================================================
// AJA: ivory cloud resin with royal-purple pigment folded through its volume and polished skin.
// A three-sample interior gives soft depth; continuous object-space skin folds preserve engraved gold.
// matter.js imports this module and we may import matter.js back (a cycle): only touch those imports inside functions,
// never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { volume } from './matter.js';
import { NOISE, noiseTexture, clock } from './sculpt.js';

/** poly = { planes, verts, edges, inr, R } of this die (planes.length === 20 on the d20); o = the theme's sculpt options. */
export function aja(poly, o, geometry) {
  const g = new THREE.Group();
  // A continuous three-dimensional marble, refracted through the resin. It is not
  // a face texture: the cloud strata and purple folds continue through the die.
  const marble = volume(poly, geometry, `
    vec3 sampleK(vec3 q, vec3 p) {
      vec3 w = q * 1.65;
      float drift = sin(uTime * 0.19) * 0.035;
      vec3 warp = vec3(fn(w + 1.7), fn(w + 6.3), fn(w + 9.1));
      float cloud = fbm(w * 1.9 + warp * 1.5 + drift);
      float fold = sin(q.x * 5.3 + q.y * 3.4 - q.z * 2.8 + warp.x * 8.0 + cloud * 4.0);
      float purple = smoothstep(0.05, 0.65, fold);
      float pearl = smoothstep(0.34, 0.69, cloud);
      vec3 body = mix(uC2, uC0, pearl);
      body = mix(body, uC1, purple * 0.98);
      float silk = pow(max(0.0, 1.0 - abs(fold - 0.58)), 24.0);
      return body + uC3 * silk * 0.14;
    }`, o.colors || ['#fff7e7', '#26064d', '#aaa094', '#d9b56b'], o, 3,
    { transmissionScale: 0.5 });
  g.add(marble);
  // Pigment reaches the polished skin too. Patch the host's physical material so
  // the folds keep its lighting and engraving; the metal mask protects the gold.
  const tick = marble.onBeforeRender;
  const time = { value: 0 };
  marble.onBeforeRender = (...args) => {
    tick(...args); time.value = clock();
    let host = g.parent;
    while (host && !host.material) host = host.parent;
    for (const material of [host?.material].flat()) {
      if (!material || material.userData.ajaMarble) continue;
      material.userData.ajaMarble = true;
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer);
        shader.uniforms.uNoiseTex = { value: noiseTexture() };
        shader.uniforms.uAjaTime = time;
        shader.vertexShader = 'varying vec3 vAjaP;\n' + shader.vertexShader.replace('#include <begin_vertex>',
          `#include <begin_vertex>\nvAjaP = position / ${poly.R.toFixed(6)};`);
        shader.fragmentShader = `varying vec3 vAjaP; uniform float uAjaTime;\n${NOISE}\n` + shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          vec3 ajaQ = vAjaP * 1.65;
          float ajaWarp = fbm(ajaQ * 1.3 + sin(uAjaTime * 0.19) * 0.035);
          float ajaFold = sin(vAjaP.x * 5.3 + vAjaP.y * 3.4 - vAjaP.z * 2.8 + ajaWarp * 12.0);
          float ajaVein = smoothstep(0.55, 0.88, ajaFold);
          float ajaBody = 1.0;
          #ifdef USE_METALNESSMAP
            ajaBody = 1.0 - texture2D(metalnessMap, vMetalnessMapUv).b;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.012, 0.23), ajaVein * ajaBody * 0.84);
        `);
      };
      material.customProgramCacheKey = () => 'aja-marble-v1';
      material.needsUpdate = true;
    }
  };
  g.mixer = { update() {} };
  return g;
}
