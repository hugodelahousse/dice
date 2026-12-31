// Temple marble. Sample the same folded strata on every face, including the bevels.
import * as THREE from '../vendor/three.module.js';
import { skin } from './matter.js';

const MARBLE = `
  uniform vec3 uVein, uMetal;
  uniform float uJudgment, uSeedStone, uDescent, uVeinWidth;
  void main(){
    vec3 p = vP / uR + uSeedStone;
    float cloud = fbm(p * 2.3);
    float flakes = fn(p * 78.);
    float grain = .62 * flakes + .38 * fn(p * 161.);
    float fold = dot(p, vec3(1.05, -.62, .46)) + 1.95 * (cloud - .5)
               + .34 * fbm(p * 11.) + .056 * grain;
    // One broad band of smoky inclusions, branching calcite seams and fine iron deposits.
    // Narrow the mineral deposits independently of the stone's cloud and grain.
    float d = abs(fract(fold) - .5) / uVeinWidth;
    float fault = fbm(p * 4. + 5.);
    float fork = abs(fract(fold + .86 * (fault - .5)) - .5) / uVeinWidth;
    float hair = abs(fract(fold - .37 * fault + .06) - .5) / uVeinWidth;
    float seam = exp(-d * mix(10., 46., fault)) * smoothstep(.16,.52,fn(p * 3.));
    float branch = exp(-35.*fork) * smoothstep(.28,.62,cloud);
    float ore = smoothstep(.38,.67,fn(p * 3. + 2.)) * exp(-55. * hair);
    float stone = .19 * smoothstep(.39,.74,cloud) + .21 * (grain - .35);
    float deposits = .24 * exp(-8.*d) + .48 * seam + .35 * branch + .16 * exp(-32.*hair) + .48*ore;
    float light = pow(max(0., cos(fold * 2. + p.y * 5. - uTime * 1.55)), 12.);
    float heat = uJudgment * (.88*seam + .65*branch + .4*ore);
    vec3 tint = mix(uVein, uMetal * (1. + light * 1.8), ore);
    vec3 normal = normalize(vWN);
    float sparkle = smoothstep(.76,.91,grain) * pow(abs(dot(normal,vWV)), 5.);
    tint += vec3(.84,.79,.71)*sparkle + vec3(1.45,.89,.32) * heat;
    // Ease the pattern over the middle of each face so the engraved value reads.
    float centre = length(cross(uWRot * (vP/uR), normal));
    float strength = .48 + .52 * smoothstep(.11,.40,centre);
    float alpha = clamp(stone + uVeinWidth * deposits + heat, 0., .78) * strength;
    // The lower facets lose the table light first as the stone passes the lip.
    float shade = smoothstep(.04,.84,uDescent*1.4 - .28*(uWRot*vP).y/uR);
    shade *= smoothstep(0.,.15,uDescent);
    float rim = pow(1.-abs(dot(normal,vWV)),2.);
    tint = mix(tint,vec3(.012,.01,.014)+rim*vec3(.49,.29,.09),shade);
    gl_FragColor = vec4(tint, mix(alpha,.97,shade));
  }`;

export function hades(poly, o, geometry) {
  const g = new THREE.Group();
  const gold = o.gold || '#d8a452';
  const heat = { value: 0 }, depth = { value: 0 };
  const stone = skin(poly, geometry, MARBLE, {
    uVein: { value: new THREE.Color(o.vein || '#37323a') },
    uVeinWidth: { value: Math.max(.01, o.veinWidth ?? 1) },
    uMetal: { value: new THREE.Color(gold) },
    uSeedStone: { value: poly.planes.length * .73 },
    uJudgment: heat, uDescent: depth,
  });
  g.userData.hadesHeat = (value, fall = 0) => { heat.value = value; depth.value = fall; };
  g.add(stone);
  return g;
}
