// Face texture rendering shared by the live preview and the Dice So Nice exporter.
import { SHAPES } from './geometry.js';

export const DEFAULT_THEME = {
  id: 'classic-ivory',
  name: 'Classic Ivory',
  description: 'Plain ivory dice with black numbers.',
  category: 'Basic',
  foreground: '#1b1b1b',
  background: '#f2ead8',
  outline: 'none',
  outlineWidth: 0.06,
  edge: 'none',
  material: 'plastic',
  font: { family: 'Georgia', weight: 'bold' },
  fontScale: {},
  texture: null,
  labels: {},
  emissive: null,
  underline69: true,
};

export const MATERIALS = ['plastic', 'metal', 'glass', 'wood', 'chrome', 'stone', 'velvet', 'resin', 'frosted', 'pristine', 'iridescent'];
export const DIE_TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

/** The theme format this renderer reads (`formatVersion`, see docs/themes/SCHEMA.md). A theme without one is version 1. */
export const THEME_FORMAT = 1;

export function normalizeTheme(t) {
  if ((t.formatVersion ?? 1) > THEME_FORMAT) throw new Error(`theme "${t.id || t.name}" is in format ${t.formatVersion}; this renderer reads up to ${THEME_FORMAT}`);
  const theme = { ...DEFAULT_THEME, ...t };
  theme.font = { ...DEFAULT_THEME.font, ...(t.font || {}) };
  theme.fontScale = { ...(t.fontScale || {}) };
  theme.labelOffset = { ...(t.labelOffset || {}) };
  theme.labels = t.labels || {};
  theme.texts = t.texts || {};
  return theme;
}

/** Text shown for a value on a given die type. */
export function labelText(type, value) {
  if (type === 'd100') return value === 10 ? '00' : String(value * 10);
  if (type === 'd10') return value === 10 ? '0' : String(value);
  return String(value);
}

export function shapeOf(type) {
  return type === 'd100' ? 'd10' : type;
}

/**
 * Opacity of the die body (numerals stay solid). theme.opacity wins; otherwise
 * see-through materials get a sensible default. Alpha in a #rrggbbaa background multiplies on top.
 */
export function bodyOpacity(theme) {
  if (typeof theme.opacity === 'number') return Math.max(0, Math.min(1, theme.opacity));
  return { glass: 0.55, frosted: 0.8, resin: 0.85 }[theme.material] ?? 1;
}

/** True when any part of the body is see-through. */
export function isTranslucent(theme) {
  const bgs = Array.isArray(theme.background) ? theme.background : [theme.background];
  return bodyOpacity(theme) < 1 || bgs.some((c) => /^#[0-9a-f]{8}$/i.test(c) && !/ff$/i.test(c));
}

/** Background colour for a face (arrays cycle per face value). */
export function faceBackground(theme, value) {
  const bg = theme.background;
  if (Array.isArray(bg)) return bg[(value - 1) % bg.length];
  return bg;
}

// ---------- image loading (svg strings, data urls, paths) ----------
const imgCache = new Map();
export function loadImage(spec, baseUrl) {
  if (!spec) return Promise.resolve(null);
  let url;
  if (typeof spec === 'string') spec = spec.trim().startsWith('<svg') ? { svg: spec } : { src: spec };
  if (spec.svg) url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(spec.svg);
  else url = baseUrl ? new URL(spec.src, baseUrl).href : spec.src;
  if (imgCache.has(url)) return imgCache.get(url);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      imgCache.delete(url);
      reject(new Error('Could not load image ' + (spec.src || 'svg')));
    };
    img.src = url;
  });
  imgCache.set(url, p);
  return p;
}

/**
 * Load every image a theme references, and its font; returns {texture, labels:{type:{value:img}}}.
 * hostFont(font): the page loads the theme's fonts itself, so theme.font.url is never requested.
 */
