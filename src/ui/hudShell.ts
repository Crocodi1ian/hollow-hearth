import './styles/index.css';

import type { ContentRegistries } from '../content/registry.ts';
import type {
  HudActionCallbacks,
  IHudShell,
  UserPrefs,
  ViewportProfile,
} from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import { CabinPanelView } from './cabinPanel.ts';
import { DockBarView } from './dockBar.ts';
import { FieldGuidePanelView } from './fieldGuidePanel.ts';
import { InspectorPanelView } from './inspectorPanel.ts';
import { OnboardingGuideView } from './onboardingGuide.ts';
import { PetPanelView } from './petPanel.ts';
import { SettingsPanelView } from './settingsPanel.ts';
import { SideDrawerView } from './sideDrawer.ts';
import type { UiStore } from './store.ts';
import { TitleOverlayView } from './titleOverlay.ts';
import { ToastsAndChipsView } from './toastsAndChips.ts';
import { TopBarView } from './topBar.ts';
import { TownPanelView } from './townPanel.ts';

const TIER_CLASSES = [
  'tier-mobile-portrait',
  'tier-mobile-compact-landscape',
  'tier-touch-laptop',
  'tier-desktop-standard',
  'tier-ultrawide-32-9',
  'tier-tv-4k-10ft',
] as const;

export class HudShell implements IHudShell {
  private readonly rootEl: HTMLElement;
  private readonly shellEl: HTMLDivElement;
  private readonly stageEl: HTMLDivElement;
  private readonly gameCanvas: HTMLCanvasElement;
  private readonly hudLayerEl: HTMLDivElement;
  private readonly photoExitBtn: HTMLButtonElement;

  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;

  private readonly toastsAndChips: ToastsAndChipsView;
  private readonly onboardingGuide: OnboardingGuideView;
  private readonly topBar: TopBarView;
  private readonly dockBar: DockBarView;
  private readonly sideDrawer: SideDrawerView;
  private readonly townPanel: TownPanelView;
  private readonly petPanel: PetPanelView;
  private readonly cabinPanel: CabinPanelView;
  private readonly inspectorPanel: InspectorPanelView;
  private readonly fieldGuidePanel: FieldGuidePanelView;
  private readonly settingsPanel: SettingsPanelView;
  private readonly titleOverlay: TitleOverlayView;

  private readonly unsubscribeStore: () => void;
  private lastVm: UiViewModel | null = null;
  private lastHasSavedGame = false;
  private lastPrefsHudOpacity: UserPrefs['hudOpacity'] = 'full';
  private lastSyncKey = '';

  private readonly onMousePointerMove = (ev: PointerEvent): void => {
    if (ev.pointerType === 'mouse') {
      this.shellEl.classList.remove('is-gamepad-nav');
    }
  };

