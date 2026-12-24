import type { ContentRegistries } from '../content/registry.ts';
import type {
  BondTier,
  BuildingCategory,
  BuildingId,
  CropId,
  DifficultyPreset,
  EntityId,
  MapSizePreset,
  ResourceCost,
  ResourceId,
  ResourceWallet,
  StartPreset,
  TileCoord,
} from '../core/types.ts';
import type {
  DrawerKind,
  InteractionMode,
  IUiStore,
  MinimapMode,
  QualityTier,
  RenderOverlayState,
  UiLocalState,
} from '../platform/types.ts';
import type { NewGameOptions } from '../sim/state.ts';

export const DEFAULT_SALVAGE_WINDOW_MS = 3200;

export interface NewIslandDraftState {
  seed: string;
  mapSize: MapSizePreset;
  difficulty: DifficultyPreset;
  peacefulMode: boolean;
  startPreset: StartPreset;
}

const SEED_ADJECTIVES = [
  'AMBER',
  'LANTERN',
  'CINDER',
  'MISTY',
  'HOLLOW',
  'AUTUMN',
  'MOONLIT',
  'PUMPKIN',
  'BRIAR',
  'HEARTH',
  'WILLOW',
  'VELVET',
] as const;

const SEED_NOUNS = [
  'COVE',
  'ISLE',
  'HARBOR',
  'SHOALS',
  'GLADE',
  'CAPE',
  'HAVEN',
  'RIDGE',
  'MARSH',
  'GROVE',
  'WICK',
  'ORCHARD',
] as const;

let seedRollCounter = 1;

export function generateRandomIslandSeed(entropy?: number): string {
  const mix =
    entropy !== undefined
      ? Math.abs(Math.floor(entropy))
      : Math.abs(Date.now() ^ (seedRollCounter++ * 2654435761));
  const adj = SEED_ADJECTIVES[mix % SEED_ADJECTIVES.length];
  const noun = SEED_NOUNS[Math.floor(mix / 13) % SEED_NOUNS.length];
  const num = String((mix % 900) + 100);
  return `${adj}-${noun}-${num}`;
}

export function sanitizeSeedInput(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 28);
  return cleaned.length > 0 ? cleaned : 'AUTUMN-ISLE-300';
}

export function canAffordCost(wallet: Readonly<ResourceWallet>, cost: ResourceCost): boolean {
  for (const [key, rawAmount] of Object.entries(cost)) {
    const amount = rawAmount ?? 0;
    if (amount <= 0) continue;
    const have = wallet[key as ResourceId] ?? 0;
    if (have < amount) return false;
  }
  return true;
}

export interface CostChipView {
  readonly resourceId: ResourceId;
  readonly icon: string;
  readonly label: string;
  readonly amount: number;
  readonly have: number;
  readonly enough: boolean;
}

export function buildCostChips(
  cost: ResourceCost,
  wallet: Readonly<ResourceWallet>,
  content: ContentRegistries,
): CostChipView[] {
  const chips: CostChipView[] = [];
  for (const [key, rawAmount] of Object.entries(cost)) {
    const amount = rawAmount ?? 0;
    if (amount <= 0) continue;
    const resId = key as ResourceId;
    const def = content.resources.tryGet(resId);
    const have = wallet[resId] ?? 0;
    chips.push({
      resourceId: resId,
      icon: def?.icon ?? '•',
      label: def?.shortLabel ?? resId,
      amount,
      have,
      enough: have >= amount,
    });
  }
  return chips;
}

export function getVillagerHearts(playerFriendship: number): number {
  return Math.max(0, Math.min(5, Math.floor(playerFriendship / 100)));
}

export function getPetStars(affection: number): number {
  return Math.max(1, Math.min(5, Math.floor(affection / 100) + 1));
}

export function getBondTierForAffinity(affinity: number): BondTier {
  if (affinity >= 85) return 'hearthmate';
  if (affinity >= 55) return 'good_friend';
  if (affinity >= 25) return 'work_buddy';
  return 'acquaintance';
}

