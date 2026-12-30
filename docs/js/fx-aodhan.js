// Aodhán's duality effects. All distances are measured in die radii.
import * as THREE from '../vendor/three.module.js';
import { clamp01, rand, glowMat, screenUp, logDepthShader, FX_NOISE } from './fx3d.js';
import { lightBlend } from './particles.js';

const V = THREE.Vector3;
const smooth = t => { const x = clamp01(t); return x * x * (3 - 2 * x); };

// A wing's leading spar, long cells and cross veins. The membrane is bowed
// in depth below, with the trailing edge flexing as the spar lifts.
let membrane;
function wingMap() {
  if (membrane) return membrane;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const contour = new Path2D('M5 178 Q94 74 259 34 C442 -10 531 41 491 116 C460 177 369 226 269 224 Q107 222 5 178Z');
  const wash = ctx.createLinearGradient(20, 165, 473, 72);
  wash.addColorStop(0, '#ff8e1dbd');
  wash.addColorStop(.48, '#ffb33665');
  wash.addColorStop(.84, '#ffda794a');
  wash.addColorStop(1, '#fff0b5ad');
  ctx.fillStyle = wash;
  ctx.fill(contour);
  ctx.strokeStyle = '#ffdd88';
  ctx.lineWidth = 6;
  ctx.stroke(contour);
  ctx.clip(contour);
  ctx.lineWidth = 4;
  ctx.stroke(new Path2D('M4 178Q185 70 370 47L510 63M4 178L186 124L345 101L445 117L491 116M4 178L159 161L275 168L367 191L395 212M4 178Q155 201 269 224M186 124L213 82L286 18M345 101L370 47L423 8M159 161L186 124M275 168L301 107M367 191L398 109.5M445 117L470 58'));
  ctx.strokeStyle = '#fff4cade';
  ctx.lineWidth = 2.5;
  ctx.stroke(new Path2D('M84 154L99 174L138 201M159 161L204 212M217 164L240 116L221 75M275 168L300 225M345 101L315 67L332 8M398 109.5L414 52M367 191L348 225M445 117L414 168L434 185M301 107L272 62M510 88L459 84'));
  membrane = new THREE.CanvasTexture(canvas);
  membrane.colorSpace = THREE.SRGBColorSpace;
  return membrane;
}

function frame(fx, mesh) {
  const up = screenUp(fx.camera), right = new V(-up.z, 0, up.x);
  const pos = fx.local(mesh);
  const geo = mesh.geometry;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const relative = fx.scene.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const scale = relative.getMaxScaleOnAxis();
  const r = geo.boundingSphere.radius * scale;
  return { pos, r, up, right, mesh, scale, relative };
}

// A narrow band of light crossing the facets. Use a copy so early stage
// disposal never releases the die's geometry or alters another die's finish.
function sweep(fx, f, start, duration, color) {
  const { scale, r, up } = f;
  const mat = lightBlend(logDepthShader({
    transparent: true, depthWrite: false,
    uniforms: { uTint: { value: new THREE.Color(color) }, uAge: { value: 0 },
      uUp: { value: up.clone().multiplyScalar(scale / r) } },
    vertexShader: `varying float h; varying float edge; uniform vec3 uUp;
      void main(){
        h = dot(mat3(modelMatrix) * position, uUp) / length(modelMatrix[0].xyz);
        edge = 1.0 - abs(normalize(normalMatrix * normal).z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying float h; varying float edge; uniform float uAge; uniform vec3 uTint;
      void main(){
        float d = h - mix(-1.45,1.45,uAge);
        float light = exp(-d*d*7.) + 0.22*exp(-d*d*220.);
        gl_FragColor = vec4(uTint, (0.18 + 0.88*edge)*light*sin(uAge*3.14159));
      }`,
  }));
  skin(fx, f, mat, start, duration);
}