  constructor(
    rootEl: HTMLElement,
    content: ContentRegistries,
    store: UiStore,
    callbacks: HudActionCallbacks,
  ) {
    this.rootEl = rootEl;
    this.store = store;
    this.callbacks = callbacks;

    this.rootEl.replaceChildren();

    this.shellEl = document.createElement('div');
    this.shellEl.className = 'hh-shell';

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'hh-stage';

    this.gameCanvas = document.createElement('canvas');
    this.gameCanvas.className = 'game-canvas';
    this.stageEl.appendChild(this.gameCanvas);

    this.hudLayerEl = document.createElement('div');
    this.hudLayerEl.className = 'hh-hud-layer';

    this.photoExitBtn = document.createElement('button');
    this.photoExitBtn.type = 'button';
    this.photoExitBtn.className = 'hh-photo-exit hh-interactive hh-glass is-hidden';
    this.photoExitBtn.textContent = '📷 Exit Photo Mode';
    this.photoExitBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.setPhotoMode(false);
      this.callbacks.onUpdatePrefs({ hudOpacity: 'full' });
    });

    this.shellEl.append(this.stageEl, this.hudLayerEl, this.photoExitBtn);
    this.rootEl.appendChild(this.shellEl);

    // Instantiate modular UI sub-panels cleanly
    this.toastsAndChips = new ToastsAndChipsView(this.hudLayerEl, content, callbacks);
    this.onboardingGuide = new OnboardingGuideView(content, callbacks);
    this.topBar = new TopBarView(
      this.hudLayerEl,
      content,
      store,
      callbacks,
      this.onboardingGuide,
    );
    this.dockBar = new DockBarView(
      this.hudLayerEl,
      content,
      store,
      callbacks,
      this.toastsAndChips,
    );

    this.sideDrawer = new SideDrawerView(this.hudLayerEl, store, callbacks);
    this.townPanel = new TownPanelView(content, store, callbacks);
    this.petPanel = new PetPanelView(content, callbacks);
    this.cabinPanel = new CabinPanelView(content, callbacks);
    this.inspectorPanel = new InspectorPanelView(content, store, callbacks);
    this.fieldGuidePanel = new FieldGuidePanelView(content, callbacks);
    this.settingsPanel = new SettingsPanelView(content, store, callbacks);

    this.sideDrawer.registerPanel('town', this.townPanel.element);
    this.sideDrawer.registerPanel('pets', this.petPanel.element);
    this.sideDrawer.registerPanel('cabin', this.cabinPanel.element);
    this.sideDrawer.registerPanel('inspector', this.inspectorPanel.element);
    this.sideDrawer.registerPanel('guide', this.fieldGuidePanel.element);
    this.sideDrawer.registerPanel('settings', this.settingsPanel.element);

    this.titleOverlay = new TitleOverlayView(this.shellEl, content, store, callbacks);

    // React immediately to local UiStore changes (drawer switch, tab click, salvage confirm, photo mode)
    this.unsubscribeStore = this.store.subscribeRevision(() => {
      this.applyLocalUiFlags();
      if (this.lastVm) {
        this.syncViewModel(this.lastVm, this.lastHasSavedGame);
      } else {
        this.sideDrawer.sync();
        this.titleOverlay.sync(null, this.lastHasSavedGame);
      }
    });

    this.applyLocalUiFlags();
    this.sideDrawer.sync();
    this.titleOverlay.sync(null, false);

    window.addEventListener('pointermove', this.onMousePointerMove, { passive: true });
  }

  getGameCanvas(): HTMLCanvasElement {
    return this.gameCanvas;
  }

  getStageElement(): HTMLElement {
    return this.stageEl;
  }

  getMinimapCanvas(): HTMLCanvasElement {
    return this.topBar.getMinimapCanvas();
  }

  applyViewport(profile: ViewportProfile, prefs: UserPrefs): void {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--ui-scale', String(profile.uiScale));
    const insetX = Math.max(12, Math.round((profile.cssWidth - profile.hudSafeWidth) / 2));
    rootStyle.setProperty('--hud-inset-x', `${insetX}px`);
    rootStyle.setProperty('--safe-top', `${profile.safeArea.top}px`);
    rootStyle.setProperty('--safe-right', `${profile.safeArea.right}px`);
    rootStyle.setProperty('--safe-bottom', `${profile.safeArea.bottom}px`);
    rootStyle.setProperty('--safe-left', `${profile.safeArea.left}px`);

    for (const cls of TIER_CLASSES) {
      this.shellEl.classList.remove(cls);
    }
    this.shellEl.classList.add(`tier-${profile.layoutTier}`);

    const isTouch = profile.isTouchActive || profile.isCoarsePointer;
    this.shellEl.classList.toggle('is-touch-input', isTouch);
    this.shellEl.classList.toggle('is-reduced-motion', prefs.reducedMotion);
    this.shellEl.classList.toggle('hud-minimal', prefs.hudOpacity === 'minimal');

    this.lastPrefsHudOpacity = prefs.hudOpacity;
    const isPhoto = prefs.hudOpacity === 'photo' || this.store.getState().photoMode;
    this.shellEl.classList.toggle('is-photo-mode', isPhoto);
    this.photoExitBtn.classList.toggle('is-hidden', !isPhoto);

    this.toastsAndChips.setTouchInput(isTouch);
    this.settingsPanel.setPrefs(prefs);
    this.titleOverlay.setPrefs(prefs);
  }

  syncViewModel(vm: UiViewModel, hasSavedGame = false): void {
    this.lastVm = vm;
    this.lastHasSavedGame = hasSavedGame;

    const clockBucket = Math.floor(vm.clockHour * 12);
    const sparkBucket = Math.round(vm.sparkCooldownRatio * 20);
    const syncKey = `${vm.revision}|${this.store.getRevision()}|${hasSavedGame ? 1 : 0}|${clockBucket}|${sparkBucket}`;
    if (syncKey === this.lastSyncKey) return;
    this.lastSyncKey = syncKey;

    this.applyLocalUiFlags();
    this.titleOverlay.sync(vm, hasSavedGame);
    this.toastsAndChips.syncDawnSummary(vm);
    this.topBar.sync(vm);
    this.onboardingGuide.sync(vm);
    this.dockBar.sync(vm);
    this.sideDrawer.sync();

    // Update only the currently active drawer panel to keep DOM updates featherweight
    const activeDrawer = this.store.getState().activeDrawer;
    switch (activeDrawer) {
      case 'town':
        this.townPanel.sync(vm);
        break;
      case 'pets':
        this.petPanel.sync(vm);
        break;
      case 'cabin':
        this.cabinPanel.sync(vm);
        break;
      case 'inspector':
        this.inspectorPanel.sync(vm);
        break;
      case 'settings':
        this.settingsPanel.sync(vm);
        break;
      case 'guide':
      case 'none':
        break;
    }
  }

  showToast(text: string, severity: 'info' | 'good' | 'warn'): void {
    this.toastsAndChips.showToast(text, severity);
  }

  updateCursorChip(text: string | null, x: number, y: number): void {
    this.toastsAndChips.updateCursorChip(text, x, y);
  }

  navigateFocus(dir: 'up' | 'down' | 'left' | 'right' | 'confirm'): void {
    this.shellEl.classList.add('is-gamepad-nav');

    const ui = this.store.getState();
    // In Photo Mode (when title/modal aren't covering the screen), focus/confirm Exit Photo Mode directly
    if (!ui.newIslandModalOpen && !ui.showTitle && this.isPhotoModeActive()) {
      if (dir === 'confirm' && document.activeElement === this.photoExitBtn) {
        this.photoExitBtn.click();
      } else {
        this.photoExitBtn.focus();
      }
      return;
    }

    const scope = this.getActiveFocusScope();
    const candidates = Array.from(
      scope.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
      ),
    ).filter((el) => {
      if (el.closest('.is-hidden')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    if (candidates.length === 0) return;

    const current = document.activeElement as HTMLElement | null;
    const currentInScope = current !== null && candidates.includes(current);

    if (dir === 'confirm') {
      if (currentInScope && current) {
        current.click();
      } else {
        candidates[0].focus();
      }
      return;
    }

    if (!currentInScope || !current) {
      candidates[0].focus();
      return;
    }

    const curRect = current.getBoundingClientRect();
    const curX = curRect.left + curRect.width * 0.5;
    const curY = curRect.top + curRect.height * 0.5;

    const dxDir = dir === 'right' ? 1 : dir === 'left' ? -1 : 0;
    const dyDir = dir === 'down' ? 1 : dir === 'up' ? -1 : 0;

    let best: HTMLElement | null = null;
    let bestScore = Infinity;

    for (const cand of candidates) {
      if (cand === current) continue;
      const r = cand.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const vx = cx - curX;
      const vy = cy - curY;
      const dist = Math.hypot(vx, vy);
      if (dist < 1) continue;

      const forward = vx * dxDir + vy * dyDir;
      if (forward <= 4) continue;
      if (forward / dist < 0.28) continue;

      const perp = Math.abs(vx * dyDir - vy * dxDir);
      const score = forward + perp * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (best) {
      best.focus();
      best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  private isPhotoModeActive(): boolean {
    return this.store.getState().photoMode || this.lastPrefsHudOpacity === 'photo';
  }

  private getActiveFocusScope(): HTMLElement {
    const ui = this.store.getState();
    if (ui.newIslandModalOpen) return this.titleOverlay.getModalElement();
    if (ui.showTitle) return this.titleOverlay.element;
    if (this.isPhotoModeActive()) return this.shellEl;
    const dawnEl = this.hudLayerEl.querySelector<HTMLElement>('.hh-dawn-overlay:not(.is-hidden)');
    if (dawnEl) return dawnEl;
    if (ui.activeDrawer !== 'none') return this.sideDrawer.getSheetElement();
    return this.hudLayerEl;
  }

  private applyLocalUiFlags(): void {
    const ui = this.store.getState();
    const photo = this.isPhotoModeActive();
    const nonBlockingDrawerOpen =
      ui.activeDrawer === 'town' ||
      ui.activeDrawer === 'pets' ||
      ui.activeDrawer === 'cabin' ||
      ui.activeDrawer === 'inspector';
    this.shellEl.classList.toggle('is-photo-mode', photo);
    this.shellEl.classList.toggle('has-open-drawer', nonBlockingDrawerOpen && !photo);
    this.photoExitBtn.classList.toggle('is-hidden', !photo);
  }

  dispose(): void {
    this.unsubscribeStore();
    window.removeEventListener('pointermove', this.onMousePointerMove);
    this.topBar.dispose();
    this.toastsAndChips.dispose();
    this.rootEl.replaceChildren();
  }
}
