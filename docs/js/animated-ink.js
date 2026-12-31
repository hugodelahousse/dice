import { range } from './intensity.js';

// Die-local coordinates keep the sheen attached to the engraving during a throw.
// The exported DiceLabelInk and the browser compile the same function.
const patterns = {
  ember: 'sin(20.0*p.y - 2.8*t + 1.7*sin(13.0*p.x + t) + sin(19.0*p.z - 1.9*t))',
  pearl: 'sin(7.0*axis + 2.4*dot(info.view,info.normal) - 1.3*t + sin(6.0*p.z + t))',
  astral: 'sin(23.0*axis + 1.3*t) * sin(31.0*(p.x-p.z) - 0.9*t)',
  rune: 'cos(16.0*axis - 1.7*t + floor(10.0*(p.z-p.y))*1.4)',
  gale: 'sin(16.0*axis - 2.5*t + 1.2*sin(9.0*p.y + 2.0*t))',
  sun: 'cos(19.0*length(p.xy) - 2.1*t + 4.0*p.z)',
  chrono: 'cos(3.0*atan(p.y,p.x + 0.0001) - 2.0*t + p.z)',
  gold: 'cos(11.0*axis + 1.6*dot(info.view,info.normal) - 1.8*t)',
};

function inkShader(cfg) {
  const color = /^#[0-9a-f]{6}$/i.test(cfg.color) ? cfg.color : '#ffffff';
  const rgb = color.slice(1).match(/../g).map(c => Math.pow(parseInt(c, 16) / 255, 2.2).toFixed(5));
  const speed = Number.isFinite(cfg.speed) ? Math.max(0, Math.min(4, cfg.speed)) : 1;
  const pattern = Object.hasOwn(patterns, cfg.style) ? patterns[cfg.style] : patterns.pearl;
  return `uniform float forgeInkPercent;
  void diceInk(inout DiceInk ink, in DiceInkInfo info) {
    vec3 p = info.position;
    float axis = dot(p, vec3(0.81,0.49,-0.32));
    float t = info.time * ${speed.toFixed(3)};
    float wave = ${pattern};
    float shine = smoothstep(0.22, 0.98, wave) * clamp(forgeInkPercent * 0.01, 0.0, 1.0);
    ink.color = mix(ink.color, vec3(${rgb.join(',')}), 0.51 * shine);
    ink.roughness = mix(ink.roughness, 0.16, 0.73 * shine);
    ${cfg.style === 'gold' ? 'ink.metalness *= 1.0 - 0.30 * shine;' : ''}
  }`;
}

export function registerInk(dice3d, DiceLabelInk, id, name, cfg) {
  const ink = new DiceLabelInk(id, name, 'Dice Forge').setAnimated().setShader(inkShader(cfg));
  ink.addSettingRange({ ...range('ink'), uniform: 'forgeInkPercent' });
  dice3d.addLabelInk(ink);
  return id;
}

// The browser has one texture for the entire die. Restrict the ink to the
// separately drawn type, leaving the enamel, borders and custom art intact.
export function applyInk(material, cfg, mask, settings) {
  if (!cfg || !mask) return;
  const glsl = typeof cfg === 'string' ? cfg : inkShader(cfg);
  const texture = new material.map.constructor(mask);
  material.addEventListener('dispose', () => texture.dispose());
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + glsl;
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.forgeInkMask = { value: texture };
    shader.uniforms.forgeInkPercent = { get value() { return settings?.forge_ink ?? 100; } };
    shader.uniforms.forgeInkTime = { get value() { return performance.now() / 1000; } };
    shader.vertexShader = 'varying vec3 forgeInkPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nforgeInkPosition = position;');
    shader.fragmentShader = `
      varying vec3 forgeInkPosition;
      uniform sampler2D forgeInkMask;
      uniform float forgeInkTime;
      struct DiceInk { vec3 color; float metalness; float roughness; float clearcoat; float glow; };
      struct DiceInkInfo { float label; vec3 position; vec3 normal; vec3 view; float time; };
      ${glsl}
    ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      float coverage = texture2D(forgeInkMask, vMapUv).r;
      if (coverage > 0.0) {
        DiceInk ink = DiceInk(diffuseColor.rgb, metalnessFactor, roughnessFactor, 0.0, 0.0);
        diceInk(ink, DiceInkInfo(coverage, normalize(forgeInkPosition), normal, normalize(vViewPosition), forgeInkTime));
        diffuseColor.rgb = mix(diffuseColor.rgb, ink.color, coverage);
        roughnessFactor = mix(roughnessFactor, ink.roughness, coverage);
        metalnessFactor = mix(metalnessFactor, ink.metalness, coverage);
      }`);
  };
}
