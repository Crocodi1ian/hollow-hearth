import type { ContentRegistries } from '../../content/registry.ts';
import type { SimulationEventBus } from '../../core/events.ts';
import type { CommandResult, WeatherId } from '../../core/types.ts';
import {
  CAVERN_BIOME_INDEX_TO_ID,
  MOVE_COST_IMPASSABLE,
  TerrainId,
} from '../../world/types.ts';
import type { SimState, WeatherState } from '../types.ts';
import { igniteBrushfire } from './chemistrySystem.ts';

const TRANSITION_DURATION_SECONDS = 20;
const LUNAR_TIDE_PERIOD_HOURS = 12.42;
const MAX_TIDE_AMPLITUDE_METERS = 0.35;
const ALTITUDE_LAPSE_C_PER_M = 0.55;
const MAX_FLORA_BLOOMS = 64;
const FLORA_BLOOM_TTL_TICKS = 14400; // 4 minutes at 60 Hz
const MAX_CAVERN_GLOWCAP_CLUSTERS = 18;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Deterministic Day-1 crisp Golden Autumn initial atmospheric state.
 */
export function createInitialWeatherState(): WeatherState {
  const windAngle = 0.65;
  const windSpeed = 0.22;
  return {
    current: 'golden_autumn',
    target: 'golden_autumn',
    transitionProgress: 1.0,
    pressureHpa: 1022,
    pressureTrend: 0,
    humidity: 0.34,
    temperatureC: 15.0,
    windAngle,
    windSpeed,
    windX: Math.cos(windAngle) * windSpeed,
    windZ: Math.sin(windAngle) * windSpeed,
    rainIntensity: 0,
    frostIntensity: 0,
    cloudCover: 0.15,
    tideHeight: 0,
    lightningFlash: 0,
    lightningCooldown: 6.5,
    forecastNext: 'golden_autumn',
    forecastHoursAway: 12,
    overrideWeather: null,
  };
}

/**
 * Cozy Fairness gate for severe Thunderstorms:
 * - Never before Day 3
 * - Never stacked on Blood Moon in Cozy Breeze or Standard Hearth
 * - Never during All Hallows' Festival
 */
export function isThunderstormAllowed(state: SimState): boolean {
  if (state.sandboxRules.weatherIntensity === 'calm') return false;
  if (state.day < 3) return false;
  if (state.moonModifier === 'all_hallows' || state.buffs.festivalActiveTonight) {
    return false;
  }
  if (
    state.moonModifier === 'blood_moon' &&
    (state.difficulty === 'cozy_breeze' || state.difficulty === 'standard_hearth')
  ) {
    return false;
  }
  return true;
}

function evaluateHysteresisTargetWeather(
  state: SimState,
  pressureHpa: number,
  humidity: number,
  windSpeed: number,
  temperatureC: number,
  currentWeather: WeatherId,
): WeatherId {
  // Day 1 & All Hallows' Festival always preserve crisp, welcoming Golden Autumn skies
  if (state.day <= 1) return 'golden_autumn';
  if (state.moonModifier === 'all_hallows' || state.buffs.festivalActiveTonight) {
    return 'golden_autumn';
  }

  // Unified Sea-Squall Moon Modifier organically channels into coastal_mist or leaf_gale
  if (state.moonModifier === 'sea_squall') {
    if (windSpeed >= 0.56) return 'leaf_gale';
    return 'coastal_mist';
  }

  // 1. Thunderstorm (Day 3+, Cozy Fairness gated, with pressure/humidity hysteresis)
  if (isThunderstormAllowed(state)) {
    const enterStorm = pressureHpa <= 997 && humidity >= 0.85;
    const holdStorm = currentWeather === 'thunderstorm' && pressureHpa <= 1001 && humidity >= 0.78;
    if (enterStorm || holdStorm) {
      return 'thunderstorm';
    }
  }

  // 2. Gentle Autumn Drizzle (Day 2+)
  if (state.day >= 2) {
    const enterDrizzle = pressureHpa <= 1008 && humidity >= 0.72;
    const holdDrizzle =
      currentWeather === 'autumn_drizzle' && pressureHpa <= 1012 && humidity >= 0.64;
    if (enterDrizzle || holdDrizzle) {
      return 'autumn_drizzle';
    }
  }

  // 3. Gusty Leaf Gales (Day 2+)
  if (state.day >= 2) {
    const enterGale = windSpeed >= 0.68 && pressureHpa <= 1015;
    const holdGale = currentWeather === 'leaf_gale' && windSpeed >= 0.56 && pressureHpa <= 1018;
    if (enterGale || holdGale) {
      return 'leaf_gale';
    }
  }

  // 4. Rolling Coastal Mist (Day 2+)
  if (state.day >= 2) {
    const enterMist = humidity >= 0.76 && windSpeed <= 0.34;
    const holdMist = currentWeather === 'coastal_mist' && humidity >= 0.68 && windSpeed <= 0.42;
    if (enterMist || holdMist) {
      return 'coastal_mist';
    }
  }

  // 5. Moonlit Frost (Day 3+, crisp clear high-pressure cold nights/early dawn)
  if (state.day >= 3) {
    const enterFrost = pressureHpa >= 1021 && humidity <= 0.42 && temperatureC <= 3.5;
    const holdFrost =
      currentWeather === 'moonlit_frost' &&
      pressureHpa >= 1018 &&
      humidity <= 0.48 &&
      temperatureC <= 5.0;
    if (enterFrost || holdFrost) {
      return 'moonlit_frost';
    }
  }

  return 'golden_autumn';
}

