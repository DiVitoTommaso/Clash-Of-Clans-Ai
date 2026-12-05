# Attack simulator: what it does and how faithful it is

**It is not a 1:1 match with the real game: so far it has been checked against a single, minimal
real attack.** Health, damage, ranges and many special rules come from published sources; pathing,
target selection and several timings are our own reconstructions. Updated 2026-11-30.

## Comparisons against the real game

```powershell
node sim/compare.js
```

Times in seconds from deployment, read to ±0.1; distances to roughly half a cell.

**Tests 1 and 2** (`prove/*.json`): a level-13 Barbarian under a single Mortar.

| | Test 1: game | simulator | Test 2: game | simulator |
|---|---|---|---|---|
| Stops on target | 1.05 | 1.05 | 1.95 | 1.40 |
| First hit | 2.05 | 2.00 | 2.90 | 2.35 |
| Mortar fires | 2.60 | 2.05 | 2.30 | 2.30 |
| Barbarian dies | 4.80 | 4.20 | 4.20 | 4.45 |
| Attacked by | one Mortar | same | one Mortar | same |

Fixed after these tests (previously the simulator was off by up to 1.7 s):

- **first hit:** one full attack cycle after arrival. Applies to troops with no explicit delay in the
  game files; **measured only on the Barbarian**, extended to the others;
- **Mortar:** 1.2 s of wind-up before the first shot. The value comes from test 2, so there it's not
  an independent check; test 1 is still off by half a second.

**Replay 1** (recording `20261130-184444`, from second 38.5 to 99; Electro Dragon attack). First few
seconds, with only an enraged baby dragon on the field against a Hidden Tesla:

| | Game | Simulator |
|---|---|---|
| First damage | 1.35 | 0.70 |
| Interval between hits | 0.65-0.70 | 0.67 |
| Hits to destroy the Tesla | 4 | 5 |
| Tesla destroyed | around 3.3 | 3.35 (coincidence: it starts earlier but needs one extra hit) |

The baby dragon in the replay is level 13: the data only goes up to 12, same as the missing level-10
Electro Dragon and level-9 Lava Hound (TH19 levels).

**Replay 1, full attack** (`replay/replay-1.json`, 34 transcribed commands: timings from the army
bar, eyeballed positions, real equipment from the attack log, empty clan castle).

```powershell
node sim/compare_replay.js --robust
```

| Second since first deployment | 9.5 | 18.5 | 27.5 | 33.5 | 42.5 | 57.5 |
|---|---|---|---|---|---|---|
| Game | 9% | 27% | 39% | 42% | 52% | 62% |
| Simulator | 12% | 22% | 36% | 45% | 57% | 70% |
| Robust, 10th percentile | 10% | 20% | 33% | 42% | 53% | 62% |

Average gap 3.5 points (5.1 with guessed equipment). Conservative final score: 63%, against 62% in
the real game: past 30 seconds the simulator stays a bit generous toward the attacker. Still assumed:
equipment level (maximum) and building levels, level-10 Electro Dragon and level-9 Lava Hound (level
9 and 8 used instead), missing Phoenix egg (`PhoenixEgg`).

**Replay 2** (`replay/replay-2.json`: a Dragon Duke charge, then Champion, Log Launcher and 7
Invisibility spells; 56 seconds, with updated TH19 data):

| Second since first deployment | 9.5 | 18.5 | 27.5 | 33.5 | 42.5 | 54.5 |
|---|---|---|---|---|---|---|
| Game | 7% | 10% | 17% | 19% | 24% | 30% |
| Simulator | 6% | 10% | 16% | 18% | 25% | 26% |

Average gap 1.4 points; on replay 1, with the same data, 3.0. Destruction percentage is a coarse
measure: it doesn't say whether the same buildings fall or the same units die.

**Building by building** (`rubble.py` works out from the video which buildings fall; eyeballed
corrections in the `a_mano` field of the replay; maps in `replay/confronto-*.png`).

