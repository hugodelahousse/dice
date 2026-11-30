"""Generates the SVG art for Fenwick's dice themes (docs/themes/fenwick/assets)."""
import math, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'themes', 'fenwick', 'assets')
os.makedirs(OUT, exist_ok=True)

def svg(body, vb=256):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb} {vb}" width="{vb}" height="{vb}">{body}</svg>'

def star(cx, cy, r1, r2, n, rot=-90):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = math.radians(rot + i * 180 / n)
        pts.append(f'{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}')
    return ' '.join(pts)

def sparkle(cx, cy, r, fill, rot=0):
    return f'<polygon points="{star(cx, cy, r, r * 0.28, 4, rot - 90)}" fill="{fill}"/>'

# --- the weasel: bounding winter stoat, built from strokes so we can outline it ---
def weasel(outline='#2d1b4e', fur='#ffffff', shade='#e7defa', tip='#2a2233', ow=10, tx=0, ty=0, s=1.0):
    def parts(col, extra, tipcol, eye=True):
        w = lambda x: x + extra
        p = []
        # tail (black tip drawn after)
        p.append(f'<path d="M86 150 C60 146 44 128 38 104" fill="none" stroke="{col}" stroke-width="{w(15)}" stroke-linecap="round"/>')
        p.append(f'<path d="M41 114 C38 106 37 98 39 90" fill="none" stroke="{tipcol}" stroke-width="{w(16)}" stroke-linecap="round"/>')
        # hind leg
        p.append(f'<path d="M96 156 C88 170 80 180 70 188" fill="none" stroke="{col}" stroke-width="{w(15)}" stroke-linecap="round"/>')
        # body arch
        p.append(f'<path d="M92 152 C104 96 150 88 176 126" fill="none" stroke="{col}" stroke-width="{w(40)}" stroke-linecap="round"/>')
        # front leg
        p.append(f'<path d="M180 138 C186 154 190 168 194 184" fill="none" stroke="{col}" stroke-width="{w(12)}" stroke-linecap="round"/>')
        # head + snout
        p.append(f'<ellipse cx="194" cy="134" rx="{25 + extra/2}" ry="{20 + extra/2}" fill="{col}" transform="rotate(18 194 134)"/>')
        p.append(f'<ellipse cx="214" cy="146" rx="{14 + extra/2}" ry="{10 + extra/2}" fill="{col}" transform="rotate(24 214 146)"/>')
        # ears
        p.append(f'<circle cx="181" cy="116" r="{8 + extra/2}" fill="{col}"/>')
        p.append(f'<circle cx="196" cy="113" r="{7 + extra/2}" fill="{col}"/>')
        return p
    g = []
    g += parts(outline, ow, outline)
    g += parts(fur, 0, tip)
    # belly shade + inner ear + face
    g.append(f'<path d="M106 150 C116 128 140 118 160 128" fill="none" stroke="{shade}" stroke-width="8" stroke-linecap="round" opacity=".9"/>')
    g.append(f'<circle cx="181" cy="116" r="3.5" fill="#f6b8d0"/>')
    g.append(f'<circle cx="203" cy="130" r="4.2" fill="{outline}"/>')
    g.append(f'<circle cx="204.5" cy="128.6" r="1.3" fill="#fff"/>')
    g.append(f'<circle cx="226" cy="153" r="3.6" fill="#e58aab"/>')
    return f'<g transform="translate({tx} {ty}) scale({s})">' + ''.join(g) + '</g>'

# Variant 1 — weasel leaping through a gold firework burst
burst = (
    f'<polygon points="{star(128, 132, 122, 58, 12)}" fill="#ffcf5c" stroke="#2d1b4e" stroke-width="6" stroke-linejoin="round"/>'
    f'<circle cx="128" cy="132" r="62" fill="#fff3c4"/>'
)
sparks = ''.join(sparkle(*p) for p in [(36, 52, 14, '#ffffff'), (220, 58, 11, '#ffffff'), (226, 214, 12, '#fff3c4'), (34, 210, 9, '#ffffff')])
open(os.path.join(OUT, 'weasel-burst.svg'), 'w').write(svg(burst + sparks + weasel(tx=-4, ty=-6)))

