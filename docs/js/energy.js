import * as THREE from '../vendor/three.module.js';
import { intensity } from './intensity.js';

// Reuse each set's palette and result rules. A damage die only holds
// energy for its own role, and a hidden result must never give a clue.
export function energyProfile(theme) {
  const fx = theme.effects;
  if (!fx?.crit && !fx?.trail) return null;
  const first = cfg => Array.isArray(cfg) ? cfg[0] : cfg;
  const rule = (cfg, fallback) => cfg && {
    dice: first(cfg).dice || ['d20'], value: first(cfg).value ?? fallback,
  };
  return {
    style: fx.trail?.style || theme.sculpt?.[0]?.kind,
    color: fx.trail?.colors?.[1] || first(fx.crit)?.colors?.[1] || theme.foreground,
    roles: [].concat(theme.role || []),
    crit: rule(fx.crit, 'max'), fumble: rule(fx.fumble, 'min'),
  };
}

function matches(rule, type, result) {
  if (result == null || !rule?.dice.includes(type)) return false;
  if (rule.value === 'max') return result === (type === 'd100' ? 9 : Number(type.slice(1)));
  if (rule.value === 'min') return result === (type === 'd100' ? 0 : 1);
  return [].concat(rule.value).includes(result);
}

// Wake the existing sculpt, keeping the full set piece for a real result.
function wake(mesh, level) {
  mesh.getObjectByName('forge-sculpt')?.traverse(({ userData: u }) => {
    u.brandFlare?.(.25*level, .16, .14);
    u.wardFlare?.(.55*level);
    u.wellPulse?.(.45*level, 1.3);
    u.gale?.surge(.45*level);
    u.oathFlare?.(.6*level, .12);
    u.nightFlare?.(.55*level);
    u.codexFlare?.(.4*level);
    u.flare?.(.45*level);
    if (level >= .5) {
      u.dunaShunt?.(.25);
      u.restart?.();
    }
  });
}

// A single thin layer per active die, sharing its geometry. The wave
// starts at the contact point and stays on that face as the die turns.
function skin(mesh, profile) {
  const flow = {
    embers: 'p.y*11.0 + 1.8*sin(p.x*8.0 + t) - 3.0*t',
    wind: 'p.x*7.0 + 2.5*sin(p.y*4.0 + t) - 2.5*t',
    sun: 'length(p.xy)*16.0 - 2.2*t',
    gold: 'p.y*10.0 - p.x*5.0 + 1.6*t',
    fireworks: 'length(p.xy)*12.0 - 2.4*t + sin(8.0*p.x)',
    ward: 'abs(p.y)*12.0 + abs(p.x)*9.0 - 1.6*t',
    clock: '12.0*atan(p.y,p.x+0.0001) - 1.8*t',
    runes: 'floor(8.0*p.z)*2.0 + 14.0*p.y - 2.0*t',
    stars: '14.0*p.x + 3.0*sin(p.z*13.0) + t',
    vortex: '4.0*atan(p.y,p.x+0.0001) + length(p.xy)*12.0 + 3.0*t',
  }[profile.style] || 'dot(p,vec3(6.0,8.0,3.0)) - 2.0*t';
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: {
      tint: { value: new THREE.Color(profile.color) }, origin: { value: new THREE.Vector3(0, 1, 0) },
      age: { value: 0 }, wave: { value: 2 }, charge: { value: 0 }, level: { value: 1 },
      bloom: globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom || { value: 0 },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 localPoint, eye, n;
      void main() {
        localPoint = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        eye = -mv.xyz;
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform vec3 tint, origin;
      uniform float age, wave, charge, level, bloom;
      varying vec3 localPoint, eye, n;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 p = normalize(localPoint);
        float t = age;
        float pattern = .5 + .5*cos(${flow});
        float rim = pow(1. - clamp(dot(normalize(n), normalize(eye)), 0., 1.), 1.6);
        float dist = length(p - origin) - 2.3*wave;
        float pulse = exp(-55.*dist*dist) * (1. - smoothstep(.35, 1., wave));
        float heat = abs(charge)*(.055 + .18*pattern*pattern + .48*rim);
        vec3 hue = charge < 0. ? vec3(.016,.009,.03) : tint;
        vec3 color = mix(hue, tint + .22, pulse);
        if (bloom > .5) color *= charge < 0. ? 0. : .045;
        gl_FragColor = vec4(color, min(.72, heat + .55*pulse)*level);
        #include <colorspace_fragment>
      }`,
  });
  const layer = new THREE.Mesh(mesh.geometry, material);
  layer.name = 'forge-energy';
  layer.scale.setScalar(1.002);
  layer.renderOrder = 20;
  layer.raycast = () => {};
  layer.layers.enableAll();
  mesh.add(layer);
  return layer;
}

export function bindEnergy(system, events, profile, readLevel = mesh => intensity(mesh, 'energy')) {
  const active = new WeakMap();
  const clear = ({ dice }) => {
    const state = active.get(dice);
    if (!state) return;
    state.layer.removeFromParent();
    state.layer.material.dispose();
    active.delete(dice);
  };
  function begin(dice) {
    const level = readLevel(dice);
    if (!level || globalThis.game?.settings?.get('core', 'photosensitiveMode') ||
        globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let state = active.get(dice);
    if (!state) {
      const layer = skin(dice, profile);
      state = { layer, u: layer.material.uniforms, remaining: 0 };
      active.set(dice, state);
    }
    state.u.level.value = level;
    return state;
  }
  system.setAnimated();
  system.on(events.SPAWN, clear);
  system.on(events.DESPAWN, clear);
  system.on(events.CLICK, ({ dice, position }) => {
    if (dice.die?.rolling) return;
    const state = begin(dice);
    if (!state || state.u.wave.value < .3) return;
    state.u.wave.value = 0;
    if (Number.isFinite(position?.z)) dice.worldToLocal(state.u.origin.value.copy(position)).normalize();
    wake(dice, state.u.level.value);
  });
  system.on(events.RESULT, ({ dice, type, result, role }) => {
    if (profile.roles.length && !profile.roles.includes(role)) return;
    const crit = matches(profile.crit, type, result);
    if (!crit && !matches(profile.fumble, type, result)) return;
    const state = begin(dice);
    if (!state) return;
    state.duration = state.remaining = crit ? 7 : 3;
    state.sign = crit ? 1 : -1;
  });
  system.on(events.FRAME, event => {
    const state = active.get(event.dice);
    if (!state) return;
    const { u } = state;
    const dt = event.delta;
    u.age.value += dt;
    u.wave.value += dt;
    u.level.value = readLevel(event.dice);
    state.remaining = Math.max(0, state.remaining - dt);
    if (event.dice.die?.rolling || !u.level.value || (!state.remaining && u.wave.value >= 1)) return clear(event);
    u.charge.value = state.remaining ? state.sign * THREE.MathUtils.smoothstep(state.remaining / state.duration, 0, .8) : 0;
  });
}
