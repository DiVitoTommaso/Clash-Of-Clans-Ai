# Per riprendere il lavoro (stato al 30/11/2026)

Riconoscimento di screenshot di villaggi di un programma proprietario ispirato a un gioco esistente, ma non è quello (griglia 44x44, TH17-19) e simulatore di attacco.

- `ml/`: riconoscitore e server (`python -E ml/serve.py 8766`, pagine `/mappa` e `/simulatore`); addestramento
  sul PC con GPU, fermo: vedi `ml/AGGIORNARE.md`.
- `sim/`: motore, dati e prove. Leggere `sim/FEDELTA.md`. Controlli: `node sim/test.js` (122/122).
- Confronti col gioco: `node sim/confronta_replay.js --robusto`, `node sim/confronta_edifici.js` (replay 1 buono;
  nel replay 2 il Duca drago sbaglia strada, causa da verificare con un altro replay).
- `sim/registra.py`: registra solo la finestra dell'emulatore; i replay li avvia l'utente.
- Prossimo passo: pianificatore che cerca l'attacco nel simulatore e pagina che mostra dove e quando toccare
  (iniziato nulla). I tocchi li fa l'utente.
