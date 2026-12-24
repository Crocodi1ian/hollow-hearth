import type { ContentRegistries } from '../content/registry.ts';
import type { MapSizePreset, StartPreset } from '../core/types.ts';
import type { HudActionCallbacks, UserPrefs } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import { sanitizeSeedInput, type UiStore } from './store.ts';

const MAP_SIZE_CARDS: readonly {
  size: MapSizePreset;
  title: string;
  sub: string;
}[] = [
  { size: 64, title: '64×64 Cozy Cove', sub: 'Snug island · brisk reclamation' },
  { size: 80, title: '80×80 Standard Isle', sub: 'Balanced 7-biome township (Default)' },
  { size: 96, title: '96×96 Grand Isle', sub: 'Expansive archipelago · grand town' },
];

const START_PRESET_CARDS: readonly {
  preset: StartPreset;
  icon: string;
  title: string;
  sub: string;
}[] = [
  {
    preset: 'lone_cabin',
    icon: '🏡',
    title: 'Day 1 Lone Cabin',
    sub: 'Guided opening clearing with Crooked Cabin, Bramble & your first pumpkin.',
  },
  {
    preset: 'quick_hamlet',
    icon: '🏘️',
    title: 'Quick Start Hamlet',
    sub: 'Skip Day-1 intro: starts with Cottage, Lumber Mill, Beacon, Barnaby & Pippa!',
  },
];

export class TitleOverlayView {
  readonly element: HTMLDivElement;
  private readonly modalBackdropEl: HTMLDivElement;
  private readonly modalCardEl: HTMLDivElement;
  private readonly ctaStackEl: HTMLDivElement;
  private readonly musicBtn: HTMLButtonElement;
  private readonly sfxBtn: HTMLButtonElement;
  private seedInputEl: HTMLInputElement | null = null;

  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;

  private currentPrefs: UserPrefs | null = null;
  private lastCtaKey = '';
  private lastModalKey = '';

  constructor(
    shellEl: HTMLElement,
    content: ContentRegistries,
    store: UiStore,
    callbacks: HudActionCallbacks,
  ) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-title-overlay hh-interactive';
    this.element.setAttribute('role', 'region');
    this.element.setAttribute('aria-label', 'Hollow Hearth Title Screen');

    const art = document.createElement('img');
    art.className = 'hh-title-art';
    art.src = './art/title-hero.jpg';
    art.alt = 'Hollow Hearth cozy Halloween cabin in an autumn twilight forest';
    art.decoding = 'async';

    const scrim = document.createElement('div');
    scrim.className = 'hh-title-scrim';

    // Top Audio Bar
    const topBar = document.createElement('div');
    topBar.className = 'hh-title-top';
    const audioRow = document.createElement('div');
    audioRow.className = 'hh-title-audio';

    this.musicBtn = document.createElement('button');
    this.musicBtn.type = 'button';
    this.musicBtn.className = 'hh-title-pill';
    this.musicBtn.textContent = '🎵 Music';
    this.musicBtn.addEventListener('click', () => {
      if (!this.currentPrefs) return;
      this.callbacks.onUiClick();
      this.callbacks.onUpdatePrefs({
        audio: { ...this.currentPrefs.audio, musicMuted: !this.currentPrefs.audio.musicMuted },
      });
    });

    this.sfxBtn = document.createElement('button');
    this.sfxBtn.type = 'button';
    this.sfxBtn.className = 'hh-title-pill';
    this.sfxBtn.textContent = '🔔 SFX';
    this.sfxBtn.addEventListener('click', () => {
      if (!this.currentPrefs) return;
      this.callbacks.onUiClick();
      this.callbacks.onUpdatePrefs({
        audio: { ...this.currentPrefs.audio, sfxMuted: !this.currentPrefs.audio.sfxMuted },
      });
    });

    audioRow.append(this.musicBtn, this.sfxBtn);
    topBar.appendChild(audioRow);

