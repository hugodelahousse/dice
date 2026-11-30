"""SVG art for the Puck offs party dice (docs/themes/party/assets)."""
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
def puck():
    o = INK
    b = []
    # crescent moon behind
    b.append('<path d="M196 54 A92 92 0 1 0 214 190 A74 74 0 1 1 196 54 Z" fill="#dfe3f5" stroke="#1a0f2e" stroke-width="6"/>')
    # wings
    for sx in (1, -1):
        t = lambda x: 128 + sx * (x - 128)
        b.append(f'<path d="M{t(150)} 132 L{t(236)} 64 L{t(224)} 112 L{t(246)} 120 L{t(220)} 146 L{t(234)} 168 L{t(170)} 160 Z" fill="#a46fd0" stroke="{o}" stroke-width="6" stroke-linejoin="round"/>')
        b.append(f'<path d="M{t(156)} 136 L{t(230)} 72 M{t(160)} 146 L{t(238)} 122 M{t(162)} 154 L{t(226)} 164" stroke="#6b3fa0" stroke-width="4" fill="none"/>')
    # horns with gold bands
    for sx in (1, -1):
        t = lambda x: 128 + sx * (x - 128)
        b.append(f'<path d="M{t(146)} 92 C{t(160)} 70 {t(168)} 52 {t(160)} 34 C{t(176)} 50 {t(176)} 78 {t(158)} 102 Z" fill="#3b2350" stroke="{o}" stroke-width="5" stroke-linejoin="round"/>')
        b.append(f'<path d="M{t(150)} 78 L{t(168)} 72" stroke="#e8b84a" stroke-width="7" stroke-linecap="round"/>')
    # ear fins
    for sx in (1, -1):
        t = lambda x: 128 + sx * (x - 128)
        b.append(f'<path d="M{t(160)} 112 L{t(198)} 96 L{t(176)} 130 Z" fill="#a46fd0" stroke="{o}" stroke-width="5" stroke-linejoin="round"/>')
    # head
    b.append(f'<path d="M128 84 C164 84 178 110 174 136 C170 162 150 180 128 182 C106 180 86 162 82 136 C78 110 92 84 128 84 Z" fill="#7a4bb0" stroke="{o}" stroke-width="6"/>')
    # brow spikes
    b.append(f'<path d="M118 86 L124 70 L130 86 M132 86 L138 72 L142 88" fill="#7a4bb0" stroke="{o}" stroke-width="4" stroke-linejoin="round"/>')
    # eyes
    for sx in (1, -1):
        cx = 128 + sx * 22
        b.append(f'<ellipse cx="{cx}" cy="128" rx="15" ry="12" fill="#ffb53a" stroke="{o}" stroke-width="4" transform="rotate({sx * 12} {cx} 128)"/>')
        b.append(f'<ellipse cx="{cx}" cy="128" rx="3.5" ry="10" fill="{o}"/>')
        b.append(f'<circle cx="{cx + 4}" cy="123" r="2.5" fill="#fff"/>')
    # snout + smirk
    b.append(f'<path d="M110 158 C118 168 138 168 146 156" fill="none" stroke="{o}" stroke-width="4" stroke-linecap="round"/>')
    b.append(f'<circle cx="121" cy="150" r="2.5" fill="{o}"/><circle cx="135" cy="150" r="2.5" fill="{o}"/>')
    # gem pendant
    b.append(f'<path d="M128 186 L138 198 L128 216 L118 198 Z" fill="#9b4dff" stroke="#e8b84a" stroke-width="5" stroke-linejoin="round"/>')
    b.append(sparkle(54, 210, 11, '#ffffff') + sparkle(214, 214, 8, '#ffe8a8') + sparkle(42, 70, 7, '#ffffff'))
    save('puck.svg', ''.join(b))

