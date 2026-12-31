// Three.js scene + cannon-es physics for previewing and rolling dice.
import { startRollFX } from './roll-player.js';
import { PreviewSounds, hasVoice, impactAudio } from './impacts.js';
import { applyInk } from './animated-ink.js';
import { DiceSystem } from './dsn/api.js';
import { bindEnergy, energyProfile } from './energy.js';
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { HDRLoader } from '../vendor/jsm/loaders/HDRLoader.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import * as CANNON from '../vendor/cannon-es.js';
import { getDieGeometry, getRenderGeometry, bevelFor, readTopValue, quaternionShowing, symmetryOnto } from './geometry.js';
import { ParticleSystem, previewBloom } from './particles.js';
import { SetPieces, loadFistGeometry, loadFerretGeometry } from './fx3d.js';
import { ForgeStage, warmUp } from './forge-runtime.js';
import { MATERIAL_PRESETS } from './materials.js';
import { decorate, isAnimated, needsNumeralMask, applyHammered, engraveHammered } from './sculpt.js';
import { renderAtlas, bodyOpacity, isTranslucent, shapeOf, normalizeTheme, loadThemeAssets } from './faces.js';
import { DSN_D6_EDGE, autoBaseScale } from './dsn/factory.js';
import { DUALITY, isDualityCrit, dualityOutcome, outcomeEffect, dualityLook } from './naming.js';

const D6_EDGE_UNITS = (2 * 1.25) / Math.sqrt(3); // our d6 edge, in units
const STEP = 1 / 120; // physics time step, s


// Dim studio with a few small softboxes, placed so flat faces looking at the camera
// don't mirror a big bright panel (which washes labels out).
function studioEnvironment() {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.42,0.40,0.48); vec3 bot = vec3(0.06,0.05,0.08); gl_FragColor = vec4(mix(bot, top, smoothstep(-0.3, 0.9, h)), 1.0); }',
    })
  );
  env.add(room);
  const box = (w, h, pos, intensity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  box(14, 14, [0, 40, -10], 2.2);    // overhead key
  box(10, 20, [-38, 14, -14], 1.4);  // left strip
  box(10, 20, [36, 10, -20], 1.0);   // right strip
  box(8, 8, [10, 6, 40], 0.6);       // small fill behind camera, off-axis
  return env;
}

// Dice So Nice's world is in meters with a 16 mm d6 edge. Our physics and effects use larger "units"
// (d6 edge = 2·1.25/√3); everything of ours sits in a group scaled by S, while dice roots and the camera
// live directly in meter space, so Dice So Nice special effects run unmodified.
export const S = 0.016 / ((2 * 1.25) / Math.sqrt(3));

// The exporter uses the same face atlas, finish, engraving and sculpt as the board.
class DiceLook {
  /** The look a die wears: the set's, or its own Hope / Fear look on a duality die. */
  _lookOf(d) {
    const own = d.duality && this.looks?.[d.duality];
    return own ? { ...own, key: d.duality + ':' } : { theme: this.theme, assets: this.assets, key: '' };
  }

