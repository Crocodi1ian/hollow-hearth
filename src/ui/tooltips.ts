import { Inventory, ResourceCost, Resources } from '../game/types.ts';

export interface TooltipCostToken {
  readonly label: string;
  readonly missing: boolean;
}

export interface RichTooltipData {
  readonly title: string;
  readonly badge?: string;
  readonly badgeTone?: 'gold' | 'mint' | 'warn';
  readonly description: string;
  readonly stats?: readonly string[];
  readonly costs?: readonly TooltipCostToken[];
  readonly footer?: string;
}

export interface CursorChipData {
  readonly main: string;
  readonly sub?: string;
  readonly blocked?: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function buildCostTokens(
  cost: ResourceCost,
  resources: Resources,
  inventory: Inventory,
): TooltipCostToken[] {
  const tokens: TooltipCostToken[] = [];
  if (cost.wood) {
    tokens.push({ label: `${cost.wood}🪵`, missing: resources.wood < cost.wood });
  }
  if (cost.stone) {
    tokens.push({ label: `${cost.stone}🪨`, missing: resources.stone < cost.stone });
  }
  if (cost.embers) {
    tokens.push({ label: `${cost.embers}✨`, missing: resources.embers < cost.embers });
  }
  if (cost.pumpkins) {
    tokens.push({ label: `${cost.pumpkins}🎃`, missing: inventory.pumpkins < cost.pumpkins });
  }
  if (cost.ghostberries) {
    tokens.push({
      label: `${cost.ghostberries}🫐`,
      missing: inventory.ghostberries < cost.ghostberries,
    });
  }
  if (cost.moonblooms) {
    tokens.push({
      label: `${cost.moonblooms}🌙`,
      missing: inventory.moonblooms < cost.moonblooms,
    });
  }
  return tokens;
}

export function renderCostNodes(
  container: HTMLElement,
  tokens: readonly TooltipCostToken[],
): void {
  container.replaceChildren(
    ...tokens.map((t) =>
      el('span', t.missing ? 'hh-cost-tok is-missing' : 'hh-cost-tok', t.label),
    ),
  );
}

export class TooltipController {
  private readonly tooltipEl: HTMLDivElement;
  private readonly cursorChipEl: HTMLDivElement;
  private readonly cursorMain: HTMLDivElement;
  private readonly cursorSub: HTMLDivElement;
  private readonly pantryPopoverEl: HTMLDivElement;
  private readonly pantryPumpkinVal: HTMLSpanElement;
  private readonly pantryBerryVal: HTMLSpanElement;
  private readonly pantryTurnipVal: HTMLSpanElement;
  private readonly pantryMoonVal: HTMLSpanElement;

  private activeAnchor: HTMLElement | null = null;
  private pantryOpen = false;
  private pantryPinned = false;
  private pantryAnchor: HTMLElement | null = null;
  private lastCursorKey = '';

  constructor(host: HTMLElement) {
    // 1. Rich Hover Tooltip
    this.tooltipEl = el('div', 'hh-tooltip is-hidden');
    this.tooltipEl.setAttribute('role', 'tooltip');

    // 2. Floating World Cursor Action Chip
    this.cursorChipEl = el('div', 'hh-cursor-chip is-hidden');
    this.cursorMain = el('div', 'hh-cursor-chip-main', '');
    this.cursorSub = el('div', 'hh-cursor-chip-sub is-hidden', '');
    this.cursorChipEl.append(this.cursorMain, this.cursorSub);

    // 3. Pantry Popover (shows all 4 crops on hover/click)
    this.pantryPopoverEl = el('div', 'hh-pantry-popover is-hidden');
    this.pantryPopoverEl.append(el('div', 'hh-pantry-pop-title', '🌾 Homestead Pantry'));
    const grid = el('div', 'hh-pantry-pop-grid');

    const makeItem = (iconName: string): [HTMLDivElement, HTMLSpanElement] => {
      const box = el('div', 'hh-pantry-pop-item');
      const label = el('span', undefined, iconName);
      const val = el('span', undefined, '0');
      box.append(label, val);
      return [box, val];
    };

    const [pBox, pVal] = makeItem('🎃 Pumpkins');
    const [bBox, bVal] = makeItem('🫐 Berries');
    const [tBox, tVal] = makeItem('🦴 Turnips');
    const [mBox, mVal] = makeItem('🌙 Moons');
    this.pantryPumpkinVal = pVal;
    this.pantryBerryVal = bVal;
    this.pantryTurnipVal = tVal;
    this.pantryMoonVal = mVal;
    grid.append(pBox, bBox, tBox, mBox);

    this.pantryPopoverEl.append(
      grid,
      el('div', 'hh-pantry-pop-hint', 'Brew cozy buffs in Cabin Kitchen (C).'),
    );

    host.append(this.tooltipEl, this.cursorChipEl, this.pantryPopoverEl);
  }

