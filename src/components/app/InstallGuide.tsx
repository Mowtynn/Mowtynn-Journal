import { Dialog, DialogHead } from '../ui/Dialog';

const STEPS = ["Safari'de alttaki Paylaş düğmesine dokun.", "Listeyi kaydırıp Ana Ekrana Ekle'yi seç.", "Sağ üstteki Ekle'ye dokun."];

/** iPhone'da uygulama olarak yükleme: tarayıcı tek dokunuşla yüklemeye izin vermediği için üç adımlık kısa anlatım */
export function InstallGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Ana Ekrana Ekle" width="sm:max-w-sm">
      <DialogHead title="Ana Ekrana Ekle" onClose={onClose} />
      <div className="dlg-body">
        <p className="text-sm text-zinc-400">Uygulama gibi, tam ekran açılır.</p>
        <ol className="mt-5 space-y-4 text-sm text-zinc-200">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3.5"><span className="w-3 shrink-0 text-zinc-500 tabular-nums">{i + 1}</span>{s}</li>
          ))}
        </ol>
        <button type="button" onClick={onClose} className="btn-primary w-full mt-7">Tamam</button>
      </div>
    </Dialog>
  );
}
