import { saveBlob } from '../lib/download';
import React, { useState, useRef, useMemo } from 'react';
import { Check, Download, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Trade, Note, DefinitionTitles, Payout, FOCUS_KEPT_VALUES } from '../types';
import { missingFields, logicProblem } from '../lib/integrity';
import { tradeConfirmations } from '../lib/tradeModel';
import { localDateKey } from '../utils/math';
import { ACCOUNT_KIND_LABELS, getTradeAccountKind } from '../constants/constants';
import { isImageRef, loadImage } from '../lib/imageStore';
import { loadRequiredFields } from '../lib/requiredFields';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { nyInputToTs, nyWallDate, trNow } from '../lib/tradingTime';

function getLocalStorageUsage() {

  let usedBytes = 0;
  // Depolama engelliyse (gizli mod, çerez engeli) erişimin kendisi hata fırlatır: pencere çökmesin, 0 göster
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { usedBytes: 0, percentage: 0, isHeavilyUsed: false };
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      const val = localStorage.getItem(key);
      if (val) usedBytes += (key.length + val.length) * 2;
    }
  } catch {
    return { usedBytes: 0, percentage: 0, isHeavilyUsed: false };
  }
  const maxQuota = 5 * 1024 * 1024;
  const percentage = Math.min((usedBytes / maxQuota) * 100, 100);
  const isHeavilyUsed = percentage > 80;
  return { usedBytes, percentage, isHeavilyUsed };
}

function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

interface BackupRescueProps {
  trades: Trade[];
  notes?: Note[];
  journals?: any[];
  settings?: {
    assets: string[];
    planFidelities?: string[];
    trendTypes?: string[];
    premiumDiscounts?: string[];
    poiTimeframes?: string[];
    levels?: string[];
    targets?: string[];
    definitionTitles?: DefinitionTitles;
    payouts?: Payout[];
  };
  onImportTrades: (
    importedTrades: Trade[],
    importedNotes?: Note[],
    importedJournals?: any[],
    importedSettings?: any
  ) => Promise<boolean | void> | boolean | void;
  onClearAll: () => Promise<boolean | void> | boolean | void;
  /** Eksik/hatalı kaydı düzenleme formunda açar */
  onEditTrade?: (trade: Trade) => void;
}

