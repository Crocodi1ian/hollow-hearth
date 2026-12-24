import type { GameCommand } from '../core/commands.ts';
import type { SimEvent } from '../core/events.ts';
import type {
  BuildingCategory,
  BuildingId,
  CropId,
  EntityId,
  RenderQualityPreset,
  TileCoord,
  WorldLayer,
} from '../core/types.ts';
import type { NewGameOptions, UiViewModel, WorldSnapshot } from '../sim/types.ts';

export type PlatformKind = 'web-pwa' | 'tauri' | 'capacitor' | 'electron';
export type LayoutTier =
  | 'mobile-portrait'
  | 'mobile-compact-landscape'
  | 'touch-laptop'
  | 'desktop-standard'
  | 'ultrawide-32-9'
  | 'tv-4k-10ft';

export type QualityTier = 'desktop-rich' | 'mobile-crisp';
export type UiScalePref = 'auto' | '100' | '115' | '130' | '160';
export type TrackpadMode = 'auto' | 'zoom';
export type HudOpacityMode = 'full' | 'minimal' | 'photo';
export type MinimapMode = 'fog' | 'biomes' | 'town' | 'waves' | 'caverns';
export type DrawerKind = 'none' | 'town' | 'pets' | 'cabin' | 'inspector' | 'guide' | 'settings';
export type InteractionMode = 'tend' | 'build' | 'inspect';

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface AudioPrefs {
  musicMuted: boolean;
  sfxMuted: boolean;
  ambienceMuted: boolean;
  musicVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
}

export interface UserPrefs {
  qualityTier: QualityTier;
  renderQuality: RenderQualityPreset;
  uiScalePref: UiScalePref;
  trackpadMode: TrackpadMode;
  reducedMotion: boolean;
  hudOpacity: HudOpacityMode;
  audio: AudioPrefs;
}

export interface ViewportProfile {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly effectiveDpr: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly layoutTier: LayoutTier;
  readonly isCompact: boolean;
  readonly isCompactLandscape: boolean;
  readonly uiScale: number;
  readonly hudSafeWidth: number;
  readonly safeArea: SafeAreaInsets;
  readonly isCoarsePointer: boolean;
  readonly isTouchActive: boolean;
}

export interface IStorageAdapter {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  readLegacySync(key: string): string | null;
  removeLegacySync(key: string): void;
  exportToClipboard(text: string): Promise<boolean>;
}

export interface IHapticsAdapter {
  impact(style: 'light' | 'medium' | 'heavy'): void;
}

export interface IPlatformAdapter {
  readonly kind: PlatformKind;
  readonly storage: IStorageAdapter;
  readonly haptics: IHapticsAdapter;
  loadPrefs(): UserPrefs;
  savePrefs(prefs: UserPrefs): void;
  getViewportProfile(): ViewportProfile;
  onViewportChange(cb: (profile: ViewportProfile) => void): () => void;
  requestWakeLock(): Promise<void>;
}

export type InputAction =
  | 'pan_up'
  | 'pan_down'
  | 'pan_left'
  | 'pan_right'
  | 'zoom_in'
  | 'zoom_out'
  | 'orbit_left'
  | 'orbit_right'
  | 'reset_orbit'
  | 'toggle_layer'
  | 'primary_act'
  | 'cancel'
  | 'toggle_build'
  | 'toggle_town'
  | 'toggle_pets'
  | 'toggle_cabin'
  | 'toggle_minimap'
  | 'toggle_guide'
  | 'toggle_settings'
  | 'toggle_pause'
  | 'ring_dusk'
  | 'reset_camera'
  | 'cycle_speed'
  | 'focus_up'
  | 'focus_down'
  | 'focus_left'
  | 'focus_right'
  | 'focus_confirm';

export interface CameraOrbitDelta {
  readonly yawRad: number;
  readonly pitchRad?: number;
}

export interface ProjectedScreenPoint {
  sx: number;
  sy: number;
  visible: boolean;
}

export interface InputCallbacks {
  onTapWorld(clientX: number, clientY: number, isTouch: boolean): void;
  onDragTendWorld(clientX: number, clientY: number): void;
  onHoverWorld(clientX: number, clientY: number): void;
  onLeaveWorld?(): void;
  onPanScreen(dxPx: number, dyPx: number): void;
  onFlingScreen(vxPx: number, vyPx: number): void;
  onZoomAtScreen(factor: number, clientX: number, clientY: number): void;
  onOrbitDelta?(delta: CameraOrbitDelta): void;
  onToggleLayer?(): void;
  onAction(action: InputAction): void;
  onTouchActiveChange(active: boolean): void;
  onFirstGestureUnlockAudio(): void;
}

