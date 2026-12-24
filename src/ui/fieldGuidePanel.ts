import type { ContentRegistries } from '../content/registry.ts';
import type { HudActionCallbacks } from '../platform/types.ts';

type GuideTab = 'biomes' | 'crops' | 'jobs' | 'buildings' | 'enemies' | 'shrines' | 'controls';

const GUIDE_TABS: readonly { id: GuideTab; icon: string; label: string }[] = [
  { id: 'biomes', icon: '🗺️', label: 'Biomes' },
  { id: 'crops', icon: '🎃', label: 'Crops' },
  { id: 'jobs', icon: '⚒️', label: 'Jobs' },
  { id: 'buildings', icon: '🏠', label: 'Builds' },
  { id: 'enemies', icon: '👻', label: 'Beasts' },
  { id: 'shrines', icon: '⛩️', label: 'Shrines' },
  { id: 'controls', icon: '🎮', label: 'Controls' },
];

export class FieldGuidePanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly callbacks: HudActionCallbacks;
  private activeTab: GuideTab = 'biomes';
  private readonly tabRowEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;

  constructor(content: ContentRegistries, callbacks: HudActionCallbacks) {
    this.content = content;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-guide-panel';

    this.tabRowEl = document.createElement('div');
    this.tabRowEl.className = 'hh-chip-scroll';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'hh-card-list';

    this.element.append(this.tabRowEl, this.bodyEl);
    this.render();
  }

  private render(): void {
    this.tabRowEl.replaceChildren();
    for (const tab of GUIDE_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-filter-chip';
      btn.classList.toggle('is-active', this.activeTab === tab.id);
      btn.textContent = `${tab.icon} ${tab.label}`;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.activeTab = tab.id;
        this.render();
      });
      this.tabRowEl.appendChild(btn);
    }

    this.bodyEl.replaceChildren();
    switch (this.activeTab) {
      case 'biomes':
        this.renderBiomes();
        break;
      case 'crops':
        this.renderCrops();
        break;
      case 'jobs':
        this.renderJobs();
        break;
      case 'buildings':
        this.renderBuildings();
        break;
      case 'enemies':
        this.renderEnemies();
        break;
      case 'shrines':
        this.renderShrines();
        break;
      case 'controls':
        this.renderControls();
        break;
    }
  }

  private renderBiomes(): void {
    for (const b of this.content.biomes.all()) {
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const swatch = document.createElement('span');
      swatch.className = 'hh-color-swatch';
      swatch.style.background = `linear-gradient(135deg, ${b.paletteReclaimed.ground} 50%, ${b.paletteReclaimed.accent} 50%)`;

      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = b.label;

      const mult = document.createElement('span');
      mult.className = 'hh-tag';
      mult.textContent = b.cropGrowthMult > 0 ? `🌱 ${Math.round(b.cropGrowthMult * 100)}%` : '🌊 Sea';
      head.append(swatch, title, mult);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = b.subtitle;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      if (b.shrineId) {
        const sh = this.content.shrines.get(b.shrineId);
        tags.appendChild(this.tag(`${sh.icon} ${sh.label}`));
      }
      for (const obs of b.nativeObstacles) {
        tags.appendChild(this.tag(this.content.obstacles[obs].label));
      }

      card.append(head, desc);
      if (tags.childElementCount > 0) card.appendChild(tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderCrops(): void {
    for (const c of this.content.crops.all()) {
      const biome = this.content.biomes.get(c.unlockBiome);
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = `${c.icon} ${c.label}`;
      const pill = this.tag(`${c.growthDays}d${c.perennial ? ' Perennial' : ''}`);
      head.append(title, pill);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = c.description;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      tags.append(
        this.tag(`Seed ${c.seedCostEmbers}✨`),
        this.tag(`Yield +${c.harvestEmbers}✨ +${c.harvestProvisions}🎃`),
        this.tag(biome.label),
      );
      if (c.bonusResourceId) {
        const bonus = this.content.resources.get(c.bonusResourceId);
        tags.appendChild(this.tag(`Bonus ${bonus.icon} ${bonus.shortLabel}`));
      }

      card.append(head, desc, tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderJobs(): void {
    for (const j of this.content.jobs.all()) {
      const wp = this.content.buildings.get(j.workplaceBuildingId);
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = `${j.icon} ${j.label}`;
      const shift = this.tag(j.shiftType === 'night' ? '🌙 Night Shift' : '☀️ Day Shift');
      head.append(title, shift);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = j.dutySummary;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      tags.appendChild(this.tag(`${wp.icon} ${wp.shortLabel}`));
      for (const [resId, amt] of Object.entries(j.dailyOutputs)) {
        const r = this.content.resources.tryGet(resId);
        tags.appendChild(this.tag(`+${amt} ${r?.icon ?? ''}`));
      }
      for (const tr of j.preferredTraits) {
        tags.appendChild(this.tag(`✦ ${this.content.traits.get(tr).label}`));
      }

      card.append(head, desc, tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderBuildings(): void {
    for (const b of this.content.buildings.all()) {
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = `${b.icon} ${b.label}`;
      const tier = this.tag(`T${b.unlockTier} · ${b.size[0]}×${b.size[1]}`);
      head.append(title, tier);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = b.description;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      tags.appendChild(this.tag(`❤️ ${b.maxHp}`));
      if (b.coziness > 0) tags.appendChild(this.tag(`🏮 +${b.coziness}`));
      if (b.fogPushRadius > 0) tags.appendChild(this.tag(`🔥 ${b.fogPushRadius}r`));
      if (b.housingCap > 0) tags.appendChild(this.tag(`🛏️ ${b.housingCap} Beds`));
      if (b.combat) tags.appendChild(this.tag(`⚔️ ${b.combat.damage} dmg`));

      card.append(head, desc, tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderEnemies(): void {
    for (const e of this.content.enemies.all()) {
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = `${e.icon} ${e.label}`;
      const nightTag = this.tag(e.isBoss ? '👑 Boss' : `Night ${e.minNight}+`);
      head.append(title, nightTag);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = e.description;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      tags.append(
        this.tag(`❤️ ${e.baseHp}`),
        this.tag(`⚔️ ${e.damage}`),
        this.tag(`💨 ${e.speed.toFixed(2)}`),
        this.tag(`✨ +${e.emberDrop}`),
      );
      if (e.flying) tags.appendChild(this.tag('🪽 Flying'));
      if (e.startsStealthed) tags.appendChild(this.tag('👁️ Stealth'));
      if (e.shroudRadius > 0) tags.appendChild(this.tag('🌫️ Dims Beacons'));

      card.append(head, desc, tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderShrines(): void {
    for (const s of this.content.shrines.all()) {
      const biome = this.content.biomes.get(s.biomeId);
      const card = document.createElement('div');
      card.className = 'hh-guide-card';

      const head = document.createElement('div');
      head.className = 'hh-guide-head';
      const title = document.createElement('span');
      title.className = 'hh-guide-title';
      title.textContent = `${s.icon} ${s.label}`;
      const bTag = this.tag(biome.label);
      head.append(title, bTag);

      const desc = document.createElement('div');
      desc.className = 'hh-muted-note';
      desc.textContent = s.loreSummary;

      const tags = document.createElement('div');
      tags.className = 'hh-tag-row';
      tags.appendChild(this.tag(`🌟 ${s.dailyBlessingLabel}`));
      if (s.rescuesVillagerId) {
        tags.appendChild(this.tag(`👤 ${this.content.villagers.get(s.rescuesVillagerId).name}`));
      }
      if (s.unlocksPetId) {
        tags.appendChild(this.tag(`🐾 ${this.content.pets.get(s.unlocksPetId).name}`));
      }

      card.append(head, desc, tags);
      this.bodyEl.appendChild(card);
    }
  }

  private renderControls(): void {
    const groups: Array<{ title: string; items: Array<[string, string]> }> = [
      {
        title: '⌨️ Keyboard & Mouse',
        items: [
          ['WASD / Arrows', 'Pan island camera'],
          ['Scroll / Ctrl+Pinch', 'Zoom camera'],
          ['Left Click / Drag', 'Tend, paint-plant, build or cast Spark'],
          ['1 – 8', 'Select Seed or Structure slot'],
          ['B / Q', 'Toggle Build / Tend mode'],
          ['T / P / C', 'Open Town / Pets / Cabin drawer'],
          ['M / G / Esc', 'Minimap / Almanac / Close Drawer'],
          ['Space / N / H', 'Pause / Dusk Bell / Home Cabin'],
        ],
      },
      {
        title: '🎮 4K TV & Gamepad Controls',
        items: [
          ['Left Stick', 'Pan camera smoothly'],
          ['Right Stick', 'Zoom in & out'],
          ['D-Pad', 'Spatial UI focus navigation'],
          ['A / Cross', 'Confirm focused action / Tend'],
          ['B / Circle', 'Cancel build / Close drawer'],
          ['X / Y', 'Toggle Build / Open Town'],
          ['LB / RB', 'Cycle Speed / Dusk Bell'],
          ['Start / Select', 'Pause / Toggle Minimap'],
        ],
      },
      {
        title: '📱 Touch & Hybrid Laptop',
        items: [
          ['1-Finger Drag', 'Pan island (or paint-tend crops)'],
          ['2-Finger Pinch', 'Smooth focal zoom'],
          ['Single Tap', 'Harvest, pet, place or inspect'],
          ['Swipe Drawer', 'Swipe right/down to dismiss sheet'],
        ],
      },
    ];

    for (const grp of groups) {
      const card = document.createElement('div');
      card.className = 'hh-guide-card';
      const title = document.createElement('div');
      title.className = 'hh-guide-title';
      title.textContent = grp.title;
      const grid = document.createElement('div');
      grid.className = 'hh-hotkey-grid';
      for (const [k, desc] of grp.items) {
        const row = document.createElement('div');
        row.className = 'hh-hotkey-item';
        const dEl = document.createElement('span');
        dEl.textContent = desc;
        const kEl = document.createElement('span');
        kEl.className = 'hh-hotkey-key';
        kEl.textContent = k;
        row.append(dEl, kEl);
        grid.appendChild(row);
      }
      card.append(title, grid);
      this.bodyEl.appendChild(card);
    }
  }

  private tag(text: string): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'hh-tag';
    el.textContent = text;
    return el;
  }
}
