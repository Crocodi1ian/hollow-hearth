import type { PerformanceMode } from '../core/types.ts';
import type { GovernorTelemetry, QualityBudget } from '../platform/types.ts';
import { clamp } from './heightSampler.ts';

/**
 * Authoritative Rev 5.0 8-Rung Continuous Quality Ladder (`0` lightest .. `7` richest).
 * Zero device-name or CPU-core guessing — steered dynamically by `AdaptivePerfGovernor`.
 */
export const QUALITY_LADDER: readonly QualityBudget[] = Object.freeze([
  Object.freeze({
    rung: 0,
    dprCap: 0.75,
    bloomMode: 'off',
    msaaSamples: 0,
    shadowMapSize: 512,
    foliageDensity: 0.35,
    particleBudget: 0.3,
    pointLightBudget: 2,
    simMaxSubsteps: 3,
  }),
  Object.freeze({
    rung: 1,
    dprCap: 0.9,
    bloomMode: 'off',
    msaaSamples: 0,
    shadowMapSize: 512,
    foliageDensity: 0.5,
    particleBudget: 0.45,
    pointLightBudget: 3,
    simMaxSubsteps: 3,
  }),
  Object.freeze({
    rung: 2,
    dprCap: 1.0,
    bloomMode: 'half',
    msaaSamples: 0,
    shadowMapSize: 1024,
    foliageDensity: 0.65,
    particleBudget: 0.6,
    pointLightBudget: 4,
    simMaxSubsteps: 4,
  }),
  Object.freeze({
    rung: 3,
    dprCap: 1.15,
    bloomMode: 'half',
    msaaSamples: 0,
    shadowMapSize: 1024,
    foliageDensity: 0.75,
    particleBudget: 0.75,
    pointLightBudget: 4,
    simMaxSubsteps: 4,
  }),
  Object.freeze({
    rung: 4,
    dprCap: 1.35,
    bloomMode: 'half',
    msaaSamples: 0,
    shadowMapSize: 1024,
    foliageDensity: 0.85,
    particleBudget: 0.85,
    pointLightBudget: 5,
    simMaxSubsteps: 5,
  }),
  Object.freeze({
    rung: 5,
    dprCap: 1.5,
    bloomMode: 'full',
    msaaSamples: 0,
    shadowMapSize: 2048,
    foliageDensity: 0.95,
    particleBudget: 0.95,
    pointLightBudget: 6,
    simMaxSubsteps: 5,
  }),
  Object.freeze({
    rung: 6,
    dprCap: 1.75,
    bloomMode: 'full',
    msaaSamples: 4,
    shadowMapSize: 2048,
    foliageDensity: 1.0,
    particleBudget: 1.0,
    pointLightBudget: 6,
    simMaxSubsteps: 5,
  }),
  Object.freeze({
    rung: 7,
    dprCap: 2.0,
    bloomMode: 'full',
    msaaSamples: 4,
    shadowMapSize: 2048,
    foliageDensity: 1.0,
    particleBudget: 1.0,
    pointLightBudget: 6,
    simMaxSubsteps: 5,
  }),
]);

// Performance mode caps rung 4's dprCap to <= 1.25 for cool high-refresh thermals
const PERF_MODE_RUNG_4_BUDGET: QualityBudget = Object.freeze({
  ...QUALITY_LADDER[4],
  dprCap: 1.25,
});

export const NEUTRAL_START_RUNG = 5;
export const DEFAULT_WINDOW_FRAMES = 45;
export const REFRESH_SAMPLE_WINDOW = 90;
export const DEFAULT_WARMUP_MS = 1500;
export const INTERRUPT_SETTLE_MS = 900;
export const DOWNGRADE_COOLDOWN_MS = 1200;
export const BASE_UPGRADE_COOLDOWN_MS = 4000;
export const MAX_THERMAL_BACKOFF_MS = 30_000;
export const THERMAL_OSCILLATION_WINDOW_MS = 15_000;
export const QUALITY_MODE_DOWNSTEP_MS = 24.0;
export const QUALITY_MODE_UPSTEP_MS = 14.5;