function hasWeathervaneWindmill(state: SimState): boolean {
  for (const b of state.buildings.values()) {
    if (!b.ruined && b.constructionProgress >= 1 && b.defId === 'weathervane_windmill') {
      return true;
    }
  }
  return false;
}

function updateOrographicWindGrid(state: SimState): void {
  const grid = state.world.grid;
  const { width, height, elevation, windGridW, windGridH, windGridX, windGridZ } = grid;
  const { windX, windZ } = state.weather;

  if (windGridW <= 0 || windGridH <= 0) return;

  const cellW = width / windGridW;
  const cellH = height / windGridH;

  for (let gy = 0; gy < windGridH; gy++) {
    const ty = Math.min(height - 1, Math.max(0, Math.floor((gy + 0.5) * cellH)));
    const tyN = Math.max(0, ty - 2);
    const tyS = Math.min(height - 1, ty + 2);
    for (let gx = 0; gx < windGridW; gx++) {
      const tx = Math.min(width - 1, Math.max(0, Math.floor((gx + 0.5) * cellW)));
      const txW = Math.max(0, tx - 2);
      const txE = Math.min(width - 1, tx + 2);

      const hCenter = elevation[ty * width + tx];
      const gradX = (elevation[ty * width + txE] - elevation[ty * width + txW]) * 0.25;
      const gradZ = (elevation[tyS * width + tx] - elevation[tyN * width + tx]) * 0.25;

      // Deflect gusts around high Obsidian Mountain ridges while accelerating gently over crests
      let wx = windX;
      let wz = windZ;
      if (hCenter > 4.0) {
        const ridgeFactor = Math.min(0.65, (hCenter - 4.0) * 0.06);
        const dot = wx * gradX + wz * gradZ;
        wx -= gradX * dot * ridgeFactor * 0.25;
        wz -= gradZ * dot * ridgeFactor * 0.25;
        const speedBoost = 1 + Math.min(0.35, (hCenter - 4.0) * 0.03);
        wx *= speedBoost;
        wz *= speedBoost;
      }

      const outIdx = gy * windGridW + gx;
      windGridX[outIdx] = wx;
      windGridZ[outIdx] = wz;
    }
  }
}

