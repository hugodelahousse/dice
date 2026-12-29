// Dice Forge's stand-in for Dice So Nice's DiceFactory: builds the dice of a loaded pack the way Dice So Nice
// does in Foundry, so the pack's own code (its spawn listener, sculpt.decorate, processMaterial callbacks,
// glass depth conversion, onBeforeRender hooks) runs on the same kind of mesh as at the table:
//
// - geometry baked at Dice So Nice's world size for the board scale (no mesh scale; root groups unscaled too),
//   circumradius per shape measured from Dice So Nice's own models (radius = DSN_RADIUS[shape] × baseScale)
// - one material per die type, cached per scope / type / set (shared by every die of that type, as in Dice So Nice)
// - for a physical base, a MeshPhysicalMaterial with the registered options,
//   then the pack's processMaterial callbacks, then Dice So Nice's shader hook replaces onBeforeCompile
// - every die on every layer (it takes part in the glow pass), materials transparent, emissive as Dice So Nice sets it
//
// Written from Dice So Nice's observable behaviour (and its documented API), not from its code. What is still
// approximate is listed in README.md (Foundry parity).
import * as THREE from '../../vendor/three.module.js';
import { getDieGeometry, getRenderGeometry, bevelFor, SHAPES } from '../geometry.js';
import { renderAtlas, shapeOf, normalizeTheme, loadThemeAssets } from '../faces.js';
import { numeralMask } from '../sculpt.js';
import { applyInk } from '../animated-ink.js';
import { MATERIAL_PRESETS } from '../materials.js';

/** Circumradius of Dice So Nice's dice models per unit of baseScale (measured; d6 edge = 1.042 × baseScale). */
export const DSN_RADIUS = { d2: 0.909, d4: 1.161, d6: 0.878, d8: 0.978, d10: 0.877, d12: 0.891, d14: 0.873, d16: 0.788, d20: 0.985, d24: 0.936, d30: 1.068 };
/**
 * Dice So Nice's own numeral size per die type: its defaults, which a colorset's fontScale replaces (not multiplies).
 * Dice Forge's fontScale is relative to its own sizes, so the two convert through these.
 */
export const DSN_FONT_SCALE = { d4: 1, d6: 1.3, d8: 1.1, d10: 1, d12: 1.1, d20: 1, d100: 0.75 };
/** Dice So Nice's d6 edge per unit of baseScale. */
export const DSN_D6_EDGE = 1.042;
/** Its default (and initial) baseScale, before the board computes one from the screen: a 16 mm d6. */
export const TARGET_D6_EDGE_METERS = 0.016;
/** Board scale with "autoscale" on (the default): the canvas diagonal, 0.32 mm per pixel, over 13. */
export const autoBaseScale = (widthPx, heightPx) => (Math.hypot(widthPx, heightPx) * (TARGET_D6_EDGE_METERS / 50)) / 13;

// Dice So Nice's material bases with "realistic lighting" (bump mapping) on, the default from performance mode
// "medium" up. Packs registered by Dice Forge use "pristine"; the others approximate its PBR maps with our presets.
const BASE = {
  pristine: { type: 'physical', options: { metalness: 0, roughness: 0.8, clearcoat: 1, clearcoatRoughness: 0.1 } },
};
const GLASSY = new Set(['glass', 'resin', 'frosted']);

export class DiceFactoryStandIn {
  constructor(dice3d) {
    this.dice3d = dice3d;
    this.systems = dice3d.systems;
    this.baseScale = TARGET_D6_EDGE_METERS;
    // Dice So Nice's quality defaults for performance mode "high" (Foundry's default on a desktop GPU)
    this.realisticLighting = true;
    this.advancedGlass = true;
    this.glow = true;
    this.aa = 'msaa';
    this.shadows = true;
    this.baseMaterialCache = {};
    this.geometries = {};
    this._themes = new Map();
    this.created = 0;
  }

  setScale(scale) { this.baseScale = scale; }

  /** The Dice Forge theme a pack's registrations describe (labels, colours, font): what we draw the faces from. */
  async _theme(system) {
    if (!this._themes.has(system)) this._themes.set(system, (async () => {
      const t = normalizeTheme(this.dice3d.themeFor(system));
      return { theme: t, assets: await loadThemeAssets(t, location.href) };
    })());
    return this._themes.get(system);
  }

  _geometry(shape, bevel, scale) {
    const key = shape + bevel + scale;
    if (!this.geometries[key]) {
      const k = (DSN_RADIUS[shape] * scale) / SHAPES[shape].radius;
      this.geometries[key] = getRenderGeometry(shape, bevel).clone().scale(k, k, k);
    }
    return this.geometries[key];
  }

