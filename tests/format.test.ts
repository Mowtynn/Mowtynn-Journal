import test from 'node:test';
import assert from 'node:assert/strict';
import { fixed, signed, formatPct, formatR, rnum, roundTo, rsigned, formatMoney, trPossessive } from '../src/lib/format';
import { netROf, roundR, normalizeTrade } from '../src/lib/tradeModel';
import { rText, rTone } from '../src/lib/tone';

test('biçim: R değeri işaretli, gereksiz sıfırsız, eksi sıfır yok', () => {
  assert.equal(formatR(1.85), '+1.85R');
  assert.equal(formatR(2), '+2R');
  assert.equal(formatR(2.1), '+2.1R');
  assert.equal(formatR(-0.5), '-0.5R');
  assert.equal(formatR(0), '0R');
  assert.equal(formatR(-0.004), '0R');
  assert.equal(formatR(0.004), '0R');
  assert.equal(formatR(0.86, 1), '+0.9R');
  assert.equal(formatR(NaN), '0R');
  assert.equal(formatR(Infinity), '0R');
  assert.equal(rnum(2.0), '2');
  assert.equal(rsigned(-1e-12), '0');
  assert.equal(signed(-1e-12), '0.00');
  assert.equal(fixed(-0.001), '0.00');
});

test('yuvarlama hesap makinesiyle aynı: yarım sıfırdan uzağa, ikilik gösterimin hatası yok', () => {
  assert.equal(formatR(20.1 / 20), '+1.01R'); // toFixed: 1.00
  assert.equal(formatR(-20.1 / 20), '-1.01R');
  assert.equal(fixed(2.675), '2.68');
  assert.equal(fixed(-0.125), '-0.13');
  assert.equal(formatPct(6.25, 1), '%6.3');
  assert.equal(formatPct(91.666667), '%92');
  assert.ok(Object.is(roundTo(-0.001), 0));
  assert.equal(roundTo(Number.NaN), 0);
  // 1–60 işlem ve ondalıklı her toplam: ortalama, tam sayılarla yapılan hesapla birebir aynı yuvarlanır
  for (let n = 1; n <= 60; n++) {
    for (let k = -300; k <= 300; k++) {
      // toplam = k / 10 → ortalama × 100 = 10k / n; yarım sıfırdan uzağa: (20|k| + n) div (2n)
      const exact = (Math.sign(k) * Math.floor((20 * Math.abs(k) + n) / (2 * n))) / 100;
      assert.equal(roundTo(k / 10 / n), exact || 0, `${k / 10} / ${n}`);
    }
  }
});

test('işlem R tek ondalığa yuvarlanır: 2.08 → 2.1, 2.04 → 2, yarımda sıfırdan uzağa', () => {
  assert.equal(roundR(2.08), 2.1);
  assert.equal(roundR(2.04), 2);
  assert.equal(roundR(2.05), 2.1);
  assert.equal(roundR(-1.25), -1.3);
  assert.equal(roundR(-0.04), 0);
  assert.ok(!Object.is(roundR(-0.04), -0));
  assert.equal(roundR(NaN), 0);
  // Eski kayıt: normalize sonrası hesap da görünüm de aynı sayıyı kullanır; 0'a yuvarlanan kazanç breakeven olur
  assert.equal(normalizeTrade({ id: 'a', createdAt: 1, asset: 'X', type: 'LONG', status: 'WIN', rr: 2.08 } as any).rr, 2.1);
  const be = normalizeTrade({ id: 'b', createdAt: 1, asset: 'X', type: 'LONG', status: 'WIN', rr: 0.04 } as any);
  assert.equal(be.rr, 0);
  assert.equal(be.status, 'BREAKEVEN');
});

test('biçim: dolar', () => {
  assert.equal(formatMoney(55517.5), '$55,517.50');
  assert.equal(formatMoney(-540), '-$540');
  assert.equal(formatMoney(0), '$0');
  assert.equal(formatMoney(-0.001), '$0');
  assert.equal(formatMoney(NaN), '$0');
});

test('biçim: sayıdan sonra iyelik eki Türkçe okunuşa uyar', () => {
  const expected: Record<number, string> = {
    0: 'ı', 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u',
    10: 'u', 20: 'si', 30: 'u', 40: 'ı', 50: 'si', 60: 'ı', 70: 'i', 80: 'i', 90: 'ı',
    100: 'ü', 25: 'i', 92: 'si', 66: 'sı', 73: 'ü',
  };
  for (const [n, suffix] of Object.entries(expected)) assert.equal(trPossessive(Number(n)), suffix, `%${n}`);
});

test('renk ekranda yazan sayıya göre: "0R" yeşil ya da kırmızı değil', () => {
  assert.equal(rTone(0.004), 'text-zinc-300');
  assert.equal(rTone(1.2 - 1 - 0.2), 'text-zinc-300');
  assert.equal(rTone(0.005), 'text-emerald-400');
  assert.equal(rTone(-1), 'text-rose-400');
  assert.equal(rTone(0, 'text-zinc-100'), 'text-zinc-100');
  assert.equal(rTone(null), 'text-zinc-500');
  assert.deepEqual([rText(0), rText(2), rText(-1.5), rText(null)], ['BE', '+2R', '-1.5R', '—']);
  // Toplamın artığı ve eksi sıfırı kalmaz
  assert.ok(Object.is(netROf([{ rr: 1.2 }, { rr: -1 }, { rr: -0.2 }]), 0));
  assert.equal(netROf([{ rr: 0.1 }, { rr: 0.2 }, { rr: Number.NaN }]), 0.3);
});
