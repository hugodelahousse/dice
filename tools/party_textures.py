"""Subtle face textures for the Puck offs party dice (docs/themes/party/assets).
The nat-20 emblems are the party's own logos (docs/themes/party/logos), tinted by build_party_themes.py."""
import math, os, random
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'themes', 'party', 'assets')
os.makedirs(OUT, exist_ok=True)

def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">{body}</svg>'
def save(name, body):
    open(os.path.join(OUT, name), 'w').write(svg(body))
def star(cx, cy, r1, r2, n, rot=-90):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = math.radians(rot + i * 180 / n)
        pts.append(f'{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}')
    return ' '.join(pts)
def sparkle(x, y, r, fill, op=1):
    return f'<polygon points="{star(x, y, r, r * 0.25, 4)}" fill="{fill}" opacity="{op}"/>'
def rays(cx, cy, r0, r1, n, col, w, op=1, rot=0):
    out = ''
    for i in range(n):
        a = math.radians(rot + i * 360 / n)
        out += f'<line x1="{cx + r0 * math.cos(a):.1f}" y1="{cy + r0 * math.sin(a):.1f}" x2="{cx + r1 * math.cos(a):.1f}" y2="{cy + r1 * math.sin(a):.1f}" stroke="{col}" stroke-width="{w}" stroke-linecap="round" opacity="{op}"/>'
    return out

INK = '#1a0f2e'
# ---------------- Legoless ----------------
def starfield():
    random.seed(11)
    b = ''
    for _ in range(70):
        b += f'<circle cx="{random.uniform(0,256):.1f}" cy="{random.uniform(0,256):.1f}" r="{random.uniform(.6,1.8):.1f}" fill="#ffffff" opacity="{random.uniform(.35,.9):.2f}"/>'
    for _ in range(14):
        b += sparkle(random.uniform(10, 246), random.uniform(10, 246), random.uniform(4, 9), random.choice(['#f3e3b0', '#ffffff', '#cdb8ff']), random.uniform(.6, 1))
    # faint nebula wisps
    b = '<ellipse cx="70" cy="190" rx="90" ry="38" fill="#7a4bb0" opacity=".25" transform="rotate(-25 70 190)"/><ellipse cx="200" cy="60" rx="80" ry="30" fill="#4b5bd0" opacity=".2" transform="rotate(20 200 60)"/>' + b
    save('tex-starfield.svg', b)

# ---------------- Yashid ----------------
def marble():
    """Yashid: pale marble. Soft warm clouding and a few fine grey-gold veins, all from noise."""
    b = ('<defs>'
         '<filter id="cloud" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="4" seed="3" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.48  0 0 0 0 0.38  2.4 0 0 0 -1.0"/></filter>'
         '<filter id="vein" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.011" numOctaves="3" seed="19" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.36  0 0 0 0 0.33  0 0 0 0 0.3  -7 0 0 0 1.05"/></filter>'
         '<filter id="vein2" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.02" numOctaves="2" seed="52" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.66  0 0 0 0 0.5  0 0 0 0 0.22  -9 0 0 0 1.0"/></filter>'
         '</defs>'
         '<rect width="256" height="256" filter="url(#cloud)" opacity=".8"/>'
         '<rect width="256" height="256" filter="url(#vein)" opacity=".85"/>'
         '<rect width="256" height="256" filter="url(#vein2)" opacity=".55"/>')
    save('tex-marble.svg', b)

def sunrays():
    b = rays(128, 128, 30, 180, 36, '#c9a24f', 2, .7)
    b += '<circle cx="128" cy="128" r="26" fill="none" stroke="#c9a24f" stroke-width="2"/>'
    for (cx, cy) in [(0, 0), (256, 0), (0, 256), (256, 256)]:
        b += f'<circle cx="{cx}" cy="{cy}" r="40" fill="none" stroke="#8e1b1b" stroke-width="3" opacity=".6"/>'
    save('tex-sunrays.svg', b)

# ---------------- Elandar ----------------
def jade_tex():
    """Jade: soft cloudy mottling and a few pale veins, all from noise (no drawn shapes)."""
    b = ('<defs>'
         '<filter id="cloud" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="4" seed="7" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.86  0 0 0 0 0.95  0 0 0 0 0.8  1.9 0 0 0 -0.72"/></filter>'
         '<filter id="dark" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.016" numOctaves="3" seed="23" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.04  0 0 0 0 0.12  0 0 0 0 0.07  0 2.2 0 0 -0.95"/></filter>'
         '<filter id="vein" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.014" numOctaves="2" seed="41" stitchTiles="stitch"/>'
         '<feColorMatrix values="0 0 0 0 0.93  0 0 0 0 0.98  0 0 0 0 0.88  -9 0 0 0 1.05"/></filter>'
         '</defs>'
         '<rect width="256" height="256" filter="url(#dark)"/>'
         '<rect width="256" height="256" filter="url(#cloud)" opacity=".8"/>'
         '<rect width="256" height="256" filter="url(#vein)" opacity=".35"/>')
    save('tex-jade.svg', b)


for fn in (starfield, marble, sunrays, jade_tex):
    fn()
print(sorted(os.listdir(OUT)))
