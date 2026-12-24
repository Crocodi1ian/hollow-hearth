import type { ContentRegistries } from '../content/registry.ts';
import { formatClockHour } from '../core/clock.ts';
import type { EntityId, JobId, ScheduleBlock, VillagerMood } from '../core/types.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiViewModel, VillagerEntity } from '../sim/state.ts';
import {
  formatBondTierBadge,
  formatHeartsBar,
  formatStarsBar,
  getBondTierForAffinity,
  getVillagerHearts,
  type UiStore,
} from './store.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface ScheduleWedgeSpec {
  readonly startHour: number;
  readonly endHour: number;
  readonly color: string;
  readonly label: string;
  readonly block: ScheduleBlock;
}

const DAY_SCHEDULE_WEDGES: readonly ScheduleWedgeSpec[] = [
  { startHour: 6, endHour: 8, color: '#f6b756', label: 'Dawn', block: 'dawn_wake' },
  { startHour: 8, endHour: 12, color: '#88d498', label: 'Morning', block: 'morning_shift' },
  { startHour: 12, endHour: 14, color: '#76f7df', label: 'Social', block: 'midday_social' },
  { startHour: 14, endHour: 17.5, color: '#64b878', label: 'Afternoon', block: 'afternoon_shift' },
  { startHour: 17.5, endHour: 19.5, color: '#ff8547', label: 'Dusk', block: 'dusk_ritual' },
  { startHour: 19.5, endHour: 30, color: '#46386b', label: 'Shelter', block: 'night_shelter' },
];

const NIGHT_WATCH_WEDGES: readonly ScheduleWedgeSpec[] = [
  { startHour: 6, endHour: 7, color: '#f6b756', label: 'Relieved', block: 'dawn_wake' },
  { startHour: 7, endHour: 13, color: '#53457a', label: 'Sleep', block: 'watch_sleep' },
  { startHour: 13, endHour: 15, color: '#76f7df', label: 'Social', block: 'midday_social' },
  { startHour: 15, endHour: 17.5, color: '#88d498', label: 'Prep', block: 'afternoon_shift' },
  { startHour: 17.5, endHour: 19.5, color: '#ff8547', label: 'Dusk', block: 'dusk_ritual' },
  { startHour: 19.5, endHour: 30, color: '#4c7ad9', label: 'Patrol', block: 'night_patrol' },
];

function moodBadgeInfo(mood: VillagerMood): { icon: string; label: string; cls: string } {
  switch (mood) {
    case 'radiant':
      return { icon: '✨', label: 'Radiant', cls: 'is-radiant' };
    case 'cozy':
      return { icon: '😊', label: 'Cozy', cls: 'is-cozy' };
    case 'content':
      return { icon: '🙂', label: 'Content', cls: 'is-content' };
    case 'tired':
      return { icon: '😴', label: 'Tired', cls: 'is-tired' };
    case 'spooked':
      return { icon: '😱', label: 'Spooked', cls: 'is-spooked' };
  }
}

function scheduleBlockLabel(block: ScheduleBlock): string {
  switch (block) {
    case 'dawn_wake':
      return 'Dawn Wake';
    case 'morning_shift':
      return 'Morning Shift';
    case 'midday_social':
      return 'Midday Social';
    case 'afternoon_shift':
      return 'Afternoon Shift';
    case 'dusk_ritual':
      return 'Dusk Lantern Ritual';
    case 'night_shelter':
      return 'Sheltered Indoors';
    case 'night_patrol':
      return 'Night Watch Patrol';
    case 'watch_sleep':
      return 'Daytime Rest';
  }
}

function polarToCart(cx: number, cy: number, r: number, hour: number): { x: number; y: number } {
  const angle = ((hour / 24) * Math.PI * 2) - Math.PI / 2;
  return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
}