  public showTooltip(
    anchor: HTMLElement,
    data: RichTooltipData,
    preferredSide: 'above' | 'below' | 'left' | 'right' = 'above',
  ): void {
    this.activeAnchor = anchor;
    const head = el('div', 'hh-tooltip-head');
    head.append(el('span', 'hh-tooltip-title', data.title));
    if (data.badge) {
      const toneClass =
        data.badgeTone === 'mint'
          ? 'hh-tooltip-badge hh-tooltip-badge--mint'
          : data.badgeTone === 'warn'
            ? 'hh-tooltip-badge hh-tooltip-badge--warn'
            : 'hh-tooltip-badge';
      head.append(el('span', toneClass, data.badge));
    }

    const children: HTMLElement[] = [head, el('div', 'hh-tooltip-desc', data.description)];

    if (data.stats && data.stats.length > 0) {
      const statsWrap = el('div', 'hh-tooltip-stats');
      for (const s of data.stats) {
        statsWrap.append(el('span', 'hh-tooltip-stat', s));
      }
      children.push(statsWrap);
    }

    if (data.costs && data.costs.length > 0) {
      const costRow = el('div', 'hh-tooltip-cost-row');
      costRow.append(el('span', undefined, 'Cost:'));
      for (const c of data.costs) {
        costRow.append(
          el('span', c.missing ? 'hh-cost-tok is-missing' : 'hh-cost-tok', c.label),
        );
      }
      children.push(costRow);
    }

    if (data.footer) {
      children.push(el('div', 'hh-tooltip-footer', data.footer));
    }

    this.tooltipEl.replaceChildren(...children);
    this.tooltipEl.classList.remove('is-hidden');
    this.positionFloating(this.tooltipEl, anchor.getBoundingClientRect(), preferredSide);
  }

  public hideTooltip(anchor?: HTMLElement): void {
    if (anchor && this.activeAnchor !== anchor) return;
    this.activeAnchor = null;
    this.tooltipEl.classList.add('is-hidden');
  }

  public updateCursorChip(
    clientX: number,
    clientY: number,
    data: CursorChipData | null,
  ): void {
    if (!data) {
      if (this.lastCursorKey !== '') {
        this.lastCursorKey = '';
        this.cursorChipEl.classList.add('is-hidden');
      }
      return;
    }

    const key = `${data.main}|${data.sub ?? ''}|${data.blocked ? 1 : 0}`;
    if (key !== this.lastCursorKey) {
      this.lastCursorKey = key;
      this.cursorMain.textContent = data.main;
      if (data.sub) {
        this.cursorSub.textContent = data.sub;
        this.cursorSub.classList.remove('is-hidden');
      } else {
        this.cursorSub.classList.add('is-hidden');
      }
      this.cursorChipEl.classList.toggle('is-blocked', Boolean(data.blocked));
      this.cursorChipEl.classList.remove('is-hidden');
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = this.cursorChipEl.getBoundingClientRect();
    let left = clientX + 16;
    let top = clientY + 18;
    if (left + rect.width > vw - 10) {
      left = Math.max(10, clientX - rect.width - 14);
    }
    if (top + rect.height > vh - 86) {
      top = Math.max(10, clientY - rect.height - 14);
    }
    this.cursorChipEl.style.left = `${Math.round(left)}px`;
    this.cursorChipEl.style.top = `${Math.round(top)}px`;
  }

  public showPantry(anchor: HTMLElement, inv: Inventory, pinned: boolean): void {
    this.pantryAnchor = anchor;
    this.pantryOpen = true;
    if (pinned) this.pantryPinned = true;
    this.syncPantry(inv);
    this.pantryPopoverEl.classList.remove('is-hidden');
    this.positionFloating(this.pantryPopoverEl, anchor.getBoundingClientRect(), 'below');
  }

  public togglePantry(anchor: HTMLElement, inv: Inventory): void {
    if (this.pantryOpen && this.pantryPinned) {
      this.hidePantry(true);
    } else {
      this.showPantry(anchor, inv, true);
    }
  }

  public hidePantry(force = false): void {
    if (!force && this.pantryPinned) return;
    this.pantryOpen = false;
    this.pantryPinned = false;
    this.pantryAnchor = null;
    this.pantryPopoverEl.classList.add('is-hidden');
  }

  public isPantryOpen(): boolean {
    return this.pantryOpen;
  }

  public containsPantryTarget(target: Node | null): boolean {
    if (!target) return false;
    return (
      this.pantryPopoverEl.contains(target) ||
      Boolean(this.pantryAnchor && this.pantryAnchor.contains(target))
    );
  }

  public syncPantry(inv: Inventory): void {
    if (!this.pantryOpen) return;
    this.pantryPumpkinVal.textContent = String(inv.pumpkins);
    this.pantryBerryVal.textContent = String(inv.ghostberries);
    this.pantryTurnipVal.textContent = String(inv.boneturnips);
    this.pantryMoonVal.textContent = String(inv.moonblooms);
  }

  public dispose(): void {
    this.tooltipEl.remove();
    this.cursorChipEl.remove();
    this.pantryPopoverEl.remove();
  }

  private positionFloating(
    box: HTMLElement,
    anchorRect: DOMRect,
    side: 'above' | 'below' | 'left' | 'right',
  ): void {
    const margin = 10;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const boxRect = box.getBoundingClientRect();

    let left = anchorRect.left + anchorRect.width * 0.5 - boxRect.width * 0.5;
    let top = anchorRect.top - boxRect.height - gap;

    if (side === 'below') {
      top = anchorRect.bottom + gap;
      if (top + boxRect.height > vh - margin) {
        top = anchorRect.top - boxRect.height - gap;
      }
    } else if (side === 'above') {
      if (top < margin) {
        top = anchorRect.bottom + gap;
      }
    } else if (side === 'right') {
      left = anchorRect.right + gap;
      top = anchorRect.top;
    } else if (side === 'left') {
      left = anchorRect.left - boxRect.width - gap;
      top = anchorRect.top;
    }

    left = Math.max(margin, Math.min(vw - boxRect.width - margin, left));
    top = Math.max(margin, Math.min(vh - boxRect.height - margin, top));
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }
}
