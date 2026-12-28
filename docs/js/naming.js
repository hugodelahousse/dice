// Names the previewer shows and the exporter writes, kept out of export-dsn.js so the previewer loads the exporter
// only when someone exports.

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-dice';
/** The Foundry module id a single theme exports as (and its release manifest is named after). */
export const moduleIdFor = (theme) => slug(theme.id || theme.name) + '-dice';

/**
 * Daggerheart (the Foundryborne system) rolls a Hope d12 and a Fear d12 and tells Dice So Nice the outcome through
 * its own effect trigger rather than a die result: both dice carry "critical" when they match, otherwise the higher
 * one carries "hope" or "fear". Effect lines name the trigger as their die type: { diceType: trigger, onResult: [result] }.
 */
export const DUALITY = { system: 'daggerheart', trigger: 'daggerheart-duality-trigger', critical: 'critical', hope: 'hope', fear: 'fear' };

/** A duality roll's outcome: 'critical' (matching dice), 'hope' or 'fear' (the higher die); null until both landed. */
export function dualityOutcome(hope, fear) {
  if (hope == null || fear == null) return null;
  return hope === fear ? DUALITY.critical : hope > fear ? DUALITY.hope : DUALITY.fear;
}

/**
 * "With Hope" / "with Fear": small effects on the higher die of nearly every duality roll. Only sets designed for
 * Daggerheart have them (`effects.hope` / `effects.fear`); other sets play nothing there.
 */
export const outcomeEffect = (theme, result) => theme?.effects?.[result] || null;

/**
 * A set's look for its Hope or Fear die (theme.duality.hope / .fear: fields that replace the set's own), as a theme
 * of its own with id `<set id>-<side>`; null when the set has none (that die looks like the rest of the set).
 * Effects stay the set's: whichever die plays them, they're the same set's.
 */
export function dualityLook(theme, side) {
  const over = theme?.duality?.[side];
  if (!over) return null;
  const { duality, ...base } = theme;
  return { ...base, ...over, id: `${theme.id || slug(theme.name)}-${side}`, name: over.name || `${theme.name} — ${side === 'hope' ? 'Hope' : 'Fear'} die`, effects: theme.effects };
}

/** A character crit (a natural 20 set piece, not an elemental set's max damage) also plays on a duality critical. */
export function isDualityCrit(theme) {
  const cfg = theme?.effects?.crit;
  return !!cfg && ![].concat(theme.role || []).length && effectLabel(Array.isArray(cfg) ? cfg[0] : cfg, 'crit') === 'Crit';
}

/** What players call an effect: "Crit" on a natural 20, "Max damage" when it fires on the top face of damage dice. */
export function effectLabel(cfg, kind) {
  const dice = cfg?.dice || ['d20'], v = cfg?.value ?? (kind === 'crit' ? 'max' : 'min');
  if (kind === 'crit' && v === 'max' && !(dice.length === 1 && dice[0] === 'd20')) return 'Max damage';
  return kind === 'crit' ? 'Crit' : 'Fumble';
}