# Variant 2 — weasel with a halo ring of pastel sparks (for dark bodies)
ring = ''
for i in range(16):
    a = math.radians(i * 360 / 16)
    cols = ['#ffcf5c', '#ff8fb8', '#cdb8ff', '#ffffff']
    r0, r1 = 92, 118
    x0, y0 = 128 + r0 * math.cos(a), 132 + r0 * math.sin(a)
    x1, y1 = 128 + r1 * math.cos(a), 132 + r1 * math.sin(a)
    ring += f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" stroke="{cols[i % 4]}" stroke-width="7" stroke-linecap="round"/>'
    ring += f'<circle cx="{128 + 124 * math.cos(a):.1f}" cy="{132 + 124 * math.sin(a):.1f}" r="4" fill="{cols[(i + 1) % 4]}"/>'
glow = '<circle cx="128" cy="132" r="84" fill="#cdb8ff" opacity=".22"/>'
open(os.path.join(OUT, 'weasel-sparkler.svg'), 'w').write(svg(glow + ring + weasel(outline='#1b1433', tx=-2, ty=-6)))

# Variant 3 — weasel over a pocket-watch face
ticks = ''
for i in range(12):
    a = math.radians(i * 30 - 90)
    r0 = 92 if i % 3 else 84
    ticks += f'<line x1="{128 + r0 * math.cos(a):.1f}" y1="{132 + r0 * math.sin(a):.1f}" x2="{128 + 104 * math.cos(a):.1f}" y2="{132 + 104 * math.sin(a):.1f}" stroke="#4a3416" stroke-width="{7 if i % 3 == 0 else 4}" stroke-linecap="round"/>'
clock = (
    '<circle cx="128" cy="132" r="116" fill="#f0d58a" stroke="#4a3416" stroke-width="7"/>'
    '<circle cx="128" cy="132" r="104" fill="#fbf4e2" stroke="#c9a24f" stroke-width="3"/>'
    + ticks +
    '<circle cx="128" cy="14" r="9" fill="#f0d58a" stroke="#4a3416" stroke-width="5"/>'
)
open(os.path.join(OUT, 'weasel-clock.svg'), 'w').write(svg(clock + weasel(outline='#4a3416', ow=9, tx=6, ty=4, s=0.94)))

# Nat 1 — a fizzled firework rocket with a sad smoke puff
fizzle = (
    '<g transform="rotate(28 128 140)">'
    '<rect x="108" y="96" width="40" height="96" rx="8" fill="#b49ae0" stroke="#2d1b4e" stroke-width="7"/>'
    '<path d="M104 100 L128 56 L152 100 Z" fill="#ff8fb8" stroke="#2d1b4e" stroke-width="7" stroke-linejoin="round"/>'
    '<rect x="108" y="128" width="40" height="14" fill="#ffcf5c" stroke="#2d1b4e" stroke-width="5"/>'
    '<path d="M128 192 C126 206 134 214 128 228" fill="none" stroke="#2d1b4e" stroke-width="6" stroke-linecap="round"/>'
    '</g>'
    '<g fill="#efe9f7" stroke="#2d1b4e" stroke-width="5">'
    '<circle cx="66" cy="196" r="17"/><circle cx="48" cy="176" r="13"/><circle cx="40" cy="152" r="9"/>'
    '</g>'
    '<path d="M58 196 l10 0" stroke="#2d1b4e" stroke-width="4" stroke-linecap="round"/>'
)
open(os.path.join(OUT, 'fizzle.svg'), 'w').write(svg(fizzle))

# Nat 1 (pocket watch variant) — cracked hourglass
hourglass = (
    '<rect x="62" y="38" width="132" height="18" rx="6" fill="#f0d58a" stroke="#4a3416" stroke-width="6"/>'
    '<rect x="62" y="200" width="132" height="18" rx="6" fill="#f0d58a" stroke="#4a3416" stroke-width="6"/>'
    '<path d="M80 56 C80 110 120 116 120 128 C120 140 80 146 80 200 L176 200 C176 146 136 140 136 128 C136 116 176 110 176 56 Z" fill="#efe6ff" stroke="#4a3416" stroke-width="6" stroke-linejoin="round"/>'
    '<path d="M92 196 C100 170 156 170 164 196 Z" fill="#ffcf5c"/>'
    '<path d="M104 70 L120 92 L108 104 L126 124" fill="none" stroke="#4a3416" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
    '<path d="M170 210 C190 214 200 222 214 220" fill="none" stroke="#ffcf5c" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 10"/>'
)
open(os.path.join(OUT, 'hourglass-cracked.svg'), 'w').write(svg(hourglass))

