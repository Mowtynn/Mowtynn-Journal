import { MIN_SAMPLE, EDGE_PROOF_MIN } from '../lib/sampleSize';
import { breakevenWinRate } from '../lib/stats';
import { formatR, rnum, rsigned } from '../lib/format';
import React from 'react';
import { TradeStats } from '../types';
import type { EdgeStats } from '../lib/asiaAnalytics';
import { DRIFT_RECENT, type EdgeDrift } from '../lib/edgeDrift';
import { TrendingUp, TrendingDown, Activity, Layers, Percent, type LucideIcon } from 'lucide-react';

interface StatsDashboardProps {
  stats: TradeStats;
  /** Beklentinin güven aralığı ve Edge Durumu (filtrelenmiş işlemler) */
  edge?: EdgeStats;
  /** Son 20 işlem ↔ öncesi */
  drift?: EdgeDrift;
}

const fmtR = (v: number, digits = 2) => formatR(v, digits);
const toneOf = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-400');

/** Özet kartlarının ortak kabuğu: tıklanmayan kartlar üzerine gelince renk değiştirmez */
const CARD = 'bg-zinc-900/60 border border-zinc-800/80 rounded-2xl shadow-xs min-w-0';

function CardTitle({ icon: Icon, tone = 'bg-blue-500/10 border-blue-500/20 text-blue-400', children }: { icon: LucideIcon; tone?: string; children: React.ReactNode }) {
  return (
    <p className="heading-3 text-zinc-400 tracking-wider font-sans flex items-center gap-1.5 min-w-0">
      <span className={`p-1.5 rounded-lg border shrink-0 max-[379px]:hidden ${tone}`}>
        <Icon size={12} />
      </span>
      <span className="truncate">{children}</span>
    </p>
  );
}