    // Main Crest + Buttons Column
    const heroCol = document.createElement('div');
    heroCol.className = 'hh-title-hero-col';

    const crest = document.createElement('div');
    crest.className = 'hh-title-crest';

    const kicker = document.createElement('div');
    kicker.className = 'hh-title-kicker';
    kicker.textContent = 'REV 3.0 · OPEN-ISLAND HALLOWEEN LIFE-SIM';

    const logo = document.createElement('h1');
    logo.className = 'hh-title-logo';
    logo.textContent = 'Hollow Hearth';

    const divider = document.createElement('div');
    divider.className = 'hh-title-divider';
    divider.textContent = '🎃';

    const tagline = document.createElement('p');
    tagline.className = 'hh-title-tagline';
    tagline.textContent =
      'Push back ancient island miasma, grow a bustling autumn township of villagers & companions, and hold the rolling Sea-Fog at bay.';

    crest.append(kicker, logo, divider, tagline);

    this.ctaStackEl = document.createElement('div');
    this.ctaStackEl.className = 'hh-title-bottom';

    heroCol.append(crest, this.ctaStackEl);

    // New Island Setup Modal
    this.modalBackdropEl = document.createElement('div');
    this.modalBackdropEl.className = 'hh-modal-backdrop hh-interactive is-hidden';
    this.modalBackdropEl.setAttribute('role', 'dialog');
    this.modalBackdropEl.setAttribute('aria-modal', 'true');
    this.modalBackdropEl.setAttribute('aria-label', 'New Island Setup');
    this.modalBackdropEl.addEventListener('pointerdown', (ev) => {
      if (ev.target === this.modalBackdropEl) {
        this.callbacks.onUiClick();
        this.store.setNewIslandModalOpen(false);
      }
    });

    this.modalCardEl = document.createElement('div');
    this.modalCardEl.className = 'hh-new-island-card';
    this.modalBackdropEl.appendChild(this.modalCardEl);

