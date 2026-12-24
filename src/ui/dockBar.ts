import type { BuildingDef } from '../content/buildings.ts';
import type { CropDef } from '../content/crops.ts';
import type { ContentRegistries } from '../content/registry.ts';
import type { BuildingCategory } from '../core/types.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import { buildCostChips, canAffordCost, type UiStore } from './store.ts';
import type { ToastsAndChipsView } from './toastsAndChips.ts';

type DockTabId = 'tend' | 'homes' | 'workplaces' | 'defense_fog' | 'crops_decor';

const DOCK_TABS: readonly {
  id: DockTabId;
  label: string;
  icon: string;
  category?: BuildingCategory;
  hotkey: string;
}[] = [
  { id: 'tend', label: 'Tend', icon: '🌱', hotkey: 'Q' },
  { id: 'homes', label: 'Homes', icon: '🏠', category: 'homes', hotkey: 'B' },
  { id: 'workplaces', label: 'Workplaces', icon: '⚒️', category: 'workplaces', hotkey: '' },
  { id: 'defense_fog', label: 'Fog & Defense', icon: '🔥', category: 'defense_fog', hotkey: '' },
  { id: 'crops_decor', label: 'Crops & Decor', icon: '🏮', category: 'decor', hotkey: '' },
];

export class DockBarView {
  private readonly bottomAreaEl: HTMLDivElement;
  private readonly infoRibbonEl: HTMLDivElement;
  private readonly dockEl: HTMLDivElement;
  private readonly tabsRowEl: HTMLDivElement;
  private readonly trayEl: HTMLDivElement;
  private readonly nightStripEl: HTMLDivElement;
  private readonly sparkLabelEl: HTMLSpanElement;
  private readonly sparkFillEl: HTMLDivElement;
  private readonly quickStokeBtn: HTMLButtonElement;
  private readonly tabButtons = new Map<DockTabId, HTMLButtonElement>();

  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;
  private readonly tooltips: ToastsAndChipsView;

  private lastKey = '';

  constructor(
    hudLayer: HTMLElement,
    content: ContentRegistries,
    store: UiStore,
    callbacks: HudActionCallbacks,
    tooltips: ToastsAndChipsView,
  ) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;
    this.tooltips = tooltips;

    this.bottomAreaEl = document.createElement('div');
    this.bottomAreaEl.className = 'hh-bottom-area';

    this.infoRibbonEl = document.createElement('div');
    this.infoRibbonEl.className = 'hh-mobile-info-ribbon hh-pod hh-glass';
    this.infoRibbonEl.setAttribute('aria-live', 'polite');

    this.dockEl = document.createElement('div');
    this.dockEl.className = 'hh-bottom-dock hh-pod hh-glass';

    this.tabsRowEl = document.createElement('div');
    this.tabsRowEl.className = 'hh-dock-tabs';
    this.tabsRowEl.setAttribute('role', 'tablist');
    this.tabsRowEl.setAttribute('aria-label', 'Build & Tend Categories');

