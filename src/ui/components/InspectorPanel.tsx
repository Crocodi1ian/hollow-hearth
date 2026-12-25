import type { JSX } from 'preact';
import type { TowerTargeting } from '../../core/types.ts';
import { useHud } from '../context.ts';
import {
  BuildingIcon,
  CavernArchIcon,
  CropIcon,
  Crosshair,
  Droplets,
  Eye,
  HeartPips,
  Home,
  ResourceIcon,
  ShrineIcon,
  Sparkles,
  StarPips,
  Trash2,
  Wrench,
} from '../icons/GameIcons.tsx';
import { PetPortrait, VillagerPortrait } from '../icons/Portraits.tsx';
import {
  buildCostChips,
  canAffordCost,
  formatPetBehaviorCopy,
  getPetStars,
  getVillagerHearts,
} from '../store.ts';

const TARGETING_CYCLE: readonly { id: TowerTargeting; label: string }[] = [
  { id: 'closest', label: 'Closest' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'fastest', label: 'Fastest' },
  { id: 'fogborn', label: 'Fogborn / Stealth' },
];

export function InspectorPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const kind = store.selectedEntityKindSignal.value;
  const entityId = store.selectedEntityIdSignal.value;
  const selectedTile = store.selectedTileSignal.value;
  const ctx = store.inspectorContextSignal.value;
  const buildings = store.buildingsSignal.value;
  const shrines = store.shrinesSignal.value;
  const villagers = store.villagersSignal.value;
  const pets = store.petsSignal.value;
  const wallet = store.walletSignal.value;
  const layerWorld = store.layerWorldSignal.value;
  const weather = store.weatherSignal.value;
  const salvage = store.salvageConfirmSignal.value;
  const nowMs = Date.now();

  // 1. CAVE PORTAL INSPECTOR
  if (kind === 'portal' && entityId !== null) {
    const portal = layerWorld.portals.find((p) => p.id === entityId) ?? ctx?.portal;
    if (portal) {
      const cavernBiome = content.cavernBiomes.get(portal.cavernBiome);
      const targetLayer = layerWorld.activeLayer === 0 ? 1 : 0;
      return (
        <div class="hh-card" data-testid="inspector-portal">
          <div class="hh-card-head">
            <div class="hh-inline-icon">
              <CavernArchIcon size={20} />
              <strong>{portal.name}</strong>
            </div>
            <span class="hh-tag hh-tag--mint">{cavernBiome.label}</span>
          </div>
          <p class="hh-muted-note">{cavernBiome.description}</p>
          <div class="hh-tag-row">
            <span class="hh-tag hh-num">
              Surface ({portal.surfaceTx}, {portal.surfaceTy})
            </span>
            <span class="hh-tag hh-tag--mint">Storm &amp; Sea-Fog Sanctuary</span>
          </div>
          <div class="hh-btn-row">
            <button
              type="button"
              class="hh-btn hh-btn--primary hh-btn--sm"
              onClick={() => {
                callbacks.onUiClick();
                if (callbacks.onToggleLayer) {
                  callbacks.onToggleLayer(targetLayer, portal.id);
                } else {
                  callbacks.onDispatch({
                    type: 'SET_ACTIVE_LAYER',
                    layer: targetLayer,
                    portalId: portal.id,
                  });
                }
              }}
            >
              <CavernArchIcon size={16} />
              {targetLayer === 1 ? 'Enter Cavern [V]' : 'Return to Surface [V]'}
            </button>
          </div>
        </div>
      );
    }
  }

  // 2. BUILDING INSPECTOR (with Crystal Lens upgrade support!)
  if (kind === 'building' && entityId !== null) {
    const b = buildings.find((x) => x.id === entityId);
    if (b) {
      const def = content.buildings.get(b.defId);
      const hpPct = b.maxHp > 0 ? Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100)) : 0;
      const canInstallLens =
        !b.ruined &&
        !b.crystalLensInstalled &&
        (b.defId === 'hearth_beacon' || b.defId === 'lantern_spire') &&
        Math.floor(wallet.crystal_lens ?? 0) > 0;
      const salvageArmed = salvage.entityId === b.id && nowMs <= salvage.untilMs;

      return (
        <div class={b.ruined ? 'hh-card is-ruined' : 'hh-card'} data-testid="inspector-building">
          <div class="hh-card-head">
            <div class="hh-inline-icon">
              <BuildingIcon defId={b.defId} size={20} />
              <strong>{def.label}</strong>
            </div>
            <span class={b.ruined ? 'hh-tag hh-tag--warn' : b.overbright ? 'hh-tag hh-tag--mint' : 'hh-tag hh-tag--gold'}>
              {b.ruined
                ? 'Battered Ruin'
                : b.crystalLensInstalled
                  ? `Lv ${b.level} · Crystal Lens`
                  : b.overbright
                    ? `Lv ${b.level} · Overbright`
                    : `Lv ${b.level}/${def.maxLevel}`}
            </span>
          </div>

          <p class="hh-muted-note">
            {b.ruined
              ? 'Layout and upgrade level preserved. Tinkers mend ruins at Dawn & Dusk, or repair immediately below.'
              : def.description}
          </p>

          <div class="hh-need-row">
            <div class="hh-need-head">
              <span>Integrity</span>
              <span class="hh-num">
                {Math.ceil(b.hp)} / {b.maxHp} HP
              </span>
            </div>
            <div class="hh-need-track">
              <div
                class={hpPct < 40 ? 'hh-need-fill is-danger' : 'hh-need-fill is-social'}
                style={{ width: `${hpPct.toFixed(0)}%` }}
              />
            </div>
          </div>

          <div class="hh-tag-row">
            <span class="hh-tag hh-num">
              ({b.tx}, {b.ty}) · {b.layer === 1 ? 'Cavern' : 'Surface'}
            </span>
            {def.coziness > 0 && <span class="hh-tag hh-tag--gold">+{def.coziness} Coziness</span>}
            {def.fogPushRadius > 0 && (
              <span class="hh-tag hh-tag--mint">
                Light {def.fogPushRadius + (b.overbright ? def.overbrightBonus : 0) + (b.crystalLensInstalled ? 2 : 0)}r
              </span>
            )}
            {def.combat && (
              <span class="hh-tag">
                {def.combat.damage} dmg · {def.combat.range}r
              </span>
            )}
          </div>

          {def.combat && def.combat.projectileKind !== 'none' && !b.ruined && (
            <div class="hh-target-row">
              <span class="hh-section-label">Targeting</span>
              <button
                type="button"
                class="hh-btn hh-btn--secondary hh-btn--xs"
                onClick={() => {
                  callbacks.onUiClick();
                  const idx = TARGETING_CYCLE.findIndex((t) => t.id === b.targeting);
                  const next = TARGETING_CYCLE[(idx + 1) % TARGETING_CYCLE.length].id;
                  callbacks.onDispatch({ type: 'SET_TOWER_TARGETING', entityId: b.id, targeting: next });
                }}
              >
                {TARGETING_CYCLE.find((t) => t.id === b.targeting)?.label ?? 'Closest'}
              </button>
            </div>
          )}

          <div class="hh-btn-row">
            {(b.ruined || b.hp < b.maxHp) && (
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'REPAIR_BUILDING', entityId: b.id });
                }}
              >
                <Wrench size={14} />
                {b.ruined ? 'Rebuild Ruin' : 'Repair'}
              </button>
            )}

            {b.defId === 'cabin_hearth' ? (
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                onClick={() => {
                  callbacks.onUiClick();
                  store.openDrawer('cabin');
                }}
              >
                <Home size={14} />
                Open Hearth
              </button>
            ) : (
              !b.ruined &&
              b.level < def.maxLevel &&
              def.upgradeCost && (
                <button
                  type="button"
                  class="hh-btn hh-btn--primary hh-btn--sm"
                  disabled={!canAffordCost(wallet, def.upgradeCost)}
                  onClick={() => {
                    callbacks.onUiClick();
                    callbacks.onDispatch({ type: 'UPGRADE_BUILDING', entityId: b.id });
                  }}
                >
                  Upgrade ({buildCostChips(def.upgradeCost, wallet, content).map((c) => `${c.amount} ${c.label}`).join(', ')})
                </button>
              )
            )}

            {canInstallLens && (
              <button
                type="button"
                class="hh-btn hh-btn--mint hh-btn--sm"
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'USE_ITEM', recipeId: 'crystal_lens' });
                }}
              >
                <Eye size={14} />
                Install Crystal Lens
              </button>
            )}

            <button
              type="button"
              class="hh-btn hh-btn--secondary hh-btn--sm"
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onFocusWorld(b.tx + b.width * 0.5, b.ty + b.height * 0.5, false);
              }}
            >
              <Crosshair size={14} />
              Focus
            </button>

            {def.category !== 'civic' && (
              <button
                type="button"
                class={salvageArmed ? 'hh-btn hh-btn--danger hh-btn--sm' : 'hh-btn hh-btn--secondary hh-btn--sm'}
                onClick={() => {
                  callbacks.onUiClick();
                  const confirmed = store.requestSalvageConfirm(b.id, Date.now());
                  if (confirmed) {
                    callbacks.onDispatch({ type: 'SALVAGE_BUILDING', entityId: b.id });
                    store.selectEntity(null, null);
                  }
                }}
              >
                <Trash2 size={14} />
                {salvageArmed ? 'Confirm Salvage' : 'Salvage'}
              </button>
            )}
          </div>
        </div>
      );
    }
  }

  // 3. CROP INSPECTOR (with Hydration, Rain/Stream & Frost Status)
  if (kind === 'crop' && ctx?.crop) {
    const crop = ctx.crop;
    const def = content.crops.get(crop.cropId);
    const pct = Math.min(100, Math.round((crop.growth / Math.max(1, crop.growthDays)) * 100));
    const hydrationLabel = crop.selfHydrating
      ? 'Self-Hydrating (Cavern Dampness)'
      : crop.rainHydrated
        ? 'Rain-Soaked'
        : crop.streamFed
          ? 'Stream-Fed Moisture'
          : crop.wateredToday
            ? 'Watered Today'
            : 'Needs Water';

    return (
      <div class="hh-card" data-testid="inspector-crop">
        <div class="hh-card-head">
          <div class="hh-inline-icon">
            <CropIcon cropId={crop.cropId} size={20} />
            <strong>{def.label}</strong>
          </div>
          <span class={crop.ready ? 'hh-tag hh-tag--gold' : 'hh-tag hh-tag--mint'}>
            {crop.ready ? 'Ready to Harvest' : `${pct}% Grown`}
          </span>
        </div>

        <p class="hh-muted-note">{def.description}</p>

        <div class="hh-need-track">
          <div class="hh-need-fill is-social" style={{ width: `${pct}%` }} />
        </div>

        <div class="hh-tag-row">
          <span class="hh-tag hh-tag--mint">
            <Droplets size={12} /> {hydrationLabel}
          </span>
          {crop.ashEnriched && <span class="hh-tag hh-tag--gold">Ash-Enriched (+40% growth)</span>}
          {crop.frostChilled && <span class="hh-tag hh-tag--warn">Highland Frost Chill (-15%)</span>}
        </div>

        <div class="hh-btn-row">
          <button
            type="button"
            class="hh-btn hh-btn--primary hh-btn--sm"
            onClick={() => {
              callbacks.onUiClick();
              callbacks.onDispatch({
                type: 'TEND_TILE',
                tx: ctx.tx,
                ty: ctx.ty,
                layer: ctx.layer,
              });
            }}
          >
            {crop.ready ? 'Harvest Now' : 'Tend Crop'}
          </button>
        </div>
      </div>
    );
  }

  // 4. SHRINE INSPECTOR
  if (kind === 'shrine' && entityId !== null) {
    const sh = shrines.find((s) => s.id === entityId);
    if (sh) {
      const def = content.shrines.get(sh.shrineId);
      const affordable = canAffordCost(wallet, def.cleanseCost);
      return (
        <div class="hh-card" data-testid="inspector-shrine">
          <div class="hh-card-head">
            <div class="hh-inline-icon">
              <ShrineIcon shrineId={sh.shrineId} size={20} />
              <strong>{def.label}</strong>
            </div>
            <span class={sh.cleansed ? 'hh-tag hh-tag--mint' : 'hh-tag hh-tag--gold'}>
              {sh.cleansed ? 'Cleansed' : 'Shrouded'}
            </span>
          </div>
          <p class="hh-muted-note">{def.loreSummary}</p>
          {!sh.cleansed && !def.isLighthouseCape && (
            <div class="hh-cost-row">
              {buildCostChips(def.cleanseCost, wallet, content).map((c) => (
                <span key={c.resourceId} class={c.enough ? 'hh-cost-ok hh-num' : 'hh-cost-missing hh-num'}>
                  <ResourceIcon resourceId={c.resourceId} size={13} />
                  {c.amount} {c.label}
                </span>
              ))}
            </div>
          )}
          <div class="hh-btn-row">
            {!sh.cleansed && !def.isLighthouseCape && (
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                disabled={!affordable}
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'CLEANSE_SHRINE', shrineId: sh.shrineId });
                }}
              >
                <Sparkles size={14} /> Cleanse Shrine
              </button>
            )}
            {sh.cleansed && !def.isLighthouseCape && (
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                disabled={sh.usedToday}
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'USE_SHRINE_BLESSING', shrineId: sh.shrineId });
                }}
              >
                {sh.usedToday ? 'Blessed Today' : def.dailyBlessingLabel}
              </button>
            )}
          </div>
        </div>
      );
    }
  }

  // 5. VILLAGER QUICK INSPECTOR
  if (kind === 'villager' && entityId !== null) {
    const v = villagers.find((x) => x.id === entityId);
    if (v) {
      const template = content.villagers.tryGet(v.archetypeId);
      return (
        <div class="hh-card">
          <div class="hh-char-hero">
            <VillagerPortrait
              archetypeId={v.archetypeId}
              name={v.name}
              cloakColor={template?.cloakColor}
              hairColor={template?.hairColor}
              mood={v.mood}
              wearingCloak={v.wearingCloak}
              size={52}
            />
            <div>
              <strong>{v.name}</strong>
              <div class="hh-muted-note">{v.title}</div>
              <HeartPips count={getVillagerHearts(v.playerFriendship)} size={13} />
            </div>
          </div>
          <div class="hh-btn-row">
            <button
              type="button"
              class="hh-btn hh-btn--primary hh-btn--sm"
              onClick={() => {
                callbacks.onUiClick();
                store.setTownSubTab('card');
                store.openDrawer('town');
              }}
            >
              Open Full Character Card
            </button>
          </div>
        </div>
      );
    }
  }

  // 6. PET QUICK INSPECTOR
  if (kind === 'pet' && entityId !== null) {
    const pet = pets.find((x) => x.id === entityId);
    if (pet) {
      const def = content.pets.get(pet.petId);
      return (
        <div class="hh-card">
          <div class="hh-pet-head">
            <PetPortrait petId={pet.petId} size={50} />
            <div>
              <strong>{def.name}</strong>
              <div class="hh-muted-note">{formatPetBehaviorCopy(pet, weather.current)}</div>
              <StarPips count={getPetStars(pet.affection)} size={13} />
            </div>
          </div>
          <div class="hh-btn-row">
            <button
              type="button"
              class="hh-btn hh-btn--primary hh-btn--sm"
              onClick={() => {
                callbacks.onUiClick();
                callbacks.onDispatch({ type: 'PET_COMPANION', petId: pet.petId });
              }}
            >
              Pet {def.name}
            </button>
            <button
              type="button"
              class="hh-btn hh-btn--secondary hh-btn--sm"
              onClick={() => {
                callbacks.onUiClick();
                store.openDrawer('pets');
              }}
            >
              Open Companions
            </button>
          </div>
        </div>
      );
    }
  }

  // 7. FALLBACK TILE, TOPOGRAPHY & WORLD CHEMISTRY INSPECTOR
  return (
    <div class="hh-card" data-testid="inspector-fallback">
      <strong>
        {ctx
          ? `${ctx.biomeLabel} (${ctx.tx}, ${ctx.ty})`
          : selectedTile
            ? `Tile (${selectedTile.tx}, ${selectedTile.ty})`
            : 'Tap any Structure, Crop, Portal, or Villager'}
      </strong>
      {ctx ? (
        <>
          <div class="hh-tag-row">
            <span class="hh-tag hh-num">Elevation {ctx.elevationM.toFixed(1)}m</span>
            <span class="hh-tag hh-num">Wetness {Math.round(ctx.wetnessPct)}%</span>
            <span class="hh-tag hh-num">Temp {Math.round(ctx.temperatureC)}°C</span>
            {ctx.layer === 0 && <span class="hh-tag hh-num">Miasma {Math.round(ctx.miasmaPct)}%</span>}
          </div>
          {ctx.chemistry && (
            <div class="hh-tag-row" data-testid="inspector-chemistry-tags">
              <span class="hh-tag hh-num">Fertility {Math.round(ctx.chemistry.fertilityPct)}%</span>
              {ctx.chemistry.heatPct >= 15 && (
                <span class="hh-tag hh-tag--gold hh-num">Warmth {Math.round(ctx.chemistry.heatPct)}%</span>
              )}
              {ctx.chemistry.ashPct >= 10 && (
                <span class="hh-tag hh-tag--gold hh-num">Ash-Enriched (+40%)</span>
              )}
              {ctx.chemistry.aromaPct >= 15 && (
                <span class="hh-tag hh-tag--mint hh-num">Bakery Aroma</span>
              )}
              {ctx.chemistry.isFrozenIce && (
                <span class="hh-tag hh-tag--mint">Walkable Frozen Ice</span>
              )}
              {ctx.chemistry.fireIntensity > 0 && (
                <span class="hh-tag hh-tag--warn">Active Brushfire!</span>
              )}
            </div>
          )}
          {ctx.chemistry && ctx.chemistry.fireIntensity > 0 && (
            <div class="hh-btn-row">
              <button
                type="button"
                class="hh-btn hh-btn--primary hh-btn--sm"
                onClick={() => {
                  callbacks.onUiClick();
                  callbacks.onDispatch({ type: 'DOUSE_FIRE', tx: ctx.tx, ty: ctx.ty });
                }}
              >
                <Droplets size={14} />
                Douse Brushfire
              </button>
            </div>
          )}
        </>
      ) : (
        <p class="hh-muted-note">
          Inspect buildings to upgrade, repair, or install Crystal Lenses; tap Cave Portals to dive
          into subterranean crystal tunnels; tap burning tiles to douse brushfires into rich ash soil.
        </p>
      )}
    </div>
  );
}