export interface HudActionCallbacks {
  onDispatch(cmd: GameCommand): void;
  onNewIsland(options: NewGameOptions): void;
  onContinueSave(): void;
  onResetSave(): void;
  onFocusWorld(wx: number, wy: number, immediate?: boolean): void;
  onFollowEntity(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void;
  onZoomStep(sign: 1 | -1): void;
  onOrbitStep?(sign: 1 | -1): void;
  onResetOrbit?(): void;
  onResetCamera(): void;
  onToggleLayer?(layer?: WorldLayer, portalId?: number): void;
  onUpdatePrefs(partial: Partial<UserPrefs>): void;
  onExportSaveCode(): Promise<string>;
  onImportSaveCode(rawCode: string): Promise<boolean>;
  onMinimapModeChange(mode: MinimapMode): void;
  onMinimapNavigate(wx: number, wy: number, immediate: boolean): void;
  onUiClick(): void;
  onHoverTick(): void;
}

export interface CameraViewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

export interface ICamera2D {
  setWorldBounds(width: number, height: number, homeX: number, homeY: number): void;
  resize(cssWidth: number, cssHeight: number, isCompact?: boolean): void;
  update(dtSeconds: number, followTarget?: { x: number; y: number } | null): void;
  panByScreenDelta(dxPx: number, dyPx: number): void;
  panByWorldDelta(dxWorld: number, dyWorld: number): void;
  fling(vxPxPerSec: number, vyPxPerSec: number): void;
  zoomAtScreenPoint(factor: number, sx: number, sy: number): void;
  zoomStep(sign: 1 | -1): void;
  focusOn(wx: number, wy: number): void;
  setCenterImmediate(wx: number, wy: number): void;
  resetToHome(): void;
  follow(entityId: EntityId | null, kind: 'villager' | 'pet' | null): void;
  getFollowTarget(): { entityId: EntityId; kind: 'villager' | 'pet' } | null;
  screenToWorld(sx: number, sy: number): { wx: number; wy: number };
  worldToScreen(wx: number, wy: number): { sx: number; sy: number };
  getViewport(): CameraViewport;
  getHalfVisibleCols(): number;
}

export interface ICamera3D extends ICamera2D {
  orbitYawBy(deltaRad: number): void;
  resetOrbit(): void;
  getYaw(): number;
  getPitch(): number;
  getDistance(): number;
  transitionToLayer(layer: WorldLayer, portalPos?: { wx: number; wy: number }): void;
  projectWorldToScreen(wx: number, wy: number, wz: number, out: ProjectedScreenPoint): void;
  pickWorldTile(
    sx: number,
    sy: number,
    layer?: WorldLayer,
  ): { wx: number; wy: number; tx: number; ty: number } | null;
}

export interface RenderOverlayState {
  mode: InteractionMode;
  activeLayer: WorldLayer;
  selectedBuildId: BuildingId | null;
  selectedSeedId: CropId;
  hoveredTile: TileCoord | null;
  selectedTile: TileCoord | null;
  selectedEntityId: EntityId | null;
  showWaveForecast: boolean;
  qualityTier: QualityTier;
  renderQuality: RenderQualityPreset;
  reducedMotion: boolean;
}

export interface RenderPerfStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly vramEstimateMb: number;
  readonly activeLayer: WorldLayer;
  readonly chunksResident: number;
  readonly chunksRebuiltLastFrame: number;
}

export interface IGameRenderer3D {
  getCamera(): ICamera3D;
  resize(profile: ViewportProfile, qualityTier: QualityTier, renderQuality?: RenderQualityPreset): void;
  setWorldBounds(width: number, height: number, homeX: number, homeY: number): void;
  invalidateAllChunks(): void;
  consumeEvents(events: readonly SimEvent[]): void;
  orbitYawBy(deltaRad: number): void;
  resetOrbit(): void;
  transitionToLayer(layer: WorldLayer, portalPos?: { wx: number; wy: number }): void;
  projectWorldToScreen(wx: number, wy: number, wz: number, out: ProjectedScreenPoint): void;
  render(
    snapshot: WorldSnapshot,
    alpha: number,
    overlay: RenderOverlayState,
    dtSeconds: number,
  ): void;
  hitTestEdgeIndicator(sx: number, sy: number): { wx: number; wy: number } | null;
  getPerfStats(): RenderPerfStats;
  dispose(): void;
}