```powershell
node sim/compare_buildings.js --robust
```

| | Replay 1 | Replay 2 |
|---|---|---|
| Fallen: game / simulator | 53 / 55 | 25 / 21 |
| In common (random chance would give) | 52 (36) | 13 (7) |
| Heroes alive at the end, simulator vs. video | all alive, matching the video | the Dragon Duke falls at 25s, alive in the video until at least 37s |

The first replay is a mass attack where the direction is essentially forced: the result is good. The
second is a single-hero charge, where target choice and pathing matter: here the simulator **picks
the wrong path** (the Duke heads upward, while in the game it stays on the lower-right side) and
takes more damage. Hypothesis to check: when alone, the Dragon Duke attacks from range (the data says
"ranged" with no flying allies nearby, exact range unknown; here it always uses 1.25).

Limits of reading from video: the instant of each fall is derived from the destruction percentage
(ordering taken from the video), so it isn't an independent measurement; on replay 1 this reading
finds 53 buildings where the percentage would imply 50 (the recognizer probably misses a few
buildings in the base).

**Conservative scoring** (`robust.js`): the same plan repeated while varying only the unknowns (clan
castle composition, if unknown, across ten compositions we chose; defense wind-up; points off by ±1
cell and timings off by ±0.2 s). The score is the 10th percentile of destruction.

## Usage

With the server running, the page is `/simulator` (`coc-sim` or `coc-layout` configuration).
Pick a unit, click on the map (hold to deploy multiple troops), right-click to pan, wheel to zoom,
spacebar to pause. "Load screenshot" uses the recognizer. "Replay" repeats the same commands at the
same instants: the result is identical.

```powershell
node sim/test.js
```

```powershell
node sim/audit.js
```

```powershell
python -E sim/build_db.py
```

From code: `const S = require('./sim/engine.js'), DB = require('./sim/db.js');`
`new S.Battle({objects}, DB, {attackerTH, defenderTH, defenders: {castle: [{id, count}], heroes, guardian,
townHallTroop}, spellTowerMode, craftedDefense, wardenAir})`, then `deploy`, `deployHero`,
`deploySiege`, `deploySquad`, `cast`, `activate`, `redeploy`, `step`/`run`.

## Files

| File | Contents |
|---|---|
| `build_db.py`, `official.json`, `wiki.json`, `db.js` | the single unit database |
| `engine/core.js` | battle, states, damage, fire, commands |
| `engine/path.js` | targets, pathing, movement |
| `engine/units.js` | attacks, summons, auras, death effects |
| `engine/defenses.js` | all fixed defenses |
| `engine/crafted.js` | the 12 crafted defenses |
| `engine/spells.js` | spells, zones, traps |
| `engine/heroes.js` | heroes, 43 equipment pieces, pets, siege, squads, defenders |
| `test.js`, `audit.js` | per-mechanic tests; damage and speed checks against the data |
| `index.html`, `ui.js`, `make_images.py` | test page |
| `RICERCA.md` | what was found online, with sources |

## Content

49 troops and super troops, 9 siege machines, 6 heroes, 12 pets, 43 equipment pieces, 19 spells,
3 guardians, 25 summoned units, 47 buildings, 8 traps, 12 crafted defenses, 12 squads. Temporary
event troops are not included.

## Sources for the numbers