# ---------- textures (seamless-ish all-over patterns) ----------
def clockwork_texture(col='#5b3f8f', spark='#ffffff'):
    t = ''
    for cx, cy, r in [(40, 40, 70), (220, 210, 80), (230, 30, 40), (20, 230, 46)]:
        t += f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{col}" stroke-width="2" stroke-dasharray="1 7" stroke-linecap="round"/>'
        t += f'<circle cx="{cx}" cy="{cy}" r="{r * 0.82:.0f}" fill="none" stroke="{col}" stroke-width="1.2"/>'
        for i in range(12):
            a = math.radians(i * 30)
            t += f'<line x1="{cx + r * 0.84 * math.cos(a):.1f}" y1="{cy + r * 0.84 * math.sin(a):.1f}" x2="{cx + r * 0.95 * math.cos(a):.1f}" y2="{cy + r * 0.95 * math.sin(a):.1f}" stroke="{col}" stroke-width="2"/>'
    for (x, y, r) in [(120, 30, 7), (70, 140, 5), (160, 110, 6), (200, 140, 4), (110, 220, 6), (30, 120, 4), (240, 100, 5), (150, 250, 4)]:
        t += sparkle(x, y, r, spark)
    return svg(t)
open(os.path.join(OUT, 'tex-clockwork.svg'), 'w').write(clockwork_texture())

def fireworks_texture():
    t = ''
    bursts = [(50, 60, 40, '#ffcf5c'), (190, 70, 34, '#ff8fb8'), (120, 170, 46, '#cdb8ff'), (230, 220, 30, '#ffcf5c'), (20, 210, 28, '#ff8fb8')]
    for cx, cy, r, c in bursts:
        n = 14
        for i in range(n):
            a = math.radians(i * 360 / n + cx)
            x0, y0 = cx + r * 0.35 * math.cos(a), cy + r * 0.35 * math.sin(a)
            x1, y1 = cx + r * math.cos(a), cy + r * math.sin(a)
            t += f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" stroke="{c}" stroke-width="2" stroke-linecap="round" opacity=".8"/>'
            t += f'<circle cx="{cx + (r + 6) * math.cos(a):.1f}" cy="{cy + (r + 6) * math.sin(a):.1f}" r="1.8" fill="{c}"/>'
    import random
    random.seed(7)
    for _ in range(40):
        t += f'<circle cx="{random.uniform(0, 256):.1f}" cy="{random.uniform(0, 256):.1f}" r="{random.uniform(.6, 1.6):.1f}" fill="#ffffff" opacity="{random.uniform(.4, .9):.2f}"/>'
    return svg(t)
open(os.path.join(OUT, 'tex-fireworks.svg'), 'w').write(fireworks_texture())

def gears_texture(col='#6a5590'):
    t = ''
    def gear(cx, cy, r, teeth):
        pts = []
        for i in range(teeth * 4):
            a = math.radians(i * 360 / (teeth * 4))
            rr = r if (i % 4) in (0, 1) else r * 0.86
            pts.append(f'{cx + rr * math.cos(a):.1f},{cy + rr * math.sin(a):.1f}')
        return (f'<polygon points="{" ".join(pts)}" fill="none" stroke="{col}" stroke-width="2.2" stroke-linejoin="round"/>'
                f'<circle cx="{cx}" cy="{cy}" r="{r * 0.35:.1f}" fill="none" stroke="{col}" stroke-width="2"/>')
    for g in [(40, 50, 44, 12), (118, 26, 26, 9), (210, 80, 52, 14), (70, 190, 56, 14), (200, 220, 34, 10), (150, 140, 22, 8)]:
        t += gear(*g)
    return svg(t)
open(os.path.join(OUT, 'tex-gears.svg'), 'w').write(gears_texture())
print('ok', sorted(os.listdir(OUT)))