export async function loadThemeAssets(theme, baseUrl, hostFont) {
  const labels = {};
  const jobs = [];
  for (const [type, map] of Object.entries(theme.labels || {})) {
    labels[type] = {};
    for (const [val, spec] of Object.entries(map)) {
      jobs.push(loadImage(spec, baseUrl).then(img => {
        labels[type][val] = { img, scale: spec.scale || 1, behind: !!spec.behindNumeral, pocket: spec.pocket || null, glow: spec.glow ?? 1, tint: spec.tint || null, reach: artworkReach(img) };
      }));
    }
  }
  const [texture] = await Promise.all([loadImage(theme.texture, baseUrl), loadFont(theme, hostFont), ...jobs]);
  return { texture, labels };
}

const stylesheets = new Map();
async function loadFont(theme, hostFont) {
  if (hostFont) await hostFont(theme.font);
  else if (theme.font?.url && typeof document !== 'undefined') {
    // style[data-font]: embedded in the page by `forge site`
    if (!stylesheets.has(theme.font.url) && !document.querySelector(`link[href="${CSS.escape(theme.font.url)}"], style[data-font="${CSS.escape(theme.font.url)}"]`)) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = theme.font.url;
      stylesheets.set(theme.font.url, new Promise(resolve => { l.onload = l.onerror = resolve; }));
      document.head.appendChild(l);
    }
    await stylesheets.get(theme.font.url);
  }
  if (typeof document !== 'undefined' && document.fonts) {
    try { await document.fonts.load(`${theme.font.weight} 64px "${theme.font.family}"`, '0123456789'); } catch {}
  }
}

/**
 * How far the drawn pixels reach from the image centre, as a fraction of the image side
 * (0.5 = touches the middle of an edge, ~0.7 = fills the corners). Used to fit artwork to a face.
 */
const artworkExtents = new WeakMap();
function artworkReach(img) {
  if (!img || typeof document === 'undefined') return 0.5;
  if (artworkExtents.has(img)) return artworkExtents.get(img);
  const n = 128, c = makeCanvas(n), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data;
  let r = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (d[(j * n + i) * 4 + 3] > 40) r = Math.max(r, Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2));
  const reach = Math.max(0.15, r / n);
  artworkExtents.set(img, reach);
  return reach;
}

/** The image's shape filled with one colour. */
function silhouette(img, s, color) {
  const tmp = makeCanvas(Math.max(1, Math.ceil(s)));
  const t = tmp.getContext('2d');
  t.drawImage(img, 0, 0, tmp.width, tmp.height);
  t.globalCompositeOperation = 'source-in';
  t.fillStyle = color;
  t.fillRect(0, 0, tmp.width, tmp.height);
  return tmp;
}

