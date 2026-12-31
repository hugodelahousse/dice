// Split the actual die, including the face atlas and bevels. The cutting
// surface is a series of vertical strips in the plane facing the viewer.
import * as THREE from '../vendor/three.module.js';
import { NOISE, shaderMaterial } from './sculpt.js';

function clip(polygon, distance, section) {
  const result = [];
  let a = polygon.at(-1);
  if (!a) return result;
  let da = distance(a);
  for (const b of polygon) {
    const db = distance(b);
    if ((da < 0) !== (db < 0)) {
      const t = da/(da-db);
      const cut = a.map((v,i) => v+(b[i]-v)*t);
      result.push(cut);
      if (section) section.push(new THREE.Vector3(...cut.slice(0,3)));
    }
    if (db >= 0) result.push(b);
    a = b;
    da = db;
  }
  return result;
}

function fracture(geometry, rotation, radius) {
  const { position, normal, uv } = geometry.attributes;
  // First three entries are unit-radius coordinates for cutting. Preserve
  // the original mesh coordinates for the marble and label shaders.
  const verts = Array.from({length:position.count}, (_,i) => {
    const p = new THREE.Vector3().fromBufferAttribute(position,i);
    const v = p.clone().applyQuaternion(rotation).divideScalar(radius);
    return [v.x,v.y,v.z,p.x,p.y,p.z,normal.getX(i),normal.getY(i),normal.getZ(i),uv.getX(i),uv.getY(i)];
  });
  const fault = [[-.12,-1.05],[-.03,-.81],[-.094,-.77],[.059,-.55],[.018,-.45],
    [.14,-.28],[-.04,-.17],[.008,-.11],[-.092,.12],[-.05,.23],[-.1,.29],
    [.067,.52],[.026,.55],[.14,.78],[.08,1.05]];
  const rows = fault.slice(1).map(([x,top],i) => {
    const [base,y] = fault[i];
    const distance = v => v[0]-base-(v[1]-y)*(x-base)/(top-y);
    return {y,top,distance,section:[]};
  });
  const halves = [-1,1].map(side => ({
    side, geo:new THREE.BufferGeometry(), positions:[], normals:[], uvs:[],
  }));
  const groups = geometry.groups.length ? geometry.groups :
    [{start:0,count:geometry.index?.count ?? position.count,materialIndex:0}];
  const vertex = i => verts[geometry.index ? geometry.index.getX(i) : i];
  for (const group of groups) {
    const starts = halves.map(h => h.positions.length/3);
    for (let i=group.start; i<group.start+group.count; i+=3) {
      const tri = [vertex(i),vertex(i+1),vertex(i+2)];
      const lo = Math.min(...tri.map(v => v[1])), hi = Math.max(...tri.map(v => v[1]));
      for (const row of rows) {
        if (lo>=row.top || hi<row.y) continue;
        const band = clip(clip(tri,v => v[1]-row.y),v => row.top-v[1]);
        for (const h of halves) {
          const poly = clip(band,v => h.side*row.distance(v),h.side>0 ? row.section : null);
          for (let j=2; j<poly.length; j++) {
            for (const v of [poly[0],poly[j-1],poly[j]]) {
              h.positions.push(v[3],v[4],v[5]);
              h.normals.push(v[6],v[7],v[8]);
              h.uvs.push(v[9],v[10]);
            }
          }
        }
      }
    }
    halves.forEach((h,j) => {
      const count = h.positions.length/3-starts[j];
      if (count) h.geo.addGroup(starts[j],count,group.materialIndex);
    });
  }
  for (const h of halves) {
    h.geo.setAttribute('position',new THREE.Float32BufferAttribute(h.positions,3));
    h.geo.setAttribute('normal',new THREE.Float32BufferAttribute(h.normals,3));
    h.geo.setAttribute('uv',new THREE.Float32BufferAttribute(h.uvs,2));
  }
  // Each strip intersects a convex die in a convex polygon. Both halves
  // share this exact cut, so they close without gaps or overlapping caps.
  const points = [];
  for (const {section} of rows) {
    if (section.length<3) continue;
    const center = section.reduce((sum,p) => sum.add(p),new THREE.Vector3()).divideScalar(section.length);
    const angle = p => Math.atan2(p.z-center.z,p.y-center.y);
    section.sort((a,b) => angle(a)-angle(b));
    section.forEach((p,i) => {
      const next = section[(i+1)%section.length];
      if (p.distanceToSquared(next)>1e-12) points.push(...center.toArray(),...p.toArray(),...next.toArray());
    });
  }
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  cut.computeVertexNormals();
  return {halves,cut};
}