  dress(d) {
    const look = this._lookOf(d);
    const mats = this._materialsFor(d.type, look);
    const geometry = getRenderGeometry(d.shape, bevelFor(look.theme));
    d.mesh.geometry = geometry;
    d.mesh.material = mats;
    if (d.back) { d.mesh.remove(d.back); d.back = null; }
    d.mesh.renderOrder = 0;
    // sculpted pieces (gold frame, glowing core, fireworks inside…)
    if (d.sculpt) { d.mesh.remove(d.sculpt); d.sculpt.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); d.sculpt = null; }
    d.sculpt = decorate(d.mesh, look.theme.sculpt);
    if (mats.back) {
      d.back = new THREE.Mesh(geometry, mats.back);
      d.back.renderOrder = 1;
      d.back.raycast = () => {};
      d.mesh.renderOrder = 2;
      d.mesh.add(d.back);
    }
  }

  /** A die type's materials in a look (default: the set's own; a duality die may wear the set's Hope / Fear look). */
  _materialsFor(type, look = this._lookOf({})) {
    const { theme: t, assets } = look, cacheKey = look.key + type;
    if (this.matCache.has(cacheKey)) return this.matCache.get(cacheKey);
    const shape = shapeOf(type);
    const geo = getDieGeometry(shape);
    // theme.surface fine-tunes the material (roughness, metalness, clearcoat, sheen, iridescence…)
    const preset = { ...(MATERIAL_PRESETS[t.material] || MATERIAL_PRESETS.plastic), ...(t.surface || {}) };
    // one atlas texture per die type -> 2 draw calls per die (faces + edges)
    // Three.js samples transmission from red, roughness from green and metalness from blue.
    const finish = (preset.transmission || t.gild) && needsNumeralMask(t.foreground) ? {
      body: `rgb(255,${Math.round(255 * (preset.roughness ?? .5))},0)`,
      label: `rgb(0,${Math.round(255 * (t.gild?.roughness ?? .22))},255)`,
    } : null;
    const { map, emissive, bump, ink, surface } = renderAtlas(t, assets, geo, type, this.textureSize, finish);
    const tex = new THREE.CanvasTexture(map);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.MeshPhysicalMaterial({ ...preset, map: tex });
    if (surface) {
      const mask = new THREE.CanvasTexture(surface);
      if (preset.transmission) m.transmissionMap = mask;
      if (t.gild) {
        m.metalnessMap = m.roughnessMap = mask;
        m.metalness = m.roughness = 1;
      }
    }
    if (bump) {
      // engraved numerals / recessed medallions (theme.engrave)
      const bt = new THREE.CanvasTexture(bump);
      bt.anisotropy = 4;
      m.bumpMap = bt;
      m.bumpScale = (typeof t.engrave === 'object' && t.engrave.depth) || 2.5;
    }
    if (emissive) {
      const et = new THREE.CanvasTexture(emissive);
      et.colorSpace = THREE.SRGBColorSpace;
      m.emissiveMap = et;
      m.emissive = new THREE.Color(t.emissive.color || '#ffffff');
      m.emissiveIntensity = t.emissive.intensity ?? 1;
    }
    m.transparent = true; // Dice So Nice keeps dice materials transparent (for fading); same sorting here
    applyHammered(m, t.hammered, type);
    if (m.normalMap) m.onBeforeCompile = shader => engraveHammered(shader, m);
    this._selectiveBloom(m);
    applyInk(m, t.foundry?.animatedInk, ink, this.settings);
    const mats = [m];
    const edgeColor = t.edge && t.edge !== 'none' ? t.edge : (Array.isArray(t.background) ? t.background[0] : t.background);
    const edge = new THREE.MeshPhysicalMaterial({ ...preset, color: new THREE.Color(String(edgeColor).slice(0, 7)) });
    this._selectiveBloom(edge);
    mats.push(edge);
    if (isTranslucent(t)) {
      // see-through body: alpha comes from the atlas (numerals stay opaque)
      m.transparent = true;
      edge.transparent = true;
      edge.opacity = t.edge && t.edge !== 'none' ? 1 : bodyOpacity(t);
      // inside faces, drawn first, so the far-side numerals show through like real resin dice
      mats.back = mats.map((x) => {
        const b = x.clone();
        b.side = THREE.BackSide;
        b.depthWrite = false;
        return b;
      });
    }
    this.matCache.set(cacheKey, mats);
    return mats;
  }

  /** Dice So Nice's selective bloom: in the glow pass a die only outputs its emissive part (ShaderUtils). */
  _selectiveBloom(material) {
    const gb = this.globalBloom;
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, r) => {
      prev?.call(material, shader, r);
      shader.uniforms.globalBloom = gb;
      shader.fragmentShader = 'uniform float globalBloom;\n' + shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (globalBloom > 0.5) {
          #ifdef USE_EMISSIVEMAP
            gl_FragColor.rgb = emissiveColor.rgb * emissive * totalEmissiveRadiance;
          #else
            gl_FragColor.rgb = vec3(0.0);
          #endif
        }`);
    };
    material.customProgramCacheKey = () => 'dsn-selective-bloom';
  }

}

// One offscreen context per export batch. Keep export independent of the
// user's camera, selected dice, in-flight rolls and current effect settings.
export function packPictures(sets) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(256, 256);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, .01, 2);
  camera.position.z = 6.45 * S;
  const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
  key.position.set(-3, 4, 4);
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0xc9baff, 1.1));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = studioEnvironment();
  try {
    scene.environment = pmrem.fromScene(studio, 0, .1, 100, { size: 64 }).texture;
    return sets.map(({ theme, assets }) => {
      const look = Object.assign(new DiceLook(), {
        theme, assets, textureSize: 128, matCache: new Map(), globalBloom: { value: 0 },
      });
      const mesh = new THREE.Mesh();
      look.dress({ mesh, type: 'd20', shape: 'd20' });
      mesh.scale.setScalar(S);
      mesh.quaternion.copy(quaternionShowing(getDieGeometry('d20'), 20,
        new THREE.Vector3(-.1, .14, 1).normalize(), new THREE.Vector3(0, 1, 0)));
      scene.add(mesh);
      renderer.render(scene, camera);
      const picture = renderer.domElement.toDataURL('image/webp', .92);
      scene.remove(mesh);
      mesh.traverse(o => {
        if (o.geometry && o.geometry !== mesh.geometry) o.geometry.dispose();
        for (const m of [].concat(o.material || [])) m.dispose();
      });
      return picture;
    });
  } finally {
    studio.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    scene.environment?.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export class DiceScene extends DiceLook {
  /**
   * Draws into `container` (any sized element) and depends on nothing else on the page. Options:
   *   onResults(results)   called when a roll has landed, with results()
   *   animate              false: sculpted pieces hold still (default true)
   *   interactive          false: no dragging, tapping or zooming, and the page scrolls through the canvas (default true)
   *   transparent          a see-through canvas instead of the backdrop (default false)
   *   premultipliedAlpha   how that canvas blends with the page (default true, as WebGL's)
   *   textureSize          atlas cell per face, in pixels (default: 256 in a container under 700 px, else 384)
   *   loadFont(font)       the page supplies the themes' fonts (theme.font: { family, weight, url }) and font.url is
   *                        never requested. May return a promise; a no-op will do when the page has the @font-face rules
   *   assets               URLs of the renderer's own files, where they aren't next to this module: { environment (.hdr),
   *                        fist, ferret (.glb), sounds (.wav), emblems (the folder holding `themes/`, that effects'
   *                        "emblem" paths start from; default: the page) }
   */
  constructor(container, { onResults, animate = true, interactive = true, transparent = false, premultipliedAlpha = true, textureSize, loadFont, assets = {} } = {}) {
    super();
    this.settings = {};
    this.loadFont = loadFont;
    this.urls = assets;
    this.sounds = new PreviewSounds(assets.sounds);
    this.container = container;
    this.onResults = onResults || (() => {});
    this.dice = [];
    this.mode = 'preview';
    this.spin = true;
    this.animateSculpt = animate; // animated sculpted pieces (fireworks inside the dice)
    this.theme = normalizeTheme({});
    this.assets = { texture: null, labels: {} };
    this.matCache = new Map();
    this.textureSize = textureSize || (Math.min(container.clientWidth, container.clientHeight) < 700 ? 256 : 384);
    this.highlight = null;
    this.globalBloom = previewBloom; // like game.dice3d.uniforms.globalBloom: 1 during the glow pass
    // Dice So Nice compatibility: special-effect classes and dice systems from loaded packs
    this.sfx = {};
    this.dsn = null; // a loaded pack's game.dice3d stand-in (attachDsn)
    this.sfxQueue = [];
    this.rollEffects = [];

    this.transparent = transparent;
    // renderer set up like Dice So Nice's (logarithmic depth, ACES tone mapping at exposure 1)
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: transparent, premultipliedAlpha, preserveDrawingBuffer: true, logarithmicDepthBuffer: true }));
    if (transparent) renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    const scene = (this.scene = new THREE.Scene());
    this.setBackground('#1d1a24');
    // meters per unit. S (a 16 mm d6) for Dice Forge's own dice, which themes are tuned at; a pack's dice are shown at
    // the size Dice So Nice gives them on a board this big (setWorldScale)
    this.S = S;
    const units = (this.units = new THREE.Group());
    units.scale.setScalar(S);
    scene.add(units);
    // environment reflections are built after the dice first appear (see _ensureEnvironment):
    // compiling the PMREM shaders is the slowest part of start-up on phones.
    scene.environmentIntensity = 1;

    // Dice So Nice's camera: 20° field of view straight down, screen-up = -Z
    const camera = (this.camera = new THREE.PerspectiveCamera(20, 1, 0.01, 10));
    camera.up.set(0, 0, -1);
    camera.position.set(0, 0.3, 0);
    camera.lookAt(0, 0, 0);

    // Dice So Nice's lights (realistic lighting): warm low directional key + strong hemisphere ambient
    const key = (this.key = new THREE.DirectionalLight(0xffd7a0, 0.1));
    key.position.set(-10, 40, -6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    // the shadow camera works in world (meter) space
    Object.assign(key.shadow.camera, { left: -16 * S, right: 16 * S, top: 16 * S, bottom: -16 * S, near: 1 * S, far: 50 * S });
    key.shadow.bias = -0.0005;
    key.shadow.radius = 4;
    units.add(key);
    units.add(key.target);
    units.add(new THREE.HemisphereLight(0xf0f0f0, 0x080820, 1.5));

    const floorMat = (this.floorMat = new THREE.ShadowMaterial({ opacity: 0.5, depthWrite: false }));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    units.add(floor);

    this.particles = new ParticleSystem(units);
    this.fx = new SetPieces(units, camera, this.particles, renderer, S);

    const controls = (this.controls = new OrbitControls(camera, interactive ? renderer.domElement : null));
    controls.enableDamping = true;
    // fixed viewpoint: no orbiting or panning, zoom only
    controls.enableRotate = false;
    controls.enablePan = false;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 0.05;
    controls.maxDistance = 1.5;
    controls.target.set(0, 0, 0);
    controls.addEventListener('change', () => (this.dirty = true));

    // physics
    const world = (this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -60, 0) }));
    world.allowSleep = true;
    world.broadphase = new CANNON.SAPBroadphase(world);
    this.diceMat = new CANNON.Material('dice');
    this.wallMat = new CANNON.Material('wall');
    world.addContactMaterial(new CANNON.ContactMaterial(this.diceMat, this.wallMat, { friction: 0.45, restitution: 0.35 }));
    world.addContactMaterial(new CANNON.ContactMaterial(this.diceMat, this.diceMat, { friction: 0.15, restitution: 0.3 }));
    const ground = new CANNON.Body({ mass: 0, material: this.wallMat, shape: new CANNON.Plane() });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(ground);
    this.walls = [];

    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new AbortController();
    if (interactive) this._bindPointer(this.pointer.signal);
    this._resize();
    this.observer = new ResizeObserver(() => this._resize());
    this.observer.observe(container);
    renderer.setAnimationLoop(() => this._tick());
  }

  /** Stop drawing until resume(), e.g. while the dice are off screen. A roll in flight freezes, then carries on. */
  pause() {
    if (this.disposed || this.pausedAt) return;
    this.pausedAt = performance.now();
    this.renderer.setAnimationLoop(null);
  }

  resume() {
    if (this.disposed || !this.pausedAt) return;
    this.rollStart += performance.now() - Math.max(this.pausedAt, this.rollStart || 0); // the 7 s cut-off waited too
    this.pausedAt = null;
    this.clock.getDelta();
    this.dirty = true;
    this.renderer.setAnimationLoop(() => this._tick());
  }

  /**
   * Stop everything, take the canvas out of the page and free the GPU. The scene can't be used again. Safe to call
   * twice, and while a theme is loading or compiling (that setTheme() then resolves without drawing anything).
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    if (this.controls.domElement) this.controls.dispose();
    this.pointer.abort();
    this.renderer.domElement.remove();
    this.sounds.dispose();
    this._clearMotion();
    for (const inst of this.sfxQueue) inst.destroy?.();
    for (const st of this.stages || []) st.dispose();
    for (const d of this.dice) { this._despawn(d); d.body._listeners = undefined; } // (cannon-es keeps the last bodies it stepped)
    this.dice = this.sfxQueue = this.stages = [];
    this._whenCompiled(() => {
      // Losing the context frees everything on the GPU. What the page's scenes share (geometries and textures of ours, and
      // three.js's own) lists each renderer that used it until disposed; another scene just uploads it again.
      const r = this.renderer, shared = new Set();
      this.scene.traverse((o) => {
        shared.add(o.geometry);
        for (const m of [o.material].flat()) if (m) for (const u of Object.values(r.properties.get(m).uniforms || {})) if (u?.value?.isTexture) shared.add(u.value);
      });
      for (const x of shared) x?.dispose();
      this._clearMaterials();
      this.scene.clear();
      r.dispose();
      r.forceContextLoss();
      r.info.programs = null; // the way back to the renderer from anything shared by an earlier theme, not in the scene now
    });
  }

  /** Run fn once three.js has stopped polling the programs it is compiling: disposing their materials sooner throws. */
  _whenCompiled(fn) {
    if (this.compiling) this.compiling.then(fn, fn); else fn();
  }

  _clearMaterials() {
    for (const mats of this.matCache.values()) {
      const textures = new Set();
      for (const m of [...mats, ...(mats.back || [])]) {
        for (const tex of [m.map, m.emissiveMap, m.bumpMap, m.transmissionMap, m.metalnessMap, m.roughnessMap]) if (tex) textures.add(tex);
        m.dispose();
      }
      for (const tex of textures) tex.dispose();
    }
    this.matCache.clear();
  }

  setBackground(color) {
    this.scene.background = this.transparent ? null : new THREE.Color(color);
    this.dirty = true;
  }

  // ---------- theme ----------
  /**
   * Dress the dice in a theme (docs/themes/SCHEMA.md); its image paths are relative to baseUrl, the theme file's own
   * absolute URL. Resolves once it is ready to draw. If another setTheme() starts meanwhile, the last one wins.
   */
  async setTheme(theme, baseUrl, loadedAssets) {
    const request = (this.themeRequest = {}), stale = () => this.disposed || request !== this.themeRequest;
    const t = normalizeTheme(theme);
    const assets = loadedAssets ?? await loadThemeAssets(t, baseUrl, this.loadFont);
    // a Daggerheart set's own looks for its Hope / Fear dice (theme.duality)
    const looks = {};
    for (const side of [DUALITY.hope, DUALITY.fear]) {
      const raw = dualityLook(theme, side);
      if (raw) { const lt = normalizeTheme(raw); looks[side] = { theme: lt, assets: await loadThemeAssets(lt, baseUrl, this.loadFont) }; }
    }
    await this.compiling?.catch(() => {});
    if (stale()) return;
    this._clearMotion();
    this.theme = t;
    this.assets = assets;
    this.looks = looks;
    this.localSystem = null;
    const profile = !t.dsn && energyProfile(t);
    if (profile) {
      this.localSystem = new DiceSystem(t.id, t.name);
      bindEnergy(this.localSystem, DiceSystem.DICE_EVENT_TYPE, profile, () => (this.settings.forge_energy ?? 100) / 100);
    }
    if (hasVoice(t.foundry?.impactSounds)) impactAudio(this.urls.sounds).catch(() => {}); // optional, never block a roll
    const presets = Object.values(t.effects || {}).flatMap(effect => effect?.preset || []);
    if (presets.includes('flurry')) loadFistGeometry(this.urls.fist);
    if (presets.includes('fireFerret') || presets.includes('ferretSneeze')) loadFerretGeometry(this.urls.ferret);
    if (this.dsn) this._dsnScale(); // a pack's set is shown at Dice So Nice's size, ours at S
    this._clearMaterials();
    for (const d of this.dice) this._applyLook(d);
    await this.looksReady();
    if (stale()) return;
    // Submit all new shaders together before the first draw. Lazy compilation
    // interleaves synchronous program checks with expensive glass/bloom passes.
    if (this.dice.length) {
      this.compiling = this.renderer.compileAsync(this.scene, this.camera);
      try { await this.compiling; }
      finally { this.compiling = null; }
    }
    this.dirty = true;
  }

  /**
   * A loaded Dice So Nice pack (host.js) whose dice this scene draws. Its dice are then built by the stand-in
   * DiceFactory, the way Dice So Nice builds them (world-size geometry, no scale, the pack's processMaterial callbacks
   * and its system callbacks), and its effects get a Dice So Nice-like box.
   */
  attachDsn(dice3d) {
    this.dsn = dice3d;
    dice3d.uniforms.globalBloom = this.globalBloom; // one glow-pass flag, read by dice shaders and effects alike
    dice3d.box = this._dsnBoxFor(dice3d.DiceFactory);
    this._dsnCache = { type: 'board' };
    this._dsnScale();
  }

  /**
   * Dice So Nice's board scale for this canvas (autoscale, its default): its dice are that big in meters, and the
   * scene takes the matching world scale while a pack's set is shown, so the module's dice sit in the layout at the
   * exact world size they have in Foundry on a screen this size. Dice Forge's own dice stay at S.
   */
  _dsnScale() {
    const packShown = !!(this.dsn && this.theme?.dsn);
    const el = this.renderer.domElement;
    const base = autoBaseScale(el.clientWidth || this.container.clientWidth || 1, el.clientHeight || this.container.clientHeight || 1);
    if (this.dsn) this.dsn.DiceFactory.setScale(base);
    this.dsnFraming = packShown; // and Dice So Nice's camera: its d6 edge spans the diagonal/26 (ours is closer)
    this.setWorldScale(packShown ? (base * DSN_D6_EDGE) / D6_EDGE_UNITS : S);
  }

  /** Meters per unit: the units group, dice roots, shadow camera and particle sizes follow. */
  setWorldScale(s) {
    if (s === this.S) return;
    this.S = s;
    this.units.scale.setScalar(s);
    Object.assign(this.key.shadow.camera, { left: -16 * s, right: 16 * s, top: 16 * s, bottom: -16 * s, near: 1 * s, far: 50 * s });
    this.key.shadow.camera.updateProjectionMatrix();
    this.fx.worldScale = s;
    for (const d of this.dice) if (!d.dsnBuilt) d.root.scale.setScalar(s);
    this._sfxBox = null;
    this._resize();
  }

  /** What Dice So Nice hands special effects as `box` (its DiceBox): scene, camera, renderer, factory, sound. */
  _dsnBoxFor(dicefactory) {
    return { scene: this.scene, camera: this.camera, renderer: this.renderer, dicefactory, diceScene: { animatedDiceDetected: false }, volume: 0.5, muteSoundSecretRolls: false, globalBloom: this.globalBloom };
  }

  /** Every die's look is built (pack dice are built asynchronously, like Dice So Nice's). */
  looksReady() {
    return Promise.all(this.dice.map((d) => d.lookReady));
  }

  _dieEvent(d, name, extra) {
    if (!d.system) return;
    const { result, role } = d.mesh.die;
    d.system.fire?.(name, { dice: d.mesh, type: d.type, result, role, ...extra });
  }

  _despawn(d) {
    d.lookToken = null;
    if (!d.system) return;
    d.mesh.die.onBoard = false;
    this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.DESPAWN);
    d.system = null;
  }

  /** Geometry + materials for a die; translucent themes get an inner back-face pass. */
  _applyLook(d) {
    this._despawn(d);
    const sysId = this.theme.dsn?.system;
    const sys = sysId && this.dsn?.systems.get(sysId);
    // a pack's Hope / Fear die look is its own dice set, `<set>-hope` / `<set>-fear`, as the module registers it
    const own = sys && d.duality && this.dsn.systems.get(`${sysId}-${d.duality}`);
    if (sys) return (d.lookReady = this._applyDsnLook(d, (own || sys).id));
    if (d.dsnBuilt) {
      // back from a pack's die (built by the factory, at world size): a mesh of our own again, under the S scale
      d.root.remove(d.mesh);
      d.mesh = new THREE.Mesh();
      Object.assign(d.mesh, { castShadow: true, receiveShadow: true, shape: d.shape, options: { secret: false } });
      d.mesh.layers.enableAll();
      d.mesh.userData.die = d;
      d.root.add(d.mesh);
      d.root.scale.setScalar(this.S);
      d.dsnBuilt = false;
      d.sculpt = d.back = null;
    }
    d.lookReady = Promise.resolve();
    this.dress(d);
    d.system = this.localSystem;
    d.mesh.die = { type: d.type, role: [].concat(this.theme.role || 'basic')[0], result: null, rolling: false, onBoard: true };
    this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.SPAWN);
  }

  /**
   * A pack's die, built by the stand-in DiceFactory exactly as Dice So Nice builds it on the board: whatever the pack
   * does to it (its spawn listener dresses it with sculpted pieces, its processMaterial callbacks set the
   * surface) happens here as in Foundry. The mesh is at world size, so its root group is not scaled.
   */
  async _applyDsnLook(d, system) {
    const token = (d.lookToken = {});
    const appearance = { system, colorset: system, systemSettings: this.settings, labelInkSettings: this.settings };
    this._dsnCache.textureCube = this.scene.environment;
    const mesh = await this.dsn.DiceFactory.create(this._dsnCache, d.type, appearance);
    if (d.lookToken !== token || !mesh) return;
    if (d.sculpt) { d.mesh.remove(d.sculpt); d.sculpt = null; }
    d.root.remove(d.mesh);
    mesh.receiveShadow = true;
    mesh.userData.die = d;
    mesh.userData.system = system; // Dice So Nice's throw engine tags each die with its dice set like this
    d.mesh = mesh;
    d.back = null;
    d.root.add(mesh);
    d.root.scale.setScalar(1);
    const sys = this.dsn.systems.get(system);
    const role = Object.keys(sys.roleDefaults || {})[0] || 'basic';
    mesh.die = { type: d.type, result: null, role, rolling: false, onBoard: true, appearance };
    d.system = sys;
    this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.SPAWN);
    this.dsn.box.diceScene.animatedDiceDetected = !!sys.animated;
    d.dsnBuilt = true;
    this.dirty = true;
  }

  /**
   * Run a Dice So Nice special effect (DiceSFX subclass from a pack) on a die, the way its DiceSFXManager does:
   * the class is initialised the first time it plays (unless it was on the user's list at start-up), the instance
   * is made at once and played after 100 ms plus up to 750 ms of random delay, then rendered every frame until it
   * says it's destroyed. Returns a promise of whether it played (false: play() declined, e.g. the second die of a
   * Daggerheart critical), also kept as window.diceScene.lastSFX for automation; null if there's no such effect.
   */
  playSFX(id, die, options = {}, moment = 'result', hit) {
    const cls = this.sfx[id];
    if (!cls || !die) return null;
    const box = this.dsn?.box || (this._sfxBox ||= this._dsnBoxFor({ baseScale: (this.S * D6_EDGE_UNITS) / DSN_D6_EDGE }));
    const delay = moment === 'result' ? this.sfxDelay ?? 100 + Math.floor(Math.random() * 751) : 0;
    const mesh = die.mesh, generation = this.motionGeneration;
    this.lastSFX = (async () => {
      let played = false;
      try {
        await (this.dsn ? this.dsn.initSFX(cls) : cls.init?.());
        const inst = new cls(box, mesh, { ...options });
        inst.moment = moment;
        inst.hit = hit;
        if (delay) await new Promise((r) => setTimeout(r, delay));
        if (this.disposed || (moment !== 'result' && generation !== this.motionGeneration)) return false;
        const r = await inst.play(options);
        played = r !== false;
        if (played && typeof inst.render === 'function') this.sfxQueue.push(inst);
        if (inst.enableGC) setTimeout(() => inst.destroy?.(), 6000); // Dice So Nice collects these when the board hides
      } catch (e) {
        console.error('special effect failed', id, e);
      }
      this.dirty = true;
      return played;
    })();
    return this.lastSFX;
  }

  /**
   * A die carrying a game system's effect trigger (Dice So Nice's term.options.sfx = { id, result }): plays every line
   * on the user's list (here: the packs' defaults) whose diceType is that trigger and whose results include it.
   * Returns the playSFX promises.
   */
  dsnTrigger(trigger, result, die) {
    const lines = (this.dsn?.sfxDefaults || []).filter((l) => l.diceType === trigger && [].concat(l.onResult).map(String).includes(result));
    return lines.map((l) => this.playSFX(l.specialEffect, die, l.options || {})).filter(Boolean);
  }

  // ---------- dice management ----------
  /**
   * spec: die types, e.g. ['d20','d6','d100','d10'] (d100 automatically paired), or { type, group, duality } entries
   * (duality 'hope' | 'fear': a Daggerheart duality die, which takes the set's Hope / Fear look)
   */
  setDice(types) {
    if (this.disposed) return;
    this._clearMotion();
    for (const d of this.dice) {
      this._despawn(d); this.scene.remove(d.root); this.world.removeBody(d.body);
      if (!d.dsnBuilt) this._whenCompiled(() => d.sculpt?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }));
    }
    this.dice = [];
    types.forEach((t) => (typeof t === 'string' ? this._addDie(t) : this._addDie(t.type, t.group, t.duality)));
    this.layoutPreview();
    this._ensureEnvironment();
  }

  _addDie(type, group, duality) {
    const shape = shapeOf(type);
    const geo = getDieGeometry(shape);
    const mesh = new THREE.Mesh();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Dice So Nice structure: a root group positioned in meters, holding the die mesh
    const root = new THREE.Group();
    root.scale.setScalar(this.S);
    root.add(mesh);
    this.scene.add(root);
    const poly = new CANNON.ConvexPolyhedron({
      vertices: geo.physics.vertices.map((v) => new CANNON.Vec3(v[0], v[1], v[2])),
      faces: geo.physics.faces,
    });
    const body = new CANNON.Body({ mass: 1, material: this.diceMat, shape: poly, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.15 });
    body.linearDamping = 0.12;
    body.angularDamping = 0.12;
    const die = { type, shape, geo, mesh, root, body, value: null, group, duality, pos: new THREE.Vector3() };
    mesh.shape = shape; // Dice So Nice effects read dicemesh.shape / dicemesh.options
    mesh.options = { secret: false };
    mesh.layers.enableAll(); // like Dice So Nice: dice take part in the glow pass
    mesh.userData.die = die;
    body.addEventListener('collide', ({ contact, body: other }) => {
      if (!this.rolling || this.held?.die === die) return;
      // Cannon dispatches both halves of a die/die contact.
      if (other.material === this.diceMat && other.id < body.id) return;
      const offset = contact.bi === body ? contact.ri : contact.rj;
      const position = new THREE.Vector3().copy(body.position).add(offset).multiplyScalar(this.S);
      const strength = Math.min(1, Math.abs(contact.getImpactVelocityAlongNormal()) / 14);
      const hit = { die, strength, position, table: other.material !== this.diceMat };
      if (this.recording) this.recording.hits.push({ ...hit, step: this.recording.steps + 1 }); else this._impact(hit);
    });
    this._applyLook(die);
    this.dice.push(die);
    return die;
  }

  _impact({ die, strength, position, table }) {
    this.sounds.play(this.theme.foundry?.impactSounds, strength, table);
    this._motion(die, 'collision', { strength, position });
  }

  /** Place a die: position in units (physics space), quaternion in world space. */
  _place(d, posUnits, quat) {
    if (posUnits) { d.pos.copy(posUnits); d.root.position.copy(posUnits).multiplyScalar(this.S); }
    if (quat) d.root.quaternion.copy(quat);
  }

  /** Camera position in units (our layout maths), from the meter-space camera. */
  _camUnits() {
    return this.camera.position.clone().divideScalar(this.S);
  }

  layoutPreview() {
    this._clearMotion();
    this.replay = null;
    this.rolling = false;
    this.mode = 'preview';
    this.dirty = true;
    for (const d of this.dice) if (d.body.world) this.world.removeBody(d.body);
    const n = this.dice.length;
    if (!n) return;
    const aspect = this.camera.aspect;
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * aspect * 1.3))));
    const rows = Math.ceil(n / cols);
    const gap = 3.2;
    this._fitCamera(cols, rows, gap);
    this.dice.forEach((d, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      const inRow = Math.min(cols, n - r * cols);
      d.home = new THREE.Vector3((c - (inRow - 1) / 2) * gap, 1.8, (r - (rows - 1) / 2) * gap);
      this._place(d, d.home);
      // show the highest face toward the camera
      const max = this.showValue && this.showValue <= (d.type === 'd100' ? 10 : d.geo.faces.length) ? this.showValue : d.type === 'd100' ? 10 : d.geo.faces.length;
      const toCam = new THREE.Vector3().subVectors(this._camUnits(), d.home).normalize();
      this._place(d, null, quaternionShowing(d.geo, max, toCam, this.camera.up.clone()));
      d.value = null;
    });
  }

  /**
   * Frame the dice straight down. Dice Forge's own preview shows a d6 edge over sqrt(w² + h²) / 13 pixels; a pack's
   * set is framed like Dice So Nice frames it in Foundry (its camera sees twice the board height, so a d6 edge of
   * 1.042 base scales covers 1.042 · sqrt(w² + h²) / 26 pixels). We pull back only if the line-up wouldn't fit.
   */
  _fitCamera(cols, rows, gap) {
    const el = this.renderer.domElement;
    const wpx = el.clientWidth || this.container.clientWidth || 1, hpx = el.clientHeight || this.container.clientHeight || 1;
    const frac = (Math.hypot(wpx, hpx) * (this.dsnFraming ? DSN_D6_EDGE / 26 : 1 / 13)) / hpx; // d6 edge / screen height
    let visH = D6_EDGE_UNITS / frac; // visible height in units at the table
    const needH = rows * gap + 1, needW = cols * gap + 1;
    visH = Math.max(visH, needH, needW / this.camera.aspect);
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const height = ((visH / 2) / tan) * this.S;
    this.camera.position.set(0, height, 0);
    this.camera.near = height / 50;
    this.camera.far = height * 3;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = height * 0.3;
    this.controls.maxDistance = height * 1.5;
    this.controls.update();
  }

  /** Bounds of the visible floor, used for the rolling tray walls. */
  _trayBounds() {
    const pts = [];
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    for (const [x, y] of [[-0.88, -0.8], [0.88, -0.8], [-0.88, 0.62], [0.88, 0.62]]) {
      this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const p = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(plane, p)) pts.push(p.divideScalar(this.S));
    }
    if (pts.length < 4) return { minX: -10, maxX: 10, minZ: -8, maxZ: 8 };
    // use the narrower (far) width so dice stay in view
    const far = pts.filter((p) => p.z < 0), near = pts.filter((p) => p.z >= 0);
    const halfW = Math.min(...pts.map((p) => Math.abs(p.x)));
    return {
      minX: -halfW, maxX: halfW,
      minZ: Math.max(...far.map((p) => p.z), -30),
      maxZ: Math.min(...near.map((p) => p.z), 30),
    };
  }

  _buildWalls() {
    for (const w of this.walls) this.world.removeBody(w);
    this.walls = [];
    const b = (this.bounds = this._trayBounds());
    const add = (pos, euler) => {
      const body = new CANNON.Body({ mass: 0, material: this.wallMat, shape: new CANNON.Plane() });
      body.position.set(...pos);
      body.quaternion.setFromEuler(...euler);
      this.world.addBody(body);
      this.walls.push(body);
    };
    add([b.minX, 0, 0], [0, Math.PI / 2, 0]);
    add([b.maxX, 0, 0], [0, -Math.PI / 2, 0]);
    add([0, 0, b.minZ], [0, 0, 0]);
    add([0, 0, b.maxZ], [0, Math.PI, 0]);
    add([0, 30, 0], [Math.PI / 2, 0, 0]);
  }

  /**
   * The button throws from the bottom edge. A shaken tray lifts dice in place.
   * values: what each die has to land on, in setDice() order and as results() reports it (10 for a d10's 0 and a d100's
   * 00); null leaves a die to chance. Such a roll is always a throw from the edge (stroke is ignored), and its dice
   * can't be caught in the air.
   */
  roll(stroke, { values } = {}) {
    if (!this.dice.length) return;
    if (values) {
      stroke = null;
      this.dice.forEach((d, i) => {
        if (values[i] != null && !d.geo.faces.some((f) => f.value === values[i])) throw new RangeError(`a ${d.type} can't land on ${values[i]}`);
      });
      this.letGo?.();
    }
    this.replay = null;
    if (this.mode !== 'roll') {
      this.mode = 'roll';
      this.spin = this.spin; // keep setting
    }
    this._clearMotion();
    this._buildWalls();
    const b = this.bounds;
    const w = b.maxX - b.minX;
    this.dice.forEach((d, i) => {
      const body = d.body;
      if (!body.world) this.world.addBody(body);
      body.type = CANNON.Body.DYNAMIC;
      body.wakeUp();
      if (stroke) {
        const r = d.geo.radius;
        body.position.set(THREE.MathUtils.clamp(d.pos.x, b.minX+r, b.maxX-r), Math.max(d.pos.y, r),
          THREE.MathUtils.clamp(d.pos.z, b.minZ+r, b.maxZ-r));
        body.quaternion.copy(d.root.quaternion);
        body.velocity.setZero();
        body.angularVelocity.setZero();
      } else {
        const x = b.minX + 1.5 + Math.random() * (w - 3);
        body.position.set(x, 3 + (i % 3) * 1.6, b.maxZ - 1.6 - Math.random() * 1.5);
        body.quaternion.setFromEuler(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
        const depth = b.maxZ - b.minZ;
        const speed = depth * (0.9 + Math.random() * 0.6);
        body.velocity.set((Math.random() - 0.5) * 10, 1 + Math.random() * 3, -speed);
        body.angularVelocity.set((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40);
      }
      d.value = null;
      d.settleTime = 0;
      d.fresh = true;
      this._place(d, body.position, body.quaternion);
    });
    this.rolling = true;
    if (values) this._rehearse(values);
    for (const d of this.dice) this._motion(d, 'trail');
    this.rollStart = performance.now();
    this.rollWorldStart = this.world.time;
    if (stroke) this.shakeDice(stroke);
  }

  /**
   * Run the throw that roll() just set up to its end, unseen, and keep every step. Each die is then turned by the
   * symmetry of its solid that carries the wanted face onto the one that landed: it is the same shape in the same
   * places, so the recording is still that throw, now ending on the right face. _tick plays it back.
   */
  _rehearse(values) {
    const rec = (this.recording = { steps: 0, hits: [], paths: this.dice.map(() => []), time: 0 });
    const keep = () => this.dice.forEach((d, i) => rec.paths[i].push({ p: new THREE.Vector3().copy(d.body.position), q: new THREE.Quaternion().copy(d.body.quaternion), settled: d.settleTime }));
    keep();
    for (let done = false; !done; rec.steps++) {
      this.world.step(STEP);
      for (const d of this.dice) this._place(d, d.body.position, d.body.quaternion);
      const late = rec.steps * STEP > 7;
      done = this._settle(STEP, late) || late;
      keep();
    }
    this.recording = null;
    this.replay = rec;
    this.dice.forEach((d, i) => {
      if (values[i] != null) {
        const turn = symmetryOnto(d.geo, values[i], d.value);
        for (const pose of rec.paths[i]) pose.q.multiply(turn);
      }
      d.body.velocity.setZero();
      d.body.angularVelocity.setZero();
      d.body.sleep();
      d.value = null;
    });
    this._playBack(0);
  }

  /** Move the dice along a rehearsed roll, with its impacts. */
  _playBack(dt) {
    const rec = this.replay;
    rec.time += dt;
    const step = Math.min(rec.steps, Math.floor(rec.time / STEP));
    this.dice.forEach((d, i) => {
      const { p, q, settled } = rec.paths[i][step];
      d.body.position.copy(p);
      d.body.quaternion.copy(q);
      d.settleTime = settled;
      this._place(d, p, q);
    });
    while (rec.hits.length && rec.hits[0].step <= step) this._impact(rec.hits.shift());
    if (step < rec.steps) return;
    this.replay = null;
    for (const d of this.dice) d.value = readTopValue(d.geo, d.root.quaternion);
    this._landed();
  }

  /** One bounded kick per reversal. Keep some momentum from collisions,
   * and only lift dice near the floor so repeated strokes can't fly away. */
  shakeDice({ right, up, lift, strength }) {
    if (this.replay) return;
    const speed = 9 + 16*strength;
    const scatter = () => Math.random() - .5;
    for (const d of this.dice) {
      const b = d.body;
      b.wakeUp();
      d.settleTime = 0;
      d.value = null;
      const v = b.velocity, spin = b.angularVelocity;
      const spread = .18 + .65*lift;
      v.x = .24*v.x + speed*(right + spread*scatter());
      v.z = .24*v.z + speed*(-up + spread*scatter());
      if (b.position.y <= 2*d.geo.radius) v.y = Math.max(v.y, 4 + 4*strength + 5*lift + scatter());
      const tumble = 10 + 12*strength;
      spin.set(.2*spin.x + tumble*(-up + scatter()), .2*spin.y + tumble*scatter(),
        .2*spin.z + tumble*(-right + scatter()));
    }
    this.rollStart = performance.now();
  }

  // ---------- pointer interaction ----------
  _bindPointer(signal) {
    const el = this.renderer.domElement;
    const on = (type, fn, options) => el.addEventListener(type, fn, { ...options, signal });
    el.style.touchAction = 'none';
    const ndc = new THREE.Vector2();
    const toNdc = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      return ndc;
    };
    let drag = null, endDrag = () => {};
    // two-finger pinch (touch): zoom toward the point between the fingers and pan with them. It takes over from a die
    // drag (the first finger usually lands on a die) and from OrbitControls (which can only dolly to the centre).
    const touches = new Map();
    let pinch = null;
    const table = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(), hit2 = new THREE.Vector3();
    const mid = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) }; };
    const onTable = (m, out) => { this.raycaster.setFromCamera(toNdc({ clientX: m.x, clientY: m.y }), this.camera); return this.raycaster.ray.intersectPlane(table, out); };
    on('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        if (drag) endDrag(e);
        this.controls.enabled = false;
        pinch = mid();
        e.stopImmediatePropagation(); e.preventDefault();
      }
    }, { capture: true });
    on('pointermove', (e) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || touches.size < 2) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const m = mid();
      if (!onTable(pinch, hit)) { pinch = m; return; }
      // dolly by the change in finger spread, keeping the table point under the fingers' midpoint
      const cam = this.camera, tgt = this.controls.target;
      const off = cam.position.clone().sub(tgt), dist = off.length();
      const nd = THREE.MathUtils.clamp(dist * (pinch.span / Math.max(1, m.span)), this.controls.minDistance, this.controls.maxDistance);
      cam.position.copy(tgt).addScaledVector(off.normalize(), nd);
      cam.updateMatrixWorld();
      if (onTable(m, hit2)) {
        const shift = hit.sub(hit2); shift.y = 0;
        cam.position.add(shift); tgt.add(shift);
        const b = this.bounds, lim = (v, lo, hi) => (lo < hi ? THREE.MathUtils.clamp(v, lo, hi) : v);
        if (b) { const S = this.S, cx = lim(tgt.x / S, b.minX, b.maxX) * S, cz = lim(tgt.z / S, b.minZ, b.maxZ) * S; cam.position.x += cx - tgt.x; cam.position.z += cz - tgt.z; tgt.x = cx; tgt.z = cz; }
      }
      cam.updateMatrixWorld();
      pinch = m;
      this.dirty = true;
    }, { capture: true });
    const lift = (e) => {
      if (!touches.delete(e.pointerId)) return;
      if (pinch && touches.size < 2) { pinch = null; this.controls.enabled = true; this.controls.update(); }
    };
    on('pointerup', lift, { capture: true });
    on('pointercancel', lift, { capture: true });
    on('pointerdown', (e) => {
      if (!e.isPrimary || pinch || this.replay) return;
      this.raycaster.setFromCamera(toNdc(e), this.camera);
      const hits = this.raycaster.intersectObjects(this.dice.map((d) => d.mesh));
      // the ray may hit a sculpted piece on the die (cord, leaves, stones…): walk up to the die itself
      let die = null, at = null;
      for (const h of hits) { for (let o = h.object; o && !die; o = o.parent) die = o.userData?.die || null; if (die) { at = h.point; break; } }
      if (!die) return;
      this.controls.enabled = false;
      el.setPointerCapture(e.pointerId);
      // Wait for real movement before creating a physics joint. A tap
      // must leave the body asleep and its result intact.
      drag = { kind: 'tap', die, at, x: e.clientX, y: e.clientY, id: e.pointerId, mode: this.mode };
      e.preventDefault();
    });
    const beginDrag = ({ die, at, x, y }, e) => {
      if (this.mode === 'preview') {
        drag = { die, kind: 'rotate', x, y };
      } else {
        // pick it up where the pointer touched it, as Dice So Nice does: a joint pins that point of the die to an
        // invisible hand that follows the pointer (see _steerHeld). The die stays a physical body, so it hangs from the
        // grab point, swings and turns when shaken (a grab off-centre turns it more), and still shoves other dice aside.
        const body = die.body;
        if (!body.world) this.world.addBody(body);
        if (!this.walls.length) this._buildWalls();
        body.allowSleep = false;
        body.wakeUp();
        const r = die.geo.radius, p = at.clone().divideScalar(this.S);
        const pivot = body.quaternion.inverse().vmult(new CANNON.Vec3(p.x - body.position.x, p.y - body.position.y, p.z - body.position.z));
        if (pivot.length() > r) pivot.scale(r / pivot.length(), pivot); // a hit on a sculpted piece: keep the pivot on the die
        const hand = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: 0, collisionFilterMask: 0 });
        hand.position.copy(body.position.vadd(body.quaternion.vmult(pivot)));
        this.world.addBody(hand);
        const joint = new CANNON.PointToPointConstraint(body, pivot, hand, new CANNON.Vec3(0, 0, 0), 4000);
        this.world.addConstraint(joint);
        body.linearDamping = 0.35; body.angularDamping = 0.15; // the air in a closed hand: swings settle, spin carries
        drag = {
          die, kind: 'throw', samples: [], hand, joint,
          height: r + 1.4 + pivot.length(), // the hand's height: the die hangs below it
          target: new THREE.Vector3(hand.position.x, hand.position.y, hand.position.z),
        };
        this.held = drag;
        this.dragging = true;
        die.value = null;
        el.style.cursor = 'grabbing';
      }
      drag.id = e.pointerId;
    };
    // hover: a grab cursor over a die in roll mode (one raycast per frame at most)
    let hoverQueued = false, hoverEvt = null;
    on('pointermove', (e) => {
      if (e.pointerType === 'touch' || drag || this.mode !== 'roll') { if (!drag && el.style.cursor) el.style.cursor = ''; return; }
      hoverEvt = e;
      if (hoverQueued) return;
      hoverQueued = true;
      requestAnimationFrame(() => {
        hoverQueued = false;
        if (drag || this.mode !== 'roll' || !hoverEvt) return;
        this.raycaster.setFromCamera(toNdc(hoverEvt), this.camera);
        el.style.cursor = this.raycaster.intersectObjects(this.dice.map((d) => d.mesh)).length ? 'grab' : '';
      });
    });
    on('pointerleave', () => { if (!drag) el.style.cursor = ''; });
    on('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId || pinch || drag.mode && drag.mode !== this.mode) return;
      if (drag.kind === 'tap') {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6 || !this.dice.includes(drag.die)) return;
        beginDrag(drag, e);
      }
      if (drag.kind === 'rotate') {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY;
        const camRight = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
        const camUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
        const axis = camUp.multiplyScalar(dx).add(camRight.multiplyScalar(dy));
        const ang = axis.length() * 0.012;
        if (ang > 0) {
          const q = new THREE.Quaternion().setFromAxisAngle(axis.normalize(), ang);
          drag.die.root.quaternion.premultiply(q);
        }
        drag.die.userInteracted = performance.now();
        this.dirty = true;
      } else {
        this._moveThrow(drag, toNdc(e));
      }
    });
    const end = (e) => {
      if (!drag || (e.type !== 'pointerdown' && e.pointerId !== drag.id)) return;
      if (drag.kind === 'tap' && e.type === 'pointerup' && this.mode === drag.mode && !this.rolling &&
          this.dice.includes(drag.die) && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) {
        this._dieEvent(drag.die, DiceSystem.DICE_EVENT_TYPE.CLICK, { position: drag.at });
        this.dirty = true;
      }
      this.controls.enabled = true;
      if (drag.joint) { this.world.removeConstraint(drag.joint); this.world.removeBody(drag.hand); }
      if (drag.kind === 'throw' && this.mode === 'roll') {
        const die = drag.die, body = die.body;
        // let go: it flies off with the motion and spin it had in the hand, nothing added. Clamped, so a wild swipe
        // stays on the table.
        body.allowSleep = true;
        body.linearDamping = 0.12; body.angularDamping = 0.12;
        body.wakeUp();
        const v = body.velocity, sp = Math.hypot(v.x, v.z), max = 45;
        if (sp > max) { v.x *= max / sp; v.z *= max / sp; }
        die.settleTime = 0;
        this._motion(die, 'trail');
        die.fresh = true; // its result counts for crit/fumble effects when it lands
        this.rolling = true;
        this.rollStart = performance.now();
        el.style.cursor = 'grab';
      }
      if (drag?.die) drag.die.userInteracted = 0; // auto-spin picks up again as soon as the die is let go
      drag = null;
      this.held = null;
      this.dragging = false;
    };
    endDrag = end;
    this.letGo = () => end({ type: 'pointerdown' }); // whatever die is in the hand
    on('pointerup', end);
    on('pointercancel', end);
  }

  _moveThrow(drag, ndc) {
    if (!this.walls.length) this._buildWalls();
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -drag.height * this.S), p);
    p.divideScalar(this.S);
    const b = this.bounds, m = drag.die.geo.radius * 1.05;
    p.x = THREE.MathUtils.clamp(p.x, b.minX + m, b.maxX - m);
    p.z = THREE.MathUtils.clamp(p.z, b.minZ + m, b.maxZ - m);
    drag.target.set(p.x, drag.height, p.z);
    const t = performance.now();
    drag.samples.push({ x: p.x, z: p.z, t });
    while (drag.samples.length > 2 && t - drag.samples[0].t > 90) drag.samples.shift();
  }

  /**
   * The hand holding a die, once per frame before the physics step: it chases the pointer target by velocity, and the
   * joint drags the die along by the point it was grabbed at. All the swinging and turning is the physics'.
   */
  _steerHeld(dt) {
    const h = this.held;
    if (!h?.hand || this.mode !== 'roll' || dt <= 0) return;
    // follow: close most of the gap this frame, lifting smoothly off the table; speed capped so it can't tunnel
    const body = h.hand, p = body.position, tg = h.target;
    const follow = Math.min(1, dt * 22) / dt;
    let ux = (tg.x - p.x) * follow, uy = (tg.y - p.y) * Math.min(1, dt * 12) / dt, uz = (tg.z - p.z) * follow;
    const sp = Math.hypot(ux, uy, uz), cap = 90;
    if (sp > cap) { ux *= cap / sp; uy *= cap / sp; uz *= cap / sp; }
    body.velocity.set(ux, uy, uz);
  }

  // ---------- loop ----------
  _resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    // particle size is in world units: convert to pixels at distance 1
    // (sizes are in units, the view is in meters)
    this.particles.setScale((this.S * h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.dirty = true;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.mode === 'preview' && this.dice.length) this.layoutPreview();
    else if (this.mode === 'roll') this._buildWalls();
  }

  _ensureEnvironment() {
    if (this._envQueued) return;
    this._envQueued = true;
    // Dice So Nice lights dice with an HDR environment (Poly Haven, CC0); built after the first frame
    const build = () => {
      if (this.disposed) return;
      new HDRLoader().load(this.urls.environment || new URL('../env/shanghai_bund_1k.hdr', import.meta.url).href, (tex) => {
        if (this.disposed) return;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromEquirectangular(tex).texture;
        tex.dispose();
        pmrem.dispose();
        this.dirty = true;
      }, undefined, () => {
        if (this.disposed) return;
        const pmrem = new THREE.PMREMGenerator(this.renderer); // offline fallback
        this.scene.environment = pmrem.fromScene(studioEnvironment(), 0, 0.1, 100, { size: 64 }).texture;
        pmrem.dispose();
        this.dirty = true;
      });
    };
    requestAnimationFrame(() => setTimeout(build, 30));
  }

  /**
   * Dice So Nice's glow: when any die has emissive parts, it renders a bloom pass (UnrealBloom, strength 1.1,
   * radius 0.2, threshold 0) in which meshes outside layer 1 are black, then adds it over the normal render.
   */
  _setupBloom() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    const pass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(size, 1.1, 0.2, 0);
    // the glow is a heavy blur: its scene pass needs no MSAA
    const bloomTarget = target.clone(); bloomTarget.samples = 0;
    const bloom = (this.bloomComposer = new EffectComposer(r, bloomTarget));
    bloom.renderToScreen = false;
    bloom.addPass(pass);
    bloom.addPass(this.bloomPass);
    const blend = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { baseTexture: { value: null }, bloomTexture: { value: bloom.renderTarget2.texture } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D baseTexture; uniform sampler2D bloomTexture; varying vec2 vUv;
        void main(){ vec4 b = texture2D(baseTexture, vUv); vec4 g = texture2D(bloomTexture, vUv);
          float lum = 0.21 * g.r + 0.71 * g.g + 0.07 * g.b; gl_FragColor = vec4(b.rgb + g.rgb, max(b.a, lum)); }`,
    }), 'baseTexture');
    blend.needsSwap = true;
    const gamma = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){ vec4 t = texture2D(tDiffuse, vUv); gl_FragColor = sRGBTransferOETF(t);
          gl_FragColor.a = max(gl_FragColor.a, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b))); }`,
    }));
    const fin = (this.finalComposer = new EffectComposer(r, target));
    fin.addPass(pass);
    fin.addPass(blend);
    fin.addPass(gamma);
    this._bloomLayer = new THREE.Layers();
    this._bloomLayer.set(1);
    this._dark = new THREE.MeshBasicMaterial({ color: 'black' });
    this._saved = new Map();
    // fast path: the bloom image added straight onto the normal (on-screen, canvas-antialiased) render
    this._glowQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tBloom: { value: bloom.renderTarget2.texture } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tBloom; varying vec2 vUv;
        void main(){ vec3 g = texture2D(tBloom, vUv).rgb; gl_FragColor = vec4(sRGBTransferOETF(vec4(g, 1.0)).rgb, 1.0); }`,
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this._glowQuad.frustumCulled = false;
    this._glowScene = new THREE.Scene(); this._glowScene.add(this._glowQuad);
    this._glowCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  /**
   * The glow, cheaply (default; ?glow=dsn renders it exactly the way Dice So Nice does, for comparisons). Same look:
   * the bloom image (a heavy blur) is rendered at half resolution, without the glass dice's transmission pass (it is
   * blurred away anyway), and added onto the normal render, which goes straight to the screen with the canvas's own
   * antialiasing instead of through a full-resolution half-float MSAA target and two full-screen passes.
   * Dice So Nice's pipeline costs a 60 fps frame's whole budget with glass dice on a retina screen; this costs ~1/4.
   */
  _renderFastGlow(size) {
    const d = this.glowHalf === false ? 1 : 2, bw = Math.ceil(size.x / d), bh = Math.ceil(size.y / d);
    if (this._bloomSize !== bw + 'x' + bh) { this._bloomSize = bw + 'x' + bh; this.bloomComposer.setSize(bw, bh); }
    this.globalBloom.value = 1;
    const glass = [];
    this.scene.traverseVisible((o) => {
      if (!o.isMesh) return;
      if (!this._bloomLayer.test(o.layers)) { this._saved.set(o, o.material); o.material = this._dark; return; }
      if (this.glowGlass !== true) for (const m of [o.material].flat()) if (m?.transmission > 0) { glass.push([m, m.transmission]); m.transmission = 0; }
    });
    // the backdrop never glows (in Foundry the dice canvas is transparent: there is no backdrop to bloom)
    const bg = this.scene.background; this.scene.background = null;
    this.bloomComposer.render();
    this.scene.background = bg;
    for (const [o, m] of this._saved) o.material = m;
    this._saved.clear();
    for (const [m, t] of glass) m.transmission = t;
    this.globalBloom.value = 0;
    const r = this.renderer;
    r.setRenderTarget(null);
    r.render(this.scene, this.camera);
    const ac = r.autoClear; r.autoClear = false;
    r.render(this._glowScene, this._glowCam);
    r.autoClear = ac;
  }

  _render() {
    if (this.disposed) return;
    // Dice So Nice's rule: the glow pass runs whenever anything visible has a non-black emissive colour (not only
    // themes with an "emissive" glow), and it swaps every other mesh's material while it renders
    let hasEmissive = false;
    // (dice carry one material per face: check every material of a mesh, not only a single one)
    const glows = (m) => m?.emissive && (m.emissive.r || m.emissive.g || m.emissive.b);
    if (this.dice.length) this.scene.traverseVisible((o) => { if (!hasEmissive && o.material && (Array.isArray(o.material) ? o.material.some(glows) : glows(o.material))) hasEmissive = true; });
    this.glowPass = hasEmissive; // read by `forge check`: a glowing theme must run the glow pass
    if (!hasEmissive) { this.renderer.render(this.scene, this.camera); return; }
    if (!this.finalComposer) this._setupBloom();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.glowMode !== 'dsn') return this._renderFastGlow(size);
    if (this._bloomSize !== size.x + 'x' + size.y) {
      this._bloomSize = size.x + 'x' + size.y;
      this.bloomComposer.setSize(size.x, size.y);
      this.finalComposer.setSize(size.x, size.y);
    }
    this.globalBloom.value = 1;
    this.scene.traverseVisible((o) => { if (o.isMesh && !this._bloomLayer.test(o.layers)) { this._saved.set(o, o.material); o.material = this._dark; } });
    this.bloomComposer.render();
    for (const [o, m] of this._saved) o.material = m;
    this._saved.clear();
    this.globalBloom.value = 0;
    this.finalComposer.render();
  }

  _clearMotion() {
    this.motionGeneration = (this.motionGeneration || 0) + 1;
    for (const { fx } of this.rollEffects) fx.dispose();
    this.rollEffects.length = 0;
    for (const inst of this.sfxQueue) if (inst.moment === 'throw' || inst.moment === 'collide') inst.destroy?.();
    for (const d of this.dice) if (d.mesh.die) d.mesh.die.rolling = false;
  }

  _motion(die, kind, hit) {
    const cfg = this._fx(kind);
    if (!cfg) return;
    if (kind === 'trail') {
      // Re-throwing a grabbed die starts a fresh path at the release point.
      for (const entry of this.rollEffects) if (entry.die === die && entry.kind === kind) entry.stopped = true;
      for (const inst of this.sfxQueue) if (inst.dicemesh === die.mesh && inst.moment === 'throw') inst.destroy?.();
    }
    if (cfg.preset === 'dsn-sfx') {
      die.mesh.die.rolling = true;
      this.playSFX(cfg.id, die, {}, hit ? 'collide' : 'throw', hit);
      return;
    }
    const fx = startRollFX(this, die.mesh, cfg, kind, hit, (this.settings['forge_' + kind] ?? 100) / 100);
    if (fx) this.rollEffects.push({ fx, die, kind });
  }

  // ---------- particle effects (theme.effects) ----------
  _fx(kind) {
    const fx = this.theme.effects;
    return fx && fx[kind] ? fx[kind] : null;
  }

  /** Does this die's result trigger the effect? cfg.dice (default d20), cfg.value: 'max' | 'min' | [numbers]. */
  _matches(cfg, d, fallback) {
    const dice = cfg.dice || ['d20'];
    if (!dice.includes(d.type) || d.value == null) return false;
    const want = cfg.value ?? fallback;
    const max = d.type === 'd100' ? 10 : d.geo.faces.length === 4 ? 4 : d.geo.faces.length;
    if (want === 'max') return d.value === max;
    if (want === 'min') return d.value === 1;
    return Array.isArray(want) && want.includes(d.value);
  }

  /** Play one effect slot (a config or a list of layered configs) — set pieces or particle presets. */
  _playEffect(kind, cfg, pos, die, extra = {}) {
    const defaults = { crit: 'firework', fumble: 'fizzle' };
    const layers = Array.isArray(cfg) ? cfg : [cfg];
    const sfx = layers.filter((l) => l.preset === 'dsn-sfx');
    for (const l of sfx) this.playSFX(l.id, die, l.options);
    const base = this.urls.emblems;
    const ours = layers.filter((l) => l.preset !== 'dsn-sfx')
      .map((l) => (base && l.emblem ? { ...l, emblem: new URL(l.emblem, new URL(base, document.baseURI)).href } : l));
    // same runner as the exported Foundry module, so the preview matches what players see
    const level = (this.settings.forge_result ?? 100) / 100;
    if (ours.length && die && level) {
      this._sfxBox ||= this._dsnBoxFor({ baseScale: (this.S * D6_EDGE_UNITS) / DSN_D6_EDGE });
      (this.stages ||= []).push(new ForgeStage(this._sfxBox, die.mesh, ours.length === 1 ? ours[0] : ours, kind, level));
    }
    this.dirty = true;
  }

  /** Crit/fumble effects for the dice that landed. freshOnly: just the dice thrown since the last results (a die
   * picked up and flung again shouldn't set off a neighbour's crit a second time). */
  _resultEffects(freshOnly = false) {
    // (a neighbour the thrown die knocked onto another face counts as fresh too)
    const dice = freshOnly ? this.dice.filter((d) => d.fresh || d.value !== d.landedValue) : this.dice;
    for (const d of this.dice) { d.fresh = false; d.landedValue = d.value; }
    for (const d of dice) {
      if (!d.mesh.die) continue;
      d.mesh.die.rolling = false;
      d.mesh.die.result = d.type === 'd100' ? d.value % 10 : d.value;
      this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.RESULT);
    }
    for (const [kind, fallback] of [['crit', 'max'], ['fumble', 'min']]) {
      const cfg = this._fx(kind);
      if (!cfg) continue;
      const rule = Array.isArray(cfg) ? cfg[0] : cfg;
      for (const d of dice) if (this._matches(rule, d, fallback)) this._playEffect(kind, cfg, d.pos, d);
    }
    for (const pair of this._dualityPairs()) if (dice.includes(pair.hope) || dice.includes(pair.fear)) this._dualityEffect(pair, dualityOutcome(pair.hope.value, pair.fear.value));
  }

  /** Daggerheart duality rolls among the dice: { hope, fear } d12 pairs (tagged d.duality, paired by d.group). */
  _dualityPairs() {
    const pairs = new Map();
    for (const d of this.dice) if (d.duality) (pairs.get(d.group) || pairs.set(d.group, {}).get(d.group))[d.duality] = d;
    return [...pairs.values()].filter((p) => p.hope && p.fear);
  }

  /**
   * A duality roll's effects. A Dice So Nice pack's play as in Foundry: its lines on Daggerheart's trigger, on the dice
   * Daggerheart marks (both on a critical, else the higher one). Dice Forge's own theme: its crit, once, on a critical
   * (what the exported module's shared duality effect does). Returns the effects' promises (whether each played).
   */
  _dualityEffect(pair, result) {
    if (!result) return [];
    if (this.dsn && this.theme?.dsn) {
      const carriers = result === DUALITY.critical ? [pair.hope, pair.fear] : [pair[result]];
      return carriers.flatMap((d) => this.dsnTrigger(DUALITY.trigger, result, d));
    }
    if (result !== DUALITY.critical) {
      // with Hope / with Fear: the set's own small effect on the higher die (only sets made for Daggerheart have one)
      const cfg = outcomeEffect(this.theme, result);
      if (!cfg) return [];
      this._playEffect('crit', cfg, pair[result].pos, pair[result]);
      return [Promise.resolve(true)];
    }
    if (!isDualityCrit(this.theme)) return [];
    this._playEffect('crit', this._fx('crit'), pair.hope.pos, pair.hope);
    return [Promise.resolve(true)];
  }

  /**
   * Play a duality outcome ('critical' | 'hope' | 'fear') on the Hope / Fear pair (else the first two dice), for
   * previews and the harness. Resolves to whether each effect played, e.g. [true, false] for a pack's critical.
   */
  previewDuality(result = DUALITY.critical) {
    const pair = this._dualityPairs()[0] || (this.dice.length >= 2 && { hope: this.dice[0], fear: this.dice[1] });
    if (!pair) return Promise.resolve([]);
    return Promise.all(this._dualityEffect(pair, result));
  }

  /** Play a theme effect on the first matching (or first) die — for previews. kind: crit|fumble */
  previewEffect(kind) {
    if (kind === DUALITY.hope || kind === DUALITY.fear) {
      // Daggerheart's with Hope / with Fear, on a d12 (the duality dice) if there is one
      // (the duality pair's own die when there is one: with Fear plays on the Fear die)
      const d = this.dice.find((x) => x.duality === kind) || this.dice.find((x) => x.type === 'd12') || this.dice[0], cfg = outcomeEffect(this.theme, kind);
      if (!d || !cfg) return false;
      this._playEffect('crit', cfg, d.pos, d);
      return true;
    }
    const cfg = this._fx(kind);
    if (!cfg) return false;
    const want = (Array.isArray(cfg) ? cfg[0] : cfg).dice || ['d20'];
    const d = this.dice.find((x) => want.includes(x.type)) || this.dice[0];
    if (!d) return false;
    // Audition the glow along with the effect without changing the rolled value.
    const result = kind === 'crit' ? (d.type === 'd100' ? 9 : Number(d.type.slice(1))) : (d.type === 'd100' ? 0 : 1);
    this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.RESULT, { result });
    this._playEffect(kind, cfg, d.pos, d, { strength: 1.2 });
    return true;
  }

  /**
   * The dice's surfaces in terms that don't depend on how big a die is or how it's scaled, one per die type: what
   * `forge check` compares between Dice Forge's own dice and the same set's dice built by Dice So Nice's (stand-in)
   * factory. Glass depth is in die radii: thickness is read in the die's object units, attenuationDistance in world
   * units (three.js), so both are divided by the die's radius in those units.
   */
  materialReport({ foreground, background } = this.theme || {}) {
    const out = {};
    // how opaque the numerals and the body come out: opacity × the map's alpha × the alphaMap, over the texels that
    // are clearly numeral or clearly body (the fire dice's numerals faded to 6% in Foundry with nothing flagging it)
    const alphas = (m) => {
      const img = m.map?.image;
      if (!foreground || !background || !img?.width) return {};
      const c = document.createElement('canvas'), w = (c.width = 128), h = (c.height = 128);
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      let a = null;
      if (m.alphaMap?.image?.width) { x.clearRect(0, 0, w, h); x.drawImage(m.alphaMap.image, 0, 0, w, h); a = x.getImageData(0, 0, w, h).data; }
      const rgb = (col) => { const v = new THREE.Color(String([col].flat()[0]).slice(0, 7)).getHex(); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
      const fg = rgb(foreground), bg = rgb(background), num = [], body = [];
      if (Math.hypot(fg[0] - bg[0], fg[1] - bg[1], fg[2] - bg[2]) < 60) return {};   // too alike to tell their texels apart
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 3) continue;   // empty atlas cells
        const df = Math.hypot(d[i] - fg[0], d[i + 1] - fg[1], d[i + 2] - fg[2]), db = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
        const al = (m.transparent ? m.opacity : 1) * (d[i + 3] / 255) * (a ? a[i + 1] / 255 : 1);
        if (df < 30 && df < db * 0.5) num.push(al); else if (db < 30 && db < df * 0.5) body.push(al);
      }
      const med = (v) => (v.length ? +v.sort((p, q) => p - q)[v.length >> 1].toFixed(2) : null);
      return { numeralAlpha: med(num), bodyAlpha: med(body) };
    };
    for (const d of this.dice) {
      if (out[d.type]) continue;
      const m = [d.mesh.material].flat()[0];
      if (!m) continue;
      d.mesh.updateWorldMatrix(true, false);
      if (!d.mesh.geometry.boundingSphere) d.mesh.geometry.computeBoundingSphere();
      const r = d.mesh.geometry.boundingSphere.radius, e = d.mesh.matrixWorld.elements, ws = Math.hypot(e[0], e[1], e[2]);
      const n = (v) => (typeof v === 'number' ? +v.toFixed(3) : v);
      out[d.type] = {
        normalStrength: m.normalMap ? n(m.normalScale.x) : 0,
        material: m.type, roughness: n(m.roughness), metalness: n(m.metalness), clearcoat: n(m.clearcoat ?? 0), clearcoatRoughness: n(m.clearcoat ? m.clearcoatRoughness : 0),
        sheen: n(m.sheen ?? 0), iridescence: n(m.iridescence ?? 0), transmission: n(m.transmission ?? 0), ior: n(m.ior ?? 1.5),
        thicknessInRadii: m.transmission ? n(m.thickness / r) : null,
        attenuationInRadii: m.transmission && Number.isFinite(m.attenuationDistance) ? n(m.attenuationDistance / (r * ws)) : null,
        transmissionMap: !!m.transmissionMap, sculpted: !!d.mesh.getObjectByName('forge-sculpt'), emissive: m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b) ? m.emissive.getHexString() : null,
        built: d.dsnBuilt ? 'dice-so-nice factory' : 'dice forge',
        ...alphas(m),
      };
    }
    return out;
  }

  /** Request a redraw (the loop only renders when something moves or changed). */
  invalidate() {
    this.dirty = true;
  }

  _tick() {
    if (this.compiling) return;
    const elapsed = this.clock.getDelta();
    const dt = Math.min(elapsed, 1 / 15);
    const inkActive = this.theme.foundry?.animatedInk && this.settings.forge_ink !== 0;
    const moving = this.mode === 'roll' ? this.rolling || this.dragging : this.spin;
    const animating = this.rollEffects.length || this.sfxQueue.length || this.stages?.length || this.particles.active || this.fx.active ||
      (this.dice.length && (moving || (this.animateSculpt && (inkActive || isAnimated(this.theme.sculpt) ||
        Object.values(this.looks || {}).some((l) => isAnimated(l.theme.sculpt)) || (this.theme.dsn && this.dsn?.box?.diceScene.animatedDiceDetected)))));
    const camMoved = this.controls.update();
    if (!animating && !camMoved && !this.dirty && !this.dice.some(d => d.mesh.children.some(o => o.name === 'forge-energy'))) return;
    this.dirty = false;
    if (this.replay) {
      this._playBack(dt);
    } else if (this.mode === 'roll' && (this.rolling || this.dragging)) {
      this._steerHeld(dt);
      this.world.step(STEP, dt, 8);
      for (const d of this.dice) {
        if (!d.body.world) continue;
        this._place(d, d.body.position, d.body.quaternion);
      }
      if (this.rolling) this._checkSettled(dt);
    } else if (this.mode === 'preview' && this.spin) {
      const now = performance.now();
      for (const d of this.dice) {
        if (!d.mesh.visible) continue; // keep the roll aligned while an effect shows fragments in its place
        if (d.userInteracted && now - d.userInteracted < 2500) continue; // held: don't fight the user's hand
        d.root.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), dt * 0.5);
      }
    }
    for (const d of this.dice) if (d.mesh.die) {
      d.mesh.die.rolling = this.rolling && d.settleTime <= 0.15;
      this._dieEvent(d, DiceSystem.DICE_EVENT_TYPE.FRAME, { delta: elapsed });
    }
    for (let i = this.rollEffects.length - 1; i >= 0; i--) {
      const { fx, die, stopped } = this.rollEffects[i];
      if (fx.update(dt, !stopped && this.rolling && die.settleTime <= 0.15)) {
        fx.dispose();
        this.rollEffects.splice(i, 1);
      }
    }
    this.particles.setScreenUp(this.camera);
    this.particles.update(dt);
    this.fx.update(dt);
    if (globalThis.game?.dice3d?.uniforms) game.dice3d.uniforms.time.value = performance.now() / 1000; // as Dice So Nice sets it
    for (const st of [...(this.stages || [])]) if (st.update()) { st.dispose(); this.stages.splice(this.stages.indexOf(st), 1); }
    for (const inst of [...this.sfxQueue]) {
      if (inst.destroyed) { this.sfxQueue.splice(this.sfxQueue.indexOf(inst), 1); continue; }
      try { inst.render(); } catch (e) { console.error(e); inst.destroyed = true; }
    }
    // screen shake: nudge the camera only for this frame's render
    const shake = this.fx.shakeOffset().clone().multiplyScalar(this.S);
    this.camera.position.add(shake);
    this._render();
    this.camera.position.sub(shake);
  }

  _checkSettled(dt) {
    const late = performance.now() - this.rollStart > 7000;
    const all = this._settle(dt, late);
    // a die still in the hand holds the results back (the 7 s cut-off restarts when it's thrown)
    if (!this.held && (all || late)) this._landed();
  }

  _landed() {
    this.rolling = false;
    this._resultEffects(true);
    this.onResults(this.results());
  }

  /** Slow, nudge and read the dice for one step. Returns whether they have all come to rest; late: read them anyway. */
  _settle(dt, late) {
    let all = true;
    for (const d of this.dice) {
      const b = d.body;
      if (!b.world) continue;
      if (this.held?.die === d) { all = false; continue; } // in the hand
      const v = b.velocity.length(), w = b.angularVelocity.length();
      // "rolling resistance": once a die has slowed down, bleed off the last wobbles quickly
      const slow = v < 2.5 && b.position.y < d.geo.radius * 1.2;
      b.linearDamping = slow ? 0.6 : 0.12;
      b.angularDamping = slow ? 0.75 : 0.12;
      const still = b.sleepState === CANNON.Body.SLEEPING || (v < 0.25 && w < 0.4);
      if (still) d.settleTime = (d.settleTime || 0) + dt; else d.settleTime = 0;
      if (d.settleTime > 0.15) {
        // cocked die? nudge it
        if (!late && d.shape !== 'd4' && this._topAlignment(d) < 0.96) {
          b.wakeUp();
          b.velocity.set((Math.random() - 0.5) * 3, 6, (Math.random() - 0.5) * 3);
          b.angularVelocity.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
          d.settleTime = 0;
          all = false;
          continue;
        }
        d.value = readTopValue(d.geo, d.root.quaternion);
      } else all = false;
      if (late) d.value = readTopValue(d.geo, d.root.quaternion);
    }
    return all;
  }

  _topAlignment(d) {
    let best = -1;
    for (const f of d.geo.faces) best = Math.max(best, f.normal.clone().applyQuaternion(d.root.quaternion).y);
    return best;
  }

  results() {
    return this.dice.map((d) => ({ type: d.type, value: d.value, group: d.group, duality: d.duality }));
  }

  /** Render a still image of the current view (data URL). */
  snapshot() {
    this._render();
    return this.renderer.domElement.toDataURL('image/png');
  }
}
