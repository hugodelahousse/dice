// Hades splits the ground and calls the die down into the dark.
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { NOISE, shaderMaterial } from './sculpt.js';
import { splitMarble } from './hades-fracture.js';

const TAU = 2 * Math.PI;

// Work in an upright elevation, then lay the whole assembly along the tabletop.
function elevation(fx, pos) {
  const up = fxKit.screenUp(fx.camera);
  const right = new THREE.Vector3(-up.z, 0, up.x);
  const group = new THREE.Group();
  group.setRotationFromMatrix(new THREE.Matrix4().makeBasis(right, up, new THREE.Vector3(0, 1, 0)));
  group.position.set(pos.x, .09, pos.z);
  fx.scene.add(group);
  return group;
}

// A shade in a pleated chiton, head tilted up towards the light. The
// pigment carries the folds, with the veil and hair picking up less light.
let shadeMap;
function shadeArt() {
  if (shadeMap) return shadeMap;
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  function paint(path, color='white') {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  }
  // Far arm, veil and streaming hair.
  paint('M179 148 Q207 135 223 116 L265 94 293 65 278 94 Q251 123 244 127 L201 169Z','#aaa');
  paint('M164 93 C123 120 80 116 77 196 Q51 231 56 275 Q63 241 92 220 C91 257 48 297 79 345 Q74 309 110 276 L174 166Z','#666');
  paint('M176 70 Q147 66 139 88 C133 116 75 98 81 158 Q93 132 129 133 C116 155 100 148 103 181 Q115 164 134 161 L166 123Z','#bbb');
  // Forehead, nose, chin and neck in profile.
  paint('M133 148 Q171 122 151 107 C136 94 150 65 174 69 Q187 70 192 81 L203 84 198 90 200 94 198 97 Q204 109 184 110 Q166 124 195 144 L202 173 148 198Z');
  // Robe unfurling into narrow streamers at the hem.
  paint('M141 137 C155 154 165 154 183 135 Q211 150 197 176 L186 198 C175 231 208 233 194 294 C186 337 252 390 190 477 Q221 406 173 379 C204 460 131 473 161 554 C106 474 174 422 131 384 Q142 437 94 489 C119 430 77 386 109 310 Q82 319 55 397 C49 282 145 245 136 205 L114 164Z','#ddd');
  paint('M139 188 Q171 176 188 146 Q167 185 139 195 M143 202 Q171 199 191 174 Q161 211 143 207 M140 215 Q169 222 186 203 Q170 230 139 221 M148 236 C147 296 83 322 112 432 Q100 336 142 306 L162 231 M173 230 C139 328 212 346 150 474 C185 380 116 340 173 230 M184 231 C167 311 235 355 207 420 Q218 368 181 322 Q161 283 184 231','#555');
  // Near arm reaching up, trailing sleeve and fingers.
  paint('M155 145 Q149 129 126 139 L91 148 Q70 133 52 113 L41 88 39 101 28 88 32 100 23 96 32 110 45 120 Q57 150 84 171 L139 167Z');
  paint('M94 151 C126 131 126 125 150 132 Q113 139 110 178 C102 218 35 222 42 303 C9 228 96 200 94 151Z','#999');
  paint('M140 134 C110 161 137 209 68 234 Q100 207 108 169 Q114 137 140 134 M171 71 Q135 88 153 116 Q121 96 142 74 Q156 61 171 71');
  shadeMap = new THREE.CanvasTexture(canvas);
  return shadeMap;
}

