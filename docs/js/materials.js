// Physical material settings for each Dice So Nice material name (shared by the preview and the export).
export const MATERIAL_PRESETS = {
  plastic: { roughness: 0.5, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.4 },
  metal: { roughness: 0.42, metalness: 0.7 },
  glass: { roughness: 0.04, metalness: 0, clearcoat: 1 },
  wood: { roughness: 0.85, metalness: 0 },
  chrome: { roughness: 0.06, metalness: 1 },
  stone: { roughness: 0.95, metalness: 0 },
  velvet: { roughness: 1, metalness: 0, sheen: 1, sheenRoughness: 0.5 },
  resin: { roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 },
  frosted: { roughness: 0.65, metalness: 0 },
  pristine: { roughness: 0.14, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.08 },
  iridescent: { roughness: 0.22, metalness: 0.15, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 800], clearcoat: 0.6 },
};