function describeArcWedge(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startHour: number,
  endHour: number,
): string {
  const span = endHour - startHour;
  const largeArc = span > 12 ? 1 : 0;
  const p1 = polarToCart(cx, cy, rOuter, startHour);
  const p2 = polarToCart(cx, cy, rOuter, endHour);
  const p3 = polarToCart(cx, cy, rInner, endHour);
  const p4 = polarToCart(cx, cy, rInner, startHour);
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export class TownPanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly store: UiStore;
  private readonly callbacks: HudActionCallbacks;

  private giftPickerOpenFor: EntityId | null = null;
  private followingVillagerId: EntityId | null = null;
  private lastKey = '';

  constructor(content: ContentRegistries, store: UiStore, callbacks: HudActionCallbacks) {
    this.content = content;
    this.store = store;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-town-panel';
  }

  sync(vm: UiViewModel): void {
    const ui = this.store.getState();
    const key = [
      vm.revision,
      Math.floor(vm.clockHour * 6),
      ui.townSubTab,
      ui.selectedEntityKind === 'villager' ? ui.selectedEntityId : 0,
      this.giftPickerOpenFor ?? 0,
      this.followingVillagerId ?? 0,
    ].join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.element.replaceChildren();

    // Summary header bar
    const summary = document.createElement('div');
    summary.className = 'hh-panel-summary';

    const popPill = document.createElement('span');
    popPill.className = 'hh-tag hh-tag--gold';
    popPill.textContent = `👥 ${vm.popCurrent} / ${vm.popBeds} Beds (Cap ${vm.popCap})`;

    const cozPill = document.createElement('span');
    cozPill.className = 'hh-tag hh-tag--mint';
    cozPill.textContent = `🏮 ${formatStarsBar(vm.cozinessStars)} (${Math.round(vm.cozinessScore)})`;

    summary.append(popPill, cozPill);
    if (vm.isLanternNight) {
      const festPill = document.createElement('span');
      festPill.className = 'hh-tag hh-tag--gold';
      festPill.textContent = '🏮 Lantern Night Active!';
      summary.appendChild(festPill);
    }
    this.element.appendChild(summary);

    // Ferry Welcome Visitor Banner
    if (vm.pendingVisitors.length > 0) {
      this.renderVisitorBanner(vm);
    }

    // Job Balance Strip (driven 100% by content.jobs.all()!)
    const jobStrip = document.createElement('div');
    jobStrip.className = 'hh-job-balance-strip';
    for (const jDef of this.content.jobs.all()) {
      const count = vm.jobCounts[jDef.id] ?? 0;
      const chip = document.createElement('span');
      chip.className = count > 0 ? 'hh-job-chip is-filled' : 'hh-job-chip';
      chip.title = `${jDef.label} (${jDef.shiftType} shift): ${jDef.dutySummary}`;
      chip.textContent = `${jDef.icon}${count}`;
      jobStrip.appendChild(chip);
    }
    this.element.appendChild(jobStrip);

    // Sub-Tab Switcher: Roster | Card | Constellation
    const subTabs = document.createElement('div');
    subTabs.className = 'hh-subtabs';
    const tabDefs: readonly { id: 'roster' | 'card' | 'constellation'; label: string }[] = [
      { id: 'roster', label: '📋 Roster & Jobs' },
      { id: 'card', label: '👤 Character Card' },
      { id: 'constellation', label: '✨ Bonds Web' },
    ];
    for (const td of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-subtab-btn';
      btn.classList.toggle('is-active', ui.townSubTab === td.id);
      btn.textContent = td.label;
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.setTownSubTab(td.id);
      });
      subTabs.appendChild(btn);
    }
    this.element.appendChild(subTabs);

    if (vm.villagers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'hh-empty-card';
      const firstShrine = this.content.shrines.get('hollow_hearth_stump');
      empty.textContent = `No villagers have settled yet. Push Hearth Beacons toward the ${firstShrine.icon} ${firstShrine.label} to rescue your first companion, and build Crooked Cottages to welcome Ferry visitors!`;
      this.element.appendChild(empty);
      return;
    }

    if (ui.townSubTab === 'roster') {
      this.renderRoster(vm);
    } else if (ui.townSubTab === 'card') {
      this.renderCharacterCard(vm);
    } else {
      this.renderConstellation(vm);
    }
  }

  private renderVisitorBanner(vm: UiViewModel): void {
    const hasFreeBed = vm.popCurrent < vm.popBeds && vm.popCurrent < vm.popCap;
    for (const vis of vm.pendingVisitors) {
      const banner = document.createElement('div');
      banner.className = 'hh-visitor-banner';

      const info = document.createElement('div');
      info.className = 'hh-visitor-info';
      const prefJob = this.content.jobs.get(vis.preferredJob);
      const t1 = this.content.traits.get(vis.traits[0]).label;
      const t2 = this.content.traits.get(vis.traits[1]).label;

      const name = document.createElement('div');
      name.className = 'hh-visitor-name';
      name.textContent = `⛵ ${vis.name} — ${vis.title}`;

      const sub = document.createElement('div');
      sub.className = 'hh-visitor-sub';
      sub.textContent = `Loves ${prefJob.icon} ${prefJob.label} · ${t1}, ${t2}`;

      info.append(name, sub);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hh-btn hh-btn--primary hh-btn--sm';
      btn.disabled = !hasFreeBed;
      btn.textContent = hasFreeBed ? 'Welcome In' : 'Need Bed';
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.callbacks.onDispatch({ type: 'WELCOME_VISITOR', visitorId: vis.id });
      });

      banner.append(info, btn);
      this.element.appendChild(banner);
    }
  }

  private renderRoster(vm: UiViewModel): void {
    const list = document.createElement('div');
    list.className = 'hh-card-list';
    const allJobs = this.content.jobs.all();

    for (const v of vm.villagers) {
      const card = document.createElement('div');
      card.className = 'hh-roster-row';

      const top = document.createElement('div');
      top.className = 'hh-roster-top';

      const avatar = this.createVillagerAvatar(v);
      const meta = document.createElement('div');
      meta.className = 'hh-roster-meta';

      const nameRow = document.createElement('div');
      nameRow.className = 'hh-roster-name-row';
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'hh-link-name';
      nameBtn.textContent = v.name;
      nameBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.selectEntity(v.id, 'villager');
        this.store.setTownSubTab('card');
      });

      const mood = moodBadgeInfo(v.mood);
      const moodSpan = document.createElement('span');
      moodSpan.className = `hh-mood-badge ${mood.cls}`;
      moodSpan.textContent = `${mood.icon} ${mood.label}`;
      nameRow.append(nameBtn, moodSpan);

      const subRow = document.createElement('div');
      subRow.className = 'hh-roster-sub';
      const hearts = formatHeartsBar(getVillagerHearts(v.playerFriendship));
      const homeText = v.homeId ? '🏠 Housed' : '⚠️ Needs Home';
      subRow.textContent = `${hearts} · ${homeText}`;

      meta.append(nameRow, subRow);

      const quickBtns = document.createElement('div');
      quickBtns.className = 'hh-roster-actions';

      const cardBtn = document.createElement('button');
      cardBtn.type = 'button';
      cardBtn.className = 'hh-mini-btn';
      cardBtn.textContent = '👤';
      cardBtn.title = `Inspect ${v.name}'s Character Card`;
      cardBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.selectEntity(v.id, 'villager');
        this.store.setTownSubTab('card');
      });

      const locBtn = document.createElement('button');
      locBtn.type = 'button';
      locBtn.className = 'hh-mini-btn';
      locBtn.textContent = '🎯';
      locBtn.title = `Locate & Follow ${v.name}`;
      locBtn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.followingVillagerId = v.id;
        this.callbacks.onFocusWorld(v.x, v.y);
        this.callbacks.onFollowEntity(v.id, 'villager');
      });

      quickBtns.append(cardBtn, locBtn);
      top.append(avatar, meta, quickBtns);

      // 1-Click Job Assignment Matrix Dropdown
      const jobSelect = document.createElement('select');
      jobSelect.className = 'hh-select';
      jobSelect.setAttribute('aria-label', `Assign job for ${v.name}`);

      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = '— Unassigned (Free Roam) —';
      noneOpt.selected = v.jobId === null;
      jobSelect.appendChild(noneOpt);

      for (const jDef of allJobs) {
        const opt = document.createElement('option');
        opt.value = jDef.id;
        const isPref = jDef.id === v.preferredJob;
        opt.textContent = `${jDef.icon} ${jDef.label}${isPref ? ' ★ Preferred' : ''}`;
        opt.selected = v.jobId === jDef.id;
        jobSelect.appendChild(opt);
      }

      jobSelect.addEventListener('change', () => {
        this.callbacks.onUiClick();
        const nextJob = jobSelect.value ? (jobSelect.value as JobId) : null;
        this.callbacks.onDispatch({
          type: 'ASSIGN_VILLAGER_JOB',
          villagerId: v.id,
          jobId: nextJob,
        });
      });

      card.append(top, jobSelect);
      list.appendChild(card);
    }

    this.element.appendChild(list);
  }

  private renderCharacterCard(vm: UiViewModel): void {
    const ui = this.store.getState();
    const selected =
      (ui.selectedEntityKind === 'villager' &&
        vm.villagers.find((v) => v.id === ui.selectedEntityId)) ||
      vm.villagers[0];

    if (!selected) return;

    // Quick villager chip switcher
    const switcher = document.createElement('div');
    switcher.className = 'hh-chip-scroll';
    for (const v of vm.villagers) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'hh-filter-chip';
      chip.classList.toggle('is-active', v.id === selected.id);
      chip.textContent = v.name.split(' ')[0];
      chip.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.giftPickerOpenFor = null;
        this.store.selectEntity(v.id, 'villager');
      });
      switcher.appendChild(chip);
    }
    this.element.appendChild(switcher);

    const card = document.createElement('div');
    card.className = 'hh-char-card';

    // Header
    const head = document.createElement('div');
    head.className = 'hh-char-head';
    const avatar = this.createVillagerAvatar(selected, true);
    const headText = document.createElement('div');
    headText.className = 'hh-char-head-text';
    const titleEl = document.createElement('div');
    titleEl.className = 'hh-char-name';
    titleEl.textContent = selected.name;
    const subEl = document.createElement('div');
    subEl.className = 'hh-char-title';
    const mood = moodBadgeInfo(selected.mood);
    subEl.textContent = `${selected.title} · ${mood.icon} ${mood.label}`;
    const taskEl = document.createElement('div');
    taskEl.className = 'hh-char-task';
    taskEl.textContent = `${scheduleBlockLabel(selected.scheduleBlock)} · ${selected.taskKind}`;
    headText.append(titleEl, subEl, taskEl);

    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    const isFollowing = this.followingVillagerId === selected.id;
    followBtn.className = isFollowing
      ? 'hh-btn hh-btn--primary hh-btn--sm'
      : 'hh-btn hh-btn--secondary hh-btn--sm';
    followBtn.textContent = isFollowing ? '🎯 Following' : '🎯 Follow';
    followBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      if (isFollowing) {
        this.followingVillagerId = null;
        this.callbacks.onFollowEntity(null, null);
      } else {
        this.followingVillagerId = selected.id;
        this.callbacks.onFocusWorld(selected.x, selected.y);
        this.callbacks.onFollowEntity(selected.id, 'villager');
      }
      this.lastKey = '';
      this.sync(vm);
    });

    head.append(avatar, headText, followBtn);
    card.appendChild(head);

    // Quick Assignment Strip (Job + Home)
    const assignGrid = document.createElement('div');
    assignGrid.className = 'hh-assign-grid';

    const jobSelect = document.createElement('select');
    jobSelect.className = 'hh-select';
    const noJob = document.createElement('option');
    noJob.value = '';
    noJob.textContent = 'Job: Unassigned';
    noJob.selected = selected.jobId === null;
    jobSelect.appendChild(noJob);
    for (const jDef of this.content.jobs.all()) {
      const opt = document.createElement('option');
      opt.value = jDef.id;
      opt.textContent = `${jDef.icon} ${jDef.label}${jDef.id === selected.preferredJob ? ' ★' : ''}`;
      opt.selected = selected.jobId === jDef.id;
      jobSelect.appendChild(opt);
    }
    jobSelect.addEventListener('change', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({
        type: 'ASSIGN_VILLAGER_JOB',
        villagerId: selected.id,
        jobId: jobSelect.value ? (jobSelect.value as JobId) : null,
      });
    });

    const homeSelect = document.createElement('select');
    homeSelect.className = 'hh-select';
    const noHome = document.createElement('option');
    noHome.value = '';
    noHome.textContent = 'Home: Unassigned';
    noHome.selected = selected.homeId === null;
    homeSelect.appendChild(noHome);
    for (const b of vm.buildings) {
      if (b.ruined) continue;
      const bDef = this.content.buildings.get(b.defId);
      if (bDef.housingCap <= 0) continue;
      const opt = document.createElement('option');
      opt.value = String(b.id);
      const cap = bDef.housingCap + (b.level > 1 ? 1 : 0);
      opt.textContent = `${bDef.icon} ${bDef.shortLabel} (${b.assignedVillagerIds.length}/${cap})`;
      opt.selected = selected.homeId === b.id;
      homeSelect.appendChild(opt);
    }
    homeSelect.addEventListener('change', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({
        type: 'ASSIGN_VILLAGER_HOME',
        villagerId: selected.id,
        homeId: homeSelect.value ? Number(homeSelect.value) : null,
      });
    });

    assignGrid.append(jobSelect, homeSelect);
    card.appendChild(assignGrid);

    // 24h Circadian Schedule Wheel SVG + 3 Needs Bars side-by-side
    const wheelNeedsRow = document.createElement('div');
    wheelNeedsRow.className = 'hh-wheel-needs-row';

    wheelNeedsRow.appendChild(
      this.buildScheduleWheelSvg(vm.clockHour, selected.jobId === 'night_watch'),
    );

    const needsCol = document.createElement('div');
    needsCol.className = 'hh-needs-col';
    const needs: Array<{ label: string; value: number; cls: string }> = [
      { label: '🔥 Warmth', value: selected.warmth, cls: 'is-warmth' },
      { label: '🌙 Rest', value: selected.rest, cls: 'is-rest' },
      { label: '💬 Social', value: selected.social, cls: 'is-social' },
    ];
    for (const n of needs) {
      const row = document.createElement('div');
      row.className = 'hh-need-row';
      const headLine = document.createElement('div');
      headLine.className = 'hh-need-head';
      const l = document.createElement('span');
      l.textContent = n.label;
      const v = document.createElement('span');
      v.textContent = `${Math.round(n.value)}%`;
      headLine.append(l, v);
      const track = document.createElement('div');
      track.className = 'hh-need-track';
      const fill = document.createElement('div');
      fill.className = `hh-need-fill ${n.cls}`;
      fill.style.width = `${Math.max(0, Math.min(100, n.value)).toFixed(0)}%`;
      track.appendChild(fill);
      row.append(headLine, track);
      needsCol.appendChild(row);
    }
    wheelNeedsRow.appendChild(needsCol);
    card.appendChild(wheelNeedsRow);

    // Traits & 5-Heart Player Bond + 3-Heart Perk
    const traitsRow = document.createElement('div');
    traitsRow.className = 'hh-tag-row';
    for (const tId of selected.traits) {
      const tDef = this.content.traits.get(tId);
      const pill = document.createElement('span');
      pill.className = 'hh-tag';
      pill.title = tDef.description;
      pill.textContent = `✦ ${tDef.label}`;
      traitsRow.appendChild(pill);
    }
    const favDef = this.content.resources.get(selected.favoriteGift);
    const favPill = document.createElement('span');
    favPill.className = 'hh-tag hh-tag--gold';
    favPill.textContent = `🎁 Loves ${favDef.icon} ${favDef.shortLabel}`;
    traitsRow.appendChild(favPill);
    card.appendChild(traitsRow);

    // Player Friendship & 3-Heart Town Perk
    const hearts = getVillagerHearts(selected.playerFriendship);
    const tmpl = this.content.villagers.tryGet(selected.archetypeId);
    const bondBox = document.createElement('div');
    bondBox.className = 'hh-perk-box';
    const bondHead = document.createElement('div');
    bondHead.className = 'hh-perk-head';
    bondHead.textContent = `Player Bond: ${formatHeartsBar(hearts)} (${Math.round(selected.playerFriendship)}/500)`;
    const perkText = document.createElement('div');
    perkText.className = 'hh-perk-desc';
    const perkStatus = selected.perkUnlocked || hearts >= 3 ? '✅ Active Perk' : '🔒 Unlocks at ♥♥♥';
    perkText.textContent = tmpl
      ? `${perkStatus} — ${tmpl.perkSummary}`
      : `${perkStatus} — Dedicated townsfolk morale & speed bonus.`;
    bondBox.append(bondHead, perkText);
    card.appendChild(bondBox);

    // Active Cozy Favor
    if (selected.activeFavor) {
      const favor = selected.activeFavor;
      const favBox = document.createElement('div');
      favBox.className = 'hh-favor-box';
      const favText = document.createElement('div');
      favText.className = 'hh-favor-text';
      const ready = favor.progress >= favor.requiredCount;
      favText.textContent = `✨ Cozy Favor (${favor.progress}/${favor.requiredCount}): ${favor.kind.replace('_', ' ')} · Reward +${favor.rewardEmbers}✨`;
      favBox.appendChild(favText);
      if (ready) {
        const claimBtn = document.createElement('button');
        claimBtn.type = 'button';
        claimBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
        claimBtn.textContent = 'Complete Favor';
        claimBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'COMPLETE_FAVOR', villagerId: selected.id });
        });
        favBox.appendChild(claimBtn);
      }
      card.appendChild(favBox);
    }

    // Top Villager Bonds
    const topBonds = Object.entries(selected.bonds)
      .map(([otherIdStr, affinity]) => ({
        other: vm.villagers.find((v) => v.id === Number(otherIdStr)),
        affinity,
      }))
      .filter((x): x is { other: VillagerEntity; affinity: number } => x.other !== undefined)
      .sort((a, b) => b.affinity - a.affinity)
      .slice(0, 3);

    const bondsWrap = document.createElement('div');
    bondsWrap.className = 'hh-top-bonds';
    const bTitle = document.createElement('div');
    bTitle.className = 'hh-section-label';
    bTitle.textContent = 'Top Neighbor Bonds';
    bondsWrap.appendChild(bTitle);
    if (topBonds.length === 0) {
      const none = document.createElement('div');
      none.className = 'hh-muted-note';
      none.textContent = 'Will form friendships during Midday Breaks & Lantern Nights.';
      bondsWrap.appendChild(none);
    } else {
      const chips = document.createElement('div');
      chips.className = 'hh-tag-row';
      for (const b of topBonds) {
        const badge = formatBondTierBadge(getBondTierForAffinity(b.affinity));
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'hh-tag hh-tag--mint';
        chip.textContent = `${badge.icon} ${b.other.name.split(' ')[0]} (${Math.round(b.affinity)})`;
        chip.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.store.selectEntity(b.other.id, 'villager');
        });
        chips.appendChild(chip);
      }
      bondsWrap.appendChild(chips);
    }
    card.appendChild(bondsWrap);

    // Inline Gift Picker (when toggled)
    if (this.giftPickerOpenFor === selected.id) {
      const giftBox = document.createElement('div');
      giftBox.className = 'hh-gift-picker';
      const giftables = this.content.resources
        .all()
        .filter((r) => (vm.wallet[r.id] ?? 0) > 0 && r.giftBasePoints > 0)
        .sort((a, b) =>
          a.id === selected.favoriteGift
            ? -1
            : b.id === selected.favoriteGift
              ? 1
              : b.giftBasePoints - a.giftBasePoints,
        );

      if (giftables.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'hh-muted-note';
        empty.textContent = 'Harvest crops or brew goodies to offer a gift!';
        giftBox.appendChild(empty);
      } else {
        for (const r of giftables.slice(0, 8)) {
          const isFav = r.id === selected.favoriteGift;
          const gBtn = document.createElement('button');
          gBtn.type = 'button';
          gBtn.className = isFav ? 'hh-gift-btn is-favorite' : 'hh-gift-btn';
          gBtn.textContent = `${r.icon} ${r.shortLabel} (${Math.floor(vm.wallet[r.id])})${isFav ? ' ★' : ''}`;
          gBtn.addEventListener('click', () => {
            this.callbacks.onUiClick();
            this.giftPickerOpenFor = null;
            this.callbacks.onDispatch({
              type: 'GIFT_VILLAGER',
              villagerId: selected.id,
              resourceId: r.id,
            });
          });
          giftBox.appendChild(gBtn);
        }
      }
      card.appendChild(giftBox);
    }

    // Footer Actions: Chat, Gift, Locate
    const footer = document.createElement('div');
    footer.className = 'hh-btn-row';

    const chatBtn = document.createElement('button');
    chatBtn.type = 'button';
    chatBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
    chatBtn.disabled = selected.chattedToday;
    chatBtn.textContent = selected.chattedToday ? '💬 Chatted ✓' : '💬 Chat';
    chatBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onDispatch({ type: 'CHAT_VILLAGER', villagerId: selected.id });
    });

    const giftBtn = document.createElement('button');
    giftBtn.type = 'button';
    giftBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    giftBtn.disabled = selected.giftedToday;
    giftBtn.textContent = selected.giftedToday ? '🎁 Gifted ✓' : '🎁 Gift';
    giftBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.giftPickerOpenFor = this.giftPickerOpenFor === selected.id ? null : selected.id;
      this.lastKey = '';
      this.sync(vm);
    });

    const locateBtn = document.createElement('button');
    locateBtn.type = 'button';
    locateBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
    locateBtn.textContent = '📍 Locate';
    locateBtn.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onFocusWorld(selected.x, selected.y);
    });

    footer.append(chatBtn, giftBtn, locateBtn);

    if (selected.homeId !== null) {
      const homeBuilding = vm.buildings.find((b) => b.id === selected.homeId);
      if (homeBuilding) {
        const homeBtn = document.createElement('button');
        homeBtn.type = 'button';
        homeBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
        homeBtn.textContent = '🏠 Home';
        homeBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onFocusWorld(
            homeBuilding.tx + homeBuilding.width * 0.5,
            homeBuilding.ty + homeBuilding.height * 0.5,
          );
        });
        footer.appendChild(homeBtn);
      }
    }

    card.appendChild(footer);

    this.element.appendChild(card);
  }

  private renderConstellation(vm: UiViewModel): void {
    const wrap = document.createElement('div');
    wrap.className = 'hh-constellation-wrap';

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 300 260');
    svg.setAttribute('class', 'hh-constellation-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Villager Relationships Constellation');

    const cx = 150;
    const cy = 130;
    const radius = vm.villagers.length <= 2 ? 68 : 94;
    const positions = new Map<EntityId, { x: number; y: number }>();

    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', String(cx));
    ring.setAttribute('cy', String(cy));
    ring.setAttribute('r', String(radius));
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', 'rgba(246,183,86,0.16)');
    ring.setAttribute('stroke-dasharray', '3 5');
    svg.appendChild(ring);

    for (let i = 0; i < vm.villagers.length; i++) {
      const angle = (i / Math.max(1, vm.villagers.length)) * Math.PI * 2 - Math.PI / 2;
      positions.set(vm.villagers[i].id, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      });
    }

    // Draw unique undirected bond lines
    let strongBonds = 0;
    const drawn = new Set<string>();
    for (const v of vm.villagers) {
      const pA = positions.get(v.id)!;
      for (const [otherIdStr, aff] of Object.entries(v.bonds)) {
        const otherId = Number(otherIdStr);
        if (aff < 25) continue;
        const pairKey = v.id < otherId ? `${v.id}-${otherId}` : `${otherId}-${v.id}`;
        if (drawn.has(pairKey)) continue;
        const pB = positions.get(otherId);
        if (!pB) continue;
        drawn.add(pairKey);

        const tier = getBondTierForAffinity(aff);
        if (tier === 'good_friend' || tier === 'hearthmate') strongBonds++;

        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', pA.x.toFixed(1));
        line.setAttribute('y1', pA.y.toFixed(1));
        line.setAttribute('x2', pB.x.toFixed(1));
        line.setAttribute('y2', pB.y.toFixed(1));
        line.setAttribute(
          'stroke',
          tier === 'hearthmate' ? '#ffd166' : tier === 'good_friend' ? '#76f7df' : '#c9a7ff',
        );
        line.setAttribute(
          'stroke-width',
          tier === 'hearthmate' ? '3' : tier === 'good_friend' ? '2.2' : '1.3',
        );
        line.setAttribute('stroke-opacity', tier === 'work_buddy' ? '0.55' : '0.9');
        svg.appendChild(line);
      }
    }

    // Draw clickable villager star nodes
    for (const v of vm.villagers) {
      const pos = positions.get(v.id)!;
      const tmpl = this.content.villagers.tryGet(v.archetypeId);

      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'hh-constellation-node');
      g.style.cursor = 'pointer';
      g.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.store.selectEntity(v.id, 'villager');
        this.store.setTownSubTab('card');
      });

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', pos.x.toFixed(1));
      circle.setAttribute('cy', pos.y.toFixed(1));
      circle.setAttribute('r', '14');
      circle.setAttribute('fill', tmpl?.cloakColor ?? '#6b5b95');
      circle.setAttribute('stroke', '#f6b756');
      circle.setAttribute('stroke-width', '1.8');

      const initial = document.createElementNS(SVG_NS, 'text');
      initial.setAttribute('x', pos.x.toFixed(1));
      initial.setAttribute('y', (pos.y + 4).toFixed(1));
      initial.setAttribute('text-anchor', 'middle');
      initial.setAttribute('fill', '#f6ecde');
      initial.setAttribute('font-size', '11');
      initial.setAttribute('font-weight', '800');
      initial.textContent = v.name.slice(0, 1);

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', pos.x.toFixed(1));
      label.setAttribute('y', (pos.y + 25).toFixed(1));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', '#c9b8a5');
      label.setAttribute('font-size', '9.5');
      label.setAttribute('font-weight', '700');
      label.textContent = v.name.split(' ')[0];

      g.append(circle, initial, label);
      svg.appendChild(g);
    }

    wrap.appendChild(svg);

    const legend = document.createElement('div');
    legend.className = 'hh-constellation-legend';
    legend.textContent = `🤝 Lavender: Work Buddy (25+) · 💛 Teal: Good Friend (55+) · 🏡 Gold: Hearthmate (85+) · ${strongBonds} close pairs`;
    wrap.appendChild(legend);

    this.element.appendChild(wrap);
  }

  private buildScheduleWheelSvg(clockHour: number, isNightWatch: boolean): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 116 116');
    svg.setAttribute('class', 'hh-schedule-wheel');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `24-hour circadian schedule (${formatClockHour(clockHour)})`);

    const wedges = isNightWatch ? NIGHT_WATCH_WEDGES : DAY_SCHEDULE_WEDGES;
    for (const w of wedges) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', describeArcWedge(58, 58, 52, 34, w.startHour, w.endHour));
      path.setAttribute('fill', w.color);
      path.setAttribute('fill-opacity', '0.78');
      path.setAttribute('stroke', '#141026');
      path.setAttribute('stroke-width', '1.2');
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = `${w.label} (${w.startHour}:00–${w.endHour % 24}:00)`;
      path.appendChild(title);
      svg.appendChild(path);
    }

    // Live clock hand dot
    const dotPos = polarToCart(58, 58, 43, clockHour);
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', dotPos.x.toFixed(1));
    dot.setAttribute('cy', dotPos.y.toFixed(1));
    dot.setAttribute('r', '5.5');
    dot.setAttribute('fill', '#ffe09e');
    dot.setAttribute('stroke', '#141026');
    dot.setAttribute('stroke-width', '2');
    svg.appendChild(dot);

    const centerTime = document.createElementNS(SVG_NS, 'text');
    centerTime.setAttribute('x', '58');
    centerTime.setAttribute('y', '56');
    centerTime.setAttribute('text-anchor', 'middle');
    centerTime.setAttribute('fill', '#f6ecde');
    centerTime.setAttribute('font-size', '12');
    centerTime.setAttribute('font-weight', '800');
    centerTime.textContent = formatClockHour(clockHour);

    const shiftLbl = document.createElementNS(SVG_NS, 'text');
    shiftLbl.setAttribute('x', '58');
    shiftLbl.setAttribute('y', '70');
    shiftLbl.setAttribute('text-anchor', 'middle');
    shiftLbl.setAttribute('fill', '#c9b8a5');
    shiftLbl.setAttribute('font-size', '8.5');
    shiftLbl.setAttribute('font-weight', '700');
    shiftLbl.textContent = isNightWatch ? 'NIGHT WATCH' : 'DAY SHIFT';

    svg.append(centerTime, shiftLbl);
    return svg;
  }

  private createVillagerAvatar(v: VillagerEntity, large = false): HTMLDivElement {
    const tmpl = this.content.villagers.tryGet(v.archetypeId);
    const av = document.createElement('div');
    av.className = large ? 'hh-avatar hh-avatar--lg' : 'hh-avatar';
    av.style.background = tmpl?.cloakColor ?? '#6b5b95';
    av.style.borderColor = tmpl?.hairColor ?? '#f6b756';
    const jobIcon = v.jobId ? this.content.jobs.get(v.jobId).icon : '🍂';
    av.textContent = jobIcon;
    return av;
  }
}