    this.element.append(art, scrim, topBar, heroCol);
    shellEl.append(this.element, this.modalBackdropEl);
  }

  getModalElement(): HTMLElement {
    return this.modalBackdropEl;
  }

  setPrefs(prefs: UserPrefs): void {
    this.currentPrefs = prefs;
    this.musicBtn.classList.toggle('is-muted', prefs.audio.musicMuted);
    this.musicBtn.textContent = prefs.audio.musicMuted ? '🔇 Music' : '🎵 Music';
    this.sfxBtn.classList.toggle('is-muted', prefs.audio.sfxMuted);
    this.sfxBtn.textContent = prefs.audio.sfxMuted ? '🔇 SFX' : '🔔 SFX';
  }

  sync(vm: UiViewModel | null, hasSavedGame: boolean): void {
    const ui = this.store.getState();
    this.element.classList.toggle('is-hidden', !ui.showTitle);
    this.modalBackdropEl.classList.toggle('is-hidden', !ui.newIslandModalOpen);

    if (ui.showTitle) {
      const ctaKey = `${hasSavedGame}:${vm?.day ?? 0}:${Math.round(vm?.reclaimedPct ?? 0)}:${vm?.worldSeed ?? ''}`;
      if (ctaKey !== this.lastCtaKey) {
        this.lastCtaKey = ctaKey;
        this.renderCtas(vm, hasSavedGame);
      }
    }

    if (ui.newIslandModalOpen) {
      const draft = this.store.getNewIslandDraft();
      const mKey = `${draft.mapSize}|${draft.difficulty}|${draft.peacefulMode}|${draft.startPreset}`;
      if (mKey !== this.lastModalKey) {
        this.lastModalKey = mKey;
        this.renderNewIslandModal();
      } else if (
        this.seedInputEl &&
        document.activeElement !== this.seedInputEl &&
        this.seedInputEl.value !== draft.seed
      ) {
        this.seedInputEl.value = draft.seed;
      }
    }
  }

  private renderCtas(vm: UiViewModel | null, hasSavedGame: boolean): void {
    this.ctaStackEl.replaceChildren();

    if (hasSavedGame) {
      const contBtn = document.createElement('button');
      contBtn.type = 'button';
      contBtn.className = 'hh-btn hh-title-cta hh-title-cta--primary';
      const mainLine = document.createElement('span');
      mainLine.textContent = '🔥 Continue Homestead';
      const subLine = document.createElement('span');
      subLine.className = 'hh-title-save-sub';
      subLine.textContent = vm
        ? `Day ${vm.day} · ${Math.round(vm.reclaimedPct)}% Reclaimed · ${vm.worldSeed}`
        : 'Resume your saved island';
      contBtn.append(mainLine, subLine);
      contBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.setTitleVisible(false);
        this.callbacks.onContinueSave();
      });
      this.ctaStackEl.appendChild(contBtn);
    }

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = hasSavedGame
      ? 'hh-btn hh-title-cta hh-title-cta--secondary'
      : 'hh-btn hh-title-cta hh-title-cta--primary';
    newBtn.textContent = hasSavedGame ? '🏝️ New Island Setup' : '🔥 Begin Your Island';
    newBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.setNewIslandModalOpen(true);
    });
    this.ctaStackEl.appendChild(newBtn);
  }

  private renderNewIslandModal(): void {
    const draft = this.store.getNewIslandDraft();
    this.modalCardEl.replaceChildren();

    const head = document.createElement('div');
    head.className = 'hh-modal-head';
    const title = document.createElement('h2');
    title.className = 'hh-modal-title';
    title.textContent = '🏝️ New Island Setup';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'hh-sheet-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close New Island Setup');
    close.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.setNewIslandModalOpen(false);
    });
    head.append(title, close);
    this.modalCardEl.appendChild(head);

    // 1. Island Size
    const sizeSec = this.createSection('Island Size');
    const sizeGrid = document.createElement('div');
    sizeGrid.className = 'hh-setup-grid-3';
    for (const opt of MAP_SIZE_CARDS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-setup-choice';
      btn.classList.toggle('is-active', draft.mapSize === opt.size);
      const t = document.createElement('span');
      t.className = 'hh-setup-choice-title';
      t.textContent = opt.title;
      const s = document.createElement('span');
      s.className = 'hh-setup-choice-sub';
      s.textContent = opt.sub;
      btn.append(t, s);
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.updateNewIslandDraft({ mapSize: opt.size });
      });
      sizeGrid.appendChild(btn);
    }
    sizeSec.appendChild(sizeGrid);
    this.modalCardEl.appendChild(sizeSec);

    // 2. Custom Seed + Dice Randomizer
    const seedSec = this.createSection('Island Seed');
    const seedRow = document.createElement('div');
    seedRow.className = 'hh-seed-input-row';

    const seedInput = document.createElement('input');
    seedInput.type = 'text';
    seedInput.className = 'hh-text-input';
    seedInput.maxLength = 28;
    seedInput.value = draft.seed;
    seedInput.placeholder = 'AUTUMN-COVE-303';
    seedInput.setAttribute('aria-label', 'Custom Island Seed');
    seedInput.addEventListener('input', () => {
      this.store.updateNewIslandDraft({ seed: seedInput.value });
    });
    this.seedInputEl = seedInput;

    const diceBtn = document.createElement('button');
    diceBtn.type = 'button';
    diceBtn.className = 'hh-btn hh-btn--secondary hh-dice-btn';
    diceBtn.textContent = '🎲 Roll';
    diceBtn.title = 'Roll a random Halloween island seed';
    diceBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      const next = this.store.randomizeNewIslandSeed();
      seedInput.value = next;
    });

    seedRow.append(seedInput, diceBtn);
    seedSec.appendChild(seedRow);
    this.modalCardEl.appendChild(seedSec);

    // 3. Difficulty & Peaceful Toggle (from DEFAULT_CONTENT.difficulties!)
    const diffSec = this.createSection('Night Intensity & Pace');
    const diffGrid = document.createElement('div');
    diffGrid.className = 'hh-setup-grid-3';
    for (const dDef of Object.values(this.content.difficulties)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-setup-choice';
      btn.classList.toggle('is-active', draft.difficulty === dDef.id && !draft.peacefulMode);
      const t = document.createElement('span');
      t.className = 'hh-setup-choice-title';
      t.textContent = dDef.label;
      const s = document.createElement('span');
      s.className = 'hh-setup-choice-sub';
      s.textContent = dDef.description;
      btn.append(t, s);
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.updateNewIslandDraft({ difficulty: dDef.id, peacefulMode: false });
      });
      diffGrid.appendChild(btn);
    }

    const peaceToggle = document.createElement('button');
    peaceToggle.type = 'button';
    peaceToggle.className = 'hh-toggle-row';
    const peaceTxt = document.createElement('div');
    peaceTxt.className = 'hh-toggle-text';
    const peaceTitle = document.createElement('span');
    peaceTitle.className = 'hh-toggle-title';
    peaceTitle.textContent = '🍂 Peaceful Eternal Autumn';
    const peaceSub = document.createElement('span');
    peaceSub.className = 'hh-toggle-sub';
    peaceSub.textContent = this.content.moonModifiers.peaceful_autumn.description;
    peaceTxt.append(peaceTitle, peaceSub);
    const peacePill = document.createElement('span');
    peacePill.className = draft.peacefulMode ? 'hh-toggle-pill' : 'hh-toggle-pill is-off';
    peacePill.textContent = draft.peacefulMode ? 'ON' : 'OFF';
    peaceToggle.append(peaceTxt, peacePill);
    peaceToggle.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.updateNewIslandDraft({ peacefulMode: !draft.peacefulMode });
    });

    diffSec.append(diffGrid, peaceToggle);
    this.modalCardEl.appendChild(diffSec);

    // 4. Starting Preset
    const startSec = this.createSection('Starting Homestead');
    const startGrid = document.createElement('div');
    startGrid.className = 'hh-setup-grid-2';
    for (const sp of START_PRESET_CARDS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-setup-choice';
      btn.classList.toggle('is-active', draft.startPreset === sp.preset);
      const t = document.createElement('span');
      t.className = 'hh-setup-choice-title';
      t.textContent = `${sp.icon} ${sp.title}`;
      const s = document.createElement('span');
      s.className = 'hh-setup-choice-sub';
      s.textContent = sp.sub;
      btn.append(t, s);
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.updateNewIslandDraft({ startPreset: sp.preset });
      });
      startGrid.appendChild(btn);
    }
    startSec.appendChild(startGrid);
    this.modalCardEl.appendChild(startSec);

    // Footer Actions
    const foot = document.createElement('div');
    foot.className = 'hh-modal-footer';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'hh-btn hh-btn--secondary';
    backBtn.textContent = '← Back';
    backBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.setNewIslandModalOpen(false);
    });

    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.className = 'hh-btn hh-btn--primary';
    launchBtn.textContent = '🔥 Set Sail & Begin';
    launchBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      const cleaned = sanitizeSeedInput(this.store.getNewIslandDraft().seed);
      this.store.updateNewIslandDraft({ seed: cleaned });
      const opts = this.store.toNewGameOptions();
      this.store.setNewIslandModalOpen(false);
      this.store.setTitleVisible(false);
      this.callbacks.onNewIsland(opts);
    });

    foot.append(backBtn, launchBtn);
    this.modalCardEl.appendChild(foot);
  }

  private createSection(heading: string): HTMLDivElement {
    const sec = document.createElement('div');
    sec.className = 'hh-setup-section';
    const lbl = document.createElement('div');
    lbl.className = 'hh-section-label';
    lbl.textContent = heading;
    sec.appendChild(lbl);
    return sec;
  }
}
