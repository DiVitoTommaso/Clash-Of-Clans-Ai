# Clash Of Clans AI

> **Work in progress.** Pull request e issue benvenute.

Progetto amatoriale che prova a capire quanto a fondo si può analizzare e simulare una partita di
Clash of Clans partendo solo da quello che un giocatore vede sullo schermo: uno screenshot.

## Cosa fa

- **Riconoscimento del villaggio** (`ml/`): da uno screenshot ricava la griglia 44×44, ogni edificio,
  trappola e muro, con un modello addestrato su migliaia di schermate vere e sintetiche.
- **Simulatore di attacco** (`sim/`): un motore di combattimento in JavaScript tarato sulla wiki
  ufficiale e su replay reali (truppe, eroi, incantesimi, trappole e difese elaborate, con i
  modificatori di Lega Leggenda/Esports).
- **Pianificatore d'attacco** ("Trissa", dentro `mappa.html`): dato un esercito, cerca dove e quando
  posizionarlo per massimizzare la distruzione — con un algoritmo evolutivo che usa il simulatore
  stesso come giudice, nessuna rete neurale per il piano, nessuna etichettatura manuale.

Tutto si tiene insieme in un'unica pagina (`mappa.html`): carichi uno screenshot, correggi i punti
dove il modello è incerto, scrivi l'esercito e lasci che calcoli il piano, con le icone di
schieramento disegnate sulla mappa.

## Avvio rapido

```powershell
python -E ml/serve.py 8766 --open --mappa
```

Serve la pagina su `http://127.0.0.1:8766/mappa`. Serve Python 3.10+ e i pacchetti in
`ml/requirements.txt` (non presente? vedi i singoli script in `ml/`, principalmente PyTorch e Pillow).

`node sim/test.js` fa girare i test del simulatore da solo, senza bisogno del riconoscitore.

## Struttura

| Cartella | Contenuto |
|---|---|
| `sim/` | Motore di combattimento (JS), dati delle unità/difese, test, documentazione sulla fedeltà (`sim/FEDELTA.md`, `sim/RICERCA.md`) |
| `ml/` | Pipeline di riconoscimento (PyTorch), server locale, script per generare scene sintetiche di addestramento |
| `icons/`, `img/` | Sprite usati dalla mappa e dagli screenshot di esempio |
| `data/` | Dataset di addestramento (le cartelle più grosse ma rigenerabili sono escluse, vedi `.gitignore`) |
| `paper/` | Scrittura in LaTeX del progetto |

Per riprendere il filo di dove sta il progetto: `RIPRENDI.md`. Per rilanciare un giro di addestramento
sul riconoscitore: `AGGIORNARE.md`.

## Allenare il riconoscitore

Serve una GPU. `ml/aggiorna.py` orchestra un giro di addestramento completo su un PC remoto via SSH
(etichettatura automatica, addestramento, confronto col modello in uso, promozione solo se migliora).
Copia `ml/pc.json.example` in `ml/pc.json` e mettici l'indirizzo del tuo PC per usarlo così com'è.

## Attenzione

Questo progetto studia le meccaniche di un gioco esistente solo da documentazione pubblica (la wiki)
e da screenshot propri, in un ambiente "clean room": nessun codice, asset o testo del gioco originale
è stato copiato. È un esercizio personale, non ha nessun legame con Supercell.