const StatsDashboard = React.memo(function StatsDashboard({ stats, edge, drift }: StatsDashboardProps) {
  // Başabaş kazanma oranı: ort. kazanç / kayıpla net R = 0 olan oran (BE işlemleri 0R olduğu için paydada nötr)
  // BE işlemleri kazanma oranının paydasında olduğu için başabaş oranı da aynı paydaya ölçeklenir
  const beWinRate = breakevenWinRate(stats.winningTrades, stats.losingTrades, stats.totalTrades, stats.averageWinRR, stats.averageLossRR);

  // Hiçbir parite eşiğe ulaşmadıysa "pozitif / negatif parite yok" yanıltıcı olur: eşiğe ne kadar kaldığı yazılır
  const pairWaiting = stats.rankedPairs === 0 && stats.totalTrades > 0;
  const pairTip = `Kıyas için bir paritede en az ${MIN_SAMPLE} işlem gerekir; sıralama net R'ye göre`;
  const period = (count: number, wins: number) => (count > 0 ? `${count} işlem · %${((wins / count) * 100).toFixed(0)} WR` : 'İşlem yok');

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      {/* 1. Net R */}
      <div id="stat-net-pnl" className={`${CARD} p-3.5 flex flex-col justify-between gap-1.5`}>
        <CardTitle
          icon={stats.netR > 0 ? TrendingUp : stats.netR < 0 ? TrendingDown : Activity}
          tone={stats.netR > 0 ? 'toggle-item-win' : stats.netR < 0 ? 'toggle-item-loss' : 'bg-zinc-800 text-zinc-400 border-zinc-700'}
        >
          Net R
        </CardTitle>
        <p className={`text-2xl font-bold tabular-nums leading-tight ${toneOf(stats.netR)}`}>
          {rsigned(stats.netR)}
          <span className="text-label font-bold ml-1">R</span>
        </p>
        <p className="text-label text-zinc-400 tabular-nums">
          <b className="text-zinc-200">{stats.totalTrades}</b> işlem
        </p>
      </div>

      {/* 2. Kazanma oranı */}
      <div id="stat-win-rate" className={`${CARD} p-3.5 flex flex-col justify-between gap-1.5`}>
        <CardTitle icon={Percent}>Kazanma Oranı</CardTitle>
        <p className="flex items-baseline justify-between gap-x-2 flex-wrap leading-tight">
          <span className={`text-2xl font-bold tabular-nums ${stats.totalTrades ? 'text-blue-300' : 'text-zinc-400'}`}>{stats.totalTrades ? `%${stats.winRate.toFixed(1)}` : '—'}</span>
          {beWinRate !== null && (
            <span className={`text-label tabular-nums ${stats.winRate >= beWinRate ? 'text-emerald-400' : 'text-rose-400'}`} title="Bu ortalama kazanç ve kayıpla net R'nin sıfır olduğu kazanma oranı">
              başabaş %{beWinRate.toFixed(0)}
            </span>
          )}
        </p>
        <p className="text-label text-zinc-500 tabular-nums whitespace-nowrap">
          <b className="text-emerald-400">{stats.winningTrades}</b> <span className="text-zinc-400">W<span className="max-[379px]:hidden">in</span></span>
          {' · '}
          <b className="text-rose-400">{stats.losingTrades}</b> <span className="text-zinc-400">L<span className="max-[379px]:hidden">oss</span></span>
          {stats.breakevenTrades > 0 && (
            <>
              {' · '}
              <b className="text-zinc-200">{stats.breakevenTrades}</b> <span className="text-zinc-400">BE</span>
            </>
          )}
        </p>
      </div>

      {/* 3. Edge Durumu — iki sütun genişliğinde: beklenti + kanıt durumu + güven aralığı + zamanla değişim */}
      <div id="stat-edge" className={`${CARD} col-span-2 p-3.5 flex flex-col justify-between gap-1.5`}>
        <CardTitle icon={Layers}>Edge Durumu</CardTitle>
        <EdgePanel edge={edge} expectancy={stats.expectancyRR} drift={drift} />
      </div>

      {/* 4. Dönem ve parite özeti: tek şerit, dört eşit hücre (telefonda ikişer) */}
      <dl id="stat-strip" className={`${CARD} col-span-2 lg:col-span-4 grid grid-cols-2 lg:grid-cols-4 m-0`}>
        <StripCell label="Son 7 gün" value={fmtR(stats.weeklyR)} tone={toneOf(stats.weeklyR)} note={period(stats.weeklyCount, stats.weeklyWins)} />
        <StripCell label="Son 30 gün" value={fmtR(stats.monthlyR)} tone={toneOf(stats.monthlyR)} note={period(stats.monthlyCount, stats.monthlyWins)} />
        <StripCell
          label="En verimli parite"
          value={stats.bestAsset || '—'}
          tone={stats.bestAsset ? 'text-emerald-400' : 'text-zinc-500'}
          title={pairTip}
          note={stats.bestAsset ? `${fmtR(stats.bestAssetR)} · ${stats.bestAssetCount} işlem` : pairWaiting ? `Henüz ${MIN_SAMPLE} işlemli parite yok` : 'Pozitif parite yok'}
        />
        <StripCell
          label="En verimsiz parite"
          value={stats.worstAsset || '—'}
          tone={stats.worstAsset ? 'text-rose-400' : 'text-zinc-500'}
          title={pairTip}
          note={
            stats.worstAsset
              ? `${fmtR(stats.worstAssetR)} · ${stats.worstAssetCount} işlem`
              : pairWaiting
                ? `En yakın: ${stats.mostTradedAsset || '—'} ${stats.mostTradedCount}/${MIN_SAMPLE} işlem`
                : 'Negatif parite yok'
          }
        />
      </dl>
    </div>
  );
});

/** Şerit hücresi: etiket, değer, açıklama. Ayraçlar hücrenin yerine göre (telefonda 2×2, geniş ekranda 1×4) */
function StripCell({ label, value, note, tone, title }: { label: string; value: string; note: string; tone: string; title?: string }) {
  return (
    <div
      title={title}
      className="min-w-0 px-3.5 py-2.5 border-zinc-800/80 even:border-l [&:nth-child(n+3)]:border-t lg:border-t-0! lg:[&:not(:first-child)]:border-l"
    >
      <dt className="text-label text-zinc-400 truncate">{label}</dt>
      <dd className="m-0 flex flex-wrap items-baseline gap-x-2.5">
        <span className={`text-base font-bold tabular-nums ${tone}`}>{value}</span>
        <span className="text-label text-zinc-500 tabular-nums">{note}</span>
      </dd>
    </div>
  );
}

