import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { useHud } from '../context.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import {
  AlertTriangle,
  CavernArchIcon,
  Check,
  Crown,
  Flame,
  MapPin,
  Music,
  Navigation,
  Sparkles,
  Sun,
  X,
} from '../icons/GameIcons.tsx';

export const DAWN_DISMISS_GRACE_MS = 450;

/**
 * Isolated Cursor Hover Chip — subscribes ONLY to `cursorChipSignal`.
 */
export function CursorChip(): JSX.Element | null {
  const { store } = useHud();
  const chip = store.cursorChipSignal.value;
  const metrics = store.viewportMetricsSignal.value;
  if (!chip || metrics.activeInput === 'touch' || metrics.pointerCoarse) return null;

  const left = Math.max(10, Math.min(metrics.inlineSize - 260, Math.round(chip.x + 16)));
  const top = Math.max(10, Math.min(metrics.blockSize - 44, Math.round(chip.y + 16)));

  return (
    <div
      class={`hh-cursor-chip is-${chip.tone}`}
      style={{ transform: `translate3d(${left}px, ${top}px, 0)` }}
      aria-hidden="true"
    >
      {chip.text}
    </div>
  );
}

/**
 * Pooled <= 12 Diegetic 3D-Projected World Callouts via GPU `translate3d()`.
 * FIXES `BUG-3`: Clamps every callout using its exact measured half-width
 * (`minX = halfW + 12`, `maxX = vpW - halfW - 12`) so long pills like
 * "Cleanse Hollow Hearth Stump" NEVER clip off the left or right screen edge!
 */