def cracked_moon():
    b = '<path d="M176 40 A98 98 0 1 0 210 196 A78 78 0 1 1 176 40 Z" fill="#c9cde0" stroke="#1a0f2e" stroke-width="7" stroke-linejoin="round"/>'
    b += '<path d="M104 60 L118 96 L98 118 L122 150 L108 182" fill="none" stroke="#1a0f2e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'
    b += '<path d="M118 96 L140 92 M98 118 L80 128" fill="none" stroke="#1a0f2e" stroke-width="4" stroke-linecap="round"/>'
    for (x, y, r) in [(170, 214, 9), (196, 228, 6), (150, 232, 5)]:
        b += f'<polygon points="{x},{y - r} {x + r},{y + r * .6} {x - r},{y + r * .4}" fill="#c9cde0" stroke="#1a0f2e" stroke-width="3"/>'
    save('cracked-moon.svg', b)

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
def ioun():
    o = '#3a2410'
    b = '<circle cx="128" cy="124" r="112" fill="#fff6dc" opacity=".9"/>'
    b += rays(128, 124, 60, 112, 24, '#e2b44c', 6) + rays(128, 124, 60, 96, 24, '#c58f2a', 3, rot=7.5)
    b += f'<circle cx="128" cy="124" r="112" fill="none" stroke="{o}" stroke-width="6"/>'
    # crescent cradle + orb + spike
    b += f'<path d="M66 108 C70 168 186 168 190 108 C174 146 82 146 66 108 Z" fill="#e8b84a" stroke="{o}" stroke-width="6" stroke-linejoin="round"/>'
    b += f'<circle cx="128" cy="104" r="34" fill="#2b5fb8" stroke="{o}" stroke-width="6"/>'
    b += '<circle cx="128" cy="104" r="20" fill="#4f8de8"/><circle cx="128" cy="104" r="9" fill="#0d1d3d"/><circle cx="117" cy="92" r="7" fill="#e6f0ff"/>'
    b += f'<path d="M116 150 L128 214 L140 150 Z" fill="#e8b84a" stroke="{o}" stroke-width="6" stroke-linejoin="round"/>'
    save('ioun.svg', b)

def inkpot():
    o = '#2a1a0c'
    b = '<rect x="40" y="70" width="176" height="130" rx="10" fill="#f6ecd2" stroke="#2a1a0c" stroke-width="6" transform="rotate(-6 128 135)"/>'
    b += '<path d="M60 96 L190 84 M62 116 L170 106 M64 136 L150 128" stroke="#b8a67c" stroke-width="5" stroke-linecap="round"/>'
    b += '<path d="M96 150 C80 140 70 170 88 178 C96 196 130 196 140 180 C170 186 182 160 160 152 C150 136 116 132 96 150 Z" fill="#141018"/>'
    b += '<circle cx="176" cy="178" r="7" fill="#141018"/><circle cx="74" cy="196" r="5" fill="#141018"/>'
    b += f'<g transform="rotate(62 170 120)"><rect x="150" y="96" width="44" height="50" rx="8" fill="#3c5aa8" stroke="{o}" stroke-width="6"/><rect x="160" y="84" width="24" height="16" rx="3" fill="#e8b84a" stroke="{o}" stroke-width="5"/></g>'
    save('inkpot.svg', b)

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
def hammer_sun():
    o = '#2b1608'
    b = f'<polygon points="{star(128, 128, 120, 70, 16)}" fill="#f1c75a" stroke="{o}" stroke-width="6" stroke-linejoin="round"/>'
    b += '<circle cx="128" cy="128" r="72" fill="#fff4cf"/>'
    b += '<g transform="rotate(-35 128 128)">'
    b += f'<rect x="120" y="98" width="16" height="140" rx="6" fill="#8e1b1b" stroke="{o}" stroke-width="6"/>'
    for y in (130, 160, 190, 220):
        b += f'<path d="M120 {y} L136 {y - 10}" stroke="#e8b84a" stroke-width="4"/>'
    b += f'<rect x="72" y="40" width="112" height="62" rx="8" fill="#d9a63c" stroke="{o}" stroke-width="7"/>'
    b += f'<rect x="84" y="52" width="88" height="38" rx="4" fill="none" stroke="{o}" stroke-width="3"/>'
    b += f'<polygon points="{star(128, 71, 15, 6, 8)}" fill="#fff4cf" stroke="{o}" stroke-width="2"/>'
    b += '</g>'
    save('hammer-sun.svg', b)