function updateSurfaceClimateFields(state: SimState, dtWeather: number): void {
  const grid = state.world.grid;
  const {
    terrainId,
    elevation,
    waterDepth,
    moisture,
    coastalDist,
    temperature,
    wetness,
  } = grid;
  const w = state.weather;
  const len = terrainId.length;

  const isMist = w.current === 'coastal_mist' || (w.target === 'coastal_mist' && w.transitionProgress > 0.35);
  const rainGain = w.rainIntensity > 0.05 ? w.rainIntensity * 0.24 * dtWeather : 0;
  const dryRate =
    (0.025 + 0.045 * (1 - w.cloudCover) + 0.03 * w.windSpeed + Math.max(0, w.temperatureC - 8) * 0.002) *
    dtWeather;
  const highTide = w.tideHeight > 0.05;

  for (let i = 0; i < len; i++) {
    const elev = elevation[i];
    const terrain = terrainId[i];

    // Local air/ground temperature with altitude lapse rate (-0.55°C per meter above sea level)
    temperature[i] = w.temperatureC - (elev > 0 ? elev * ALTITUDE_LAPSE_C_PER_M : 0);

    // Ocean & freshwater channels are always saturated
    if (
      terrain <= TerrainId.SHALLOW_WATER ||
      terrain === TerrainId.FRESHWATER_STREAM ||
      terrain === TerrainId.FRESHWATER_POND ||
      waterDepth[i] > 0.02
    ) {
      wetness[i] = 1.0;
      continue;
    }

    let curWet = wetness[i];
    if (rainGain > 0) {
      curWet += rainGain;
      if (curWet > 1) curWet = 1;
    } else {
      if (isMist && (elev < 2.8 || coastalDist[i] <= 4 || terrain === TerrainId.MARSH_BOG)) {
        const targetDew = terrain === TerrainId.MARSH_BOG ? 0.52 : 0.4;
        if (curWet < targetDew) {
          curWet = Math.min(targetDew, curWet + 0.09 * dtWeather);
        }
      } else {
        const floor =
          terrain === TerrainId.MARSH_BOG
            ? 0.35
            : moisture[i] >= 0.72
              ? 0.24
              : 0;
        curWet -= dryRate;
        if (curWet < floor) curWet = floor;
      }
    }

    // Tidal wet-sand zone along Haunted Shoals beaches
    if (coastalDist[i] === 1 && elev <= 1.1) {
      if (highTide) {
        curWet = Math.max(curWet, 0.92);
      } else if (curWet < 0.3) {
        curWet = 0.3;
      }
    }

    // Quantize to canonical 1/1000 fixed-point precision matching SavePayloadV4.wetnessRle & computeStateChecksum
    wetness[i] = Math.round(curWet * 1000) / 1000;
  }
}

/**
 * 60 Hz lightning flash decay (called by SimulationEngine every tick so flash decays over ~0.15s).
 */
export function stepWeatherFlash60Hz(state: SimState, dt: number): void {
  if (state.weather.lightningFlash > 0) {
    state.weather.lightningFlash = Math.max(0, state.weather.lightningFlash - dt * 6.5);
  }
}

/**
 * Deterministic 2 Hz atmospheric simulation driven by isolated `state.rngWeather`.
 */