  _material(t, assets, type, edge) {
    let custom = this.dice3d.materials.get(t.material);
    if (custom && (!this.realisticLighting || (custom.translucent && !this.advancedGlass))) {
      t = { ...t, material: custom.fallback };
      custom = null;
    }
    const base = custom?.base || BASE[t.material] || (this.advancedGlass && GLASSY.has(t.material)
      ? { type: 'physical', options: { ...MATERIAL_PRESETS[t.material], transmission: 1, ior: 1.49, thickness: TARGET_D6_EDGE_METERS * 1.2, attenuationDistance: TARGET_D6_EDGE_METERS * 1.2, side: THREE.DoubleSide } }
      : { type: 'standard', options: (({ roughness, metalness }) => ({ roughness, metalness }))(MATERIAL_PRESETS[t.material] || MATERIAL_PRESETS.plastic) });
    const opts = { ...base.options };
    const mat = base.type === 'physical' ? new THREE.MeshPhysicalMaterial(opts) : new THREE.MeshStandardMaterial(opts);
    if (edge) {
      mat.color = new THREE.Color(String(edge).slice(0, 7));
    } else {
      const { map, emissive, bump, ink } = renderAtlas(t, assets, t.__geo, type, 256);
      const tex = new THREE.CanvasTexture(map);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 16;
      mat.map = tex;
      if (ink) mat.userData.inkMask = ink;
      // Approximate native opaque labels on translucent physical materials.
      if (custom?.translucent && mat.isMeshPhysicalMaterial) mat.transmissionMap = numeralMask(tex, t.background, t.foreground);
      if (bump) { const b = new THREE.CanvasTexture(bump); mat.bumpMap = b; mat.bumpScale = (typeof t.engrave === 'object' && t.engrave.depth) || 1.5; }
      // Dice So Nice always gives dice an emissive map; the colour is black unless the preset has one, and with
      // realistic lighting it ends up as the hex's sRGB components read as linear (brighter than the same hex
      // elsewhere in three.js)
      const et = emissive ? new THREE.CanvasTexture(emissive) : null;
      if (et) { et.colorSpace = THREE.SRGBColorSpace; mat.emissiveMap = et; }
      const preset = t.__preset;
      if (preset?.emissive) {
        mat.emissive = new THREE.Color(preset.emissive);
        if (this.realisticLighting) mat.emissive.convertLinearToSRGB();
        mat.emissiveIntensity = preset.emissiveIntensity ?? 1;
      } else mat.emissive = new THREE.Color(0x000000);
    }
    mat.opacity = 1;
    mat.transparent = !custom?.translucent && !(this.advancedGlass && GLASSY.has(t.material) && !BASE[t.material]);
    mat.depthTest = true;
    return mat;
  }

  /** Dice So Nice's shader hook: selective bloom, then the dice system's beforeShaderCompile callbacks. */
  _shaderHook(material) {
    const uniforms = this.dice3d.uniforms;
    const systems = this.systems;
    return function (shader) {
      if (this.emissive !== undefined) {
        shader.uniforms.globalBloom = uniforms.globalBloom;
        shader.fragmentShader = 'uniform float globalBloom;\n' + shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
          if (globalBloom > 0.5) {
            #ifdef USE_EMISSIVEMAP
              gl_FragColor.rgb = emissiveColor.rgb * emissive * totalEmissiveRadiance;
            #else
              gl_FragColor.rgb = vec3(0.0);
            #endif
          }`);
      }
      const sys = this.userData.system && systems.get(this.userData.system);
      sys?.beforeShaderCompile?.(shader, this);
    }.bind(material);
  }

  /**
   * Build a die like Dice So Nice's DiceFactory.create(scopedTextureCache, type, appearance): a Mesh at world size,
   * its materials run through the set's processMaterial callbacks. Packs wrap this method to dress the dice.
   */
  async create(scopedTextureCache, type, appearance = {}) {
    const system = appearance.system || 'standard';
    const sys = this.systems.get(system);
    if (!sys) return null;
    const preset = this.dice3d.presets.find((p) => p.system === system && p.type === type);
    if (!preset) return null;
    const { theme, assets } = await this._theme(system);
    const shape = shapeOf(type);
    if (!SHAPES[shape]) return null;
    const scope = scopedTextureCache?.type || 'board';
    const scale = scope === 'board' || scope === 'persistent' ? this.baseScale : this.baseScale * 1.2;
    const geometry = this._geometry(shape, bevelFor(theme), scale);
    const key = scope + type + system + (sys.getCacheString?.(appearance.systemSettings) ?? '');
    let mats = this.baseMaterialCache[key];
    if (!mats) {
      const t = { ...theme, __geo: getDieGeometry(shape), __preset: preset };
      const edge = theme.edge && theme.edge !== 'none' ? theme.edge : (Array.isArray(theme.background) ? theme.background[0] : theme.background);
      mats = [this._material(t, assets, type, null), this._material(t, assets, type, edge)];
      for (const m of mats) {
        sys.processMaterial(type, m, appearance);
        m.onBeforeCompile = this._shaderHook(m); // set after processMaterial, as Dice So Nice does
        applyInk(m, theme.dsn.inkShader, m.userData.inkMask, appearance.labelInkSettings);
        delete m.userData.inkMask;
      }
      this.baseMaterialCache[key] = mats;
    }
    const mesh = new THREE.Mesh(geometry, mats);
    mesh.layers.enableAll();
    mesh.castShadow = this.shadows;
    mesh.result = null;
    mesh.shape = shape;
    mesh.options = { secret: false, owner: globalThis.game?.user?.id };
    this.created++;
    return mesh;
  }

  disposeCachedMaterials() {
    for (const mats of Object.values(this.baseMaterialCache)) for (const m of mats) { m.map?.dispose(); m.emissiveMap?.dispose(); m.bumpMap?.dispose(); m.dispose(); }
    this.baseMaterialCache = {};
    this._themes.clear();
  }
}