/** Authoritative renderer alias for Rev 4.0 consumers. */
export type IGameRenderer = IGameRenderer3D;

export interface IMinimapRenderer {
  setMode(mode: MinimapMode): void;
  render(
    snapshot: WorldSnapshot,
    cameraViewport: { minCol: number; maxCol: number; minRow: number; maxRow: number },
  ): void;
  screenToWorld(
    clientX: number,
    clientY: number,
    snapshot: WorldSnapshot,
  ): { wx: number; wy: number } | null;
}

export interface ISoundEngine {
  unlock(): void;
  getPrefs(): AudioPrefs;
  setPrefs(partial: Partial<AudioPrefs>): void;
  playUiClick(): void;
  playHoverTick(): void;
  consumeEvents(events: readonly SimEvent[], listenerX: number, halfViewCols: number): void;
  updateAmbience(snapshot: WorldSnapshot, dtSeconds: number, cameraX: number, cameraY: number): void;
  dispose(): void;
}

export interface UiLocalState {
  mode: InteractionMode;
  activeLayer: WorldLayer;
  buildCategory: BuildingCategory;
  selectedBuildId: BuildingId | null;
  selectedSeedId: CropId;
  activeDrawer: DrawerKind;
  townSubTab: 'roster' | 'card' | 'constellation';
  cabinSubTab: 'hearth' | 'brewing' | 'shrines';
  hoveredTile: TileCoord | null;
  selectedTile: TileCoord | null;
  selectedEntityId: EntityId | null;
  selectedEntityKind: 'building' | 'villager' | 'pet' | 'shrine' | 'crop' | 'portal' | null;
  minimapMode: MinimapMode;
  minimapOpen: boolean;
  wavePreviewPinned: boolean;
  showTitle: boolean;
  newIslandModalOpen: boolean;
  photoMode: boolean;
  salvageConfirmEntityId: EntityId | null;
  salvageConfirmUntilMs: number;
}

export interface IUiStore {
  getState(): Readonly<UiLocalState>;
  getOverlayState(
    qualityTier: QualityTier,
    reducedMotion: boolean,
    renderQuality?: RenderQualityPreset,
  ): RenderOverlayState;
  setMode(mode: InteractionMode): void;
  setActiveLayer(layer: WorldLayer): void;
  setBuildCategory(cat: BuildingCategory): void;
  selectBuild(defId: BuildingId | null): void;
  selectSeed(cropId: CropId): void;
  setHoveredTile(tile: TileCoord | null): void;
  selectTile(tile: TileCoord | null): void;
  selectEntity(entityId: EntityId | null, kind: UiLocalState['selectedEntityKind']): void;
  openDrawer(drawer: DrawerKind): void;
  closeDrawers(): void;
  isBlockingDrawerOpen(): boolean;
  setMinimapMode(mode: MinimapMode): void;
  toggleMinimap(open?: boolean): void;
  setWavePreviewPinned(pinned: boolean): void;
  setTitleVisible(visible: boolean): void;
  setNewIslandModalOpen(open: boolean): void;
  setPhotoMode(enabled: boolean): void;
  setTownSubTab(tab: UiLocalState['townSubTab']): void;
  setCabinSubTab(tab: UiLocalState['cabinSubTab']): void;
  requestSalvageConfirm(entityId: EntityId, nowMs: number): boolean;
  clearSalvageConfirm(): void;
  subscribe(listener: (state: Readonly<UiLocalState>) => void): () => void;
}

export interface IHudShell {
  getGameCanvas(): HTMLCanvasElement;
  getStageElement(): HTMLElement;
  getMinimapCanvas(): HTMLCanvasElement;
  applyViewport(profile: ViewportProfile, prefs: UserPrefs): void;
  syncViewModel(vm: UiViewModel, hasSavedGame: boolean): void;
  showToast(text: string, severity: 'info' | 'good' | 'warn'): void;
  updateCursorChip(text: string | null, x: number, y: number): void;
  navigateFocus(dir: 'up' | 'down' | 'left' | 'right' | 'confirm'): void;
  dispose(): void;
}
