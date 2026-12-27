import json, math, sys
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
LAT0, LON0, HALF = 50.2092, 15.8322, 2100
kx = 111320 * math.cos(math.radians(LAT0)); ky = 110574
def P(n): return ((n['lon'] - LON0) * kx, -(n['lat'] - LAT0) * ky)
def simp(pts, tol):  # Douglas–Peucker
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; dx, dy = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dy) or 1e-9
    k, m = 0, 0
    for i in range(1, len(pts)-1):
        dd = abs((pts[i][0]-a[0])*dy - (pts[i][1]-a[1])*dx) / L
        if dd > m: k, m = i, dd
    if m <= tol: return [a, b]
    return simp(pts[:k+1], tol)[:-1] + simp(pts[k:], tol)
rel = next(e for e in d['elements'] if e['type'] == 'relation')
segs = [[P(n) for n in m['geometry']] for m in rel['members'] if m['type'] == 'way' and m.get('role') in ('outer', '') and 'geometry' in m]
rings = []
while segs:
    r = segs.pop(0)
    while True:
        if math.hypot(r[0][0]-r[-1][0], r[0][1]-r[-1][1]) < 1 and len(r) > 3: break
        for i, s in enumerate(segs):
            if math.hypot(s[0][0]-r[-1][0], s[0][1]-r[-1][1]) < 1: r += s[1:]; segs.pop(i); break
            if math.hypot(s[-1][0]-r[-1][0], s[-1][1]-r[-1][1]) < 1: r += s[::-1][1:]; segs.pop(i); break
        else: break
    rings.append(r)
rings.sort(key=len, reverse=True)
xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
pad = 500; x0, x1, y0, y1 = min(xs)-pad, max(xs)+pad, min(ys)-pad, max(ys)+pad
W = 1000; S = W / (x1 - x0); H = round((y1 - y0) * S)
def path(pts, tol, close=False):
    if close and len(pts) > 8:
        h = len(pts)//2; q = simp(pts[:h+1], tol)[:-1] + simp(pts[h:], tol)
    else: q = simp(pts, tol)
    return 'M' + 'L'.join(f'{(x-x0)*S:.1f} {(y-y0)*S:.1f}' for x, y in q) + ('Z' if close else '')
border = ''.join(path(r, 12, True) for r in rings)
lay = {'river': [], 'motorway': [], 'trunk': [], 'primary': [], 'secondary': [], 'rail': []}
names = {}
for e in d['elements']:
    if e['type'] != 'way': continue
    t = e.get('tags', {}); k = t.get('waterway') or t.get('highway') or t.get('railway')
    if k in lay:
        pts = [P(n) for n in e['geometry']]; lay[k].append(path(pts, 8))
        if k == 'river' and t.get('name'): names.setdefault(t['name'], []).extend(pts)
def T(x, y): return (x-x0)*S, (y-y0)*S
gx0, gy0 = T(-HALF, -HALF); gs = 2*HALF*S; cx, cy = T(0, 0)
labels = ''
for nm, pts in names.items():
    # popisek řeky: bod nejdál od středu města, ale uvnitř výřezu
    c = sorted(pts, key=lambda p: abs(math.hypot(*p) - 3600))[0]; lx, ly = T(*c)
    labels += f'<text x="{lx+10:.0f}" y="{ly-8:.0f}" class="rv">{nm}</text>'
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="Mapa Hradce Králové s hranicí města a herní oblastí">
<defs><clipPath id="m"><path d="{border}"/></clipPath>
<filter id="g" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
<style>text{{font-family:"Barlow","Helvetica Neue",Arial,sans-serif;font-weight:700}}.rv{{fill:#7fd6ff;font-size:22px;font-style:italic}}.lb{{fill:#fff;font-size:24px;letter-spacing:.06em}}.sm{{fill:#fff;font-size:17px}}</style></defs>
<path d="{border}" fill="none" stroke="#2de2e6" stroke-width="10" opacity=".45" filter="url(#g)"/>
<path d="{border}" fill="#121a33"/>
<g clip-path="url(#m)" fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="{''.join(lay['rail'])}" stroke="#3a4670" stroke-width="1.6" stroke-dasharray="7 5"/>
<path d="{''.join(lay['secondary'])}" stroke="#4a5788" stroke-width="1.8"/>
<path d="{''.join(lay['primary'])}" stroke="#8793c2" stroke-width="2.6"/>
<path d="{''.join(lay['trunk'] + lay['motorway'])}" stroke="#ffb35c" stroke-width="3.4"/>
<path d="{''.join(lay['river'])}" stroke="#2f9bff" stroke-width="5.500"/>
</g>
<path d="{border}" fill="none" stroke="#2de2e6" stroke-width="3.5" stroke-linejoin="round"/>
<rect x="{gx0:.1f}" y="{gy0:.1f}" width="{gs:.1f}" height="{gs:.1f}" rx="6" fill="#ff2e7e" fill-opacity=".16" stroke="#ff2e7e" stroke-width="3" stroke-dasharray="12 7"/>
<circle cx="{cx:.1f}" cy="{cy:.1f}" r="7" fill="#fff" stroke="#ff2e7e" stroke-width="4"/>
<text x="{gx0+gs/2:.0f}" y="{gy0-12:.0f}" text-anchor="middle" class="lb">HERNÍ OBLAST</text>
<text x="{cx+12:.0f}" y="{cy+30:.0f}" class="sm">Velké náměstí</text>
{labels}
</svg>'''
open(out, 'w').write(svg); print(W, H, len(svg), len(rings), [len(r) for r in rings][:4], list(names))
