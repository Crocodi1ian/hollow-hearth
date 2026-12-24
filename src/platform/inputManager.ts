import type { InputAction, InputCallbacks, TrackpadMode } from './types.ts';

export const TOUCH_HYSTERESIS_MS = 700;
export const GAMEPAD_DEADZONE = 0.15;
export const GAMEPAD_PAN_SPEED_PX = 540;
export const GAMEPAD_ZOOM_SPEED = 1.65;
export const GAMEPAD_ORBIT_SPEED_RAD = 1.85;

export const MOUSE_ORBIT_YAW_RAD_PER_PX = 0.0065;
export const MOUSE_ORBIT_PITCH_RAD_PER_PX = 0.004;
export const TOUCH_TWIST_ACTIVATION_RAD = 0.06;

const TOUCH_DRAG_THRESHOLD_PX = 14;
const TOUCH_PAINT_HOLD_MS = 260;
const MOUSE_DRAG_THRESHOLD_PX = 10;
const RIGHT_CLICK_CANCEL_MAX_PX = 8;
const MIN_FLING_SPEED_PX_PER_SEC = 60;
const DPAD_INITIAL_REPEAT_DELAY = 0.35;
const DPAD_REPEAT_INTERVAL = 0.14;

/**
 * Standard W3C Gamepad mapping (Xbox / DualSense / Switch Pro / Steam Deck).
 * Note: Pressing LB (4) + RB (5) simultaneously fires `toggle_layer` (Surface <-> Cavern)
 * without double-firing `orbit_left` / `orbit_right`.
 */
export const GAMEPAD_BUTTON_MAP: Readonly<Record<number, InputAction>> = Object.freeze({
  0: 'primary_act', // A / Cross (switches to 'focus_confirm' when D-pad focus is active)
  1: 'cancel', // B / Circle
  2: 'toggle_build', // X / Square
  3: 'toggle_town', // Y / Triangle
  4: 'orbit_left', // LB / L1 (LB+RB chord -> toggle_layer)
  5: 'orbit_right', // RB / R1 (LB+RB chord -> toggle_layer)
  6: 'zoom_out', // LT / L2
  7: 'zoom_in', // RT / R2
  8: 'toggle_minimap', // Select / Back / Share
  9: 'toggle_pause', // Start / Menu / Options
  10: 'reset_camera', // L3 (Cabin Home + Reset Orbit)
  11: 'ring_dusk', // R3
  12: 'focus_up', // D-pad Up
  13: 'focus_down', // D-pad Down
  14: 'focus_left', // D-pad Left
  15: 'focus_right', // D-pad Right
});

export interface CachedStageRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value?: number;
}

export interface GamepadLike {
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly GamepadButtonLike[];
}

export interface ResizeObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}

export type ResizeObserverCtorLike = new (
  callback: (entries: ReadonlyArray<{ readonly contentRect?: DOMRectReadOnly }>) => void,
) => ResizeObserverLike;

export interface InputManagerOptions {
  readonly trackpadMode?: TrackpadMode;
  readonly globalTarget?: EventTarget | null;
  readonly now?: () => number;
  readonly getGamepads?: () => readonly (GamepadLike | null)[];
  readonly resizeObserverCtor?: ResizeObserverCtorLike | null;
}

/**
 * Applies a smooth radial deadzone to a 2D analog stick vector, rescaling
 * magnitudes in (deadzone, 1] linearly onto (0, 1] so slow camera pans feel buttery.
 */
export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = GAMEPAD_DEADZONE,
): { readonly x: number; readonly y: number } {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || deadzone >= 1) {
    return { x: 0, y: 0 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
  };
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngleDelta(rad: number): number {
  let d = rad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function defaultGetGamepads(): readonly (GamepadLike | null)[] {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      return Array.from(navigator.getGamepads());
    }
  } catch {
    // Gamepad API restricted or unavailable
  }
  return [];
}

function defaultNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function defaultResizeObserverCtor(): ResizeObserverCtorLike | null {
  try {
    const g = globalThis as unknown as { ResizeObserver?: ResizeObserverCtorLike };
    return typeof g.ResizeObserver === 'function' ? g.ResizeObserver : null;
  } catch {
    return null;
  }
}