    for (const tab of DOCK_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-dock-tab-btn';
      btn.setAttribute('role', 'tab');
      btn.title = tab.label;

      const icon = document.createElement('span');
      icon.className = 'hh-dock-tab-icon';
      icon.textContent = tab.icon;

      const lbl = document.createElement('span');
      lbl.className = 'hh-dock-tab-label';
      lbl.textContent = tab.label;

      btn.append(icon, lbl);
      if (tab.hotkey) {
        const kbd = document.createElement('span');
        kbd.className = 'hh-kbd';
        kbd.textContent = tab.hotkey;
        btn.appendChild(kbd);
      }

      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        if (tab.id === 'tend') {
          this.store.setMode('tend');
        } else if (tab.category) {
          this.store.setBuildCategory(tab.category);
          this.store.setMode('build');
        }
      });

      this.tabButtons.set(tab.id, btn);
      this.tabsRowEl.appendChild(btn);
    }

    this.trayEl = document.createElement('div');
    this.trayEl.className = 'hh-dock-tray';

    // Night defense quick bar (Spark + Quick Stoke)
    this.nightStripEl = document.createElement('div');
    this.nightStripEl.className = 'hh-night-strip is-hidden';

    const sparkBox = document.createElement('div');
    sparkBox.className = 'hh-spark-box';
    this.sparkLabelEl = document.createElement('span');
    this.sparkLabelEl.className = 'hh-spark-label';
    const sparkTrack = document.createElement('div');
    sparkTrack.className = 'hh-spark-track';
    this.sparkFillEl = document.createElement('div');
    this.sparkFillEl.className = 'hh-spark-fill';
    sparkTrack.appendChild(this.sparkFillEl);
    sparkBox.append(this.sparkLabelEl, sparkTrack);

    this.quickStokeBtn = document.createElement('button');
    this.quickStokeBtn.type = 'button';
    this.quickStokeBtn.className = 'hh-btn hh-btn--secondary hh-quick-stoke';
    this.quickStokeBtn.textContent = '🔥 Stoke Hearth';
    this.quickStokeBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'STOKE_HEARTH' });
    });

    this.nightStripEl.append(sparkBox, this.quickStokeBtn);

    this.dockEl.append(this.tabsRowEl, this.trayEl, this.nightStripEl);
    this.bottomAreaEl.append(this.infoRibbonEl, this.dockEl);
    hudLayer.appendChild(this.bottomAreaEl);
  }

  getActiveTabId(): DockTabId {
    const ui = this.store.getState();
    if (ui.mode !== 'build') return 'tend';
    if (ui.buildCategory === 'homes') return 'homes';
    if (ui.buildCategory === 'workplaces') return 'workplaces';
    if (ui.buildCategory === 'defense_fog') return 'defense_fog';
    return 'crops_decor';
  }

  sync(vm: UiViewModel): void {
    const ui = this.store.getState();
    const activeTab = this.getActiveTabId();

    for (const [id, btn] of this.tabButtons.entries()) {
      const active = id === activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      const guided =
        (id === 'defense_fog' &&
          (vm.onboarding.step === 'place_beacon' || vm.onboarding.step === 'build_defense')) ||
        (id === 'tend' && vm.onboarding.step === 'harvest_crop');
      btn.classList.toggle('is-guided', guided && !active);
    }

    // Night strip status
    const showNightStrip = vm.phase === 'night' && !vm.peacefulMode;
    this.nightStripEl.classList.toggle('is-hidden', !showNightStrip);
    if (showNightStrip) {
      const readyPct = Math.round((1 - vm.sparkCooldownRatio) * 100);
      this.sparkLabelEl.textContent =
        readyPct >= 99
          ? '✨ Hearth Spark READY — Tap/Click Sea-Fog Beasts!'
          : `✨ Recharging Hearth Spark (${readyPct}%)`;
      this.sparkFillEl.style.width = `${readyPct}%`;
      this.quickStokeBtn.disabled = vm.cabinWarmth >= 98;
    }

    // Update Touch / Selected Item Stat Ribbon
    this.updateInfoRibbon(vm, activeTab);

    // Dirty key for tray buttons
    const trayKey = [
      activeTab,
      ui.selectedBuildId ?? '',
      ui.selectedSeedId,
      vm.reclamationTier,
      vm.wallet.timber,
      vm.wallet.stone,
      vm.wallet.embers,
      vm.wallet.witchstone,
      ...this.content.crops.all().map((c) => vm.seeds[c.id]),
    ].join('|');

    if (trayKey === this.lastKey) return;
    this.lastKey = trayKey;

    this.trayEl.replaceChildren();

    if (activeTab === 'tend') {
      this.renderSeedTray(vm);
    } else if (activeTab === 'crops_decor') {
      this.renderBuildingsTray(vm, 'decor', true);
    } else {
      const cat: BuildingCategory =
        activeTab === 'homes'
          ? 'homes'
          : activeTab === 'workplaces'
            ? 'workplaces'
            : 'defense_fog';
      this.renderBuildingsTray(vm, cat, false);
    }
  }

  private renderSeedTray(vm: UiViewModel): void {
    const ui = this.store.getState();
    const strip = document.createElement('div');
    strip.className = 'hh-seed-strip';

    const crops = this.content.crops.all();
    const emberIcon = this.content.resources.get('embers').icon;

    for (let i = 0; i < crops.length; i++) {
      const crop = crops[i];
      const count = vm.seeds[crop.id] ?? 0;
      const isSelected = ui.selectedSeedId === crop.id;
      const canBuy = vm.wallet.embers >= crop.seedCostEmbers;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-seed-pill';
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('is-buy', count === 0);
      btn.classList.toggle('is-cant-afford', count === 0 && !canBuy);

      if (i < 8) {
        const kbd = document.createElement('span');
        kbd.className = 'hh-kbd';
        kbd.textContent = String(i + 1);
        btn.appendChild(kbd);
      }

      const top = document.createElement('div');
      top.className = 'hh-seed-top';
      const icon = document.createElement('span');
      icon.className = 'hh-seed-icon';
      icon.textContent = crop.icon;
      const name = document.createElement('span');
      name.className = 'hh-seed-name';
      name.textContent = crop.label.split(' ').slice(-1)[0];
      top.append(icon, name);

      const badge = document.createElement('span');
      badge.className = 'hh-seed-badge';
      badge.textContent = count > 0 ? `×${count}` : `+Buy ${crop.seedCostEmbers}${emberIcon}`;

      btn.append(top, badge);

      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        if (count === 0) {
          this.callbacks.onDispatch({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
        }
        this.store.selectSeed(crop.id);
        this.callbacks.onDispatch({ type: 'SELECT_SEED', cropId: crop.id });
      });

      this.bindCropTooltip(btn, crop, count, vm);
      strip.appendChild(btn);
    }

    this.trayEl.appendChild(strip);
  }

  private renderBuildingsTray(
    vm: UiViewModel,
    category: BuildingCategory,
    includeCropShortcut: boolean,
  ): void {
    const ui = this.store.getState();
    const strip = document.createElement('div');
    strip.className = 'hh-build-strip';

    const buildings = this.content.buildings
      .all()
      .filter((b) => b.category === category);

    for (let i = 0; i < buildings.length; i++) {
      const def = buildings[i];
      const locked = def.unlockTier > vm.reclamationTier;
      const affordable = canAffordCost(vm.wallet, def.cost);
      const isSelected = ui.mode === 'build' && ui.selectedBuildId === def.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-build-pill';
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('is-locked', locked);
      btn.classList.toggle('is-unaffordable', !locked && !affordable);

      if (i < 8) {
        const kbd = document.createElement('span');
        kbd.className = 'hh-kbd';
        kbd.textContent = String(i + 1);
        btn.appendChild(kbd);
      }

      const top = document.createElement('div');
      top.className = 'hh-build-top';
      const icon = document.createElement('span');
      icon.className = 'hh-build-icon';
      icon.textContent = def.icon;
      const name = document.createElement('span');
      name.className = 'hh-build-name';
      name.textContent = def.shortLabel;
      top.append(icon, name);

      const costRow = document.createElement('div');
      costRow.className = 'hh-build-cost';
      if (locked) {
        const lockTag = document.createElement('span');
        lockTag.textContent = `🔒 Tier ${def.unlockTier}`;
        costRow.appendChild(lockTag);
      } else {
        const chips = buildCostChips(def.cost, vm.wallet, this.content);
        for (const ch of chips.slice(0, 3)) {
          const span = document.createElement('span');
          span.className = ch.enough ? 'hh-cost-ok' : 'hh-cost-missing';
          span.textContent = `${ch.icon}${ch.amount}`;
          costRow.appendChild(span);
        }
      }

      btn.append(top, costRow);

      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        if (isSelected) {
          this.store.selectBuild(null);
        } else {
          this.store.selectBuild(def.id);
        }
      });

      this.bindBuildingTooltip(btn, def, locked, vm);
      strip.appendChild(btn);
    }

    if (includeCropShortcut) {
      const crops = this.content.crops.all().slice(0, Math.max(0, 8 - buildings.length));
      for (let j = 0; j < crops.length; j++) {
        const crop = crops[j];
        const slotNum = buildings.length + j + 1;
        const count = vm.seeds[crop.id] ?? 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hh-build-pill hh-build-pill--crop-jump';

        if (slotNum <= 8) {
          const kbd = document.createElement('span');
          kbd.className = 'hh-kbd';
          kbd.textContent = String(slotNum);
          btn.appendChild(kbd);
        }

        const top = document.createElement('div');
        top.className = 'hh-build-top';
        const icon = document.createElement('span');
        icon.className = 'hh-build-icon';
        icon.textContent = crop.icon;
        const name = document.createElement('span');
        name.className = 'hh-build-name';
        name.textContent = crop.label.split(' ').slice(-1)[0];
        top.append(icon, name);

        const costRow = document.createElement('div');
        costRow.className = 'hh-build-cost';
        costRow.textContent = count > 0 ? `Plant ×${count}` : `Buy ${crop.seedCostEmbers}✨`;

        btn.append(top, costRow);
        btn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          if (count === 0) {
            this.callbacks.onDispatch({ type: 'BUY_SEED', cropId: crop.id, count: 1 });
          }
          this.store.selectSeed(crop.id);
          this.callbacks.onDispatch({ type: 'SELECT_SEED', cropId: crop.id });
          this.store.setMode('tend');
        });
        this.bindCropTooltip(btn, crop, count, vm);
        strip.appendChild(btn);
      }
    }

    this.trayEl.appendChild(strip);
  }

  private bindCropTooltip(
    btn: HTMLButtonElement,
    crop: CropDef,
    count: number,
    vm: UiViewModel,
  ): void {
    btn.addEventListener('mouseenter', () => {
      this.callbacks.onHoverTick();
      const biome = this.content.biomes.get(crop.unlockBiome);
      const stats = [
        `⏱️ ${crop.growthDays}d${crop.perennial ? ' Perennial' : ''}`,
        `🎃 +${crop.harvestProvisions} Food`,
        `✨ +${crop.harvestEmbers} Embers`,
      ];
      if (crop.bonusResourceId) {
        const bonus = this.content.resources.get(crop.bonusResourceId);
        stats.push(`${bonus.icon} +1 ${bonus.shortLabel}`);
      }
      this.tooltips.showTooltip(
        {
          title: `${crop.icon} ${crop.label}`,
          badge: count > 0 ? `Seeds: ${count}` : `Buy ${crop.seedCostEmbers}✨`,
          badgeTone: count > 0 ? 'mint' : vm.wallet.embers >= crop.seedCostEmbers ? 'gold' : 'warn',
          description: crop.description,
          stats,
          footer: `Native biome: ${biome.label} · 0⚡ Cozy Farming (drag to paint-tend!)`,
        },
        btn.getBoundingClientRect(),
      );
    });
    btn.addEventListener('mouseleave', () => this.tooltips.hideTooltip());
  }

  private bindBuildingTooltip(
    btn: HTMLButtonElement,
    def: BuildingDef,
    locked: boolean,
    vm: UiViewModel,
  ): void {
    btn.addEventListener('mouseenter', () => {
      this.callbacks.onHoverTick();
      const stats: string[] = [`📐 ${def.size[0]}×${def.size[1]}`, `❤️ ${def.maxHp} HP`];
      if (def.coziness > 0) stats.push(`🏮 +${def.coziness} Coziness`);
      if (def.fogPushRadius > 0) stats.push(`🔥 Fog +${def.fogPushRadius}r`);
      if (def.housingCap > 0) stats.push(`🛏️ ${def.housingCap} Beds`);
      if (def.petCareCap > 0) stats.push(`🐾 Cares ${def.petCareCap} Pets`);
      if (def.jobId) {
        const job = this.content.jobs.get(def.jobId);
        stats.push(`${job.icon} ${def.jobSlots} ${job.label}`);
      }
      if (def.combat) {
        stats.push(`⚔️ ${def.combat.damage} dmg · ${def.combat.range}r`);
        if (def.combat.antiAir) stats.push('🪽 Anti-Air');
        if (def.combat.stripsShroud) stats.push('🔔 Strips Shroud');
      }

      const costChips = buildCostChips(def.cost, vm.wallet, this.content);
      const tierInfo = this.content.reclamationTiers[def.unlockTier];

      this.tooltips.showTooltip(
        {
          title: `${def.icon} ${def.label}`,
          badge: locked
            ? `Unlocks Tier ${def.unlockTier}`
            : def.isFogAnchor
              ? 'Fog Anchor'
              : `Tier ${def.unlockTier}`,
          badgeTone: locked ? 'warn' : def.isFogAnchor ? 'mint' : 'gold',
          description: def.description,
          stats,
          costs: costChips.map((c) => ({ icon: c.icon, amount: c.amount, enough: c.enough })),
          footer: locked
            ? `Reach Reclamation Tier ${def.unlockTier} (${tierInfo?.title ?? ''}) to unlock.`
            : def.isFogAnchor
              ? 'Place within 3 tiles of Safe Haven edge to reclaim Ancient Miasma!'
              : 'Tap reclaimed ground to place. Tinkers auto-repair damaged builds at Dawn.',
        },
        btn.getBoundingClientRect(),
      );
    });
    btn.addEventListener('mouseleave', () => this.tooltips.hideTooltip());
  }

  private updateInfoRibbon(vm: UiViewModel, activeTab: DockTabId): void {
    const ui = this.store.getState();
    if (ui.mode === 'build' && ui.selectedBuildId) {
      const def = this.content.buildings.get(ui.selectedBuildId);
      const chips = buildCostChips(def.cost, vm.wallet, this.content)
        .map((c) => `${c.icon}${c.amount}`)
        .join(' ');
      const extra =
        def.fogPushRadius > 0
          ? ` · Fog ${def.fogPushRadius}r`
          : def.housingCap > 0
            ? ` · ${def.housingCap} Beds`
            : def.combat
              ? ` · ${def.combat.damage} dmg`
              : '';
      this.infoRibbonEl.textContent = `${def.icon} ${def.label} (${chips || 'Free'}${extra}) — Tap island to place`;
      return;
    }

    if (activeTab === 'tend') {
      const crop = this.content.crops.get(ui.selectedSeedId);
      const count = vm.seeds[crop.id] ?? 0;
      this.infoRibbonEl.textContent = `${crop.icon} ${crop.label} (×${count}) · ${crop.growthDays}d · +${crop.harvestEmbers}✨ — Tap/drag ground to till, plant, water & harvest`;
      return;
    }

    this.infoRibbonEl.textContent = `Select a structure below to place inside your Safe Haven perimeter`;
  }
}
