import type { JSX } from 'preact';
import type { JobId, PetId, VillagerArchetypeId, VillagerMood } from '../../core/types.ts';

interface VillagerPortraitStyle {
  readonly skin: string;
  readonly cloak: string;
  readonly hair: string;
  readonly accent: string;
  readonly hat:
    | 'trapper'
    | 'witch'
    | 'goggles'
    | 'bun'
    | 'toque'
    | 'hood'
    | 'constable'
    | 'braids'
    | 'mariner'
    | 'curls'
    | 'circlet'
    | 'beret';
  readonly beard?: boolean;
}

const CURATED_PORTRAITS: Readonly<Record<VillagerArchetypeId, VillagerPortraitStyle>> = {
  barnaby_oak: {
    skin: '#f0c5a5',
    cloak: '#a84232',
    hair: '#5c4033',
    accent: '#f6b756',
    hat: 'trapper',
    beard: true,
  },
  pippa_gourd: {
    skin: '#f4ceb4',
    cloak: '#d97a2b',
    hair: '#3a2748',
    accent: '#ffd166',
    hat: 'witch',
  },
  gideon_cog: {
    skin: '#e6b899',
    cloak: '#9e7525',
    hair: '#6d5442',
    accent: '#76f7df',
    hat: 'goggles',
    beard: true,
  },
  maren_wisp: {
    skin: '#ecd2c6',
    cloak: '#6b5b95',
    hair: '#d9d4e8',
    accent: '#c9a7ff',
    hat: 'bun',
  },
  bram_hearth: {
    skin: '#f2c7a2',
    cloak: '#c9884f',
    hair: '#9e532b',
    accent: '#fff3d6',
    hat: 'toque',
    beard: true,
  },
  vesper_thorn: {
    skin: '#d9bfa8',
    cloak: '#2d6a62',
    hair: '#1f2333',
    accent: '#6be7d5',
    hat: 'hood',
  },
  corvus_watch: {
    skin: '#e3bca3',
    cloak: '#31446b',
    hair: '#1e202e',
    accent: '#f6b756',
    hat: 'constable',
  },
  petra_slate: {
    skin: '#cca38a',
    cloak: '#5c586b',
    hair: '#322b3d',
    accent: '#d094ff',
    hat: 'braids',
  },
  fiona_tide: {
    skin: '#efc4a8',
    cloak: '#d9a42b',
    hair: '#944a2a',
    accent: '#6be7d5',
    hat: 'mariner',
  },
  toby_wick: {
    skin: '#f4ccb0',
    cloak: '#b56e35',
    hair: '#d99f48',
    accent: '#ffe399',
    hat: 'curls',
  },
  hazel_bramble: {
    skin: '#e0b394',
    cloak: '#4e7a4f',
    hair: '#573628',
    accent: '#9ee8a0',
    hat: 'circlet',
  },
  orion_bell: {
    skin: '#e6c0a6',
    cloak: '#7a3b69',
    hair: '#cfc2b0',
    accent: '#ffd166',
    hat: 'beret',
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function resolvePortraitStyle(
  archetypeId: string,
  name: string,
  cloakColor?: string,
  hairColor?: string,
): VillagerPortraitStyle {
  if (archetypeId in CURATED_PORTRAITS) {
    return CURATED_PORTRAITS[archetypeId as VillagerArchetypeId];
  }
  const h = hashSeed(name + archetypeId);
  const skins = ['#f2c8aa', '#e4b898', '#d4a282', '#f0d0bc'] as const;
  const hats: readonly VillagerPortraitStyle['hat'][] = [
    'beret',
    'circlet',
    'curls',
    'hood',
    'braids',
    'trapper',
  ];
  return {
    skin: skins[h % skins.length],
    cloak: cloakColor ?? '#5b4b7a',
    hair: hairColor ?? '#4a352a',
    accent: '#f6b756',
    hat: hats[(h >> 3) % hats.length],
    beard: (h & 7) === 1,
  };
}

export interface VillagerPortraitProps {
  archetypeId: string;
  name: string;
  cloakColor?: string;
  hairColor?: string;
  jobId?: JobId | null;
  mood?: VillagerMood;
  wearingCloak?: boolean;
  size?: number;
}

/**
 * Illustrated storybook SVG bust portrait for all 12 curated villagers & procedural newcomers.
 */
export function VillagerPortrait({
  archetypeId,
  name,
  cloakColor,
  hairColor,
  mood = 'cozy',
  wearingCloak = false,
  size = 44,
}: VillagerPortraitProps): JSX.Element {
  const st = resolvePortraitStyle(archetypeId, name, cloakColor, hairColor);
  const mouthPath =
    mood === 'radiant'
      ? 'M20 31.5 Q24 35.5 28 31.5'
      : mood === 'spooked'
        ? 'M21.5 33 Q24 30.5 26.5 33'
        : mood === 'tired'
          ? 'M21 32.5 L27 32.5'
          : 'M20.5 32 Q24 34.4 27.5 32';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      class="hh-portrait-svg"
      role="img"
      aria-label={`${name} portrait`}
    >
      {/* Carved twilight medallion backdrop */}
      <circle cx="24" cy="24" r="22.5" fill="#1b152c" stroke="rgba(246,183,86,0.55)" stroke-width="1.5" />
      <circle cx="24" cy="22" r="18" fill={st.cloak} opacity="0.22" />

      {/* Cloak & Shoulders */}
      <path d="M8 44 C10 35, 16 33, 24 33 C32 33, 38 35, 40 44 Z" fill={wearingCloak ? '#2e3e58' : st.cloak} />
      <path d="M16 35 L24 41 L32 35" fill="none" stroke={st.accent} stroke-width="1.8" stroke-linecap="round" />

      {/* Storm Cloak Hood Frame when active */}
      {wearingCloak && (
        <path
          d="M11 33 C11 16, 17 10, 24 10 C31 10, 37 16, 37 33"
          fill="none"
          stroke="#5c7aa6"
          stroke-width="3.2"
          stroke-linecap="round"
        />
      )}

      {/* Back Hair */}
      {(st.hat === 'braids' || st.hat === 'witch' || st.hat === 'circlet') && (
        <path d="M14 23 C13 30, 14 36, 17 37 L31 37 C34 36, 35 30, 34 23 Z" fill={st.hair} />
      )}

      {/* Neck & Head */}
      <rect x="21" y="30" width="6" height="5" rx="2" fill={st.skin} />
      <ellipse cx="24" cy="25.5" rx="9.2" ry="9.8" fill={st.skin} />

      {/* Hair Bangs / Crown */}
      <path d="M15 23 C15 16, 33 16, 33 23 C30 19.5, 18 19.5, 15 23 Z" fill={st.hair} />

      {/* Cheeks, Eyes & Expression */}
      <circle cx="19.5" cy="28" r="1.8" fill="#e88a78" opacity="0.38" />
      <circle cx="28.5" cy="28" r="1.8" fill="#e88a78" opacity="0.38" />
      <circle cx="20.6" cy="25.8" r="1.35" fill="#1e172a" />
      <circle cx="27.4" cy="25.8" r="1.35" fill="#1e172a" />
      <circle cx="21.1" cy="25.3" r="0.45" fill="#ffffff" />
      <circle cx="27.9" cy="25.3" r="0.45" fill="#ffffff" />

      {st.beard && (
        <path d="M16.5 29 C17.5 36.2, 30.5 36.2, 31.5 29 C28.5 31.2, 19.5 31.2, 16.5 29 Z" fill={st.hair} />
      )}
      <path d={mouthPath} fill="none" stroke="#452720" stroke-width="1.5" stroke-linecap="round" />

      {/* Signature Curated Hat / Headpiece */}
      {st.hat === 'witch' && (
        <g>
          <ellipse cx="24" cy="18.2" rx="14" ry="3.2" fill="#2c2140" stroke="#f6b756" stroke-width="1" />
          <path d="M15 18 L24 5.5 L32 18 Z" fill="#3a2a54" />
          <path d="M17.5 16.5 Q24 18 30.5 16.5" stroke="#ff9e42" stroke-width="2" fill="none" />
        </g>
      )}
      {st.hat === 'trapper' && (
        <g>
          <path d="M14 19 C14 11.5, 34 11.5, 34 19 Z" fill="#9c382c" />
          <rect x="13.5" y="17" width="21" height="3.2" rx="1.5" fill="#4f3728" />
        </g>
      )}
      {st.hat === 'goggles' && (
        <g>
          <path d="M15 19 C16 13, 32 13, 33 19 Z" fill={st.hair} />
          <circle cx="20" cy="18" r="3" fill="#54e5d1" stroke="#f6b756" stroke-width="1.5" />
          <circle cx="28" cy="18" r="3" fill="#54e5d1" stroke="#f6b756" stroke-width="1.5" />
          <line x1="23" y1="18" x2="25" y2="18" stroke="#f6b756" stroke-width="1.5" />
        </g>
      )}
      {st.hat === 'bun' && (
        <g>
          <circle cx="24" cy="12" r="4.5" fill={st.hair} />
          <path d="M21 12.5 L27 12.5" stroke="#c9a7ff" stroke-width="1.6" stroke-linecap="round" />
        </g>
      )}
      {st.hat === 'toque' && (
        <path
          d="M15.5 18 C13 12, 18 8, 24 9 C30 8, 35 12, 32.5 18 Z"
          fill="#f7efe2"
          stroke="#d9c6ab"
          stroke-width="1.2"
        />
      )}
      {st.hat === 'hood' && (
        <path
          d="M12.5 28 C12.5 13, 18 9.5, 24 9.5 C30 9.5, 35.5 13, 35.5 28"
          fill="none"
          stroke={st.cloak}
          stroke-width="4"
          stroke-linecap="round"
        />
      )}
      {st.hat === 'constable' && (
        <g>
          <path d="M13 18.5 Q24 14.5 35 18.5 L33 13 Q24 10 15 13 Z" fill="#243559" />
          <circle cx="24" cy="14.2" r="1.7" fill="#ffd166" />
        </g>
      )}
      {st.hat === 'mariner' && (
        <path d="M12 19 C15 10.5, 33 10.5, 36 19 C30 17, 18 17, 12 19 Z" fill="#e6b235" />
      )}
      {st.hat === 'circlet' && (
        <path d="M15 18 Q24 14.5 33 18" fill="none" stroke="#85d68a" stroke-width="2.4" stroke-linecap="round" />
      )}
      {st.hat === 'beret' && (
        <path d="M13 18 C14 11, 31 9.5, 35 16.5 C29 18, 18 18.5, 13 18 Z" fill="#8c3d75" />
      )}
      {st.hat === 'curls' && (
        <g fill={st.hair}>
          <circle cx="17" cy="17.5" r="3.4" />
          <circle cx="23.5" cy="15.5" r="3.8" />
          <circle cx="30" cy="17.2" r="3.4" />
        </g>
      )}
    </svg>
  );
}

/**
 * High-contrast illustrated SVG companion portraits for all 6 magical pets.
 * Every medallion uses a rich dark twilight base so pale companions (Wisp!) gleam crisply.
 */
export function PetPortrait({ petId, size = 46 }: { petId: PetId; size?: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      class="hh-portrait-svg"
      role="img"
      aria-label={`${petId} companion portrait`}
    >
      <circle cx="24" cy="24" r="22.5" fill="#141026" stroke="rgba(246,183,86,0.55)" stroke-width="1.5" />

      {petId === 'bramble_cat' && (
        <g>
          <polygon points="13,22 15,10 22,17" fill="#231f33" stroke="#6c6487" stroke-width="1.1" />
          <polygon points="35,22 33,10 26,17" fill="#231f33" stroke="#6c6487" stroke-width="1.1" />
          <ellipse cx="24" cy="27" rx="12" ry="10.5" fill="#1f1b2e" stroke="#6c6487" stroke-width="1.2" />
          <ellipse cx="19.5" cy="25.5" rx="2.3" ry="2.6" fill="#ffd166" />
          <ellipse cx="28.5" cy="25.5" rx="2.3" ry="2.6" fill="#ffd166" />
          <ellipse cx="19.5" cy="25.5" rx="0.8" ry="2.1" fill="#161124" />
          <ellipse cx="28.5" cy="25.5" rx="0.8" ry="2.1" fill="#161124" />
          <polygon points="24,29 22.4,30.8 25.6,30.8" fill="#ff9e85" />
          <circle cx="24" cy="36.5" r="2.2" fill="#f6b756" />
        </g>
      )}

      {petId === 'wisp_pup' && (
        <g>
          {/* Deep slate halo guarantees crisp contrast for spectral mint fur */}
          <circle cx="24" cy="25" r="16" fill="#1d3540" opacity="0.55" />
          <path d="M12 22 C10 15, 14 11, 18 16 Z" fill="#6be7d5" />
          <path d="M36 22 C38 15, 34 11, 30 16 Z" fill="#6be7d5" />
          <ellipse cx="24" cy="27.5" rx="11.5" ry="10" fill="#a7f3e3" stroke="#dffff7" stroke-width="1.2" />
          <circle cx="19.8" cy="25.8" r="1.8" fill="#12212b" />
          <circle cx="28.2" cy="25.8" r="1.8" fill="#12212b" />
          <ellipse cx="24" cy="30" rx="2.6" ry="1.8" fill="#193342" />
          <path d="M21 32.5 Q24 35 27 32.5" fill="none" stroke="#193342" stroke-width="1.4" stroke-linecap="round" />
        </g>
      )}

      {petId === 'poe_raven' && (
        <g>
          <path d="M13 38 C14 23, 18 14, 25 14 C32 14, 34 22, 34 38 Z" fill="#2c2944" stroke="#7d78a6" stroke-width="1.2" />
          <polygon points="27,20 39,23 27,26" fill="#f6b756" stroke="#fff0c4" stroke-width="1" />
          <circle cx="23.5" cy="20.5" r="2.2" fill="#ffd166" />
          <circle cx="24" cy="20.5" r="1" fill="#151224" />
        </g>
      )}

      {petId === 'pip_toad' && (
        <g>
          <ellipse cx="24" cy="30" rx="13.5" ry="9.5" fill="#4f8554" stroke="#a6e3ab" stroke-width="1.2" />
          <ellipse cx="24" cy="32.5" rx="9" ry="5" fill="#9ed496" />
          <circle cx="17.5" cy="20.5" r="4.2" fill="#5e9964" stroke="#a6e3ab" stroke-width="1.1" />
          <circle cx="30.5" cy="20.5" r="4.2" fill="#5e9964" stroke="#a6e3ab" stroke-width="1.1" />
          <circle cx="17.5" cy="20.5" r="2" fill="#ffd166" />
          <circle cx="30.5" cy="20.5" r="2" fill="#ffd166" />
          <path d="M18 30 Q24 33 30 30" fill="none" stroke="#1e3822" stroke-width="1.5" stroke-linecap="round" />
        </g>
      )}

      {petId === 'ember_fox' && (
        <g>
          <polygon points="12,23 15,9.5 22,18" fill="#e86827" stroke="#ffd166" stroke-width="1.1" />
          <polygon points="36,23 33,9.5 26,18" fill="#e86827" stroke="#ffd166" stroke-width="1.1" />
          <path d="M12 24 C12 16, 36 16, 36 24 L24 37 Z" fill="#ee7230" stroke="#ffd494" stroke-width="1.2" />
          <path d="M14 26 L24 37 L34 26 Q24 30 14 26 Z" fill="#fff1d9" />
          <circle cx="19.5" cy="24.5" r="1.7" fill="#1c1424" />
          <circle cx="28.5" cy="24.5" r="1.7" fill="#1c1424" />
          <circle cx="24" cy="34.5" r="2.1" fill="#1c1424" />
        </g>
      )}

      {petId === 'pipistrelle_bat' && (
        <g>
          <path d="M6 25 Q12 14 18 22 L16 32 Q11 28 6 25 Z" fill="#5a4387" stroke="#c9a7ff" stroke-width="1.1" />
          <path d="M42 25 Q36 14 30 22 L32 32 Q37 28 42 25 Z" fill="#5a4387" stroke="#c9a7ff" stroke-width="1.1" />
          <polygon points="18,19 20,11 23,17" fill="#4c3875" stroke="#c9a7ff" stroke-width="1" />
          <polygon points="30,19 28,11 25,17" fill="#4c3875" stroke="#c9a7ff" stroke-width="1" />
          <circle cx="24" cy="25" r="8.2" fill="#45336b" stroke="#d4b8ff" stroke-width="1.2" />
          <circle cx="21" cy="24" r="1.8" fill="#ffd166" />
          <circle cx="27" cy="24" r="1.8" fill="#ffd166" />
          <path d="M22 28.2 L23 29.8 L24 28.4 L25 29.8 L26 28.2" fill="none" stroke="#ffffff" stroke-width="1.2" />
        </g>
      )}
    </svg>
  );
}