/** Mix a #rrggbb colour toward black (amt < 0) or white (amt > 0). */
export function shade(hex, amt) {
  const n = parseInt(String(hex).slice(1, 7), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

function makeCanvas(size) {
  const c = typeof OffscreenCanvas !== 'undefined' && false ? new OffscreenCanvas(size, size) : document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function labelImageFor(assets, type, value) {
  const byType = assets.labels[type] || {};
  const any = assets.labels['*'] || {};
  const key = String(value);
  const t = labelText(type, value);
  return byType[key] || byType[t] || any[t] || null;
}

/** Widest a text label may be, in units of the face's fit radius (SHAPES imageFit): a little under its diameter. */
const LABEL_FIT = 1.35;
/** Share of the face's width (at the label's own height) a text label may fill: the rest is margin to the edges. */
export const FACE_FILL = 0.76;

/**
 * How wide a label of height h centred at (x, y) can be and stay inside the face polygon (all in the same units):
 * the narrowest of the face's widths at its top, middle and bottom, measured both ways from x.
 */
export function roomOnFace(poly, x, y, h) {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const pts = [...poly].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let room = Infinity;
  for (const yy of [y - h / 2, y, y + h / 2]) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[1] !== b[1] && (a[1] - yy) * (b[1] - yy) <= 0) xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    room = Math.min(room, xs.length < 2 ? 0 : 2 * Math.min(x - Math.min(...xs), Math.max(...xs) - x));
  }
  return Math.max(0, room);
}

function fontPx(theme, type, size) {
  const shape = shapeOf(type);
  const base = SHAPES[shape].labelScale;
  const scale = theme.fontScale[type] ?? 1;
  // two-digit d100 labels need to be narrower
  const extra = type === 'd100' ? 0.72 : 1;
  return size * base * scale * extra;
}

/**
 * Draws one label (text or image) centred at (x,y) with rotation, onto ctx.
 * mode: 'color' (normal), 'mask' (white glyph for emissive maps)
 * face: { poly (0–1 cell units), cell (px) }: the face's outline, so text numerals are fitted inside it
 */
function drawLabel(ctx, theme, assets, type, value, x, y, rot, px, mode, imagePx = px * 1.6, face = null) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const img = labelImageFor(assets, type, value);
  if (img && img.img && img.behind && mode === 'color') {
    // ornament drawn behind the numeral (e.g. a starburst behind the 20); the numeral is drawn below
    const s = (imagePx / img.reach) * img.scale;
    ctx.drawImage(img.img, -s / 2, -s / 2, s, s);
  } else if (img && img.img && !img.behind) {
    const s = (imagePx / img.reach) * img.scale; // artwork radius = imagePx (the face's fit radius) × scale
    const pocketR = imagePx * img.scale * 1.12;
    if (img.pocket && mode !== 'finish') {
      // a recessed medallion: the pocket floor sits low, the artwork stands back up in relief
      const p = typeof img.pocket === 'object' ? img.pocket : {};
      ctx.beginPath();
      ctx.arc(0, 0, pocketR, 0, Math.PI * 2);
      if (mode === 'bump') ctx.fillStyle = '#3a3a3a';
      else if (mode === 'mask') ctx.fillStyle = 'rgba(0,0,0,0)';
      else ctx.fillStyle = p.color || shade(faceBackground(theme, value), -0.32);
      ctx.fill();
      if (mode === 'color') {
        ctx.lineWidth = Math.max(1.5, pocketR * 0.06);
        ctx.strokeStyle = p.rim || shade(faceBackground(theme, value), -0.5);
        ctx.stroke();
      }
    }
    if (mode === 'mask') {
      ctx.globalAlpha = img.glow; // emblems glow as brightly as the numerals; "glow": 0.3 on a label keeps a detailed image readable
      ctx.drawImage(silhouette(img.img, s, '#fff'), -s / 2, -s / 2, s, s);
    } else if (mode === 'bump') {
      ctx.drawImage(silhouette(img.img, s, img.pocket ? '#ffffff' : '#000000'), -s / 2, -s / 2, s, s);
    } else if (mode === 'finish') {
      ctx.drawImage(silhouette(img.img, s, face.color), -s / 2, -s / 2, s, s);
    } else if (img.tint) {
      // one-colour emblem in the numerals' colour ("tint": true) or a given one
      ctx.drawImage(silhouette(img.img, s, img.tint === true ? theme.foreground : img.tint), -s / 2, -s / 2, s, s);
    } else {
      ctx.drawImage(img.img, -s / 2, -s / 2, s, s);
    }
    ctx.restore();
    return;
  }
  // packs may relabel faces (symbols, words): theme.texts[type][value - 1]
  const text = theme.texts?.[type]?.[value - 1] ?? labelText(type, value);
  ctx.font = `${theme.font.weight} ${px}px "${theme.font.family}", Georgia, serif`;
  ctx.textAlign = 'center';
  // measure against the same baseline we draw with, so the glyph box is centred exactly
  ctx.textBaseline = 'alphabetic';
  let m = ctx.measureText(text);
  // never wider than the face allows (two-digit d100 labels in a wide font ran off their kite faces): shrink to fit the
  // same circle that custom images fit in
  let maxW = imagePx * LABEL_FIT;
  // and never closer to the face's edges than its margin, at the numeral's own height: a kite or a triangle narrows
  // toward its tip, so a wide label high on the face reaches its sloping sides long before the fit circle's edge
  const outlinePx = theme.outline && theme.outline !== 'none' ? px * (theme.outlineWidth ?? 0.06) * 2 : 0;
  if (face?.poly) {
    const h = (m.actualBoundingBoxAscent || px * 0.7) + (m.actualBoundingBoxDescent || 0) + outlinePx;
    const room = roomOnFace(face.poly.map(([u, v]) => [u * face.cell, v * face.cell]), x, y, h) * FACE_FILL;
    maxW = Math.min(maxW, room);
  }
  if (m.width + outlinePx > maxW) {
    px *= maxW / (m.width + outlinePx);
    ctx.font = `${theme.font.weight} ${px}px "${theme.font.family}", Georgia, serif`;
    m = ctx.measureText(text);
  }
  // visually centre using actual glyph bounds
  const asc = m.actualBoundingBoxAscent || px * 0.7, desc = m.actualBoundingBoxDescent || 0;
  ctx.textBaseline = 'alphabetic';
  const underline = theme.underline69 && (text === '6' || text === '9') && type !== 'd4';
  // with an underline, centre the digit+bar group a little (bar sits below the digit)
  const baseY = (asc - desc) / 2 - (underline ? px * 0.06 : 0);
  const fg = mode === 'finish' ? face.color : mode === 'mask' ? '#fff' : mode === 'bump' ? '#000' : theme.foreground;
  const hasOutline = theme.outline && theme.outline !== 'none';
  if (mode === 'color' && theme.numeralStyle) numeralEffect(ctx, theme.numeralStyle, text, baseY, px);
  if (hasOutline && (mode === 'color' || mode === 'finish')) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * (theme.outlineWidth ?? 0.06) * 2;
    ctx.strokeStyle = mode === 'finish' ? fg : theme.outline;
    ctx.strokeText(text, 0, baseY);
  }
  ctx.fillStyle = fg;
  ctx.fillText(text, 0, baseY);
  if (underline) {
    const w = m.width * 0.8, h = Math.max(2, px * 0.07);
    const uy = baseY + desc + px * 0.08;
    if (hasOutline && (mode === 'color' || mode === 'finish')) {
      ctx.strokeRect(-w / 2, uy, w, h);
    }
    ctx.fillRect(-w / 2, uy, w, h);
  }
  ctx.restore();
}

