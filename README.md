# Hollow Hearth

A cozy-spooky mobile Halloween game where you tend a crooked cabin in the autumn woods, grow ghostly crops, build lantern defenses, and survive waves of nighttime monsters.

Playable directly in any mobile or desktop browser as an installable Progressive Web App (PWA) with offline support and automatic `localStorage` saving.

## Features

- **Cabin Life-Sim & Hearth Care:** Stoke the hearth to keep Warmth *Toasty* (widens night light, speeds towers, and boosts double harvests), mend and upgrade your cabin through 4 visual tiers (*Drafty Shanty* → *Lantern Cottage* → *Witchwood Manor* → *Hearth Sanctuary*), brew cozy kitchen treats (*Pumpkin Spice Cider*, *Ghostberry Jam*, *Warding Incense*), and pet **Bramble the Black Cat** on the porch.
- **One-Tap Cozy Farming:** Clear fallen logs, mossy boulders, and wild brambles to expand your clearing, then till, plant, water, and harvest 4 Halloween crops (*Cinder Pumpkin*, *Wisp Berry*, *Bone Turnip*, and *Moonbloom*). Planting, watering, harvesting, and petting cost zero energy.
- **Base Building & Tower Defense:** Place *Briar Fences* (upgradeable to Spiked Iron), *Hearth Torches*, *Scarecrows*, and 5 upgradeable Halloween towers (*Candle Turret*, *Jack-o'-Cannon*, *Bramble Snare*, *Lantern Spire*, and *Salt-Bell Ward*) with dynamic weighted flow-field pathfinding.
- **Active Night Survival:** Defend against 6 monster types culminating in **The Hollow Stag** boss on Night 7 (and Endless Cozy Harvest mode beyond), fling **Hearth Sparks** by tapping monsters directly, and scoop dropped Ember Shards. Forgiving Dawn recovery keeps your homestead intact even if a night gets rough.
- **Atmospheric Lighting & Procedural Web Audio:** Dynamic Day → Dusk → Night → Dawn lightmap with flickering radial lantern pools, plus a zero-dependency procedural Web Audio kalimba/celesta soundtrack and tactile SFX.

## Local Development

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run full Vitest suite (including Nights 1-7 balance soak)
npm run typecheck
npm run build    # Build production bundle into dist/
npm run preview  # Preview production build locally
```
