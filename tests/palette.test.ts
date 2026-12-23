import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/config.ts';
import { computeTimeMood, hexToRgb, lerpHex, rgba } from '../src/render/palette.ts';

describe('palette color interpolation and rgba safety', () => {
  it('returns valid #rrggbb hex from lerpHex when opaque and never produces NaN via rgba', () => {
    const mid = lerpHex('#1e1938', '#2a1638', 0.5);
    expect(mid).toMatch(/^#[0-9a-f]{6}$/);

    const css = rgba(mid, 0.06);
    expect(css).not.toContain('NaN');
    expect(css).toMatch(/^rgba\(\d+, \d+, \d+, 0\.060\)$/);
  });

  it('parses both hex and rgb() strings safely in hexToRgb', () => {
    expect(hexToRgb('#ff7b2e')).toEqual({ r: 255, g: 123, b: 46 });
    expect(hexToRgb('rgb(30, 25, 56)')).toEqual({ r: 30, g: 25, b: 56 });
    expect(hexToRgb('rgba(120, 40, 200, 0.5)')).toEqual({ r: 120, g: 40, b: 200 });
  });

  it('produces valid non-NaN veil RGBA across Day, Dusk, Night, and Dawn moods', () => {
    const state = createInitialState(42);
    const dayMood = computeTimeMood(state);
    expect(rgba(dayMood.veilColor, dayMood.darknessAlpha)).not.toContain('NaN');
    expect(dayMood.darknessAlpha).toBeLessThan(0.15);

    state.dayTimeLeft = 6;
    const duskMood = computeTimeMood(state);
    expect(rgba(duskMood.veilColor, duskMood.darknessAlpha)).not.toContain('NaN');

    state.phase = 'night';
    const nightMood = computeTimeMood(state);
    expect(rgba(nightMood.veilColor, nightMood.darknessAlpha)).not.toContain('NaN');
    expect(nightMood.darknessAlpha).toBeGreaterThan(0.6);

    state.phase = 'dawn_summary';
    const dawnMood = computeTimeMood(state);
    expect(rgba(dawnMood.veilColor, dawnMood.darknessAlpha)).not.toContain('NaN');
  });
});