export function stepWeather2Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  dtWeather: number,
): void {
  if (dtWeather <= 0) return;

  const w = state.weather;
  const rng = state.rngWeather;

  // 1. Sinusoidal Lunar Tide (-0.35m .. +0.35m)
  const totalHours = (state.day - 1) * 24 + state.clockHour;
  const tidePhase = (totalHours / LUNAR_TIDE_PERIOD_HOURS) * Math.PI * 2;
  const tideBoost =
    state.moonModifier === 'blood_moon' || state.moonModifier === 'sea_squall' ? 1.0 : 0.94;
  w.tideHeight = clamp(
    Math.sin(tidePhase) * MAX_TIDE_AMPLITUDE_METERS * tideBoost,
    -MAX_TIDE_AMPLITUDE_METERS,
    MAX_TIDE_AMPLITUDE_METERS,
  );

  // 2. Atmospheric evolution (pressure, humidity, wind, circadian temperature)
  const prevPressure = w.pressureHpa;

  if (w.overrideWeather !== null) {
    const def = content.weathers.get(w.overrideWeather);
    const targetP = (def.pressureRange[0] + def.pressureRange[1]) * 0.5;
    const targetH = (def.humidityRange[0] + def.humidityRange[1]) * 0.5;
    const targetW = (def.windRange[0] + def.windRange[1]) * 0.5;
    const targetT = (def.tempRangeC[0] + def.tempRangeC[1]) * 0.5;

    w.pressureHpa = lerp(w.pressureHpa, targetP, Math.min(1, dtWeather * 0.6));
    w.humidity = clamp(lerp(w.humidity, targetH, Math.min(1, dtWeather * 0.6)), 0, 1);
    w.windSpeed = clamp(lerp(w.windSpeed, targetW, Math.min(1, dtWeather * 0.6)), 0, 1);
    w.temperatureC = clamp(lerp(w.temperatureC, targetT, Math.min(1, dtWeather * 0.5)), -2, 22);
    w.windAngle = (w.windAngle + rng.range(-0.05, 0.05) * dtWeather + Math.PI * 2) % (Math.PI * 2);

    if (w.current !== w.overrideWeather || w.target !== w.overrideWeather) {
      const prev = w.current;
      w.current = w.overrideWeather;
      w.target = w.overrideWeather;
      w.transitionProgress = 1.0;
      w.rainIntensity = def.rainIntensity;
      w.frostIntensity = def.frostIntensity;
      w.cloudCover = def.cloudCover;
      if (prev !== w.current) {
        bus.emit('weather:changed', {
          prev,
          next: w.current,
          windSpeed: w.windSpeed,
          rainIntensity: w.rainIntensity,
        });
      }
    }
  } else {
    // Scale synoptic barometric swings & wind gusts by SandboxRules.weatherIntensity
    const intensity = state.sandboxRules.weatherIntensity;
    const swingScale = intensity === 'calm' ? 0.55 : intensity === 'dramatic' ? 1.35 : 1.0;
    const windScale = intensity === 'calm' ? 0.72 : intensity === 'dramatic' ? 1.22 : 1.0;

    // Synoptic weather attractor wave (multi-day natural autumn barometric swings)
    const synopticPhase = totalHours * 0.145 + rng.range(-0.02, 0.02);
    let attractorPressure =
      1012 + (Math.sin(synopticPhase) * 16 + Math.cos(synopticPhase * 0.43) * 7) * swingScale;
    let attractorHumidity = 0.56 - (attractorPressure - 1010) * 0.018;
    let attractorWind = (0.36 + Math.max(0, 1012 - attractorPressure) * 0.026) * windScale;

    if (state.day <= 1 || state.moonModifier === 'all_hallows' || state.buffs.festivalActiveTonight) {
      attractorPressure = 1022;
      attractorHumidity = 0.34;
      attractorWind = 0.22;
    } else if (state.moonModifier === 'sea_squall') {
      attractorPressure = 1009;
      attractorHumidity = 0.86;
      attractorWind = (0.48 + 0.24 * Math.sin(totalHours * 0.7)) * windScale;
    } else if (!isThunderstormAllowed(state) && attractorPressure < 999) {
      attractorPressure = 999.5;
    }

    const driftRate = Math.min(1, 0.045 * dtWeather * (intensity === 'dramatic' ? 1.25 : 1.0));
    w.pressureHpa = clamp(
      w.pressureHpa + (attractorPressure - w.pressureHpa) * driftRate + rng.range(-0.42, 0.42) * dtWeather,
      985,
      1030,
    );
    w.humidity = clamp(
      w.humidity + (attractorHumidity - w.humidity) * driftRate + rng.range(-0.025, 0.025) * dtWeather,
      0.12,
      1.0,
    );
    w.windSpeed = clamp(
      w.windSpeed + (attractorWind - w.windSpeed) * (driftRate * 1.4) + rng.range(-0.04, 0.04) * dtWeather,
      0.04,
      1.0,
    );
    w.windAngle =
      (w.windAngle + rng.range(-0.09, 0.09) * dtWeather + Math.PI * 2) % (Math.PI * 2);

    // Circadian solar temperature curve (warmest ~14:00, coldest ~04:30)
    const solarCycle = Math.sin(((state.clockHour - 8.5) / 24) * Math.PI * 2);
    const clearNightCool =
      (state.clockHour >= 19.5 || state.clockHour < 6.5) && w.pressureHpa >= 1020
        ? (1 - w.cloudCover) * 5.2
        : 0;
    const baseTemp = 10.8 + solarCycle * 5.2 - clearNightCool - Math.max(0, 1005 - w.pressureHpa) * 0.14;
    const targetTemp =
      state.day <= 1
        ? clamp(12.5 + solarCycle * 3.8, 11, 18)
        : clamp(baseTemp, -2, 22);
    w.temperatureC = clamp(lerp(w.temperatureC, targetTemp, Math.min(1, 0.08 * dtWeather)), -2, 22);

    // 3. 6-State Hysteresis Weather Machine & Smooth 20s Crossfade
    const desired = evaluateHysteresisTargetWeather(
      state,
      w.pressureHpa,
      w.humidity,
      w.windSpeed,
      w.temperatureC,
      w.current,
    );

    if (desired !== w.target) {
      w.target = desired;
      w.transitionProgress = w.current === desired ? 1.0 : 0;
    }

    const fromDef = content.weathers.get(w.current);
    const toDef = content.weathers.get(w.target);

    if (w.current !== w.target) {
      w.transitionProgress = Math.min(1.0, w.transitionProgress + dtWeather / TRANSITION_DURATION_SECONDS);
      w.rainIntensity = lerp(fromDef.rainIntensity, toDef.rainIntensity, w.transitionProgress);
      w.frostIntensity = lerp(fromDef.frostIntensity, toDef.frostIntensity, w.transitionProgress);
      w.cloudCover = lerp(fromDef.cloudCover, toDef.cloudCover, w.transitionProgress);

      if (w.transitionProgress >= 1.0) {
        const prev = w.current;
        w.current = w.target;
        w.rainIntensity = toDef.rainIntensity;
        w.frostIntensity = toDef.frostIntensity;
        w.cloudCover = toDef.cloudCover;
        state.uiRevision++;

        bus.emit('weather:changed', {
          prev,
          next: w.current,
          windSpeed: w.windSpeed,
          rainIntensity: w.rainIntensity,
        });

        if (w.current === 'thunderstorm') {
          bus.emit('notice:feedback', {
            code: 'weather_storm_warning',
            severity: 'warn',
          });
        }
      }
    } else {
      w.transitionProgress = 1.0;
      w.rainIntensity = lerp(w.rainIntensity, fromDef.rainIntensity, Math.min(1, dtWeather * 0.5));
      w.frostIntensity = lerp(w.frostIntensity, fromDef.frostIntensity, Math.min(1, dtWeather * 0.5));
      w.cloudCover = lerp(w.cloudCover, fromDef.cloudCover, Math.min(1, dtWeather * 0.5));
    }
  }

  // Barometer trend (-1 falling, 0 steady, +1 rising)
  const deltaP = w.pressureHpa - prevPressure;
  if (deltaP < -0.05) w.pressureTrend = -1;
  else if (deltaP > 0.05) w.pressureTrend = 1;
  else w.pressureTrend = 0;

  // Live wind vector + orographic mountain deflection field
  w.windX = Math.cos(w.windAngle) * w.windSpeed;
  w.windZ = Math.sin(w.windAngle) * w.windSpeed;
  updateOrographicWindGrid(state);

  // 4. 24-Hour Forecast Barometer
  const horizonHours = hasWeathervaneWindmill(state) ? 12 : 6;
  if (w.overrideWeather !== null) {
    w.forecastNext = w.overrideWeather;
    w.forecastHoursAway = horizonHours;
  } else if (state.day <= 1 && state.clockHour < 18) {
    w.forecastNext = 'golden_autumn';
    w.forecastHoursAway = Math.max(1, Math.round(24 - state.clockHour));
  } else {
    const projectedP = clamp(w.pressureHpa + w.pressureTrend * (horizonHours * 0.9), 985, 1030);
    const projectedH = clamp(w.humidity - w.pressureTrend * 0.14, 0.12, 1.0);
    const projectedW = clamp(w.windSpeed - w.pressureTrend * 0.12, 0.05, 1.0);
    const projectedHour = (state.clockHour + horizonHours) % 24;
    const projectedTemp =
      projectedHour >= 20 || projectedHour < 6
        ? Math.max(-2, w.temperatureC - 3.5)
        : Math.min(22, w.temperatureC + 1.5);
    const forecastState =
      w.target !== w.current
        ? w.target
        : evaluateHysteresisTargetWeather(
            state,
            projectedP,
            projectedH,
            projectedW,
            projectedTemp,
            w.current,
          );
    w.forecastNext = forecastState;
    w.forecastHoursAway = w.target !== w.current ? 1 : horizonHours;
  }

  // 5. Deterministic Lightning Bolt Scheduler during Thunderstorm
  const activeDef = content.weathers.get(w.current);
  const stormActive =
    activeDef.lightningEnabled ||
    (w.target === 'thunderstorm' && w.transitionProgress >= 0.55);

  if (stormActive) {
    w.lightningCooldown -= dtWeather;
    if (w.lightningCooldown <= 0) {
      const lightningRateScale = state.sandboxRules.weatherIntensity === 'dramatic' ? 0.72 : 1.0;
      w.lightningCooldown = rng.range(4.0, 10.5) * lightningRateScale;
      const grid = state.world.grid;
      const margin = Math.min(5, Math.floor(grid.width * 0.1));
      const wx = rng.range(margin, Math.max(margin + 1, grid.width - margin));
      const wz = rng.range(margin, Math.max(margin + 1, grid.height - margin));
      const cx = state.world.cabinAnchor.tx + 1.5;
      const cy = state.world.cabinAnchor.ty + 1.5;
      const dist = Math.hypot(wx - cx, wz - cy);
      const distanceFactor = clamp(dist / Math.max(16, grid.width * 0.65), 0, 1);

      w.lightningFlash = 1.0;
      bus.emit('weather:lightning', {
        wx,
        wz,
        distanceFactor,
        intensity: 1.0,
      });

      // Systemic Chemistry Coupling: lightning strikes on dry brush can ignite a wildfire (gated by SandboxRules)
      igniteBrushfire(state, bus, Math.floor(wx), Math.floor(wz), 'lightning');
    } else if (w.lightningFlash > 0) {
      w.lightningFlash = Math.max(0, w.lightningFlash - dtWeather * 4.0);
    }
  } else {
    w.lightningCooldown = Math.max(2.0, w.lightningCooldown);
    if (w.lightningFlash > 0) {
      w.lightningFlash = Math.max(0, w.lightningFlash - dtWeather * 4.0);
    }
  }

  // 6. Update Per-Tile Surface Temperature (altitude lapse) & Wetness
  updateSurfaceClimateFields(state, dtWeather);
}

