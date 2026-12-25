import type { JSX } from 'preact';
import { useHud } from '../context.ts';
import {
  Compass,
  LanternIcon,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  WeatherStateIcon,
} from '../icons/GameIcons.tsx';

/**
 * Storybook Title Screen floating sleekly over the LIVE orbiting 3D Three.js island canvas.
 * Permanently eliminates Rev 3.0's stretched `720×1280` portrait JPEG!
 */
export function TitleOverlay(): JSX.Element | null {
  const { content, store, callbacks } = useHud();
  const showTitle = store.showTitleSignal.value;
  const newIslandOpen = store.newIslandModalOpenSignal.value;
  const hasSavedGame = store.hasSavedGameSignal.value;
  const prefs = store.prefsSignal.value;
  const time = store.timeSignal.value;
  const status = store.townStatusSignal.value;
  const weather = store.weatherSignal.value;
  const worldMeta = store.worldMetaSignal.value;

  if (!showTitle || newIslandOpen) return null;

  const weatherDef = content.weathers.get(weather.current);

  return (
    <div
      class="hh-title-overlay hh-interactive"
      role="region"
      aria-label="Hollow Hearth Title Screen"
      data-testid="title-overlay"
      data-focus-scope="title"
    >
      {/* Subtle atmospheric vignette scrim letting the live 3D island shine cleanly through! */}
      <div class="hh-title-scrim" aria-hidden="true" />

      {/* Top Audio Quick Toggles */}
      <div class="hh-title-top">
        <div class="hh-title-audio">
          <button
            type="button"
            class={prefs.audio.musicMuted ? 'hh-title-pill is-muted' : 'hh-title-pill'}
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onUpdatePrefs({
                audio: { ...prefs.audio, musicMuted: !prefs.audio.musicMuted },
              });
            }}
          >
            {prefs.audio.musicMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            <span>Music</span>
          </button>

          <button
            type="button"
            class={prefs.audio.sfxMuted ? 'hh-title-pill is-muted' : 'hh-title-pill'}
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onUpdatePrefs({
                audio: { ...prefs.audio, sfxMuted: !prefs.audio.sfxMuted },
              });
            }}
          >
            {prefs.audio.sfxMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            <span>SFX</span>
          </button>
        </div>
      </div>

      {/* Centered Storybook Crest & CTAs */}
      <div class="hh-title-hero">
        <div class="hh-title-crest">
          <div class="hh-title-kicker">REV 5.0 · SYSTEMIC 3D AUTUMN SANDBOX &amp; EMERGENT TOWNSHIP</div>
          <h1 class="hh-title-logo">Hollow Hearth</h1>
          <div class="hh-title-emblem" aria-hidden="true">
            <span class="hh-emblem-line" />
            <LanternIcon size={22} />
            <span class="hh-emblem-line" />
          </div>
          <p class="hh-title-tagline">
            Sculpt rolling autumn hills, ponds, and crystal caverns. Spark living world chemistry,
            befriend wild foxes &amp; curious townsfolk, and banish ancient miasma.
          </p>
        </div>

        <div class="hh-title-actions">
          {hasSavedGame ? (
            <>
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--hero"
                data-testid="continue-btn"
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onContinueSave();
                }}
              >
                <Play size={18} />
                <div class="hh-cta-copy">
                  <strong>Continue Homestead</strong>
                  <span class="hh-cta-sub hh-num">
                    Day {time.day} · {Math.round(status.reclaimedPct)}% Reclaimed ·{' '}
                    {weatherDef.shortLabel} · {worldMeta.worldSeed}
                  </span>
                </div>
              </button>

              <button
                type="button"
                class="hh-btn hh-btn--secondary hh-btn--lg"
                data-testid="new-island-btn"
                onClick={() => {
                  callbacks.onUiClick();
                  store.setNewIslandModalOpen(true);
                }}
              >
                <Compass size={17} />
                New Island Studio
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--hero"
                data-testid="begin-homestead-btn"
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onContinueSave();
                }}
              >
                <Sparkles size={18} />
                <div class="hh-cta-copy">
                  <strong>Enter Hollow Hearth</strong>
                  <span class="hh-cta-sub">
                    {worldMeta.worldSeed} · {worldMeta.mapSize}×{worldMeta.mapSize} Autumn Isle
                  </span>
                </div>
              </button>

              <button
                type="button"
                class="hh-btn hh-btn--secondary hh-btn--lg"
                data-testid="new-island-btn"
                onClick={() => {
                  callbacks.onUiClick();
                  store.setNewIslandModalOpen(true);
                }}
              >
                <Compass size={17} />
                New Island Studio (Size, Seed &amp; Preview)
              </button>
            </>
          )}

          <div class="hh-title-live-pill">
            <WeatherStateIcon weatherId={weather.current} size={14} />
            <span>
              Live 3D Island · {weatherDef.label} · {Math.round(weather.temperatureC)}°C
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