// Verdigris forms in patches on the metal. Sample the existing engraving
// mask so that the silver numbers stay clean as the bronze tarnishes.
function oxidize(fx, f, colors) {
  const body = Array.isArray(f.mesh.material) ? f.mesh.material[0] : f.mesh.material;
  // The live normal atlas carries the ink in alpha. Forge's bump atlas
  // instead has white metal and dark engravings.
  const labels = body.userData.forgeHammer && body.normalMap;
  const mat = logDepthShader({
    transparent: true, depthWrite: false,
    defines: labels ? { LABEL_ALPHA: 1 } : body.bumpMap ? { ENGRAVED: 1 } : {},
    uniforms: {
      uAge: { value: 0 }, uScale: { value: f.scale / f.r },
      uMask: { value: labels || body.bumpMap || body.map }, uDeep: { value: new THREE.Color(colors[0]) },
      uMint: { value: new THREE.Color(colors[1]) },
    },
    vertexShader: `varying vec3 p; varying vec3 n; varying vec2 tile; uniform float uScale;
      void main(){
        p = position * uScale;
        n = normalize(normalMatrix * normal);
        tile = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec3 p; varying vec3 n; varying vec2 tile;
      uniform float uAge; uniform vec3 uDeep, uMint; uniform sampler2D uMask;
      ${FX_NOISE}
      void main(){
        float flecks = fn(p * 51.);
        float crust = fbm(p * 6.) * .76 + flecks * .24;
        float field = fbm(p * 2.6 + 3.2) * .54 + crust * .46;
        float age = smoothstep(0.,.46,uAge) * (1. - smoothstep(.64,1.,uAge));
        float growth = field + age * .73 - 1.04;
        float cover = smoothstep(-.09,.06,growth);
        vec4 mask = texture2D(uMask,tile);
        #ifdef LABEL_ALPHA
          cover *= 1. - smoothstep(.03,.45,mask.a);
        #elif defined(ENGRAVED)
          cover *= smoothstep(.45,.94,mask.r);
        #else
          // Basic lighting only supplies the bronze and silver face colours.
          cover *= 1. - smoothstep(.3,.7,mask.b);
        #endif
        vec3 oxide = mix(uDeep, uMint, smoothstep(.32,.75,crust));
        vec3 copper = mix(vec3(.052,.014,.006), vec3(.37,.10,.036), flecks);
        vec3 colour = mix(copper, oxide, smoothstep(-.01,.16,growth));
        float diffuse = .52 + .58 * max(0.,dot(normalize(n),normalize(vec3(-.6,.7,.65))));
        gl_FragColor = vec4(colour * diffuse, cover * .94);
        #include <colorspace_fragment>
      }`,
  });
  skin(fx, f, mat, 0, 1.65);
}

function skin(fx, f, mat, start, duration) {
  const { mesh } = f;
  const shell = new THREE.Mesh(mesh.geometry.clone(), mat);
  shell.visible = false;
  fx.scene.add(shell);
  fx.task(start, duration, p => {
    // Dice can still be rolling or dragged after the outcome fires.
    mesh.updateWorldMatrix(true, false);
    fx.scene.updateWorldMatrix(true, false);
    f.relative.copy(fx.scene.matrixWorld).invert().multiply(mesh.matrixWorld)
      .decompose(shell.position, shell.quaternion, shell.scale);
    shell.scale.multiplyScalar(1.002);
    shell.visible = true;
    mat.uniforms.uAge.value = p;
  }, () => fx.remove(shell));
}

function sparks(fx, f, colors, count, start, span) {
  for (let i = 0; i < count; i++) fx.at(start + rand(0, span), () => {
    const a = rand(0, Math.PI * 2), side = Math.cos(a), rise = Math.sin(a);
    const point = fx.local(f.mesh).addScaledVector(f.right, side * f.r * .84).addScaledVector(f.up, rise * f.r * .84);
    const v = f.right.clone().multiplyScalar(side * rand(.4, 1.6) * f.r)
      .addScaledVector(f.up, (rise * .6 + rand(.6, 1.9)) * f.r);
    fx.particles.glow.spawn({ x: point.x, y: point.y + f.r * .45, z: point.z,
      vx: v.x, vy: f.r, vz: v.z, color: fx.particles.color(colors),
      size: rand(.055, .15) * f.r, life: rand(.35, .8), gravity: -1.6 * f.r, drag: 1, twinkle: .6 });
  });
}

