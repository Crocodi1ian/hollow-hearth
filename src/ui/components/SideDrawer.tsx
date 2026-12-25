import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import type { DrawerKind } from '../../platform/types.ts';
import { useHud } from '../context.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import {
  BookOpen,
  Eye,
  Home,
  PawPrint,
  Settings,
  Sliders,
  Users,
  X,
} from '../icons/GameIcons.tsx';
import { CabinPanel } from './CabinPanel.tsx';
import { FieldGuidePanel } from './FieldGuidePanel.tsx';
import { InspectorPanel } from './InspectorPanel.tsx';
import { PetsPanel } from './PetsPanel.tsx';
import { SandboxPanel } from './SandboxPanel.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';
import { TownPanel } from './TownPanel.tsx';

function getDrawerMeta(drawer: Exclude<DrawerKind, 'none'>): {
  readonly title: string;
  readonly icon: JSX.Element;
} {
  switch (drawer) {
    case 'town':
      return { title: 'Township, Minds & Wishes', icon: <Users size={18} color="#f6b756" /> };
    case 'pets':
      return { title: 'Magical Companions', icon: <PawPrint size={18} color="#ffd166" /> };
    case 'cabin':
      return { title: 'Cabin Hearth & Shrines', icon: <Home size={18} color="#f6b756" /> };
    case 'sandbox':
      return { title: 'Sandbox, Events & Wildlife', icon: <Sliders size={18} color="#6be7d5" /> };
    case 'inspector':
      return { title: 'Island Inspector', icon: <Eye size={18} color="#6be7d5" /> };
    case 'guide':
      return { title: 'Island Almanac & Guide', icon: <BookOpen size={18} color="#ffd166" /> };
    case 'settings':
      return { title: 'Settings, Accessibility & Saves', icon: <Settings size={18} color="#c9a7ff" /> };
  }
}

/**
 * Fluid Side Rail / Bottom-Sheet / Foldable-Pane Drawer wrapped with WCAG 2.2 `focus-trap`.
 * Restores keyboard focus cleanly to the triggering utility button on dismiss (`A11Y-3`).
 */
export function SideDrawer(): JSX.Element | null {
  const { store, callbacks } = useHud();
  const activeDrawer = store.activeDrawerSignal.value;
  const showTitle = store.showTitleSignal.value;
  const isPhoto = store.isPhotoActiveSignal.value;
  const drawerRef = useRef<HTMLDivElement>(null);

  const isOpen = activeDrawer !== 'none' && !showTitle && !isPhoto;
  const drawerReturnSelector =
    activeDrawer !== 'none' && activeDrawer !== 'inspector'
      ? `[data-drawer-btn="${activeDrawer}"]`
      : undefined;

  useFocusTrap({
    active: isOpen,
    activeKey: activeDrawer,
    containerRef: drawerRef,
    onDeactivate: () => store.closeDrawers(),
    allowOutsideClick: true,
    escapeDeactivates: true,
    returnFocusOnDeactivate: true,
    returnFocusSelector: drawerReturnSelector,
  });

  if (!isOpen) return null;

  const meta = getDrawerMeta(activeDrawer);

  return (
    <div
      ref={drawerRef}
      tabIndex={-1}
      class={`hh-drawer hh-drawer-glass hh-interactive hh-drawer--${activeDrawer}`}
      role="dialog"
      aria-modal="true"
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
        {activeDrawer === 'sandbox' && <SandboxPanel />}
        {activeDrawer === 'inspector' && <InspectorPanel />}
        {activeDrawer === 'guide' && <FieldGuidePanel />}
        {activeDrawer === 'settings' && <SettingsPanel />}
      </div>
    </div>
  );
}
