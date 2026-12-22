import React, { useMemo } from 'react';
import {
  Compass,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  Shuffle,
} from 'lucide-react';
import { Trade } from '../../types';
import { cachedEdgeAnalysis, type DimensionSlice, type OosStatus } from '../../lib/edgeSummary';
import { HALF_MIN } from '../../lib/ruleSimulator';
import { dimensionValue, verdictFor, signalStrength, DEFAULT_SETUP_DIMENSIONS, SETUP_MIN_SAMPLE, type SetupRow } from '../../lib/setupScorecard';
import { EDGE_PROOF_MIN } from '../../lib/sampleSize';
import { EdgeStats } from '../../lib/asiaAnalytics';
import { formatR, trPossessive, rnum } from '../../lib/format';

/**
 * Strateji & Edge Geliştirme Laboratuvarı: Edge Özeti (neyi daha çok / neyi hiç yapmamalı).
 * Her satır tıklanınca ilgili işlemler geçmiş penceresinde açılır.
 */

type ShowTrades = (title: string, trades: Trade[]) => void;

const fmt = (v: number, d = 2) => v.toLocaleString('en-US', { maximumFractionDigits: d });
// R değerleri her yerde sabit ondalıkla: "+0.80R" ("+0.8R" değil), sütunlar hizalı okunur
const sR = (v: number, d = 2) => formatR(v, d);

const tone = (v: number) => (v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : 'text-zinc-400');