/**
 * Command handler for `SET_WEATHER_OVERRIDE` (debug, creative, and testing hook).
 */
export function setWeatherOverride(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
  weatherId: WeatherId | null,
): CommandResult {
  if (weatherId !== null && !content.weathers.has(weatherId)) {
    return { ok: false, reason: 'not_found' };
  }

  const w = state.weather;
  w.overrideWeather = weatherId;

  if (weatherId !== null) {
    const def = content.weathers.get(weatherId);
    const prev = w.current;
    w.current = weatherId;
    w.target = weatherId;
    w.transitionProgress = 1.0;
    w.pressureHpa = (def.pressureRange[0] + def.pressureRange[1]) * 0.5;
    w.pressureTrend = 0;
    w.humidity = (def.humidityRange[0] + def.humidityRange[1]) * 0.5;
    w.windSpeed = (def.windRange[0] + def.windRange[1]) * 0.5;
    w.temperatureC = (def.tempRangeC[0] + def.tempRangeC[1]) * 0.5;
    w.windX = Math.cos(w.windAngle) * w.windSpeed;
    w.windZ = Math.sin(w.windAngle) * w.windSpeed;
    w.rainIntensity = def.rainIntensity;
    w.frostIntensity = def.frostIntensity;
    w.cloudCover = def.cloudCover;
    w.forecastNext = weatherId;
    w.forecastHoursAway = 6;
    if (def.lightningEnabled) {
      w.lightningCooldown = Math.min(w.lightningCooldown, 1.0);
    } else {
      w.lightningFlash = 0;
    }

    updateOrographicWindGrid(state);
    updateSurfaceClimateFields(state, 0.5);

    if (prev !== weatherId) {
      bus.emit('weather:changed', {
        prev,
        next: weatherId,
        windSpeed: w.windSpeed,
        rainIntensity: w.rainIntensity,
      });
    }
  }

  state.uiRevision++;
  return { ok: true, reason: 'ok' };
}

