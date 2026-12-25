import type { JSX } from 'preact';
import { useHud } from '../context.ts';

/**
 * WCAG 2.2 AA Screen-Reader Live Region Announcer (`polite` & `assertive`).
 * Announces Dawn transitions, Weather changes, Villager Wishes, Emergent Events,
 * Brushfires, Cavern discoveries, and Keyboard 3D Reticle tile descriptions cleanly.
 */
export function AriaLiveAnnouncer(): JSX.Element {
  const { store } = useHud();
  const announcement = store.liveAnnouncementSignal.value;

  const politeText = announcement?.priority === 'polite' ? announcement.text : '';
  const assertiveText = announcement?.priority === 'assertive' ? announcement.text : '';

  return (
    <div class="hh-sr-only" data-testid="aria-live-announcer">
      <div role="status" aria-live="polite" aria-atomic="true">
        {politeText}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true">
        {assertiveText}
      </div>
    </div>
  );
}