export function formatBondTierBadge(tier: BondTier): { icon: string; label: string } {
  switch (tier) {
    case 'hearthmate':
      return { icon: '🏡', label: 'Hearthmate' };
    case 'good_friend':
      return { icon: '💛', label: 'Good Friend' };
    case 'work_buddy':
      return { icon: '🤝', label: 'Work Buddy' };
    case 'acquaintance':
      return { icon: '👋', label: 'Acquaintance' };
  }
}

export function formatHeartsBar(hearts: number, max = 5): string {
  const filled = Math.max(0, Math.min(max, Math.floor(hearts)));
  return '♥'.repeat(filled) + '♡'.repeat(max - filled);
}

export function formatStarsBar(stars: number, max = 5): string {
  const filled = Math.max(0, Math.min(max, Math.floor(stars)));
  return '★'.repeat(filled) + '☆'.repeat(max - filled);
}

function sameTile(a: TileCoord | null, b: TileCoord | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.tx === b.tx && a.ty === b.ty;
}

export type UiStoreListener = (state: Readonly<UiLocalState>) => void;
export type UiStoreRevisionListener = (state: Readonly<UiLocalState>, revision: number) => void;

export class UiStore implements IUiStore {
  private state: UiLocalState;
  private newIslandDraft: NewIslandDraftState;
  private revision = 1;
  private readonly listeners = new Set<UiStoreListener>();
  private readonly revisionListeners = new Set<UiStoreRevisionListener>();

  constructor(initial?: Partial<UiLocalState>, initialDraft?: Partial<NewIslandDraftState>) {
    this.state = {
      mode: 'tend',
      buildCategory: 'homes',
      selectedBuildId: null,
      selectedSeedId: 'cinder_pumpkin',
      activeDrawer: 'none',
      townSubTab: 'roster',
      hoveredTile: null,
      selectedTile: null,
      selectedEntityId: null,
      selectedEntityKind: null,
      minimapMode: 'fog',
      minimapOpen: true,
      wavePreviewPinned: false,
      showTitle: true,
      newIslandModalOpen: false,
      photoMode: false,
      salvageConfirmEntityId: null,
      salvageConfirmUntilMs: 0,
      ...initial,
    };

    this.newIslandDraft = {
      seed: generateRandomIslandSeed(303),
      mapSize: 80,
      difficulty: 'standard_hearth',
      peacefulMode: false,
      startPreset: 'lone_cabin',
      ...initialDraft,
    };
  }

  getRevision(): number {
    return this.revision;
  }

  getState(): Readonly<UiLocalState> {
    return this.state;
  }

  getNewIslandDraft(): Readonly<NewIslandDraftState> {
    return this.newIslandDraft;
  }

  toNewGameOptions(): NewGameOptions {
    return {
      seed: sanitizeSeedInput(this.newIslandDraft.seed),
      mapSize: this.newIslandDraft.mapSize,
      difficulty: this.newIslandDraft.difficulty,
      peacefulMode: this.newIslandDraft.peacefulMode,
      startPreset: this.newIslandDraft.startPreset,
    };
  }

  updateNewIslandDraft(partial: Partial<NewIslandDraftState>): void {
    const next: NewIslandDraftState = { ...this.newIslandDraft, ...partial };
    if (
      next.seed === this.newIslandDraft.seed &&
      next.mapSize === this.newIslandDraft.mapSize &&
      next.difficulty === this.newIslandDraft.difficulty &&
      next.peacefulMode === this.newIslandDraft.peacefulMode &&
      next.startPreset === this.newIslandDraft.startPreset
    ) {
      return;
    }
    this.newIslandDraft = next;
    this.emitChange();
  }

  randomizeNewIslandSeed(entropy?: number): string {
    const nextSeed = generateRandomIslandSeed(entropy);
    this.newIslandDraft = { ...this.newIslandDraft, seed: nextSeed };
    this.emitChange();
    return nextSeed;
  }

  getOverlayState(qualityTier: QualityTier, reducedMotion: boolean): RenderOverlayState {
    return {
      mode: this.state.mode,
      selectedBuildId: this.state.selectedBuildId,
      selectedSeedId: this.state.selectedSeedId,
      hoveredTile: this.state.hoveredTile,
      selectedTile: this.state.selectedTile,
      selectedEntityId: this.state.selectedEntityId,
      showWaveForecast: this.state.wavePreviewPinned,
      qualityTier,
      reducedMotion,
    };
  }

