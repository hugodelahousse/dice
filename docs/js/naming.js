// Names the previewer shows and the exporter writes, kept out of export-dsn.js so the previewer loads the exporter
// only when someone exports.

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-dice';
/** The Foundry module id a single theme exports as (and its release manifest is named after). */
export const moduleIdFor = (theme) => slug(theme.id || theme.name) + '-dice';

/** What players call an effect: "Crit" on a natural 20, "Max damage" when it fires on the top face of damage dice. */
export function effectLabel(cfg, kind) {
  const dice = cfg?.dice || ['d20'], v = cfg?.value ?? (kind === 'crit' ? 'max' : 'min');
  if (kind === 'crit' && v === 'max' && !(dice.length === 1 && dice[0] === 'd20')) return 'Max damage';
  return kind === 'crit' ? 'Crit' : 'Fumble';
}
