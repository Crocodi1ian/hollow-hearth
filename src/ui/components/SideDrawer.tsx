import type { JSX } from 'preact';
import type { DrawerKind } from '../../platform/types.ts';
import { useHud } from '../context.ts';
import {
  BookOpen,
  Eye,
  Home,
  PawPrint,
  Settings,
  Users,
  X,
} from '../icons/GameIcons.tsx';
import { CabinPanel } from './CabinPanel.tsx';
import { FieldGuidePanel } from './FieldGuidePanel.tsx';
import { InspectorPanel } from './InspectorPanel.tsx';
import { PetsPanel } from './PetsPanel.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';
import { TownPanel } from './TownPanel.tsx';

function getDrawerMeta(drawer: Exclude<DrawerKind, 'none'>): {
  readonly title: string;
  readonly icon: JSX.Element;
} {
  switch (drawer) {
    case 'town':
      return { title: 'Township & Villagers', icon: <Users size={18} color="#f6b756" /> };
    case 'pets':
      return { title: 'Magical Companions', icon: <PawPrint size={18} color="#ffd166" /> };
    case 'cabin':
      return { title: 'Cabin Hearth & Shrines', icon: <Home size={18} color="#f6b756" /> };
    case 'inspector':
      return { title: 'Island Inspector', icon: <Eye size={18} color="#6be7d5" /> };
    case 'guide':
      return { title: 'Island Almanac & Guide', icon: <BookOpen size={18} color="#ffd166" /> };
    case 'settings':
      return { title: 'Settings & Saves', icon: <Settings size={18} color="#c9a7ff" /> };
  }
}

/**
 * Streamlined Right-Hand Drawer (Desktop) / Bottom Sheet (Mobile).
 *
 * Rev 4.0 fixes:
 * - Zero duplicate 6-tab switcher inside drawers (Top-Right Utility Rail is the sole active tab bar).
 * - Automatically hides the Minimap (`minimapVisibleSignal`) so Drawer <-> Minimap overlap is 0 px.
 * - Consistent non-jarring presentation across all 6 drawers.
 */
export function SideDrawer(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const activeDrawer = store.activeDrawerSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;

  if (activeDrawer === 'none' || showTitle || isPhoto) return null;

  const meta = getDrawerMeta(activeDrawer);

  return (
    <div
      class={`hh-drawer hh-drawer-glass hh-interactive hh-drawer--${activeDrawer}`}
      role="dialog"
      aria-label={meta.title}
      data-testid="side-drawer"
      data-drawer={activeDrawer}
      data-focus-scope="drawer"
      onPointerDown={(ev) => ev.stopPropagation()}
    >
      <div class="hh-drawer-handle" aria-hidden="true" />
      <header class="hh-drawer-head">
        <div class="hh-drawer-title-group">
          {meta.icon}
          <h2 class="hh-drawer-title">{meta.title}</h2>
        </div>
        <button
          type="button"
          class="hh-icon-btn hh-drawer-close"
          aria-label={`Close ${meta.title}`}
          title="Close [Esc]"
          onClick={() => {
            callbacks.onUiClick();
            store.closeDrawers();
          }}
        >
          <X size={18} />
        </button>
      </header>

      <div class="hh-drawer-body">
        {activeDrawer === 'town' && <TownPanel />}
        {activeDrawer === 'pets' && <PetsPanel />}
        {activeDrawer === 'cabin' && <CabinPanel />}
        {activeDrawer === 'inspector' && <InspectorPanel />}
        {activeDrawer === 'guide' && <FieldGuidePanel />}
        {activeDrawer === 'settings' && <SettingsPanel />}
      </div>
    </div>
  );
}
