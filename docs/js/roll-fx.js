// A throw leaves marks at intervals along the die's path. Hits shed a single
// fan of marks at the contact point. Both use one bounded, instanced draw.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';

const SPARK = 0, STAR = 1, LEAF = 2, RUNE = 3, COIN = 4, RING = 5, DIAL = 6;
// Half-length and width are in die radii. Curl turns the path of each mote
// as it ages. Inward bursts pull back towards their centre.
const styles = {
  embers:    { mark: SPARK, length: .22, width: .11, curl: .4, life: .44 },
  fireworks: { mark: STAR,  length: .16, width: .16, curl: .2, life: .44 },
  stars:     { mark: STAR,  length: .28, width: .22, curl: .65, life: .56 },
  wind:      { mark: LEAF,  length: .21, width: .10, curl: 2.5, life: .48 },
  runes:     { mark: RUNE,  length: .24, width: .15, curl: .5, life: .44, halo: RING },
  sun:       { mark: SPARK, length: .41, width: .095, curl: 0, life: .29, halo: RING },
  gold:      { mark: COIN,  length: .15, width: .15, curl: .3, life: .4 },
  ward:      { mark: RUNE,  length: .26, width: .19, curl: -.7, life: .46, halo: DIAL },
  vortex:    { mark: SPARK, length: .32, width: .08, curl: -3.6, life: .43, halo: RING, inward: true },
  clock:     { mark: SPARK, length: .18, width: .09, curl: 1.5, life: .41, halo: DIAL },
};

const vertexShader = `
  attribute vec3 centre;
  attribute vec4 sizeAngleMark;
  attribute vec4 tint;
  varying vec4 light;
  varying vec2 p;
  varying float mark;
  void main() {
    p = position.xy;
    mark = sizeAngleMark.w;
    light = tint;
    float a = sizeAngleMark.z;
    vec4 v = modelViewMatrix * vec4(centre, 1.);
    v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * (p * sizeAngleMark.xy);
    gl_Position = projectionMatrix * v;
  }
`;

const fragmentShader = `
  varying vec4 light;
  varying vec2 p;
  varying float mark;
  float stroke(float distanceToLine, float halfWidth) {
    float aa = max(.003, fwidth(distanceToLine)*.6);
    return 1.-smoothstep(halfWidth-aa, halfWidth+aa, abs(distanceToLine));
  }
  void main() {
    vec2 q = abs(p);
    float r = length(p);
    float core;
    if (mark < .5) {
      core = exp(-9.*r*r);
    } else if (mark < 1.5) {
      core = exp(-3.4*(r*r + 16.*q.x*q.y));
    } else if (mark < 2.5) {
      float blade = p.y + .27*(1.-p.x*p.x);
      core = stroke(blade, .64*(1.-p.x*p.x)) * (.55 + .45*stroke(blade,.07));
    } else if (mark < 3.5) {
      core = max(stroke(q.x+q.y-.76,.095), stroke(p.y,.08)*step(q.x,.3));
    } else if (mark < 4.5) {
      core = stroke(r-.78,.12) + .46 * stroke(r,.51);
    } else {
      core = stroke(r-.94,.017);
      if (mark > 5.5) {
        float ticks = sin(12.*atan(p.y,p.x));
        core += stroke(ticks,.105) * stroke(r-.84,.058);
        core += stroke(r-.74,.009);
      }
    }
    float glow = mark < 4.5 ? .32*pow(max(0.,1.-r),2.) : .14*exp(-30.*abs(r-.94));
    gl_FragColor = vec4(light.rgb * (glow+core), light.a);
  }
`;

const capacity = 56;
function makeBatch() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  g.setIndex([0,1,2, 0,2,3]);
  for (const [key, n] of [['centre', 3], ['sizeAngleMark', 4], ['tint', 4]]) {
    g.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(capacity*n), n).setUsage(THREE.DynamicDrawUsage));
  }
  g.instanceCount = 0;
  const material = lightBlend(new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false }));
  material.userData.glow = true;
  const batch = new THREE.Mesh(g, material);
  // Keep the instanced vertex shader in the previewer's selective bloom pass.
  batch.layers.enable(1);
  batch.frustumCulled = false;
  batch.raycast = () => {};
  batch.renderOrder = 900;
  return batch;
}

