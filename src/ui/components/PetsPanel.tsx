import type { JSX } from 'preact';
import { useHud } from '../context.ts';
import {
  Crosshair,
  Gift,
  Heart,
  Lock,
  ResourceIcon,
  Sparkles,
  StarPips,
} from '../icons/GameIcons.tsx';
import { PetPortrait } from '../icons/Portraits.tsx';
import { formatPetBehaviorCopy, getPetStars } from '../store.ts';

/**
 * Magical Companions Drawer.
 *
 * Rev 4.0 fixes:
 * - High-contrast illustrated SVG companion medallions (dark twilight backing so Wisp gleams!).
 * - Warm localized storybook behavior descriptions (ZERO raw `roam`/`nap`/`perk` enum strings!).
 * - High-contrast deep espresso ink on gold buttons (zero invisible yellow emojis on gold CTAs!).
 */
export function PetsPanel(): JSX.Element {
  const { content, store, callbacks } = useHud();
  const pets = store.petsSignal.value;
  const shrines = store.shrinesSignal.value;
  const wallet = store.walletSignal.value;
  const weather = store.weatherSignal.value;
  const following = store.followingEntitySignal.value;

  const adoptedCount = pets.filter((p) => p.adopted).length;

  return (
    <div class="hh-panel-stack" data-testid="pets-panel">
      <div class="hh-panel-summary">
        <span class="hh-tag hh-tag--gold hh-num">
          {adoptedCount} / {pets.length} Companions Adopted
        </span>
        <span class="hh-tag hh-tag--mint">Build a Cozy Pet Nook for daily auto-care</span>
      </div>

      <div class="hh-card-list">
        {pets.map((pet) => {
          const def = content.pets.get(pet.petId);
          const stars = getPetStars(pet.affection);
          const treatDef = content.resources.get(def.favoriteTreat);
          const hasTreat = Math.floor(wallet[def.favoriteTreat] ?? 0) > 0;
          const isFollowing = following?.kind === 'pet' && following.entityId === pet.id;

          const unlockShrine = def.unlockShrineId
            ? shrines.find((s) => s.shrineId === def.unlockShrineId)
            : null;
          const canAdopt =
            !pet.adopted &&
            (def.unlockShrineId === null || (unlockShrine?.cleansed ?? false)) &&
            hasTreat;

          const behaviorCopy = formatPetBehaviorCopy(pet, weather.current);

          return (
            <div
              key={pet.petId}
              class={pet.adopted ? 'hh-pet-card' : 'hh-pet-card is-unadopted'}
              data-pet-id={pet.petId}
            >
              <div class="hh-pet-head">
                <PetPortrait petId={pet.petId} size={50} />
                <div class="hh-pet-meta">
                  <div class="hh-pet-name-row">
                    <strong>{def.name}</strong>
                    <span class="hh-muted-note">{def.species}</span>
                  </div>
                  {pet.adopted ? (
                    <>
                      <div class="hh-pet-stars-row">
                        <StarPips count={stars} max={5} size={13} />
                        <span class="hh-num hh-muted-note">{Math.round(pet.affection)}/500</span>
                      </div>
                      <div class="hh-pet-behavior">{behaviorCopy}</div>
                    </>
                  ) : (
                    <div class="hh-pet-behavior">
                      {def.unlockShrineId && !(unlockShrine?.cleansed ?? false) ? (
                        <span class="hh-tag hh-tag--muted">
                          <Lock size={12} />
                          Cleanse {content.shrines.get(def.unlockShrineId).label}
                        </span>
                      ) : (
                        <span class="hh-tag hh-tag--mint">Ready to adopt with {treatDef.label}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <p class="hh-pet-perk">{def.perkSummary}</p>

              <div class="hh-fav-row">
                <ResourceIcon resourceId={def.favoriteTreat} size={14} />
                <span>
                  Favorite Treat: {treatDef.label} (Owned: {Math.floor(wallet[def.favoriteTreat] ?? 0)})
                </span>
              </div>

              {pet.adopted ? (
                <div class="hh-btn-row">
                  <button
                    type="button"
                    class="hh-btn hh-btn--primary hh-btn--sm"
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({ type: 'PET_COMPANION', petId: pet.petId });
                    }}
                  >
                    <Heart size={15} />
                    {pet.pettedToday ? 'Pet Again' : 'Pet'}
                  </button>

                  <button
                    type="button"
                    class="hh-btn hh-btn--secondary hh-btn--sm"
                    disabled={pet.treatedToday || !hasTreat}
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({
                        type: 'TREAT_COMPANION',
                        petId: pet.petId,
                        resourceId: def.favoriteTreat,
                      });
                    }}
                  >
                    <Gift size={15} />
                    {pet.treatedToday ? 'Treated Today' : `Treat (${treatDef.shortLabel})`}
                  </button>

                  <button
                    type="button"
                    class={isFollowing ? 'hh-btn hh-btn--mint hh-btn--sm' : 'hh-btn hh-btn--secondary hh-btn--sm'}
                    onClick={() => {
                      callbacks.onUiClick();
                      if (pet.layer !== store.activeLayerSignal.peek()) {
                        callbacks.onToggleLayer?.(pet.layer);
                      }
                      store.setFollowingEntity({ entityId: pet.id, kind: 'pet' });
                      callbacks.onFollowEntity(pet.id, 'pet');
                      callbacks.onFocusWorld(pet.x, pet.y, false);
                    }}
                  >
                    <Crosshair size={15} />
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                </div>
              ) : (
                <div class="hh-btn-row">
                  <button
                    type="button"
                    class="hh-btn hh-btn--primary hh-btn--sm"
                    disabled={!canAdopt}
                    onClick={() => {
                      callbacks.onUiClick();
                      callbacks.onDispatch({ type: 'ADOPT_PET', petId: pet.petId });
                    }}
                  >
                    <Sparkles size={15} />
                    Adopt {def.name}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