const clamp = x => Math.max(0,Math.min(1,x));

// Acceleration along the screen is visible even from directly above. The
// actual height above the table controls contact, rocking and the shadow.
function tumble(h, frame, rotation, floor, rig) {
  const {side,part,positions} = h;
  const left = side<0;
  const target = new THREE.Vector3(side*.57,left ? .33 : -.17,-.8).normalize();
  const down = new THREE.Vector3(0,0,-1);
  // Choose a real outer facet to land on. The bevels still participate in
  // the contact calculation as the stone rolls across the edge of that face.
  const normals = frame.poly.planes.map(p => p.n.clone().applyQuaternion(rotation));
  const score = n => n.dot(target)-(n.x*side<.24 ? 2 : 0);
  const face = normals.reduce((a,b) => score(a)>score(b) ? a : b);
  const landed = new THREE.Quaternion().setFromUnitVectors(face,down);
  const pivot = new THREE.Vector3(side*.34,0,0);
  const axis = new THREE.Vector3(), offset = new THREE.Vector3();
  const inverse = rotation.clone().invert(), unroll = new THREE.Quaternion();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.65,2.25),shaderMaterial({
    uniforms:{strength:{value:0}},
    vertexShader:`varying vec2 v;
      void main(){v=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v; uniform float strength;
      void main(){gl_FragColor=vec4(0.,0.,0.,strength*(1.-smoothstep(.1,1.,dot(v,v))));}`,
    transparent:true,depthWrite:false,
  }));
  shadow.userData.fg = true;
  rig.add(shadow);
  const flight = left ? .295 : .36;
  const skid = left ? .165 : .125;
  return (time, seam, join) => {
    const t = Math.max(0,time-(left ? .435 : .466));
    const fall = clamp(t/flight), slide = clamp((t-flight)/skid);
    // Constant lateral velocity until impact, then friction arrests it.
    const run = (flight*fall+skid*slide*(1-.5*slide))/(flight+.5*skid);
    const hit = Math.max(0,t-flight);
    const bounce = clamp(hit/.09);
    const kick = 4*bounce*(1-bounce);
    const rock = .31*Math.sin(hit*33)*Math.exp(-hit*11)*(1-clamp(hit/.36));
    const free = 1-join;
    const tilt = (fall+rock)*free;
    part.quaternion.identity().slerp(landed,tilt);
    part.rotateOnWorldAxis(down,(left ? -.27 : .42)*run*free);
    // Rotate about the fragment's centre of mass, not the old die centre.
    offset.copy(pivot).applyQuaternion(part.quaternion);
    part.position.subVectors(pivot,offset);
    part.position.x += side*free*(seam+(left ? 1.01 : 1.19)*run);
    part.position.y += free*((left ? -.63 : -.94)*fall*fall+.097*kick-.08*slide);

    // Project the clipped shell onto the table normal in mesh coordinates.
    axis.copy(down).applyQuaternion(unroll.copy(part.quaternion).invert()).applyQuaternion(inverse);
    let support = -Infinity;
    for (let i=0;i<positions.length;i+=3) {
      support = Math.max(support,axis.x*positions[i]+axis.y*positions[i+1]+axis.z*positions[i+2]);
    }
    const lift = (.8*fall*(1-fall)+.036*kick)*free;
    const contact = clamp(fall*5)*free;
    part.position.z = (floor+support/frame.poly.R)*contact+lift;
    shadow.position.set(part.position.x+offset.x,part.position.y+offset.y-.08,floor+.012);
    shadow.scale.setScalar(1+lift);
    shadow.material.uniforms.strength.value = .72*contact/(1+lift*7);
  };
}

