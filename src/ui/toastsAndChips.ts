import type { ContentRegistries } from '../content/registry.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { DawnSummary, UiViewModel } from '../sim/state.ts';

export const DAWN_DISMISS_GRACE_MS = 450;

export interface TooltipSpec {
  readonly title: string;
  readonly badge?: string;
  readonly badgeTone?: 'gold' | 'mint' | 'warn';
  readonly description: string;
  readonly stats?: readonly string[];
  readonly costs?: readonly { icon: string; amount: number; enough: boolean }[];
  readonly footer?: string;
}

export class ToastsAndChipsView {
  private readonly toastLayer: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;
  private readonly cursorChipEl: HTMLDivElement;
  private readonly cursorMainEl: HTMLSpanElement;
  private readonly dawnOverlayEl: HTMLDivElement;

  private readonly content: ContentRegistries;
  private readonly callbacks: HudActionCallbacks;
  private readonly activeTimers = new Set<number>();

  private dawnOpenedAtMs = 0;
  private dawnVisible = false;
  private lastDawnKey = '';
  private isTouchInput = false;

  private readonly onWindowKeyDown = (ev: KeyboardEvent): void => {
    if (!this.dawnVisible) return;
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.tryDismissDawn();
    }
  };

  constructor(
    hudLayer: HTMLElement,
    content: ContentRegistries,
    callbacks: HudActionCallbacks,
  ) {
    this.content = content;
    this.callbacks = callbacks;

    this.toastLayer = document.createElement('div');
    this.toastLayer.className = 'hh-toast-layer';
    this.toastLayer.setAttribute('aria-live', 'polite');
    this.toastLayer.setAttribute('aria-atomic', 'false');

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'hh-tooltip is-hidden';
    this.tooltipEl.setAttribute('role', 'tooltip');

    this.cursorChipEl = document.createElement('div');
    this.cursorChipEl.className = 'hh-cursor-chip is-hidden';
    this.cursorMainEl = document.createElement('span');
    this.cursorMainEl.className = 'hh-cursor-chip-main';
    this.cursorChipEl.appendChild(this.cursorMainEl);

    this.dawnOverlayEl = document.createElement('div');
    this.dawnOverlayEl.className = 'hh-dawn-overlay hh-interactive is-hidden';
    this.dawnOverlayEl.setAttribute('role', 'dialog');
    this.dawnOverlayEl.setAttribute('aria-modal', 'true');
    this.dawnOverlayEl.setAttribute('aria-label', 'Morning Roll-Up');

    hudLayer.appendChild(this.toastLayer);
    hudLayer.appendChild(this.tooltipEl);
    hudLayer.appendChild(this.cursorChipEl);
    hudLayer.appendChild(this.dawnOverlayEl);

    window.addEventListener('keydown', this.onWindowKeyDown);
  }

  setTouchInput(isTouch: boolean): void {
    this.isTouchInput = isTouch;
    if (isTouch) {
      this.hideTooltip();
      this.cursorChipEl.classList.add('is-hidden');
    }
  }

  showToast(text: string, severity: 'info' | 'good' | 'warn'): void {
    while (this.toastLayer.childElementCount >= 3) {
      this.toastLayer.firstElementChild?.remove();
    }
    const toast = document.createElement('div');
    toast.className = `hh-toast hh-toast--${severity}`;
    toast.textContent = text;
    this.toastLayer.appendChild(toast);

    const leaveTimer = window.setTimeout(() => {
      this.activeTimers.delete(leaveTimer);
      toast.classList.add('is-leaving');
      const removeTimer = window.setTimeout(() => {
        this.activeTimers.delete(removeTimer);
        toast.remove();
      }, 260);
      this.activeTimers.add(removeTimer);
    }, 3000);
    this.activeTimers.add(leaveTimer);
  }

  showTooltip(spec: TooltipSpec, anchorRect: DOMRect): void {
    if (this.isTouchInput) return;

    this.tooltipEl.replaceChildren();

    const head = document.createElement('div');
    head.className = 'hh-tooltip-head';
    const title = document.createElement('span');
    title.className = 'hh-tooltip-title';
    title.textContent = spec.title;
    head.appendChild(title);

    if (spec.badge) {
      const badge = document.createElement('span');
      const tone = spec.badgeTone ?? 'gold';
      badge.className = `hh-tooltip-badge hh-tooltip-badge--${tone}`;
      badge.textContent = spec.badge;
      head.appendChild(badge);
    }
    this.tooltipEl.appendChild(head);

    const desc = document.createElement('div');
    desc.className = 'hh-tooltip-desc';
    desc.textContent = spec.description;
    this.tooltipEl.appendChild(desc);

    if (spec.stats && spec.stats.length > 0) {
      const statsWrap = document.createElement('div');
      statsWrap.className = 'hh-tooltip-stats';
      for (const s of spec.stats) {
        const pill = document.createElement('span');
        pill.className = 'hh-tooltip-stat';
        pill.textContent = s;
        statsWrap.appendChild(pill);
      }
      this.tooltipEl.appendChild(statsWrap);
    }

    if (spec.costs && spec.costs.length > 0) {
      const costRow = document.createElement('div');
      costRow.className = 'hh-tooltip-cost-row';
      for (const c of spec.costs) {
        const chip = document.createElement('span');
        chip.className = c.enough ? 'hh-cost-ok' : 'hh-cost-missing';
        chip.textContent = `${c.icon} ${c.amount}`;
        costRow.appendChild(chip);
      }
      this.tooltipEl.appendChild(costRow);
    }

    if (spec.footer) {
      const foot = document.createElement('div');
      foot.className = 'hh-tooltip-footer';
      foot.textContent = spec.footer;
      this.tooltipEl.appendChild(foot);
    }

    this.tooltipEl.classList.remove('is-hidden');
    const tipRect = this.tooltipEl.getBoundingClientRect();
    const pad = 10;
    let left = anchorRect.left + anchorRect.width * 0.5 - tipRect.width * 0.5;
    left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, left));
    let top = anchorRect.top - tipRect.height - 10;
    if (top < pad) {
      top = Math.min(window.innerHeight - tipRect.height - pad, anchorRect.bottom + 10);
    }
    this.tooltipEl.style.left = `${Math.round(left)}px`;
    this.tooltipEl.style.top = `${Math.round(top)}px`;
  }

  hideTooltip(): void {
    this.tooltipEl.classList.add('is-hidden');
  }

  updateCursorChip(text: string | null, x: number, y: number): void {
    if (!text || this.isTouchInput) {
      this.cursorChipEl.classList.add('is-hidden');
      return;
    }
    const isBlocked = text.startsWith('✖') || text.startsWith('⚠') || text.includes('Fog');
    this.cursorChipEl.classList.toggle('is-blocked', isBlocked);
    this.cursorMainEl.textContent = text;
    this.cursorChipEl.classList.remove('is-hidden');

    const chipRect = this.cursorChipEl.getBoundingClientRect();
    const pad = 10;
    let left = x + 16;
    let top = y + 16;
    if (left + chipRect.width + pad > window.innerWidth) {
      left = x - chipRect.width - 14;
    }
    if (top + chipRect.height + pad > window.innerHeight) {
      top = y - chipRect.height - 14;
    }
    this.cursorChipEl.style.left = `${Math.max(pad, Math.round(left))}px`;
    this.cursorChipEl.style.top = `${Math.max(pad, Math.round(top))}px`;
  }

  syncDawnSummary(vm: UiViewModel): void {
    const shouldShow = vm.phase === 'dawn_summary' && vm.lastDawnSummary !== null;
    if (!shouldShow) {
      if (this.dawnVisible) {
        this.dawnVisible = false;
        this.lastDawnKey = '';
        this.dawnOverlayEl.classList.add('is-hidden');
      }
      return;
    }

    const summary = vm.lastDawnSummary!;
    const key = `${summary.nightNumber}:${summary.survived}:${summary.monstersDefeated}:${summary.reclaimedPct.toFixed(1)}`;
    if (!this.dawnVisible) {
      this.dawnVisible = true;
      this.dawnOpenedAtMs = performance.now();
      this.dawnOverlayEl.classList.remove('is-hidden');
    }
    if (key === this.lastDawnKey) return;
    this.lastDawnKey = key;

    this.renderDawnCard(summary, vm);
  }

  private renderDawnCard(summary: DawnSummary, vm: UiViewModel): void {
    this.dawnOverlayEl.replaceChildren();
    const card = document.createElement('div');
    card.className = summary.survived ? 'hh-dawn-card' : 'hh-dawn-card is-recovery';

    const head = document.createElement('div');
    head.className = 'hh-dawn-head';

    const icon = document.createElement('div');
    icon.className = 'hh-dawn-icon';
    icon.textContent = summary.bossDefeated ? '👑' : summary.survived ? '🌅' : '🕯️';

    const title = document.createElement('h2');
    title.className = 'hh-dawn-title';
    title.textContent = summary.survived
      ? `Dawn Breaks — Night ${summary.nightNumber} Clear`
      : `A Chilly Morning — Night ${summary.nightNumber}`;

    const moonDef = this.content.moonModifiers[vm.moonModifier];
    const sub = document.createElement('p');
    sub.className = 'hh-dawn-sub';
    sub.textContent = summary.survived
      ? `The Sea-Fog ebbs back to the ocean after ${moonDef.icon} ${moonDef.label}.`
      : 'Your hearth dimmed, yet no villager or layout was lost. Re-stoke and mend at your pace.';

    head.append(icon, title, sub);
    card.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'hh-dawn-grid';
    const timberIcon = this.content.resources.get('timber').icon;
    const stoneIcon = this.content.resources.get('stone').icon;
    const emberIcon = this.content.resources.get('embers').icon;

    const stats: Array<{ label: string; value: string }> = [
      { label: 'Fog-Beasts Banished', value: `${summary.monstersDefeated}` },
      { label: 'Embers Gathered', value: `${emberIcon} +${summary.embersEarned}` },
      {
        label: 'Morning Supplies',
        value: `${timberIcon} +${summary.timberBonus} · ${stoneIcon} +${summary.stoneBonus}`,
      },
      { label: 'Crops Ripened', value: `🎃 ${summary.cropsMatured}` },
      { label: 'Auto-Repaired', value: `🔧 ${summary.buildingsRepaired}` },
      { label: 'Island Reclaimed', value: `✨ ${Math.round(summary.reclaimedPct)}%` },
    ];

    for (const st of stats) {
      const cell = document.createElement('div');
      cell.className = 'hh-dawn-stat';
      const lbl = document.createElement('span');
      lbl.className = 'hh-dawn-stat-label';
      lbl.textContent = st.label;
      const val = document.createElement('span');
      val.className = 'hh-dawn-stat-val';
      val.textContent = st.value;
      cell.append(lbl, val);
      grid.appendChild(cell);
    }
    card.appendChild(grid);

    const note = document.createElement('p');
    note.className = 'hh-dawn-note';
    const cozSign = summary.cozinessDelta >= 0 ? '+' : '';
    note.textContent = summary.bossDefeated
      ? `Brine Leviathan Herald banished! Town Coziness ${cozSign}${summary.cozinessDelta}.`
      : `Town Coziness ${cozSign}${summary.cozinessDelta} · Press Enter, Space, or tap below to start Day ${vm.day + 1}.`;
    card.appendChild(note);

    const cta = document.createElement('button');
    cta.type = 'button';
    cta.className = 'hh-btn hh-btn--primary hh-dawn-cta';
    cta.textContent = `🌅 Begin Day ${vm.day + 1}`;
    cta.addEventListener('click', () => {
      this.tryDismissDawn();
    });
    card.appendChild(cta);

    this.dawnOverlayEl.appendChild(card);
  }

  private tryDismissDawn(): void {
    if (!this.dawnVisible) return;
    if (performance.now() - this.dawnOpenedAtMs < DAWN_DISMISS_GRACE_MS) {
      return;
    }
    this.callbacks.onUiClick();
    this.callbacks.onDispatch({ type: 'DISMISS_DAWN_SUMMARY' });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onWindowKeyDown);
    for (const id of this.activeTimers) {
      window.clearTimeout(id);
    }
    this.activeTimers.clear();
  }
}