/**
 * Lettering effects drawn under a numeral (theme.numeralStyle: { kind, color }), baked into the face art:
 * flame (fire rising off the glyph), electric (jittering arcs along its outline), echo (outlines ringing outward
 * like sound), eldritch (doubled, drifting glow), halo (radiant glow). ctx is already at the label's origin and font.
 */
function numeralEffect(ctx, style, text, y, px) {
  const c = style.color || '#ffffff';
  ctx.save();
  ctx.lineJoin = 'round';
  let seed = [...text].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (style.kind === 'flame') {
    // tongues of fire licking upward off the glyph: stacked, rising, wavering copies that thin out
    for (let i = 10; i >= 1; i--) {
      ctx.globalAlpha = 0.5 * (1 - i / 11);
      ctx.fillStyle = i > 6 ? (style.tip || '#ff5a14') : c;
      ctx.shadowColor = c; ctx.shadowBlur = px * 0.12;
      const dx = Math.sin(i * 1.7 + rnd()) * px * 0.03;
      ctx.save(); ctx.translate(dx, y - i * px * 0.045); ctx.scale(1 - i * 0.025, 1 + i * 0.02); ctx.fillText(text, 0, 0); ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = px * 0.25; ctx.shadowColor = c;
    ctx.lineWidth = px * 0.1; ctx.strokeStyle = c; ctx.strokeText(text, 0, y);
  } else if (style.kind === 'electric') {
    ctx.shadowColor = c; ctx.shadowBlur = px * 0.3;
    ctx.lineWidth = px * 0.09; ctx.strokeStyle = c; ctx.strokeText(text, 0, y);
    ctx.shadowBlur = px * 0.08;
    for (let i = 0; i < 4; i++) {
      ctx.globalAlpha = 0.85; ctx.lineWidth = px * 0.018; ctx.strokeStyle = i % 2 ? '#ffffff' : c;
      ctx.strokeText(text, (rnd() - 0.5) * px * 0.07, y + (rnd() - 0.5) * px * 0.07);
    }
  } else if (style.kind === 'echo') {
    for (const [w, a] of [[0.46, 0.14], [0.32, 0.26], [0.2, 0.45]]) {
      ctx.globalAlpha = a; ctx.lineWidth = px * w; ctx.strokeStyle = c; ctx.strokeText(text, 0, y);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = px * (w - 0.06); ctx.strokeText(text, 0, y); ctx.globalCompositeOperation = 'source-over';
    }
  } else if (style.kind === 'eldritch') {
    ctx.shadowColor = c; ctx.shadowBlur = px * 0.35;
    for (const [dx, dy, a] of [[-0.05, 0.02, 0.45], [0.05, -0.03, 0.35]]) { ctx.globalAlpha = a; ctx.fillStyle = style.second && dx > 0 ? style.second : c; ctx.fillText(text, dx * px, y + dy * px); }
  } else if (style.kind === 'halo') {
    ctx.shadowColor = c; ctx.shadowBlur = px * 0.5; ctx.fillStyle = c;
    for (let i = 0; i < 2; i++) ctx.fillText(text, 0, y);
    ctx.shadowBlur = 0; ctx.lineWidth = px * 0.05; ctx.strokeStyle = style.line || c; ctx.strokeText(text, 0, y);
  }
  ctx.restore();
}

/** All labels for a face (d4 has three). */
function faceLabels(dieGeo, type, faceIndex, assets, theme) {
  const f = dieGeo.faces[faceIndex];
  if (f.cornerLabels) return f.cornerLabels.map((c) => ({ value: c.value, x: c.x, y: c.y, rot: c.rot }));
  // images sit at the face centre (= centre of its inscribed circle); numerals keep their optical offset
  const img = assets && labelImageFor(assets, type, f.value);
  const centre = img && img.img && !img.behind && shapeOf(type) !== 'd10';
  // a theme can move the numeral along the face's up axis (e.g. to sit in the middle of a framed panel)
  const off = theme?.labelOffset?.[type] ?? theme?.labelOffset?.[shapeOf(type)];
  const y = centre ? 0.5 : off != null ? 0.5 - off * 0.5 : f.labelCenter.y;
  return [{ value: f.value, x: f.labelCenter.x, y, rot: 0, poly: f.poly || null }];
}

/**
 * Render a full face texture.
 * Returns { map: canvas, emissive: canvas|null }
 */
export function renderFace(theme, assets, dieGeo, type, faceIndex, size = 512) {
  const f = dieGeo.faces[faceIndex];
  const map = makeCanvas(size);
  const ctx = map.getContext('2d');
  ctx.fillStyle = faceBackground(theme, f.value);
  ctx.fillRect(0, 0, size, size);
  if (assets.texture) {
    ctx.save();
    ctx.globalAlpha = theme.texture.opacity ?? 1;
    ctx.globalCompositeOperation = theme.texture.composite || 'source-over';
    ctx.drawImage(assets.texture, 0, 0, size, size);
    ctx.restore();
  }
  const px = fontPx(theme, type, size);
  const labels = faceLabels(dieGeo, type, faceIndex, assets, theme);
  const ipx = SHAPES[shapeOf(type)].imageFit * size;
  for (const l of labels) drawLabel(ctx, theme, assets, type, l.value, l.x * size, l.y * size, l.rot, px, 'color', ipx, { poly: l.poly, cell: size });
  let emissive = null;
  if (theme.emissive) {
    emissive = makeCanvas(size);
    const e = emissive.getContext('2d');
    e.fillStyle = '#000';
    e.fillRect(0, 0, size, size);
    for (const l of labels) drawLabel(e, theme, assets, type, l.value, l.x * size, l.y * size, l.rot, px, 'mask', ipx, { poly: l.poly, cell: size });
  }
  return { map, emissive };
}

/** Grid layout of a die's faces inside one atlas texture (shared with geometry UVs). */
import { atlasLayout as _layout } from './geometry.js';

/**
 * Render every face of a die into one atlas canvas (one draw call per die instead of one per face).
 * Returns { map: canvas, emissive: canvas|null }
 */
/** Slight blur so carved edges read as bevelled walls rather than aliased steps. */
function softenBump(c, cell) {
  const out = makeCanvas(1);
  out.width = c.width;
  out.height = c.height;
  const x = out.getContext('2d');
  x.filter = `blur(${Math.max(0.6, cell / 320)}px)`;
  x.drawImage(c, 0, 0);
  return out;
}

export function renderAtlas(theme, assets, dieGeo, type, cell = 256, finish = null) {
  const n = dieGeo.faces.length;
  const { cols, rows } = _layout(n);
  const map = makeCanvas(1);
  map.width = cols * cell;
  map.height = rows * cell;
  const ctx = map.getContext('2d');
  // Paint the material channels directly. Reading a finished atlas back from
  // the GPU to classify every pixel stalls switching, especially on glass.
  const surface = finish && makeCanvas(1);
  let surfaceCtx;
  if (surface) {
    surface.width = map.width;
    surface.height = map.height;
    surfaceCtx = surface.getContext('2d');
    surfaceCtx.fillStyle = finish.body;
    surfaceCtx.fillRect(0, 0, map.width, map.height);
  }
  let emissive = null, ectx = null;
  if (theme.emissive) {
    emissive = makeCanvas(1);
    emissive.width = map.width;
    emissive.height = map.height;
    ectx = emissive.getContext('2d');
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, emissive.width, emissive.height);
  }
  // Dice So Nice inks apply to text only. A smaller mask keeps this extra
  // texture bounded even on high-resolution close-ups.
  let ink = null, ictx = null;
  if (theme.foundry?.animatedInk || theme.dsn?.inkShader) {
    const size = Math.min(cell, 192);
    ink = makeCanvas(1);
    ink.width = cols * size;
    ink.height = rows * size;
    ictx = ink.getContext('2d');
    ictx.fillStyle = '#000';
    ictx.fillRect(0, 0, ink.width, ink.height);
    ictx.scale(size / cell, size / cell);
  }
  let bump = null, bctx = null;
  if (theme.engrave) {
    bump = makeCanvas(1);
    bump.width = map.width;
    bump.height = map.height;
    bctx = bump.getContext('2d');
    bctx.fillStyle = '#fff'; // the die's surface; darker = carved deeper
    bctx.fillRect(0, 0, bump.width, bump.height);
  }
  const px = fontPx(theme, type, cell);
  const ipx = SHAPES[shapeOf(type)].imageFit * cell;
  const op = bodyOpacity(theme);
  dieGeo.faces.forEach((f, i) => {
    const x0 = (i % cols) * cell, y0 = Math.floor(i / cols) * cell;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, cell, cell);
    ctx.clip();
    ctx.translate(x0, y0);
    ctx.clearRect(0, 0, cell, cell);
    ctx.globalAlpha = op;
    ctx.fillStyle = faceBackground(theme, f.value);
    ctx.fillRect(0, 0, cell, cell);
    ctx.globalAlpha = 1;
    if (assets.texture) {
      ctx.save();
      ctx.globalAlpha = (theme.texture.opacity ?? 1) * op;
      ctx.globalCompositeOperation = theme.texture.composite || 'source-over';
      ctx.drawImage(assets.texture, 0, 0, cell, cell);
      ctx.restore();
    }
    const labels = faceLabels(dieGeo, type, i, assets, theme);
    for (const l of labels) drawLabel(ctx, theme, assets, type, l.value, l.x * cell, l.y * cell, l.rot, px, 'color', ipx, { poly: l.poly, cell });
    ctx.restore();
    if (ectx) {
      ectx.save();
      ectx.translate(x0, y0);
      for (const l of labels) drawLabel(ectx, theme, assets, type, l.value, l.x * cell, l.y * cell, l.rot, px, 'mask', ipx, { poly: l.poly, cell });
      ectx.restore();
    }
    if (surfaceCtx) {
      surfaceCtx.save();
      surfaceCtx.translate(x0, y0);
      for (const l of labels) drawLabel(surfaceCtx, theme, assets, type, l.value, l.x * cell, l.y * cell, l.rot, px, 'finish', ipx, { poly: l.poly, cell, color: finish.label });
      surfaceCtx.restore();
    }
    if (ictx) {
      ictx.save();
      ictx.translate(x0, y0);
      for (const l of labels) {
        if (labelImageFor(assets, type, l.value)) continue;
        drawLabel(ictx, theme, assets, type, l.value, l.x * cell, l.y * cell, l.rot, px, 'mask', ipx, { poly: l.poly, cell });
      }
      ictx.restore();
    }
    if (bctx) {
      bctx.save();
      bctx.translate(x0, y0);
      bctx.filter = engraveBevel(theme, px);
      for (const l of labels) drawLabel(bctx, theme, assets, type, l.value, l.x * cell, l.y * cell, l.rot, px, 'bump', ipx, { poly: l.poly, cell });
      bctx.restore();
    }
  });
  if (bump) bump = softenBump(bump, cell);
  return { map, emissive, bump, ink, surface };
}

