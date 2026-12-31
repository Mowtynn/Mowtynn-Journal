import type { Trade } from '../../types';
import { cleanR, statusOfR } from '../tradeModel';
import { weekClose } from './history';
import type { Candle } from './levels';
import { endOf, farEnough, unsure, walk } from './model';
import { M5 } from './series';
import { barsOf, marketRecord } from './stored';

/**
 * Gövde stopu ile fitil stopu: aynı giriş, aynı hedef, aynı fiyat yolu; yalnızca stop, 5M Tynn'in kırdığı grubun gövde sınırında ya da fitil
 * ucunda. İki stop da yerinde kalır (set and forget), pozisyon büyüklüğü her birinin kendi uzaklığına göredir: R kendi riskiyle ölçülür. Gövdeyle
 * kırılım girişin şartıdır, stopa değmek için kapanış beklenmez. Saf fonksiyonlar.
 */
export interface TynnEdge { body: number; wick: number }

export interface StopCase {
  bars: readonly Candle[];
  /** Giriş mumunun sırası */
  entered: number;
  entry: number;
  short: boolean;
  edge: TynnEdge;
  goal: number;
  /** İzlemenin sonu: haftanın kapanışı */
  until: number;
}

export interface StopSide {
  wins: number;
  avgWin: number | null;
  /** İşlem başı R */
  perTrade: number;
  /** Giriş sırasıyla en derin düşüş (artı sayı) */
  drawdown: number;
}
export interface StopTest {
  /** Ortak performans örneklemi: iki stopla da en az 2R veren, iki sonucu da belli olan işlemler */
  n: number;
  body: StopSide | null;
  wick: StopSide | null;
  /** Yalnızca fitil stopuyla 2R altına düşenler: örnekleme girmez, kayıp sayılmaz */
  narrow: number;
  /** Ayrı örneklem: önce gövde stopu değen, daha uzakta fitili olan ve sonrası belli işlemler; bunlardan fitile değmeden hedefe gidenler */
  cut: number;
  saved: number;
  /** Hedefi ve stopu aynı mumda görülen ya da mumu yetmeyenler */
  unsure: number;
}

const side = (rs: readonly number[]): StopSide | null => {
  if (!rs.length) return null;
  const won = rs.filter((r) => statusOfR(r) === 'WIN');
  let [sum, peak, drawdown] = [0, 0, 0];
  for (const r of rs) { sum += r; peak = Math.max(peak, sum); drawdown = Math.max(drawdown, peak - sum); }
  return { wins: won.length, avgWin: won.length ? cleanR(won.reduce((s, r) => s + r, 0) / won.length) : null, perTrade: cleanR(sum / rs.length), drawdown: cleanR(drawdown) };
};

/** `cases` giriş sırasıyla */
export function stopTest(cases: readonly StopCase[]): StopTest {
  const out: StopTest = { n: 0, body: null, wick: null, narrow: 0, cut: 0, saved: 0, unsure: 0 };
  const [bodies, wicks]: [number[], number[]] = [[], []];
  for (const { bars, entered, entry, short, edge, goal, until } of cases) {
    const sign = short ? -1 : 1;
    const play = (stop: number) => {
      const target = ((goal - entry) * sign) / ((entry - stop) * sign);
      const path = walk({ bars, entered, entry, stop, short, until }, target);
      return { target, end: !path || unsure(path, target) ? null : endOf(path, target) };
    };
    const [risk, wide] = [(entry - edge.body) * sign, (entry - edge.wick) * sign];
    if (!(risk > 0) || !(wide >= risk) || (goal - entry) * sign <= 0) continue;
    const [body, wick] = [play(edge.body), play(edge.wick)];
    if (body.end === null || wick.end === null) { out.unsure++; continue; }
    if (body.end === -1 && wide > risk) {
      out.cut++;
      if (wick.end === wick.target) out.saved++;
    }
    if (!farEnough(body.target)) continue;
    if (!farEnough(wick.target)) { out.narrow++; continue; }
    out.n++;
    bodies.push(body.end);
    wicks.push(wick.end);
  }
  return { ...out, body: side(bodies), wick: side(wicks) };
}

/**
 * İşlemlerin Tynn referansı. Kırılan grubun hangi mumlar olduğu ne platformda ne fiyatta yazar: akümülasyonu ve swing'i sen seçersin.
 * Rastgele bir mum ya da sonradan oluşan bir dip onun yerine konmaz; referans yazılmamış işlem kıyasa girmez
 */
export function stopCases(trades: readonly Trade[]): StopCase[] {
  return trades.flatMap((t): StopCase[] => {
    const m = marketRecord(t);
    const goal = t.fill?.first?.target ?? t.fill?.target;
    if (!m?.tynn || !goal) return [];
    const bars = barsOf(m);
    const entered = bars.findIndex((b) => b.t <= m.at && m.at < b.t + M5);
    return entered < 0 ? [] : [{ bars, entered, entry: m.entry, short: t.type === 'SHORT', edge: m.tynn, goal, until: weekClose(m.at) }];
  });
}