const BackupRescue = React.memo(function BackupRescue({
  trades,
  notes = [],
  journals = [],
  settings,
  onImportTrades,
  onClearAll,
  onEditTrade,
}: BackupRescueProps) {
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [isWiping, setIsWiping] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cancelWipe = () => {
    // Silme sürerken onay geri alınamaz
    if (isWiping) return;
    setShowClearConfirm(false);
    setConfirmInput('');
  };
  useEscapeLayer(showClearConfirm, cancelWipe);

  const { usedBytes } = React.useMemo(
    () => getLocalStorageUsage(),
    [trades.length, notes.length, journals.length]
  );

  const handleExport = async () => {
    const toastId = toast.loading('Yedek Hazırlanıyor');
    try {
      const exportSettings = { ...settings, requiredFields: loadRequiredFields() };
      let missingImages = 0;
      // Kayıtlı görseller (Firestore) yedeğe gömülür; TradingView vb. dış bağlantılar olduğu gibi kalır
      const embed = new Map<string, string>();
      const storedShots = Array.from(new Set(trades.map((t) => t.screenshot).filter((u): u is string => isImageRef(u))));
      for (let i = 0; i < storedShots.length; i += 8) {
        await Promise.all(
          storedShots.slice(i, i + 8).map(async (u) => {
            const data = await loadImage(u);
            if (data) embed.set(u, data);
            else missingImages++;
          }),
        );
      }
      const tradesOut = embed.size ? trades.map((t) => (t.screenshot && embed.has(t.screenshot) ? { ...t, screenshot: embed.get(t.screenshot)! } : t)) : trades;
      const payload = {
        app: "TradingJournalPro",
        version: "2.7",
        exportedAt: new Date().toISOString(),
        trades: tradesOut,
        notes,
        journals,
        settings: exportSettings,
      };

      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const now = trNow();
      const dateStr = localDateKey(now);
      const timeStr = now.toTimeString().slice(0, 5).replace(':', '-');
      const fileName = `trading_journal_backup_${dateStr}_${timeStr}_[${trades.length}_trades]_[${notes.length}_notes]_[${journals.length}_journals].json`;
      await saveBlob(blob, fileName);

      if (missingImages > 0) {
        toast.error(
          `${missingImages} grafik görseli yedeğe eklenemedi. Bağlantını kontrol edip yedeği yeniden indir.`,
          { id: toastId, duration: 9000 },
        );
      } else {
        toast.success(`Yedek İndirildi: ${trades.length} İşlem, ${notes.length} Not, ${journals.length} Haftalık Değerlendirme, Payout'lar ve Tanımlar`, { id: toastId });
      }
    } catch (err) {
      console.error('Export error:', err);
      toast.error('Yedek İndirilemedi, Tekrar Dene', { id: toastId });
    }
  };

  const num = (v: unknown): number | undefined => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v.replace(',', '.'));
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  };
  const strArr = (v: unknown): string[] | undefined =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : undefined;

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();

    reader.onerror = () => {
      toast.error('Dosya Okunamadı, Tekrar Dene');
      input.value = '';
    };

    reader.onload = async (event) => {
      try {
        let parsed: any;
        try {
          parsed = JSON.parse(event.target?.result as string);
        } catch {
          toast.error('Bu bir yedek dosyası değil. "Yedek İndir" ile aldığın dosyayı seç.');
          return;
        }

        let importedTrades: any[] = [];
        let importedNotes: any[] = [];
        let importedJournals: any[] = [];
        let importedSettings: any = null;

        if (Array.isArray(parsed)) {
          importedTrades = parsed;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.trades)) importedTrades = parsed.trades;
          if (Array.isArray(parsed.notes)) importedNotes = parsed.notes;
          if (Array.isArray(parsed.journals)) importedJournals = parsed.journals;
          else if (Array.isArray(parsed.entries)) importedJournals = parsed.entries;
          if (parsed.settings && typeof parsed.settings === 'object') importedSettings = parsed.settings;
        } else {
          toast.error('Bu bir yedek dosyası değil. "Yedek İndir" ile aldığın dosyayı seç.');
          return;
        }

        const validatedTrades: Trade[] = [];
        const validatedNotes: Note[] = [];
        const validatedJournals: any[] = [];

        for (let i = 0; i < importedTrades.length; i++) {
          const item = importedTrades[i];
          if (!item || typeof item !== 'object') continue;

          const rr = num(item.rr);
          // Paritesi, yönü ya da tarihi olmayan kayda değer uydurulmaz: App bu kayıtları atlar ve sayısını bildirir
          const rawAsset = [item.asset, item.symbol, item.pair].find((v) => typeof v === 'string' && v.trim())?.trim() ?? '';
          const direction = String(item.type ?? item.direction ?? '').trim().toUpperCase();
          const rawType = (direction === 'SHORT' || direction === 'SELL' ? 'SHORT' : direction === 'LONG' || direction === 'BUY' ? 'LONG' : '') as Trade['type'];
          let rawStatus: 'WIN' | 'LOSS' | 'BREAKEVEN' = 'BREAKEVEN';
          if (['WIN', 'LOSS', 'BREAKEVEN'].includes(item.status)) {
            rawStatus = item.status;
          } else if (rr !== undefined) {
            rawStatus = rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN';
          }

          const created = num(item.createdAt);
          // Yalnızca gün yazan dosyada tarih, saat dilimi yüzünden bir önceki güne kaymaz
          const dayOnly = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date.trim());
          const fromDate = dayOnly ? nyInputToTs(`${item.date.trim()}T12:00`) ?? NaN : item.date ? new Date(item.date).getTime() : NaN;
          // Yedek eski (tek değerli premiumDiscount) ya da yeni (confirmationTags) biçimde olabilir
          const confTags = tradeConfirmations({ confirmationTags: item.confirmationTags, premiumDiscount: item.premiumDiscount });
          const entryArr = strArr(item.entryModels) ?? (typeof item.entry === 'string' && item.entry
            ? item.entry.split(',').map((x: string) => x.trim()).filter(Boolean)
            : undefined);

          const trade: Trade = {
            id: typeof item.id === 'string' && item.id ? item.id : `trade_${Math.random().toString(36).slice(2, 11)}`,
            asset: rawAsset,
            type: rawType,
            rr: rawStatus === 'BREAKEVEN' ? 0 : (rr ?? 0),
            status: rawStatus,
            notes: typeof item.notes === 'string' ? item.notes : (item.description || ''),
            screenshot: typeof item.screenshot === 'string' ? item.screenshot : (item.image || null),
            createdAt: created && created > 0 ? created : fromDate,
            platform: typeof item.platform === 'string' ? item.platform : undefined,
            accountCategory: item.accountCategory === 'FUNDED' || item.accountCategory === 'CHALLENGE' || item.accountCategory === 'DEMO' ? item.accountCategory : undefined,
            prop: item.prop === true ? true : undefined,
            timeframe: typeof item.timeframe === 'string' ? item.timeframe : undefined,
            htfTimeframe: typeof item.htfTimeframe === 'string' ? item.htfTimeframe : undefined,
            session: typeof item.session === 'string' ? item.session : undefined,
            planFidelity: typeof item.planFidelity === 'string' && item.planFidelity.trim() ? item.planFidelity.trim() : undefined,
            confirmations: strArr(item.confirmations),
            entryModels: entryArr,
            stopPips: num(item.stopPips),
            tpPips: num(item.tpPips),
            asiaRangePips: num(item.asiaRangePips),
            trend: typeof item.trend === 'string' ? item.trend : undefined,
            tpTargets: strArr(item.tpTargets),
            confirmationTags: confTags.length > 0 ? confTags : undefined,
            newsDay: typeof item.newsDay === 'boolean' ? item.newsDay : undefined,
            strategy: typeof item.strategy === 'string' && item.strategy.trim() ? item.strategy.trim() : undefined,
            asiaRange: typeof item.asiaRange === 'string' ? item.asiaRange : undefined,
            sweepTime: typeof item.sweepTime === 'string' ? item.sweepTime : undefined,
            entryNy: typeof item.entryNy === 'string' ? item.entryNy : undefined,
            // Önceki sürümün yedeği: Türkiye saatli giriş (App içe alırken New York saatine çevirir)
            entryClock: typeof item.entryClock === 'string' ? item.entryClock : undefined,
            poiTimeframe: typeof item.poiTimeframe === 'string' ? item.poiTimeframe : undefined,
            level: typeof item.level === 'string' && item.level.trim() ? item.level.trim() : undefined,
            target: typeof item.target === 'string' && item.target.trim() ? item.target.trim() : undefined,
            management: Array.isArray(item.management) ? item.management : undefined,
            afterExitTp: typeof item.afterExitTp === 'boolean' ? item.afterExitTp : undefined,
            asiaRangeFvg: typeof item.asiaRangeFvg === 'string' && item.asiaRangeFvg.trim() ? item.asiaRangeFvg.trim() : undefined,
            accountId: typeof item.accountId === 'string' && item.accountId ? item.accountId : undefined,
            accountStage: num(item.accountStage),
            riskPct: num(item.riskPct),
            riskAmount: num(item.riskAmount),
            quickEntry: item.quickEntry === true ? true : undefined,
            exitAt: num(item.exitAt),
          };
          validatedTrades.push(trade);
        }

        for (let i = 0; i < importedNotes.length; i++) {
          const item = importedNotes[i];
          if (!item || typeof item !== 'object') continue;
          validatedNotes.push({
            id: typeof item.id === 'string' && item.id ? item.id : `note_${Math.random().toString(36).slice(2, 11)}`,
            title: typeof item.title === 'string' ? item.title : 'Başlıksız Not',
            content: typeof item.content === 'string' ? item.content : (item.body || ''),
            createdAt: num(item.createdAt) ?? Date.now(),
            updatedAt: num(item.updatedAt) ?? Date.now(),
            isPinned: typeof item.isPinned === 'boolean' ? item.isPinned : false,
          });
        }

        for (let i = 0; i < importedJournals.length; i++) {
          const item = importedJournals[i];
          if (!item || typeof item !== 'object') continue;
          validatedJournals.push({
            id: typeof item.id === 'string' && item.id ? item.id : `journal_${Math.random().toString(36).slice(2, 11)}`,
            date: typeof item.date === 'string' ? item.date : localDateKey(),
            title: typeof item.title === 'string' ? item.title : 'Günlük Girişi',
            content: typeof item.content === 'string' ? item.content : (item.notes || ''),
            mood: ['excellent', 'good', 'neutral', 'bad', 'terrible'].includes(item.mood) ? item.mood : undefined,
            tags: strArr(item.tags),
            isFavorite: typeof item.isFavorite === 'boolean' ? item.isFavorite : false,
            // Haftalık değerlendirme cevapları (varsa) korunur
            ...(item.weekly && typeof item.weekly === 'object'
              ? { weekly: { good: String(item.weekly.good ?? ''), avoid: String(item.weekly.avoid ?? ''), focus: String(item.weekly.focus ?? '') } }
              : {}),
            ...(FOCUS_KEPT_VALUES.includes(item.focusKept) ? { focusKept: item.focusKept } : {}),
            createdAt: num(item.createdAt) ?? Date.now(),
            updatedAt: num(item.updatedAt) ?? Date.now(),
          });
        }

        if (
          validatedTrades.length + validatedNotes.length + validatedJournals.length === 0 &&
          !importedSettings
        ) {
          toast.error('Yedek Dosyası Boş');
          return;
        }

        // Başarı / hata bildirimini App (handleImportTrades) verir; buluta yazım sürerken bekleme bildirimi görünür
        const loading = toast.loading('Yedek Yükleniyor');
        try {
          await onImportTrades(validatedTrades, validatedNotes, validatedJournals, importedSettings);
        } finally {
          toast.dismiss(loading);
        }
      } catch (err: any) {
        console.error('Import error:', err);
        toast.error('Dosya okunamadı. "Yedek İndir" ile aldığın dosyayı seç.');
      } finally {
        // Aynı dosya tekrar seçilebilsin
        input.value = '';
      }
    };

    reader.readAsText(file);
  };

  const executeWipe = async () => {
    if (confirmInput.toUpperCase() === 'SIFIRLA') {
      try {
        setIsWiping(true);
        const ok = await onClearAll();
        // Başarı / hata bildirimini App (handleClearAll) verir
        if (ok !== false) {
          setShowClearConfirm(false);
          setConfirmInput('');
        }
      } catch (e) {
        toast.error('Veriler Silinemedi, Tekrar Dene');
      } finally {
        setIsWiping(false);
      }
    } else {
      toast.error('Onaylamak İçin SIFIRLA Yaz');
    }
  };

  return (
    <div id="settings-backup-panel" className="flex flex-col divide-y divide-zinc-800">
      <section className="pb-7 flex flex-col gap-4">
        <div>
          <h3 className="heading-1">Yedek</h3>
          <p className="mt-1 text-sm text-zinc-400">İşlemler, notlar, haftalık değerlendirmeler, payout'lar ve ayarlar tek dosyada iner. Aynı dosyayı buradan geri yükleyebilirsin.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleExport} className="btn-primary"><Download size={16} /> Yedek İndir</button>
          <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-secondary"><Upload size={16} /> Yedekten Yükle</button>
          <input type="file" ref={fileInputRef} onChange={handleImport} accept=".json" className="hidden" />
          <span className="text-label text-zinc-500">Bu cihazda {formatBytes(usedBytes)}. Giriş yapınca bulutla eşitlenir.</span>
        </div>
      </section>

      <IntegrityPanel trades={trades} onEditTrade={onEditTrade} />

      <section className="pt-7 flex flex-col gap-4">
        <div>
          <h3 className="heading-1">Verileri Sıfırla</h3>
          <p className="mt-1 text-sm text-zinc-400">Bu cihazdaki ve buluttaki bütün işlemler, notlar, değerlendirmeler, payout'lar ve görseller kalıcı olarak silinir, tanımlamalar varsayılana döner. Geri alınamaz; önce yedek indir.</p>
        </div>
        {!showClearConfirm ? (
          <button type="button" onClick={() => setShowClearConfirm(true)} className="btn-danger flex-none self-start px-5">Verileri Sıfırla</button>
        ) : (
          <div className="flex flex-col gap-2">
            <label htmlFor="wipe-confirm" className="text-sm text-zinc-300">Onaylamak İçin <b>SIFIRLA</b> Yaz</label>
            <div className="flex gap-3">
              <input
                id="wipe-confirm"
                type="text"
                autoComplete="off"
                placeholder="SIFIRLA"
                value={confirmInput}
                disabled={isWiping}
                onChange={(e) => setConfirmInput(e.target.value)}
                className="field flex-1 min-w-0 sm:max-w-60 border-rose-400/40!"
              />
              <button type="button" disabled={isWiping} onClick={executeWipe} className="btn-danger h-11 flex-none px-5 disabled:opacity-50">{isWiping ? 'Siliniyor' : 'Sil'}</button>
              <button
                aria-label="Vazgeç"
                type="button"
                disabled={isWiping}
                onClick={cancelWipe}
                className="btn-icon w-11 h-11"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
});

/* ---------- Sistem bütünlüğü: mantık hataları + eksik kayıtlar (kurallar: lib/integrity) ---------- */

function IntegrityPanel({ trades, onEditTrade }: { trades: Trade[]; onEditTrade?: (t: Trade) => void }) {
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => {
    const list: { t: Trade; problem: string | null; missing: string[] }[] = [];
    trades.forEach((t) => {
      const problem = logicProblem(t);
      const missing = missingFields(t);
      if (problem || missing.length > 0 || t.quickEntry) list.push({ t, problem, missing });
    });
    // Önce mantık hataları, sonra en yeni eksikler
    return list.sort((a, b) => (a.problem ? 0 : 1) - (b.problem ? 0 : 1) || b.t.createdAt - a.t.createdAt);
  }, [trades]);

  const problemCount = rows.filter((r) => r.problem).length;
  const incompleteCount = rows.length - problemCount;
  const ok = rows.length === 0;
  // Varsayılan 4 satır; tümü açılınca liste kendi içinde kayar
  const visible = expanded ? rows : rows.slice(0, 4);

  if (ok) {
    return (
      <section className="py-7 flex items-center gap-3 text-sm text-zinc-300">
        <Check size={18} className="text-emerald-400 shrink-0" />
        {trades.length === 0 ? 'Henüz Kayıt Yok' : `${trades.length} İşlemin Tamamı Eksiksiz ve Tutarlı`}
      </section>
    );
  }
  return (
    <section className="py-7">
      <h3 className="heading-1">Kontrol Edilecek Kayıtlar</h3>
      <p className="mt-1 text-sm text-zinc-400">
        {[problemCount && `${problemCount} Kayıt Hatalı (İstatistiği Bozar)`, incompleteCount && `${incompleteCount} Kayıt Eksik`, 'Bütün Hesaplar Dahil'].filter(Boolean).join(', ')}
      </p>
      <ul className={`mt-4 divide-y divide-zinc-800 border-y border-zinc-800 ${expanded ? 'max-h-[45vh] overflow-y-auto custom-scrollbar' : ''}`}>
        {visible.map(({ t, problem, missing }) => (
          <li key={t.id} className="flex items-center gap-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-zinc-100">
                {t.asset || 'Bilinmiyor'} <span className="ml-2 font-normal text-label text-zinc-500">{nyWallDate(t.createdAt).toLocaleDateString('tr-TR')}, {ACCOUNT_KIND_LABELS[getTradeAccountKind(t)]}{t.quickEntry ? ', Hızlı Kayıt' : ''}</span>
              </p>
              <p className="text-label text-zinc-400">
                {problem && <span className="text-rose-300">{problem}{missing.length ? ', ' : ''}</span>}
                {missing.length > 0 && <>Eksik: {missing.join(', ')}</>}
              </p>
            </div>
            {onEditTrade && <button type="button" onClick={() => onEditTrade(t)} className="btn-secondary h-9 shrink-0">Tamamla</button>}
          </li>
        ))}
      </ul>
      {rows.length > 4 && (
        <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-3 text-sm text-zinc-400 hover:text-zinc-100 cursor-pointer">{expanded ? 'Daha Az Göster' : `Tümünü Göster (${rows.length})`}</button>
      )}
    </section>
  );
}

export default BackupRescue;
