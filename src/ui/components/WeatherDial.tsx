import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import { useHud } from '../context.ts';
import { useFloatingPopover } from '../hooks/useFloatingPopover.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import {
  Droplets,
  Gauge,
  Thermometer,
  WeatherStateIcon,
  Wind,
  WindCompassDial,
  X,
} from '../icons/GameIcons.tsx';
import { formatWindCompass } from '../store.ts';

/**
 * Live Weather & Wind Compass Dial inside the Top-Left pod.
 * Uses `@floating-ui/dom` (respecting foldable viewport segments!) + `focus-trap`
 * so the 24-hour Barometer Forecast never clips off-screen, leaks focus, or straddles a hinge!
 */
export function WeatherDial(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const weather = store.weatherSignal.value;
  const open = store.barometerOpenSignal.value;
  const metrics = store.viewportMetricsSignal.value;
  const def = content.weathers.get(weather.current);
  const nextDef = content.weathers.get(weather.forecastNext);
  const windDir = formatWindCompass(weather.windAngle);
  const tempC = Math.round(weather.temperatureC);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useFloatingPopover({
    open,
    anchorRef: triggerRef,
    floatingRef: popoverRef,
    placement: 'bottom-start',
    offsetPx: 8,
    segments: metrics.segments,
  });

  useFocusTrap({
    active: open,
    containerRef: popoverRef,
    onDeactivate: () => store.setBarometerOpen(false),
    allowOutsideClick: true,
    escapeDeactivates: true,
    returnFocusOnDeactivate: true,
  });

  const trendLabel =
    weather.pressureTrend > 0
      ? 'Rising'
      : weather.pressureTrend < 0
        ? 'Falling'
        : 'Steady';

  const stopBackdrop = (ev: Event): void => {
    ev.stopPropagation();
    ev.preventDefault();
    store.setBarometerOpen(false);
  };

  return (
    <div class="hh-weather-anchor">
      <button
        ref={triggerRef}
        type="button"
        class={open ? 'hh-weather-dial is-active' : 'hh-weather-dial'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Weather: ${def.label}, wind ${windDir}, ${tempC}°C. Open 24h Barometer Forecast`}
        title={`${def.label} · Wind ${windDir} · ${tempC}°C — Click for 24h Barometer Forecast`}
        onClick={(ev) => {
          ev.stopPropagation();
          callbacks.onUiClick();
          store.setBarometerOpen(!open);
        }}
      >
        <WeatherStateIcon weatherId={weather.current} size={16} />
        <span class="hh-wind-dial-wrap">
          <WindCompassDial angleRad={weather.windAngle} size={15} />
        </span>
        <span class="hh-weather-label">{def.shortLabel}</span>
        <span class="hh-weather-meta hh-num">{windDir}</span>
      </button>

      {open && (
        <>
          <div
            class="hh-popover-backdrop"
            data-testid="barometer-backdrop"
            onPointerDown={stopBackdrop}
            onClick={stopBackdrop}
          />
          <div
            ref={popoverRef}
            tabIndex={-1}
            class="hh-popover hh-barometer-popover hh-interactive"
            role="dialog"
            aria-label="24-Hour Weather Barometer Forecast"
            data-focus-scope="popover"
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => ev.stopPropagation()}
          >
            <div class="hh-popover-head">
              <div class="hh-popover-title-row">
                <WeatherStateIcon weatherId={weather.current} size={18} />
                <span class="hh-popover-title">{def.label}</span>
              </div>
              <button
                type="button"
                class="hh-icon-btn hh-icon-btn--sm"
                aria-label="Close Weather Forecast"
                onClick={() => {
                  callbacks.onUiClick();
                  store.setBarometerOpen(false);
                }}
              >
                <X size={15} />
              </button>
            </div>

            <p class="hh-popover-desc">{def.description}</p>

            <div class="hh-barometer-grid">
              <div class="hh-baro-stat">
                <Gauge size={14} color="#f6b756" />
                <span class="hh-baro-k">Barometer</span>
                <strong class="hh-baro-v hh-num">
                  {Math.round(weather.pressureHpa)} hPa · {trendLabel}
                </strong>
              </div>
              <div class="hh-baro-stat">
                <Wind size={14} color="#ff9e42" />
                <span class="hh-baro-k">Wind</span>
                <strong class="hh-baro-v hh-num">
                  {windDir} · {Math.round(weather.windSpeed * 100)}%
                </strong>
              </div>
              <div class="hh-baro-stat">
                <Thermometer size={14} color="#9de6ff" />
                <span class="hh-baro-k">Temp</span>
                <strong class="hh-baro-v hh-num">{tempC}°C</strong>
              </div>
              <div class="hh-baro-stat">
                <Droplets size={14} color="#6be7d5" />
                <span class="hh-baro-k">Humidity / Tide</span>
                <strong class="hh-baro-v hh-num">
                  {Math.round(weather.humidity * 100)}% ·{' '}
                  {weather.tideHeight >= 0
                    ? `+${weather.tideHeight.toFixed(2)}m`
                    : `${weather.tideHeight.toFixed(2)}m`}
                </strong>
              </div>
            </div>

            <div class="hh-baro-forecast">
              <div class="hh-baro-forecast-head">24h Forecast</div>
              <div class="hh-baro-forecast-body">
                <WeatherStateIcon weatherId={weather.forecastNext} size={18} />
                <div>
                  <div class="hh-baro-forecast-name">{nextDef.label}</div>
                  <div class="hh-baro-forecast-eta">
                    {weather.forecastNext === weather.current
                      ? `Holding steady for ~${Math.max(1, Math.round(weather.forecastHoursAway))}h`
                      : `Expected in ~${Math.max(1, Math.round(weather.forecastHoursAway))}h`}
                  </div>
                </div>
              </div>
            </div>

            <div class="hh-baro-effects">
              {def.autoWatersCrops && (
                <span class="hh-chip hh-chip--mint">Rain auto-waters crops &amp; douses fire</span>
              )}
              {def.triggersShelter && (
                <span class="hh-chip hh-chip--warn">Villagers shelter indoors &amp; in caves</span>
              )}
              {def.windmillEmberMult > 1.2 && (
                <span class="hh-chip hh-chip--gold">
                  Windmills {def.windmillEmberMult.toFixed(1)}× Embers · Wind chimes sing
                </span>
              )}
              {def.frostIntensity > 0.3 && (
                <span class="hh-chip hh-chip--ice">
                  Streams freeze into walkable Ice Bridges · Frostleaf Mint 2×
                </span>
              )}
              {!def.autoWatersCrops &&
                !def.triggersShelter &&
                def.windmillEmberMult <= 1.2 &&
                def.frostIntensity <= 0.3 && (
                  <span class="hh-chip hh-chip--gold">Clear skies · Ideal tending &amp; sculpting</span>
                )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
