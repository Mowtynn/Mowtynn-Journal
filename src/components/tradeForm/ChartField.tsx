import React, { useEffect, useState } from 'react';
import { ClipboardPaste, Link2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { chartCrossOrigin, isHttpLink, normalizeChartLink, resolveChartImage } from '../../lib/chartLink';
import { isImageRef } from '../../lib/imageStore';
import type { SetState } from './shared';

/** Grafik linki: yapıştırınca doğru grafik olduğu alanın içindeki küçük resimden görülür (alanın boyu değişmez) */
export const ChartField = React.memo(function ChartField({ value, onChange, label }: { value: string | null; onChange: SetState<string | null>; label: string }) {
  const link = (value || '').trim();
  // Eski kayıtlardaki gömülü / kayıtlı görsel: ham veri yerine açıklama; link yapıştırınca yerini alır
  const embedded = link.startsWith('data:image') || isImageRef(link);
  const valid = isHttpLink(link) || embedded;
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!valid) return;
    let alive = true;
    const t = window.setTimeout(() => {
      resolveChartImage(link).then((u) => alive && setSrc(u || null)).catch(() => {});
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [link, valid]);

  const commit = (raw: string) => onChange(normalizeChartLink(raw) || null);
  // Telefonda uzun basıp yapıştırmak yerine tek dokunuş (bilgisayarda formun her yerinde Ctrl+V zaten çalışır)
  const [canRead] = useState(() => typeof navigator !== 'undefined' && !!navigator.clipboard?.readText && !!window.matchMedia?.('(pointer: coarse)').matches);
  const pasteFromClipboard = async () => {
    try {
      const text = normalizeChartLink((await navigator.clipboard.readText()).trim());
      if (isHttpLink(text)) onChange(text);
      else toast.error('Panoda Grafik Linki Yok');
    } catch {
      toast.error('Panoya erişilemedi. Alana uzun basıp yapıştır.');
    }
  };
  return (
    <div>
      <div className={`field flex items-center gap-2 pr-1.5 focus-within:border-blue-400/60! ${link && !valid ? 'border-amber-400/60!' : ''}`}>
        <Link2 size={16} className="text-zinc-500 shrink-0" aria-hidden />
        <input
          type="url"
          inputMode="url"
          aria-label={label}
          aria-invalid={!!link && !valid}
          value={embedded ? '' : value || ''}
          onChange={(e) => onChange(e.target.value || null)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (!text) return;
            e.preventDefault();
            commit(text);
          }}
          onBlur={(e) => {
            if (embedded && !e.target.value.trim()) return; // boş kutudan çıkmak kayıtlı görseli silmez
            commit(e.target.value);
          }}
          placeholder={embedded ? 'Kayıtlı Görsel Var' : canRead ? 'TradingView Linki' : 'TradingView Linki, İsteğe Bağlı'}
          className="min-h-0! w-0 flex-1 bg-transparent p-0 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
        />
        {src && (
          <a href={embedded ? undefined : link} target="_blank" rel="noopener noreferrer" aria-label="Grafiği Yeni Sekmede Aç" className="shrink-0">
            <img src={src} alt="" referrerPolicy="no-referrer" crossOrigin={chartCrossOrigin(src)} onError={() => setSrc(null)} className="peek-img-in w-12 h-8 rounded-md object-cover border border-zinc-700" />
          </a>
        )}
        {!link && canRead && (
          <button type="button" onClick={() => void pasteFromClipboard()} className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 text-label font-medium text-zinc-200 shrink-0"><ClipboardPaste size={14} /> Yapıştır</button>
        )}
        {link && (
          <button type="button" onClick={() => onChange(null)} aria-label="Grafik Linkini Sil" className="btn-icon w-8 h-8 rounded-lg"><X size={15} /></button>
        )}
      </div>
      {link && !valid && <p className="mt-1.5 text-label text-amber-300">Geçerli Bir Bağlantı Değil, https:// ile Başlamalı</p>}
    </div>
  );
});