const VERDICT_PILL: Record<string, { label: string; cls: string }> = {
  EDGE: { label: 'Kanıtlı edge', cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  PROMISING: { label: 'Umut verici', cls: 'text-blue-300 border-blue-500/30 bg-blue-500/10' },
  WEAK: { label: 'Henüz zayıf', cls: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  LEAK: { label: 'Negatif edge', cls: 'text-rose-300 border-rose-500/30 bg-rose-500/10' },
  LOW_SAMPLE: { label: 'Az örneklem', cls: 'text-zinc-400 border-zinc-700 bg-zinc-800/60' },
};

const card = 'bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-4 min-w-0';
const sectionTitle = 'text-label font-bold uppercase tracking-wider flex items-center gap-1.5';
const EMPTY = 'm-0 text-label text-zinc-500 rounded-xl border border-dashed border-zinc-800 px-3 py-2.5';

/* ---------- bulgu güveni rozeti ---------- */
/** relativeSure verilirse (Daha çok yap) "Kanıtlı", sıfıra göre değil geri kalandan iyi olmanın kesinliğine göre gösterilir */
function SignalBadge({ edge, relativeSure }: { edge: EdgeStats; relativeSure?: boolean }) {
  const strong = signalStrength(edge) === 'CONFIRMED' && relativeSure !== false;
  const neg = edge.expectancy < 0;
  if (strong) {
    return (
      <span className={`whitespace-nowrap shrink-0 px-1.5 py-px rounded-md border text-label font-bold uppercase ${neg ? 'text-rose-300 border-rose-500/30 bg-rose-500/10' : 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'}`}>
        {neg ? 'Kesin' : 'Kanıtlı'}
      </span>
    );
  }
  return (
    <span
      className="shrink-0 px-1.5 py-px rounded-md border border-zinc-700 bg-zinc-800/60 text-label font-bold uppercase text-zinc-400 tabular-nums"
    >
      Erken{edge.n < EDGE_PROOF_MIN ? ` · ${edge.n}/${EDGE_PROOF_MIN}` : ''}
    </span>
  );
}

/* ---------- ortak satır ---------- */
function InsightRow({ title, sub, edge, onClick, relativeSure }: { title: string; sub?: string; edge: EdgeStats; onClick: () => void; relativeSure?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full flex items-center gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/40 hover:bg-zinc-900 hover:border-zinc-700 px-3 py-2.5 text-left transition-ui cursor-pointer"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
          <span className="text-xs font-semibold text-zinc-200 break-words min-w-0">{title}</span>
          <SignalBadge edge={edge} relativeSure={relativeSure} />
        </div>
        <div className="text-label text-zinc-500 mt-0.5 tabular-nums">
          {e2s(edge)}
          {sub ? ` · ${sub}` : ''}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className={`text-sm font-bold tabular-nums ${tone(edge.expectancy)}`}>{sR(edge.expectancy)}</div>
        <div className="text-label text-zinc-500 tabular-nums">net {sR(edge.netR)}</div>
      </div>
      <ChevronRight size={15} className="text-zinc-500 group-hover:text-zinc-300 shrink-0 transition-colors" />
    </button>
  );
}
const OOS_PILL: Record<OosStatus, { label: string; cls: string }> = {
  HELD: { label: 'Tuttu', cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  FAILED: { label: 'Tutmadı', cls: 'text-rose-300 border-rose-500/30 bg-rose-500/10' },
  UNTESTED: { label: 'Az Veri', cls: 'text-zinc-400 border-zinc-700 bg-zinc-800/60' },
};
const e2s = (e: EdgeStats) => `${e.n} işlem · %${fmt(e.winRate, 0)} kazanma`;

/* ---------- Edge Özeti ---------- */
export const EdgeSummaryCard = React.memo(function EdgeSummaryCard({
  trades,
  onShowTrades,
}: {
  trades: Trade[];
  onShowTrades: ShowTrades;
}) {
  // Ağır hesap liste başına saklanır: alt sekme her açılışta yeniden kurulsa da sonuç anında gelir
  const { summary: s, oos } = useMemo(() => cachedEdgeAnalysis(trades), [trades]);
  const verdict = verdictFor(s.overall, SETUP_MIN_SAMPLE);
  const pill = VERDICT_PILL[verdict];

  const setupTrades = (r: SetupRow) =>
    trades.filter((t) => DEFAULT_SETUP_DIMENSIONS.every((d, i) => dimensionValue(t, d) === r.labels[i]));
  const sliceTrades = (x: DimensionSlice) => trades.filter((t) => dimensionValue(t, x.dimension) === x.value);

  // Geri kalan işlemlere göre fark (kârlı sistemde "daha çok yap" buna dayanır)
  const restDiff = (e: EdgeStats) => (s.total - e.n > 0 ? e.expectancy - (s.overall.netR - e.netR) / (s.total - e.n) : 0);
  const vsText = (d: number) => `geri kalandan ${sR(d)}`;
  const overlapText = (o: { pct: number; label: string }) => {
    const pct = Math.round(o.pct * 100);
    return `%${pct}'${trPossessive(pct)} ${o.label}`;
  };
  const goods = [
    ...s.bestSetups.map((r) => {
      const v = s.setupVsRest[r.key] ?? { vsRest: restDiff(r.edge), vsRestZ: 0 };
      return { key: `s:${r.key}`, title: r.labels.join(' · '), sub: vsText(v.vsRest), edge: r.edge, sure: v.vsRestZ >= 1.96, open: () => onShowTrades(`Kurulum: ${r.labels.join(' · ')}`, setupTrades(r)) };
    }),
    ...s.strengths.map((x) => ({ key: `d:${x.dimension}:${x.value}`, title: `${x.dimensionLabel}: ${x.value}`, sub: [vsText(x.vsRest), x.overlap ? overlapText(x.overlap) : ''].filter(Boolean).join(' · '), edge: x.edge, sure: x.vsRestZ >= 1.96, open: () => onShowTrades(`${x.dimensionLabel}: ${x.value}`, sliceTrades(x)) })),
  ].slice(0, 4);
  const bads = [
    ...s.worstSetups.map((r) => ({ key: `s:${r.key}`, title: r.labels.join(' · '), sub: undefined, edge: r.edge, open: () => onShowTrades(`Kurulum: ${r.labels.join(' · ')}`, setupTrades(r)) })),
    ...s.leaks.map((x) => ({ key: `d:${x.dimension}:${x.value}`, title: `${x.dimensionLabel}: ${x.value}`, sub: x.overlap ? overlapText(x.overlap) : undefined, edge: x.edge, open: () => onShowTrades(`${x.dimensionLabel}: ${x.value}`, sliceTrades(x)) })),
  ].slice(0, 4);

  return (
    <section className={card} aria-label="Edge Özeti">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-300 flex items-center justify-center shrink-0 max-sm:hidden">
            <Compass size={17} />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-zinc-100">Edge Özeti</h3>
            <p className="text-label text-zinc-500">Neyi daha çok yapmalı, neyi bırakmalı</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right max-sm:hidden">
            <div className={`text-lg font-bold tabular-nums leading-tight ${tone(s.overall.expectancy)}`}>{sR(s.overall.expectancy)}</div>
            <div className="text-label text-zinc-500 tabular-nums">işlem başı · %95 aralığı {rnum(s.overall.expLo)} – {rnum(s.overall.expHi)}</div>
          </div>
          <span className={`whitespace-nowrap px-2 py-1 rounded-lg border text-label font-bold uppercase ${pill.cls}`}>{pill.label}</span>
        </div>
      </header>
      {/* Telefonda sayı kendi satırında: başlığın yanına sığmayıp kırılmaz */}
      <p className="sm:hidden -mt-2 flex items-baseline justify-between gap-3 text-label text-zinc-500 tabular-nums">
        <span><b className={`text-lg ${tone(s.overall.expectancy)}`}>{sR(s.overall.expectancy)}</b> işlem başı</span>
        <span className="whitespace-nowrap">%95 aralığı {rnum(s.overall.expLo)} – {rnum(s.overall.expHi)}</span>
      </p>

      {/* İki sütun: solda öne çıkanlar, sağda sızıntılar ve altında tesadüf testi (sızıntı listesi çoğu zaman kısa; sağ yarı boş kalmaz) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4 items-start">
        <div className="flex flex-col gap-2 min-w-0">
          <span className={`${sectionTitle} text-emerald-400`}>
            <TrendingUp size={13} /> Daha çok yap
          </span>
          {goods.length ? (
            goods.map((g) => <InsightRow key={g.key} title={g.title} sub={g.sub} edge={g.edge} onClick={g.open} relativeSure={g.sure} />)
          ) : (
            <p className={EMPTY}>Henüz kârlı ve geri kalan işlemlerinden daha iyi, en az {SETUP_MIN_SAMPLE * 2} işlemli bir alan yok.</p>
          )}
        </div>

        <div className="flex flex-col gap-2 min-w-0">
          <span className={`${sectionTitle} text-rose-400`}>
            <TrendingDown size={13} /> Azalt ya da bırak
          </span>
          {bads.length ? (
            bads.map((g) => <InsightRow key={g.key} title={g.title} sub={g.sub} edge={g.edge} onClick={g.open} />)
          ) : (
            <p className={EMPTY}>En az {SETUP_MIN_SAMPLE} işlemli negatif bir alan yok.</p>
          )}

          {/* Tesadüf testi: bulgular ilk yarıda aranır, görülmemiş ikinci yarıda sınanır */}
          {oos.ready && (
            <div className="flex flex-col gap-2 mt-3">
              <span className={`${sectionTitle} text-blue-300`}>
                <Shuffle size={13} /> Tesadüf testi
              </span>
              <p className="text-label text-zinc-500 leading-relaxed">
                Bulgular işlemlerinin ilk yarısında aranır, hiç görülmemiş ikinci yarıda sınanır.
                {oos.findings.length > 0 && (
                  <>
                    {' '}
                    {oos.findings.length} bulgudan <b className="text-emerald-300">{oos.held}</b> tuttu, <b className="text-rose-300">{oos.failed}</b> tutmadı
                    {oos.untested > 0 && <>, {oos.untested} için ikinci yarıda yeterli işlem yok (en az {HALF_MIN})</>}.
                  </>
                )}
              </p>
              {oos.findings.length ? (
                <div className="flex flex-col gap-1.5">
                  {oos.findings.slice(0, 10).map((f) => (
                    <button
                      key={`oos:${f.kind}:${f.title}`}
                      type="button"
                      title={`${f.test.n} işlem`}
                      onClick={() => onShowTrades(f.title, trades.filter(f.match))}
                      className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/40 px-3 min-h-10 py-1.5 text-left hover:border-zinc-700 hover:bg-zinc-900 cursor-pointer transition-ui min-w-0"
                    >
                      <span className={`whitespace-nowrap shrink-0 min-w-[66px] text-center px-1.5 py-0.5 rounded-md border text-label font-semibold ${OOS_PILL[f.status].cls}`}>{OOS_PILL[f.status].label}</span>
                      <span className="flex-1 text-xs font-semibold text-zinc-200 break-words min-w-0">{f.title}</span>
                      <span className="text-right text-label tabular-nums text-zinc-400 whitespace-nowrap">
                        {sR(f.discovery.expectancy)} → <b className={tone(f.test.expectancy)}>{f.test.n ? sR(f.test.expectancy) : '-'}</b>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className={EMPTY}>İlk yarıda yeterli örneklemli bulgu çıkmadı.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {[...goods, ...bads].some((g) => signalStrength(g.edge) === 'EARLY') && (
        <p className="text-label text-zinc-500 leading-relaxed">
          <b className="text-zinc-400">Erken:</b> henüz kesin değil. {s.testedSlices} alan değeri karşılaştırıldığı için bazı sonuçlar şans eseri iyi ya da kötü çıkabilir; kural yapmadan önce yeni işlemlerle doğrula. “%80'i …” notu, bulgunun büyük ölçüde o alanla aynı işlemlerden geldiğini söyler.
        </p>
      )}
    </section>
  );
});