export interface AdaptivePerfGovernorOptions {
  readonly initialMode?: PerformanceMode;
  readonly initialRung?: number;
  readonly rawDpr?: number;
  readonly warmupMs?: number;
  readonly windowFrames?: number;
}

/**
 * Returns the selective Kawase bloom mipmap blur levels for a given `QualityBudget`.
 */
export function getBloomMipLevels(budget: QualityBudget): number {
  if (budget.bloomMode === 'off') return 0;
  if (budget.bloomMode === 'full') return 5;
  return budget.rung >= 4 ? 4 : 3;
}

function getModeRungBounds(mode: PerformanceMode): readonly [number, number] {
  if (mode === 'performance') return [0, 4];
  if (mode === 'quality') return [4, 7];
  return [0, 7];
}

function getDefaultRungForMode(mode: PerformanceMode): number {
  if (mode === 'performance') return 3;
  if (mode === 'quality') return 6;
  return NEUTRAL_START_RUNG;
}

/**
 * Zero-allocation percentile estimator using in-place insertion sort over a pre-allocated scratch buffer.
 */
function computePercentile(
  ring: Float64Array,
  count: number,
  scratch: Float64Array,
  percentile: number,
): number {
  if (count <= 0) return 0;
  for (let i = 0; i < count; i++) {
    const val = ring[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > val) {
      scratch[j + 1] = scratch[j];
      j--;
    }
    scratch[j + 1] = val;
  }
  const idx = clamp(Math.floor((count - 1) * percentile), 0, count - 1);
  return scratch[idx];
}

function detectRefreshHzFromP10(p10Ms: number): 60 | 90 | 120 | 144 {
  if (p10Ms <= 7.4) return 144;
  if (p10Ms <= 9.2) return 120;
  if (p10Ms <= 12.2) return 90;
  return 60;
}

/**
 * Closed-Loop Dynamic Frame-Pacing Performance Governor (`AdaptivePerfGovernor`).
 *
 * - 8-rung continuous `QualityBudget` ladder (`dprCap`, `shadowMapSize`, `bloomMode`, `msaaSamples`,
 *   `foliageDensity`, `particleBudget`, `pointLightBudget`, `simMaxSubsteps`)
 * - Automatic 60 / 90 / 120 / 144 Hz display cadence detection via `p10` inter-frame spacing
 *   (unlocking silky 120 Hz on flagship Pixel 11 Pro LTPO OLED!)
 * - Dual-signal `p75` frame pacing (`max(p75WallMs, p75JsMs * 1.35)`)
 * - Asymmetric hysteresis (2 slow windows -> fast downstep; 4 fast windows + cooldown -> steady upstep)
 * - Thermal anti-thrash exponential backoff (`4s -> 8s -> 16s -> 30s`)
 * - Smart 120 Hz fallback policy: locks smoothly to steady 60 FPS with bloom intact under sustained thermal load
 * - Clean `PerformanceMode = 'auto' | 'performance' | 'quality'` override
 */
export class AdaptivePerfGovernor {
  private readonly windowFrames: number;
  private readonly warmupMs: number;

  private readonly refreshRing: Float64Array;
  private readonly refreshSortScratch: Float64Array;
  private refreshCount = 0;
  private refreshHead = 0;

  private readonly wallRing: Float64Array;
  private readonly jsRing: Float64Array;
  private readonly windowSortScratch: Float64Array;
  private windowCount = 0;
  private windowHead = 0;
  private framesSinceEval = 0;

  private mode: PerformanceMode;
  private rung: number;
  private rawDpr: number;
  private reportedEffectiveDpr: number | null = null;

  private detectedRefreshHz: 60 | 90 | 120 | 144 = 60;
  private highRefreshActive = true;
  private p75WallMs = 16.67;
  private p75JsMs = 2.0;

  private elapsedMs = 0;
  private lastNowMs: number | null = null;
  private interruptUntilMs = 0;
  private lastStepMs = -Infinity;
  private lastUpgradeMs = -Infinity;
  private lastDowngradeMs = -Infinity;
  private upgradeCooldownMs = BASE_UPGRADE_COOLDOWN_MS;
  private thermalBackoffMs = 0;
  private slowStreak = 0;
  private fastStreak = 0;

