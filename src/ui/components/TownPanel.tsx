import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { formatClockHour } from '../../core/clock.ts';
import type { ContentRegistries } from '../../content/registry.ts';
import type { EntityId, JobId, ResourceId, ScheduleBlock, VillagerMood } from '../../core/types.ts';
import type { CozyFavor, VillagerEntity } from '../../sim/types.ts';
import { useHud } from '../context.ts';
import {
  CavernArchIcon,
  Check,
  Crosshair,
  Droplets,
  Gift,
  HeartPips,
  Home,
  JobIcon,
  LanternIcon,
  MapPin,
  MessageCircle,
  ResourceIcon,
  ScrollText,
  Shield,
  Sparkles,
  StarPips,
  Users,
} from '../icons/GameIcons.tsx';
import { VillagerPortrait } from '../icons/Portraits.tsx';
import {
  formatBondTierBadge,
  formatVillagerActivityCopy,
  getBondTierForAffinity,
  getVillagerHearts,
} from '../store.ts';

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
  { startHour: 12, endHour: 14, color: '#6be7d5', label: 'Social', block: 'midday_social' },
  { startHour: 14, endHour: 17.5, color: '#5cb874', label: 'Afternoon', block: 'afternoon_shift' },
  { startHour: 17.5, endHour: 19.5, color: '#ff8547', label: 'Dusk', block: 'dusk_ritual' },
  { startHour: 19.5, endHour: 30, color: '#4c3d75', label: 'Shelter', block: 'night_shelter' },
];

const NIGHT_WATCH_WEDGES: readonly ScheduleWedgeSpec[] = [
  { startHour: 6, endHour: 7, color: '#f6b756', label: 'Relieved', block: 'dawn_wake' },
  { startHour: 7, endHour: 13, color: '#564780', label: 'Rest', block: 'watch_sleep' },
  { startHour: 13, endHour: 15, color: '#6be7d5', label: 'Social', block: 'midday_social' },
  { startHour: 15, endHour: 17.5, color: '#88d498', label: 'Prep', block: 'afternoon_shift' },
  { startHour: 17.5, endHour: 19.5, color: '#ff8547', label: 'Dusk', block: 'dusk_ritual' },
  { startHour: 19.5, endHour: 30, color: '#4d7ce0', label: 'Patrol', block: 'night_patrol' },
];

