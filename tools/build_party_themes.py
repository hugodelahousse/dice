"""Builds the Puck offs party dice themes from the party logos (docs/themes/party/logos/*-main.svg).
Each logo is tinted to its theme's numeral colour and used as the nat-20 face."""
import json, os, re
ROOT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'themes')
PARTY = os.path.join(ROOT, 'party')

def font(family, weight=700):
    return {'family': family, 'weight': weight,
            'url': f"https://fonts.googleapis.com/css2?family={family.replace(' ', '+')}:wght@{weight}&display=swap"}

THEMES = [
    dict(id='legoless-night-veil', char='legoless', name='Legoless — Night Veil',
         description="Translucent midnight shot through with stars, like her cape. Silver-lavender numerals; her own emblem on the 20.",
         foreground='#e2ddff', background='#1a1636', outline='#0b0918', outlineWidth=0.05, material='pristine', opacity=0.72,
         font=font('Cormorant Garamond'), texture={'src': 'assets/tex-starfield.svg', 'opacity': 0.9},
         emissive={'color': '#b9a6ff', 'intensity': 0.35},
         effects={'trail': {'preset': 'sparks', 'colors': ['#e2ddff', '#b9a6ff', '#ffffff'], 'rate': 40, 'size': 0.14},
                  'crit': [{'preset': 'nova', 'colors': ['#e8e4ff', '#b9a6ff', '#ffffff']}, {'preset': 'motes', 'colors': ['#b9a6ff', '#ffffff']}],
                  'fumble': {'preset': 'fizzle', 'colors': ['#6f6890', '#4a4566'], 'sparkColors': ['#b9a6ff']}},
         stage='#110f1c'),
    dict(id='yashid-illumination', char='yashid', name='Yashid — Illumination',
         description="Ivory vellum with fine gold filigree, like his robes and book. Gilded numerals; his emblem on the 20.",
         foreground='#8a5a12', background='#f3ecdb', outline='none', material='pristine',
         font=font('Cinzel'), texture={'src': 'assets/tex-filigree.svg', 'opacity': 0.45},
         effects={'trail': {'preset': 'motes', 'colors': ['#ffd98a', '#ffffff'], 'count': 2, 'life': 1.2},
                  'crit': {'preset': 'halo', 'colors': ['#ffd98a', '#fff6dc', '#ffffff']},
                  'fumble': {'preset': 'dust', 'colors': ['#e9dfc6', '#cbbd98'], 'count': 14}},
         stage='#1d1a24'),
    dict(id='marxim-oath', char='marxim', name='Marxim — Oath of Ilmater',
         description="Crimson of his tabard with a gold sunburst engraving. Gold numerals; his emblem on the 20.",
         foreground='#f0c96a', background='#6e1414', outline='#2a0606', outlineWidth=0.06, material='resin',
         font=font('Cinzel'), texture={'src': 'assets/tex-sunrays.svg', 'opacity': 0.35},
         effects={'trail': {'preset': 'sparks', 'colors': ['#ffcf5c', '#ff7a3c'], 'rate': 35, 'size': 0.14, 'gravity': 1.5},
                  'impact': {'preset': 'burst', 'colors': ['#ffd98a', '#fff1c1'], 'count': 10, 'threshold': 8},
                  'crit': {'preset': 'smite', 'colors': ['#fff1c1', '#ffd36b', '#ffffff']},
                  'fumble': {'preset': 'fizzle', 'colors': ['#7b6b62', '#4f4540'], 'sparkColors': ['#ff7a3c']}},
         stage='#1d1a24'),
    dict(id='elandar-wind', char='elandar', name='Elandar — Wind of Sacador',
         description="Matte olive with autumn leaves caught in the wind. Bone numerals; his emblem on the 20.",
         foreground='#eadfc4', background='#3e4630', outline='#1b2014', outlineWidth=0.05, material='stone',
         font=font('Marcellus', 400), texture={'src': 'assets/tex-leaves.svg', 'opacity': 0.55},
         effects={'trail': {'preset': 'sparks', 'colors': ['#d9822b', '#b5541c', '#e8c070'], 'rate': 22, 'size': 0.2, 'gravity': -1},
                  'impact': {'preset': 'dust', 'colors': ['#8a7a5c', '#6b5e47'], 'threshold': 7},
                  'crit': {'preset': 'swirl', 'colors': ['#d9822b', '#b5541c', '#e8c070', '#eadfc4']},
                  'fumble': {'preset': 'dust', 'colors': ['#8a7a5c', '#6b5e47'], 'count': 16}},
         stage='#1a1c16'),
]

index_path = os.path.join(ROOT, 'index.json')
index = [t for t in json.load(open(index_path)) if not t['file'].startswith('party/')]
for t in THEMES:
    logo = open(os.path.join(PARTY, 'logos', f"{t['char']}-main.svg")).read()
    tinted = re.sub(r'fill="#000000"', f'fill="{t["foreground"]}"', logo)
    open(os.path.join(PARTY, 'assets', f"{t['char']}-nat20.svg"), 'w').write(tinted)
    theme = {k: v for k, v in t.items() if k not in ('char', 'stage')}
    theme.update({'category': 'Puck offs', 'edge': 'none',
                  'labels': {'d20': {'20': {'src': f"assets/{t['char']}-nat20.svg", 'scale': 1.3}}},
                  'stageBackground': t['stage']})
    json.dump(theme, open(os.path.join(PARTY, f"{t['char']}.json"), 'w'), indent=2, ensure_ascii=False)
    index.append({'id': t['id'], 'name': t['name'], 'file': f"party/{t['char']}.json", 'group': 'Puck offs'})
json.dump(index, open(index_path, 'w'), indent=2, ensure_ascii=False)
print('built', [t['id'] for t in THEMES])