function hopeGlow(fx, f) {
  // A soft spill beyond the amber shell, with the brightest light inside the gem.
  const halo = fx.sprite('glow', '#ffb539', { additive: true, depthTest: false });
  halo.material.color.set('#ffcf75');
  halo.material.opacity = 0;
  fx.task(0, 1.38, p => {
    const heat = smooth(p / .27) * (1 - smooth((p - .46) / .54));
    fx.local(f.mesh, halo.position.set(0, 0, 0));
    const size = f.r * (2.1 + heat * 1.7);
    halo.scale.set(size, size, 1);
    halo.material.opacity = .27 * heat;
  }, () => fx.remove(halo));
}

function unfurl(fx, f, sides, start, crit) {
  fx.at(start, () => f.mesh.traverse(o => o.userData.ignite?.(!crit)));
  const group = new THREE.Group();
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, new V(0, 1, 0)));
  group.scale.setScalar(f.r);
  group.visible = false;
  fx.scene.add(group);
  const wings = [];
  for (const side of sides) for (const lower of [false, true]) {
    const length = (lower ? .87 : 1.26) * (crit ? 1.85 : 1);
    const geo = new THREE.PlaneGeometry(1, 1, 18, 8);
    const points = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < points.count; i++) {
      const x = uv.getX(i), y = uv.getY(i) - .3;
      points.setXYZ(i, x * length, y * length * (lower ? .65 : .52), .14 * Math.sin(x * Math.PI) - .13 * y * y);
    }
    const mat = lightBlend(new THREE.MeshBasicMaterial({ map: wingMap(), transparent: true,
      side: THREE.DoubleSide, depthWrite: false, opacity: 0 }));
    const wing = new THREE.Mesh(geo, mat);
    wing.position.set(side * .71, lower ? -.17 : .09, .05);
    wing.scale.set(side, lower ? -1 : 1, 1);
    group.add(wing);
    wings.push({ wing, lower, side });
  }
  fx.task(start, crit ? 2.05 : 1.38, p => {
    fx.local(f.mesh, group.position.set(0, 0, 0));
    group.visible = true;
    for (const { wing, lower, side } of wings) {
      const open = smooth((p - (lower ? .075 : 0)) / .25);
      const close = smooth((p - .65) / .35);
      const beat = Math.sin(p * (crit ? 27 : 18) + (lower ? .65 : 0));
      wing.rotation.order = 'ZYX';
      wing.rotation.z = side * (lower ? -1 : 1) * (.95 - open * (lower ? .5 : .68) + close * .35);
      wing.rotation.y = side * (1.46 * (1 - open) + beat * .29 + close * .8);
      wing.rotation.x = beat * .35;
      wing.material.opacity = open * (1 - close) * (crit ? .98 : .88);
    }
  }, () => fx._disposeGroup(group));
}

// In the preview use the exact pool group. At the table the module registers
// the two finishes under paired system IDs. Never connect unrelated sets.
function partner(fx, dualityCritical) {
  const die = fx.die, local = die.userData.die;
  const id = die.die?.appearance?.system;
  if (!local?.duality && (!id || !dualityCritical)) return null;
  const other = id?.endsWith('-fear') ? id.slice(0, -5) : id + '-fear';
  let found = null;
  fx.scene.parent.traverseVisible(o => {
    if (found || !o.isMesh || o === die) return;
    const d = o.userData.die;
    if (local?.duality ? d?.duality && d.duality !== local.duality && d.group === local.group
      : o.die?.appearance?.system === other && o.die.result === die.die.result) found = o;
  });
  return found;
}

