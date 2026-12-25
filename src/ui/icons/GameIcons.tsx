import type { ComponentChildren, JSX } from 'preact';
import {
  Accessibility,
  AlertTriangle,
  Anchor,
  Bell,
  BellRing,
  Bird,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  Compass,
  Crosshair,
  Crown,
  Download,
  Droplets,
  Eye,
  Flame,
  FlameKindling,
  FlaskConical,
  Footprints,
  Gauge,
  Gift,
  Hammer,
  Hand,
  Heart,
  HelpCircle,
  Home,
  Layers,
  Lock,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Moon,
  Mountain,
  Music,
  Navigation,
  Palette,
  Pause,
  PawPrint,
  Pickaxe,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Shovel,
  Sliders,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Subtitles,
  Sun,
  Thermometer,
  Trash2,
  Trees,
  Type,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  Wrench,
  X,
  ZapOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-preact';
import type {
  BuildingCategory,
  BuildingId,
  CropId,
  EnemyId,
  JobId,
  MoonModifier,
  ResourceId,
  ShrineId,
  TerraformToolId,
  WeatherId,
  WildlifeId,
  WorldLayer,
} from '../../core/types.ts';

export interface IconProps {
  size?: number;
  class?: string;
  color?: string;
}

export {
  Accessibility,
  AlertTriangle,
  Anchor,
  Bell,
  BellRing,
  Bird,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudLightning,
  Compass,
  Crosshair,
  Crown,
  Download,
  Droplets,
  Eye,
  Flame,
  FlameKindling,
  FlaskConical,
  Footprints,
  Gauge,
  Gift,
  Hammer,
  Hand,
  Heart,
  HelpCircle,
  Home,
  Layers,
  Lock,
  MapIcon,
  MapPin,
  MessageCircle,
  Moon,
  Mountain,
  Music,
  Navigation,
  Palette,
  Pause,
  PawPrint,
  Pickaxe,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Shovel,
  Sliders,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Subtitles,
  Sun,
  Thermometer,
  Trash2,
  Trees,
  Type,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  Wrench,
  X,
  ZapOff,
  ZoomIn,
  ZoomOut,
};

function SvgBase({
  size = 18,
  class: cls,
  children,
}: {
  size?: number;
  class?: string;
  children: ComponentChildren;
}): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      class={`hh-svg-icon ${cls ?? ''}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** High-contrast carved timber log icon */
export function TimberIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <rect x="3" y="8" width="14" height="8" rx="3" fill="#c98a52" stroke="#f5ebdc" stroke-width="1.5" />
      <ellipse cx="17" cy="12" rx="3" ry="4" fill="#e6b88a" stroke="#f5ebdc" stroke-width="1.5" />
      <circle cx="17" cy="12" r="1.1" fill="#7a4c28" />
      <path d="M6 11h7M7 13.5h5" stroke="#5e371b" stroke-width="1.2" stroke-linecap="round" />
    </SvgBase>
  );
}

/** High-contrast cut basalt stone block icon */
export function StoneIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <polygon
        points="4,16 7,7 15,6 20,11 18,18 7,19"
        fill="#9a95ad"
        stroke="#f5ebdc"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <path d="M7 7l6 5 7-1M13 12l-2 6.5" stroke="#dedae8" stroke-width="1.3" stroke-linecap="round" />
    </SvgBase>
  );
}

/** Radiant warm Ember Spark icon */
export function EmberIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path
        d="M12 2.5l2.5 6.3 6.5 2.7-6.5 2.7L12 21.5l-2.5-7.3L3 11.5l6.5-2.7L12 2.5z"
        fill="#ffd166"
        stroke="#fff3cf"
        stroke-width="1.3"
        stroke-linejoin="round"
      />
      <circle cx="12" cy="11.5" r="2.2" fill="#ff8a3d" />
    </SvgBase>
  );
}

/** High-contrast glowing Witchstone prism crystal */
export function WitchstoneIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <polygon
        points="12,2.5 18.5,8.5 16,20.5 8,20.5 5.5,8.5"
        fill="#b85cff"
        stroke="#f0d6ff"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <path d="M12 2.5v18M5.5 8.5l6.5 3.5 6.5-3.5" stroke="#e4c2ff" stroke-width="1.2" />
    </SvgBase>
  );
}

/** Cozy carved Cinder Pumpkin / Provisions icon */
export function PumpkinIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path d="M12 7c.2-2.2 1.4-3.5 3-4" stroke="#7ec97a" stroke-width="2" stroke-linecap="round" />
      <ellipse cx="12" cy="13.5" rx="8.5" ry="6.8" fill="#ff8f3a" stroke="#ffe1b8" stroke-width="1.4" />
      <ellipse cx="12" cy="13.5" rx="4.2" ry="6.7" fill="#ffa84d" stroke="#d9671e" stroke-width="1.1" />
      <path d="M9.5 13l1.2 1.2L12 13l1.3 1.2 1.2-1.2" stroke="#361c10" stroke-width="1.4" stroke-linecap="round" />
    </SvgBase>
  );
}

/** Luminous teal Wisp Berry cluster */
export function WispBerryIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path d="M12 5c2-1.5 4.2-1.2 5.2.4-2.2.8-3.8 1.2-5.2.6z" fill="#6be7d5" />
      <circle cx="9.2" cy="12" r="4.2" fill="#44c9b2" stroke="#d7fff8" stroke-width="1.3" />
      <circle cx="15" cy="12.5" r="4" fill="#32b09c" stroke="#d7fff8" stroke-width="1.3" />
      <circle cx="12" cy="16.2" r="3.8" fill="#5ce8d1" stroke="#d7fff8" stroke-width="1.3" />
    </SvgBase>
  );
}

/** Bioluminescent Cavern Glowcap Mushroom */
export function GlowcapIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path d="M9.5 13h5v6.5a2.5 2.5 0 0 1-5 0V13z" fill="#d9efe9" stroke="#f5ebdc" stroke-width="1.3" />
      <path
        d="M3.5 13.5C3.5 8 7.3 4.5 12 4.5s8.5 3.5 8.5 9H3.5z"
        fill="#54e5d1"
        stroke="#d8fff9"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
      <circle cx="9" cy="9.5" r="1.2" fill="#fff3bf" />
      <circle cx="14.5" cy="8.8" r="1.4" fill="#fff3bf" />
    </SvgBase>
  );
}

/** Shimmering Highland Frostleaf Mint */
export function FrostleafIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path
        d="M12 20V11M12 11C7.5 11 4.5 8.2 4.5 4.5c3.8 0 6.8 2.6 7.5 6.5zm0 0c4.5 0 7.5-2.8 7.5-6.5-3.8 0-6.8 2.6-7.5 6.5z"
        fill="#9de6ff"
        stroke="#eefaff"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
      <circle cx="12" cy="6.2" r="1.3" fill="#ffffff" />
    </SvgBase>
  );
}

/** Warm Storybook Lantern icon */
export function LanternIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path d="M9 5h6M10 3h4v2h-4zM8 19h8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      <rect x="6.5" y="6.5" width="11" height="11" rx="3" fill="#f6b756" stroke="currentColor" stroke-width="1.6" />
      <path d="M12 9.2c1.4 1.6 1.7 2.8 1.2 4a1.5 1.5 0 0 1-2.4 0c-.5-1.2-.2-2.4 1.2-4z" fill="#fff5d6" />
    </SvgBase>
  );
}

/** Subterranean Cavern Archway icon */
export function CavernArchIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path
        d="M3 19L6.5 7.5 12 4l5.5 3.5L21 19H3z"
        fill="#393356"
        stroke="#c9baff"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <path d="M8.5 19v-5.2a3.5 3.5 0 0 1 7 0V19H8.5z" fill="#121426" stroke="#54e5d1" stroke-width="1.5" />
      <polygon points="12,11.5 13.4,14 12,16.5 10.6,14" fill="#6be7d5" />
    </SvgBase>
  );
}

/** Surface Mountain & Pine icon */
export function SurfacePeakIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <path
        d="M2.5 19L9.5 6.5 14.5 14l2.8-4.2L21.5 19H2.5z"
        fill="#667b56"
        stroke="#f5ebdc"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <path d="M7.2 10.7L9.5 12l2.2-1.5" stroke="#f6b756" stroke-width="1.4" stroke-linecap="round" />
    </SvgBase>
  );
}

/** Autumn Red Fox face medallion icon */
export function FoxIcon({ size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <SvgBase size={size} class={cls}>
      <polygon
        points="4,6 9,10 15,10 20,6 19,15 12,20 5,15"
        fill="#e0662e"
        stroke="#f8eee2"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
      <polygon points="6,14 12,20 18,14 14,15 12,17 10,15" fill="#f7efe3" />
      <circle cx="9.2" cy="13" r="1.1" fill="#1a1118" />
      <circle cx="14.8" cy="13" r="1.1" fill="#1a1118" />
      <circle cx="12" cy="18.2" r="1.2" fill="#1a1118" />
    </SvgBase>
  );
}

/** Animated Wind Compass Needle pointing along live weather windAngle */
export function WindCompassDial({
  angleRad,
  size = 18,
  class: cls,
}: {
  angleRad: number;
  size?: number;
  class?: string;
}): JSX.Element {
  const deg = Math.round((angleRad * 180) / Math.PI + 90);
  return (
    <SvgBase size={size} class={cls}>
      <circle cx="12" cy="12" r="9.5" stroke="rgba(245,235,220,0.45)" stroke-width="1.3" />
      <g transform={`rotate(${deg} 12 12)`}>
        <polygon points="12,4.5 14.6,12 12,10.5 9.4,12" fill="#f6b756" />
        <polygon points="12,19.5 14.2,12.5 12,13.6 9.8,12.5" fill="rgba(245,235,220,0.55)" />
      </g>
      <circle cx="12" cy="12" r="1.4" fill="#f5ebdc" />
    </SvgBase>
  );
}

/** Crisp SVG Heart Pips */
export function HeartPips({ count, max = 5, size = 14 }: { count: number; max?: number; size?: number }): JSX.Element {
  const filled = Math.max(0, Math.min(max, Math.floor(count)));
  return (
    <span class="hh-pips" role="img" aria-label={`${filled} of ${max} hearts`}>
      {Array.from({ length: max }, (_, idx) => (
        <Heart
          key={idx}
          size={size}
          class={idx < filled ? 'hh-pip hh-pip--heart-on' : 'hh-pip hh-pip--off'}
          fill={idx < filled ? '#f6b756' : 'none'}
          stroke={idx < filled ? '#ffe3a8' : 'rgba(245,235,220,0.42)'}
          strokeWidth={1.8}
        />
      ))}
    </span>
  );
}

/** Crisp SVG Star Pips */
export function StarPips({ count, max = 5, size = 14 }: { count: number; max?: number; size?: number }): JSX.Element {
  const filled = Math.max(0, Math.min(max, Math.floor(count)));
  return (
    <span class="hh-pips" role="img" aria-label={`${filled} of ${max} stars`}>
      {Array.from({ length: max }, (_, idx) => (
        <Star
          key={idx}
          size={size}
          class={idx < filled ? 'hh-pip hh-pip--star-on' : 'hh-pip hh-pip--off'}
          fill={idx < filled ? '#ffd166' : 'none'}
          stroke={idx < filled ? '#fff2c2' : 'rgba(245,235,220,0.42)'}
          strokeWidth={1.8}
        />
      ))}
    </span>
  );
}

export function WeatherStateIcon({
  weatherId,
  size = 18,
  class: cls,
}: {
  weatherId: WeatherId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (weatherId) {
    case 'golden_autumn':
      return <Sun size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'leaf_gale':
      return <Wind size={size} class={cls} color="#ff9e42" strokeWidth={2} />;
    case 'coastal_mist':
      return <CloudFog size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'autumn_drizzle':
      return <CloudDrizzle size={size} class={cls} color="#7dc2ff" strokeWidth={2} />;
    case 'thunderstorm':
      return <CloudLightning size={size} class={cls} color="#b5c6ff" strokeWidth={2} />;
    case 'moonlit_frost':
      return <Snowflake size={size} class={cls} color="#b8eeff" strokeWidth={2} />;
  }
}

export function LayerIcon({ layer, size = 17, class: cls }: { layer: WorldLayer; size?: number; class?: string }): JSX.Element {
  return layer === 1 ? (
    <CavernArchIcon size={size} class={cls} />
  ) : (
    <SurfacePeakIcon size={size} class={cls} />
  );
}

export function ResourceIcon({
  resourceId,
  size = 17,
  class: cls,
}: {
  resourceId: ResourceId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (resourceId) {
    case 'timber':
      return <TimberIcon size={size} class={cls} />;
    case 'stone':
      return <StoneIcon size={size} class={cls} />;
    case 'embers':
      return <EmberIcon size={size} class={cls} />;
    case 'provisions':
    case 'cinder_pumpkin':
      return <PumpkinIcon size={size} class={cls} />;
    case 'witchstone':
    case 'ward_crystal':
      return <WitchstoneIcon size={size} class={cls} />;
    case 'wisp_berry':
      return <WispBerryIcon size={size} class={cls} />;
    case 'glowcap_mushroom':
      return <GlowcapIcon size={size} class={cls} />;
    case 'frostleaf_mint':
      return <FrostleafIcon size={size} class={cls} />;
    case 'bone_turnip':
      return <Sprout size={size} class={cls} color="#f2e8d5" strokeWidth={2} />;
    case 'moonbloom':
      return <Moon size={size} class={cls} color="#d4b8ff" strokeWidth={2} />;
    case 'cinder_apple':
      return <Flame size={size} class={cls} color="#ff7754" strokeWidth={2} />;
    case 'salt_lavender':
      return <Sparkles size={size} class={cls} color="#9bc9ff" strokeWidth={2} />;
    case 'spectral_dust':
      return <Sparkles size={size} class={cls} color="#c9a7ff" strokeWidth={2} />;
    case 'sea_salt':
      return <Droplets size={size} class={cls} color="#76f7df" strokeWidth={2} />;
    case 'pumpkin_cider':
    case 'frostward_tea':
      return (
        <FlaskConical
          size={size}
          class={cls}
          color={resourceId === 'frostward_tea' ? '#9de6ff' : '#ffb84d'}
          strokeWidth={2}
        />
      );
    case 'ghostberry_jam':
      return <FlaskConical size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'warding_incense':
    case 'hearth_oil':
      return <Flame size={size} class={cls} color="#f6b756" strokeWidth={2} />;
    case 'harvest_feast':
      return <Crown size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'crystal_lens':
      return <Eye size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
  }
}

export function CropIcon({ cropId, size = 18, class: cls }: { cropId: CropId; size?: number; class?: string }): JSX.Element {
  return <ResourceIcon resourceId={cropId} size={size} class={cls} />;
}

export function TerraformToolIcon({
  toolId,
  size = 18,
  class: cls,
}: {
  toolId: TerraformToolId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (toolId) {
    case 'raise_hill':
      return <Mountain size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'lower_basin':
      return <Shovel size={size} class={cls} color="#ffae57" strokeWidth={2} />;
    case 'soften_terrace':
      return <Layers size={size} class={cls} color="#d6d0e0" strokeWidth={2} />;
    case 'sculpt_water':
      return <Waves size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'plant_grove':
      return <Trees size={size} class={cls} color="#a4d48c" strokeWidth={2} />;
  }
}

export function BuildingCategoryIcon({
  category,
  size = 16,
  class: cls,
}: {
  category: BuildingCategory | 'tend' | 'terraform';
  size?: number;
  class?: string;
}): JSX.Element {
  switch (category) {
    case 'tend':
      return <Sprout size={size} class={cls} strokeWidth={2} />;
    case 'terraform':
      return <Mountain size={size} class={cls} strokeWidth={2} />;
    case 'homes':
      return <Home size={size} class={cls} strokeWidth={2} />;
    case 'workplaces':
      return <Hammer size={size} class={cls} strokeWidth={2} />;
    case 'defense_fog':
      return <Shield size={size} class={cls} strokeWidth={2} />;
    case 'decor':
      return <LanternIcon size={size} class={cls} />;
    case 'civic':
      return <Crown size={size} class={cls} strokeWidth={2} />;
  }
}

export function BuildingIcon({
  defId,
  size = 18,
  class: cls,
}: {
  defId: BuildingId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (defId) {
    case 'cabin_hearth':
    case 'cozy_cottage':
    case 'autumn_townhouse':
      return <Home size={size} class={cls} color="#f6b756" strokeWidth={1.9} />;
    case 'pet_nook':
      return <PawPrint size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'lumber_mill':
      return <Trees size={size} class={cls} color="#a4d48c" strokeWidth={1.9} />;
    case 'farmstead_shed':
      return <Sprout size={size} class={cls} color="#ffae57" strokeWidth={1.9} />;
    case 'masons_yard':
      return <Pickaxe size={size} class={cls} color="#c4bdd6" strokeWidth={1.9} />;
    case 'tinkers_shed':
      return <Wrench size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'apothecary_hut':
      return <FlaskConical size={size} class={cls} color="#6be7d5" strokeWidth={1.9} />;
    case 'lantern_workshop':
    case 'pumpkin_lamp':
      return <LanternIcon size={size} class={cls} />;
    case 'hearth_bakery':
      return <Flame size={size} class={cls} color="#ff9e42" strokeWidth={1.9} />;
    case 'watchpost':
    case 'briar_wall':
      return <Shield size={size} class={cls} color="#9ec1ff" strokeWidth={1.9} />;
    case 'hearth_beacon':
    case 'candle_turret':
      return <Flame size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'lantern_spire':
    case 'grand_lighthouse':
      return <Sparkles size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'jack_o_cannon':
      return <PumpkinIcon size={size} class={cls} />;
    case 'bramble_snare':
      return <Sprout size={size} class={cls} color="#7fd18b" strokeWidth={1.9} />;
    case 'salt_bell_ward':
      return <Bell size={size} class={cls} color="#76f7df" strokeWidth={1.9} />;
    case 'cobble_path':
      return <Footprints size={size} class={cls} color="#d6d0e0" strokeWidth={1.9} />;
    case 'autumn_bench':
      return <Home size={size} class={cls} color="#d9a166" strokeWidth={1.9} />;
    case 'festival_banner':
      return <Sparkles size={size} class={cls} color="#ffb84d" strokeWidth={1.9} />;
    case 'timber_bridge':
      return <Anchor size={size} class={cls} color="#e6b273" strokeWidth={1.9} />;
    case 'weathervane_windmill':
      return <Wind size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'cavern_lantern':
      return <WitchstoneIcon size={size} class={cls} />;
    case 'glowcap_bed':
      return <GlowcapIcon size={size} class={cls} />;
    // Rev 5.0 Living-World Sandbox Props
    case 'hearth_bonfire':
      return <FlameKindling size={size} class={cls} color="#ff9e42" strokeWidth={1.9} />;
    case 'wind_chime_post':
      return <BellRing size={size} class={cls} color="#ffd166" strokeWidth={1.9} />;
    case 'autumn_birdhouse':
      return <Bird size={size} class={cls} color="#f5cfa0" strokeWidth={1.9} />;
    case 'wishing_lantern_arch':
      return <LanternIcon size={size} class={cls} />;
    case 'stone_stepping_ford':
      return <Footprints size={size} class={cls} color="#76f7df" strokeWidth={1.9} />;
  }
}

export function JobIcon({ jobId, size = 16, class: cls }: { jobId: JobId; size?: number; class?: string }): JSX.Element {
  switch (jobId) {
    case 'woodcutter':
      return <Trees size={size} class={cls} color="#a4d48c" strokeWidth={2} />;
    case 'pumpkin_farmer':
      return <PumpkinIcon size={size} class={cls} />;
    case 'stone_mason':
      return <Pickaxe size={size} class={cls} color="#c4bdd6" strokeWidth={2} />;
    case 'tinker_carpenter':
      return <Wrench size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'apothecary':
      return <FlaskConical size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'lanternsmith':
      return <LanternIcon size={size} class={cls} />;
    case 'night_watch':
      return <Shield size={size} class={cls} color="#9ec1ff" strokeWidth={2} />;
    case 'baker_innkeeper':
      return <Flame size={size} class={cls} color="#ffae57" strokeWidth={2} />;
  }
}

export function ShrineIcon({
  shrineId,
  size = 18,
  class: cls,
}: {
  shrineId: ShrineId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (shrineId) {
    case 'deepheart_sanctum':
      return <WitchstoneIcon size={size} class={cls} />;
    case 'old_ferry_pier':
      return <Anchor size={size} class={cls} color="#76f7df" strokeWidth={2} />;
    case 'sunken_lighthouse_cape':
      return <Crown size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'sun_gourd_shrine':
      return <PumpkinIcon size={size} class={cls} />;
    case 'forgotten_wishing_well':
      return <Droplets size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'witchstone_bell_tower':
      return <Bell size={size} class={cls} color="#d4a6ff" strokeWidth={2} />;
    case 'cinder_press_arbor':
      return <Flame size={size} class={cls} color="#ff8a54" strokeWidth={2} />;
    default:
      return <Sparkles size={size} class={cls} color="#f6b756" strokeWidth={2} />;
  }
}

export function MoonModifierIcon({
  modifier,
  size = 16,
  class: cls,
}: {
  modifier: MoonModifier;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (modifier) {
    case 'blood_moon':
      return <Moon size={size} class={cls} color="#ff6b84" strokeWidth={2} />;
    case 'harvest_moon':
      return <Moon size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'sea_squall':
      return <CloudFog size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'all_hallows':
      return <LanternIcon size={size} class={cls} />;
    case 'peaceful_autumn':
      return <Sun size={size} class={cls} color="#f6b756" strokeWidth={2} />;
    default:
      return <Moon size={size} class={cls} color="#c5d6ff" strokeWidth={2} />;
  }
}

export function WildlifeIcon({
  wildlifeId,
  size = 18,
  class: cls,
}: {
  wildlifeId: WildlifeId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (wildlifeId) {
    case 'autumn_deer':
      return <Trees size={size} class={cls} color="#d9a166" strokeWidth={2} />;
    case 'island_crow':
      return <Wind size={size} class={cls} color="#b5bfd9" strokeWidth={2} />;
    case 'twilight_owl':
      return <Moon size={size} class={cls} color="#ffd166" strokeWidth={2} />;
    case 'shore_crab':
      return <Anchor size={size} class={cls} color="#ff9366" strokeWidth={2} />;
    case 'stream_fish':
      return <Droplets size={size} class={cls} color="#76f7df" strokeWidth={2} />;
    case 'cavern_bat':
      return <CavernArchIcon size={size} class={cls} />;
    case 'wild_fox':
      return <FoxIcon size={size} class={cls} />;
  }
}

export function EnemyIcon({
  enemyId,
  size = 18,
  class: cls,
}: {
  enemyId: EnemyId;
  size?: number;
  class?: string;
}): JSX.Element {
  switch (enemyId) {
    case 'brine_herald':
      return <Crown size={size} class={cls} color="#ff6b84" strokeWidth={2} />;
    case 'dread_lantern':
      return <LanternIcon size={size} class={cls} />;
    case 'bog_wraith':
      return <CloudFog size={size} class={cls} color="#6be7d5" strokeWidth={2} />;
    case 'cinder_imp':
      return <Flame size={size} class={cls} color="#ff7754" strokeWidth={2} />;
    default:
      return <Shield size={size} class={cls} color="#c9a7ff" strokeWidth={2} />;
  }
}