| Source | What | Date |
|---|---|---|
| Official release notes | TH19 (new towers, Heroic mode, squads and their abilities), Yeti, Smasher, gems, Headhunter | 2025-2026 |
| clash-of-clans-data (from the wiki) | per-level stats | 2026-11-06, **before TH19** |
| [ClashKingAssets](https://github.com/ClashKingInc/ClashKingAssets) | health and damage for every level up to TH19, speed, ranges, attack cycles (`raw/static_data_2026_11.json`) | 2026-11-17 |
| coc.guide (game files) | behavior: bounces, chains, bursts, summons, auras, spell timings, constants | **2024-11-25** |
| Community wiki (pages opened by the author) | Candle (`wiki.json`), confirmation of the Headhunter | 2026-11-30 |
| Online guides | Dark Crown, Dragon Duke, Town Hall defenders, Electromite | 2026 |

TH19 levels come from the 2026-11-17 data. For new rows (flagged `derived` in the database), health
and damage per second are the published values; secondary values (auras, rage, trails, death damage
when missing) are scaled proportionally from the previous level.

## What's still estimated (to be calibrated)

The constants live in `S.HYPOTHESIS` across the engine files. **None of these is an actual game
value.**

| Topic | Current choice |
|---|---|
| Simulation step | 0.05 s (not published by the game) |
| Targeting | the cheapest to reach among the 3 nearest preferred buildings; defenders engage within 7 cells |
| Pathing | Dijkstra on half-cells; a wall costs the time needed to break it |
| First hit | delay from the game files, otherwise one full attack cycle (measured only on the Barbarian) |
| Defense wind-up before first shot | 1.2 s for the Mortar (two tests); none for the others |
| Chains | Electro Dragon hits 5 targets, Super Wizard hits 10 |
| Super Barbarian / Rocket Balloon | magnitude of the initial push (durations come from the files) |
| Super Minion | range 10 on its six long-range hits |
| Headhunter, furnaces, launchers | summon count or interval |
| Poison | share applied instantly vs. ramping up; 30% on guardians |
| Earthquake on walls | 10, 20, 30, 40% |
| Traps | burst delay; tornado pull |
| Mortar and Eagle Artillery | only push troops up to 4 cells (distance comes from the files) |
| Firecracker, Multi-Gear Tower, TH17 artillery | spark shape, cone and flame radius |
| Air Blower | 120° fan toward the first air target |
| Crafted defenses | unpublished ranges, cycles or radii of the older ones (`S.HYPOTHESIS.crafted`); thresholds for the Roaster, Pinwheel, Lava Launcher |
| Squads, castle, defending heroes | deployment pace; hero stats without equipment |
| TH19 defenders | 15 Barbarians, 15 Archers or 4 Wizards, on first hit (per guides) |
| Meteor Golem | health and damage of the meteorites, when they re-form |
| Electromite | health, damage and speed copied from the Yetimite |
| Super Wall Breaker | wall damage even when destroyed |
| Boulder-smasher, Log Launcher, Catapult | how the two damage values split; flame duration (2024 files) |
| Rocket Backpack | dash speed and length |
| Yeti | past the official threshold, spawn rate proportional to damage |
| Default equipment | two per hero, chosen by us |
| Druid | the bear uses 2024 stats |

## Not simulated or simplified

- Totem landing damage (unpublished) and the possible 2025 spring rework.
- Animations, unit-to-unit collisions, the randomness the real game has in target and placement
  choice.
- The rule that the Headhunter ignores damage-only boosts.
- Building levels: the recognized map doesn't report them, so the maximum for the chosen Town Hall
  level is used (can be set per-object with `level`).

## What the tests check

`test.js` (122 checks) verifies that every mechanic does what the engine claims.
`audit.js` measures damage per second and speed against the database (213 measurements: 191 within
12%, 22 deliberate and explained deviations). **Neither one says whether the real game behaves the
same way.**

## How to bring it closer to the real game

1. Record real attacks, starting with very few troops, played by the user. `sim/record.py` captures
   only the emulator window while it's in the foreground (it doesn't click or send anything to the
   game):

```powershell
python -E sim/record.py
```

2. Note what was deployed, where and when.
3. Replay it here and compare which building falls and at what second, and when each unit dies.
4. Fix one rule at a time, adding a check to `test.js`.

Useful tests, one rule at a time: a Barbarian against a building (speed and cycle), a Giant in front
of a wall with a gap (pathing), a dragon under an air defense (damage), a Wall Breaker (wall damage),
a hero with a single equipment piece.