function escapingShade(rig, gold, ivory) {
  const mat = shaderMaterial({
    uniforms: { spirit:{value:shadeArt()}, gold:{value:new THREE.Color(gold)},
      ivory:{value:new THREE.Color(ivory)}, time:{value:0}, rise:{value:0}, light:{value:0}, drop:{value:0} },
    vertexShader: `varying vec2 p; uniform float drop;
      void main(){p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position-vec3(0.,drop,0.),1.);}`,
    fragmentShader: `varying vec2 p;
      uniform sampler2D spirit;
      uniform vec3 gold, ivory;
      uniform float time, rise, light;
      ${NOISE}
      void main(){
        float high = smoothstep(-.72,1.4,p.y);
        float shaft = exp(-abs(p.x)*mix(5.,1.38,high));
        float smoke = fbm(vec3(p*2.4-vec2(0.,time*2.),time*.43));
        float ray = fn(vec3(p.x*18./(3.+p.y),time*.54,3.));
        float beam = light * shaft * (.19+smoke*.61+pow(ray,5.)) * smoothstep(-1.36,-.03,p.y);
        float spark = smoothstep(.87,.96,fn(vec3(p.x*28.,p.y*20.-time*28.,3.)));
        vec3 col = gold * (beam*.76 + 1.7*spark*light*exp(-abs(p.x)*1.4)*smoothstep(-1.28,-.1,p.y));
        // Pin the hem in the fissure while the figure uncoils above it.
        float h = .24+rise*3.47;
        vec2 uv = vec2(.5 + (p.x-.19*sin(rise*4.)*high)/(1.4+rise),1.-(h-p.y)/3.75);
        float reach = smoothstep(.10,.46,abs(uv.x-.5))*smoothstep(.57,.77,uv.y);
        uv.y += reach*(.22-.31*smoothstep(.13,.91,rise));
        float hem = 1.-smoothstep(.14,.8,uv.y);
        uv.x += hem*(.065*sin(uv.y*12.+time*4.)+.12*(smoke-.5));
        vec4 shade = texture2D(spirit,uv);
        float burn = fbm(vec3(p*6.,time*.81)) + .24*uv.y;
        float lost = smoothstep(2.06,2.95,time);
        float alpha = shade.a*smoothstep(-.22,.32,p.y)*smoothstep(.0,.16,rise)
          * smoothstep(lost*1.3-.06,lost*1.3+.12,burn);
        col += ivory*(.16+shade.r*.91)*alpha*(.51+.65*smoke);
        col += gold*alpha*hem*.27;
        float edge = (1.-smoothstep(3.5,4.34,p.y))*(1.-smoothstep(1.63,2.35,abs(p.x)));
        gl_FragColor = vec4(col,edge);
      }`,
    blending: THREE.AdditiveBlending, transparent:true, depthWrite:false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.8,6).translate(0,1.4,0),mat);
  mesh.userData.fg = true;
  mesh.renderOrder = 8;
  rig.add(mesh);
  return mat;
}

// A worn bident and two lengths of Greek key on the paving. The fracture
// cuts straight through the inlay and carries each half away with its slab.
let engraving;
function hadesInlay() {
  if (engraving) return engraving;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.translate(512,512);
  ctx.scale(512,-512);
  ctx.strokeStyle = ctx.fillStyle = 'white';
  const key = [[0,0],[4,0],[4,3],[2,3],[2,2],[3,2],[3,1],[1,1],[1,4],[5,4],[5,0]];
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side,1);
    ctx.beginPath();
    ctx.lineWidth = .012;
    for (let i=0; i<3; i++) {
      for (const [x,y] of key) ctx.lineTo(.51+.032*(5*i+x),.032*(y-2));
    }
    ctx.stroke();
    for (const y of [-.09,.09]) ctx.fillRect(.50,y,.49,.009);
    ctx.restore();
  }


  // Hades' bident between branches of laurel, cut into the stone.
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side,1);
    ctx.fill(new Path2D('M0 -.52 L.047 -.4 L.021 -.34 L.026 .012 L.138 .106 L.156 .292 L.206 .244 L.123 .497 L.066 .244 L.111 .28 L.092 .136 L0 .08 Z'));
    ctx.fill(new Path2D('M0 .11 L.047 .205 L0 .34 Z'));
    ctx.beginPath();
    ctx.moveTo(.045,-.515);
    ctx.bezierCurveTo(.445,-.338,.588,.027,.253,.399);
    ctx.lineWidth = .011;
    ctx.stroke();
    for (let i=0; i<9; i++) {
      const u = (i+.18)/10, v = 1-u;
      const x = .045*v**3+3*.445*v*v*u+3*.588*v*u*u+.253*u**3;
      const y = -.515*v**3-3*.338*v*v*u+3*.027*v*u*u+.399*u**3;
      for (const s of [-1,1]) {
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(.47+u*2.1 + s*.54);
        ctx.scale(1-.28*u,1-.38*u);
        ctx.fill(new Path2D('M0 0 Q.043 .057 .135 .009 Q.065 -.039 0 0'));
        ctx.restore();
      }
    }
    ctx.restore();
  }
  engraving = new THREE.CanvasTexture(canvas);
  return engraving;
}

