"""Sculpts a clenched fist from smooth signed-distance primitives and writes docs/models/fist.glb (CC0, ours).
Knuckles face +X, back of the hand +Y, the thumb on the +Z side. Roughly 3 units wide before normalising."""
import numpy as np, trimesh, os
from skimage import measure

def capsule(p, a, b, r):
    a, b = np.array(a, float), np.array(b, float)
    pa, ba = p - a, b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)[..., None]
    return np.linalg.norm(pa - ba * h, axis=-1) - r

def rbox(p, c, half, r):
    q = np.abs(p - np.array(c)) - (np.array(half) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def chain(p, pts, radii):
    d = None
    for (a, b), r in zip(zip(pts[:-1], pts[1:]), radii):
        c = capsule(p, a, b, r)
        d = c if d is None else smin(d, c, 0.06)
    return d

def ellipsoid(p, c, r):
    r = np.array(r, float)
    q = (p - np.array(c, float)) / r
    return (np.linalg.norm(q, axis=-1) - 1) * r.min()

def tchain(p, pts, radii, k):
    """Chain of tapered capsules (round, organic limbs)."""
    d = None
    for i in range(len(pts) - 1):
        a, b = np.array(pts[i], float), np.array(pts[i + 1], float)
        pa, ba = p - a, b - a
        h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
        c = np.linalg.norm(pa - ba * h[..., None], axis=-1) - (radii[i] + (radii[i + 1] - radii[i]) * h)
        d = c if d is None else smin(d, c, k)
    return d

def fist_sdf(p):
    # the hand: a rounded mass (no boxes), fuller at the heel, with the back of the hand gently domed
    palm = smin(ellipsoid(p, (-0.2, 0.02, 0.02), (0.85, 0.6, 0.98)), ellipsoid(p, (0.1, 0.2, 0.0), (0.62, 0.42, 0.9)), 0.25)
    heel = ellipsoid(p, (-0.55, -0.22, 0.25), (0.5, 0.42, 0.62))
    wrist = ellipsoid(p, (-0.95, 0.0, 0.0), (0.42, 0.42, 0.62))
    d = smin(smin(palm, heel, 0.25), wrist, 0.3)
    fingers = None
    # (z, size, drop): index, middle, ring, pinky. Each curls round into the palm.
    for z, s, drop in [(0.7, 1.0, 0.0), (0.24, 1.05, -0.02), (-0.22, 0.98, 0.03), (-0.64, 0.84, 0.13)]:
        k = (0.52, 0.4 - drop, z)                        # knuckle
        pip = (1.12, 0.02 - drop, z * 1.02)              # the fist's striking face
        dip = (0.95, -0.56 - drop, z * 1.02)
        tip = (0.5, -0.52 - drop * 0.5, z)               # fingertip tucked into the palm
        f = tchain(p, [k, pip, dip, tip], [0.27 * s, 0.24 * s, 0.215 * s, 0.19 * s], 0.07)
        f = smin(f, ellipsoid(p, k, (0.3 * s, 0.27 * s, 0.25 * s)), 0.08)   # knuckle bump
        fingers = f if fingers is None else smin(fingers, f, 0.035)          # small blend keeps the creases between fingers
    # thumb: from its fleshy base, folded across the front of the index and middle fingers
    thumb = tchain(p, [(-0.35, -0.3, 0.85), (0.3, -0.56, 1.02), (0.88, -0.74, 0.66), (1.04, -0.76, 0.16)], [0.36, 0.29, 0.24, 0.2], 0.1)
    d = smin(d, fingers, 0.2)
    # fill the tunnel inside the curled fingers: its inner walls glowed through the ghostly skin as bright flaps
    d = smin(d, tchain(p, [(0.6, -0.2, -0.72), (0.62, -0.2, 0.2), (0.6, -0.22, 0.8)], [0.3, 0.36, 0.36], 0.05), 0.08)
    d = smin(d, tchain(p, [(0.36, -0.4, -0.66), (0.38, -0.42, 0.2), (0.36, -0.42, 0.78)], [0.24, 0.3, 0.3], 0.05), 0.12)  # and the crease under the fingertips
    return smin(d, thumb, 0.13)

N = 140
xs = np.linspace(-1.6, 1.65, N); ys = np.linspace(-1.2, 1.05, N); zs = np.linspace(-1.35, 1.6, N)
X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
P = np.stack([X, Y, Z], -1)
vol = fist_sdf(P)
spacing = (xs[1] - xs[0], ys[1] - ys[0], zs[1] - zs[0])
verts, faces, normals, _ = measure.marching_cubes(vol, 0.0, spacing=spacing)
verts += np.array([xs[0], ys[0], zs[0]])
mesh = trimesh.Trimesh(verts, faces, vertex_normals=normals, process=True)
# the curled fingers enclose a hollow: drop its inner walls (they showed through the ghostly skin as bright flaps)
parts = mesh.split(only_watertight=False)
print('components', [len(c.faces) for c in parts])
mesh = max(parts, key=lambda c: c.bounding_box.volume)
mesh = mesh.simplify_quadric_decimation(face_count=12000)
trimesh.smoothing.filter_taubin(mesh, iterations=10)
# normalise: knuckle face at x=0.62, height ~0.95 like the old fist
mesh.apply_translation(-mesh.bounds.mean(0))
k = 0.95 / (mesh.bounds[1][1] - mesh.bounds[0][1])
mesh.apply_scale(k)
mesh.apply_translation([0.62 - mesh.bounds[1][0], 0, 0])
out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'models', 'fist.glb')
mesh.export(out)
print('faces', len(mesh.faces), 'bytes', os.path.getsize(out), 'bounds', mesh.bounds.round(2).tolist())
