import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type {
  ColorVisionMode,
  DockAlignment,
  FontMode,
  PerformanceMode,
  SoundCaptionLevel,
} from '../../core/types.ts';
import type { AccessibilityPrefs, HudOpacityMode, TrackpadMode } from '../../platform/types.ts';
import {
  performanceModeToRenderQuality,
  uiScalePctToPref,
} from '../../platform/storage.ts';
import { renderQualityToLegacyTier } from '../../platform/viewport.ts';
import { useHud } from '../context.ts';
import {
  Accessibility,
  Download,
  Gauge,
  Palette,
  Subtitles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  ZapOff,
} from '../icons/GameIcons.tsx';

const PERFORMANCE_MODES: readonly {
  readonly id: PerformanceMode;
  readonly label: string;
  readonly sub: string;
}[] = [
  { id: 'auto', label: 'Auto (Governor)', sub: 'Closed-loop 60–120Hz dynamic tuning' },
  { id: 'performance', label: 'Performance', sub: 'Cooler battery & higher frame rate' },
  { id: 'quality', label: 'Quality', sub: 'Full bloom, crisp shadows & max detail' },
];

const CVD_MODES: readonly { readonly id: ColorVisionMode; readonly label: string }[] = [
  { id: 'standard', label: 'Standard' },
  { id: 'okabe-ito', label: 'Okabe-Ito' },
  { id: 'deuteranopia', label: 'Deuteranopia' },
  { id: 'protanopia', label: 'Protanopia' },
  { id: 'tritanopia', label: 'Tritanopia' },
];

const CAPTION_LEVELS: readonly { readonly id: SoundCaptionLevel; readonly label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'essential', label: 'Essential' },
  { id: 'all', label: 'All Cues' },
];

const DOCK_ALIGNS: readonly { readonly id: DockAlignment; readonly label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'center', label: 'Center' },
  { id: 'right', label: 'Right' },
];

const OPACITY_OPTIONS: readonly { id: HudOpacityMode; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'photo', label: 'Photo' },
];

/**
 * Rev 5.0 Settings, WCAG 2.2 AA / XAG Accessibility Suite, Closed-Loop Governor Telemetry,
 * and Portable HH5 Save Export / HH1–HH5 Import Drawer.
 */
