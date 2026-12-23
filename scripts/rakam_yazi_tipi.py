"""DM Sans'ın rakamlarından eşit genişlikte (sütunda hizalı) bir yardımcı yazı tipi üretir.

DM Sans'ta 'tnum' özelliği yok: 0 geniş, 1 dar olduğu için tarihler ve R değerleri alt alta kayıyordu. Çıktı yalnızca
0-9 içerir; diğer bütün harfler asıl DM Sans'tan gelir (src/index.css, "DM Sans Rakam").

Yalnızca yazı tipi değişirse yeniden çalıştırılır; derlemenin parçası değildir (pip install fonttools brotli):
    python scripts/rakam_yazi_tipi.py node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2 src/assets/fonts/dm-sans-rakam.woff2
Kaynak ve çıktı SIL Open Font License 1.1 ile lisanslıdır (src/assets/fonts/OFL.txt).
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.varLib.iup import iup_delta
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
KAYNAK, CIKTI = sys.argv[1], sys.argv[2]
# Her rakamın genişliği (em'in binde biri). Bu genişliğe sığması için 0 ve 4 yatayda biraz daraltılır.
W = 580
OLCEK = {'0': .85, '4': .93}

f = TTFont(KAYNAK)
o = subset.Options(); o.layout_features = []; o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]; o.notdef_outline = True; o.drop_tables += ['GPOS', 'GSUB', 'GDEF', 'HVAR', 'MVAR']; o.hinting = False
s = subset.Subsetter(o); s.populate(text='0123456789'); s.subset(f)
f = instantiateVariableFont(f, {'wght': (400, 400, 700)})
if 'HVAR' in f: del f['HVAR']
glyf, gvar, hmtx, cmap = f['glyf'], f['gvar'], f['hmtx'], f.getBestCmap()
for ch in '0123456789':
    ad = cmap[ord(ch)]; g = glyf[ad]; k = OLCEK.get(ch, 1.0)
    noktalar, konturlar, _ = g.getCoordinates(glyf)
    kr = list(noktalar); A0 = hmtx[ad][0]; n = len(kr)
    # Yatay ölçek, sonra W genişliğinin ortasına
    kayma = (W - A0 * k) / 2
    yeni = [(x * k + kayma, y) for x, y in kr]
    hayalet = [(0, 0), (A0, 0), (0, 0), (0, 0)]  # genişliği taşıyan dört yardımcı nokta: kalınlık değişse de genişlik sabit
    for tv in gvar.variations[ad]:
        d = tv.coordinates
        if any(c is None for c in d):  # sıkıştırılmış (aradan hesaplanan) farklar açılır
            d = iup_delta(d, kr + hayalet, konturlar)
        d = [(c or (0, 0)) for c in d]
        dA = d[n + 1][0] - d[n][0]
        tv.coordinates = [(round(x * k - dA * k / 2), round(y)) for x, y in d[:n]] + [(0, 0)] * 4
    g.coordinates = GlyphCoordinates([(round(x), round(y)) for x, y in yeni]); g.recalcBounds(glyf)
    hmtx[ad] = (W, g.xMin)
for r in f['name'].names:
    if r.nameID in (1, 3, 4, 6): r.string = 'DM Sans Rakam' if r.nameID != 6 else 'DMSansRakam-Regular'
f['hhea'].advanceWidthMax = max(a for a, _ in hmtx.metrics.values())
f.flavor = 'woff2'; f.save(CIKTI)
t = TTFont(CIKTI); print(CIKTI, 'glif', len(t.getGlyphOrder()), [(a.axisTag, a.minValue, a.maxValue) for a in t['fvar'].axes])