  setMode(mode: InteractionMode): void {
    const nextBuildId = mode === 'build' ? this.state.selectedBuildId : null;
    const clearSalvage = mode !== this.state.mode;
    if (
      this.state.mode === mode &&
      this.state.selectedBuildId === nextBuildId &&
      (!clearSalvage || this.state.salvageConfirmEntityId === null)
    ) {
      return;
    }
    this.state = {
      ...this.state,
      mode,
      selectedBuildId: nextBuildId,
      salvageConfirmEntityId: clearSalvage ? null : this.state.salvageConfirmEntityId,
      salvageConfirmUntilMs: clearSalvage ? 0 : this.state.salvageConfirmUntilMs,
    };
    this.emitChange();
  }

  setBuildCategory(cat: BuildingCategory): void {
    if (this.state.buildCategory === cat) return;
    this.state = {
      ...this.state,
      buildCategory: cat,
      selectedBuildId: null,
    };
    this.emitChange();
  }

  selectBuild(defId: BuildingId | null): void {
    const nextMode: InteractionMode = defId !== null ? 'build' : this.state.mode;
    if (this.state.selectedBuildId === defId && this.state.mode === nextMode) return;
    this.state = {
      ...this.state,
      mode: nextMode,
      selectedBuildId: defId,
    };
    this.emitChange();
  }

  selectSeed(cropId: CropId): void {
    if (this.state.selectedSeedId === cropId) return;
    this.state = {
      ...this.state,
      selectedSeedId: cropId,
    };
    this.emitChange();
  }

  setHoveredTile(tile: TileCoord | null): void {
    if (sameTile(this.state.hoveredTile, tile)) return;
    this.state = {
      ...this.state,
      hoveredTile: tile ? { tx: tile.tx, ty: tile.ty } : null,
    };
    this.emitChange();
  }

  selectTile(tile: TileCoord | null): void {
    if (sameTile(this.state.selectedTile, tile)) return;
    this.state = {
      ...this.state,
      selectedTile: tile ? { tx: tile.tx, ty: tile.ty } : null,
    };
    this.emitChange();
  }

  selectEntity(entityId: EntityId | null, kind: UiLocalState['selectedEntityKind']): void {
    if (this.state.selectedEntityId === entityId && this.state.selectedEntityKind === kind) {
      return;
    }
    const clearSalvage = this.state.salvageConfirmEntityId !== entityId;
    this.state = {
      ...this.state,
      selectedEntityId: entityId,
      selectedEntityKind: entityId === null ? null : kind,
      salvageConfirmEntityId: clearSalvage ? null : this.state.salvageConfirmEntityId,
      salvageConfirmUntilMs: clearSalvage ? 0 : this.state.salvageConfirmUntilMs,
    };
    this.emitChange();
  }

  openDrawer(drawer: DrawerKind): void {
    const nextPhoto = drawer !== 'none' ? false : this.state.photoMode;
    const nextModal = drawer !== 'none' ? false : this.state.newIslandModalOpen;
    const clearSalvage = drawer !== 'inspector';
    if (
      this.state.activeDrawer === drawer &&
      this.state.photoMode === nextPhoto &&
      this.state.newIslandModalOpen === nextModal &&
      (!clearSalvage || this.state.salvageConfirmEntityId === null)
    ) {
      return;
    }
    this.state = {
      ...this.state,
      activeDrawer: drawer,
      photoMode: nextPhoto,
      newIslandModalOpen: nextModal,
      salvageConfirmEntityId: clearSalvage ? null : this.state.salvageConfirmEntityId,
      salvageConfirmUntilMs: clearSalvage ? 0 : this.state.salvageConfirmUntilMs,
    };
    this.emitChange();
  }

  toggleDrawer(drawer: Exclude<DrawerKind, 'none'>): void {
    this.openDrawer(this.state.activeDrawer === drawer ? 'none' : drawer);
  }

  closeDrawers(): void {
    if (this.state.activeDrawer === 'none' && this.state.salvageConfirmEntityId === null) return;
    this.state = {
      ...this.state,
      activeDrawer: 'none',
      salvageConfirmEntityId: null,
      salvageConfirmUntilMs: 0,
    };
    this.emitChange();
  }