/**
 * Unified Rev 4.0 multi-device 3D diorama input controller:
 * - Zero `getBoundingClientRect()` calls on `pointermove` / `wheel` / `pollGamepad`:
 *   caches stage bounds once on attach and refreshes via `ResizeObserver` + `resize`/`scroll`.
 * - PointerEvents: 1-finger tap/pan/fling/hold-drag paint-tend, 2-finger pinch-zoom + midpoint pan
 *   + 2-finger twist orbital yaw, mouse left-click/paint-tend, right-drag 3D orbital yaw
 *   (or right-click tap cancel; Shift+Right-Drag / Middle-Drag / Space+Left-Drag pan).
 * - Laptop trackpad: ctrlKey pinch-zoom + 2-finger pan (`auto`) vs direct zoom (`zoom`).
 * - Hybrid touch hysteresis (`700ms`) for OLED touchscreen laptops.
 * - Collision-free keyboard hotkeys:
 *   - Pan: `WASD` / `Arrow` keys
 *   - 3D Orbital Yaw: `Q`/`E`, `[`/`]`, `Shift+A`/`Shift+D`, `Shift+ArrowLeft`/`Shift+ArrowRight`
 *   - Reset Orbit: `Backspace` / `\`
 *   - Camera Home + Reset Orbit: `R` / `Home` / `0` (fixes Rev 3 `[H]` vs `[R]` bug)
 *   - Surface <-> Cavern Layer Toggle: `V` (fires `onToggleLayer` if supplied, else `onAction('toggle_layer')`)
 *   - Field Guide / Almanac: `G` / `H` / `?`
 *   - Drawers/Tools: `B` Build/Tend, `T` Town, `P` Pets, `C` Cabin, `M` Minimap, `O`/`,` Settings, `N` Dusk Bell, `F` Speed, `Space`/`Pause` Pause
 * - Gamepad API polling (`0.15` radial deadzones): L-stick pan, R-stick Y zoom + R-stick X orbit,
 *   LB/RB orbit yaw, LB+RB chord layer toggle, LT/RT zoom, L3 home, R3 dusk bell, D-pad focus nav.
 */
export class InputManager {
  private readonly stageEl: HTMLElement;
  private readonly callbacks: InputCallbacks;
  private readonly globalTarget: EventTarget | null;
  private readonly now: () => number;
  private readonly getGamepads: () => readonly (GamepadLike | null)[];

  private trackpadMode: TrackpadMode;
  private disposed = false;
  private audioUnlocked = false;

  // Cached stage bounding rect (eliminates forced layout reflows in pointermove/gamepad hot paths)
  private cachedRect: CachedStageRect = { left: 0, top: 0, width: 1280, height: 800 };
  private resizeObserver: ResizeObserverLike | null = null;

  // Hybrid touch hysteresis state
  private touchActive = false;
  private lastTouchEventAt = -Infinity;

  // Active touch map (pointerId -> client coords)
  private readonly activeTouches = new Map<number, { x: number; y: number }>();
  private touchStartPos: { x: number; y: number } | null = null;
  private touchStartTime = 0;
  private touchDragged = false;
  private touchPaintTend = false;
  private pinchActive = false;
  private prevPinchDist = 0;
  private prevPinchMid = { x: 0, y: 0 };
  private prevPinchAngle = 0;
  private pinchTwistAccum = 0;
  private pinchTwistUnlocked = false;

  // Mouse / pen drag state
  private mouseDownButton: number | null = null;
  private mouseDownPos: { x: number; y: number } | null = null;
  private mouseLastPos: { x: number; y: number } | null = null;
  private mousePanning = false;
  private mouseOrbiting = false;
  private mousePaintSweeping = false;
  private mouseMovedDist = 0;

  // Inertial fling tracker
  private panVelX = 0;
  private panVelY = 0;
  private lastMoveTime = 0;

  // Keyboard modifier state
  private spaceHeld = false;
  private spaceDragged = false;

  // Gamepad rising-edge, shoulder chord & D-pad repeat state
  private readonly prevButtons = new Array<boolean>(16).fill(false);
  private readonly dpadHoldTimers: Record<number, number> = { 12: 0, 13: 0, 14: 0, 15: 0 };
  private gamepadFocusActive = false;
  private shoulderChordConsumed = false;