/**
 * Edge Durumu paneli. Sol: işlem başı beklenti, hüküm ve kanıta ilerleme.
 * Sağ: gerçek beklentinin %95 olasılıkla bulunduğu aralık (sıfır çizgisine göre) ve son 20 işlem ↔ öncesi.
 */
function verdictOf(edge?: EdgeStats) {
  const n = edge?.n ?? 0;
  if (!edge || n < MIN_SAMPLE) {
    return { label: 'Az Veri', tone: 'text-zinc-300 border-zinc-700 bg-zinc-800/60', hint: `Hüküm için en az ${MIN_SAMPLE} işlem gerekli.`, pct: (n / EDGE_PROOF_MIN) * 100, bar: 'bg-zinc-600' };
  }
  if (edge.expLo > 0 && n >= EDGE_PROOF_MIN) {
    return { label: 'Kanıtlı Edge', tone: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10', hint: 'Beklenti %95 güvenle pozitif.', pct: 100, bar: 'bg-emerald-500' };
  }
  if (edge.expectancy > 0) {
    const need = Math.max(edge.tradesNeeded ?? 0, EDGE_PROOF_MIN - n);
    return {
      label: 'Umut Verici',
      tone: 'text-blue-300 border-blue-500/30 bg-blue-500/10',
      hint: need > 0 ? `Pozitif; kanıt için ~${need} işlem daha.` : 'Pozitif ama aralık sıfırı kapsıyor.',
      pct: (n / (n + Math.max(need, 0) || 1)) * 100,
      bar: 'bg-blue-500',
    };
  }
  if (edge.expHi < 0) return { label: 'Sızıntı', tone: 'text-rose-300 border-rose-500/30 bg-rose-500/10', hint: 'Beklenti %95 güvenle negatif.', pct: 100, bar: 'bg-rose-500' };
  return { label: n >= EDGE_PROOF_MIN ? 'Edge Yok' : 'Şu An Negatif', tone: 'text-rose-300 border-rose-500/30 bg-rose-500/10', hint: 'Sıfır ya da negatif, henüz kesin değil.', pct: (n / EDGE_PROOF_MIN) * 100, bar: 'bg-rose-500/60' };
}

function EdgePanel({ edge, expectancy, drift }: { edge?: EdgeStats; expectancy: number; drift?: EdgeDrift }) {
  const f = (v: number) => rnum(v);
  const v = verdictOf(edge);
  const n = edge?.n ?? 0;
  const hasCI = !!edge && n >= MIN_SAMPLE;
  // Aralık görseli: sıfır ve aralık uçları aynı ölçekte
  const lo = hasCI ? edge!.expLo : 0;
  const hi = hasCI ? edge!.expHi : 0;
  const span = Math.max(Math.abs(lo), Math.abs(hi), Math.abs(expectancy), 0.5) * 1.15;
  const pos = (x: number) => `${((x + span) / (2 * span)) * 100}%`;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 font-sans">
      {/* Sol: beklenti + hüküm + ilerleme */}
      <div className="flex flex-col gap-1.5 min-w-0">
        {/* Beklenti, hüküm ve kanıt sayacı tek satırda: kart (ve aynı satırdaki Net R / WR kartları) gereksiz uzamasın */}
        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap min-w-0">
          <span className="flex items-baseline gap-1 shrink-0">
            <span className={`text-2xl font-bold tabular-nums leading-tight ${expectancy > 0 ? 'text-emerald-400' : expectancy < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>{rsigned(expectancy)}</span>
            <span className="text-label text-zinc-500">R/işlem</span>
          </span>
          <span className={`whitespace-nowrap px-2 py-0.5 rounded-lg border text-label font-bold uppercase shrink-0 ${v.tone}`}>{v.label}</span>
        </div>
        {/* Kanıt sayacı çubuğun yanında: üst satır hiçbir genişlikte ikinci satıra taşıp kartı uzatmaz */}
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1 rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true">
            <div className={`h-full rounded-full ${v.bar}`} style={{ width: `${Math.max(n > 0 ? 4 : 0, Math.min(100, v.pct))}%` }} />
          </div>
          <span className="text-label text-zinc-400 tabular-nums whitespace-nowrap shrink-0">{Math.min(n, EDGE_PROOF_MIN)}/{EDGE_PROOF_MIN} işlem</span>
        </div>
        <p className="text-label text-zinc-500 leading-snug">{v.hint}</p>
      </div>

      {/* Sağ: güven aralığı + zamanla değişim */}
      <div className="flex flex-col justify-between gap-2 min-w-0 sm:border-l sm:border-zinc-800/80 sm:pl-5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label text-zinc-400 truncate">%95 aralığı</span>
            {hasCI && <span className="text-label text-zinc-300 tabular-nums whitespace-nowrap shrink-0">{f(lo)} – {f(hi)}R</span>}
          </div>
          {hasCI ? (
            <div className="relative h-2.5 rounded-full bg-zinc-800/80">
              <div className={`absolute top-0 h-full rounded-full ${lo > 0 ? 'bg-emerald-500/50' : hi < 0 ? 'bg-rose-500/50' : 'bg-blue-500/40'}`} style={{ left: pos(lo), width: `calc(${pos(hi)} - ${pos(lo)})` }} />
              <div className="absolute -top-0.5 h-3.5 w-px bg-zinc-400" style={{ left: pos(0) }} />
              <div className="absolute top-0.5 h-1.5 w-1.5 -ml-[3px] rounded-full bg-white" style={{ left: pos(expectancy) }} />
            </div>
          ) : (
            <p className="text-label text-zinc-500">{MIN_SAMPLE} işlemden sonra görünür.</p>
          )}
        </div>

        {drift && <DriftBlock drift={drift} />}
      </div>
    </div>
  );
}

/**
 * Son 20 işlem ↔ öncesi. Sütun en geniş ekranda bile ~230px olduğu için hüküm ve sayılar tek satıra sığmaz:
 * üst satırda başlık + hüküm, alt satırda karşılaştırılan iki beklenti. Hiçbir genişlikte metin kesilmez.
 */
function DriftBlock({ drift }: { drift: EdgeDrift }) {
  const head = (
    <span
      className="text-label text-zinc-400 whitespace-nowrap"
    >
      Son {DRIFT_RECENT} işlem
    </span>
  );
  const r = drift.recent;
  const b = drift.before;
  if (!drift.ready || !r || !b) {
    return (
      <div className="flex items-baseline justify-between gap-x-2 gap-y-0.5 flex-wrap min-w-0">
        {head}
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{drift.need} işlemde açılır ({drift.n}/{drift.need})</span>
      </div>
    );
  }
  const tone = drift.direction === 'WEAKENING' ? 'text-rose-300' : drift.direction === 'IMPROVING' ? 'text-emerald-300' : 'text-zinc-300';
  const arrow = drift.direction === 'WEAKENING' ? '↓' : drift.direction === 'IMPROVING' ? '↑' : '→';
  const label =
    drift.direction === 'STABLE'
      ? 'Stabil'
      : drift.direction === 'WEAKENING'
        ? drift.strength === 'CONFIRMED' ? 'Edge Zayıflıyor' : 'Zayıflama Sinyali'
        : drift.strength === 'CONFIRMED' ? 'Edge Güçleniyor' : 'Güçlenme Sinyali';
  // R değeri her yerde olduğu gibi kendi işaretine göre renklenir; yön rengi yalnızca hükümde
  const rTone = r.expectancy > 0 ? 'text-emerald-400' : r.expectancy < 0 ? 'text-rose-400' : 'text-zinc-300';
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <div className="flex items-baseline justify-between gap-x-2 gap-y-0.5 flex-wrap">
        {head}
        <b className={`text-label whitespace-nowrap ${tone}`}>{arrow} {label}</b>
      </div>
      <p className="text-label tabular-nums leading-snug text-zinc-500">
        <b className={rTone}>{fmtR(r.expectancy)}</b> · önceki {b.n} işlemde {fmtR(b.expectancy)}
      </p>
    </div>
  );
}

export default StatsDashboard;