// Distance across the fault is measured in die radii. Piecewise linear
// displacements give the two faces a matching, angular fracture as they part.
function tartarus(rig, floor, gold, tilt) {
  const mat = shaderMaterial({
    uniforms: { time: { value: 0 }, opening: { value: 0 }, presence: { value: 0 },
      upright: { value: new THREE.Vector2(Math.cos(tilt),Math.sin(tilt)) },
      inlay: { value: hadesInlay() }, gold: { value: new THREE.Color(gold) } },
    vertexShader: `varying vec2 p;
      void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 p;
      uniform vec3 gold;
      uniform float time, opening, presence;
      uniform vec2 upright;
      uniform sampler2D inlay;
      ${NOISE}
      float tooth(float x){
        float i = floor(x);
        return mix(fh(vec3(i,7.,2.)),fh(vec3(i+1.,7.,2.)),fract(x))-.5;
      }
      float fracture(float x){
        return tooth(1.53*x)*.79 + tooth(x*4.8)*.4 + tooth(x*14.)*.19 + tooth(x*37.)*.074;
      }
      void main(){
        // Skip empty tabletop above and below the split.
        if (abs(p.y) > max(2.9,4.55-.37*abs(p.x)) || abs(p.x+.26)>5.94) discard;
        float grain = fn(vec3(p*33.,1.));
        float rough = fbm(vec3(p*4.,5.))-.5;
        float span = abs(p.x+.26);
        float fault = fracture(p.x);
        float across = p.y-fault;
        float side = sign(across);
        float run = clamp((time-.59)*1.53,0.,1.);
        float reach = smoothstep(span-.38,span+.38,run*6.15);
        float width = opening*max(0.,1.-span/5.5) * (1.7+tooth(p.x*2.7+side)*.72);
        float d = abs(across)-width;
        vec2 q = p-vec2(0.,side*width);
        vec2 slab = mat2(upright.x,upright.y,-upright.y,upright.x)*q;
        float stone = fbm(vec3(slab*1.8,2.));
        float vein = abs(sin(slab.x*3.+slab.y*4.+stone*13.+rough));
        float key = texture2D(inlay,clamp(slab/6.+.5,0.,1.)).a;
        float wear = smoothstep(.15,.55,grain*.28+stone*.64+rough*.24);
        float gleam = .73 + .25*sin(p.x*3.+time*1.5) + .42*grain;
        vec3 top = vec3(.94,.91,.89)*(.018+.095*stone+.05*grain+.11*exp(-vein*15.));
        top += gold*key*wear*gleam*(1.-.93*smoothstep(1.06,1.6,time));
        // Secondary cracks fork out along the broken pavements.
        float branchX = p.x + side*d*.94 + .45*fracture(d+3.*side);
        float split = abs(fract(branchX*.69+.22+rough*.18)-.5);
        float forks = exp(-split*97.) * clamp(1.-d*.56,0.,1.) * reach;
        float light = fn(vec3(p.x*4.,q.y*3.,time*.72));
        float pulse = .6+1.8*exp(-abs(time-1.18)*6.);
        float crack = exp(-abs(d)*37.)+.39*exp(-abs(d)*6.);
        top += gold*(pulse*crack*reach+forks)*(.5+light);
        top += vec3(.29,.25,.21)*exp(-abs(d-.05)*24.)*grain;
        // A broken cliff face drops out of the light. Successive shelves
        // catch narrow seams of gold above the abyss.
        float depth = max(0.,-d);
        float rockX = p.x+side*depth*.62+.07*rough;
        float ridge = tooth(rockX*4.+side*14.)+.5*tooth(rockX*15.);
        float face = fract(rockX*3.+ridge*.33);
        float shelf = fract(depth*2.9+ridge+.44*rough);
        float basalt = (.22+.64*face)*(.23+.67*shelf)*(.46+grain*.61);
        float heat = smoothstep(.33,.74,light);
        vec3 abyss = vec3(.009,.007,.011);
        abyss += exp(-depth*2.3) * (vec3(.92,.83,.75)*basalt +
          gold * heat * (exp(-face*14.) + .6*exp(-shelf*17.) + .22));
        abyss += gold*(.46+light)*exp(-depth*48.);
        float smoke = fbm(vec3(p*2.2+vec2(-time*.45,time*.63),time*.54));
        abyss += vec3(.12,.11,.10)*smoothstep(.41,.75,smoke);
        vec3 col = mix(abyss,top,smoothstep(-.017,.017,d));
        // Ragged edges blend into the real tabletop. No enclosing border.
        float bank = 1.-smoothstep(.15,1.52,d-.95*rough);
        float mark = (1.-smoothstep(1.06,1.6,time))*(1.-smoothstep(1.1,2.75,length(slab)-rough));
        float cover = max(mark,reach*max(bank,forks));
        float fade = 1.-smoothstep(4.64,5.7,span+.35*rough);
        float reveal = smoothstep(0.,.7,3.4*presence-length(p)*.58+.68*rough);
        gl_FragColor = vec4(col,cover*fade*reveal*presence);
      }`,
    transparent: true, depthWrite: false,
  });
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(12,8),mat);
  pit.position.set(0,-3.15,floor);
  pit.userData.fg = true;
  pit.renderOrder = 2;
  rig.add(pit);
  return pit;
}

