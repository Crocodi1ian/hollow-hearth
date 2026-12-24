import type { ContentRegistries } from '../content/registry.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';

export class OnboardingGuideView {
  readonly element: HTMLDivElement;
  private readonly starEl: HTMLSpanElement;
  private readonly titleEl: HTMLDivElement;
  private readonly detailEl: HTMLDivElement;
  private readonly pipsEl: HTMLDivElement;
  private readonly content: ContentRegistries;
  private lastKey = '';

  constructor(content: ContentRegistries, callbacks: HudActionCallbacks) {
    this.content = content;

    this.element = document.createElement('div');
    this.element.className = 'hh-quest-pill hh-pod is-hidden';
    this.element.setAttribute('role', 'region');
    this.element.setAttribute('aria-label', 'Day 1 Guided Prep');

    this.starEl = document.createElement('span');
    this.starEl.className = 'hh-quest-star';
    this.starEl.textContent = '✦';

    const body = document.createElement('div');
    body.className = 'hh-quest-body';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'hh-quest-title';

    this.detailEl = document.createElement('div');
    this.detailEl.className = 'hh-quest-detail';

    this.pipsEl = document.createElement('div');
    this.pipsEl.className = 'hh-quest-pips';

    body.append(this.titleEl, this.detailEl, this.pipsEl);

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'hh-quest-skip';
    skipBtn.textContent = 'Skip';
    skipBtn.title = 'Skip Day-1 Guide';
    skipBtn.addEventListener('click', () => {
      callbacks.onUiClick();
      callbacks.onDispatch({ type: 'SKIP_ONBOARDING' });
    });

    this.element.append(this.starEl, body, skipBtn);
  }

  sync(vm: UiViewModel): void {
    const ob = vm.onboarding;
    const visible =
      ob.active && !ob.dismissed && ob.step !== 'complete' && vm.phase !== 'dawn_summary';
    this.element.classList.toggle('is-hidden', !visible);
    if (!visible) return;

    const flags = ob.flags;
    const completedList = [
      flags.harvested,
      flags.pettedBramble,
      flags.placedBeacon,
      flags.builtDefense,
      flags.survivedNight,
      flags.rescuedVillager,
    ];
    const doneCount = completedList.filter(Boolean).length;
    const key = `${ob.step}:${doneCount}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const stepDef =
      this.content.onboardingSteps.find((s) => s.id === ob.step) ??
      this.content.onboardingSteps[0];

    this.starEl.textContent = `${Math.min(6, doneCount + 1)}`;
    this.titleEl.textContent = stepDef.title;
    this.detailEl.textContent = stepDef.detail;

    this.pipsEl.replaceChildren();
    for (let i = 0; i < completedList.length; i++) {
      const pip = document.createElement('span');
      pip.className = completedList[i] ? 'hh-quest-pip is-done' : 'hh-quest-pip';
      this.pipsEl.appendChild(pip);
    }
  }
}
