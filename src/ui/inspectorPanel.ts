import type { ContentRegistries } from '../content/registry.ts';
import type { TowerTargeting } from '../core/types.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { BuildingEntity, ShrineEntity, UiViewModel } from '../sim/state.ts';
import {
  buildCostChips,
  canAffordCost,
  formatHeartsBar,
  formatStarsBar,
  getPetStars,
  getVillagerHearts,
  type UiStore,
} from './store.ts';

const TARGETING_CYCLE: readonly { id: TowerTargeting; label: string }[] = [
  { id: 'closest', label: 'Closest' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'fastest', label: 'Fastest' },
  { id: 'fogborn', label: 'Fogborn / Stealth' },
];

export class InspectorPanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;
  private lastKey = '';

  constructor(content: ContentRegistries, store: UiStore, callbacks: HudActionCallbacks) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-inspector-panel';
  }

  sync(vm: UiViewModel): void {
    const ui = this.store.getState();
    const now = Date.now();
    const salvageArmed =
      ui.selectedEntityId !== null && this.store.isSalvageArmed(ui.selectedEntityId, now);

    const key = [
      vm.revision,
      ui.selectedEntityKind ?? '',
      ui.selectedEntityId ?? 0,
      ui.selectedTile ? `${ui.selectedTile.tx},${ui.selectedTile.ty}` : '',
      salvageArmed ? 'armed' : 'idle',
    ].join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.element.replaceChildren();

    if (ui.selectedEntityKind === 'building' && ui.selectedEntityId !== null) {
      const b = vm.buildings.find((x) => x.id === ui.selectedEntityId);
      if (b) {
        this.renderBuildingInspector(b, vm, now);
        return;
      }
    }

    if (ui.selectedEntityKind === 'shrine' && ui.selectedEntityId !== null) {
      const sh = vm.shrines.find((x) => x.id === ui.selectedEntityId);
      if (sh) {
        this.renderShrineInspector(sh, vm);
        return;
      }
    }

    if (ui.selectedEntityKind === 'villager' && ui.selectedEntityId !== null) {
      const v = vm.villagers.find((x) => x.id === ui.selectedEntityId);
      if (v) {
        this.renderVillagerQuickInspector(v.id, vm);
        return;
      }
    }

    if (ui.selectedEntityKind === 'pet' && ui.selectedEntityId !== null) {
      const pet = vm.pets.find((x) => x.id === ui.selectedEntityId);
      if (pet) {
        this.renderPetQuickInspector(pet.id, vm);
        return;
      }
    }

    if (ui.selectedEntityKind === 'crop' && ui.selectedTile) {
      this.renderCropInspector(ui.selectedTile.tx, ui.selectedTile.ty, vm);
      return;
    }

    this.renderFallbackInspector(vm);
  }

  private renderBuildingInspector(b: BuildingEntity, vm: UiViewModel, nowMs: number): void {
    const def = this.content.buildings.get(b.defId);
    const card = document.createElement('div');
    card.className = b.ruined ? 'hh-insp-card is-ruined' : 'hh-insp-card';

    const head = document.createElement('div');
    head.className = 'hh-insp-head';
    const title = document.createElement('div');
    title.className = 'hh-insp-title';
    title.textContent = `${def.icon} ${def.label}`;
    const badge = document.createElement('span');
    badge.className = b.ruined
      ? 'hh-tag hh-tag--warn'
      : b.overbright
        ? 'hh-tag hh-tag--mint'
        : 'hh-tag hh-tag--gold';
    badge.textContent = b.ruined
      ? 'Battered Ruin'
      : b.constructionProgress < 1
        ? `Building ${Math.round(b.constructionProgress * 100)}%`
        : b.overbright
          ? `Lv ${b.level} · Overbright ✨`
          : `Lv ${b.level} / ${def.maxLevel}`;
    head.append(title, badge);
    card.appendChild(head);

    const desc = document.createElement('div');
    desc.className = 'hh-muted-note';
    desc.textContent = b.ruined
      ? 'Layout & upgrade level preserved! Tinkers auto-mend ruins at Dawn/Dusk, or click Repair now.'
      : def.description;
    card.appendChild(desc);

    // HP Gauge
    const hpPct = b.maxHp > 0 ? Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100)) : 0;
    const hpRow = document.createElement('div');
    hpRow.className = 'hh-need-row';
    const hpHead = document.createElement('div');
    hpHead.className = 'hh-need-head';
    const hl = document.createElement('span');
    hl.textContent = 'Integrity';
    const hv = document.createElement('span');
    hv.textContent = `${Math.ceil(b.hp)} / ${b.maxHp} HP`;
    hpHead.append(hl, hv);
    const hpTrack = document.createElement('div');
    hpTrack.className = 'hh-need-track';
    const hpFill = document.createElement('div');
    hpFill.className = hpPct < 40 ? 'hh-need-fill is-danger' : 'hh-need-fill is-social';
    hpFill.style.width = `${hpPct.toFixed(0)}%`;
    hpTrack.appendChild(hpFill);
    hpRow.append(hpHead, hpTrack);
    card.appendChild(hpRow);

    // Stats Tags
    const tags = document.createElement('div');
    tags.className = 'hh-tag-row';
    tags.appendChild(this.makeTag(`📍 (${b.tx}, ${b.ty})`));
    if (def.coziness > 0) tags.appendChild(this.makeTag(`🏮 +${def.coziness} Coziness`));
    if (def.fogPushRadius > 0) {
      const r = def.fogPushRadius + (b.overbright ? def.overbrightBonus : 0);
      tags.appendChild(this.makeTag(`🔥 Fog ${r}r`));
    }
    if (def.housingCap > 0) {
      const cap = def.housingCap + (b.level > 1 ? 1 : 0);
      tags.appendChild(this.makeTag(`🛏️ ${b.assignedVillagerIds.length}/${cap} Residents`));
    }
    if (def.jobId) {
      const job = this.content.jobs.get(def.jobId);
      const slots = def.jobSlots + (b.level > 1 ? 1 : 0);
      tags.appendChild(this.makeTag(`${job.icon} ${b.assignedVillagerIds.length}/${slots} ${job.label}`));
    }
    if (def.combat) {
      tags.appendChild(this.makeTag(`⚔️ ${def.combat.damage} dmg · ${def.combat.range}r`));
      if (def.combat.antiAir) tags.appendChild(this.makeTag('🪽 Anti-Air'));
      if (def.combat.stripsShroud) tags.appendChild(this.makeTag('🔔 Strips Shroud'));
    }
    card.appendChild(tags);

    // Tower Targeting Mode Cycle
    if (def.combat && def.combat.projectileKind !== 'none' && !b.ruined) {
      const targSection = document.createElement('div');
      targSection.className = 'hh-target-row';
      const targLabel = document.createElement('span');
      targLabel.className = 'hh-section-label';
      targLabel.textContent = '🎯 Tower Targeting';

      const curMeta = TARGETING_CYCLE.find((t) => t.id === b.targeting) ?? TARGETING_CYCLE[0];
      const cycleBtn = document.createElement('button');
      cycleBtn.type = 'button';
      cycleBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
      cycleBtn.textContent = `Mode: ${curMeta.label} ↻`;
      cycleBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        const idx = TARGETING_CYCLE.findIndex((t) => t.id === b.targeting);
        const next = TARGETING_CYCLE[(idx + 1) % TARGETING_CYCLE.length].id;
        this.callbacks.onDispatch({
          type: 'SET_TOWER_TARGETING',
          entityId: b.id,
          targeting: next,
        });
      });

      targSection.append(targLabel, cycleBtn);
      card.appendChild(targSection);
    }

    // Primary Actions (Repair / Upgrade / Focus)
    const actions = document.createElement('div');
    actions.className = 'hh-btn-row';

    if (b.ruined || b.hp < b.maxHp) {
      const repairBtn = document.createElement('button');
      repairBtn.type = 'button';
      repairBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      repairBtn.textContent = b.ruined ? '🔧 Rebuild Ruin' : '🔧 Repair';
      repairBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'REPAIR_BUILDING', entityId: b.id });
      });
      actions.appendChild(repairBtn);
    }

    if (b.defId === 'cabin_hearth') {
      const openCabin = document.createElement('button');
      openCabin.type = 'button';
      openCabin.className = 'hh-btn hh-btn--primary hh-btn--sm';
      openCabin.textContent = '🏡 Open Hearth & Upgrades';
      openCabin.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.openDrawer('cabin');
      });
      actions.appendChild(openCabin);
    } else if (!b.ruined && b.level < def.maxLevel && def.upgradeCost) {
      const canUp = canAffordCost(vm.wallet, def.upgradeCost);
      const costStr = buildCostChips(def.upgradeCost, vm.wallet, this.content)
        .map((c) => `${c.icon}${c.amount}`)
        .join(' ');
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      upBtn.disabled = !canUp;
      upBtn.textContent = `⬆️ Upgrade (${costStr})`;
      upBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'UPGRADE_BUILDING', entityId: b.id });
      });
      actions.appendChild(upBtn);
    }

    const focusBtn = document.createElement('button');
    focusBtn.type = 'button';
    focusBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    focusBtn.textContent = '📍 Focus';
    focusBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onFocusWorld(b.tx + b.width * 0.5, b.ty + b.height * 0.5);
    });
    actions.appendChild(focusBtn);
    card.appendChild(actions);

    // 2-Tap Salvage Guard (disabled for civic structures)
    if (def.category !== 'civic') {
      const armed = this.store.isSalvageArmed(b.id, nowMs);
      const salvageBtn = document.createElement('button');
      salvageBtn.type = 'button';
      salvageBtn.className = armed
        ? 'hh-btn hh-btn--danger hh-btn--sm is-pulsing'
        : 'hh-btn hh-btn--ghost-danger hh-btn--sm';
      salvageBtn.textContent = armed
        ? '⚠️ Tap Again to Confirm Salvage (75% Refund)'
        : '🪓 Salvage Structure (75% Refund)';
      salvageBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        const confirmed = this.store.requestSalvageConfirm(b.id, Date.now());
        if (confirmed) {
          this.callbacks.onDispatch({ type: 'SALVAGE_BUILDING', entityId: b.id });
          this.store.selectEntity(null, null);
        }
      });
      card.appendChild(salvageBtn);
    }

    this.element.appendChild(card);
  }

  private renderShrineInspector(sh: ShrineEntity, vm: UiViewModel): void {
    const def = this.content.shrines.get(sh.shrineId);
    const biome = this.content.biomes.get(sh.biomeId);

    const card = document.createElement('div');
    card.className = 'hh-insp-card';

    const head = document.createElement('div');
    head.className = 'hh-insp-head';
    const title = document.createElement('div');
    title.className = 'hh-insp-title';
    title.textContent = `${def.icon} ${def.label}`;
    const badge = document.createElement('span');
    badge.className = sh.cleansed ? 'hh-tag hh-tag--mint' : 'hh-tag hh-tag--gold';
    badge.textContent = sh.cleansed ? 'Cleansed ✓' : sh.discovered ? 'Discovered' : 'Shrouded';
    head.append(title, badge);

    const lore = document.createElement('div');
    lore.className = 'hh-muted-note';
    lore.textContent = `${biome.label} — ${def.loreSummary}`;

    card.append(head, lore);

    const rewardTags = document.createElement('div');
    rewardTags.className = 'hh-tag-row';
    rewardTags.appendChild(this.makeTag(`🔥 Fog Push +${def.fogPushRadius}r`));
    if (def.rescuesVillagerId) {
      rewardTags.appendChild(
        this.makeTag(`👤 Rescues ${this.content.villagers.get(def.rescuesVillagerId).name}`),
      );
    }
    if (def.unlocksPetId) {
      rewardTags.appendChild(
        this.makeTag(`🐾 Unlocks ${this.content.pets.get(def.unlocksPetId).name}`),
      );
    }
    card.appendChild(rewardTags);

    if (!sh.cleansed) {
      const costRow = document.createElement('div');
      costRow.className = 'hh-cost-chips';
      for (const c of buildCostChips(def.cleanseCost, vm.wallet, this.content)) {
        const sp = document.createElement('span');
        sp.className = c.enough ? 'hh-cost-chip is-ok' : 'hh-cost-chip is-missing';
        sp.textContent = `${c.icon} ${c.amount}`;
        costRow.appendChild(sp);
      }
      card.appendChild(costRow);
    }

    const actions = document.createElement('div');
    actions.className = 'hh-btn-row';

    if (def.isLighthouseCape && !vm.lighthouseLit) {
      const lhBtn = document.createElement('button');
      lhBtn.type = 'button';
      lhBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      lhBtn.disabled = !vm.canLightLighthouse;
      lhBtn.textContent = '🗼 Light Grand Lighthouse';
      lhBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'LIGHT_GRAND_LIGHTHOUSE' });
      });
      actions.appendChild(lhBtn);
    } else if (!sh.cleansed) {
      const canAfford = canAffordCost(vm.wallet, def.cleanseCost);
      const clBtn = document.createElement('button');
      clBtn.type = 'button';
      clBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      clBtn.disabled = !sh.discovered || !canAfford;
      clBtn.textContent = '✨ Cleanse Shrine';
      clBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
      });
      actions.appendChild(clBtn);
    } else {
      const blBtn = document.createElement('button');
      blBtn.type = 'button';
      blBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      blBtn.disabled = sh.usedToday;
      blBtn.textContent = sh.usedToday
        ? '🌟 Daily Blessing Claimed ✓'
        : `🌟 ${def.dailyBlessingLabel}`;
      blBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
      });
      actions.appendChild(blBtn);
    }

    const focusBtn = document.createElement('button');
    focusBtn.type = 'button';
    focusBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    focusBtn.textContent = '📍 Focus';
    focusBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onFocusWorld(sh.tx + 0.5, sh.ty + 0.5);
    });
    actions.appendChild(focusBtn);

    card.appendChild(actions);
    this.element.appendChild(card);
  }

  private renderVillagerQuickInspector(villagerId: number, vm: UiViewModel): void {
    const v = vm.villagers.find((x) => x.id === villagerId);
    if (!v) return;
    const card = document.createElement('div');
    card.className = 'hh-insp-card';

    const title = document.createElement('div');
    title.className = 'hh-insp-title';
    title.textContent = `👤 ${v.name} — ${v.title}`;

    const sub = document.createElement('div');
    sub.className = 'hh-muted-note';
    const job = v.jobId ? this.content.jobs.get(v.jobId) : null;
    sub.textContent = `${formatHeartsBar(getVillagerHearts(v.playerFriendship))} · ${job ? `${job.icon} ${job.label}` : 'Unassigned'} · Mood: ${v.mood}`;

    const row = document.createElement('div');
    row.className = 'hh-btn-row';

    const chatBtn = document.createElement('button');
    chatBtn.type = 'button';
    chatBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    chatBtn.disabled = v.chattedToday;
    chatBtn.textContent = v.chattedToday ? '💬 Chatted ✓' : '💬 Chat';
    chatBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'CHAT_VILLAGER', villagerId: v.id });
    });

    const openCard = document.createElement('button');
    openCard.type = 'button';
    openCard.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    openCard.textContent = '📋 Full Character Card';
    openCard.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.setTownSubTab('card');
      this.store.openDrawer('town');
    });

    row.append(chatBtn, openCard);
    card.append(title, sub, row);
    this.element.appendChild(card);
  }

  private renderPetQuickInspector(petEntityId: number, vm: UiViewModel): void {
    const pet = vm.pets.find((p) => p.id === petEntityId);
    if (!pet) return;
    const def = this.content.pets.get(pet.petId);

    const card = document.createElement('div');
    card.className = 'hh-insp-card';
    const title = document.createElement('div');
    title.className = 'hh-insp-title';
    title.textContent = `${def.icon} ${def.name} (${def.species})`;
    const sub = document.createElement('div');
    sub.className = 'hh-muted-note';
    sub.textContent = `${formatStarsBar(getPetStars(pet.affection))} · ${def.perkSummary}`;

    const row = document.createElement('div');
    row.className = 'hh-btn-row';

    const petBtn = document.createElement('button');
    petBtn.type = 'button';
    petBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    petBtn.textContent = pet.pettedToday ? '💛 Petted ✓' : '💛 Pet';
    petBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'PET_COMPANION', petId: pet.petId });
    });

    const openPets = document.createElement('button');
    openPets.type = 'button';
    openPets.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    openPets.textContent = '🐾 All Companions';
    openPets.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.store.openDrawer('pets');
    });

    row.append(petBtn, openPets);
    card.append(title, sub, row);
    this.element.appendChild(card);
  }

  private renderCropInspector(tx: number, ty: number, vm: UiViewModel): void {
    const cropDef = this.content.crops.get(vm.selectedSeed);
    const card = document.createElement('div');
    card.className = 'hh-insp-card';

    const title = document.createElement('div');
    title.className = 'hh-insp-title';
    title.textContent = `🌱 Garden Plot (${tx}, ${ty})`;
    const sub = document.createElement('div');
    sub.className = 'hh-muted-note';
    sub.textContent = `Active seed: ${cropDef.icon} ${cropDef.label} (${cropDef.growthDays}d · +${cropDef.harvestEmbers}✨). Water daily for 2× harvest bonus!`;

    const tendBtn = document.createElement('button');
    tendBtn.type = 'button';
    tendBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    tendBtn.textContent = '🌱 Tend / Water / Harvest Plot';
    tendBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'TEND_TILE', tx, ty, seedId: vm.selectedSeed });
    });

    card.append(title, sub, tendBtn);
    this.element.appendChild(card);
  }

  private renderFallbackInspector(vm: UiViewModel): void {
    if (vm.activeBoss) {
      const bossDef = this.content.enemies.get('brine_herald');
      const bossCard = document.createElement('div');
      bossCard.className = 'hh-insp-card is-ruined';
      const title = document.createElement('div');
      title.className = 'hh-insp-title';
      title.textContent = `${bossDef.icon} Active Threat: ${vm.activeBoss.name}`;
      const sub = document.createElement('div');
      sub.className = 'hh-muted-note';
      sub.textContent = `${Math.ceil(vm.activeBoss.hp)} / ${Math.ceil(vm.activeBoss.maxHp)} HP — ${bossDef.description}`;
      bossCard.append(title, sub);
      this.element.appendChild(bossCard);
    }

    const ruins = vm.buildings.filter((b) => b.ruined || b.hp < b.maxHp);
    if (ruins.length > 0) {
      const ruinCard = document.createElement('div');
      ruinCard.className = 'hh-insp-card';
      const head = document.createElement('div');
      head.className = 'hh-insp-title';
      head.textContent = `🔧 Needs Repair (${ruins.length})`;
      ruinCard.appendChild(head);

      const list = document.createElement('div');
      list.className = 'hh-btn-row';
      for (const r of ruins.slice(0, 4)) {
        const bDef = this.content.buildings.get(r.defId);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
        btn.textContent = `${bDef.icon} ${bDef.shortLabel}`;
        btn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.store.selectEntity(r.id, 'building');
          this.callbacks.onFocusWorld(r.tx + r.width * 0.5, r.ty + r.height * 0.5);
        });
        list.appendChild(btn);
      }
      ruinCard.appendChild(list);
      this.element.appendChild(ruinCard);
    }

    const empty = document.createElement('div');
    empty.className = 'hh-empty-card';
    empty.textContent =
      'Tap any building, battered ruin, shrine, crop plot, villager, or pet on the island to inspect stats, upgrade, cycle tower targeting, or claim daily blessings.';
    this.element.appendChild(empty);
  }

  private makeTag(text: string): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'hh-tag';
    el.textContent = text;
    return el;
  }
}