export function SettingsPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const prefs = store.prefsSignal.value;
  const a11y = prefs.a11y;
  const time = store.timeSignal.value;
  const worldMeta = store.worldMetaSignal.value;
  const governor = store.governorTelemetrySignal.value;

  const [saveCode, setSaveCode] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [resetArmed, setResetArmed] = useState(false);

  const patchA11y = (patch: Partial<AccessibilityPrefs>): void => {
    const nextA11y: AccessibilityPrefs = { ...a11y, ...patch };
    callbacks.onUpdatePrefs({
      a11y: nextA11y,
      reducedMotion: nextA11y.reducedMotion,
      uiScalePref: uiScalePctToPref(nextA11y.uiScalePct),
    });
  };

  const masterVol = Math.round(
    Math.max(prefs.audio.musicVolume, prefs.audio.sfxVolume, prefs.audio.ambienceVolume) * 100,
  );
  const allMuted = prefs.audio.musicMuted && prefs.audio.sfxMuted && prefs.audio.ambienceMuted;

  const handleMasterChange = (pct: number): void => {
    const target = Math.max(0, Math.min(1, pct / 100));
    const curMax = Math.max(
      0.01,
      prefs.audio.musicVolume,
      prefs.audio.sfxVolume,
      prefs.audio.ambienceVolume,
    );
    const ratio = target / curMax;
    const clamp01 = (v: number): number => Math.max(0, Math.min(1, Number(v.toFixed(2))));
    const nextAudio =
      target === 0
        ? {
            ...prefs.audio,
            musicVolume: 0,
            sfxVolume: 0,
            ambienceVolume: 0,
            musicMuted: true,
            sfxMuted: true,
            ambienceMuted: true,
          }
        : {
            ...prefs.audio,
            musicVolume: clamp01(Math.max(0.1, prefs.audio.musicVolume) * ratio),
            sfxVolume: clamp01(Math.max(0.1, prefs.audio.sfxVolume) * ratio),
            ambienceVolume: clamp01(Math.max(0.1, prefs.audio.ambienceVolume) * ratio),
            musicMuted: false,
            sfxMuted: false,
            ambienceMuted: false,
          };
    callbacks.onUpdatePrefs({ audio: nextAudio });
  };

  const liveFps =
    governor && governor.p75WallMs > 0.5 ? Math.round(1000 / governor.p75WallMs) : null;

  return (
    <div class="hh-panel-stack" data-testid="settings-panel">
      {/* Island Info */}
      <div class="hh-panel-summary">
        <span class="hh-tag hh-tag--gold">Seed: {worldMeta.worldSeed}</span>
        <span class="hh-tag hh-num">
          {worldMeta.mapSize}×{worldMeta.mapSize}
        </span>
      </div>

      {/* Simplified 3-Mode Adaptive Performance Governor */}
      <div class="hh-setting-group" data-testid="performance-mode-group">
        <div class="hh-card-head">
          <div class="hh-inline-icon">
            <Gauge size={15} color="#6be7d5" />
            <span class="hh-section-label">Performance Mode</span>
          </div>
          {governor && (
            <span class="hh-tag hh-tag--mint hh-num" data-testid="governor-telemetry-pill">
              {liveFps ? `${liveFps} FPS` : `${governor.detectedRefreshHz} Hz`} · Rung {governor.rung}/7
            </span>
          )}
        </div>

        <div class="hh-perf-grid">
          {PERFORMANCE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              data-perf-mode={m.id}
              class={prefs.performanceMode === m.id ? 'hh-quality-btn is-active' : 'hh-quality-btn'}
              onClick={() => {
                callbacks.onUiClick();
                const legacyRender = performanceModeToRenderQuality(m.id);
                callbacks.onUpdatePrefs({
                  performanceMode: m.id,
                  renderQuality: legacyRender,
                  qualityTier: renderQualityToLegacyTier(legacyRender),
                });
              }}
            >
              <strong>{m.label}</strong>
              <span>{m.sub}</span>
            </button>
          ))}
        </div>

        {governor && (
          <div class="hh-muted-note hh-num">
            Display: {governor.detectedRefreshHz} Hz · Target {governor.targetFrameMs.toFixed(1)} ms
            · DPR {governor.effectiveDpr.toFixed(2)}×
          </div>
        )}
      </div>

      {/* WCAG 2.2 AA + GAG + XAG Accessibility Suite */}
      <div class="hh-setting-group" data-testid="accessibility-settings">
        <div class="hh-inline-icon">
          <Accessibility size={15} color="#ffd166" />
          <span class="hh-section-label">Accessibility &amp; Comfort</span>
        </div>

        {/* Typography: Storybook vs Atkinson Hyperlegible Next */}
        <div class="hh-sub-label">
          <Type size={13} /> Font Style
        </div>
        <div class="hh-segmented" role="group" aria-label="Font Style">
          {(
            [
              { id: 'storybook', label: 'Storybook' },
              { id: 'hyperlegible', label: 'Atkinson Hyperlegible' },
            ] as readonly { id: FontMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-font-mode={opt.id}
              class={a11y.fontMode === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                patchA11y({ fontMode: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Continuous 85%–160% UI Scale Slider (Works on EVERY display!) */}
        <div class="hh-slider-row">
          <div class="hh-slider-head">
            <label for="slider-ui-scale">UI Scale (All Screens)</label>
            <span class="hh-num" data-testid="ui-scale-value">
              {a11y.uiScalePct}%
            </span>
            {a11y.uiScalePct !== 100 && (
              <button
                type="button"
                class="hh-btn hh-btn--secondary hh-btn--xs"
                onClick={() => {
                  callbacks.onUiClick();
                  patchA11y({ uiScalePct: 100 });
                }}
              >
                Reset
              </button>
            )}
          </div>
          <input
            id="slider-ui-scale"
            data-testid="ui-scale-slider"
            type="range"
            min={85}
            max={160}
            step={5}
            value={a11y.uiScalePct}
            class="hh-range"
            onInput={(ev) =>
              patchA11y({ uiScalePct: Number((ev.currentTarget as HTMLInputElement).value) })
            }
          />
        </div>

        {/* Color Vision Mode (Okabe-Ito & Daltonization) */}
        <div class="hh-sub-label">
          <Palette size={13} /> Color Vision Palette
        </div>
        <div class="hh-cvd-grid" role="group" aria-label="Color Vision Mode">
          {CVD_MODES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-cvd-mode={opt.id}
              class={a11y.colorVisionMode === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                patchA11y({ colorVisionMode: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label class="hh-toggle-row">
          <div>
            <strong>High-Contrast Mode</strong>
            <div class="hh-muted-note">
              Solid deep ink backing, crisp 2px golden outlines &amp; AAA text contrast.
            </div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="highContrast"
            checked={a11y.highContrast}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ highContrast: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>

        {/* Visual Sound Captions & Spatial Sound Radar */}
        <div class="hh-sub-label">
          <Subtitles size={13} /> Visual Sound Captions (Works Muted)
        </div>
        <div class="hh-segmented" role="group" aria-label="Sound Captions">
          {CAPTION_LEVELS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-caption-level={opt.id}
              class={a11y.soundCaptions === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                patchA11y({ soundCaptions: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label class="hh-toggle-row">
          <div>
            <strong>Spatial Sound Radar</strong>
            <div class="hh-muted-note">
              Shows directional compass badges for thunder, brushfires, chimes &amp; wildlife cues.
            </div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="spatialSoundRadar"
            checked={a11y.spatialSoundRadar}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ spatialSoundRadar: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>

        {/* Motion, Shake & Flash Comfort */}
        <label class="hh-toggle-row">
          <div>
            <strong>Reduced Motion</strong>
            <div class="hh-muted-note">
              Instant transitions and calmer wind/camera sway (synced with OS setting).
            </div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="reducedMotion"
            checked={a11y.reducedMotion}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ reducedMotion: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>

        <label class="hh-toggle-row">
          <div>
            <strong>Screen Shake</strong>
            <div class="hh-muted-note">Subtle camera impulse during thunderbolts and raids.</div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="screenShake"
            checked={a11y.screenShake}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ screenShake: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>

        <label class="hh-toggle-row">
          <div>
            <strong>
              <ZapOff size={13} /> Reduce Lightning Flashes
            </strong>
            <div class="hh-muted-note">Suppresses bright sky strobes during thunderstorms.</div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="reduceFlashes"
            checked={a11y.reduceFlashes}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ reduceFlashes: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>

        {/* One-Handed Ergonomics & Pause on Drawer */}
        <div class="hh-sub-label">Dock Alignment (One-Handed Comfort)</div>
        <div class="hh-segmented" role="group" aria-label="Dock Alignment">
          {DOCK_ALIGNS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-dock-align-btn={opt.id}
              class={a11y.dockAlignment === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                patchA11y({ dockAlignment: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label class="hh-toggle-row">
          <div>
            <strong>Pause on Drawer</strong>
            <div class="hh-muted-note">
              Automatically pauses simulation while browsing Town, Pets, Cabin, or Sandbox drawers.
            </div>
          </div>
          <input
            type="checkbox"
            data-a11y-toggle="pauseOnDrawer"
            checked={a11y.pauseOnDrawer}
            onChange={(ev) => {
              callbacks.onUiClick();
              patchA11y({ pauseOnDrawer: (ev.currentTarget as HTMLInputElement).checked });
            }}
          />
        </label>
      </div>

      {/* Audio Sliders: Master / Music / SFX / Ambience & Weather */}
      <div class="hh-setting-group">
        <div class="hh-section-label">Audio &amp; Weather Acoustics</div>

        <div class="hh-slider-row">
          <div class="hh-slider-head">
            <label for="slider-master">Master Volume</label>
            <span class="hh-num">{allMuted ? 'Muted' : `${masterVol}%`}</span>
            <button
              type="button"
              class="hh-icon-btn hh-icon-btn--sm"
              aria-label={allMuted ? 'Unmute all audio' : 'Mute all audio'}
              onClick={() => {
                callbacks.onUpdatePrefs({
                  audio: {
                    ...prefs.audio,
                    musicMuted: !allMuted,
                    sfxMuted: !allMuted,
                    ambienceMuted: !allMuted,
                  },
                });
              }}
            >
              {allMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          </div>
          <input
            id="slider-master"
            type="range"
            min={0}
            max={100}
            value={allMuted ? 0 : masterVol}
            class="hh-range"
            onInput={(ev) => handleMasterChange(Number((ev.currentTarget as HTMLInputElement).value))}
          />
        </div>

        {(
          [
            {
              id: 'music',
              label: 'Music (Kalimba & Bonfire Stems)',
              vol: prefs.audio.musicVolume,
              muted: prefs.audio.musicMuted,
              onVol: (v: number) =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, musicVolume: v, musicMuted: v === 0 },
                }),
              onMute: () =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, musicMuted: !prefs.audio.musicMuted },
                }),
            },
            {
              id: 'sfx',
              label: 'Sound Effects & Pets',
              vol: prefs.audio.sfxVolume,
              muted: prefs.audio.sfxMuted,
              onVol: (v: number) =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, sfxVolume: v, sfxMuted: v === 0 },
                }),
              onMute: () =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, sfxMuted: !prefs.audio.sfxMuted },
                }),
            },
            {
              id: 'ambience',
              label: 'Weather, Wind Chimes & Caverns',
              vol: prefs.audio.ambienceVolume,
              muted: prefs.audio.ambienceMuted,
              onVol: (v: number) =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, ambienceVolume: v, ambienceMuted: v === 0 },
                }),
              onMute: () =>
                callbacks.onUpdatePrefs({
                  audio: { ...prefs.audio, ambienceMuted: !prefs.audio.ambienceMuted },
                }),
            },
          ] as const
        ).map((s) => (
          <div key={s.id} class="hh-slider-row">
            <div class="hh-slider-head">
              <label for={`slider-${s.id}`}>{s.label}</label>
              <span class="hh-num">{s.muted ? 'Muted' : `${Math.round(s.vol * 100)}%`}</span>
              <button
                type="button"
                class="hh-icon-btn hh-icon-btn--sm"
                aria-label={`${s.muted ? 'Unmute' : 'Mute'} ${s.label}`}
                onClick={s.onMute}
              >
                {s.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
            </div>
            <input
              id={`slider-${s.id}`}
              type="range"
              min={0}
              max={100}
              value={s.muted ? 0 : Math.round(s.vol * 100)}
              class="hh-range"
              onInput={(ev) => s.onVol(Number((ev.currentTarget as HTMLInputElement).value) / 100)}
            />
          </div>
        ))}
      </div>

      {/* Difficulty, Speed, HUD Visibility & Trackpad */}
      <div class="hh-setting-group">
        <div class="hh-section-label">Gameplay &amp; Display</div>
        <div class="hh-sub-label">Simulation Speed</div>
        <div class="hh-segmented">
          {([1, 2, 3] as const).map((spd) => (
            <button
              key={spd}
              type="button"
              class={time.speed === spd ? 'hh-seg-btn hh-num is-active' : 'hh-seg-btn hh-num'}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onDispatch({ type: 'SET_TIME_CONTROL', speed: spd });
              }}
            >
              {spd}× Speed
            </button>
          ))}
        </div>

        <div class="hh-sub-label">Difficulty</div>
        <div class="hh-segmented">
          {Object.values(content.difficulties).map((d) => (
            <button
              key={d.id}
              type="button"
              class={time.difficulty === d.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              title={d.description}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onDispatch({ type: 'SET_DIFFICULTY', difficulty: d.id });
              }}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div class="hh-sub-label">HUD Visibility</div>
        <div class="hh-segmented">
          {OPACITY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              class={prefs.hudOpacity === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                if (opt.id === 'photo') store.setPhotoMode(true);
                else store.setPhotoMode(false);
                callbacks.onUpdatePrefs({ hudOpacity: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div class="hh-sub-label">Trackpad Wheel Gesture</div>
        <div class="hh-segmented">
          {(
            [
              { id: 'auto', label: '2-Finger Pan + Pinch' },
              { id: 'zoom', label: 'Wheel Zoom' },
            ] as readonly { id: TrackpadMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              class={prefs.trackpadMode === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onUpdatePrefs({ trackpadMode: opt.id });
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Portable HH5 Save Export & HH1–HH5 Import (Explicit <label> fixes A11Y-7/8!) */}
      <div class="hh-setting-group">
        <label class="hh-section-label" for="hh-savecode-input">
          Portable Island Save Code (HH5 / HH4 / HH3 / HH2 / HH1)
        </label>
        <textarea
          id="hh-savecode-input"
          class="hh-savecode-input"
          aria-label="Portable island save code"
          rows={3}
          placeholder="HH5.<crc>.<compressed-island> or paste HH1–HH5 save code…"
          value={saveCode}
          onInput={(ev) => setSaveCode((ev.currentTarget as HTMLTextAreaElement).value)}
        />
        <div class="hh-btn-row">
          <button
            type="button"
            class="hh-btn hh-btn--secondary hh-btn--sm"
            onClick={() => {
              callbacks.onUiClick();
              void callbacks.onExportSaveCode().then((code) => {
                setSaveCode(code);
                setSaveStatus('Exported HH5 save code and copied to clipboard.');
              });
            }}
          >
            <Download size={14} />
            Export HH5
          </button>

          <button
            type="button"
            class="hh-btn hh-btn--primary hh-btn--sm"
            disabled={saveCode.trim().length < 8}
            onClick={() => {
              callbacks.onUiClick();
              void callbacks.onImportSaveCode(saveCode.trim()).then((ok) => {
                setSaveStatus(
                  ok
                    ? 'Island restored successfully!'
                    : 'Could not parse save code — check that the full HH1–HH5 string was copied.',
                );
              });
            }}
          >
            <Upload size={14} />
            Import Save
          </button>
        </div>
        {saveStatus && <p class="hh-muted-note">{saveStatus}</p>}
      </div>

      {/* Return to Title / Reset Homestead */}
      <div class="hh-btn-row">
        <button
          type="button"
          class="hh-btn hh-btn--secondary hh-btn--sm"
          onClick={() => {
            callbacks.onUiClick();
            store.setTitleVisible(true);
          }}
        >
          Title Screen
        </button>

        <button
          type="button"
          class={resetArmed ? 'hh-btn hh-btn--danger hh-btn--sm' : 'hh-btn hh-btn--secondary hh-btn--sm'}
          onClick={() => {
            callbacks.onUiClick();
            if (!resetArmed) {
              setResetArmed(true);
              return;
            }
            setResetArmed(false);
            callbacks.onResetSave();
          }}
        >
          <Trash2 size={14} />
          {resetArmed ? 'Confirm Reset Homestead' : 'Reset Homestead'}
        </button>
      </div>
    </div>
  );
}