def moon_claws():
    o = '#2b1608'
    b = f'<circle cx="128" cy="128" r="100" fill="#efe6cf" stroke="{o}" stroke-width="7"/>'
    b += '<circle cx="92" cy="96" r="16" fill="#d9cdb0"/><circle cx="160" cy="160" r="22" fill="#d9cdb0"/><circle cx="168" cy="88" r="10" fill="#d9cdb0"/>'
    for i, dx in enumerate((-34, 0, 34)):
        b += f'<path d="M{100 + dx} {60 + abs(dx) * .3} C{116 + dx} 110 {130 + dx} 150 {150 + dx} {196 - abs(dx) * .3}" fill="none" stroke="{o}" stroke-width="20" stroke-linecap="round"/>'
        b += f'<path d="M{100 + dx} {60 + abs(dx) * .3} C{116 + dx} 110 {130 + dx} 150 {150 + dx} {196 - abs(dx) * .3}" fill="none" stroke="#a11d1d" stroke-width="10" stroke-linecap="round"/>'
    save('moon-claws.svg', b)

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

def staff_wind():
    o = '#21180c'
    b = ''
    # wind swirls
    for (cx, cy, r, w) in [(128, 128, 96, 9), (128, 128, 70, 7), (128, 128, 46, 5)]:
        b += f'<path d="M{cx - r} {cy} A{r} {r} 0 1 1 {cx + r * .2} {cy + r * .98}" fill="none" stroke="#2c3b22" stroke-width="{w + 7}" stroke-linecap="round"/>'
        b += f'<path d="M{cx - r} {cy} A{r} {r} 0 1 1 {cx + r * .2} {cy + r * .98}" fill="none" stroke="#e9f2dc" stroke-width="{w}" stroke-linecap="round"/>'
    # staff
    b += '<g transform="rotate(40 128 128)">'
    b += f'<rect x="118" y="8" width="20" height="240" rx="9" fill="#7a4a24" stroke="{o}" stroke-width="6"/>'
    for y in (40, 54, 196, 210):
        b += f'<rect x="116" y="{y}" width="24" height="8" fill="#d9b26a" stroke="{o}" stroke-width="3"/>'
    b += '</g>'
    b += leaf(48, 200, 1.3, -30, '#d9822b') + leaf(206, 60, 1.1, 40, '#b5541c') + leaf(200, 200, .9, 70, '#e8c070')
    save('staff-wind.svg', b)

def snapped_staff():
    o = '#21180c'
    b = f'<g transform="rotate(-20 80 140)"><path d="M70 40 L94 40 L94 150 L86 140 L80 156 L74 142 L70 150 Z" fill="#7a4a24" stroke="{o}" stroke-width="6" stroke-linejoin="round"/></g>'
    b += f'<g transform="rotate(25 176 150)"><path d="M164 112 L170 124 L176 106 L182 122 L188 112 L188 226 L164 226 Z" fill="#7a4a24" stroke="{o}" stroke-width="6" stroke-linejoin="round"/></g>'
    b += leaf(128, 210, 1.2, 160, '#8a7a5c')
    for (x, y) in [(124, 120), (136, 104), (116, 98)]:
        b += f'<path d="M{x} {y} l6 -10" stroke="{o}" stroke-width="4" stroke-linecap="round"/>'
    save('snapped-staff.svg', b)

def leaves_tex():
    random.seed(5)
    b = ''
    for _ in range(9):
        b += f'<path d="M{random.uniform(-20,200):.0f} {random.uniform(0,256):.0f} q40 -18 80 0 t80 0" fill="none" stroke="#c9d3b4" stroke-width="1.6" opacity=".5"/>'
    for _ in range(11):
        b += leaf(random.uniform(10, 246), random.uniform(10, 246), random.uniform(.5, .9), random.uniform(0, 360),
                  random.choice(['#a0522d', '#c27a2c', '#8a6a2a']), vein='#3a2a14')
    save('tex-leaves.svg', b)

for fn in (puck, cracked_moon, starfield, ioun, inkpot, filigree, hammer_sun, moon_claws, sunrays, staff_wind, snapped_staff, leaves_tex):
    fn()
print(sorted(os.listdir(OUT)))
