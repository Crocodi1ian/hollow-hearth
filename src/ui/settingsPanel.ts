import type { ContentRegistries } from '../content/registry.ts';
import type {
  HudActionCallbacks,
  HudOpacityMode,
  QualityTier,
  TrackpadMode,
  UiScalePref,
  UserPrefs,
} from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import type { UiStore } from './store.ts';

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

interface PersistentAudioSlider {
  readonly row: HTMLDivElement;
  readonly slider: HTMLInputElement;
  readonly valEl: HTMLSpanElement;
  readonly muteBtn: HTMLButtonElement;
}

export class SettingsPanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;

  private readonly musicSlider: PersistentAudioSlider;
  private readonly sfxSlider: PersistentAudioSlider;
  private readonly ambienceSlider: PersistentAudioSlider;
  private readonly saveTextareaEl: HTMLTextAreaElement;
  private readonly saveStatusEl: HTMLDivElement;

  private prefs: UserPrefs = {
    qualityTier: 'desktop-rich',
    uiScalePref: 'auto',
    trackpadMode: 'auto',
    reducedMotion: false,
    hudOpacity: 'full',
    audio: {
      musicMuted: false,
      sfxMuted: false,
      ambienceMuted: false,
      musicVolume: 0.7,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
    },
  };

  private lastVm: UiViewModel | null = null;
  private saveCodeText = '';
  private saveStatusMsg = '';
  private resetArmed = false;
  private lastKey = '';

  constructor(content: ContentRegistries, store: UiStore, callbacks: HudActionCallbacks) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-settings-panel';

    // Persistent interactive controls so slider drags & textarea edits NEVER lose focus/DOM nodes!
    this.musicSlider = this.createPersistentAudioSlider(
      'Music (Kalimba & Waltz)',
      (vol) => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, musicVolume: vol, musicMuted: vol === 0 },
        });
      },
      () => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, musicMuted: !this.prefs.audio.musicMuted },
        });
      },
    );

    this.sfxSlider = this.createPersistentAudioSlider(
      'Sound Effects (Chimes & Pets)',
      (vol) => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, sfxVolume: vol, sfxMuted: vol === 0 },
        });
      },
      () => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, sfxMuted: !this.prefs.audio.sfxMuted },
        });
      },
    );

    this.ambienceSlider = this.createPersistentAudioSlider(
      'Nature Ambience (Surf & Hearth)',
      (vol) => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, ambienceVolume: vol, ambienceMuted: vol === 0 },
        });
      },
      () => {
        this.callbacks.onUpdatePrefs({
          audio: { ...this.prefs.audio, ambienceMuted: !this.prefs.audio.ambienceMuted },
        });
      },
    );

    this.saveTextareaEl = document.createElement('textarea');
    this.saveTextareaEl.className = 'hh-savecode-input';
    this.saveTextareaEl.placeholder = 'HH3.<checksum>.<compressed-island-data>…';
    this.saveTextareaEl.addEventListener('input', () => {
      this.saveCodeText = this.saveTextareaEl.value;
    });

    this.saveStatusEl = document.createElement('div');
    this.saveStatusEl.className = 'hh-muted-note is-hidden';
  }

  setPrefs(prefs: UserPrefs): void {
    const structuralChanged =
      prefs.qualityTier !== this.prefs.qualityTier ||
      prefs.uiScalePref !== this.prefs.uiScalePref ||
      prefs.trackpadMode !== this.prefs.trackpadMode ||
      prefs.reducedMotion !== this.prefs.reducedMotion ||
      prefs.hudOpacity !== this.prefs.hudOpacity;

    this.prefs = {
      ...prefs,
      audio: { ...prefs.audio },
    };

    // Always update audio sliders in-place so dragging never tears down DOM!
    this.syncAudioWidgets();

    if (structuralChanged && this.lastVm) {
      this.lastKey = '';
      this.sync(this.lastVm);
    }
  }

  sync(vm: UiViewModel): void {
    this.lastVm = vm;
    const p = this.prefs;

    // Update persistent widgets in-place on every sync
    this.syncAudioWidgets();
    this.syncSaveStatusWidget();

    // Structural key intentionally excludes audio volumes/mutes (updated in-place!)
    const key = [
      vm.difficulty,
      vm.peacefulMode,
      vm.worldSeed,
      vm.mapSize,
      p.qualityTier,
      p.uiScalePref,
      p.trackpadMode,
      p.reducedMotion,
      p.hudOpacity,
      this.resetArmed,
    ].join('|');

    if (key === this.lastKey) return;

    // Never tear down DOM while user is actively dragging a slider or editing save code
    if (this.hasActiveProtectedInput()) {
      return;
    }

    this.lastKey = key;
    this.element.replaceChildren();

    // Island info tag
    const metaBar = document.createElement('div');
    metaBar.className = 'hh-panel-summary';
    const seedTag = document.createElement('span');
    seedTag.className = 'hh-tag hh-tag--gold';
    seedTag.textContent = `🏝️ Seed: ${vm.worldSeed}`;
    const sizeTag = document.createElement('span');
    sizeTag.className = 'hh-tag';
    sizeTag.textContent = `${vm.mapSize}×${vm.mapSize}`;
    metaBar.append(seedTag, sizeTag);
    this.element.appendChild(metaBar);

    // ─── GAMEPLAY DIFFICULTY & PEACEFUL MODE ─────────────────────────────
    this.appendHeading('🌙 Difficulty & Cozy Mode');

    const diffRow = document.createElement('div');
    diffRow.className = 'hh-segmented';
    for (const dDef of Object.values(this.content.difficulties)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-seg-btn';
      btn.classList.toggle('is-active', vm.difficulty === dDef.id);
      btn.title = dDef.description;
      btn.textContent = dDef.label;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'SET_DIFFICULTY', difficulty: dDef.id });
      });
      diffRow.appendChild(btn);
    }
    this.element.appendChild(diffRow);

    this.element.appendChild(
      this.makeToggleRow(
        '🍂 Peaceful Eternal Autumn',
        this.content.moonModifiers.peaceful_autumn.description,
        vm.peacefulMode,
        () => {
          this.callbacks.onDispatch({ type: 'SET_PEACEFUL_MODE', enabled: !vm.peacefulMode });
        },
      ),
    );

    // ─── DISPLAY & MULTI-OLED SCALING ────────────────────────────────────
    this.appendHeading('🖥️ Display & Multi-OLED Scaling');

    const scaleGroup = document.createElement('div');
    scaleGroup.className = 'hh-setting-block';
    const scaleLbl = document.createElement('div');
    scaleLbl.className = 'hh-toggle-title';
    scaleLbl.textContent = 'UI Scale (Auto scales to 160% on 4K TV)';
    const scaleSeg = document.createElement('div');
    scaleSeg.className = 'hh-segmented';
    for (const opt of SCALE_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-seg-btn';
      btn.classList.toggle('is-active', p.uiScalePref === opt.id);
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onUpdatePrefs({ uiScalePref: opt.id });
      });
      scaleSeg.appendChild(btn);
    }
    scaleGroup.append(scaleLbl, scaleSeg);
    this.element.appendChild(scaleGroup);

    const qualGroup = document.createElement('div');
    qualGroup.className = 'hh-setting-block';
    const qualLbl = document.createElement('div');
    qualLbl.className = 'hh-toggle-title';
    qualLbl.textContent = 'Render Quality';
    const qualSeg = document.createElement('div');
    qualSeg.className = 'hh-segmented';
    const quals: readonly { id: QualityTier; label: string }[] = [
      { id: 'desktop-rich', label: 'Desktop Rich (1024²)' },
      { id: 'mobile-crisp', label: 'Mobile Crisp (768²)' },
    ];
    for (const q of quals) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-seg-btn';
      btn.classList.toggle('is-active', p.qualityTier === q.id);
      btn.textContent = q.label;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onUpdatePrefs({ qualityTier: q.id });
      });
      qualSeg.appendChild(btn);
    }
    qualGroup.append(qualLbl, qualSeg);
    this.element.appendChild(qualGroup);

    const opGroup = document.createElement('div');
    opGroup.className = 'hh-setting-block';
    const opLbl = document.createElement('div');
    opLbl.className = 'hh-toggle-title';
    opLbl.textContent = 'HUD Opacity';
    const opSeg = document.createElement('div');
    opSeg.className = 'hh-segmented';
    for (const opt of OPACITY_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-seg-btn';
      btn.classList.toggle('is-active', p.hudOpacity === opt.id);
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onUpdatePrefs({ hudOpacity: opt.id });
        this.store.setPhotoMode(opt.id === 'photo');
      });
      opSeg.appendChild(btn);
    }
    opGroup.append(opLbl, opSeg);
    this.element.appendChild(opGroup);

    this.element.appendChild(
      this.makeToggleRow(
        '🖱️ Trackpad Mode',
        p.trackpadMode === 'auto'
          ? 'Two-finger pan + Ctrl/Pinch zoom (Laptop Friendly)'
          : 'Wheel zooms directly (Classic Mouse)',
        p.trackpadMode === 'auto',
        () => {
          const next: TrackpadMode = p.trackpadMode === 'auto' ? 'zoom' : 'auto';
          this.callbacks.onUpdatePrefs({ trackpadMode: next });
        },
        p.trackpadMode === 'auto' ? 'PAN+PINCH' : 'ZOOM',
      ),
    );

    this.element.appendChild(
      this.makeToggleRow(
        '🌿 Reduced Motion',
        'Calms drifting fog wisps, camera shakes, and HUD transitions.',
        p.reducedMotion,
        () => {
          this.callbacks.onUpdatePrefs({ reducedMotion: !p.reducedMotion });
        },
      ),
    );

    // ─── AUDIO MIXER (Persistent DOM nodes!) ─────────────────────────────
    this.appendHeading('🎵 Cozy Audio Mixer');
    this.element.append(
      this.musicSlider.row,
      this.sfxSlider.row,
      this.ambienceSlider.row,
    );

    // ─── PORTABLE HH3. SAVE CODE (Persistent textarea & status!) ─────────
    this.appendHeading('💾 HH3. Portable Save Code');

    const saveCard = document.createElement('div');
    saveCard.className = 'hh-setting-block';

    const saveDesc = document.createElement('div');
    saveDesc.className = 'hh-savecode-desc';
    saveDesc.textContent =
      'Copy a compressed HH3. code to move your island across devices, or paste any HH3./HH2:/HH1: code to restore.';

    if (document.activeElement !== this.saveTextareaEl) {
      this.saveTextareaEl.value = this.saveCodeText;
    }

    const saveBtnRow = document.createElement('div');
    saveBtnRow.className = 'hh-btn-row';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    copyBtn.textContent = '📋 Copy HH3. Code';
    copyBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      void this.callbacks.onExportSaveCode().then((code) => {
        this.saveCodeText = code;
        this.saveTextareaEl.value = code;
        this.saveStatusMsg = code
          ? `Exported ${code.length} chars! Ready to paste anywhere.`
          : 'Could not export save code.';
        this.syncSaveStatusWidget();
      });
    });

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    loadBtn.textContent = '📥 Load Save Code';
    loadBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      const raw = this.saveTextareaEl.value.trim();
      if (!raw) {
        this.saveStatusMsg = 'Paste a save code above first.';
        this.syncSaveStatusWidget();
        return;
      }
      void this.callbacks.onImportSaveCode(raw).then((ok) => {
        this.saveStatusMsg = ok
          ? 'Island save restored cleanly!'
          : 'Invalid or corrupted save code.';
        if (ok) {
          this.saveCodeText = '';
          this.saveTextareaEl.value = '';
          this.store.closeDrawers();
        }
        this.syncSaveStatusWidget();
      });
    });

    saveBtnRow.append(copyBtn, loadBtn);
    saveCard.append(saveDesc, this.saveTextareaEl, saveBtnRow, this.saveStatusEl);
    this.element.appendChild(saveCard);

    // ─── HOMESTEAD UTILITIES ─────────────────────────────────────────────
    this.appendHeading('🏡 Homestead Utilities');

    const actions = document.createElement('div');
    actions.className = 'hh-settings-actions';

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    replayBtn.textContent = '✨ Replay Day-1 Guided Prep';
    replayBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'RESTART_ONBOARDING' });
      this.store.closeDrawers();
    });

    const newIsleBtn = document.createElement('button');
    newIsleBtn.type = 'button';
    newIsleBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    newIsleBtn.textContent = '🏝️ Start a New Procedural Island…';
    newIsleBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.closeDrawers();
      this.store.setNewIslandModalOpen(true);
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = this.resetArmed
      ? 'hh-btn hh-btn--danger hh-btn--sm is-pulsing'
      : 'hh-btn hh-btn--ghost-danger hh-btn--sm';
    resetBtn.textContent = this.resetArmed
      ? '⚠️ Tap Again to Reset Homestead Save'
      : '🗑️ Reset Saved Homestead';
    resetBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.lastKey = '';
        this.sync(vm);
        return;
      }
      this.resetArmed = false;
      this.callbacks.onResetSave();
      this.store.setTitleVisible(true);
    });

    actions.append(replayBtn, newIsleBtn, resetBtn);
    this.element.appendChild(actions);
  }

  private hasActiveProtectedInput(): boolean {
    const active = document.activeElement;
    if (!active || !this.element.contains(active)) return false;
    return (
      active === this.musicSlider.slider ||
      active === this.sfxSlider.slider ||
      active === this.ambienceSlider.slider ||
      active === this.saveTextareaEl
    );
  }

  private syncAudioWidgets(): void {
    const a = this.prefs.audio;
    this.applyAudioWidgetState(this.musicSlider, a.musicVolume, a.musicMuted);
    this.applyAudioWidgetState(this.sfxSlider, a.sfxVolume, a.sfxMuted);
    this.applyAudioWidgetState(this.ambienceSlider, a.ambienceVolume, a.ambienceMuted);
  }

  private applyAudioWidgetState(
    widget: PersistentAudioSlider,
    volume: number,
    muted: boolean,
  ): void {
    const pct = Math.round((muted ? 0 : volume) * 100);
    if (document.activeElement !== widget.slider) {
      widget.slider.value = String(pct);
    }
    widget.valEl.textContent = muted || pct === 0 ? 'Muted' : `${pct}%`;
    widget.muteBtn.textContent = muted ? '🔇' : '🔊';
    widget.muteBtn.title = muted ? 'Unmute' : 'Mute';
  }

  private syncSaveStatusWidget(): void {
    this.saveStatusEl.textContent = this.saveStatusMsg;
    this.saveStatusEl.classList.toggle('is-hidden', this.saveStatusMsg.length === 0);
  }

  private appendHeading(text: string): void {
    const h = document.createElement('div');
    h.className = 'hh-section-label';
    h.textContent = text;
    this.element.appendChild(h);
  }

  private makeToggleRow(
    title: string,
    sub: string,
    active: boolean,
    onToggle: () => void,
    customLabel?: string,
  ): HTMLButtonElement {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'hh-toggle-row';
    const textWrap = document.createElement('div');
    textWrap.className = 'hh-toggle-text';
    const t = document.createElement('span');
    t.className = 'hh-toggle-title';
    t.textContent = title;
    const s = document.createElement('span');
    s.className = 'hh-toggle-sub';
    s.textContent = sub;
    textWrap.append(t, s);

    const pill = document.createElement('span');
    pill.className = active ? 'hh-toggle-pill' : 'hh-toggle-pill is-off';
    pill.textContent = customLabel ?? (active ? 'ON' : 'OFF');

    row.append(textWrap, pill);
    row.addEventListener('click', () => {
      this.callbacks.onUiClick();
      onToggle();
    });
    return row;
  }

  private createPersistentAudioSlider(
    label: string,
    onVolume: (v: number) => void,
    onToggleMute: () => void,
  ): PersistentAudioSlider {
    const row = document.createElement('div');
    row.className = 'hh-slider-row';

    const head = document.createElement('div');
    head.className = 'hh-slider-head';
    const lbl = document.createElement('span');
    lbl.textContent = label;

    const right = document.createElement('div');
    right.className = 'hh-slider-controls';
    const valEl = document.createElement('span');
    valEl.className = 'hh-slider-val';

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'hh-mini-btn';
    muteBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      onToggleMute();
    });
    right.append(valEl, muteBtn);
    head.append(lbl, right);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'hh-slider';
    slider.min = '0';
    slider.max = '100';
    slider.setAttribute('aria-label', label);
    slider.addEventListener('input', () => {
      const next = Number(slider.value) / 100;
      valEl.textContent = next === 0 ? 'Muted' : `${Math.round(next * 100)}%`;
      onVolume(next);
    });

    row.append(head, slider);
    return { row, slider, valEl, muteBtn };
  }
}