export function WorldCallouts(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const callouts = store.worldCalloutsSignal.value;
  const metrics = store.viewportMetricsSignal.value;
  const activeDrawer = store.activeDrawerSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || callouts.length === 0) return;
    const vpW = metrics.inlineSize;
    const vpH = metrics.blockSize;
    let rightLimit = vpW - 12;
    if (activeDrawer !== 'none' && typeof document !== 'undefined') {
      const drawerEl = document.querySelector<HTMLElement>('.hh-drawer');
      if (drawerEl) {
        const dr = drawerEl.getBoundingClientRect();
        // When a right-hand side drawer is open on desktop/tablet, keep callouts cleanly left of it!
        if (dr.width > 0 && dr.left > vpW * 0.4 && dr.top < vpH * 0.5) {
          rightLimit = Math.min(rightLimit, dr.left - 12);
        }
      }
    }
    const buttons = container.querySelectorAll<HTMLButtonElement>('[data-callout-x]');
    for (const btn of buttons) {
      const rawX = Number(btn.dataset.calloutX ?? '0');
      const rawY = Number(btn.dataset.calloutY ?? '0');
      const measuredW = btn.offsetWidth || btn.getBoundingClientRect().width;
      const measuredH = btn.offsetHeight || btn.getBoundingClientRect().height;
      const halfW = measuredW > 0 ? Math.ceil(measuredW * 0.5) : 96;
      const minX = halfW + 12;
      const maxX = Math.max(minX, rightLimit - halfW);
      const clampedX = Math.round(Math.max(minX, Math.min(maxX, rawX)));
      const minY = Math.max(64, (measuredH > 0 ? measuredH : 36) + 12);
      const maxY = Math.max(minY, vpH - 20);
      const clampedY = Math.round(Math.max(minY, Math.min(maxY, rawY)));
      btn.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0) translate(-50%, -100%)`;
    }
  }, [callouts, metrics.inlineSize, metrics.blockSize, activeDrawer]);

  if (showTitle || isPhoto || callouts.length === 0) return null;

  return (
    <div ref={containerRef} class="hh-world-callouts" role="region" aria-label="World Callouts">
      {callouts.slice(0, 12).map((c) => {
        // Conservative initial half-width clamp before DOM measurement refines it to exact px
        const estHalfW = Math.max(76, Math.round(c.label.length * 4.2 + 28));
        const minX = estHalfW + 12;
        const maxX = Math.max(minX, metrics.inlineSize - estHalfW - 12);
        const initialX = Math.round(Math.max(minX, Math.min(maxX, c.x)));
        const initialY = Math.round(c.y);

        return (
          <button
            key={c.id}
            type="button"
            data-callout-id={c.id}
            data-callout-x={c.x}
            data-callout-y={c.y}
            class={`hh-callout hh-callout--${c.accent} hh-interactive`}
            style={{
              transform: `translate3d(${initialX}px, ${initialY}px, 0) translate(-50%, -100%)`,
            }}
            onClick={(ev) => {
              ev.stopPropagation();
              callbacks.onUiClick();
              if (c.kind === 'portal' && c.portalId !== undefined) {
                const targetLayer = c.layer === 0 ? 1 : 0;
                if (callbacks.onToggleLayer) {
                  callbacks.onToggleLayer(targetLayer, c.portalId);
                } else {
                  callbacks.onDispatch({
                    type: 'SET_ACTIVE_LAYER',
                    layer: targetLayer,
                    portalId: c.portalId,
                  });
                }
              } else {
                callbacks.onFocusWorld(c.wx, c.wy, false);
              }
            }}
          >
            {c.kind === 'portal' ? (
              <CavernArchIcon size={14} />
            ) : c.kind === 'shrine' ? (
              <Sparkles size={14} color="#ffd166" />
            ) : c.kind === 'event' ? (
              <Music size={14} color="#ffd166" />
            ) : c.kind === 'rumor' ? (
              <MapPin size={14} color="#6be7d5" />
            ) : (
              <Flame size={14} color="#f6b756" />
            )}
            <span class="hh-callout-text">{c.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Clustered & Vertically De-Overlapped Off-Screen Threat & Boss Edge Chevrons (`BUG-4` fixed!).
 */
export function ThreatIndicators(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const indicators = store.threatIndicatorsSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  if (showTitle || isPhoto || indicators.length === 0) return null;

  return (
    <div class="hh-threat-layer" role="region" aria-label="Off-screen Threat Alerts">
      {indicators.map((ind) => {
        const deg = Math.round((ind.angleRad * 180) / Math.PI + 90);
        return (
          <button
            key={ind.id}
            type="button"
            data-threat-count={ind.count ?? 1}
            class={`hh-threat-chevron hh-threat-chevron--${ind.kind} hh-interactive`}
            style={{
              transform: `translate3d(${Math.round(ind.x)}px, ${Math.round(ind.y)}px, 0) translate(-50%, -50%)`,
            }}
            title={`Pan to ${ind.label}`}
            aria-label={`Pan to ${ind.label}`}
            onClick={(ev) => {
              ev.stopPropagation();
              callbacks.onUiClick();
              callbacks.onFocusWorld(ind.wx, ind.wy, false);
            }}
          >
            <span class="hh-threat-arrow" style={{ transform: `rotate(${deg}deg)` }}>
              <Navigation size={14} />
            </span>
            <span class="hh-threat-label">{ind.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Compact Safe-Rail Toasts dynamically anchored ABOVE `--dock-height` (FIXES `BUG-5`!).
 */
export function Toasts(): JSX.Element {
  const { store } = useHud();
  const toasts = store.toastsSignal.value;

  return (
    <div class="hh-toast-rail" aria-live="polite" aria-atomic="false" data-testid="toast-rail">
      {toasts.slice(-2).map((t) => (
        <div key={t.id} class={`hh-toast hh-toast--${t.severity}`}>
          {t.severity === 'good' ? (
            <Check size={15} color="#6be7d5" />
          ) : t.severity === 'warn' ? (
            <AlertTriangle size={15} color="#ff8577" />
          ) : (
            <Sparkles size={15} color="#f6b756" />
          )}
          <span class="hh-toast-text">{t.text}</span>
          <button
            type="button"
            class="hh-toast-close"
            aria-label="Dismiss notification"
            onClick={() => store.dismissToast(t.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Compact Optional Day-1 Onboarding Pill with crisp progress pips and 1-click Skip.
 */
export function OnboardingPill(): JSX.Element | null {
  const { content, store, callbacks } = useHud();
  const ob = store.onboardingSignal.value;
  if (!ob.active || ob.dismissed || ob.step === 'complete') return null;

  const idx = content.onboardingSteps.findIndex((s) => s.id === ob.step);
  const stepDef = idx >= 0 ? content.onboardingSteps[idx] : content.onboardingSteps[0];
  const totalSteps = Math.max(1, content.onboardingSteps.length - 1);
  const stepNum = Math.min(totalSteps, Math.max(1, idx + 1));

  return (
    <aside class="hh-onboarding-pill hh-pod hh-interactive" aria-label="Day 1 Quest">
      <div class="hh-onboarding-head">
        <span class="hh-onboarding-kicker hh-num">
          Step {stepNum}/{totalSteps}
        </span>
        <strong class="hh-onboarding-title">{stepDef.title}</strong>
        <button
          type="button"
          class="hh-onboarding-skip"
          onClick={() => {
            callbacks.onUiClick();
            callbacks.onDispatch({ type: 'SKIP_ONBOARDING' });
          }}
        >
          Skip
        </button>
      </div>
      <p class="hh-onboarding-detail">{stepDef.detail}</p>
    </aside>
  );
}

/**
 * Morning Roll-Up Dialog shown at `phase === 'dawn_summary'` with `focus-trap`,
 * automatic focus on "Begin Day N", AND `Escape` / `Enter` / `Space` dismissal (`A11Y-3` fixed!).
 */
export function DawnSummaryModal(): JSX.Element | null {
  const { content, store, callbacks } = useHud();
  const time = store.timeSignal.value;
  const summary = store.dawnSummarySignal.value;
  const openedAtRef = useRef<number>(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissBtnRef = useRef<HTMLButtonElement>(null);
  const visible = time.phase === 'dawn_summary' && summary !== null;

  useEffect(() => {
    if (visible) {
      openedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
  }, [visible, summary?.nightNumber]);

  const canDismiss = (): boolean => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return now - openedAtRef.current >= DAWN_DISMISS_GRACE_MS;
  };

  const tryDismiss = (): void => {
    if (!canDismiss()) return;
    callbacks.onUiClick();
    callbacks.onDispatch({ type: 'DISMISS_DAWN_SUMMARY' });
  };

  useFocusTrap({
    active: visible,
    containerRef: dialogRef,
    onDeactivate: () => {
      if (canDismiss()) {
        callbacks.onUiClick();
        callbacks.onDispatch({ type: 'DISMISS_DAWN_SUMMARY' });
      }
    },
    allowOutsideClick: false,
    escapeDeactivates: () => canDismiss(),
    returnFocusOnDeactivate: true,
    initialFocus: () => dismissBtnRef.current ?? false,
  });

  useEffect(() => {
    if (!visible) return;
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ') {
        if (!canDismiss()) return;
        ev.preventDefault();
        ev.stopPropagation();
        tryDismiss();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [visible]);

  if (!visible || !summary) return null;
  const moonDef = content.moonModifiers[time.moonModifier];

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      class="hh-modal-backdrop hh-interactive"
      role="dialog"
      aria-modal="true"
      aria-label="Morning Roll-Up"
      data-testid="dawn-summary-modal"
      data-focus-scope="dawn"
    >
      <div class={summary.survived ? 'hh-dawn-card hh-pod' : 'hh-dawn-card hh-pod is-recovery'}>
        <div class="hh-dawn-icon">
          {summary.bossDefeated ? (
            <Crown size={30} color="#ffd166" />
          ) : summary.survived ? (
            <Sun size={30} color="#f6b756" />
          ) : (
            <Flame size={30} color="#ff9e42" />
          )}
        </div>
        <h2 class="hh-dawn-title">
          {summary.survived
            ? `Dawn Breaks — Night ${summary.nightNumber} Clear`
            : `A Chilly Morning — Night ${summary.nightNumber}`}
        </h2>
        <p class="hh-dawn-sub">
          {summary.survived
            ? `${moonDef.label} recedes into the sea. Your lanterns held firm.`
            : 'Tinkers and neighbors mended the hearth by sunrise — your town endures!'}
        </p>

        <div class="hh-dawn-stats">
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Foes Banished</span>
            <strong class="hh-num">{summary.monstersDefeated}</strong>
          </div>
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Embers Earned</span>
            <strong class="hh-num">+{summary.embersEarned}</strong>
          </div>
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Crops Matured</span>
            <strong class="hh-num">{summary.cropsMatured}</strong>
          </div>
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Auto-Repaired</span>
            <strong class="hh-num">{summary.buildingsRepaired}</strong>
          </div>
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Reclaimed</span>
            <strong class="hh-num">{summary.reclaimedPct.toFixed(1)}%</strong>
          </div>
          <div class="hh-dawn-stat">
            <span class="hh-dawn-k">Timber / Stone</span>
            <strong class="hh-num">
              +{summary.timberBonus} / +{summary.stoneBonus}
            </strong>
          </div>
        </div>

        <button
          ref={dismissBtnRef}
          type="button"
          data-testid="dawn-dismiss-btn"
          class="hh-btn hh-btn--primary hh-btn--lg"
          onClick={tryDismiss}
        >
          Begin Day {summary.nightNumber + 1}
        </button>
      </div>
    </div>
  );
}
