import type { ScheduleBlock, SimSpeed } from './types.ts';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;

export class FixedTimestepDriver {
  private accumulator = 0;

  step(realDeltaSeconds: number, paused: boolean, speed: SimSpeed, onTick: () => void): number {
    if (paused) return 0;
    const clamped = Math.min(Math.max(realDeltaSeconds, 0), MAX_FRAME_DT);
    this.accumulator += clamped * speed;

    let steps = 0;
    const maxSteps = 6 * speed;
    while (this.accumulator >= FIXED_DT && steps < maxSteps) {
      onTick();
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === maxSteps) {
      this.accumulator = 0;
    }

    return this.accumulator / FIXED_DT;
  }

  reset(): void {
    this.accumulator = 0;
  }
}

export function getScheduleBlockForHour(clockHour: number, isNightWatch: boolean): ScheduleBlock {
  const h = ((clockHour % 24) + 24) % 24;
  if (isNightWatch) {
    if (h >= 19.5 || h < 6.0) return 'night_patrol';
    if (h >= 6.0 && h < 7.0) return 'dawn_wake';
    if (h >= 7.0 && h < 13.0) return 'watch_sleep';
    if (h >= 13.0 && h < 15.0) return 'midday_social';
    if (h >= 15.0 && h < 17.5) return 'afternoon_shift';
    return 'dusk_ritual';
  }
  if (h >= 6.0 && h < 8.0) return 'dawn_wake';
  if (h >= 8.0 && h < 12.0) return 'morning_shift';
  if (h >= 12.0 && h < 14.0) return 'midday_social';
  if (h >= 14.0 && h < 17.5) return 'afternoon_shift';
  if (h >= 17.5 && h < 19.5) return 'dusk_ritual';
  return 'night_shelter';
}

export function formatClockHour(clockHour: number): string {
  const normalized = ((clockHour % 24) + 24) % 24;
  const hours = Math.floor(normalized);
  const mins = Math.floor((normalized - hours) * 60);
  const hh = String(hours).padStart(2, '0');
  const mm = String(Math.floor(mins / 5) * 5).padStart(2, '0');
  return `${hh}:${mm}`;
}
