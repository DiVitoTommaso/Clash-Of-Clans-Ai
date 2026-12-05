# Clash Of Clans AI

> **Work in progress.** Pull requests and issues are welcome.

A village-recognition and attack-planning toolkit for an existing mobile strategy game, built from
nothing but what a player sees on screen: a screenshot.

## What it does

- **Village recognition** (`ml/`): turns a screenshot into a 44×44 grid — every building, trap and
  wall — using a model trained on thousands of real and synthetic screenshots.
- **Attack simulator** (`sim/`): a combat engine in JavaScript, calibrated against the official wiki
  and real attack replays (troops, heroes, spells, traps and crafted defenses, including Legend
  League / esports modifiers).
- **Attack planner** ("Trissa", inside `map.html`): given an army, searches for where and when to
  deploy it to maximize destruction — an evolutionary algorithm that uses the simulator itself as the
  judge, with no neural network and no manual labeling involved in the planning step.

It all comes together on a single page (`map.html`): upload a screenshot, correct the few points the
model is unsure about, type in an army, and let it compute a plan — with deployment icons drawn
straight onto the map.

## Results

Numbers below are from one real training round's report (`risultati/giro_20261202_2204.json`),
measured on screenshots and wall segments **held out from training**:

| Metric | Precision | Recall |
|---|---|---|
| Building detection (screenshots) | 96% | 99.7% |
| Wall detection (screenshots) | 90% | 99.5% |
| Hand-labeled wall segments (holdout set) | 95% | 95% |

Unique building types matched on the holdout set: 413/432 (~96%). New building types (introduced by a
fresh Town Hall level) start lower until a handful of hand-cropped examples are added — see
`UPDATING.md`.

## Quick start

```powershell
python -E ml/serve.py 8766 --open --map
```

Serves the page at `http://127.0.0.1:8766/map`. Requires Python 3.10+ and the packages listed in
`ml/requirements.txt` (not present? check the individual scripts in `ml/` — mainly PyTorch and
Pillow).

`node sim/test.js` runs the simulator's own test suite standalone, no recognizer needed.

## Layout

| Folder | Contents |
|---|---|
| `sim/` | Combat engine (JS), unit/defense data, tests, fidelity notes (`sim/FIDELITY.md`, `sim/RICERCA.md`) |
| `ml/` | Recognition pipeline (PyTorch), local server, scripts to generate synthetic training scenes |
| `icons/`, `img/` | Sprites used by the map and example screenshots |
| `data/` | Training dataset (the large but regenerable folders are excluded, see `.gitignore`) |
| `paper/` | LaTeX write-up of the project |

To pick up where the project stands: `RESUME.md`. To re-run a training round on the recognizer:
`UPDATING.md`.

## Training the recognizer

Requires a GPU. `ml/update.py` orchestrates a full training round on a remote machine over SSH
(automatic labeling, training, comparison against the model in production, promotion only if it
improves). Copy `ml/pc.json.example` to `ml/pc.json` and point it at your own machine to use it as is.

## Note

This project studies an existing game's mechanics using only public documentation (the wiki) and the
author's own screenshots, in a clean-room fashion: no code, assets or text from the original game has
been copied. It is an independent effort with no affiliation to the game's publisher.
