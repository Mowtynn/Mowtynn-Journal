import { useStatsStart } from '../../lib/allTradesContext';
import { statsStartFrom } from '../../lib/statsStart';

/** Biriken sayının yanında istatistiklerin başlangıcı: "10 Aralık'tan Beri". Dokununca tarihin seçildiği Filtrele penceresi açılır */
export function SinceNote() {
  const { day, edit } = useStatsStart();
  if (!day) return null;
  return (
    <button type="button" onClick={edit} className="text-label font-normal text-zinc-500 hover:text-zinc-300 cursor-pointer whitespace-nowrap">
      {statsStartFrom(day)} Beri
    </button>
  );
}