// Loose basalt falls into the split while the lighter ash rises on the draught.
// Both use one batch of tumbling facets in the local frame of the fault.
function scree(pit) {
  const { rand, clamp01 } = fxKit;
  const flecks = Array.from({length: 112}, (_,i) => {
    const chip = i < 32;
    return {
      chip, x: rand(-3.7,3.7), side: i%2 ? 1 : -1,
      start: chip ? rand(1.19,1.54) : rand(1.18,2.92),
      life: chip ? rand(.48,.96) : rand(.84,1.63),
      size: chip ? rand(.063,.19) : rand(.021,.056),
      angle: rand(0,TAU), speed: rand(1.3,3.4),
    };
  });
  const flakes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),shaderMaterial({
    vertexShader: `varying vec3 tint;
      void main(){
        vec3 n = normalize(normalMatrix*mat3(instanceMatrix)*normal);
        tint = instanceColor*(.49+.51*abs(n.z)) + vec3(.73,.42,.12)*pow(max(0.,-n.y),8.);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: `varying vec3 tint;
      void main(){ gl_FragColor = vec4(tint,1.); }`,
    transparent: true, depthWrite: false,
  }),flecks.length);
  flakes.geometry.addEventListener('dispose', () => flakes.dispose());
  flakes.userData.fg = true;
  flakes.frustumCulled = false;
  flakes.renderOrder = 4;
  pit.add(flakes);
  const obj = new THREE.Object3D(), color = new THREE.Color();
  return t => {
    flakes.count = 0;
    for (const {chip,x,side,start,life,size,angle,speed} of flecks) {
      const u = (t-start)/life;
      if (u<=0 || u>=1 || t>3.77) continue;
      const s = size*clamp01(Math.min(9*u,4*(1-u),4*(3.77-t)));
      obj.scale.set(s,.57*s,.32*s);
      obj.rotation.set(angle+u*6,u*speed*3,angle-u*4);
      if (chip) {
        const y = side*(1.46-.24*Math.abs(x))*(1-u*u);
        obj.position.set(x*(1-.23*u*u),y,.04+speed*u*(1-u));
        color.setRGB(.23,.21,.2).multiplyScalar(1-u);
      } else {
        obj.position.set(x+.32*Math.sin(angle+u*6),side*.35+speed*u,.12+u);
        color.setRGB(.94,.87,.78).multiplyScalar(.75+.29*Math.sin(angle+u*4));
      }
      obj.updateMatrix();
      flakes.setMatrixAt(flakes.count,obj.matrix);
      flakes.setColorAt(flakes.count++,color);
    }
    flakes.visible = flakes.count>0;
    if (flakes.visible) flakes.instanceMatrix.needsUpdate = flakes.instanceColor.needsUpdate = true;
  };
}

// Stretch the straight sections of a link without flattening its round stock.
function chainLink() {
  const loop = new THREE.TorusGeometry(.129,.045,8,28);
  const p = loop.attributes.position;
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i);
    p.setX(i, x + (x < 0 ? -.085 : .085));
  }
  return loop;
}

// The edges catch the light of the Styx. A current runs through the hollow
// links towards the pit, brightening briefly as each chain takes hold.
function spectralChain(spirit) {
  return shaderMaterial({
    uniforms: { spirit: { value: new THREE.Color(spirit) } },
    vertexShader: `varying vec3 vN; varying vec3 vLight;
      void main(){
        vN = normalMatrix * mat3(instanceMatrix) * normal;
        vLight = vec3(instanceColor.xy, instanceColor.z + 5.*position.x);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: `uniform vec3 spirit;
      varying vec3 vN; varying vec3 vLight;
      void main(){
        vec3 n = normalize(vN);
        float rim = 1.-smoothstep(.12,.97,abs(n.z));
        float current = smoothstep(.1,1.,sin(vLight.z+.85*n.y));
        float fire = .69*rim + .36*current + .8*vLight.y;
        vec3 glass = spirit * vec3(.65,.72,.79);
        vec3 light = mix(glass,vec3(1.2,1.02,.69),min(1.,fire));
        gl_FragColor = vec4(light, vLight.x * min(.96,.46+.62*fire));
      }`,
    transparent: true, depthWrite: false,
  });
}