  isBlockingDrawerOpen(): boolean {
    return (
      this.state.showTitle ||
      this.state.newIslandModalOpen ||
      this.state.activeDrawer === 'settings' ||
      this.state.activeDrawer === 'guide'
    );
  }

  setMinimapMode(mode: MinimapMode): void {
    if (this.state.minimapMode === mode) return;
    this.state = { ...this.state, minimapMode: mode };
    this.emitChange();
  }

  toggleMinimap(open?: boolean): void {
    const next = open === undefined ? !this.state.minimapOpen : open;
    if (this.state.minimapOpen === next) return;
    this.state = { ...this.state, minimapOpen: next };
    this.emitChange();
  }

  setWavePreviewPinned(pinned: boolean): void {
    if (this.state.wavePreviewPinned === pinned) return;
    this.state = { ...this.state, wavePreviewPinned: pinned };
    this.emitChange();
  }

  setTitleVisible(visible: boolean): void {
    const nextModal = visible ? this.state.newIslandModalOpen : false;
    const nextDrawer: DrawerKind = visible ? 'none' : this.state.activeDrawer;
    if (
      this.state.showTitle === visible &&
      this.state.newIslandModalOpen === nextModal &&
      this.state.activeDrawer === nextDrawer
    ) {
      return;
    }
    this.state = {
      ...this.state,
      showTitle: visible,
      newIslandModalOpen: nextModal,
      activeDrawer: nextDrawer,
      salvageConfirmEntityId: visible ? null : this.state.salvageConfirmEntityId,
      salvageConfirmUntilMs: visible ? 0 : this.state.salvageConfirmUntilMs,
    };
    this.emitChange();
  }

  setNewIslandModalOpen(open: boolean): void {
    const nextDrawer: DrawerKind = open ? 'none' : this.state.activeDrawer;
    if (this.state.newIslandModalOpen === open && this.state.activeDrawer === nextDrawer) return;
    this.state = {
      ...this.state,
      newIslandModalOpen: open,
      activeDrawer: nextDrawer,
    };
    this.emitChange();
  }

  setPhotoMode(enabled: boolean): void {
    const nextDrawer: DrawerKind = enabled ? 'none' : this.state.activeDrawer;
    if (this.state.photoMode === enabled && this.state.activeDrawer === nextDrawer) return;
    this.state = {
      ...this.state,
      photoMode: enabled,
      activeDrawer: nextDrawer,
    };
    this.emitChange();
  }

  setTownSubTab(tab: UiLocalState['townSubTab']): void {
    if (this.state.townSubTab === tab) return;
    this.state = { ...this.state, townSubTab: tab };
    this.emitChange();
  }

  isSalvageArmed(entityId: EntityId, nowMs: number): boolean {
    return (
      this.state.salvageConfirmEntityId === entityId && nowMs <= this.state.salvageConfirmUntilMs
    );
  }

  requestSalvageConfirm(entityId: EntityId, nowMs: number): boolean {
    if (this.isSalvageArmed(entityId, nowMs)) {
      this.state = {
        ...this.state,
        salvageConfirmEntityId: null,
        salvageConfirmUntilMs: 0,
      };
      this.emitChange();
      return true;
    }
    this.state = {
      ...this.state,
      salvageConfirmEntityId: entityId,
      salvageConfirmUntilMs: nowMs + DEFAULT_SALVAGE_WINDOW_MS,
    };
    this.emitChange();
    return false;
  }

  clearSalvageConfirm(): void {
    if (this.state.salvageConfirmEntityId === null && this.state.salvageConfirmUntilMs === 0) {
      return;
    }
    this.state = {
      ...this.state,
      salvageConfirmEntityId: null,
      salvageConfirmUntilMs: 0,
    };
    this.emitChange();
  }

  subscribe(listener: UiStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeRevision(listener: UiStoreRevisionListener): () => void {
    this.revisionListeners.add(listener);
    return () => {
      this.revisionListeners.delete(listener);
    };
  }

  private emitChange(): void {
    this.revision++;
    const snap = this.state;
    const rev = this.revision;
    for (const listener of this.listeners) {
      listener(snap);
    }
    for (const listener of this.revisionListeners) {
      listener(snap, rev);
    }
  }
}
