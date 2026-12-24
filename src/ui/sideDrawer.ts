import type { DrawerKind, HudActionCallbacks } from '../platform/types.ts';
import type { UiStore } from './store.ts';

export interface DrawerTabDef {
  readonly id: Exclude<DrawerKind, 'none'>;
  readonly label: string;
  readonly icon: string;
}

const DRAWER_TABS: readonly DrawerTabDef[] = [
  { id: 'town', label: 'Town', icon: '🏘️' },
  { id: 'pets', label: 'Pets', icon: '🐾' },
  { id: 'cabin', label: 'Cabin', icon: '🏡' },
  { id: 'inspector', label: 'Inspect', icon: '🔍' },
  { id: 'guide', label: 'Guide', icon: '📖' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

export class SideDrawerView {
  private readonly backdropEl: HTMLDivElement;
  private readonly sheetEl: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly tabBtns = new Map<Exclude<DrawerKind, 'none'>, HTMLButtonElement>();
  private readonly panelMountMap = new Map<Exclude<DrawerKind, 'none'>, HTMLElement>();

  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;
  private swipeStartX = 0;
  private swipeStartY = 0;
  private swipeActive = false;

  constructor(hudLayer: HTMLElement, store: UiStore, callbacks: HudActionCallbacks) {
    this.store = store;
    this.callbacks = callbacks;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'hh-drawer-backdrop is-hidden';
    this.backdropEl.addEventListener('pointerdown', (ev) => {
      if (ev.target === this.backdropEl && this.backdropEl.classList.contains('is-modal-scrim')) {
        this.callbacks.onUiClick();
        this.store.closeDrawers();
      }
    });

    this.sheetEl = document.createElement('aside');
    this.sheetEl.className = 'hh-sheet hh-interactive';
    this.sheetEl.setAttribute('role', 'dialog');
    this.sheetEl.setAttribute('aria-label', 'Homestead Drawer');

    // Drag handle (visible on mobile portrait bottom sheets)
    const grabber = document.createElement('div');
    grabber.className = 'hh-sheet-grabber';
    const grabBar = document.createElement('span');
    grabBar.className = 'hh-sheet-grab-bar';
    grabber.appendChild(grabBar);

    // Header
    const head = document.createElement('div');
    head.className = 'hh-sheet-head';

    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'hh-sheet-title';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hh-sheet-close';
    closeBtn.textContent = '✕';
    closeBtn.title = 'Close Drawer [Esc]';
    closeBtn.setAttribute('aria-label', 'Close Drawer');
    closeBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.closeDrawers();
    });

    head.append(this.titleEl, closeBtn);

    // Tab Navigation
    const nav = document.createElement('nav');
    nav.className = 'hh-drawer-nav';
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', 'Homestead Panels');

    for (const tab of DRAWER_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-drawer-tab';
      btn.setAttribute('role', 'tab');
      btn.title = tab.label;

      const icon = document.createElement('span');
      icon.className = 'hh-drawer-tab-icon';
      icon.textContent = tab.icon;
      const lbl = document.createElement('span');
      lbl.className = 'hh-drawer-tab-label';
      lbl.textContent = tab.label;

      btn.append(icon, lbl);
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.openDrawer(tab.id);
      });
      this.tabBtns.set(tab.id, btn);
      nav.appendChild(btn);
    }

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'hh-sheet-body';

    this.sheetEl.append(grabber, head, nav, this.bodyEl);
    this.backdropEl.appendChild(this.sheetEl);
    hudLayer.appendChild(this.backdropEl);

    this.wireSwipeDismiss(grabber, head);
  }

  registerPanel(kind: Exclude<DrawerKind, 'none'>, panelEl: HTMLElement): void {
    panelEl.classList.add('hh-drawer-panel', 'is-hidden');
    this.panelMountMap.set(kind, panelEl);
    this.bodyEl.appendChild(panelEl);
  }

  getSheetElement(): HTMLElement {
    return this.sheetEl;
  }

  sync(): void {
    const active = this.store.getState().activeDrawer;
    const isOpen = active !== 'none';
    this.backdropEl.classList.toggle('is-hidden', !isOpen);
    if (!isOpen) return;

    const isScrim = active === 'guide' || active === 'settings';
    this.backdropEl.classList.toggle('is-modal-scrim', isScrim);
    this.sheetEl.classList.toggle('hh-sheet--inspector', active === 'inspector');

    const tabMeta = DRAWER_TABS.find((t) => t.id === active);
    this.titleEl.textContent = tabMeta ? `${tabMeta.icon} ${tabMeta.label}` : 'Homestead';

    for (const [id, btn] of this.tabBtns.entries()) {
      const selected = id === active;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }

    for (const [id, panel] of this.panelMountMap.entries()) {
      panel.classList.toggle('is-hidden', id !== active);
    }
  }

  private wireSwipeDismiss(grabber: HTMLElement, head: HTMLElement): void {
    const startSwipe = (ev: PointerEvent): void => {
      if (ev.pointerType === 'mouse') return;
      this.swipeActive = true;
      this.swipeStartX = ev.clientX;
      this.swipeStartY = ev.clientY;
    };
    const moveSwipe = (ev: PointerEvent): void => {
      if (!this.swipeActive) return;
      const dx = ev.clientX - this.swipeStartX;
      const dy = ev.clientY - this.swipeStartY;
      if (dx > 72 || dy > 84) {
        this.swipeActive = false;
        this.store.closeDrawers();
      }
    };
    const endSwipe = (): void => {
      this.swipeActive = false;
    };
    for (const handle of [grabber, head]) {
      handle.addEventListener('pointerdown', startSwipe);
      handle.addEventListener('pointermove', moveSwipe);
      handle.addEventListener('pointerup', endSwipe);
      handle.addEventListener('pointercancel', endSwipe);
    }
  }
}