// A thin luminous haze clings to each link, even with bloom disabled.
// The quads face the viewer so the haze survives the alternating link twist.
function chainMist(spirit) {
  return shaderMaterial({
    uniforms: { spirit: { value: new THREE.Color(spirit) } },
    vertexShader: `varying vec2 p; varying vec3 vLight;
      void main(){
        p = position.xy*2.;
        vLight = instanceColor;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        center.xy += position.xy * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `uniform vec3 spirit;
      varying vec2 p; varying vec3 vLight;
      void main(){
        float fog = max(0.,1.-dot(p,p));
        float light = .11 + .07*sin(vLight.z+p.y*3.) + .12*vLight.y;
        gl_FragColor = vec4(spirit,fog*fog*fog*light*vLight.x);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// Project a ray onto the settled die's faces in the frame of the pull.
// Seat the last link just below the surface so the marble occludes its end.
function chainFit(root, frame) {
  const rotation = root.quaternion.clone().invert().multiply(frame.quaternion);
  const planes = frame.poly.planes.map(({n,d}) => n.clone().applyQuaternion(rotation)
    .multiplyScalar(frame.poly.R/d));
  return (x,y,z) => {
    const ray = new THREE.Vector3(x,y,z).normalize();
    let inverse = 1;
    for (const n of planes) inverse = Math.max(inverse,n.dot(ray));
    return ray.multiplyScalar(1/inverse - .08);
  };
}

function chains(root, pit, spirit, frame) {
  const runs = [
    { side: -1, outer: true, start: 1.39 }, { side: 1, outer: true, start: 1.48 },
    { side: 1, outer: false, start: 1.62 }, { side: -1, outer: false, start: 1.68 },
  ];
  const pitch = .338, count = 15;
  const fit = chainFit(root,frame);
  for (const run of runs) {
    run.contact = run.outer ? fit(run.side*.86,-.08,.49) : fit(run.side*.36,-.78,.59);
  }
  const capacity = runs.length*(count+1);
  function batch(geometry, mat) {
    const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
    mesh.userData.fg = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.geometry.addEventListener('dispose', () => mesh.dispose());
    root.add(mesh);
    return mesh;
  }
  const links = batch(chainLink(), spectralChain(spirit));
  const mist = batch(new THREE.PlaneGeometry(), chainMist(spirit));
  mist.renderOrder = 6;
  const joint = new THREE.Object3D(), direction = new THREE.Vector3();
  const along = new THREE.Vector3(1,0,0), light = new THREE.Color();
  const { clamp01, ease } = fxKit;
  const anchor = new THREE.Vector3(), head = new THREE.Vector3(), axis = new THREE.Vector3();
  const cross = new THREE.Vector3();
  function place(twist, fade, pulse, phase) {
    fade *= clamp01((joint.position.z-pit.position.z+.1)*2);
    if (fade <= 0) return;
    joint.quaternion.setFromUnitVectors(along,direction);
    joint.rotateX(twist);
    joint.updateMatrix();
    light.setRGB(fade,pulse,phase);
    links.setMatrixAt(links.count,joint.matrix);
    links.setColorAt(links.count++,light);
    mist.setMatrixAt(mist.count,joint.matrix);
    mist.setColorAt(mist.count++,light);
  }
  return (t, offset, tip, fall) => {
    links.count = mist.count = 0;
    for (const { side, outer, start, contact } of runs) {
      const age = t-start;
      if (age <= 0 || fall >= 1) continue;
      const reach = ease.inOut(clamp01(age/.38));
      const snap = t - (outer ? 2.2 : 2.26);
      const slack = 1 - ease.in(clamp01(1+snap/.23));
      const rattle = snap < 0 ? 0 : Math.sin(snap*46)*Math.exp(-snap*12);
      // Each contact stays fixed to the stone as it tips.
      anchor.set(side*(outer ? 1.53 : .52), pit.position.y-.55, pit.position.z-.24);
      head.copy(contact);
      // Pause at the surface, then draw half a link through the stone.
      head.setLength(contact.length()+.23*(1-ease.inOut(clamp01((age-.35)/.19))));
      head.applyAxisAngle(along,tip).add(offset).lerp(anchor,1-reach);
      head.x += side*(outer ? .48 : .14)*Math.sin(Math.PI*reach);
      head.z += .68*Math.sin(Math.PI*reach);
      axis.subVectors(anchor,head);
      const span = axis.length();
      if (span < .001) continue;
      axis.divideScalar(span);
      cross.set(-axis.y,axis.x,0).normalize();
      // Feed the tail through the floor one link at a time. The bow uncoils
      // before the first tug, with just a short vibration under tension.
      const bow = side*((outer ? .52 : .21)*slack + .065*rattle)*Math.min(1,span*.55);
      let distance = 0;
      for (let i=0; i<=count && distance<span; i++) {
        const phase = Math.PI*distance/span;
        const slope = bow*Math.PI/span*Math.cos(phase);
        joint.position.copy(head).addScaledVector(axis,distance).addScaledVector(cross,bow*Math.sin(phase));
        direction.copy(axis).addScaledVector(cross,slope).normalize();
        const pulse = Math.exp(-(((age-.38-i*.026)/.08)**2));
        const twist = (i%2)*Math.PI/2 + .36 + .1*Math.sin(i+side+age*5);
        place(twist,clamp01((span-distance)*2.3),pulse,5*distance-10*age+side);
        distance += pitch/Math.hypot(1,slope);
      }
    }
    for (const mesh of [links,mist]) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
  };
}

// Animate only the render mesh. Its parent owns the physics pose and may
// rotate during a preview, so resolve the pull in parent space every frame.
const descents = new WeakMap();
function descent(die, rig, pit) {
  if (!die) return () => {};
  const position = die.position.clone(), rotation = die.quaternion.clone(), scale = die.scale.clone();
  const local = new THREE.Matrix4(), axis = new THREE.Vector3(), delta = new THREE.Vector3();
  const hooks = [];
  die.traverse(o => { if (o.userData.hadesHeat) hooks.push(o.userData.hadesHeat); });
  function restore() {
    if (descents.get(die) !== restore) return;
    die.position.copy(position);
    die.quaternion.copy(rotation);
    die.scale.copy(scale);
    for (const set of hooks) set(0);
    descents.delete(die);
  }
  descents.set(die,restore);
  pit.material.addEventListener('dispose',restore);
  return (offset, tip, reveal, heat, depth) => {
    if (die.die?.rolling) restore();
    if (descents.get(die) !== restore) return;
    rig.updateWorldMatrix(true,false);
    die.parent?.updateWorldMatrix(true,false);
    if (die.parent) local.copy(die.parent.matrixWorld).invert().multiply(rig.matrixWorld);
    else local.copy(rig.matrixWorld);
    local.setPosition(0,0,0);
    die.position.copy(position).add(delta.copy(offset).applyMatrix4(local));
    axis.set(1,0,0).transformDirection(local);
    die.quaternion.setFromAxisAngle(axis,tip).multiply(rotation);
    die.scale.copy(scale).multiplyScalar(reveal);
    for (const set of hooks) set(heat,depth);
  };
}

export const fxHades = {
  _hadesJudgment(pos, c) {
    const { clamp01, ease } = fxKit;
    const [gold, spirit] = c.colors || ['#e3b362','#d8bb89'];
    descents.get(this.die)?.();
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const k = c.intensity ?? 1, size = k * R;
    // Local -Y runs down the chains, +Z is height above the table.
    const rig = elevation(this,pos);
    rig.position.y = pos.y;
    rig.scale.setScalar(R);
    rig.renderOrder = this.scene.renderOrder;
    const screen = this.scene.localToWorld(pos.clone()).project(this.camera);
    const angle = screen.x > .2 ? -.92 : .92;
    const heading = screen.y < -.2 ? Math.PI-angle : angle;
    rig.rotateZ(heading);
    const tilt = .48*Math.sign(Math.sin(heading)*Math.cos(heading));
    const pit = tartarus(rig,(.025-pos.y)/R,gold,tilt);
    pit.rotation.z = tilt-heading;
    pit.scale.set(k,k,1);
    const debris = scree(pit);
    const haul = chains(rig,pit,spirit,frame);
    const sink = descent(this.die,rig,pit);
    const offset = new THREE.Vector3();
    const strike = 1.18, end = 4.05;
    this.at(strike, () => this.shake(.18*size,.33));
    this.at(2.28, () => this.shake(.065*size,.16));
    this.task(0,end,p => {
      const t = end*p;
      const open = ease.inOut(clamp01((t-1.03)/.62));
      const shut = ease.inOut(clamp01((t-3.23)/.39));
      // Break static friction, catch on the lip, then slip over it. Keep
      // the die full size as the pit's depth plane swallows it from below.
      const tug = ease.inOut(clamp01((t-2.26)/.24));
      const settle = ease.out(clamp01((t-2.5)/.16));
      const slide = clamp01((t-2.61)/.75);
      const fall = clamp01((t-2.88)/.48) ** 2;
      const drag = .67*tug - .085*settle + (-pit.position.y-.585)*slide**1.7;
      const tip = .16*(tug-settle) + .55*slide*slide;
      offset.set(-.105*tug*(1-slide),-drag,(pit.position.z-1.18)*fall);
      haul(t,offset,tip,fall);
      const release = ease.out(clamp01((t-3.61)/.34));
      const submerged = fall === 1;
      if (submerged) offset.set(0,0,0);
      const u = pit.material.uniforms;
      u.opening.value = open*(1-shut);
      u.time.value = t;
      debris(t);
      u.presence.value = ease.out(clamp01(t/.68)) * (1-ease.in(clamp01((t-3.62)/.43)));
      const heat = (.15*clamp01(t) + open*.27) * (1-shut);
      sink(offset,submerged ? 0 : tip,submerged ? .001+.999*release : 1,heat,submerged ? 0 : fall);
    }, () => this._disposeGroup(rig));
    this.at(3.56, () => this.shake(.14*size, .21));
  },

  // Hades loses a soul. A hairline crack catches light, the stone pulls
  // apart and the shade is already beyond reach when the halves close.
  _hadesEscape(pos,c) {
    const die = this.die;
    if (!die?.isMesh || !die.parent) return;
    descents.get(die)?.();
    const { clamp01, ease } = fxKit;
    const [gold, ivory] = c.colors || ['#efb85c','#fff0d1'];
    const frame = this._dieFrame(pos), radius = frame.poly.R*frame.scale;
    const rig = elevation(this,pos);
    rig.position.y = pos.y;
    rig.scale.setScalar(radius);
    const shade = escapingShade(rig,gold,ivory);
    const stone = splitMarble(die,frame,rig,gold,c.colors?.[2]);
    const restore = () => {
      if (descents.get(die)!==restore) return;
      stone.dispose();
      rig.visible = false;
      descents.delete(die);
    };
    descents.set(die,restore);
    shade.addEventListener('dispose',restore);
    const end = 3.52;
    this.task(0,end,p => {
      if (die.die?.rolling || !die.parent) restore();
      if (descents.get(die)!==restore) return;
      const t = p*end;
      const crack = ease.inOut(clamp01(t/.34));
      const open = clamp01((t-.435)/.325);
      // Draw the resting stones up slowly, then lock the two faces together.
      const pull = clamp01((t-2.47)/.6);
      const close = pull*pull*(.6+.4*pull);
      const settle = ease.inOut(clamp01((t-3.09)/.43));
      const heat = crack*(1-.8*open)*(1-close);
      stone.update(t,.029*crack,close,heat,settle);
      shade.uniforms.drop.value = .54*open*(1-close)*(1-clamp01((t-1)/1.26));
      shade.uniforms.time.value = t;
      shade.uniforms.light.value = crack*(1-close)*(.18+.7*open);
      shade.uniforms.rise.value = clamp01((t-.7)/1.99);
    }, () => this._disposeGroup(rig));
  },
};
