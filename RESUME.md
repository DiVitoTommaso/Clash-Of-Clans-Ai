# Resuming the work (status as of 2026-11-30)

Screenshot recognition for villages of an existing-game-inspired strategy title (44x44 grid,
TH17-19), plus an attack simulator.

- `ml/`: recognizer and server (`python -E ml/serve.py 8766`, pages `/map` and `/simulator`);
  training on the GPU machine, currently paused: see `ml/UPDATING.md`.
- `sim/`: engine, data and tests. Read `sim/FIDELITY.md`. Checks: `node sim/test.js` (122/122).
- Comparisons against the real game: `node sim/compare_replay.js --robust`,
  `node sim/compare_buildings.js` (replay 1 is good; in replay 2 the Dragon Duke takes the wrong
  path, cause still to be confirmed with another replay).
- `sim/record.py`: captures only the emulator window; the user starts the replays themselves.
- Next step: a planner that searches for the attack inside the simulator, and a page that shows
  where and when to tap (nothing started yet). The taps themselves are done by the user.