  constructor(options?: AdaptivePerfGovernorOptions) {
    this.mode = options?.initialMode ?? 'auto';
    const [minRung, maxRung] = getModeRungBounds(this.mode);
    const startRung = options?.initialRung ?? getDefaultRungForMode(this.mode);
    this.rung = clamp(Math.round(startRung), minRung, maxRung);
    this.rawDpr = Math.max(0.5, Number.isFinite(options?.rawDpr) ? options!.rawDpr! : 1);
    this.warmupMs = Math.max(0, options?.warmupMs ?? DEFAULT_WARMUP_MS);
    this.windowFrames = Math.max(8, Math.round(options?.windowFrames ?? DEFAULT_WINDOW_FRAMES));

    this.refreshRing = new Float64Array(REFRESH_SAMPLE_WINDOW);
    this.refreshSortScratch = new Float64Array(REFRESH_SAMPLE_WINDOW);
    this.wallRing = new Float64Array(this.windowFrames);
    this.jsRing = new Float64Array(this.windowFrames);
    this.windowSortScratch = new Float64Array(this.windowFrames);
  }

  public getMode(): PerformanceMode {
    return this.mode;
  }

  public setMode(mode: PerformanceMode): QualityBudget {
    if (this.mode === mode) {
      return this.getBudget();
    }
    this.mode = mode;
    const [minRung, maxRung] = getModeRungBounds(mode);
    if (mode === 'performance') {
      this.rung = clamp(Math.min(this.rung, 3), minRung, maxRung);
      this.highRefreshActive = true;
    } else if (mode === 'quality') {
      this.rung = clamp(Math.max(this.rung, 6), minRung, maxRung);
      this.highRefreshActive = false;
    } else {
      this.rung = clamp(this.rung, minRung, maxRung);
      this.highRefreshActive = true;
    }
    this.slowStreak = 0;
    this.fastStreak = 0;
    this.framesSinceEval = 0;
    this.windowCount = 0;
    this.windowHead = 0;
    this.lastStepMs = this.elapsedMs;
    return this.getBudget();
  }

  public setRawDpr(rawDpr: number): void {
    if (Number.isFinite(rawDpr) && rawDpr > 0) {
      this.rawDpr = rawDpr;
      this.reportedEffectiveDpr = null;
    }
  }

  public setEffectiveDpr(effectiveDpr: number): void {
    if (Number.isFinite(effectiveDpr) && effectiveDpr > 0) {
      this.reportedEffectiveDpr = effectiveDpr;
    }
  }

  public getBudget(): QualityBudget {
    if (this.mode === 'performance' && this.rung === 4) {
      return PERF_MODE_RUNG_4_BUDGET;
    }
    return QUALITY_LADDER[this.rung];
  }

  public getTargetFps(): number {
    if (this.mode === 'quality') return 60;
    if (this.mode === 'performance') return this.detectedRefreshHz;
    // Auto mode: unlock smooth 90/120/144Hz while highRefreshActive, else steady 60Hz
    return this.highRefreshActive ? this.detectedRefreshHz : 60;
  }

  public getTargetFrameMs(): number {
    return 1000 / this.getTargetFps();
  }

  /**
   * Suppresses transient resize, foldable posture change, cavern dive, or background tab stalls
   * so they never trigger false quality downgrades.
   */
  public interrupt(nowMs?: number): void {
    this.advanceClock(0, nowMs);
    this.slowStreak = 0;
    this.fastStreak = 0;
    this.windowCount = 0;
    this.windowHead = 0;
    this.framesSinceEval = 0;
    this.interruptUntilMs = Math.max(this.interruptUntilMs, this.elapsedMs + INTERRUPT_SETTLE_MS);
  }

