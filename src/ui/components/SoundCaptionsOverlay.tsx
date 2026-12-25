import type { JSX } from 'preact';
import type { SoundBearing, SoundCaptionCategory } from '../../core/types.ts';
import { useHud } from '../context.ts';
import {
  AlertTriangle,
  BellRing,
  CavernArchIcon,
  CloudLightning,
  PawPrint,
  Radar,
  Trees,
} from '../icons/GameIcons.tsx';

function bearingGlyph(bearing: SoundBearing, compassDir?: string): string {
  if (compassDir) return compassDir;
  switch (bearing) {
    case 'left':
      return '◄ W';
    case 'right':
      return 'E ►';
    case 'center':
      return '●';
    case 'ambient':
      return '◌';
  }
}

function categoryIcon(cat: SoundCaptionCategory): JSX.Element {
  switch (cat) {
    case 'weather':
      return <CloudLightning size={14} color="#a8e6ff" />;
    case 'wildlife':
      return <Trees size={14} color="#a4d48c" />;
    case 'threat':
      return <AlertTriangle size={14} color="#ff8e9e" />;
    case 'town':
      return <BellRing size={14} color="#ffd166" />;
    case 'cavern':
      return <CavernArchIcon size={14} />;
    case 'pet':
      return <PawPrint size={14} color="#ffd166" />;
  }
}

/**
 * XAG 103 / GAG Deaf & Hard-of-Hearing Visual Sound Captions & Spatial Sound Radar.
 * Subscribes to `store.soundCaptionsSignal` (fed directly by `sound.onCaption()` even when muted!).
 */
export function SoundCaptionsOverlay(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const captions = store.soundCaptionsSignal.value;
  const prefs = store.prefsSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;

  const level = prefs.a11y.soundCaptions;
  if (showTitle || isPhoto || level === 'off' || captions.length === 0) return null;

  const visible = captions.filter((c) =>
    level === 'all' ? true : c.importance === 'notable' || c.importance === 'urgent',
  );
  if (visible.length === 0) return null;

  const showRadar = prefs.a11y.spatialSoundRadar;
  const radarItems = showRadar
    ? visible.filter((c) => typeof c.worldX === 'number' && typeof c.worldY === 'number')
    : [];

  return (
    <div
      class="hh-captions-layer"
      role="region"
      aria-label="Visual Sound Captions"
      data-testid="sound-captions-overlay"
    >
      {/* Stacked high-contrast directional caption pills */}
      <div class="hh-captions-stack" role="log" aria-live="off">
        {visible.slice(-3).map((cap) => {
          const dirTag = bearingGlyph(cap.bearing, cap.compassDir);
          const clickable = typeof cap.worldX === 'number' && typeof cap.worldY === 'number';
          return (
            <div
              key={cap.id}
              data-caption-category={cap.category}
              data-caption-bearing={cap.bearing}
              class={`hh-caption-pill hh-caption-pill--${cap.importance} hh-caption-pill--${cap.category}`}
            >
              <span class="hh-caption-dir hh-num">[{dirTag}</span>
              <span class="hh-caption-sep" aria-hidden="true">·</span>
              {categoryIcon(cap.category)}
              <span class="hh-caption-text">{cap.text}]</span>
              {clickable && (
                <button
                  type="button"
                  class="hh-caption-focus-btn"
                  aria-label={`Focus camera on ${cap.text}`}
                  title="Focus sound location"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    callbacks.onUiClick();
                    callbacks.onFocusWorld(cap.worldX!, cap.worldY!, false);
                  }}
                >
                  <Radar size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Optional Spatial Sound Radar compass pips */}
      {radarItems.length > 0 && (
        <div
          class="hh-sound-radar-strip"
          role="group"
          data-testid="spatial-sound-radar"
          aria-label="Spatial Sound Radar"
        >
          {radarItems.slice(-3).map((cap) => (
            <button
              key={`radar-${cap.id}`}
              type="button"
              class={`hh-radar-pip hh-radar-pip--${cap.bearing} hh-interactive`}
              title={`${bearingGlyph(cap.bearing, cap.compassDir)} · ${cap.text} — Click to focus`}
              aria-label={`Sound radar ${bearingGlyph(cap.bearing, cap.compassDir)}: ${cap.text}`}
              onClick={(ev) => {
                ev.stopPropagation();
                callbacks.onUiClick();
                callbacks.onFocusWorld(cap.worldX!, cap.worldY!, false);
              }}
            >
              <Radar size={13} />
              <span class="hh-num">{bearingGlyph(cap.bearing, cap.compassDir)}</span>
              <span>{cap.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
