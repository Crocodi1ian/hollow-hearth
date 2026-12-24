import type { ContentRegistries } from '../content/registry.ts';
import type { EntityId } from '../core/types.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiViewModel } from '../sim/state.ts';
import { formatStarsBar, getPetStars } from './store.ts';

export class PetPanelView {
  readonly element: HTMLDivElement;
  private readonly content: ContentRegistries;
  private readonly callbacks: HudActionCallbacks;
  private followingPetId: EntityId | null = null;
  private lastKey = '';

  constructor(content: ContentRegistries, callbacks: HudActionCallbacks) {
    this.content = content;
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'hh-pet-panel';
  }

  sync(vm: UiViewModel): void {
    const key = `${vm.revision}|${this.followingPetId ?? 0}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.element.replaceChildren();

    // Pet Nook care capacity header (computed dynamically from buildings + content!)
    const nookDef = this.content.buildings.get('pet_nook');
    let petCareSlots = 0;
    let nookCount = 0;
    for (const b of vm.buildings) {
      if (b.ruined) continue;
      if (b.defId === 'pet_nook') {
        nookCount++;
        petCareSlots += b.level > 1 ? nookDef.petCareCap * 2 : nookDef.petCareCap;
      }
    }

    const adoptedCount = vm.pets.filter((p) => p.adopted).length;

    const statusCard = document.createElement('div');
    statusCard.className = 'hh-nook-banner';
    const title = document.createElement('div');
    title.className = 'hh-nook-title';
    title.textContent = `${nookDef.icon} Companions: ${adoptedCount} / ${this.content.pets.size} · ${nookDef.shortLabel}s: ${nookCount}`;
    const desc = document.createElement('div');
    desc.className = 'hh-nook-sub';
    desc.textContent =
      petCareSlots > 0
        ? `Villagers automatically pet & feed up to ${petCareSlots} companions daily (zero chore fatigue!).`
        : `Build a ${nookDef.label} in Homes to automatically cherish up to ${nookDef.petCareCap} pets daily.`;
    statusCard.append(title, desc);
    this.element.appendChild(statusCard);

    // Companion Cards for all 6 pets from content.pets.all()
    const list = document.createElement('div');
    list.className = 'hh-card-list';

    for (const pDef of this.content.pets.all()) {
      const entity = vm.pets.find((p) => p.petId === pDef.id);
      const adopted = entity?.adopted ?? false;
      const stars = entity ? getPetStars(entity.affection) : 1;
      const treatDef = this.content.resources.get(pDef.favoriteTreat);
      const treatHave = Math.floor(vm.wallet[pDef.favoriteTreat] ?? 0);
      const biomeDef = this.content.biomes.get(pDef.unlockBiome);

      const card = document.createElement('div');
      card.className = adopted ? 'hh-pet-card is-adopted' : 'hh-pet-card is-wild';

      const head = document.createElement('div');
      head.className = 'hh-pet-head';

      const badge = document.createElement('div');
      badge.className = 'hh-avatar';
      badge.style.background = pDef.coatColor;
      badge.style.borderColor = pDef.accentColor;
      badge.textContent = pDef.icon;

      const meta = document.createElement('div');
      meta.className = 'hh-pet-meta';
      const nameRow = document.createElement('div');
      nameRow.className = 'hh-pet-name';
      nameRow.textContent = `${pDef.name} — ${pDef.species}`;

      const subRow = document.createElement('div');
      subRow.className = 'hh-pet-sub';
      if (adopted && entity) {
        subRow.textContent = `${formatStarsBar(stars)} (${Math.round(entity.affection)}/500) · ${entity.behaviorState}`;
      } else {
        const unlockSource = pDef.unlockShrineId
          ? this.content.shrines.get(pDef.unlockShrineId).label
          : biomeDef.label;
        subRow.textContent = `Wild in ${biomeDef.label} · ${unlockSource}`;
      }
      meta.append(nameRow, subRow);

      const stateTag = document.createElement('span');
      stateTag.className = adopted ? 'hh-tag hh-tag--mint' : 'hh-tag';
      stateTag.textContent = adopted ? 'Adopted' : 'Wild';

      head.append(badge, meta, stateTag);
      card.appendChild(head);

      const perk = document.createElement('div');
      perk.className = 'hh-pet-perk';
      perk.textContent = `✦ ${pDef.perkSummary}`;
      card.appendChild(perk);

      const treatInfo = document.createElement('div');
      treatInfo.className = 'hh-muted-note';
      treatInfo.textContent = `Favorite Treat: ${treatDef.icon} ${treatDef.label} (In Pantry: ${treatHave})`;
      card.appendChild(treatInfo);

      const actions = document.createElement('div');
      actions.className = 'hh-btn-row';

      if (adopted && entity) {
        const petBtn = document.createElement('button');
        petBtn.type = 'button';
        petBtn.className = 'hh-btn hh-btn--primary hh-btn--sm';
        petBtn.textContent = entity.pettedToday ? '💛 Petted ✓' : '💛 Pet';
        petBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'PET_COMPANION', petId: pDef.id });
        });

        const treatBtn = document.createElement('button');
        treatBtn.type = 'button';
        treatBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
        treatBtn.disabled = entity.treatedToday || treatHave <= 0;
        treatBtn.textContent = entity.treatedToday
          ? `${treatDef.icon} Treated ✓`
          : `${treatDef.icon} Treat`;
        treatBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({
            type: 'TREAT_COMPANION',
            petId: pDef.id,
            resourceId: pDef.favoriteTreat,
          });
        });

        const isFollowing = this.followingPetId === entity.id;
        const followBtn = document.createElement('button');
        followBtn.type = 'button';
        followBtn.className = isFollowing
          ? 'hh-btn hh-btn--primary hh-btn--sm'
          : 'hh-btn hh-btn--secondary hh-btn--sm';
        followBtn.textContent = isFollowing ? '🎯 Unfollow' : '🎯 Follow';
        followBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          if (isFollowing) {
            this.followingPetId = null;
            this.callbacks.onFollowEntity(null, null);
          } else {
            this.followingPetId = entity.id;
            this.callbacks.onFocusWorld(entity.x, entity.y);
            this.callbacks.onFollowEntity(entity.id, 'pet');
          }
          this.lastKey = '';
          this.sync(vm);
        });

        const locBtn = document.createElement('button');
        locBtn.type = 'button';
        locBtn.className = 'hh-mini-btn';
        locBtn.textContent = '📍';
        locBtn.title = `Locate ${pDef.name}`;
        locBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onFocusWorld(entity.x, entity.y);
        });

        actions.append(petBtn, treatBtn, followBtn, locBtn);
      } else {
        const adoptBtn = document.createElement('button');
        adoptBtn.type = 'button';
        adoptBtn.className = 'hh-btn hh-btn--secondary hh-btn--sm';
        adoptBtn.textContent = `🐾 Call & Adopt (${treatDef.icon} ${treatDef.shortLabel})`;
        adoptBtn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          this.callbacks.onDispatch({ type: 'ADOPT_PET', petId: pDef.id });
        });
        actions.appendChild(adoptBtn);
      }

      card.appendChild(actions);
      list.appendChild(card);
    }

    this.element.appendChild(list);
  }
}
