import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useHud } from '../context.ts';
import {
  BuildingIcon,
  CavernArchIcon,
  CropIcon,
  EnemyIcon,
  JobIcon,
  WeatherStateIcon,
  WildlifeIcon,
} from '../icons/GameIcons.tsx';

type GuideTab =
  | 'biomes'
  | 'caverns'
  | 'weather'
  | 'wildlife'
  | 'crops'
  | 'jobs'
  | 'builds'
  | 'beasts';

const GUIDE_TABS: readonly { readonly id: GuideTab; readonly label: string }[] = [
  { id: 'biomes', label: 'Biomes' },
  { id: 'caverns', label: 'Caverns' },
  { id: 'weather', label: 'Weather' },
  { id: 'wildlife', label: 'Wildlife' },
  { id: 'crops', label: 'Crops' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'builds', label: 'Builds' },
  { id: 'beasts', label: 'Beasts' },
];

/**
 * Field Guide & Island Almanac.
 *
 * Rev 4.0 fix: Clean 2-row wrapped 4×2 pill grid (ZERO clipped "Beasts" chip!),
 * plus full entries for Caverns, 6-state Weather, 6 Wildlife guilds, and collision-free
 * Rev 4.0 keybindings (`[R]` Cabin Home, `[H]/[G]` Guide, `[V]` Surface<->Cavern, `[Q]/[E]` Orbit).
 */
export function FieldGuidePanel(): JSX.Element {
  const { content, callbacks } = useHud();
  const [activeTab, setActiveTab] = useState<GuideTab>('biomes');

  return (
    <div class="hh-panel-stack" data-testid="field-guide-panel">
      {/* Clean 2-Row Wrapped 4×2 Filter Grid (Zero Horizontal Clipping!) */}
      <div class="hh-guide-grid" role="tablist" aria-label="Almanac Categories">
        {GUIDE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-guide-tab={tab.id}
            aria-selected={activeTab === tab.id}
            class={activeTab === tab.id ? 'hh-guide-pill is-active' : 'hh-guide-pill'}
            onClick={() => {
              callbacks.onUiClick();
              setActiveTab(tab.id);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Controls Quick Reference */}
      <div class="hh-controls-strip">
        <span>Pan: WASD / Drag</span>
        <span>Orbit: Q / E / Right-Drag</span>
        <span>Sculpt: L</span>
        <span>Sandbox: X</span>
        <span>Home: R</span>
        <span>Caverns: V</span>
        <span>Guide: H / G</span>
        <span>Dusk: N</span>
        <span>Reticle: Alt+W</span>
      </div>

      <div class="hh-card-list">
        {activeTab === 'biomes' &&
          content.biomes
            .all()
            .filter((b) => b.id !== 'abyssal_ocean')
            .map((b) => (
              <div key={b.id} class="hh-guide-card">
                <div class="hh-card-head">
                  <span class="hh-inline-icon">
                    <span class="hh-swatch" style={{ background: b.paletteReclaimed.ground }} />
                    <strong>{b.label}</strong>
                  </span>
                  <span class="hh-tag hh-num">Crop {Math.round(b.cropGrowthMult * 100)}%</span>
                </div>
                <p class="hh-muted-note">{b.subtitle}</p>
              </div>
            ))}

        {activeTab === 'caverns' &&
          content.cavernBiomes
            .all()
            .filter((cb) => cb.walkable)
            .map((cb) => (
              <div key={cb.id} class="hh-guide-card">
                <div class="hh-card-head">
                  <span class="hh-inline-icon">
                    <CavernArchIcon size={16} />
                    <strong>{cb.label}</strong>
                  </span>
                  {cb.warmthBonus > 0 && (
                    <span class="hh-tag hh-tag--mint hh-num">+{cb.warmthBonus} Warmth</span>
                  )}
                </div>
                <p class="hh-muted-note">{cb.description}</p>
              </div>
            ))}

        {activeTab === 'weather' &&
          content.weathers.all().map((w) => (
            <div key={w.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <WeatherStateIcon weatherId={w.id} size={17} />
                  <strong>{w.label}</strong>
                </span>
                <span class="hh-tag hh-num">
                  {w.tempRangeC[0]}..{w.tempRangeC[1]}°C
                </span>
              </div>
              <p class="hh-muted-note">{w.description}</p>
            </div>
          ))}

        {activeTab === 'wildlife' &&
          content.wildlife.all().map((wl) => (
            <div key={wl.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <WildlifeIcon wildlifeId={wl.id} size={17} />
                  <strong>{wl.label}</strong>
                </span>
                <span class="hh-tag">{wl.nativeLayer === 1 ? 'Cavern & Dusk' : wl.species}</span>
              </div>
              <p class="hh-muted-note">{wl.description}</p>
            </div>
          ))}

        {activeTab === 'crops' &&
          content.crops.all().map((c) => (
            <div key={c.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <CropIcon cropId={c.id} size={17} />
                  <strong>{c.label}</strong>
                </span>
                <span class="hh-tag hh-num">
                  {c.growthDays}d · +{c.harvestEmbers} Embers
                </span>
              </div>
              <p class="hh-muted-note">{c.description}</p>
            </div>
          ))}

        {activeTab === 'jobs' &&
          content.jobs.all().map((j) => (
            <div key={j.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <JobIcon jobId={j.id} size={16} />
                  <strong>{j.label}</strong>
                </span>
                <span class="hh-tag">{j.shiftType === 'night' ? 'Night Shift' : 'Day Shift'}</span>
              </div>
              <p class="hh-muted-note">{j.dutySummary}</p>
            </div>
          ))}

        {activeTab === 'builds' &&
          content.buildings.all().map((b) => (
            <div key={b.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <BuildingIcon defId={b.id} size={16} />
                  <strong>{b.label}</strong>
                </span>
                <span class="hh-tag hh-num">
                  T{b.unlockTier} · {b.layer === 1 ? 'Cavern' : b.isBridge ? 'Stream' : 'Surface'}
                </span>
              </div>
              <p class="hh-muted-note">{b.description}</p>
            </div>
          ))}

        {activeTab === 'beasts' &&
          content.enemies.all().map((e) => (
            <div key={e.id} class="hh-guide-card">
              <div class="hh-card-head">
                <span class="hh-inline-icon">
                  <EnemyIcon enemyId={e.id} size={16} />
                  <strong>{e.label}</strong>
                </span>
                <span class="hh-tag hh-num">
                  Night {e.minNight}+ · {e.baseHp} HP
                </span>
              </div>
              <p class="hh-muted-note">{e.description}</p>
            </div>
          ))}
      </div>
    </div>
  );
}
