import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { ContentRegistries } from '../content/registry.ts';
import type { HudActionCallbacks } from '../platform/types.ts';
import type { UiSignalStore } from './store.ts';

export interface HudContextValue {
  readonly content: ContentRegistries;
  readonly store: UiSignalStore;
  readonly callbacks: HudActionCallbacks;
}

export const HudContext = createContext<HudContextValue | null>(null);

export function useHud(): HudContextValue {
  const ctx = useContext(HudContext);
  if (!ctx) {
    throw new Error('[Hollow Hearth UI] useHud() must be used inside <HudContext.Provider>');
  }
  return ctx;
}