function weave(fx, a, b) {
  const gap = a.pos.distanceTo(b.pos);
  if (gap <= a.r + b.r) return;
  const axis = b.pos.clone().sub(a.pos).normalize();
  const across = new V(-axis.z, 0, axis.x).normalize();
  for (const sign of [-1, 1]) {
    const points = [];
    for (let i = 0; i <= 48; i++) {
      const p = i / 48;
      points.push(a.pos.clone().addScaledVector(axis, a.r * .85 + p * (gap - (a.r + b.r) * .85))
        .addScaledVector(across, sign * a.r * .21 * Math.sin(p * Math.PI * 2)));
    }
    const thread = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, .018 * a.r, 5),
      glowMat(sign > 0 ? '#ffd173' : '#a9f2e7', 0));
    fx.scene.add(thread);
    fx.task(.12, 1.52, p => {
      const end = Math.round(48 * smooth(p / .32)), begin = Math.round(48 * smooth((p - .64) / .36));
      thread.geometry.setDrawRange(begin * 30, (end - begin) * 30);
      thread.material.opacity = smooth(p * 10) * (1 - smooth((p - .7) / .3));
    }, () => fx.remove(thread));
  }
}

// Tapered rays radiate out from the strike. Leave space toward the other
// die so that even a close pair keeps both results clear.
function starburst(fx, f, other) {
  const toward = other && other.pos.clone().sub(f.pos).normalize();
  const vertices = [], colors = [];
  for (let i = 0; i < 52; i++) {
    const a = (i + rand(-.4, .4)) * Math.PI / 26;
    const dir = new V(Math.cos(a), 0, Math.sin(a));
    if (toward && toward.dot(dir) > .78) continue;
    const edge = new V(-dir.z, 0, dir.x).multiplyScalar(rand(.009, .046));
    const tip = dir.clone().multiplyScalar(rand(1.4, i % 4 ? 2.3 : 3.35));
    const root = dir.multiplyScalar(.91);
    vertices.push(...root.clone().add(edge).toArray(), ...root.sub(edge).toArray(), ...tip.toArray());
    colors.push(1, .56, .11, 1, .86, .52, 0, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = glowMat('#ffffff', 0);
  mat.side = THREE.DoubleSide;
  mat.vertexColors = true;
  const rays = new THREE.Mesh(geo, mat);
  fx.scene.add(rays);
  fx.task(.8, 1.1, p => {
    fx.local(f.mesh, rays.position.set(0, 0, 0));
    rays.scale.setScalar(f.r * (.86 + .34 * (1 - (1 - p) ** 3)));
    rays.rotation.y = .13 * p;
    mat.opacity = smooth(p * 6) * (1 - p) ** 2;
  }, () => fx.remove(rays));
}

export class FxAodhan {
  _aodhanWings(pos, c) {
    const f = frame(this, this.die);
    hopeGlow(this, f);
    sweep(this, f, 0, 1.05, c.colors[0]);
    unfurl(this, f, [-1, 1], 0, false);
    sparks(this, f, c.colors, 13, .25, .55);
  }

  _aodhanSnap(pos, c) {
    const f = frame(this, this.die);
    oxidize(this, f, c.colors);
  }

  _aodhanAccord(pos, c) {
    const a = frame(this, this.die), other = partner(this, c.dualityCritical);
    const b = other && frame(this, other);
    if (b) weave(this, a, b);
    for (const f of b ? [a, b] : [a]) {
      const sign = b ? Math.sign(f.pos.clone().sub(f === a ? b.pos : a.pos).dot(f.right)) || 1 : 1;
      sweep(this, f, 0, .8, '#ff9d35');
      sweep(this, f, .76, 1.35, '#ffe89e');
      unfurl(this, f, b ? [sign] : [-1, 1], .45, true);
      starburst(this, f, f === a ? b : a);
      sparks(this, f, c.colors, 44, .72, .75);
      this.at(.91, () => this.particles.play('burst', this.local(f.mesh), { colors: c.colors, speed: 7, count: 25, life: .69, size: .16 }));
    }
  }
}
