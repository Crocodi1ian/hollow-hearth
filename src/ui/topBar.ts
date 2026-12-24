import type { ContentRegistries } from '../content/registry.ts';
import { formatClockHour } from '../core/clock.ts';
import type { RecipeId, ResourceId, SimSpeed } from '../core/types.ts';
import type { HudActionCallbacks, MinimapMode } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import type { OnboardingGuideView } from './onboardingGuide.ts';
import { formatStarsBar, type UiStore } from './store.ts';

const COMPASS_SHORT: Readonly<Record<string, string>> = {
  north: 'N',
  northeast: 'NE',
  east: 'E',
  southeast: 'SE',
  south: 'S',
  southwest: 'SW',
  west: 'W',
  northwest: 'NW',
};

const MINIMAP_MODES: readonly { id: MinimapMode; label: string; icon: string }[] = [
  { id: 'fog', label: 'Fog', icon: '🌫️' },
  { id: 'biomes', label: 'Biomes', icon: '🗺️' },
  { id: 'town', label: 'Town', icon: '🏘️' },
  { id: 'waves', label: 'Waves', icon: '🌊' },
];

export interface DuskBellUiState {
  readonly enabled: boolean;
  readonly label: string;
  readonly pulsing: boolean;
}

export function getDuskBellUiState(
  vm: Pick<UiViewModel, 'phase' | 'peacefulMode' | 'clockHour' | 'onboarding'>,
): DuskBellUiState {
  const enabled = vm.phase === 'day' || vm.phase === 'dusk';
  let label: string;
  if (vm.phase === 'day') {
    label = vm.peacefulMode ? '🌅 End Day' : '🔔 Dusk';
  } else if (vm.phase === 'dusk') {
    label = vm.peacefulMode ? '🌅 Dawn' : '🌙 Night Now';
  } else if (vm.phase === 'night') {
    label = '🌙 Night';
  } else {
    label = '🌅 Dawn';
  }
  const pulsing =
    enabled &&
    (vm.phase === 'dusk' ||
      (!vm.peacefulMode &&
        (vm.clockHour >= 15.5 || vm.onboarding.step === 'survive_night')));
  return { enabled, label, pulsing };
}

export class TopBarView {
  private readonly topLeftEl: HTMLDivElement;
  private readonly topCenterEl: HTMLDivElement;
  private readonly topRightEl: HTMLDivElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCardEl: HTMLDivElement;
  private readonly minimapModeBtns = new Map<MinimapMode, HTMLButtonElement>();
  private readonly pantryPopoverEl: HTMLDivElement;

  private readonly phaseBtn: HTMLButtonElement;
  private readonly phaseMainEl: HTMLSpanElement;
  private readonly phaseChipEl: HTMLSpanElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly speedBtn: HTMLButtonElement;
  private readonly duskBtn: HTMLButtonElement;
  private readonly vitalBtn: HTMLButtonElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly warmthPillEl: HTMLSpanElement;
  private readonly cozinessBtn: HTMLButtonElement;
  private readonly reclaimedBtn: HTMLButtonElement;
  private readonly waveChipBtn: HTMLButtonElement;
  private readonly bossBarEl: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossHpEl: HTMLSpanElement;
  private readonly bossFillEl: HTMLDivElement;

  private readonly resValueEls = new Map<ResourceId, HTMLSpanElement>();
  private readonly utilTownDotEl: HTMLSpanElement;
  private readonly utilBtns: Record<string, HTMLButtonElement> = {};

  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;

  private pantryOpen = false;
  private lastVm: UiViewModel | null = null;
  private minimapDragging = false;

  private readonly onDocPointerDown = (ev: PointerEvent): void => {
    if (!this.pantryOpen) return;
    const target = ev.target as Node | null;
    if (
      target &&
      !this.pantryPopoverEl.contains(target) &&
      !this.topCenterEl.contains(target)
    ) {
      this.setPantryOpen(false);
    }
  };

  constructor(
    hudLayer: HTMLElement,
    content: ContentRegistries,
    store: UiStore,
    callbacks: HudActionCallbacks,
    onboardingGuide: OnboardingGuideView,
  ) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;

    // ─── TOP-LEFT CLUSTER ────────────────────────────────────────────────
    this.topLeftEl = document.createElement('div');
    this.topLeftEl.className = 'hh-top-left';

    const row1 = document.createElement('div');
    row1.className = 'hh-top-left-row';

