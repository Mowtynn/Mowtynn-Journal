"""Uygulama simgeleri (public/): üst çubuktaki markanın aynısı, mavi geçişli kare üstünde DM Sans "TJ".

Harfler yola çevrilir, simgeler yazı tipine bağlı kalmaz. Görünüm değişirse dosya adındaki sürümü de değiştir
(vite.config.ts ve index.html ile birlikte): tarayıcılar eski simgeyi uzun süre saklar.

Çalıştırma: pip install fonttools brotli pillow playwright && python scripts/simgeler.py
"""
import io
import re
import struct
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public'
FONT = ROOT / 'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'
LUCIDE = ROOT / 'node_modules/lucide-react/dist/esm/icons'
SURUM = 'v6'

font = instancer.instantiateVariableFont(TTFont(FONT), {'wght': 700})
glyphs = font.getGlyphSet()
T, J = (font.getBestCmap()[ord(c)] for c in 'TJ')


def harfler(kutu: int, oran: float) -> str:
    """'TJ' yolu: büyük harf yüksekliği kutunun `oran` kadarı, iki yönde de ortalı"""
    x, yer = 0, []
    for g in (T, J):
        sinir = BoundsPen(glyphs)
        glyphs[g].draw(sinir)
        yer.append((g, x, sinir.bounds))
        x += glyphs[g].width - 10
    sol, sag = min(x + b[0] for _, x, b in yer), max(x + b[2] for _, x, b in yer)
    boy = font['OS/2'].sCapHeight
    olcek = kutu * oran / boy
    dx, dy = kutu / 2 - (sol + sag) / 2 * olcek, kutu / 2 + boy / 2 * olcek
    pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.3f}'.rstrip('0').rstrip('.'))
    for g, x, _ in yer:
        glyphs[g].draw(TransformPen(pen, (olcek, 0, 0, -olcek, dx + x * olcek, dy)))
    return pen.getCommands()


def marka(kutu: int, oran: float, kose: float) -> str:
    """kose: köşe yarıçapının oranı; 0 = tam kare (telefon kendi biçimiyle keser)"""
    gecis = '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5482E6"/><stop offset="1" stop-color="#2E55AD"/></linearGradient>'
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {kutu} {kutu}"><defs>{gecis}</defs>'
        f'<rect width="{kutu}" height="{kutu}" rx="{kutu * kose:g}" fill="url(#g)"/><path d="{harfler(kutu, oran)}" fill="#F1F5FD"/></svg>'
    )


def kisayol(ad: str) -> str:
    """Simgeye uzun basınca açılan menüdeki kısayollar (sitedeki çizgi simgeler)"""
    kaynak = (LUCIDE / f'{ad}.js').read_text(encoding='utf-8')
    cizgi = ''
    for etiket, alanlar in re.findall(r'\["(\w+)", \{ ([^}]*) \}\]', kaynak):
        cizgi += f'<{etiket} ' + ' '.join(f'{k}="{v}"' for k, v in re.findall(r'(\w+): "([^"]*)"', alanlar) if k != 'key') + '/>'
    assert cizgi, ad
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#1C2740"/>'
        f'<g transform="translate(27 27) scale(1.75)" fill="none" stroke="#B7CCF7" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">{cizgi}</g></svg>'
    )


# ad: (boy, svg, saydam köşe)
PNG = {
    f'tj-icon-{SURUM}-64': (64, marka(64, 0.36, 0.24), True),
    f'tj-icon-{SURUM}-192': (192, marka(192, 0.34, 0.24), True),
    f'tj-icon-{SURUM}-512': (512, marka(512, 0.34, 0.24), True),
    f'tj-icon-{SURUM}-180': (180, marka(180, 0.32, 0), False),
    f'tj-icon-{SURUM}-192-maskable': (192, marka(192, 0.27, 0), False),
    f'tj-icon-{SURUM}-512-maskable': (512, marka(512, 0.27, 0), False),
    'kisayol-islem': (192, kisayol('plus'), False),
    'kisayol-analiz': (192, kisayol('chart-line'), False),
    'kisayol-notlar': (192, kisayol('file-text'), False),
}
ICO = {16: marka(16, 0.44, 0.22), 32: marka(32, 0.40, 0.24), 48: marka(48, 0.38, 0.24)}

with sync_playwright() as p:
    tarayici = p.chromium.launch()
    sayfa = tarayici.new_page()

    def ciz(svg: str, boy: int, saydam: bool) -> bytes:
        sayfa.set_viewport_size({'width': boy, 'height': boy})
        sayfa.set_content(f'<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{boy}px;height:{boy}px}}</style>{svg}')
        resim = Image.open(io.BytesIO(sayfa.screenshot(omit_background=True))).convert('RGBA' if saydam else 'RGB')
        cikti = io.BytesIO()
        resim.save(cikti, 'PNG', optimize=True)
        return cikti.getvalue()

    for ad, (boy, svg, saydam) in PNG.items():
        (OUT / f'{ad}.png').write_bytes(ciz(svg, boy, saydam))
    parca = {boy: ciz(svg, boy, True) for boy, svg in ICO.items()}
    tarayici.close()

(OUT / f'tj-icon-{SURUM}.svg').write_text(marka(64, 0.36, 0.24), encoding='utf-8')
# ICO: üç boy, içleri PNG
yer = 6 + 16 * len(parca)
dizin = b''
for boy, veri in parca.items():
    dizin += struct.pack('<BBBBHHII', boy, boy, 0, 0, 1, 32, len(veri), yer)
    yer += len(veri)
(OUT / f'tj-icon-{SURUM}.ico').write_bytes(struct.pack('<HHH', 0, 1, len(parca)) + dizin + b''.join(parca.values()))
print('tamam:', len(PNG) + 2, 'dosya')
