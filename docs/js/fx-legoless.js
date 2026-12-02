// =====================================================================================================
// LEGOLESS: crit / fumble set pieces for the Legoless set. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.flash, this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// buildWarhammer, buildRapier, mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a
// cycle): only touch fxKit inside the methods, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';

export const fxLegoless = {
};