    this.phaseBtn = document.createElement('button');
    this.phaseBtn.type = 'button';
    this.phaseBtn.className = 'hh-phase-btn hh-pod hh-glass';
    this.phaseBtn.title = 'Click to Pause / Resume time (Space)';
    this.phaseMainEl = document.createElement('span');
    this.phaseMainEl.className = 'hh-phase-main';
    this.phaseChipEl = document.createElement('span');
    this.phaseChipEl.className = 'hh-phase-chip';
    this.phaseBtn.append(this.phaseMainEl, this.phaseChipEl);
    this.phaseBtn.addEventListener('click', () => {
      if (!this.lastVm) return;
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'SET_TIME_CONTROL', paused: !this.lastVm.paused });
    });

    const timeCluster = document.createElement('div');
    timeCluster.className = 'hh-time-cluster hh-pod hh-glass';

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.className = 'hh-time-mini-btn';
    this.pauseBtn.title = 'Pause / Resume (Space)';
    this.pauseBtn.addEventListener('click', () => {
      if (!this.lastVm) return;
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'SET_TIME_CONTROL', paused: !this.lastVm.paused });
    });

    this.speedBtn = document.createElement('button');
    this.speedBtn.type = 'button';
    this.speedBtn.className = 'hh-time-mini-btn';
    this.speedBtn.title = 'Cycle Simulation Speed (1x / 2x / 3x)';
    this.speedBtn.addEventListener('click', () => {
      if (!this.lastVm) return;
      this.callbacks.onUiClick();
      const next: SimSpeed = this.lastVm.speed === 1 ? 2 : this.lastVm.speed === 2 ? 3 : 1;
      this.callbacks.onDispatch({ type: 'SET_TIME_CONTROL', speed: next });
    });

    this.duskBtn = document.createElement('button');
    this.duskBtn.type = 'button';
    this.duskBtn.className = 'hh-dusk-bell-btn';
    this.duskBtn.title = 'Ring Dusk Lantern Bell [N]';
    this.duskBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'RING_DUSK_BELL' });
    });

    timeCluster.append(this.pauseBtn, this.speedBtn, this.duskBtn);

    this.vitalBtn = document.createElement('button');
    this.vitalBtn.type = 'button';
    this.vitalBtn.className = 'hh-vital-btn hh-pod hh-glass';
    this.vitalBtn.title = 'Open Cabin Hearth, Crafting & Shrines [C]';
    const hpBox = document.createElement('div');
    hpBox.className = 'hh-hp-box';
    this.hpTextEl = document.createElement('span');
    this.hpTextEl.className = 'hh-hp-text';
    const hpTrack = document.createElement('div');
    hpTrack.className = 'hh-hp-track';
    this.hpFillEl = document.createElement('div');
    this.hpFillEl.className = 'hh-hp-fill';
    hpTrack.appendChild(this.hpFillEl);
    hpBox.append(this.hpTextEl, hpTrack);
    this.warmthPillEl = document.createElement('span');
    this.warmthPillEl.className = 'hh-warmth-pill';
    this.vitalBtn.append(hpBox, this.warmthPillEl);
    this.vitalBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.toggleDrawer('cabin');
    });

    row1.append(this.phaseBtn, timeCluster, this.vitalBtn);

    const subRow = document.createElement('div');
    subRow.className = 'hh-top-left-sub';

    const statusStrip = document.createElement('div');
    statusStrip.className = 'hh-status-strip';

    this.cozinessBtn = document.createElement('button');
    this.cozinessBtn.type = 'button';
    this.cozinessBtn.className = 'hh-status-pill hh-pod hh-glass';
    this.cozinessBtn.title = 'Town Coziness Rating — Open Town Roster [T]';
    this.cozinessBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.toggleDrawer('town');
    });

    this.reclaimedBtn = document.createElement('button');
    this.reclaimedBtn.type = 'button';
    this.reclaimedBtn.className = 'hh-status-pill hh-pod hh-glass';
    this.reclaimedBtn.title = 'Island Miasma Reclaimed — Open Shrines & Lighthouse [C]';
    this.reclaimedBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.toggleDrawer('cabin');
    });

    this.waveChipBtn = document.createElement('button');
    this.waveChipBtn.type = 'button';
    this.waveChipBtn.className = 'hh-wave-chip hh-pod hh-glass is-hidden';
    this.waveChipBtn.title = 'Toggle Coastal Wave Forecast Overlay';
    this.waveChipBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      const pinned = !this.store.getState().wavePreviewPinned;
      this.store.setWavePreviewPinned(pinned);
    });

    statusStrip.append(this.cozinessBtn, this.reclaimedBtn, this.waveChipBtn);
    subRow.append(statusStrip, onboardingGuide.element);

    this.topLeftEl.append(row1, subRow);

    // ─── TOP-CENTER RESOURCE BAR & PANTRY ────────────────────────────────
    this.topCenterEl = document.createElement('div');
    this.topCenterEl.className = 'hh-top-center';

    const resBar = document.createElement('div');
    resBar.className = 'hh-res-bar hh-pod hh-glass';
    resBar.setAttribute('role', 'region');
    resBar.setAttribute('aria-label', 'Town Resources');

    const primaryResources = content.resources.all().filter((r) => r.hudPrimary);
    for (const rDef of primaryResources) {
      const isProvisions = rDef.id === 'provisions';
      const pill = isProvisions
        ? document.createElement('button')
        : document.createElement('div');
      if (pill instanceof HTMLButtonElement) {
        pill.type = 'button';
      }
      pill.className = isProvisions
        ? 'hh-res-pill hh-res-pill--pantry'
        : 'hh-res-pill';
      pill.title = `${rDef.label}: ${rDef.description}${isProvisions ? ' (Click for Pantry)' : ''}`;

      const icon = document.createElement('span');
      icon.className = 'hh-res-icon';
      icon.textContent = rDef.icon;

      const val = document.createElement('span');
      val.className = 'hh-res-val';
      val.textContent = '0';
      this.resValueEls.set(rDef.id, val);

      pill.append(icon, val);
      if (isProvisions) {
        const caret = document.createElement('span');
        caret.className = 'hh-res-caret';
        caret.textContent = '▾';
        pill.appendChild(caret);
        pill.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.setPantryOpen(!this.pantryOpen);
        });
      }
      resBar.appendChild(pill);
    }

    this.pantryPopoverEl = document.createElement('div');
    this.pantryPopoverEl.className = 'hh-pantry-popover hh-interactive is-hidden';
    this.pantryPopoverEl.setAttribute('role', 'dialog');
    this.pantryPopoverEl.setAttribute('aria-label', 'Town Pantry & Brews');

    this.bossBarEl = document.createElement('div');
    this.bossBarEl.className = 'hh-boss-bar hh-pod is-hidden';
    const bossHead = document.createElement('div');
    bossHead.className = 'hh-boss-header';
    this.bossNameEl = document.createElement('span');
    this.bossNameEl.className = 'hh-boss-name';
    this.bossHpEl = document.createElement('span');
    this.bossHpEl.className = 'hh-boss-hp';
    bossHead.append(this.bossNameEl, this.bossHpEl);
    const bossTrack = document.createElement('div');
    bossTrack.className = 'hh-boss-track';
    this.bossFillEl = document.createElement('div');
    this.bossFillEl.className = 'hh-boss-fill';
    bossTrack.appendChild(this.bossFillEl);
    this.bossBarEl.append(bossHead, bossTrack);

    this.topCenterEl.append(resBar, this.bossBarEl);

    // ─── TOP-RIGHT UTILITIES & MINIMAP ───────────────────────────────────
    this.topRightEl = document.createElement('div');
    this.topRightEl.className = 'hh-top-right';

    const utilRow = document.createElement('div');
    utilRow.className = 'hh-util-row hh-pod';

    const makeIconBtn = (
      id: string,
      icon: string,
      title: string,
      extraClass: string,
      onClick: () => void,
    ): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hh-icon-btn hh-glass ${extraClass}`.trim();
      btn.title = title;
      btn.setAttribute('aria-label', title);
      btn.textContent = icon;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        onClick();
      });
      this.utilBtns[id] = btn;
      return btn;
    };

    const townBtn = makeIconBtn('town', '🏘️', 'Town Roster & Jobs [T]', '', () =>
      this.store.toggleDrawer('town'),
    );
    this.utilTownDotEl = document.createElement('span');
    this.utilTownDotEl.className = 'hh-icon-dot is-hidden';
    townBtn.appendChild(this.utilTownDotEl);

    const petsBtn = makeIconBtn('pets', '🐈', 'Island Companions [P]', '', () =>
      this.store.toggleDrawer('pets'),
    );
    const cabinBtn = makeIconBtn('cabin', '🏡', 'Cabin, Brews & Shrines [C]', '', () =>
      this.store.toggleDrawer('cabin'),
    );
    const guideBtn = makeIconBtn('guide', '📖', 'Island Almanac [G]', 'hh-icon-btn--desktop-guide', () =>
      this.store.toggleDrawer('guide'),
    );
    const photoBtn = makeIconBtn('photo', '📷', 'Photo Mode (Hide HUD)', 'hh-icon-btn--desktop-only', () =>
      this.store.setPhotoMode(!this.store.getState().photoMode),
    );
    const mapBtn = makeIconBtn('minimap', '🗺️', 'Toggle Island Minimap [M]', 'hh-util-btn--map', () =>
      this.store.toggleMinimap(),
    );
    const settingsBtn = makeIconBtn('settings', '⚙️', 'Settings & Save Codes', '', () =>
      this.store.toggleDrawer('settings'),
    );

    const zoomGroup = document.createElement('div');
    zoomGroup.className = 'hh-zoom-group';
    const zoomInBtn = makeIconBtn('zoom_in', '＋', 'Zoom In', 'hh-icon-btn--sm', () =>
      this.callbacks.onZoomStep(1),
    );
    const zoomOutBtn = makeIconBtn('zoom_out', '－', 'Zoom Out', 'hh-icon-btn--sm', () =>
      this.callbacks.onZoomStep(-1),
    );
    const homeCamBtn = makeIconBtn('home_cam', '⌖', 'Center Camera on Cabin [H]', 'hh-icon-btn--sm', () =>
      this.callbacks.onResetCamera(),
    );
    zoomGroup.append(zoomInBtn, zoomOutBtn, homeCamBtn);

    utilRow.append(townBtn, petsBtn, cabinBtn, guideBtn, photoBtn, mapBtn, settingsBtn, zoomGroup);

    this.minimapCardEl = document.createElement('div');
    this.minimapCardEl.className = 'hh-minimap-card hh-pod hh-glass';

    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.className = 'hh-minimap-canvas';
    this.minimapCanvas.width = 160;
    this.minimapCanvas.height = 160;
    this.minimapCanvas.title = 'Click or drag to pan the island';
    this.wireMinimapPointer();

    const modeStrip = document.createElement('div');
    modeStrip.className = 'hh-minimap-modes';
    for (const m of MINIMAP_MODES) {
      const mBtn = document.createElement('button');
      mBtn.type = 'button';
      mBtn.className = 'hh-minimap-mode-btn';
      mBtn.textContent = `${m.icon} ${m.label}`;
      mBtn.title = `Minimap overlay: ${m.label}`;
      mBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.setMinimapMode(m.id);
        this.callbacks.onMinimapModeChange(m.id);
      });
      this.minimapModeBtns.set(m.id, mBtn);
      modeStrip.appendChild(mBtn);
    }

    this.minimapCardEl.append(this.minimapCanvas, modeStrip);
    this.topRightEl.append(utilRow, this.minimapCardEl);

    hudLayer.append(this.topLeftEl, this.topCenterEl, this.topRightEl, this.pantryPopoverEl);
    document.addEventListener('pointerdown', this.onDocPointerDown);
  }

  getMinimapCanvas(): HTMLCanvasElement {
    return this.minimapCanvas;
  }

  sync(vm: UiViewModel): void {
    this.lastVm = vm;
    const uiState = this.store.getState();

    // Clock / Phase / Moon pill
    const phaseIcon =
      vm.phase === 'day'
        ? '☀️'
        : vm.phase === 'dusk'
          ? '🌇'
          : vm.phase === 'night'
            ? '🌙'
            : '🌅';
    const moonDef = this.content.moonModifiers[vm.moonModifier];
    const moonSuffix =
      vm.moonModifier !== 'none' ? ` · ${moonDef.icon}` : vm.isLanternNight ? ' · 🏮' : '';
    this.phaseMainEl.textContent = `${phaseIcon} Day ${vm.day} · ${formatClockHour(vm.clockHour)}${moonSuffix}`;
    this.phaseChipEl.textContent = vm.paused
      ? 'PAUSED'
      : vm.isLanternNight
        ? 'Lantern Night'
        : vm.peacefulMode
          ? 'Peaceful'
          : vm.phase === 'dusk'
            ? 'Dusk'
            : vm.phase === 'night'
              ? 'Night'
              : 'Day';
    this.phaseBtn.classList.toggle('is-paused', vm.paused);
    this.phaseBtn.classList.toggle('is-night', vm.phase === 'night' || vm.phase === 'dusk');

    // Time cluster
    this.pauseBtn.textContent = vm.paused ? '▶' : '⏸';
    this.pauseBtn.classList.toggle('is-active', vm.paused);
    this.speedBtn.textContent = `${vm.speed}×`;
    this.speedBtn.classList.toggle('is-fast', vm.speed > 1);

    const bell = getDuskBellUiState(vm);
    this.duskBtn.disabled = !bell.enabled;
    this.duskBtn.textContent = bell.label;
    this.duskBtn.classList.toggle('is-pulsing', bell.pulsing);

    // Cabin HP & Warmth
    const hpPct = vm.cabinMaxHp > 0 ? Math.max(0, Math.min(100, (vm.cabinHp / vm.cabinMaxHp) * 100)) : 0;
    this.hpTextEl.textContent = `🏡 T${vm.cabinLevel} · ${Math.ceil(vm.cabinHp)}/${vm.cabinMaxHp}`;
    this.hpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    this.hpFillEl.classList.toggle('is-low', hpPct < 38);

    const warmthLabel =
      vm.warmthTier === 'toasty' ? 'Toasty' : vm.warmthTier === 'cozy' ? 'Cozy' : 'Chilly';
    this.warmthPillEl.textContent = `🔥 ${Math.round(vm.cabinWarmth)}% ${warmthLabel}`;
    this.warmthPillEl.classList.toggle('is-toasty', vm.warmthTier === 'toasty');
    this.warmthPillEl.classList.toggle('is-chilly', vm.warmthTier === 'chilly');

    // Coziness & Reclaimed %
    const tierDef =
      this.content.reclamationTiers[
        Math.min(this.content.reclamationTiers.length - 1, vm.reclamationTier)
      ];
    this.cozinessBtn.textContent = `🏮 ${formatStarsBar(vm.cozinessStars)} · ${Math.round(vm.cozinessScore)}`;
    this.reclaimedBtn.textContent = vm.lighthouseLit
      ? `🗼 100% · ${tierDef.title}`
      : `✨ ${Math.round(vm.reclaimedPct)}% · T${vm.reclamationTier} ${tierDef.title}`;

    // Wave Forecast Chip
    const forecast = vm.waveForecast;
    const showForecast = !vm.peacefulMode && forecast !== null && forecast.totalEnemies > 0;
    this.waveChipBtn.classList.toggle('is-hidden', !showForecast);
    if (showForecast && forecast) {
      const dirs = forecast.sectors
        .map((s) => COMPASS_SHORT[s.direction] ?? s.direction.slice(0, 2).toUpperCase())
        .slice(0, 3)
        .join('/');
      this.waveChipBtn.textContent = `${forecast.hasBoss ? '🦑' : '🌊'} Night ${forecast.nightNumber}: ${forecast.totalEnemies} (${dirs || 'Coast'})`;
      this.waveChipBtn.classList.toggle('has-boss', forecast.hasBoss);
      this.waveChipBtn.classList.toggle('is-active', uiState.wavePreviewPinned);
    }

    // 5 Primary Resources
    for (const [resId, el] of this.resValueEls.entries()) {
      el.textContent = String(Math.floor(vm.wallet[resId] ?? 0));
    }

    // Boss bar
    const hasBoss = vm.activeBoss !== null;
    this.bossBarEl.classList.toggle('is-hidden', !hasBoss);
    if (vm.activeBoss) {
      this.bossNameEl.textContent = `🦑 ${vm.activeBoss.name}`;
      this.bossHpEl.textContent = `${Math.ceil(vm.activeBoss.hp)} / ${Math.ceil(vm.activeBoss.maxHp)}`;
      const pct = Math.max(0, Math.min(100, (vm.activeBoss.hp / Math.max(1, vm.activeBoss.maxHp)) * 100));
      this.bossFillEl.style.width = `${pct.toFixed(1)}%`;
    }

    // Utility active states & badges
    this.utilBtns.town?.classList.toggle('is-active', uiState.activeDrawer === 'town');
    this.utilBtns.pets?.classList.toggle('is-active', uiState.activeDrawer === 'pets');
    this.utilBtns.cabin?.classList.toggle('is-active', uiState.activeDrawer === 'cabin');
    this.utilBtns.guide?.classList.toggle('is-active', uiState.activeDrawer === 'guide');
    this.utilBtns.settings?.classList.toggle('is-active', uiState.activeDrawer === 'settings');
    this.utilBtns.minimap?.classList.toggle('is-active', uiState.minimapOpen);
    this.utilTownDotEl.classList.toggle('is-hidden', vm.pendingVisitors.length === 0);

    // Minimap visibility & active mode
    this.minimapCardEl.classList.toggle('is-hidden', !uiState.minimapOpen);
    for (const [mId, btn] of this.minimapModeBtns.entries()) {
      btn.classList.toggle('is-active', uiState.minimapMode === mId);
    }

    if (this.pantryOpen) {
      this.renderPantryPopover(vm);
    }
  }

  private setPantryOpen(open: boolean): void {
    this.pantryOpen = open;
    this.pantryPopoverEl.classList.toggle('is-hidden', !open);
    if (open && this.lastVm) {
      this.renderPantryPopover(this.lastVm);
      const anchor = this.topCenterEl.getBoundingClientRect();
      this.pantryPopoverEl.style.top = `${Math.round(anchor.bottom + 8)}px`;
      this.pantryPopoverEl.style.left = `${Math.round(Math.max(12, Math.min(window.innerWidth - 280, anchor.left + anchor.width * 0.5 - 132)))}px`;
    }
  }

  private renderPantryPopover(vm: UiViewModel): void {
    this.pantryPopoverEl.replaceChildren();
    const title = document.createElement('div');
    title.className = 'hh-pantry-pop-title';
    title.textContent = 'Pantry, Herbs & Crafted Brews';
    this.pantryPopoverEl.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'hh-pantry-pop-grid';

    const pantryResources = this.content.resources.all().filter((r) => !r.hudPrimary);
    for (const rDef of pantryResources) {
      const count = Math.floor(vm.wallet[rDef.id] ?? 0);
      const row = document.createElement('div');
      row.className = 'hh-pantry-pop-item';
      row.title = rDef.description;

      const left = document.createElement('span');
      left.textContent = `${rDef.icon} ${rDef.shortLabel}`;

      const right = document.createElement('span');
      right.className = 'hh-pantry-pop-count';
      right.textContent = String(count);

      row.append(left, right);

      if (rDef.category === 'crafted' && count > 0) {
        const recipe = this.content.recipes.tryGet(rDef.id);
        if (
          recipe &&
          (recipe.warmthDelta > 0 ||
            recipe.moraleDelta > 0 ||
            recipe.clearsSpooked ||
            recipe.overbrightNights > 0 ||
            recipe.triggersFestival)
        ) {
          const useBtn = document.createElement('button');
          useBtn.type = 'button';
          useBtn.className = 'hh-mini-use-btn';
          useBtn.textContent = 'Use';
          useBtn.addEventListener('click', () => {
            this.callbacks.onUiClick();
            this.callbacks.onDispatch({ type: 'USE_ITEM', recipeId: recipe.id as RecipeId });
          });
          row.appendChild(useBtn);
        }
      }
      grid.appendChild(row);
    }

    const hint = document.createElement('div');
    hint.className = 'hh-pantry-pop-hint';
    hint.textContent = 'Brew recipes in the Cabin drawer [C] or gift items to villagers & pets.';

    this.pantryPopoverEl.append(grid, hint);
  }

  private wireMinimapPointer(): void {
    const navigateFromEvent = (ev: PointerEvent, immediate: boolean): void => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
      const mapSize = this.lastVm?.mapSize ?? 80;
      this.callbacks.onMinimapNavigate(u * mapSize, v * mapSize, immediate);
    };

    this.minimapCanvas.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      this.minimapDragging = true;
      this.minimapCanvas.setPointerCapture?.(ev.pointerId);
      navigateFromEvent(ev, false);
    });
    this.minimapCanvas.addEventListener('pointermove', (ev) => {
      if (!this.minimapDragging) return;
      ev.stopPropagation();
      navigateFromEvent(ev, true);
    });
    const stopDrag = (): void => {
      this.minimapDragging = false;
    };
    this.minimapCanvas.addEventListener('pointerup', stopDrag);
    this.minimapCanvas.addEventListener('pointercancel', stopDrag);
  }

  dispose(): void {
    document.removeEventListener('pointerdown', this.onDocPointerDown);
  }
}