// Chips knocked out of the seam fall with the blocks, skip once and stop.
// Use one batch for all sizes and keep the debris clear of the rising shade.
function splinters(rig, floor, stone) {
  const chips = Array.from({length:18},(_,i) => {
    const a = i*2.4, k = .5+.5*Math.cos(i*17);
    return {
      x: Math.cos(a)*(1.43+k*.98), y: Math.sin(a)*1.34-.64,
      size: .038+k*.073, start:.435+k*.064, flight:.26+.17*(.5+.5*Math.sin(8*i)),
      spin:a, speed: (i%2 ? 1 : -1)*(2+k*4),
    };
  });
  const flakes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1),
    new THREE.MeshStandardMaterial({color:stone,roughness:.93,flatShading:true}),chips.length);
  flakes.geometry.addEventListener('dispose',()=>flakes.dispose());
  flakes.castShadow = true;
  flakes.frustumCulled = false;
  flakes.raycast = () => {};
  rig.add(flakes);
  const obj = new THREE.Object3D();
  return (t,join) => {
    flakes.count = 0;
    for (const c of chips) {
      if (t<c.start || join>=1) continue;
      const u = clamp((t-c.start)/c.flight), skip = clamp((t-c.start-c.flight)/.115);
      const arc = skip*(1-skip);
      const travel = (u+.19*skip*(2-skip))*(1-join);
      const s = c.size*(1-join);
      obj.position.set(c.x*travel,(c.y*u-.66*u*(u-1)+.36*arc)*travel,
        floor+.48*s+(.45-floor)*(1-u*u)+.42*arc);
      obj.rotation.set(c.spin+c.speed*travel,2*travel,c.spin+travel);
      obj.scale.set(s,.6*s,.43*s);
      obj.updateMatrix();
      flakes.setMatrixAt(flakes.count++,obj.matrix);
    }
    flakes.visible = flakes.count>0;
    if (flakes.visible) flakes.instanceMatrix.needsUpdate = true;
  };
}

// The fragments borrow the live die's materials. Keep them out of the FX
// disposal tree so ending an effect can never dispose a shared die material.
export function splitMarble(die, frame, rig, gold, core = '#514941') {
  const rotation = rig.quaternion.clone().invert().multiply(frame.quaternion);
  const radius = frame.poly.R;
  const {halves,cut} = fracture(die.geometry,rotation,radius);
  const rock = shaderMaterial({
    uniforms: { gold:{value:new THREE.Color(gold)}, heat:{value:0}, core:{value:new THREE.Color(core)} },
    vertexShader: `varying vec3 p; varying float light;
      void main(){
        p = position;
        light = abs(dot(normalize(normalMatrix*normal),normalize(vec3(-.5,.6,.7))));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `varying vec3 p; varying float light; uniform float heat; uniform vec3 gold, core;
      ${NOISE}
      void main(){
        float grain = fn(p*35.);
        float vein = fbm(p*4.);
        float fracture = exp(-45.*abs(vein-.5));
        vec3 stone = core*(.38+.62*light)*(.13+.73*grain+.87*vein);
        vec3 fire = gold*(.1+.55*vein+1.65*fracture+pow(max(0.,p.z),5.));
        gl_FragColor = vec4(stone+fire*heat,1.);
      }`,
    side: THREE.DoubleSide,
  });
  const pieces = new THREE.Group();
  const skin = die.getObjectByName('skin');
  const rest = die.quaternion.clone().multiply(rotation.clone().invert());
  pieces.quaternion.copy(rest);
  pieces.position.copy(die.position);
  pieces.scale.copy(die.scale).multiplyScalar(radius);
  die.parent.add(pieces);
  const floor = -rig.position.y/rig.scale.x;
  const chips = splinters(rig,floor,core);
  for (const h of halves) {
    const part = h.part = new THREE.Group();
    h.move = tumble(h,frame,rotation,floor,rig);
    pieces.add(part);
    const body = new THREE.Mesh(h.geo,die.material);
    body.quaternion.copy(rotation);
    body.scale.setScalar(1/radius);
    body.castShadow = die.castShadow;
    body.receiveShadow = die.receiveShadow;
    body.layers.mask = die.layers.mask;
    part.add(body,new THREE.Mesh(cut,rock));
    if (skin) {
      const surface = new THREE.Mesh(h.geo,skin.material);
      surface.scale.copy(skin.scale);
      surface.renderOrder = skin.renderOrder;
      surface.onBeforeRender = skin.onBeforeRender;
      body.add(surface);
    }
  }
  pieces.traverse(o => { o.raycast = () => {}; });
  const visible = die.visible;
  die.visible = false;
  const parentQ = new THREE.Quaternion();
  return {
    update(time, seam, join, heat, settle) {
      // The preview can still be turning. Ease back into its actual pose
      // after the join, without touching the physics body or roll result.
      rig.getWorldQuaternion(pieces.quaternion);
      die.parent.getWorldQuaternion(parentQ);
      pieces.quaternion.premultiply(parentQ.invert()).slerp(rest,settle);
      rock.uniforms.heat.value = heat;
      for (const h of halves) h.move(time,seam,join);
      chips(time,join);
    },
    dispose() {
      die.visible = visible;
      pieces.removeFromParent();
      for (const h of halves) h.geo.dispose();
      cut.dispose();
      rock.dispose();
    },
  };
}
