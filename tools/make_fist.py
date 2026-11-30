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

def fist_sdf(p):
    palm = rbox(p, (-0.15, 0.05, 0.0), (0.75, 0.62, 0.98), 0.32)
    fingers = None
    # (z, size, drop): index, middle, ring, pinky
    for z, s, drop in [(0.70, 1.0, 0.0), (0.24, 1.04, 0.0), (-0.22, 0.98, 0.04), (-0.64, 0.86, 0.14)]:
        k = (0.55, 0.42 - drop, z)                       # knuckle (MCP)
        pip = (1.15, -0.02 - drop, z * 1.02)             # front-bottom corner
        dip = (0.92, -0.58 - drop, z * 1.02)             # under the hand
        tip = (0.52, -0.5 - drop * 0.5, z)               # tucked into the palm
        f = chain(p, [k, pip, dip, tip], [0.25 * s, 0.235 * s, 0.215 * s])
        fingers = f if fingers is None else smin(fingers, f, 0.03)   # small blend keeps the creases between fingers
    thumb = chain(p, [(-0.25, -0.35, 1.0), (0.35, -0.62, 0.98), (0.95, -0.7, 0.55), (1.1, -0.66, 0.12)], [0.3, 0.25, 0.22])
    d = smin(palm, fingers, 0.22)
    d = smin(d, thumb, 0.12)
    return d

N = 110
xs = np.linspace(-1.35, 1.6, N); ys = np.linspace(-1.2, 1.05, N); zs = np.linspace(-1.35, 1.55, N)
X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
P = np.stack([X, Y, Z], -1)
vol = fist_sdf(P)
spacing = (xs[1] - xs[0], ys[1] - ys[0], zs[1] - zs[0])
verts, faces, normals, _ = measure.marching_cubes(vol, 0.0, spacing=spacing)
verts += np.array([xs[0], ys[0], zs[0]])
mesh = trimesh.Trimesh(verts, faces, vertex_normals=normals, process=True)
mesh = mesh.simplify_quadric_decimation(face_count=9000) if hasattr(mesh, 'simplify_quadric_decimation') else mesh
# normalise: knuckle face at x=0.62, height ~0.95 like the old fist
mesh.apply_translation(-mesh.bounds.mean(0))
k = 0.95 / (mesh.bounds[1][1] - mesh.bounds[0][1])
mesh.apply_scale(k)
mesh.apply_translation([0.62 - mesh.bounds[1][0], 0, 0])
out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'models', 'fist.glb')
mesh.export(out)
print('faces', len(mesh.faces), 'bytes', os.path.getsize(out), 'bounds', mesh.bounds.round(2).tolist())
