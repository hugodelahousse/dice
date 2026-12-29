// Stored on the appearance of the rolled die, so different actors and die
// types can use different settings. Missing values keep the authored look.
export const levels = { trail: 'Trails', collision: 'Impacts', result: 'Result size', energy: 'Die reactions', ink: 'Ink shimmer' };
export function range(kind) {
  return { id: 'forge_' + kind, name: levels[kind] + ' (%)', min: 0, max: 100, step: 5, defaultValue: 100 };
}

export function intensity(mesh, kind) {
  const key = 'forge_' + kind;
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const n = Number(mesh.die?.appearance?.systemSettings?.[key] ?? material?.userData?.forgeLevels?.[key] ?? 100);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n / 100)) : 1;
}
