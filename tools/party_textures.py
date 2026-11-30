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
def filigree():
    col = '#c9a24f'
    b = ''
    for (cx, cy, r) in [(0, 0, 90), (256, 256, 90), (256, 0, 60), (0, 256, 60), (128, 128, 118)]:
        b += f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{col}" stroke-width="1.6"/>'
        b += f'<circle cx="{cx}" cy="{cy}" r="{r - 8}" fill="none" stroke="{col}" stroke-width="1" stroke-dasharray="2 6"/>'
    b += rays(128, 128, 100, 126, 32, col, 1.4)
    for (x, y) in [(40, 128), (216, 128), (128, 30), (128, 226)]:
        b += f'<polygon points="{star(x, y, 9, 3, 8)}" fill="{col}"/>'
    save('tex-filigree.svg', b)

# ---------------- Marxim ----------------
def sunrays():
    b = rays(128, 128, 30, 180, 36, '#c9a24f', 2, .7)
    b += '<circle cx="128" cy="128" r="26" fill="none" stroke="#c9a24f" stroke-width="2"/>'
    for (cx, cy) in [(0, 0), (256, 0), (0, 256), (256, 256)]:
        b += f'<circle cx="{cx}" cy="{cy}" r="40" fill="none" stroke="#8e1b1b" stroke-width="3" opacity=".6"/>'
    save('tex-sunrays.svg', b)

# ---------------- Elandar ----------------
def leaf(x, y, s, rot, fill, vein='#5a2e12'):
    return (f'<g transform="translate({x} {y}) rotate({rot}) scale({s})">'
            f'<path d="M0 -20 C14 -12 14 10 0 20 C-14 10 -14 -12 0 -20 Z" fill="{fill}" stroke="{vein}" stroke-width="2.5"/>'
            f'<path d="M0 -16 L0 22" stroke="{vein}" stroke-width="2"/></g>')

def leaves_tex():
    random.seed(5)
    b = ''
    for _ in range(9):
        b += f'<path d="M{random.uniform(-20,200):.0f} {random.uniform(0,256):.0f} q40 -18 80 0 t80 0" fill="none" stroke="#c9d3b4" stroke-width="1.6" opacity=".5"/>'
    for _ in range(11):
        b += leaf(random.uniform(10, 246), random.uniform(10, 246), random.uniform(.5, .9), random.uniform(0, 360),
                  random.choice(['#a0522d', '#c27a2c', '#8a6a2a']), vein='#3a2a14')
    save('tex-leaves.svg', b)


for fn in (starfield, filigree, sunrays, leaves_tex):
    fn()
print(sorted(os.listdir(OUT)))
