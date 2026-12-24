import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { RenderQualityPreset } from '../../core/types.ts';
import type { HudOpacityMode, TrackpadMode, UiScalePref } from '../../platform/types.ts';
import { renderQualityToLegacyTier } from '../../platform/viewport.ts';
import { useHud } from '../context.ts';
import {
  Download,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from '../icons/GameIcons.tsx';

const QUALITY_PRESETS: readonly {
  readonly id: RenderQualityPreset;
  readonly label: string;
  readonly sub: string;
}[] = [
  { id: 'ultra', label: 'Ultra', sub: 'Full shadows, lush grass & bloom' },
  { id: 'high', label: 'High', sub: 'Crisp shadows & storybook bloom' },
  { id: 'balanced', label: 'Balanced', sub: 'Smooth 60 FPS on laptops & tablets' },
  { id: 'battery', label: 'Battery Saver', sub: 'Lightweight low-power mobile mode' },
];

const SCALE_OPTIONS: readonly { id: UiScalePref; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: '100', label: '100%' },
  { id: '115', label: '115%' },
  { id: '130', label: '130%' },
  { id: '160', label: '160% TV' },
];

const OPACITY_OPTIONS: readonly { id: HudOpacityMode; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'photo', label: 'Photo' },
];

/**
 * Settings & Portable HH4 Save Drawer.
 *
 * Rev 4.0 fixes:
 * - Player-friendly Quality Selector (`Ultra / High / Balanced / Battery Saver` — ZERO `1024²/768²` jargon!).
 * - Reactive Preact sliders (Master / Music / SFX / Ambience & Weather) that never lose drag focus.
 * - Portable `HH4.` Save Export & `HH1/2/3/4` Import.
 */
export function SettingsPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const prefs = store.prefsSignal.value;
  const time = store.timeSignal.value;
  const worldMeta = store.worldMetaSignal.value;

  const [saveCode, setSaveCode] = useState('');
  const [saveStatus, setSaveStatus] = useState('');
  const [resetArmed, setResetArmed] = useState(false);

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

  return (
    <div class="hh-panel-stack" data-testid="settings-panel">
      {/* Island Info */}
      <div class="hh-panel-summary">
        <span class="hh-tag hh-tag--gold">Seed: {worldMeta.worldSeed}</span>
        <span class="hh-tag hh-num">
          {worldMeta.mapSize}×{worldMeta.mapSize}
        </span>
      </div>

      {/* Graphics Quality (Player-Friendly Presets — Zero Texel Jargon!) */}
      <div class="hh-setting-group">
        <div class="hh-section-label">3D Visual Quality</div>
        <div class="hh-quality-grid">
          {QUALITY_PRESETS.map((q) => (
            <button
              key={q.id}
              type="button"
              data-quality={q.id}
              class={prefs.renderQuality === q.id ? 'hh-quality-btn is-active' : 'hh-quality-btn'}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onUpdatePrefs({
                  renderQuality: q.id,
                  qualityTier: renderQualityToLegacyTier(q.id),
                });
              }}
            >
              <strong>{q.label}</strong>
              <span>{q.sub}</span>
            </button>
          ))}
        </div>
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
              class="hh-icon-btn hh-icon-btn--xs"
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
              label: 'Music (Kalimba & Waltz)',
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
              label: 'Weather, Surf & Caverns',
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
                class="hh-icon-btn hh-icon-btn--xs"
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

      {/* Difficulty, Speed & Cozy Mode */}
      <div class="hh-setting-group">
        <div class="hh-section-label">Difficulty &amp; Cozy Mode</div>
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

        <label class="hh-toggle-row">
          <div>
            <strong>Peaceful Eternal Autumn</strong>
            <div class="hh-muted-note">Keep Sea-Fog offshore for pure cozy town life &amp; exploration.</div>
          </div>
          <input
            type="checkbox"
            checked={time.peacefulMode}
            onChange={(ev) => {
              callbacks.onUiClick();
              callbacks.onDispatch({
                type: 'SET_PEACEFUL_MODE',
                enabled: (ev.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </label>
      </div>

      {/* Multi-OLED Display, Trackpad & Accessibility */}
      <div class="hh-setting-group">
        <div class="hh-section-label">Multi-OLED Display &amp; Input</div>

        <div class="hh-sub-label">UI Scale (Auto scales to 160% on 4K TV)</div>
        <div class="hh-segmented">
          {SCALE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              class={prefs.uiScalePref === opt.id ? 'hh-seg-btn is-active' : 'hh-seg-btn'}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onUpdatePrefs({ uiScalePref: opt.id });
              }}
            >
              {opt.label}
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

        <label class="hh-toggle-row">
          <div>
            <strong>Reduced Motion</strong>
            <div class="hh-muted-note">Uses instant cavern crossfades and gentler camera motion.</div>
          </div>
          <input
            type="checkbox"
            checked={prefs.reducedMotion}
            onChange={(ev) => {
              callbacks.onUiClick();
              callbacks.onUpdatePrefs({
                reducedMotion: (ev.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </label>
      </div>

      {/* Portable HH4 Save Export & HH1/2/3/4 Import */}
      <div class="hh-setting-group">
        <div class="hh-section-label">Portable Island Save Code (HH4 / HH3 / HH2 / HH1)</div>
        <textarea
          class="hh-savecode-input"
          rows={3}
          placeholder="HH4.<crc>.<compressed-island> or paste HH1/HH2/HH3/HH4 save code…"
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
                setSaveStatus('Exported HH4 save code and copied to clipboard.');
              });
            }}
          >
            <Download size={14} />
            Export HH4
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
                    : 'Could not parse save code — check that the full HH1/HH2/HH3/HH4 string was copied.',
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