function polarToCart(cx: number, cy: number, r: number, hour: number): { x: number; y: number } {
  const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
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

function moodMeta(mood: VillagerMood): { readonly label: string; readonly cls: string } {
  switch (mood) {
    case 'radiant':
      return { label: 'Radiant', cls: 'is-radiant' };
    case 'cozy':
      return { label: 'Cozy', cls: 'is-cozy' };
    case 'content':
      return { label: 'Content', cls: 'is-content' };
    case 'tired':
      return { label: 'Tired', cls: 'is-tired' };
    case 'spooked':
      return { label: 'Spooked', cls: 'is-spooked' };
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

/** Synthesizes explicit human-readable text if a migrated villager carries only a legacy CozyFavor (kills BUG-2 forever!). */
function describeFallbackFavor(favor: CozyFavor, content: ContentRegistries): {
  readonly title: string;
  readonly objectiveText: string;
} {
  switch (favor.kind) {
    case 'gift_item': {
      const label = content.resources.tryGet(favor.targetId)?.label ?? favor.targetId;
      return {
        title: `Craving ${label}`,
        objectiveText: `Gift ${favor.requiredCount} ${label}`,
      };
    }
    case 'harvest_crop': {
      const label = content.crops.tryGet(favor.targetId)?.label ?? favor.targetId;
      return {
        title: `Fresh ${label} Harvest`,
        objectiveText: `Harvest ${favor.requiredCount} ${label}`,
      };
    }
    case 'place_building': {
      const label = content.buildings.tryGet(favor.targetId)?.label ?? favor.targetId;
      return {
        title: `Build ${label}`,
        objectiveText: `Place ${favor.requiredCount} ${label} in town`,
      };
    }
    case 'pet_companion': {
      const label = content.pets.tryGet(favor.targetId)?.name ?? 'a Companion';
      return {
        title: `Cozy Companion Cuddle`,
        objectiveText: `Pet ${label} ${favor.requiredCount} time`,
      };
    }
  }
}

function CircadianWheel({
  villager,
  clockHour,
}: {
  villager: VillagerEntity;
  clockHour: number;
}): JSX.Element {
  const wedges = villager.jobId === 'night_watch' ? NIGHT_WATCH_WEDGES : DAY_SCHEDULE_WEDGES;
  const handEnd = polarToCart(64, 64, 53, clockHour);

  const liveOverlayBadge = villager.carryingWaterBucket
    ? 'Bucket Brigade'
    : villager.shelteredInCave
      ? 'Cave Shelter'
      : villager.layer === 1
        ? 'Cavern Shift'
        : villager.wearingCloak
          ? 'Storm Cloak'
          : null;

  return (
    <div class="hh-schedule-wheel-box">
      <svg
        width={128}
        height={128}
        viewBox="0 0 128 128"
        class="hh-schedule-svg"
        role="img"
        aria-label={`24-hour circadian rhythm for ${villager.name}: ${formatVillagerActivityCopy(villager)}`}
      >
        <circle cx="64" cy="64" r="56" fill="#130e24" stroke="rgba(246,183,86,0.3)" stroke-width="1.2" />
        {wedges.map((w) => {
          const isCurrent = w.block === villager.scheduleBlock;
          return (
            <path
              key={`${w.block}-${w.startHour}`}
              d={describeArcWedge(64, 64, isCurrent ? 53 : 50, 32, w.startHour, w.endHour)}
              fill={w.color}
              opacity={isCurrent ? 0.96 : 0.42}
              stroke="#120d22"
              stroke-width="1.4"
            />
          );
        })}

        <text x="64" y="18" text-anchor="middle" fill="#e6dccd" font-size="9" font-weight="600">
          00
        </text>
        <text x="113" y="67" text-anchor="middle" fill="#f6b756" font-size="9" font-weight="600">
          06
        </text>
        <text x="64" y="117" text-anchor="middle" fill="#ffd166" font-size="9" font-weight="600">
          12
        </text>
        <text x="15" y="67" text-anchor="middle" fill="#ff9e42" font-size="9" font-weight="600">
          18
        </text>

        <line
          x1="64"
          y1="64"
          x2={handEnd.x.toFixed(1)}
          y2={handEnd.y.toFixed(1)}
          stroke="#fff6e0"
          stroke-width="2.2"
          stroke-linecap="round"
        />
        <circle cx="64" cy="64" r="24" fill="#18122b" stroke="rgba(246,183,86,0.55)" stroke-width="1.4" />
        <text x="64" y="62" text-anchor="middle" fill="#f5ebdc" font-size="11" font-weight="700">
          {formatClockHour(clockHour)}
        </text>
        <text x="64" y="75" text-anchor="middle" fill="#d6cce8" font-size="8.5">
          {villager.layer === 1 ? 'Cavern' : villager.indoors ? 'Indoors' : 'Outdoors'}
        </text>
      </svg>

      <div class="hh-schedule-caption">
        <strong data-testid="villager-action-label">{formatVillagerActivityCopy(villager)}</strong>
        <span class="hh-muted-note">{scheduleBlockLabel(villager.scheduleBlock)}</span>
        {liveOverlayBadge && (
          <span
            class={
              villager.carryingWaterBucket
                ? 'hh-tag hh-tag--warn'
                : villager.layer === 1 || villager.shelteredInCave
                  ? 'hh-tag hh-tag--mint'
                  : 'hh-tag hh-tag--gold'
            }
          >
            {villager.carryingWaterBucket ? (
              <Droplets size={12} />
            ) : villager.layer === 1 || villager.shelteredInCave ? (
              <CavernArchIcon size={12} />
            ) : (
              <Shield size={12} />
            )}
            {liveOverlayBadge}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Isolated keyed Villager Roster Row so updating wallet/clock NEVER closes or blurs
 * an open job `<select>` dropdown!
 */
function VillagerRosterRow({
  v,
  onInspect,
  onFollow,
}: {
  v: VillagerEntity;
  onInspect: (id: EntityId) => void;
  onFollow: (v: VillagerEntity) => void;
}): JSX.Element {
  const { content, store, callbacks } = useHud();
  const template = content.villagers.tryGet(v.archetypeId);
  const allJobs = content.jobs.all();
  const mood = moodMeta(v.mood);
  const hearts = getVillagerHearts(v.playerFriendship);
  const following = store.followingEntitySignal.value;
  const isFollowing = following?.kind === 'villager' && following.entityId === v.id;

  return (
    <div class="hh-roster-card" data-villager-id={v.id}>
      <div class="hh-roster-head">
        <VillagerPortrait
          archetypeId={v.archetypeId}
          name={v.name}
          cloakColor={template?.cloakColor}
          hairColor={template?.hairColor}
          jobId={v.jobId}
          mood={v.mood}
          wearingCloak={v.wearingCloak}
          size={44}
        />

        <div class="hh-roster-meta">
          <div class="hh-roster-name-row">
            <button
              type="button"
              class="hh-link-name"
              onClick={() => onInspect(v.id)}
            >
              {v.name}
            </button>
            <span class={`hh-mood-badge ${mood.cls}`}>{mood.label}</span>
          </div>
          <div class="hh-roster-sub">
            <HeartPips count={hearts} size={13} />
            <span class="hh-dot">·</span>
            <span>{v.homeId ? 'Housed' : 'Needs Home'}</span>
            {(v.shelteredInCave || v.layer === 1) && (
              <>
                <span class="hh-dot">·</span>
                <span class="hh-text-mint">Cavern</span>
              </>
            )}
          </div>
          <div class="hh-muted-note">{formatVillagerActivityCopy(v)}</div>
        </div>

        <div class="hh-roster-quick">
          <button
            type="button"
            class={isFollowing ? 'hh-icon-btn hh-icon-btn--sm is-active' : 'hh-icon-btn hh-icon-btn--sm'}
            title={`Locate & Follow ${v.name}`}
            aria-label={`Follow ${v.name}`}
            onClick={() => onFollow(v)}
          >
            <Crosshair size={15} />
          </button>
        </div>
      </div>

      {/* Keyed stable Job Assignment <select> — NEVER torn down during ticks! */}
      <div class="hh-roster-job-row">
        <label class="hh-sr-only" for={`job-select-${v.id}`}>
          Assign job for {v.name}
        </label>
        <div class="hh-job-select-wrap">
          {v.jobId ? <JobIcon jobId={v.jobId} size={15} /> : <Users size={15} color="#d6cce8" />}
          <select
            id={`job-select-${v.id}`}
            data-testid={`job-select-${v.id}`}
            class="hh-select"
            value={v.jobId ?? ''}
            onChange={(ev) => {
              const raw = (ev.currentTarget as HTMLSelectElement).value;
              const nextJob: JobId | null = raw === '' ? null : (raw as JobId);
              callbacks.onUiClick();
              callbacks.onDispatch({
                type: 'ASSIGN_VILLAGER_JOB',
                villagerId: v.id,
                jobId: nextJob,
              });
            }}
          >
            <option value="">Unassigned (Roaming)</option>
            {allJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
                {j.id === v.preferredJob ? ' (Preferred)' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          class="hh-btn hh-btn--secondary hh-btn--xs"
          onClick={() => onInspect(v.id)}
        >
          Mind
        </button>
      </div>
    </div>
  );
}

export function TownPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const villagers = store.villagersSignal.value;
  const pendingVisitors = store.pendingVisitorsSignal.value;
  const jobCounts = store.jobCountsSignal.value;
  const status = store.townStatusSignal.value;
  const time = store.timeSignal.value;
  const wallet = store.walletSignal.value;
  const subTab = store.townSubTabSignal.value;
  const selectedEntityId = store.selectedEntityIdSignal.value;
  const selectedEntityKind = store.selectedEntityKindSignal.value;
  const [giftPickerOpen, setGiftPickerOpen] = useState(false);

  const selectedVillager: VillagerEntity | null =
    (selectedEntityKind === 'villager' && selectedEntityId !== null
      ? villagers.find((v) => v.id === selectedEntityId)
      : null) ??
    villagers[0] ??
    null;

  const hasFreeBed = status.popCurrent < status.popBeds && status.popCurrent < status.popCap;

  const handleFollowVillager = (v: VillagerEntity): void => {
    callbacks.onUiClick();
    if (v.layer !== store.activeLayerSignal.peek()) {
      callbacks.onToggleLayer?.(v.layer);
    }
    store.setFollowingEntity({ entityId: v.id, kind: 'villager' });
    callbacks.onFollowEntity(v.id, 'villager');
    callbacks.onFocusWorld(v.x, v.y, false);
  };

  const handleFocusLocation = (tx: number, ty: number, layer: 0 | 1): void => {
    callbacks.onUiClick();
    if (layer !== store.activeLayerSignal.peek()) {
      callbacks.onToggleLayer?.(layer);
    }
    callbacks.onFocusWorld(tx + 0.5, ty + 0.5, false);
  };

  return (
    <div class="hh-panel-stack" data-testid="town-panel">
      {/* Summary Tags */}
      <div class="hh-panel-summary">
        <span class="hh-tag hh-tag--gold hh-num">
          <Users size={13} />
          {status.popCurrent}/{status.popBeds} Beds (Cap {status.popCap})
        </span>
        <span class="hh-tag hh-tag--mint hh-num">
          <LanternIcon size={13} />
          <StarPips count={status.cozinessStars} max={5} size={11} />({Math.round(status.cozinessScore)})
        </span>
        {time.isLanternNight && (
          <span class="hh-tag hh-tag--gold">
            <Sparkles size={13} />
            Lantern Night
          </span>
        )}
      </div>

      {/* Ferry Visitors */}
      {pendingVisitors.map((vis) => {
        const prefJob = content.jobs.get(vis.preferredJob);
        const t1 = content.traits.get(vis.traits[0]).label;
        const t2 = content.traits.get(vis.traits[1]).label;
        return (
          <div key={vis.id} class="hh-visitor-banner">
            <div class="hh-visitor-info">
              <strong>
                {vis.name} — {vis.title}
              </strong>
              <span class="hh-muted-note">
                Loves {prefJob.label} · {t1}, {t2}
              </span>
            </div>
            <button
              type="button"
              class="hh-btn hh-btn--primary hh-btn--sm"
              disabled={!hasFreeBed}
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onDispatch({ type: 'WELCOME_VISITOR', visitorId: vis.id });
              }}
            >
              {hasFreeBed ? 'Welcome In' : 'Need Bed'}
            </button>
          </div>
        );
      })}

      {/* Job Balance Strip */}
      <div class="hh-job-strip" role="group" aria-label="Active Jobs">
        {content.jobs.all().map((jDef) => {
          const count = jobCounts[jDef.id] ?? 0;
          return (
            <span
              key={jDef.id}
              class={count > 0 ? 'hh-job-chip is-filled hh-num' : 'hh-job-chip hh-num'}
              title={`${jDef.label} (${jDef.shiftType} shift): ${jDef.dutySummary}`}
            >
              <JobIcon jobId={jDef.id} size={14} />
              {count}
            </span>
          );
        })}
      </div>

      {/* 3 Clean Sub-Tabs */}
      <div class="hh-subtabs" role="tablist" aria-label="Township Views">
        {(
          [
            { id: 'roster', label: 'Roster & Jobs' },
            { id: 'card', label: 'Mind & Wishes' },
            { id: 'constellation', label: 'Bonds Web' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            data-town-subtab={t.id}
            aria-selected={subTab === t.id}
            class={subTab === t.id ? 'hh-subtab-btn is-active' : 'hh-subtab-btn'}
            onClick={() => {
              callbacks.onUiClick();
              store.setTownSubTab(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {villagers.length === 0 ? (
        <div class="hh-empty-card">
          <Home size={20} color="#f6b756" />
          <p>
            No villagers have settled yet. Extend Hearth Beacons toward the{' '}
            <strong>{content.shrines.get('hollow_hearth_stump').label}</strong> to rescue Barnaby,
            and build Crooked Cottages to welcome Ferry visitors.
          </p>
        </div>
      ) : subTab === 'roster' ? (
        <div class="hh-card-list">
          {villagers.map((v) => (
            <VillagerRosterRow
              key={v.id}
              v={v}
              onInspect={(id) => {
                callbacks.onUiClick();
                store.selectEntity(id, 'villager');
                store.setTownSubTab('card');
              }}
              onFollow={handleFollowVillager}
            />
          ))}
        </div>
      ) : subTab === 'card' && selectedVillager ? (
        (() => {
          const v = selectedVillager;
          const template = content.villagers.tryGet(v.archetypeId);
          const hearts = getVillagerHearts(v.playerFriendship);
          const favDef = content.resources.get(v.favoriteGift);
          const hasFav = Math.floor(wallet[v.favoriteGift] ?? 0) > 0;
          const giftableResources = content.resources
            .all()
            .filter((r) => r.giftBasePoints > 0 && Math.floor(wallet[r.id] ?? 0) > 0);
          const mood = moodMeta(v.mood);

          const needs = v.needs ?? {
            warmth: v.warmth,
            nourishment: 75,
            rest: v.rest,
            belonging: v.social,
            craft: 70,
            wonder: 65,
          };

          const needBars = [
            { id: 'warmth', label: 'Warmth', val: needs.warmth, cls: 'is-warmth' },
            { id: 'nourishment', label: 'Nourishment', val: needs.nourishment, cls: 'is-nourish' },
            { id: 'rest', label: 'Rest', val: needs.rest, cls: 'is-rest' },
            { id: 'belonging', label: 'Belonging', val: needs.belonging, cls: 'is-social' },
            { id: 'craft', label: 'Craft', val: needs.craft, cls: 'is-craft' },
            { id: 'wonder', label: 'Wonder', val: needs.wonder, cls: 'is-wonder' },
          ] as const;

          const moodlets = v.moodlets ?? [];
          const memories = v.memories ?? [];
          const rumors = v.rumors ?? [];
          const unsharedRumors = rumors.filter((r) => !r.sharedWithPlayer);
          const wish = v.activeWish;
          const fallbackFavor = !wish && v.activeFavor ? describeFallbackFavor(v.activeFavor, content) : null;

          return (
            <div class="hh-char-card" data-testid="villager-mind-card">
              {villagers.length > 1 && (
                <div class="hh-pill-scroll">
                  {villagers.map((other) => (
                    <button
                      key={other.id}
                      type="button"
                      class={other.id === v.id ? 'hh-mini-pill is-active' : 'hh-mini-pill'}
                      onClick={() => {
                        callbacks.onUiClick();
                        store.selectEntity(other.id, 'villager');
                        setGiftPickerOpen(false);
                      }}
                    >
                      {other.name.split(' ')[0]}
                    </button>
                  ))}
                </div>
              )}

              <div class="hh-char-hero">
                <VillagerPortrait
                  archetypeId={v.archetypeId}
                  name={v.name}
                  cloakColor={template?.cloakColor}
                  hairColor={template?.hairColor}
                  jobId={v.jobId}
                  mood={v.mood}
                  wearingCloak={v.wearingCloak}
                  size={60}
                />
                <div class="hh-char-hero-info">
                  <div class="hh-char-name-row">
                    <h3>{v.name}</h3>
                    <span class={`hh-mood-badge ${mood.cls}`}>{mood.label}</span>
                  </div>
                  <div class="hh-muted-note">{v.title}</div>
                  <div class="hh-tag-row">
                    {v.traits.map((tid) => (
                      <span key={tid} class="hh-tag">
                        {content.traits.get(tid).label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Circadian Rhythm + Live Utility AI Thought Label */}
              <CircadianWheel villager={v} clockHour={time.clockHour} />

              {/* All 6 Continuous IAUS Need Meters */}
              <div class="hh-needs-grid hh-needs-grid--six" data-testid="villager-six-needs">
                {needBars.map((need) => (
                  <div key={need.id} class="hh-need-row" data-need-id={need.id}>
                    <div class="hh-need-head">
                      <span>{need.label}</span>
                      <span class="hh-num">{Math.round(need.val)}%</span>
                    </div>
                    <div class="hh-need-track">
                      <div
                        class={`hh-need-fill ${need.cls}`}
                        style={{ width: `${Math.max(0, Math.min(100, need.val)).toFixed(0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Glowing Storybook Moodlets Tray */}
              <div class="hh-mind-section" data-testid="villager-moodlets">
                <div class="hh-section-label">Active Moodlets</div>
                {moodlets.length > 0 ? (
                  <div class="hh-moodlet-tray">
                    {moodlets.map((m) => {
                      const def = content.moodlets.tryGet(m.id);
                      const isPos = m.delta >= 0;
                      return (
                        <span
                          key={m.id}
                          class={isPos ? 'hh-moodlet-chip is-positive' : 'hh-moodlet-chip is-negative'}
                          title={def?.description ?? m.label}
                        >
                          <span>{m.label}</span>
                          <strong class="hh-num">{isPos ? `+${m.delta}` : m.delta}</strong>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div class="hh-muted-note">Feeling calm and steady in the autumn breeze.</div>
                )}
              </div>

              {/* Explicit World-Aware Villager Wish (Fixes BUG-2 Permanently!) */}
              {wish ? (
                <div class="hh-favor-box hh-wish-box" data-testid="villager-wish-box">
                  <div class="hh-favor-head">
                    <strong class="hh-wish-title">
                      <Sparkles size={14} color="#ffd166" /> {wish.title}
                    </strong>
                    <span class="hh-tag hh-tag--gold hh-num">
                      {wish.progress}/{wish.requiredCount}
                    </span>
                  </div>
                  <p class="hh-wish-objective" data-testid="villager-wish-objective">
                    {wish.objectiveText}
                  </p>
                  <div class="hh-need-track">
                    <div
                      class="hh-need-fill is-warmth"
                      style={{
                        width: `${Math.min(100, Math.round((wish.progress / Math.max(1, wish.requiredCount)) * 100))}%`,
                      }}
                    />
                  </div>
                  <div class="hh-muted-note">
                    Reward: +{wish.rewardEmbers} Embers &amp; +{wish.rewardFriendship} Bond
                  </div>
                  <div class="hh-btn-row">
                    {wish.targetTx !== undefined && wish.targetTy !== undefined && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--secondary hh-btn--xs"
                        onClick={() => handleFocusLocation(wish.targetTx!, wish.targetTy!, 0)}
                      >
                        <MapPin size={13} />
                        Show Spot
                      </button>
                    )}
                    {wish.progress >= wish.requiredCount && (
                      <button
                        type="button"
                        class="hh-btn hh-btn--primary hh-btn--sm"
                        onClick={() => {
                          callbacks.onUiClick();
                          callbacks.onDispatch({ type: 'COMPLETE_FAVOR', villagerId: v.id });
                        }}
                      >
                        <Check size={15} />
                        Claim Wish
                      </button>
                    )}
                  </div>
                </div>
              ) : v.activeFavor && fallbackFavor ? (
                <div class="hh-favor-box hh-wish-box" data-testid="villager-wish-box">
                  <div class="hh-favor-head">
                    <strong class="hh-wish-title">{fallbackFavor.title}</strong>
                    <span class="hh-tag hh-tag--gold hh-num">
                      {v.activeFavor.progress}/{v.activeFavor.requiredCount}
                    </span>
                  </div>
                  <p class="hh-wish-objective" data-testid="villager-wish-objective">
                    {fallbackFavor.objectiveText}
                  </p>
                  <div class="hh-muted-note">
                    Reward: +{v.activeFavor.rewardEmbers} Embers &amp; +{v.activeFavor.rewardFriendship} Bond
                  </div>
                  {v.activeFavor.progress >= v.activeFavor.requiredCount && (
                    <button
                      type="button"
                      class="hh-btn hh-btn--primary hh-btn--sm"
                      onClick={() => {
                        callbacks.onUiClick();
                        callbacks.onDispatch({ type: 'COMPLETE_FAVOR', villagerId: v.id });
                      }}
                    >
                      <Check size={15} />
                      Claim Favor
                    </button>
                  )}
                </div>
              ) : null}

              {/* Friendship, Chat, Favorite Gift & Learn Rumor CTA */}
              <div class="hh-bond-box">
                <div class="hh-bond-head">
                  <HeartPips count={hearts} size={15} />
                  <span class="hh-muted-note hh-num">{Math.round(v.playerFriendship)} / 500</span>
                </div>
                <div class="hh-fav-row">
                  <ResourceIcon resourceId={v.favoriteGift} size={15} />
                  <span>Favorite Gift: {favDef.label}</span>
                </div>
                {template && (
                  <div class={v.perkUnlocked ? 'hh-perk-line is-unlocked' : 'hh-perk-line'}>
                    {v.perkUnlocked ? (
                      <Check size={14} color="#6be7d5" />
                    ) : (
                      <Sparkles size={14} color="#f6b756" />
                    )}
                    <span>{template.perkSummary}</span>
                  </div>
                )}

                <div class="hh-btn-row">
                  <button
                    type="button"
                    class="hh-btn hh-btn--primary hh-btn--sm"
                    disabled={v.chattedToday}
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({ type: 'CHAT_VILLAGER', villagerId: v.id });
                    }}
                  >
                    <MessageCircle size={15} />
                    {v.chattedToday ? 'Chatted Today' : 'Chat'}
                  </button>

                  {hasFav && !v.giftedToday ? (
                    <button
                      type="button"
                      class="hh-btn hh-btn--primary hh-btn--sm"
                      onClick={() => {
                        callbacks.onUiClick();
                        callbacks.onDispatch({
                          type: 'GIFT_VILLAGER',
                          villagerId: v.id,
                          resourceId: v.favoriteGift,
                        });
                      }}
                    >
                      <Gift size={15} />
                      Give {favDef.shortLabel}
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="hh-btn hh-btn--secondary hh-btn--sm"
                      disabled={v.giftedToday || giftableResources.length === 0}
                      onClick={() => {
                        callbacks.onUiClick();
                        setGiftPickerOpen(!giftPickerOpen);
                      }}
                    >
                      <Gift size={15} />
                      {v.giftedToday ? 'Gifted Today' : 'Give Gift'}
                    </button>
                  )}

                  <button
                    type="button"
                    class={
                      unsharedRumors.length > 0
                        ? 'hh-btn hh-btn--mint hh-btn--sm'
                        : 'hh-btn hh-btn--secondary hh-btn--sm'
                    }
                    data-testid="learn-rumor-btn"
                    disabled={rumors.length === 0}
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({
                        type: 'LEARN_RUMOR',
                        villagerId: v.id,
                        rumorId: unsharedRumors[0]?.id ?? rumors[0]?.id,
                      });
                    }}
                  >
                    <ScrollText size={14} />
                    {unsharedRumors.length > 0 ? `Learn Rumor (${unsharedRumors.length})` : 'Learn Rumor'}
                  </button>

                  <button
                    type="button"
                    class="hh-btn hh-btn--secondary hh-btn--sm"
                    onClick={() => handleFollowVillager(v)}
                  >
                    <Crosshair size={15} />
                    Follow
                  </button>
                </div>

                {giftPickerOpen && !v.giftedToday && (
                  <div class="hh-gift-picker">
                    {giftableResources.slice(0, 8).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        class="hh-gift-chip"
                        onClick={() => {
                          callbacks.onUiClick();
                          setGiftPickerOpen(false);
                          callbacks.onDispatch({
                            type: 'GIFT_VILLAGER',
                            villagerId: v.id,
                            resourceId: r.id as ResourceId,
                          });
                        }}
                      >
                        <ResourceIcon resourceId={r.id} size={14} />
                        <span>{r.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Rumors Heard by this Villager */}
              {rumors.length > 0 && (
                <div class="hh-mind-section" data-testid="villager-rumors">
                  <div class="hh-section-label">Island Whispers &amp; Rumors</div>
                  <div class="hh-memory-list">
                    {rumors.slice(0, 4).map((rm) => (
                      <div key={rm.id} class="hh-memory-item">
                        <span class="hh-memory-text">{rm.text}</span>
                        <button
                          type="button"
                          class="hh-btn hh-btn--secondary hh-btn--xs"
                          onClick={() => handleFocusLocation(rm.tx, rm.ty, rm.layer)}
                        >
                          <MapPin size={12} />
                          Pin
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Episodic Memories Ring */}
              <div class="hh-mind-section" data-testid="villager-memories">
                <div class="hh-section-label">Episodic Memories</div>
                {memories.length > 0 ? (
                  <div class="hh-memory-list">
                    {memories.slice(-5).reverse().map((mem, idx) => (
                      <div key={`${mem.kind}-${mem.day}-${idx}`} class="hh-memory-item">
                        <span class="hh-memory-text">{mem.summary}</span>
                        <span class="hh-tag hh-tag--muted hh-num">Day {mem.day}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="hh-muted-note">
                    Memories form as {v.name.split(' ')[0]} fights brushfires, shelters from storms,
                    and shares bonfires with neighbors.
                  </div>
                )}
              </div>
            </div>
          );
        })()
      ) : (
        /* Villager Friendships Constellation Web */
        <div class="hh-bonds-panel">
          {villagers.length < 2 ? (
            <div class="hh-empty-card">
              <p>
                Welcome at least 2 villagers to watch autumn friendships bloom during Midday Breaks
                and Bonfire Nights.
              </p>
            </div>
          ) : (
            (() => {
              const pairs: Array<{ a: VillagerEntity; b: VillagerEntity; affinity: number }> = [];
              for (let i = 0; i < villagers.length; i++) {
                for (let j = i + 1; j < villagers.length; j++) {
                  const a = villagers[i];
                  const b = villagers[j];
                  const aff = Math.max(a.bonds[b.id] ?? 0, b.bonds[a.id] ?? 0);
                  pairs.push({ a, b, affinity: aff });
                }
              }
              pairs.sort((x, y) => y.affinity - x.affinity);

              return (
                <div class="hh-card-list">
                  {pairs.slice(0, 12).map(({ a, b, affinity }) => {
                    const tier = getBondTierForAffinity(affinity);
                    const badge = formatBondTierBadge(tier);
                    return (
                      <div key={`${a.id}-${b.id}`} class="hh-bond-row">
                        <div class="hh-bond-names">
                          <strong>{a.name.split(' ')[0]}</strong>
                          <span class="hh-muted-note">&amp;</span>
                          <strong>{b.name.split(' ')[0]}</strong>
                        </div>
                        <span class={`hh-tag hh-tag--${badge.tone}`}>{badge.label}</span>
                        <span class="hh-num hh-muted-note">{Math.round(affinity)}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })()
          )}
        </div>
      )}
    </div>
  );
}
