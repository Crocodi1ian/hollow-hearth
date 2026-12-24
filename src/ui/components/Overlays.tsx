import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useHud } from '../context.ts';
import {
  AlertTriangle,
  CavernArchIcon,
  Check,
  Crown,
  Flame,
  Navigation,
  Sparkles,
  Sun,
  X,
} from '../icons/GameIcons.tsx';

export const DAWN_DISMISS_GRACE_MS = 450;

/**
 * Isolated Cursor Hover Chip — subscribes ONLY to `cursorChipSignal` so pointer hover
 * NEVER re-renders TopBar, DockBar, ResourceBar, or Drawers!
 */
export function CursorChip(): JSX.Element | null {
  const { store } = useHud();
  const chip = store.cursorChipSignal.value;
  const vp = store.viewportSignal.value;
  if (!chip || vp.isTouchActive || vp.isCoarsePointer) return null;

  const left = Math.max(10, Math.min(vp.cssWidth - 240, Math.round(chip.x + 16)));
  const top = Math.max(10, Math.min(vp.cssHeight - 44, Math.round(chip.y + 16)));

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
 */
export function WorldCallouts(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const callouts = store.worldCalloutsSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  if (showTitle || isPhoto || callouts.length === 0) return null;

  return (
    <div class="hh-world-callouts" aria-label="World Callouts">
      {callouts.slice(0, 12).map((c) => (
        <button
          key={c.id}
          type="button"
          class={`hh-callout hh-callout--${c.accent} hh-interactive`}
          style={{ transform: `translate3d(${Math.round(c.x)}px, ${Math.round(c.y)}px, 0) translate(-50%, -100%)` }}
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
          ) : (
            <Flame size={14} color="#f6b756" />
          )}
          <span class="hh-callout-text">{c.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Off-Screen Threat & Boss Edge Chevrons dynamically clamped to live HUD safe margins
 * (zero collision with TopBar, Minimap, or DockBar!).
 */
export function ThreatIndicators(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const indicators = store.threatIndicatorsSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  if (showTitle || isPhoto || indicators.length === 0) return null;

  return (
    <div class="hh-threat-layer" aria-label="Off-screen Threat Alerts">
      {indicators.map((ind) => {
        const deg = Math.round((ind.angleRad * 180) / Math.PI + 90);
        return (
          <button
            key={ind.id}
            type="button"
            class={`hh-threat-chevron hh-threat-chevron--${ind.kind} hh-interactive`}
            style={{ transform: `translate3d(${Math.round(ind.x)}px, ${Math.round(ind.y)}px, 0) translate(-50%, -50%)` }}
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
 * Compact Bottom-Left Safe-Rail Toasts (max 2 simultaneous chips — never covers center Cabin!).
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
            <X size={13} />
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
 * Morning Roll-Up Dialog shown at `phase === 'dawn_summary'` with 450ms dismiss grace.
 */
export function DawnSummaryModal(): JSX.Element | null {
  const { content, store, callbacks } = useHud();
  const time = store.timeSignal.value;
  const summary = store.dawnSummarySignal.value;
  const openedAtRef = useRef<number>(0);
  const visible = time.phase === 'dawn_summary' && summary !== null;

  useEffect(() => {
    if (visible) {
      openedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
  }, [visible, summary?.nightNumber]);

  const tryDismiss = (): void => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - openedAtRef.current < DAWN_DISMISS_GRACE_MS) return;
    callbacks.onUiClick();
    callbacks.onDispatch({ type: 'DISMISS_DAWN_SUMMARY' });
  };

  useEffect(() => {
    if (!visible) return;
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        tryDismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible]);

  if (!visible || !summary) return null;
  const moonDef = content.moonModifiers[time.moonModifier];

  return (
    <div
      class="hh-modal-backdrop hh-interactive"
      role="dialog"
      aria-modal="true"
      aria-label="Morning Roll-Up"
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

        <button type="button" class="hh-btn hh-btn--primary hh-btn--lg" onClick={tryDismiss}>
          Begin Day {summary.nightNumber + 1}
        </button>
      </div>
    </div>
  );
}