/** theme.engrave.bevel (0–1): soften the carving's walls into a chiselled slope that catches the light (a canvas
 * blur on the bump map, as a fraction of the numeral size / 10). */
function engraveBevel(theme, px) {
  const b = typeof theme.engrave === 'object' ? theme.engrave.bevel : 0;
  return b > 0 ? `blur(${(b * px * 0.1).toFixed(2)}px)` : 'none';
}

/**
 * Render a transparent label-only image (for Dice So Nice image labels).
 * mode 'color' or 'mask' (emissive / bump).
 */
export function renderLabelImage(theme, assets, dieGeo, type, faceIndex, size = 256, mode = 'color') {
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  if (mode === 'mask') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size); }
  if (mode === 'bump') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size); }
  const px = fontPx(theme, type, size);
  const ipx = SHAPES[shapeOf(type)].imageFit * size;
  if (mode === 'bump') ctx.filter = engraveBevel(theme, px);
  for (const l of faceLabels(dieGeo, type, faceIndex, assets, theme)) drawLabel(ctx, theme, assets, type, l.value, l.x * size, l.y * size, l.rot, px, mode, ipx, { poly: l.poly, cell: size });
  return c;
}

/** Texture image alone, for addTexture(). */
export function renderTextureImage(assets, size = 256, theme = null) {
  if (!assets.texture) return null;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  // Dice So Nice has no texture opacity: bake the theme's opacity into the image (body opacity too)
  ctx.globalAlpha = (theme?.texture?.opacity ?? 1) * (theme ? bodyOpacity(theme) : 1);
  ctx.drawImage(assets.texture, 0, 0, size, size);
  return c;
}