/**
 * 1 Hz FloraSystem: spawns post-rain wildflower blooms in damp surface glades
 * and bioluminescent Glowcap blooms in subterranean Mycelium Hollows.
 */
export function stepFlora1Hz(
  state: SimState,
  content: ContentRegistries,
  bus: SimulationEventBus,
): void {
  if (state.phase === 'dawn_summary') return;

  const rng = state.rngEcology;
  const grid = state.world.grid;
  const cavern = state.world.cavern;

  // Prune old blooms in-place without unbounded array growth
  if (state.floraBlooms.length > 0) {
    let writeIdx = 0;
    for (let i = 0; i < state.floraBlooms.length; i++) {
      const ev = state.floraBlooms[i];
      if (state.tick - ev.spawnedTick <= FLORA_BLOOM_TTL_TICKS) {
        state.floraBlooms[writeIdx++] = ev;
      }
    }
    state.floraBlooms.length = writeIdx;
  }

  const hasBloomAt = (tx: number, ty: number, layer: 0 | 1): boolean => {
    for (let i = 0; i < state.floraBlooms.length; i++) {
      const b = state.floraBlooms[i];
      if (b.tx === tx && b.ty === ty && b.layer === layer) return true;
    }
    return false;
  };

  // 1. Surface post-rain / damp glade wildflower blooms
  if (state.floraBlooms.length < MAX_FLORA_BLOOMS) {
    const rainBoost = state.weather.rainIntensity >= 0.3 ? 0.32 : 0.14;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tx = rng.int(2, Math.max(2, grid.width - 3));
      const ty = rng.int(2, Math.max(2, grid.height - 3));
      const idx = ty * grid.width + tx;
      const terrain = grid.terrainId[idx];

      if (
        terrain < TerrainId.MARSH_BOG ||
        terrain > TerrainId.ORCHARD_FLOOR ||
        grid.wetness[idx] < 0.45 ||
        grid.buildingAt[idx] !== 0 ||
        grid.cropAt[idx] !== 0 ||
        grid.obstacleAt[idx] !== 0 ||
        grid.shrineAt[idx] !== 0 ||
        grid.waterDepth[idx] > 0.05
      ) {
        continue;
      }

      if (hasBloomAt(tx, ty, 0)) continue;
      if (!rng.chance(rainBoost)) continue;

      state.floraBlooms.push({
        tx,
        ty,
        layer: 0,
        kind: 'wildflower',
        spawnedTick: state.tick,
      });
      bus.emit('flora:bloomed', {
        tx,
        ty,
        layer: 0,
        kind: 'wildflower',
      });
      break;
    }
  }

  // 2. Subterranean Mycelium Hollow glowcap blooms (boosted by rain seepage)
  if (state.floraBlooms.length < MAX_FLORA_BLOOMS) {
    const caveChance = state.weather.rainIntensity >= 0.3 ? 0.28 : 0.12;
    let glowcapCount = 0;
    for (const obs of state.obstacles.values()) {
      if (obs.layer === 1 && obs.kind === 'glowcap_cluster') {
        glowcapCount++;
      }
    }

    const cavernLen = cavern.solid.length;
    const startIdx = rng.int(0, Math.max(0, cavernLen - 1));
    const stride = 97; // Prime coprime to 64^2, 80^2, 96^2, 128^2 for uniform zero-alloc scan

    for (let step = 0; step < 256; step++) {
      const idx = (startIdx + step * stride) % cavernLen;
      if (cavern.solid[idx] !== 0) continue;
      const biomeId = CAVERN_BIOME_INDEX_TO_ID[cavern.biomeIndex[idx]];
      if (biomeId !== 'mycelium_hollow') continue;
      if (
        cavern.buildingAt[idx] !== 0 ||
        cavern.obstacleAt[idx] !== 0 ||
        cavern.cropAt[idx] !== 0 ||
        cavern.shrineAt[idx] !== 0 ||
        cavern.portalAt[idx] !== 0
      ) {
        continue;
      }
      const tx = idx % cavern.width;
      const ty = (idx / cavern.width) | 0;
      if (hasBloomAt(tx, ty, 1)) continue;
      if (!rng.chance(caveChance)) break;

      state.floraBlooms.push({
        tx,
        ty,
        layer: 1,
        kind: 'glowcap',
        spawnedTick: state.tick,
      });

      // Optionally sprout a harvestable wild glowcap cluster if subterranean supply is low
      if (glowcapCount < MAX_CAVERN_GLOWCAP_CLUSTERS && rng.chance(0.35)) {
        const obsDef = content.obstacles.glowcap_cluster;
        const obsId = state.nextEntityId++;
        state.obstacles.set(obsId, {
          id: obsId,
          kind: 'glowcap_cluster',
          tx,
          ty,
          layer: 1,
          hp: obsDef.maxHp,
          maxHp: obsDef.maxHp,
        });
        cavern.obstacleAt[idx] = obsId;
        state.world.updateMoveCostOnLayer(tx, ty, 1, MOVE_COST_IMPASSABLE);
        state.world.markCavernDirty(tx, ty);
        state.lightsDirty = true;
      }

      bus.emit('flora:bloomed', {
        tx,
        ty,
        layer: 1,
        kind: 'glowcap',
      });
      break;
    }
  }
}