  constructor(stageEl: HTMLElement, callbacks: InputCallbacks, options?: InputManagerOptions) {
    this.stageEl = stageEl;
    this.callbacks = callbacks;
    this.trackpadMode = options?.trackpadMode ?? 'auto';
    this.globalTarget =
      options?.globalTarget !== undefined
        ? options.globalTarget
        : typeof window !== 'undefined'
          ? window
          : null;
    this.now = options?.now ?? defaultNow;
    this.getGamepads = options?.getGamepads ?? defaultGetGamepads;

    // Seed cached DOMRect ONCE on setup (never inside pointermove!)
    this.refreshStageRect();

    const RoCtor =
      options?.resizeObserverCtor !== undefined
        ? options.resizeObserverCtor
        : defaultResizeObserverCtor();
    if (RoCtor) {
      try {
        this.resizeObserver = new RoCtor(() => {
          this.refreshStageRect();
        });
        this.resizeObserver.observe(this.stageEl);
      } catch {
        this.resizeObserver = null;
      }
    }

    this.stageEl.addEventListener('pointerdown', this.onStagePointerDown);
    this.stageEl.addEventListener('pointermove', this.onStagePointerMove);
    this.stageEl.addEventListener('pointerup', this.onStagePointerUp);
    this.stageEl.addEventListener('pointercancel', this.onStagePointerCancel);
    this.stageEl.addEventListener('pointerleave', this.onStagePointerLeave);
    this.stageEl.addEventListener('wheel', this.onStageWheel, { passive: false });
    this.stageEl.addEventListener('contextmenu', this.onContextMenu);

    if (this.globalTarget) {
      this.globalTarget.addEventListener('pointerdown', this.onGlobalPointer, {
        capture: true,
        passive: true,
      });
      this.globalTarget.addEventListener('pointermove', this.onGlobalPointer, {
        capture: true,
        passive: true,
      });
      this.globalTarget.addEventListener('keydown', this.onKeyDown);
      this.globalTarget.addEventListener('keyup', this.onKeyUp);
      this.globalTarget.addEventListener('resize', this.onLayoutBoundsDirty, { passive: true });
      this.globalTarget.addEventListener('scroll', this.onLayoutBoundsDirty, {
        capture: true,
        passive: true,
      });
    }
  }

  setTrackpadMode(mode: TrackpadMode): void {
    this.trackpadMode = mode;
  }

  isTouchActive(): boolean {
    return this.touchActive;
  }

  /**
   * Returns the ResizeObserver-cached stage bounding rect with zero DOM reflow.
   */
  getCachedStageRect(): CachedStageRect {
    return this.cachedRect;
  }

  /**
   * Converts viewport client coordinates into stage-local CSS pixels using the cached rect
   * (zero `getBoundingClientRect()` reflow during hover/drag!).
   */
  clientToStageLocal(clientX: number, clientY: number): { readonly sx: number; readonly sy: number } {
    return {
      sx: clientX - this.cachedRect.left,
      sy: clientY - this.cachedRect.top,
    };
  }

  /**
   * Explicitly refreshes the cached stage bounding rect (call only after programmatic layout shifts).
   */
  invalidateStageRect(): void {
    this.refreshStageRect();
  }

  /**
   * Polls connected Gamepad API controllers once per animation frame.
   */
  pollGamepad(dt: number): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const pads = this.getGamepads();
    let pad: GamepadLike | null = null;
    for (const candidate of pads) {
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }
    if (!pad) {
      this.prevButtons.fill(false);
      this.shoulderChordConsumed = false;
      return;
    }

