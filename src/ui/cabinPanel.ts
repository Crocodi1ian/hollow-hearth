import type { ContentRegistries } from '../content/registry.ts';
import type { MoonModifier } from '../core/types.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import { buildCostChips, canAffordCost } from './store.ts';

const RAID_MODIFIERS: readonly MoonModifier[] = [
  'none',
  'harvest_moon',
  'sea_squall',
  'blood_moon',
];

export class CabinPanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly callbacks: HudActionCallbacks;
  private selectedRaidMod: MoonModifier = 'blood_moon';
  private lastKey = '';

  constructor(content: ContentRegistries, callbacks: HudActionCallbacks) {
    this.content = content;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-cabin-panel';
  }

  sync(vm: UiViewModel): void {
    const key = `${vm.revision}|${this.selectedRaidMod}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.element.replaceChildren();

    this.renderHearthSection(vm);
    this.renderRecipesSection(vm);
    this.renderShrinesAndLighthouseSection(vm);
  }

  private renderHearthSection(vm: UiViewModel): void {
    const tierIdx = Math.max(0, Math.min(this.content.cabinTiers.length - 1, vm.cabinLevel - 1));
    const currentTier = this.content.cabinTiers[tierIdx];
    const nextTier = this.content.cabinTiers[tierIdx + 1] ?? null;

    const card = document.createElement('div');
    card.className = 'hh-cabin-card';

    const head = document.createElement('div');
    head.className = 'hh-cabin-head';
    const title = document.createElement('div');
    title.className = 'hh-cabin-title';
    title.textContent = `🏡 T${currentTier.level} ${currentTier.name}`;
    const stats = document.createElement('span');
    stats.className = 'hh-tag hh-tag--gold';
    stats.textContent = `Safe Haven ${currentTier.fogPushRadius}r · 🏮+${currentTier.coziness}`;
    head.append(title, stats);

    const perk = document.createElement('div');
    perk.className = 'hh-muted-note';
    perk.textContent = currentTier.perkSummary;

    // Warmth Gauge
    const gaugeWrap = document.createElement('div');
    gaugeWrap.className = 'hh-warmth-gauge';
    const gaugeHead = document.createElement('div');
    gaugeHead.className = 'hh-need-head';
    const wLabel = document.createElement('span');
    wLabel.textContent = `🔥 Hearth Warmth (${vm.warmthTier.toUpperCase()})`;
    const wVal = document.createElement('span');
    wVal.textContent = `${Math.round(vm.cabinWarmth)} / 100`;
    gaugeHead.append(wLabel, wVal);

    const track = document.createElement('div');
    track.className = 'hh-need-track hh-need-track--lg';
    const fill = document.createElement('div');
    fill.className = `hh-need-fill is-warmth-${vm.warmthTier}`;
    fill.style.width = `${Math.max(0, Math.min(100, vm.cabinWarmth)).toFixed(0)}%`;
    track.appendChild(fill);
    gaugeWrap.append(gaugeHead, track);

    // Active Buffs
    const buffsRow = document.createElement('div');
    buffsRow.className = 'hh-tag-row';
    if (vm.buffs.ciderDaysLeft > 0) {
      buffsRow.appendChild(this.makeTag(`☕ Cider (${vm.buffs.ciderDaysLeft}d)`, 'gold'));
    }
    if (vm.buffs.incenseNightsLeft > 0) {
      buffsRow.appendChild(this.makeTag(`🕯️ Incense (${vm.buffs.incenseNightsLeft}n)`, 'mint'));
    }
    if (vm.buffs.hearthOilNightsLeft > 0) {
      buffsRow.appendChild(this.makeTag(`🪔 Hearth Oil (${vm.buffs.hearthOilNightsLeft}n)`, 'gold'));
    }
    if (vm.buffs.festivalActiveTonight) {
      buffsRow.appendChild(this.makeTag('🏮 Lantern Festival Tonight', 'gold'));
    }
    if (vm.buffs.petZoomies) {
      buffsRow.appendChild(this.makeTag('🐾 Pet Zoomies!', 'mint'));
    }

    // Stoke & Upgrade Buttons
    const btnRow = document.createElement('div');
    btnRow.className = 'hh-btn-row';

    const stokeBtn = document.createElement('button');
    stokeBtn.type = 'button';
    stokeBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    stokeBtn.disabled = vm.cabinWarmth >= 99;
    stokeBtn.textContent = vm.cabinWarmth >= 99 ? '🔥 Hearth Toasty' : '🔥 Stoke Hearth';
    stokeBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'STOKE_HEARTH' });
    });
    btnRow.appendChild(stokeBtn);

    card.append(head, perk, gaugeWrap);
    if (buffsRow.childElementCount > 0) card.appendChild(buffsRow);
    card.appendChild(btnRow);

    if (nextTier && nextTier.upgradeCost) {
      const upgBox = document.createElement('div');
      upgBox.className = 'hh-upgrade-box';
      const upgHead = document.createElement('div');
      upgHead.className = 'hh-upgrade-head';
      upgHead.textContent = `Next: T${nextTier.level} ${nextTier.name} (${nextTier.fogPushRadius}r · ${nextTier.maxHp} HP)`;

      const costRow = this.renderCostRow(nextTier.upgradeCost, vm);
      const canUp = canAffordCost(vm.wallet, nextTier.upgradeCost);

      const upgBtn = document.createElement('button');
      upgBtn.type = 'button';
      upgBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      upgBtn.disabled = !canUp;
      upgBtn.textContent = `⬆️ Upgrade Cabin to T${nextTier.level}`;
      upgBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'UPGRADE_CABIN' });
      });

      upgBox.append(upgHead, costRow, upgBtn);
      card.appendChild(upgBox);
    } else {
      const maxBadge = document.createElement('div');
      maxBadge.className = 'hh-tag hh-tag--gold';
      maxBadge.textContent = '★ Cabin Sanctuary Max Tier Reached';
      card.appendChild(maxBadge);
    }

    this.element.appendChild(card);
  }

  private renderRecipesSection(vm: UiViewModel): void {
    const title = document.createElement('div');
    title.className = 'hh-section-label';
    title.textContent = '⚗️ Apothecary & Bakery Crafting';
    this.element.appendChild(title);

    const builtIds = new Set(vm.buildings.filter((b) => !b.ruined).map((b) => b.defId));
    const grid = document.createElement('div');
    grid.className = 'hh-recipe-grid';

    for (const r of this.content.recipes.all()) {
      const stationDef = this.content.buildings.get(r.stationBuildingId);
      const hasStation = r.stationBuildingId === 'cabin_hearth' || builtIds.has(r.stationBuildingId);
      const affordable = canAffordCost(vm.wallet, r.inputs);
      const owned = Math.floor(vm.wallet[r.outputResourceId] ?? 0);
      const isConsumable =
        r.warmthDelta > 0 ||
        r.moraleDelta > 0 ||
        r.clearsSpooked ||
        r.overbrightNights > 0 ||
        r.triggersFestival;

      const card = document.createElement('div');
      card.className = hasStation ? 'hh-recipe-card' : 'hh-recipe-card is-locked';

      const head = document.createElement('div');
      head.className = 'hh-recipe-head';
      const name = document.createElement('span');
      name.className = 'hh-recipe-name';
      name.textContent = `${r.icon} ${r.label}`;
      const ownTag = document.createElement('span');
      ownTag.className = 'hh-tag';
      ownTag.textContent = `×${owned}`;
      head.append(name, ownTag);

      const desc = document.createElement('div');
      desc.className = 'hh-recipe-desc';
      desc.textContent = r.description;

      const costRow = this.renderCostRow(r.inputs, vm);

      const stationNote = document.createElement('div');
      stationNote.className = 'hh-muted-note';
      stationNote.textContent = hasStation
        ? `Station: ${stationDef.icon} ${stationDef.shortLabel}`
        : `Requires: ${stationDef.icon} ${stationDef.label}`;

      const btnRow = document.createElement('div');
      btnRow.className = 'hh-btn-row';

      const craftBtn = document.createElement('button');
      craftBtn.type = 'button';
      craftBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
      craftBtn.disabled = !hasStation || !affordable;
      craftBtn.textContent = '⚗️ Craft';
      craftBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'CRAFT_RECIPE', recipeId: r.id });
      });
      btnRow.appendChild(craftBtn);

      if (isConsumable) {
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
        useBtn.disabled = owned <= 0;
        useBtn.textContent = '✨ Use';
        useBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'USE_ITEM', recipeId: r.id });
        });
        btnRow.appendChild(useBtn);
      }

      card.append(head, desc, costRow, stationNote, btnRow);
      grid.appendChild(card);
    }

    this.element.appendChild(grid);
  }

  private renderShrinesAndLighthouseSection(vm: UiViewModel): void {
    const tierDef =
      this.content.reclamationTiers[
        Math.min(this.content.reclamationTiers.length - 1, vm.reclamationTier)
      ];

    const headLabel = document.createElement('div');
    headLabel.className = 'hh-section-label';
    headLabel.textContent = `⛩️ Island Shrines (${vm.cleansedShrinesCount}/6) & Reclamation (${Math.round(vm.reclaimedPct)}%)`;
    this.element.appendChild(headLabel);

    const progCard = document.createElement('div');
    progCard.className = 'hh-reclaim-card';
    const progTitle = document.createElement('div');
    progTitle.className = 'hh-reclaim-title';
    progTitle.textContent = `Tier ${tierDef.tier}: ${tierDef.title}`;
    const progSub = document.createElement('div');
    progSub.className = 'hh-muted-note';
    progSub.textContent = tierDef.summary;
    const track = document.createElement('div');
    track.className = 'hh-need-track hh-need-track--lg';
    const fill = document.createElement('div');
    fill.className = 'hh-need-fill is-reclaim';
    fill.style.width = `${Math.max(0, Math.min(100, vm.reclaimedPct)).toFixed(1)}%`;
    track.appendChild(fill);
    progCard.append(progTitle, track, progSub);
    this.element.appendChild(progCard);

    // Grand Lighthouse Climax / Post-Reclamation Endgame Card
    const lhDef = this.content.buildings.get('grand_lighthouse');
    const lhCard = document.createElement('div');
    lhCard.className = vm.lighthouseLit
      ? 'hh-lighthouse-card is-lit'
      : 'hh-lighthouse-card';

    const lhTitle = document.createElement('div');
    lhTitle.className = 'hh-lighthouse-title';
    lhTitle.textContent = vm.lighthouseLit
      ? `🗼 Sovereign Halloween Isle — ${lhDef.label} Lit!`
      : `🗼 ${lhDef.label}`;
    lhCard.appendChild(lhTitle);

    if (!vm.lighthouseLit) {
      const lhDesc = document.createElement('div');
      lhDesc.className = 'hh-muted-note';
      lhDesc.textContent =
        'Reclaim Sunken Lighthouse Cape & cleanse 6 Shrines (or reach 80% reclaimed) to banish Ancient Miasma shore-to-shore!';
      const lhCost = this.renderCostRow(lhDef.cost, vm);
      const canAffordLh = canAffordCost(vm.wallet, lhDef.cost);
      const lightBtn = document.createElement('button');
      lightBtn.type = 'button';
      lightBtn.className = 'hh-btn hh-btn--primary';
      lightBtn.disabled = !vm.canLightLighthouse || !canAffordLh;
      lightBtn.textContent = vm.canLightLighthouse
        ? '🗼 Light the Grand Lighthouse!'
        : `🗼 Progress: ${vm.cleansedShrinesCount}/6 Shrines · ${Math.round(vm.reclaimedPct)}%`;
      lightBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'LIGHT_GRAND_LIGHTHOUSE' });
      });
      lhCard.append(lhDesc, lhCost, lightBtn);
    } else {
      const endDesc = document.createElement('div');
      endDesc.className = 'hh-muted-note';
      endDesc.textContent =
        'Ancient Miasma is banished forever! Enjoy Peaceful Eternal Autumn or summon optional Coastal Raids whenever you wish.';
      lhCard.appendChild(endDesc);

      const peaceBtn = document.createElement('button');
      peaceBtn.type = 'button';
      peaceBtn.className = 'hh-toggle-row';
      const pt = document.createElement('span');
      pt.className = 'hh-toggle-title';
      pt.textContent = '🍂 Peaceful Eternal Autumn';
      const pp = document.createElement('span');
      pp.className = vm.peacefulMode ? 'hh-toggle-pill' : 'hh-toggle-pill is-off';
      pp.textContent = vm.peacefulMode ? 'PEACEFUL' : 'RAIDS ON';
      peaceBtn.append(pt, pp);
      peaceBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({
          type: 'SET_PEACEFUL_MODE',
          enabled: !vm.peacefulMode,
        });
      });

      const raidRow = document.createElement('div');
      raidRow.className = 'hh-raid-row';
      const modSelect = document.createElement('select');
      modSelect.className = 'hh-select';
      for (const mId of RAID_MODIFIERS) {
        const mDef = this.content.moonModifiers[mId];
        const opt = document.createElement('option');
        opt.value = mId;
        opt.textContent = `${mDef.icon} ${mDef.label}`;
        opt.selected = mId === this.selectedRaidMod;
        modSelect.appendChild(opt);
      }
      modSelect.addEventListener('change', () => {
        this.selectedRaidMod = modSelect.value as MoonModifier;
      });

      const raidBtn = document.createElement('button');
      raidBtn.type = 'button';
      raidBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
      raidBtn.textContent = '🌊 Launch Coastal Raid';
      raidBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({
          type: 'TRIGGER_COASTAL_RAID',
          modifier: this.selectedRaidMod,
        });
      });

      raidRow.append(modSelect, raidBtn);
      lhCard.append(peaceBtn, raidRow);
    }
    this.element.appendChild(lhCard);

    // All 8 Island Shrines list (driven by content.shrines.all())
    const shrineList = document.createElement('div');
    shrineList.className = 'hh-card-list';

    for (const sDef of this.content.shrines.all()) {
      const entity = vm.shrines.find((s) => s.shrineId === sDef.id);
      const discovered = entity?.discovered ?? false;
      const cleansed = entity?.cleansed ?? false;
      const biome = this.content.biomes.get(sDef.biomeId);

      const card = document.createElement('div');
      card.className = cleansed
        ? 'hh-shrine-card is-cleansed'
        : discovered
          ? 'hh-shrine-card is-discovered'
          : 'hh-shrine-card is-shrouded';

      const head = document.createElement('div');
      head.className = 'hh-shrine-head';
      const name = document.createElement('span');
      name.className = 'hh-shrine-name';
      name.textContent = `${sDef.icon} ${sDef.label}`;
      const badge = this.makeTag(
        cleansed ? 'Cleansed ✓' : discovered ? 'Discovered' : 'In Miasma',
        cleansed ? 'mint' : discovered ? 'gold' : 'dim',
      );
      head.append(name, badge);

      const sub = document.createElement('div');
      sub.className = 'hh-muted-note';
      const extras: string[] = [biome.label];
      if (sDef.rescuesVillagerId) {
        extras.push(`Rescues ${this.content.villagers.get(sDef.rescuesVillagerId).name}`);
      }
      if (sDef.unlocksPetId) {
        extras.push(`Befriends ${this.content.pets.get(sDef.unlocksPetId).name}`);
      }
      sub.textContent = extras.join(' · ');

      card.append(head, sub);

      if (discovered && !cleansed && !sDef.isLighthouseCape) {
        card.appendChild(this.renderCostRow(sDef.cleanseCost, vm));
      }

      const btnRow = document.createElement('div');
      btnRow.className = 'hh-btn-row';

      if (entity && (discovered || cleansed)) {
        const locBtn = document.createElement('button');
        locBtn.type = 'button';
        locBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
        locBtn.textContent = '📍 Locate';
        locBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onFocusWorld(entity.tx + 0.5, entity.ty + 0.5);
        });
        btnRow.appendChild(locBtn);
      }

      if (discovered && !cleansed && !sDef.isLighthouseCape) {
        const canCleanse = canAffordCost(vm.wallet, sDef.cleanseCost);
        const clBtn = document.createElement('button');
        clBtn.type = 'button';
        clBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
        clBtn.disabled = !canCleanse;
        clBtn.textContent = '✨ Cleanse Shrine';
        clBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'CLEANSE_SHRINE', shrineId: sDef.id });
        });
        btnRow.appendChild(clBtn);
      }

      if (cleansed && entity) {
        const blBtn = document.createElement('button');
        blBtn.type = 'button';
        blBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
        blBtn.disabled = entity.usedToday;
        blBtn.textContent = entity.usedToday
          ? '🌟 Blessing Used ✓'
          : `🌟 ${sDef.dailyBlessingLabel}`;
        blBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'USE_SHRINE_BLESSING', shrineId: sDef.id });
        });
        btnRow.appendChild(blBtn);
      }

      if (btnRow.childElementCount > 0) card.appendChild(btnRow);
      shrineList.appendChild(card);
    }

    this.element.appendChild(shrineList);
  }

  private renderCostRow(
    cost: Partial<Record<string, number>>,
    vm: UiViewModel,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'hh-cost-chips';
    for (const ch of buildCostChips(cost, vm.wallet, this.content)) {
      const span = document.createElement('span');
      span.className = ch.enough ? 'hh-cost-chip is-ok' : 'hh-cost-chip is-missing';
      span.textContent = `${ch.icon} ${ch.amount}`;
      span.title = `${ch.label}: have ${Math.floor(ch.have)}, need ${ch.amount}`;
      row.appendChild(span);
    }
    return row;
  }

  private makeTag(text: string, tone: 'gold' | 'mint' | 'dim'): HTMLSpanElement {
    const el = document.createElement('span');
    el.className =
      tone === 'gold'
        ? 'hh-tag hh-tag--gold'
        : tone === 'mint'
          ? 'hh-tag hh-tag--mint'
          : 'hh-tag';
    el.textContent = text;
    return el;
  }
}
