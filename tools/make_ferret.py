"""Sculpts Maximillian in dragon form (a weasel-headed dragon) from smooth signed-distance primitives and writes docs/models/ferret.glb (CC0, ours).
Nose toward +X, back +Y, stretched out in a flying leap (front legs reaching forward, hind legs trailing), so the
effect code can bend it along a flight path by its X coordinate. About 3 units long before normalising."""
import numpy as np, trimesh, os
from skimage import measure

def capsule(p, a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a, b = np.array(a, float), np.array(b, float)
    pa, ba = p - a, b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - ba * h[..., None], axis=-1) - (ra + (rb - ra) * h)

def ellipsoid(p, c, r):
    r = np.array(r, float)
    q = (p - np.array(c, float)) / r
    return (np.linalg.norm(q, axis=-1) - 1) * r.min()

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def chain(p, pts, radii, k=0.05):
    d = None
    for i in range(len(pts) - 1):
        c = capsule(p, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = c if d is None else smin(d, c, k)
    return d

def ferret_sdf(p):
    """Maximillian's dragon form: a weasel-headed eastern dragon. Long serpentine body, antlers, a mane, whiskers,
    feathery tufts along the flanks and a great plumed tail."""
    body = chain(p, [(2.25, 0.02, 0), (1.5, 0.0, 0), (0.6, 0.06, 0), (-0.4, 0.02, 0), (-1.0, 0.0, 0)], [0.26, 0.31, 0.25, 0.28, 0.22], 0.14)  # deep chest, haunches
    neck = capsule(p, (2.25, 0.02, 0), (2.5, 0.08, 0), 0.25, 0.2)
    skull = ellipsoid(p, (2.62, 0.1, 0), (0.26, 0.21, 0.22))
    muzzle = capsule(p, (2.72, 0.05, 0), (2.97, 0.0, 0), 0.12, 0.06)
    d = smin(smin(body, neck, 0.12), smin(skull, muzzle, 0.08), 0.08)
    def tuft(a, b, r, k=0.05):
        nonlocal d
        d = smin(d, capsule(p, a, b, r, 0.012), k)
    for sg in (1, -1):
        d = smin(d, ellipsoid(p, (2.5, 0.24, sg * 0.2), (0.09, 0.1, 0.08)), 0.035)      # round weasel ears
        # antlers (Chinese dragon / stag): beams rising up and back, forking upward
        beam = chain(p, [(2.52, 0.22, sg * 0.1), (2.34, 0.44, sg * 0.2), (2.05, 0.64, sg * 0.3), (1.7, 0.76, sg * 0.34), (1.4, 0.8, sg * 0.3)], [0.07, 0.06, 0.05, 0.04, 0.015], 0.03)
        for a, b in [((2.34, 0.42, sg * 0.2), (2.5, 0.7, sg * 0.36)), ((2.05, 0.64, sg * 0.3), (2.08, 0.95, sg * 0.5)), ((1.75, 0.75, sg * 0.34), (1.55, 1.02, sg * 0.52)), ((2.2, 0.53, sg * 0.25), (2.0, 0.78, sg * 0.08))]:
            beam = smin(beam, capsule(p, a, b, 0.05, 0.014), 0.03)
        d = smin(d, beam, 0.04)
        # long whiskers trailing from the muzzle
        d = smin(d, chain(p, [(2.84, -0.02, sg * 0.07), (2.82, 0.0, sg * 0.3), (2.62, 0.0, sg * 0.52), (2.35, 0.0, sg * 0.66), (2.05, 0.0, sg * 0.7), (1.8, 0.0, sg * 0.64)], [0.03, 0.03, 0.028, 0.026, 0.022, 0.012], 0.03), 0.02)
        # mane: a ruff of flame-like locks swept back from the cheeks and neck
        for x, z0, ln, out_ in [(2.48, 0.17, 0.42, 0.22), (2.36, 0.19, 0.5, 0.3), (2.22, 0.2, 0.52, 0.26), (2.05, 0.2, 0.46, 0.2), (1.9, 0.2, 0.4, 0.16)]:
            tuft((x, 0.06, sg * z0), (x - ln, 0.02 + 0.5 * out_, sg * (z0 + out_)), 0.12)
            tuft((x, -0.08, sg * z0 * 0.8), (x - ln * 0.9, -0.3 - 0.3 * out_, sg * (z0 * 0.8 + out_ * 0.5)), 0.11)  # the ruff hangs under the throat too
        # feathery tufts along the flanks
        for x in np.arange(0.8, -0.4, -0.3):
            tuft((x, -0.02, sg * 0.2), (x - 0.32, -0.12, sg * 0.36), 0.09, 0.07)
        # legs: front pair reaching forward, hind pair trailing, clawed paws
        fl = chain(p, [(1.2, -0.08, sg * 0.2), (1.28, -0.4, sg * 0.3), (1.48, -0.64, sg * 0.34)], [0.17, 0.12, 0.085], 0.05)   # legs hang down under the body
        hl = chain(p, [(-0.62, -0.06, sg * 0.2), (-0.48, -0.36, sg * 0.34), (-0.82, -0.52, sg * 0.36), (-0.72, -0.7, sg * 0.36)], [0.22, 0.14, 0.095, 0.085], 0.05)
        d = smin(d, fl, 0.07); d = smin(d, hl, 0.08)
        for px, py, pz in [(1.48, -0.64, 0.34), (-0.72, -0.7, 0.36)]:
            for spread in (-0.07, 0, 0.07):
                tuft((px, py, sg * pz), (px + 0.22, py - 0.06, sg * (pz + spread * 1.4)), 0.06, 0.02)
    # dorsal crest
    for x in np.arange(2.2, -0.9, -0.3):
        d = smin(d, capsule(p, (x, 0.2, 0), (x - 0.26, 0.46, 0), 0.09, 0.04), 0.07)  # a tall soft crest down the spine
    # the tail: a weasel's brush. Round and bushy all the way round, fullest past the middle, ending in a soft tip,
    # with short tufts of fur lying back along it.
    tpts = [(-1.0, 0.0, 0), (-1.5, 0.04, 0), (-2.1, 0.08, 0), (-2.7, 0.08, 0), (-3.15, 0.05, 0), (-3.45, 0.02, 0)]
    trad = [0.2, 0.25, 0.3, 0.29, 0.2, 0.05]
    tail = chain(p, tpts, trad, 0.12)
    k = 0
    for x in np.arange(-1.3, -3.1, -0.22):
        r = np.interp(-x, [1.0, 1.5, 2.1, 2.7, 3.15], trad[:5])
        for a in np.arange(0, 2 * np.pi, np.pi / 3) + (k % 2) * np.pi / 6:
            cy, cz = np.cos(a), np.sin(a)
            tail = smin(tail, capsule(p, (x, 0.06 + cy * r * 0.8, cz * r * 0.8), (x - 0.26, 0.06 + cy * (r + 0.035), cz * (r + 0.035)), 0.1, 0.06), 0.11)   # soft tufts, not spikes
        k += 1
    return smin(d, tail, 0.1)

N = (440, 140, 110)
xs = np.linspace(-3.6, 3.1, N[0], dtype=np.float32); ys = np.linspace(-0.95, 1.15, N[1], dtype=np.float32); zs = np.linspace(-0.85, 0.85, N[2], dtype=np.float32)
X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
vol = ferret_sdf(np.stack([X, Y, Z], -1))
verts, faces, normals, _ = measure.marching_cubes(vol, 0.0, spacing=(xs[1] - xs[0], ys[1] - ys[0], zs[1] - zs[0]))
verts += np.array([xs[0], ys[0], zs[0]])
mesh = trimesh.Trimesh(verts, faces, vertex_normals=normals, process=True)
mesh = mesh.simplify_quadric_decimation(face_count=14000)
out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'models', 'ferret.glb')
mesh.export(out)
print('faces', len(mesh.faces), 'verts', len(mesh.vertices), 'bytes', os.path.getsize(out), 'bounds', mesh.bounds.round(2).tolist())