    // 1. Left Stick (axes 0, 1): smooth camera pan / virtual cursor
    const leftStick = applyRadialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, GAMEPAD_DEADZONE);
    if (leftStick.x !== 0 || leftStick.y !== 0) {
      this.unlockAudioOnce();
      if (Math.hypot(leftStick.x, leftStick.y) > 0.35) {
        this.gamepadFocusActive = false;
      }
      this.callbacks.onPanScreen(
        -leftStick.x * GAMEPAD_PAN_SPEED_PX * safeDt,
        -leftStick.y * GAMEPAD_PAN_SPEED_PX * safeDt,
      );
    }

    // 2. Right Stick (axes 2, 3): smooth 3D orbit yaw (X) + zoom around cached viewport center (Y)
    const rightStick = applyRadialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, GAMEPAD_DEADZONE);
    if (rightStick.x !== 0) {
      this.unlockAudioOnce();
      this.callbacks.onOrbitDelta?.({
        yawRad: -rightStick.x * GAMEPAD_ORBIT_SPEED_RAD * safeDt,
      });
    }
    if (rightStick.y !== 0) {
      this.unlockAudioOnce();
      const factor = Math.exp(-rightStick.y * GAMEPAD_ZOOM_SPEED * safeDt);
      const center = this.getCachedStageCenter();
      this.callbacks.onZoomAtScreen(factor, center.x, center.y);
    }

    // 3. D-pad (buttons 12..15) with rising-edge + smooth repeat for UI focus navigation
    const dpadIndices = [12, 13, 14, 15] as const;
    for (const idx of dpadIndices) {
      const pressed = Boolean(pad.buttons[idx]?.pressed);
      const wasPressed = this.prevButtons[idx];
      if (pressed) {
        this.unlockAudioOnce();
        this.gamepadFocusActive = true;
        if (!wasPressed) {
          this.dpadHoldTimers[idx] = DPAD_INITIAL_REPEAT_DELAY;
          this.callbacks.onAction(GAMEPAD_BUTTON_MAP[idx]);
        } else {
          this.dpadHoldTimers[idx] -= safeDt;
          if (this.dpadHoldTimers[idx] <= 0) {
            this.dpadHoldTimers[idx] += DPAD_REPEAT_INTERVAL;
            this.callbacks.onAction(GAMEPAD_BUTTON_MAP[idx]);
          }
        }
      } else {
        this.dpadHoldTimers[idx] = 0;
      }
      this.prevButtons[idx] = pressed;
    }

    // 4. Shoulder chord detection: LB (4) + RB (5) together -> Surface <-> Cavern toggle
    const isPressed = (idx: number): boolean => {
      const btn = pad.buttons[idx];
      return Boolean(btn?.pressed || (typeof btn?.value === 'number' && btn.value > 0.5));
    };
    const lbNow = isPressed(4);
    const rbNow = isPressed(5);
    const lbPrev = this.prevButtons[4];
    const rbPrev = this.prevButtons[5];

    if (!lbNow && !rbNow) {
      this.shoulderChordConsumed = false;
    }

    if (lbNow && rbNow) {
      if (!this.shoulderChordConsumed && (!lbPrev || !rbPrev)) {
        this.unlockAudioOnce();
        this.shoulderChordConsumed = true;
        this.triggerLayerToggle();
      }
    }

    // 5. Face, shoulder, trigger & menu buttons (0..11) on rising edge
    for (let idx = 0; idx <= 11; idx++) {
      const pressed = isPressed(idx);
      const wasPressed = this.prevButtons[idx];

      // Skip solo LB/RB actions while LB+RB chord is active or consumed
      if ((idx === 4 || idx === 5) && ((lbNow && rbNow) || this.shoulderChordConsumed)) {
        this.prevButtons[idx] = pressed;
        continue;
      }

      if (pressed && !wasPressed) {
        this.unlockAudioOnce();
        const mapped = GAMEPAD_BUTTON_MAP[idx];
        if (mapped) {
          if (idx === 0) {
            this.callbacks.onAction(this.gamepadFocusActive ? 'focus_confirm' : 'primary_act');
          } else if (idx === 1) {
            this.gamepadFocusActive = false;
            this.callbacks.onAction('cancel');
          } else {
            this.callbacks.onAction(mapped);
          }
        }
      }
      this.prevButtons[idx] = pressed;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    try {
      this.resizeObserver?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.resizeObserver = null;

    this.stageEl.removeEventListener('pointerdown', this.onStagePointerDown);
    this.stageEl.removeEventListener('pointermove', this.onStagePointerMove);
    this.stageEl.removeEventListener('pointerup', this.onStagePointerUp);
    this.stageEl.removeEventListener('pointercancel', this.onStagePointerCancel);
    this.stageEl.removeEventListener('pointerleave', this.onStagePointerLeave);
    this.stageEl.removeEventListener('wheel', this.onStageWheel);
    this.stageEl.removeEventListener('contextmenu', this.onContextMenu);

    if (this.globalTarget) {
      this.globalTarget.removeEventListener('pointerdown', this.onGlobalPointer, { capture: true });
      this.globalTarget.removeEventListener('pointermove', this.onGlobalPointer, { capture: true });
      this.globalTarget.removeEventListener('keydown', this.onKeyDown);
      this.globalTarget.removeEventListener('keyup', this.onKeyUp);
      this.globalTarget.removeEventListener('resize', this.onLayoutBoundsDirty);
      this.globalTarget.removeEventListener('scroll', this.onLayoutBoundsDirty, { capture: true });
    }

    this.activeTouches.clear();
  }

  // ─── Internal Helpers ──────────────────────────────────────────────────────
  private unlockAudioOnce(): void {
    if (!this.audioUnlocked) {
      this.audioUnlocked = true;
      this.callbacks.onFirstGestureUnlockAudio();
    }
  }

  private triggerLayerToggle(): void {
    if (this.callbacks.onToggleLayer) {
      this.callbacks.onToggleLayer();
    } else {
      this.callbacks.onAction('toggle_layer');
    }
  }

  private refreshStageRect(): void {
    try {
      if (typeof this.stageEl.getBoundingClientRect === 'function') {
        const rect = this.stageEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          this.cachedRect = {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          };
          return;
        }
      }
    } catch {
      // Keep previous cached bounds on failure
    }
  }

  private getCachedStageCenter(): { readonly x: number; readonly y: number } {
    return {
      x: this.cachedRect.left + this.cachedRect.width * 0.5,
      y: this.cachedRect.top + this.cachedRect.height * 0.5,
    };
  }

  private readonly onLayoutBoundsDirty = (): void => {
    this.refreshStageRect();
  };

  private updateTouchHysteresis(pointerType: string): void {
    const t = this.now();
    if (pointerType === 'touch') {
      this.lastTouchEventAt = t;
      if (!this.touchActive) {
        this.touchActive = true;
        this.callbacks.onTouchActiveChange(true);
      }
    } else if (pointerType === 'mouse' && t - this.lastTouchEventAt > TOUCH_HYSTERESIS_MS) {
      if (this.touchActive) {
        this.touchActive = false;
        this.callbacks.onTouchActiveChange(false);
      }
    }
  }

  private readonly onContextMenu = (ev: Event): void => {
    ev.preventDefault();
  };

  private readonly onStagePointerLeave = (): void => {
    this.callbacks.onLeaveWorld?.();
  };

  private readonly onGlobalPointer = (rawEv: Event): void => {
    const ev = rawEv as PointerEvent;
    if (ev.type === 'pointerdown') {
      this.unlockAudioOnce();
    }
    if (typeof ev.pointerType === 'string') {
      this.updateTouchHysteresis(ev.pointerType);
    }
    if (
      ev.type === 'pointermove' &&
      typeof Node !== 'undefined' &&
      ev.target instanceof Node &&
      !this.stageEl.contains(ev.target)
    ) {
      this.callbacks.onLeaveWorld?.();
    }
  };

  private readonly onStagePointerDown = (rawEv: Event): void => {
    const ev = rawEv as PointerEvent;
    this.unlockAudioOnce();
    this.gamepadFocusActive = false;
    if (typeof ev.pointerType === 'string') {
      this.updateTouchHysteresis(ev.pointerType);
    }

    try {
      if (typeof this.stageEl.setPointerCapture === 'function' && typeof ev.pointerId === 'number') {
        this.stageEl.setPointerCapture(ev.pointerId);
      }
    } catch {
      // Synthetic events in tests may not support capture
    }

    const x = ev.clientX;
    const y = ev.clientY;
    const t = this.now();

    if (ev.pointerType === 'touch') {
      this.activeTouches.set(ev.pointerId, { x, y });
      if (this.activeTouches.size === 1) {
        this.touchStartPos = { x, y };
        this.touchStartTime = t;
        this.touchDragged = false;
        this.touchPaintTend = false;
        this.pinchActive = false;
        this.pinchTwistAccum = 0;
        this.pinchTwistUnlocked = false;
        this.panVelX = 0;
        this.panVelY = 0;
        this.lastMoveTime = t;
      } else if (this.activeTouches.size >= 2) {
        this.pinchActive = true;
        this.touchDragged = true;
        this.touchPaintTend = false;
        this.touchStartPos = null;
        this.panVelX = 0;
        this.panVelY = 0;
        const pts = Array.from(this.activeTouches.values());
        this.prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.prevPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
        this.prevPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        this.pinchTwistAccum = 0;
        this.pinchTwistUnlocked = false;
      }
      return;
    }

    // Desktop Mouse / Pen
    this.mouseDownButton = ev.button;
    this.mouseDownPos = { x, y };
    this.mouseLastPos = { x, y };
    this.mouseMovedDist = 0;
    this.mousePaintSweeping = false;
    this.panVelX = 0;
    this.panVelY = 0;
    this.lastMoveTime = t;

    const wantsRightOrbit =
      ev.button === 2 && !ev.shiftKey && typeof this.callbacks.onOrbitDelta === 'function';
    this.mouseOrbiting = wantsRightOrbit;
    this.mousePanning =
      ev.button === 1 ||
      (ev.button === 2 && !wantsRightOrbit) ||
      (ev.button === 0 && this.spaceHeld);
  };

  private readonly onStagePointerMove = (rawEv: Event): void => {
    const ev = rawEv as PointerEvent;
    const x = ev.clientX;
    const y = ev.clientY;
    const t = this.now();

    if (ev.pointerType === 'touch') {
      const prev = this.activeTouches.get(ev.pointerId);
      if (!prev) return;
      this.activeTouches.set(ev.pointerId, { x, y });

      // 2-finger pinch-zoom + midpoint pan + 2-finger twist orbital yaw
      if (this.activeTouches.size >= 2) {
        this.pinchActive = true;
        this.touchDragged = true;
        this.touchPaintTend = false;
        const pts = Array.from(this.activeTouches.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        const dxMid = mid.x - this.prevPinchMid.x;
        const dyMid = mid.y - this.prevPinchMid.y;
        if (dxMid !== 0 || dyMid !== 0) {
          this.callbacks.onPanScreen(dxMid, dyMid);
        }
        if (this.prevPinchDist > 8 && dist > 8) {
          const factor = dist / this.prevPinchDist;
          if (Math.abs(factor - 1) > 0.001) {
            this.callbacks.onZoomAtScreen(factor, mid.x, mid.y);
          }
        }
        const dAngle = wrapAngleDelta(angle - this.prevPinchAngle);
        if (Math.abs(dAngle) > 0.0005 && dist > 16) {
          if (!this.pinchTwistUnlocked) {
            this.pinchTwistAccum += dAngle;
            if (Math.abs(this.pinchTwistAccum) >= TOUCH_TWIST_ACTIVATION_RAD) {
              this.pinchTwistUnlocked = true;
              this.callbacks.onOrbitDelta?.({ yawRad: this.pinchTwistAccum });
              this.pinchTwistAccum = 0;
            }
          } else {
            this.callbacks.onOrbitDelta?.({ yawRad: dAngle });
          }
        }
        this.prevPinchDist = dist;
        this.prevPinchMid = mid;
        this.prevPinchAngle = angle;
        return;
      }

      // 1-finger pan OR hold-drag paint-tend
      if (this.activeTouches.size === 1 && !this.pinchActive) {
        const dx = x - prev.x;
        const dy = y - prev.y;

        if (!this.touchDragged && this.touchStartPos) {
          const moved = Math.hypot(x - this.touchStartPos.x, y - this.touchStartPos.y);
          if (moved > TOUCH_DRAG_THRESHOLD_PX) {
            this.touchDragged = true;
            if (t - this.touchStartTime >= TOUCH_PAINT_HOLD_MS) {
              this.touchPaintTend = true;
              this.callbacks.onDragTendWorld(this.touchStartPos.x, this.touchStartPos.y);
            }
          }
        }

        if (this.touchPaintTend) {
          this.callbacks.onDragTendWorld(x, y);
          return;
        }

        if (this.touchDragged) {
          this.callbacks.onPanScreen(dx, dy);
          const dtSec = Math.max(0.008, (t - this.lastMoveTime) / 1000);
          this.panVelX = this.panVelX * 0.5 + (dx / dtSec) * 0.5;
          this.panVelY = this.panVelY * 0.5 + (dy / dtSec) * 0.5;
          this.lastMoveTime = t;
        }
      }
      return;
    }

    // Desktop Mouse / Pen (zero getBoundingClientRect calls!)
    this.callbacks.onHoverWorld(x, y);

    if (this.mouseDownPos && this.mouseLastPos) {
      const dx = x - this.mouseLastPos.x;
      const dy = y - this.mouseLastPos.y;
      this.mouseMovedDist = Math.hypot(x - this.mouseDownPos.x, y - this.mouseDownPos.y);
      this.mouseLastPos = { x, y };

      if (this.mouseOrbiting) {
        if (this.mouseMovedDist > RIGHT_CLICK_CANCEL_MAX_PX && (dx !== 0 || dy !== 0)) {
          this.callbacks.onOrbitDelta?.({
            yawRad: -dx * MOUSE_ORBIT_YAW_RAD_PER_PX,
            pitchRad: dy * MOUSE_ORBIT_PITCH_RAD_PER_PX,
          });
        }
        return;
      }

      if (this.mousePanning) {
        if (this.spaceHeld && this.mouseMovedDist > 5) {
          this.spaceDragged = true;
        }
        this.callbacks.onPanScreen(dx, dy);
        const dtSec = Math.max(0.008, (t - this.lastMoveTime) / 1000);
        this.panVelX = this.panVelX * 0.5 + (dx / dtSec) * 0.5;
        this.panVelY = this.panVelY * 0.5 + (dy / dtSec) * 0.5;
        this.lastMoveTime = t;
        return;
      }

      if (this.mouseDownButton === 0 && this.mouseMovedDist > MOUSE_DRAG_THRESHOLD_PX) {
        if (!this.mousePaintSweeping) {
          this.mousePaintSweeping = true;
          this.callbacks.onDragTendWorld(this.mouseDownPos.x, this.mouseDownPos.y);
        }
        this.callbacks.onDragTendWorld(x, y);
      }
    }
  };

  private readonly onStagePointerUp = (rawEv: Event): void => {
    this.finishPointer(rawEv as PointerEvent, false);
  };

  private readonly onStagePointerCancel = (rawEv: Event): void => {
    this.finishPointer(rawEv as PointerEvent, true);
  };

  private finishPointer(ev: PointerEvent, cancelled: boolean): void {
    const x = ev.clientX;
    const y = ev.clientY;

    if (ev.pointerType === 'touch') {
      const wasTracked = this.activeTouches.delete(ev.pointerId);
      if (!wasTracked) return;

      if (this.activeTouches.size === 0) {
        if (!cancelled) {
          if (!this.pinchActive && !this.touchDragged) {
            this.callbacks.onTapWorld(x, y, true);
          } else if (
            !this.pinchActive &&
            this.touchDragged &&
            !this.touchPaintTend &&
            Math.hypot(this.panVelX, this.panVelY) >= MIN_FLING_SPEED_PX_PER_SEC
          ) {
            this.callbacks.onFlingScreen(this.panVelX, this.panVelY);
          }
        }
        this.touchStartPos = null;
        this.touchDragged = false;
        this.touchPaintTend = false;
        this.pinchActive = false;
        this.pinchTwistAccum = 0;
        this.pinchTwistUnlocked = false;
        this.panVelX = 0;
        this.panVelY = 0;
      }
      return;
    }

    // Desktop Mouse / Pen
    const btn = this.mouseDownButton;
    const wasPanning = this.mousePanning;
    const wasOrbiting = this.mouseOrbiting;
    const wasPainting = this.mousePaintSweeping;
    const moved = this.mouseMovedDist;

    this.mouseDownButton = null;
    this.mouseDownPos = null;
    this.mouseLastPos = null;
    this.mousePanning = false;
    this.mouseOrbiting = false;
    this.mousePaintSweeping = false;
    this.mouseMovedDist = 0;

    if (cancelled || btn === null) {
      this.panVelX = 0;
      this.panVelY = 0;
      return;
    }

    if (wasOrbiting) {
      if (btn === 2 && moved <= RIGHT_CLICK_CANCEL_MAX_PX) {
        this.callbacks.onAction('cancel');
      }
      this.panVelX = 0;
      this.panVelY = 0;
      return;
    }

    if (wasPanning) {
      if (btn === 2 && moved <= RIGHT_CLICK_CANCEL_MAX_PX) {
        this.callbacks.onAction('cancel');
      } else if (Math.hypot(this.panVelX, this.panVelY) >= MIN_FLING_SPEED_PX_PER_SEC) {
        this.callbacks.onFlingScreen(this.panVelX, this.panVelY);
      }
      this.panVelX = 0;
      this.panVelY = 0;
      return;
    }

    if (btn === 0 && !wasPainting && moved <= MOUSE_DRAG_THRESHOLD_PX) {
      this.callbacks.onTapWorld(x, y, false);
    }
  }

  private readonly onStageWheel = (rawEv: Event): void => {
    const ev = rawEv as WheelEvent;
    ev.preventDefault();
    this.unlockAudioOnce();

    // 1. Trackpad pinch-to-zoom (browsers synthesize ctrlKey + fractional deltaY)
    if (ev.ctrlKey) {
      const clampedDy = clamp(ev.deltaY, -80, 80);
      const factor = clamp(Math.exp(-clampedDy * 0.012), 0.78, 1.28);
      this.callbacks.onZoomAtScreen(factor, ev.clientX, ev.clientY);
      return;
    }

    // 2. Two-finger laptop trackpad scroll pan (smooth pixel-mode events when mode === 'auto')
    const looksLikeTrackpadPan =
      this.trackpadMode === 'auto' &&
      ev.deltaMode === 0 &&
      (Math.abs(ev.deltaX) > 0 || (Math.abs(ev.deltaY) > 0 && Math.abs(ev.deltaY) < 42));

    if (looksLikeTrackpadPan) {
      this.callbacks.onPanScreen(-ev.deltaX, -ev.deltaY);
      return;
    }

    // 3. Discrete mouse scroll wheel OR trackpad zoom mode
    const factor =
      ev.deltaMode === 0
        ? clamp(Math.exp(-clamp(ev.deltaY, -160, 160) * 0.0025), 0.75, 1.35)
        : ev.deltaY < 0
          ? 1.14
          : 1 / 1.14;
    this.callbacks.onZoomAtScreen(factor, ev.clientX, ev.clientY);
  };

  private readonly onKeyDown = (rawEv: Event): void => {
    const ev = rawEv as KeyboardEvent;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

    if (isEditableElement(ev.target)) {
      if (ev.key === 'Escape') {
        this.callbacks.onAction('cancel');
      }
      return;
    }

    this.unlockAudioOnce();

    if (ev.code === 'Space' || ev.key === ' ') {
      ev.preventDefault();
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        this.spaceDragged = false;
      }
      return;
    }

    const action = this.mapKeyToAction(ev.key, ev.code, Boolean(ev.shiftKey));
    if (!action) return;

    if (
      action === 'pan_up' ||
      action === 'pan_down' ||
      action === 'pan_left' ||
      action === 'pan_right' ||
      action === 'zoom_in' ||
      action === 'zoom_out' ||
      action === 'orbit_left' ||
      action === 'orbit_right' ||
      action === 'reset_orbit' ||
      (action === 'reset_camera' && ev.key === 'Home')
    ) {
      ev.preventDefault();
    }

    if (action === 'toggle_layer') {
      this.triggerLayerToggle();
      return;
    }

    this.callbacks.onAction(action);
  };

  private readonly onKeyUp = (rawEv: Event): void => {
    const ev = rawEv as KeyboardEvent;
    if (ev.code === 'Space' || ev.key === ' ') {
      const didDrag = this.spaceDragged;
      this.spaceHeld = false;
      this.spaceDragged = false;
      if (!didDrag && !isEditableElement(ev.target)) {
        this.callbacks.onAction('toggle_pause');
      }
    }
  };

  private mapKeyToAction(key: string, code: string, shiftKey: boolean): InputAction | null {
    switch (key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        return 'pan_up';
      case 'ArrowDown':
      case 's':
      case 'S':
        return 'pan_down';
      case 'ArrowLeft':
      case 'a':
      case 'A':
        return shiftKey ? 'orbit_left' : 'pan_left';
      case 'ArrowRight':
      case 'd':
      case 'D':
        return shiftKey ? 'orbit_right' : 'pan_right';
      case 'q':
      case 'Q':
      case '[':
        return 'orbit_left';
      case 'e':
      case 'E':
      case ']':
        return 'orbit_right';
      case 'Backspace':
      case '\\':
        return 'reset_orbit';
      case 'v':
      case 'V':
        return 'toggle_layer';
      case '+':
      case '=':
        return 'zoom_in';
      case '-':
      case '_':
        return 'zoom_out';
      case 'Enter':
        return 'primary_act';
      case 'Escape':
        return 'cancel';
      case 'b':
      case 'B':
        return 'toggle_build';
      case 't':
      case 'T':
        return 'toggle_town';
      case 'p':
      case 'P':
        return 'toggle_pets';
      case 'c':
      case 'C':
        return 'toggle_cabin';
      case 'm':
      case 'M':
        return 'toggle_minimap';
      case 'g':
      case 'G':
      case 'h':
      case 'H':
      case '?':
        return 'toggle_guide';
      case 'o':
      case 'O':
      case ',':
        return 'toggle_settings';
      case 'n':
      case 'N':
        return 'ring_dusk';
      case 'r':
      case 'R':
      case 'Home':
      case '0':
        return 'reset_camera';
      case 'f':
      case 'F':
        return 'cycle_speed';
      case 'Pause':
        return 'toggle_pause';
      default:
        if (code === 'NumpadAdd') return 'zoom_in';
        if (code === 'NumpadSubtract') return 'zoom_out';
        return null;
    }
  }
}
