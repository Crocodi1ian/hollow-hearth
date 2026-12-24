export type FocusDirection = 'up' | 'down' | 'left' | 'right' | 'confirm';

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export interface SpatialFocusOptions {
  readonly scope: HTMLElement;
  readonly direction: FocusDirection;
  readonly photoExitButton?: HTMLElement | null;
  readonly isPhotoMode?: boolean;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('.is-hidden, [hidden]')) return false;
  const rect = el.getBoundingClientRect();
  // In happy-dom / unit tests where layout rects default to 0, fall back to attribute/style check
  if (rect.width === 0 && rect.height === 0) {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return el.dataset.focusTestRect !== 'empty';
  }
  return rect.width > 0 && rect.height > 0;
}

function getElementCenter(el: HTMLElement): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) {
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
  }
  const cx = Number(el.dataset.fx ?? '0');
  const cy = Number(el.dataset.fy ?? '0');
  return { x: Number.isFinite(cx) ? cx : 0, y: Number.isFinite(cy) ? cy : 0 };
}

/**
 * Resolves the highest-priority modal/drawer/HUD focus scope so 4K OLED TV Gamepad D-pad
 * navigation stays cleanly trapped inside active modals, Dawn Summary, or Side Drawers.
 */
export function resolveActiveFocusScope(shellEl: HTMLElement): HTMLElement {
  const selectors = [
    '[data-focus-scope="new-island"]',
    '[data-focus-scope="title"]',
    '[data-focus-scope="dawn"]',
    '[data-focus-scope="popover"]',
    '[data-focus-scope="drawer"]',
    '[data-focus-scope="hud"]',
  ];
  for (const sel of selectors) {
    const found = shellEl.querySelector<HTMLElement>(sel);
    if (found && !found.classList.contains('is-hidden') && !found.hidden) {
      return found;
    }
  }
  return shellEl;
}

/**
 * 4K OLED TV Gamepad D-pad spatial focus navigation.
 * Uses directional cone scoring (primary axis + weighted perpendicular penalty) with
 * graceful sequential wrap fallback when no spatial target lies strictly along the vector.
 */
export function navigateSpatialFocus(options: SpatialFocusOptions): HTMLElement | null {
  const { scope, direction, photoExitButton, isPhotoMode } = options;

  if (isPhotoMode && photoExitButton) {
    if (direction === 'confirm' && document.activeElement === photoExitButton) {
      photoExitButton.click();
    } else {
      photoExitButton.focus();
    }
    return photoExitButton;
  }

  const candidates = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isElementVisible,
  );
  if (candidates.length === 0) return null;

  const active = document.activeElement as HTMLElement | null;
  const activeIdx = active ? candidates.indexOf(active) : -1;

  if (direction === 'confirm') {
    if (activeIdx >= 0 && active) {
      active.click();
      return active;
    }
    candidates[0].focus();
    return candidates[0];
  }

  if (activeIdx < 0 || !active) {
    candidates[0].focus();
    return candidates[0];
  }

  const origin = getElementCenter(active);
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (el === active) continue;
    const pt = getElementCenter(el);
    const dx = pt.x - origin.x;
    const dy = pt.y - origin.y;

    let primary = 0;
    let ortho = 0;
    switch (direction) {
      case 'up':
        primary = -dy;
        ortho = Math.abs(dx);
        break;
      case 'down':
        primary = dy;
        ortho = Math.abs(dx);
        break;
      case 'left':
        primary = -dx;
        ortho = Math.abs(dy);
        break;
      case 'right':
        primary = dx;
        ortho = Math.abs(dy);
        break;
    }

    if (primary <= 2) continue;
    const score = primary + ortho * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (!best) {
    const step = direction === 'right' || direction === 'down' ? 1 : -1;
    const nextIdx = (activeIdx + step + candidates.length) % candidates.length;
    best = candidates[nextIdx];
  }

  best.focus();
  return best;
}
