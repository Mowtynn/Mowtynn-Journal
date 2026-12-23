import { roundR } from './tradeModel';

/** Sonuç cetveli: −1R ile +6R arası. Bunun dışındaki sonuç alana yazılır; cetvelde uçta durur */
export const R_LO = -1;
export const R_HI = 6;
/** Tam sayıya bu kadar yaklaşınca oraya oturur: en sık sonuçlar (−1, 0, 2, 3) kolay tutulsun */
const MAGNET = 0.08;

/** R → cetvelde yer (0–1), uçlarda durur */
export const rToPos = (r: number): number => (Math.min(R_HI, Math.max(R_LO, r)) - R_LO) / (R_HI - R_LO);

/** Cetvelde yer (0–1) → R (tek ondalık) */
export function posToR(pos: number): number {
  const v = R_LO + Math.min(1, Math.max(0, pos)) * (R_HI - R_LO);
  const near = Math.round(v);
  return roundR(Math.abs(v - near) <= MAGNET ? near : v);
}

/** Klavye: ok ±0,1 · PageUp / PageDown ±1 · Home −1R · End +6R. Başka tuş: null */
export function keyToR(key: string, cur: number | null): number | null {
  const base = cur ?? 0;
  const clamp = (v: number) => roundR(Math.min(R_HI, Math.max(R_LO, v)));
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(base + 0.1);
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(base - 0.1);
    case 'PageUp':
      return clamp(base + 1);
    case 'PageDown':
      return clamp(base - 1);
    case 'Home':
      return R_LO;
    case 'End':
      return R_HI;
    default:
      return null;
  }
}