  private advanceClock(clampedWallMs: number, nowMs?: number): void {
    if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
      if (this.lastNowMs !== null && nowMs >= this.lastNowMs) {
        this.elapsedMs += Math.min(250, nowMs - this.lastNowMs);
      } else if (this.lastNowMs === null) {
        this.elapsedMs += clampedWallMs;
      }
      this.lastNowMs = nowMs;
    } else {
      this.elapsedMs += clampedWallMs;
    }
  }

  /**
   * Feeds one rendered frame's wall delta (`wallMs`) and JS render work (`jsRenderMs`).
   * Returns a new `QualityBudget` ONLY when the rung or effective budget changes; otherwise `null`.
   */
  public recordFrame(wallMs: number, jsRenderMs: number, nowMs?: number): QualityBudget | null {
    if (!Number.isFinite(wallMs) || wallMs <= 0) {
      return null;
    }

    // Tab background / debugger pause (>250ms) -> treat as transient interrupt
    if (wallMs > 250) {
      this.interrupt(nowMs);
      return null;
    }

    const clampedWall = clamp(wallMs, 2.0, 200.0);
    const clampedJs = clamp(Number.isFinite(jsRenderMs) && jsRenderMs >= 0 ? jsRenderMs : 0, 0, 200.0);
    this.advanceClock(clampedWall, nowMs);

    // 1. Continuous display refresh-rate cadence detection via p10 inter-frame spacing
    this.refreshRing[this.refreshHead] = clampedWall;
    this.refreshHead = (this.refreshHead + 1) % REFRESH_SAMPLE_WINDOW;
    if (this.refreshCount < REFRESH_SAMPLE_WINDOW) {
      this.refreshCount++;
    }
    if (this.refreshCount >= 12) {
      const p10 = computePercentile(
        this.refreshRing,
        this.refreshCount,
        this.refreshSortScratch,
        0.1,
      );
      this.detectedRefreshHz = detectRefreshHzFromP10(p10);
    }

    // 2. Skip rung stepping during startup warm-up or post-interrupt settle window
    if (this.elapsedMs < this.warmupMs || this.elapsedMs < this.interruptUntilMs) {
      return null;
    }

    // 3. Push dual-signal frame times into sliding p75 window
    this.wallRing[this.windowHead] = clampedWall;
    this.jsRing[this.windowHead] = clampedJs;
    this.windowHead = (this.windowHead + 1) % this.windowFrames;
    if (this.windowCount < this.windowFrames) {
      this.windowCount++;
    }
    this.framesSinceEval++;

    if (this.windowCount < this.windowFrames || this.framesSinceEval < this.windowFrames) {
      return null;
    }
    this.framesSinceEval = 0;

    // 4. Dual-signal p75 evaluation (catches BOTH GPU fill-rate & CPU spikes, while handling vsync cleanly!)
    this.p75WallMs = computePercentile(this.wallRing, this.windowCount, this.windowSortScratch, 0.75);
    this.p75JsMs = computePercentile(this.jsRing, this.windowCount, this.windowSortScratch, 0.75);
    const jsScaledMs = this.p75JsMs * 1.35;
    const effectiveMs = Math.max(this.p75WallMs, jsScaledMs);

    const targetMs = this.getTargetFrameMs();
    const downThreshold =
      this.mode === 'quality' ? QUALITY_MODE_DOWNSTEP_MS : targetMs * 1.18;
    const upThreshold =
      this.mode === 'quality' ? QUALITY_MODE_UPSTEP_MS : targetMs * 0.72;
    const [minRung, maxRung] = getModeRungBounds(this.mode);

    // On vsynced 60/90/120/144Hz displays, wallMs rests at ~1.0 * targetMs even at full GPU headroom;
    // detect sustained headroom whenever vsync cadence is met cleanly AND JS work stays below upThreshold!
    const hasVsyncHeadroom = this.p75WallMs <= targetMs * 1.06 && jsScaledMs < upThreshold;
    const underBudget = effectiveMs < upThreshold || hasVsyncHeadroom;

    // 5. Fast downgrade on sustained over-budget frames (2 consecutive windows)
    if (effectiveMs > downThreshold) {
      this.slowStreak++;
      this.fastStreak = 0;

      if (this.slowStreak >= 2 && this.elapsedMs - this.lastStepMs >= DOWNGRADE_COOLDOWN_MS) {
        this.slowStreak = 0;
        this.lastStepMs = this.elapsedMs;
        this.lastDowngradeMs = this.elapsedMs;

        // Thermal oscillation backoff: upgrade followed by downgrade within 15s doubles cooldown
        if (
          this.lastUpgradeMs >= 0 &&
          this.elapsedMs - this.lastUpgradeMs <= THERMAL_OSCILLATION_WINDOW_MS
        ) {
          this.upgradeCooldownMs = Math.min(
            MAX_THERMAL_BACKOFF_MS,
            this.upgradeCooldownMs * 2,
          );
          this.thermalBackoffMs = this.upgradeCooldownMs;
        }

        // Smart 120Hz OLED target policy:
        // In 'auto' mode on >=90Hz display, if thermal load pushes p75 > 10.5ms at rung <= 4,
        // lock cleanly to steady 60 FPS target instead of stripping bloom down to rung 0..1!
        const highHzThermalLimit = this.detectedRefreshHz >= 120 ? 10.5 : 13.0;
        if (
          this.mode === 'auto' &&
          this.highRefreshActive &&
          this.detectedRefreshHz >= 90 &&
          this.rung <= 4 &&
          effectiveMs > highHzThermalLimit
        ) {
          this.highRefreshActive = false;
          return null;
        }

        if (this.rung > minRung) {
          this.rung--;
          return this.getBudget();
        }
      }
      return null;
    }

    // 6. Cautious upgrade on sustained headroom (4 consecutive windows + thermal cooldown)
    if (underBudget) {
      this.fastStreak++;
      this.slowStreak = 0;

      if (this.fastStreak >= 4 && this.elapsedMs - this.lastStepMs >= this.upgradeCooldownMs) {
        this.fastStreak = 0;
        if (this.rung < maxRung) {
          this.rung++;
          this.lastStepMs = this.elapsedMs;
          this.lastUpgradeMs = this.elapsedMs;
          return this.getBudget();
        }
        // Re-unlock high-refresh 120Hz once sustained headroom returns at top rungs
        const highHzTarget = 1000 / this.detectedRefreshHz;
        if (
          this.mode === 'auto' &&
          !this.highRefreshActive &&
          this.detectedRefreshHz >= 90 &&
          this.p75WallMs <= highHzTarget * 1.06 &&
          jsScaledMs < highHzTarget * 0.72
        ) {
          this.highRefreshActive = true;
          this.lastStepMs = this.elapsedMs;
        }
      }
      return null;
    }

    // 7. Comfortably inside hysteresis deadband -> reset streaks & gently relax old thermal backoff
    this.slowStreak = 0;
    this.fastStreak = 0;
    if (
      this.thermalBackoffMs > 0 &&
      this.lastDowngradeMs >= 0 &&
      this.elapsedMs - this.lastDowngradeMs > 30_000
    ) {
      this.upgradeCooldownMs = Math.max(
        BASE_UPGRADE_COOLDOWN_MS,
        Math.round(this.upgradeCooldownMs * 0.5),
      );
      this.thermalBackoffMs =
        this.upgradeCooldownMs > BASE_UPGRADE_COOLDOWN_MS ? this.upgradeCooldownMs : 0;
      this.lastDowngradeMs = this.elapsedMs;
    }
    return null;
  }

  public getTelemetry(): GovernorTelemetry {
    const budget = this.getBudget();
    const effectiveDpr =
      this.reportedEffectiveDpr !== null
        ? this.reportedEffectiveDpr
        : Math.min(this.rawDpr, budget.dprCap);
    return {
      mode: this.mode,
      rung: budget.rung,
      detectedRefreshHz: this.detectedRefreshHz,
      targetFrameMs: Number(this.getTargetFrameMs().toFixed(2)),
      p75WallMs: Number(this.p75WallMs.toFixed(2)),
      p75JsMs: Number(this.p75JsMs.toFixed(2)),
      effectiveDpr: Number(effectiveDpr.toFixed(2)),
      thermalBackoffMs: Math.round(this.thermalBackoffMs),
    };
  }
}
