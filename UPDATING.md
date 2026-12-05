# Updating the recognizer

## New Town Hall levels

```powershell
python ml/update.py
```

Sends code, catalog and crops to the GPU machine and starts the round:

1. downloads any missing sprites (the new levels);
2. labels the screenshots not yet labeled in `data/sites_th17`, `data/th19_real`, `data/real_raw`;
3. searches by direct template matching for buildings the model still can't find;
4. trains the detector starting from the one in production;
5. trains the wall model;
6. compares the new and old models on the same test images.

The new model is activated **only if it doesn't regress**; the previous one is kept as
`detector_previous.pt`. The report ends up in `risultati/round_<date>.json`. The map server is then
restarted.

The round takes several hours. To avoid leaving this machine on:

```powershell
python ml/update.py start
```

```powershell
python ml/update.py status
```

```powershell
python ml/update.py collect
```

To learn new Town Hall levels you also need screenshots that contain them: on the remote machine,
`fetch_sites.py` collects some.

## A building that looks very different from its sprite

If a building still isn't found (this happened with the Spiky Tower and the Squad Barracks):

1. pick a screenshot where it's clearly visible and that is **not** among the test images
   (`data/new`, `data/unseen`, the ones flagged "test" in `ml/walls_hand.json`, `ml/holdout.json`);
2. crop it, giving the outline points in pixels:

```powershell
python ml/crop.py PK data/th19_real/th19_war_1.jpg "1010,512 1030,520 1040,600 980,600"
```

3. check that the catalog entry has a `soglia_ritaglio` (start at 0.66);
4. run the round: the new crop is searched for across all images. The sheet of candidates is at
   `/work/searches/<CLASS>.jpg` on the remote machine — worth checking to tune the threshold.

## A new building

Add an entry **at the end** of `ml/catalog.json`. Note: the catalog's field names are still in
Italian in the data itself (renaming them would mean touching every script that reads the catalog,
left for a later pass) — here's what each one means:

| Field | Meaning |
|---|---|
| `codice`, `nome` | two-letter code and display name shown on the map |
| `lato` | cells occupied |
| `larghezza` | sprite width relative to the base (measured with `ml/calibrate.py`) |
| `limite` | maximum count in a village |
| `unico` | at most one |
| `nascosta` | trap the attacker doesn't see |
| `cartelle` | sprite folders under `data/spr/images/home` |
| `soglia_ritaglio`, `soglia_ricerca` | direct-matching thresholds, for real crops and for sprites respectively |

Already-known classes keep what they've learned. For the map icons: `python ml/make_icons.py`.

## Connecting to the remote machine

`ml/pc.json` (SSH options, user and address, folder). Docker Desktop must be running and the machine
must not go to sleep.