export class RollFX {
  constructor(box, mesh, cfg, kind, level = 1) {
    this.level = level;
    this.mesh = mesh;
    this.trail = kind === 'trail';
    this.style = styles[cfg.style] || styles.embers;
    this.palette = (cfg.colors?.length ? cfg.colors : ['#fff4db', '#ffae4b']).map(c => new THREE.Color(c));
    this.energy = THREE.MathUtils.clamp(cfg.strength ?? 1, 0, 1);
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    this.radius = mesh.geometry.boundingSphere.radius * mesh.getWorldScale(new THREE.Vector3()).x;
    this.last = mesh.getWorldPosition(new THREE.Vector3());
    this.now = this.last.clone();
    // Spread across the plane seen by the player in either table orientation.
    const rotation = box.camera.getWorldQuaternion(new THREE.Quaternion());
    this.right = new THREE.Vector3(1,0,0).applyQuaternion(rotation);
    this.up = new THREE.Vector3(0,1,0).applyQuaternion(rotation);
    this.toward = new THREE.Vector3(0,0,1).applyQuaternion(rotation);
    this.batch = makeBatch();
    box.scene.add(this.batch);
    this.live = [];
    this.origin = new THREE.Vector3();
    this.point = new THREE.Vector3();
    this.carry = 0;
    this.phase = Math.random()*Math.PI*2;
    if (!this.trail) {
      const hit = cfg.position || this.last;
      const n = Math.round(2 + 6*this.energy);
      for (let i = 0; i < n; i++) {
        const angle = this.phase + (i + .55*Math.random()) * Math.PI*2/n;
        this.emit(hit, angle, i);
      }
      if (this.style.halo) this.emit(hit, this.phase, 0, true);
    }
  }

  emit(origin, angle, i, halo = false) {
    const s = this.style;
    const mark = halo ? s.halo : i % 3 === 2 ? SPARK : s.mark;
    this.live.push({
      start: new THREE.Vector3().copy(origin), angle, mark,
      color: this.palette[Math.floor(Math.random()*this.palette.length)],
      spin: (Math.random()-.5)*5,
      size: .65 + Math.random()*.7,
      reach: this.trail ? .22 + Math.random()*.48 : (.85 + Math.random()*.9) * (.68+.32*this.energy),
      age: 0, life: s.life * (.8 + Math.random()*.4) * (this.trail ? 1 : .65),
    });
  }

  update(dt, rolling) {
    const s = this.style, r = this.radius;
    const g = this.batch.geometry;
    const { centre, sizeAngleMark, tint } = g.attributes;
    const moving = this.trail && rolling && this.mesh.parent;
    if (moving) {
      this.mesh.getWorldPosition(this.now);
      const distance = this.now.distanceTo(this.last) / r;
      // Sample by distance so the trail stays continuous at different frame rates.
      if (distance < 10 && distance > dt*2) {
        const steps = Math.min(12, distance*6);
        for (let i = 1-this.carry; i <= steps; i++) {
          this.origin.lerpVectors(this.last, this.now, i/steps);
          this.phase += .58;
          this.emit(this.origin, this.phase, Math.floor(this.phase*3));
        }
        this.carry = (this.carry + steps) % 1;
      }
      this.last.copy(this.now);
    }
    if (this.live.length > capacity) this.live.splice(0, this.live.length-capacity);
    let count = 0;
    for (const m of this.live) {
      const t = m.age / m.life;
      if (t >= 1) continue;
      const fade = 1-t;
      const halo = m.mark >= RING;
      const travel = s.inward ? fade*fade : 1-fade*fade;
      const d = this.trail ? m.reach*t : .36 + m.reach*travel;
      const a = m.angle + t*s.curl;
      const p = this.point.copy(m.start);
      if (!halo) {
        p.addScaledVector(this.right, r*d*Math.cos(a));
        p.addScaledVector(this.up, r*d*Math.sin(a));
        p.addScaledVector(this.toward, r*t*fade*m.size);
      }
      const size = r*m.size*(.8+.55*fade);
      const width = halo ? r*(.45+1.15*travel) : size*s.length;
      const height = halo ? width : size*s.width;
      const angle = m.mark === STAR ? .16*m.spin : a + (m.mark === SPARK ? 0 : t*m.spin);
      const alpha = this.trail ? .95*(1-t*t) : (.2+.35*this.energy)*fade;
      centre.setXYZ(count, p.x, p.y, p.z);
      sizeAngleMark.setXYZW(count, width, height, angle, m.mark);
      tint.setXYZW(count, m.color.r, m.color.g, m.color.b, alpha * this.level);
      m.age += dt;
      this.live[count++] = m;
    }
    this.live.length = g.instanceCount = count;
    this.batch.visible = count > 0;
    if (count) centre.needsUpdate = sizeAngleMark.needsUpdate = tint.needsUpdate = true;
    return !moving && !count;
  }

  dispose() {
    this.batch.removeFromParent();
    this.batch.geometry.dispose();
    this.batch.material.dispose();
    this.live.length = 0;
  }
}
