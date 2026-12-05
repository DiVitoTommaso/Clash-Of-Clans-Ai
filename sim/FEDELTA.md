# Simulatore di attacco: cosa fa e quanto è fedele

**Non è 1:1 con il gioco: finora è stato confrontato con un solo attacco vero, minimo.** Vita, danni, raggi e
molte regole speciali vengono da fonti pubblicate; percorsi, scelta dei bersagli e diversi tempi sono
ricostruzioni nostre. Aggiornato il 30 novembre 2026.

## Confronti con il gioco

```powershell
node sim/confronta.js
```

Tempi in secondi dallo schieramento, letti a ±0,1; distanze a circa mezza cella.

**Prove 1 e 2** (`prove/*.json`): un barbaro di livello 13 sotto un solo mortaio.

| | Prova 1: gioco | simulatore | Prova 2: gioco | simulatore |
|---|---|---|---|---|
| Si ferma sul bersaglio | 1,05 | 1,05 | 1,95 | 1,40 |
| Primo colpo | 2,05 | 2,00 | 2,90 | 2,35 |
| Il mortaio spara | 2,60 | 2,05 | 2,30 | 2,30 |
| Morte del barbaro | 4,80 | 4,20 | 4,20 | 4,45 |
| Chi lo attacca | un mortaio | lo stesso | un mortaio | lo stesso |

Corretto dopo queste prove (prima il simulatore sbagliava fino a 1,7 s):

- **primo colpo:** una cadenza intera dopo l'arrivo. Vale per le truppe senza un ritardo proprio nei file di
  gioco; **misurato solo sul barbaro**, esteso alle altre;
- **mortaio:** 1,2 s di attesa prima del primo sparo. Il valore viene dalla prova 2, quindi lì la coincidenza
  non è una verifica; nella prova 1 manca ancora mezzo secondo.

**Replay 1** (registrazione `20261130-184444`, dal secondo 38,5 al 99; attacco con draghi elettrici). Primi
secondi, con in campo solo un cucciolo di drago infuriato contro una trivella:

| | Gioco | Simulatore |
|---|---|---|
| Primo danno | 1,35 | 0,70 |
| Intervallo tra i colpi | 0,65-0,70 | 0,67 |
| Colpi per abbattere la trivella | 4 | 5 |
| Trivella distrutta | circa 3,3 | 3,35 (coincidenza: parte prima ma serve un colpo in più) |

Il cucciolo del replay è di livello 13: nei dati si arriva al 12, così come mancano drago elettrico 10 e
mastino lavico 9 (livelli del TH19).

**Replay 1, attacco intero** (`replay/replay-1.json`, 34 comandi trascritti: tempi dalla barra dell'esercito,
posizioni a occhio, equipaggiamenti veri dal registro attacchi, castello del clan vuoto).

```powershell
node sim/confronta_replay.js --robusto
```

| Secondo dal primo schieramento | 9,5 | 18,5 | 27,5 | 33,5 | 42,5 | 57,5 |
|---|---|---|---|---|---|---|
| Gioco | 9% | 27% | 39% | 42% | 52% | 62% |
| Simulatore | 12% | 22% | 36% | 45% | 57% | 70% |
| Robusto, 10° percentile | 10% | 20% | 33% | 42% | 53% | 62% |

Scarto medio 3,5 punti (5,1 con gli equipaggiamenti indovinati). Voto prudente sul finale: 63%, contro il 62%
vero: dopo i 30 secondi il simulatore resta un po' generoso con l'attaccante. Ancora ipotizzati: livello degli
equipaggiamenti (massimo) e degli edifici, draghi elettrici 10 e mastino 9 (si usano 9 e 8), uovo della fenice
(`PhoenixEgg`) mancante.

**Replay 2** (`replay/replay-2.json`: carica del Duca drago, poi Campionessa, lancia tronchi e 7 invisibilità;
56 secondi, con i dati del TH19 aggiornati):

| Secondo dal primo schieramento | 9,5 | 18,5 | 27,5 | 33,5 | 42,5 | 54,5 |
|---|---|---|---|---|---|---|
| Gioco | 7% | 10% | 17% | 19% | 24% | 30% |
| Simulatore | 6% | 10% | 16% | 18% | 25% | 26% |

Scarto medio 1,4 punti; sul replay 1, con gli stessi dati, 3,0. La percentuale di distruzione è una misura
grossolana: non dice se cadono gli stessi edifici né se muoiono le stesse unità.

**Edificio per edificio** (`macerie.py` ricava dal video quali edifici cadono; correzioni a occhio nel campo
`a_mano` del replay; mappe in `replay/confronto-*.png`).

```powershell
node sim/confronta_edifici.js --robusto
```

| | Replay 1 | Replay 2 |
|---|---|---|
| Caduti: gioco / simulatore | 53 / 55 | 25 / 21 |
| In comune (a caso ne capiterebbero) | 52 (36) | 13 (7) |
| Eroi alla fine, simulatore contro video | tutti vivi, come nel video | il Duca cade a 25 s, nel video è vivo almeno fino a 37 s |

Il primo replay è un attacco di massa in cui la direzione è obbligata: il risultato è buono. Il secondo è una
carica con un eroe solo, dove contano scelta del bersaglio e percorso: qui il simulatore **sbaglia strada**
(il Duca va verso l'alto, nel gioco resta sul lato in basso a destra) e subisce più danni. Ipotesi da verificare:
quando è solo il Duca drago attacca da lontano (i dati dicono "a distanza" senza alleati in volo, portata
sconosciuta; qui ha sempre 1,25).

Limiti della lettura dal video: l'istante di ogni caduta viene dalla percentuale (ordine dal video), quindi non
è una misura indipendente; sul replay 1 la lettura trova 53 edifici dove la percentuale ne indicherebbe 50
(il riconoscitore probabilmente non vede qualche edificio della base).

**Valutazione prudente** (`robusto.js`): lo stesso piano ripetuto facendo variare solo l'ignoto (castello del
clan, se non è noto, fra dieci composizioni scelte da noi; attesa delle difese; punti di ±1 cella e istanti di
±0,2 s). Il voto è il 10° percentile della distruzione.

## Uso

Con il server avviato, la pagina è `/simulatore` (configurazione `coc-sim` o `coc-layout`).
Si sceglie un'unità, si clicca sulla mappa (tenendo premuto si schierano più truppe), tasto destro per
spostarsi, rotella per lo zoom, barra spaziatrice per la pausa. "Carica screenshot" usa il riconoscitore.
"Rigioca" ripete gli stessi comandi agli stessi istanti: il risultato è identico.

```powershell
node sim/test.js
```

```powershell
node sim/audit.js
```

```powershell
python -E sim/build_db.py
```

Da codice: `const S = require('./sim/engine.js'), DB = require('./sim/db.js');`
`new S.Battle({objects}, DB, {attackerTH, defenderTH, defenders: {castle: [{id, count}], heroes, guardian,
townHallTroop}, spellTowerMode, craftedDefense, wardenAir})`, poi `deploy`, `deployHero`, `deploySiege`,
`deploySquad`, `cast`, `activate`, `redeploy`, `step`/`run`.

## File

| File | Contenuto |
|---|---|
| `build_db.py`, `official.json`, `wiki.json`, `db.js` | database unico delle unità |
| `engine/core.js` | battaglia, stati, danni, fiamme, comandi |
| `engine/path.js` | bersagli, percorsi, movimento |
| `engine/units.js` | attacchi, evocazioni, aure, effetti alla morte |
| `engine/defenses.js` | tutte le difese fisse |
| `engine/crafted.js` | le 12 difese create |
| `engine/spells.js` | incantesimi, zone, trappole |
| `engine/heroes.js` | eroi, 43 equipaggiamenti, famigli, assedio, squadre, difensori |
| `test.js`, `audit.js` | collaudi per meccanica; misura di danni e velocità contro i dati |
| `index.html`, `ui.js`, `make_images.py` | pagina di prova |
| `RICERCA.md` | cosa si è trovato in rete, con le fonti |

## Contenuto

49 truppe e super truppe, 9 macchine d'assedio, 6 eroi, 12 famigli, 43 equipaggiamenti, 19 incantesimi,
3 guardiani, 25 unità evocate, 47 edifici, 8 trappole, 12 difese create, 12 squadre. Le truppe temporanee
degli eventi non ci sono.

## Fonti dei numeri

| Fonte | Cosa | Data |
|---|---|---|
| Note di rilascio Supercell | TH19 (torri nuove, Eroico, squadre e loro abilità), Yeti, Smasher, gemme, strega delle rovine | 2025-2026 |
| clash-of-clans-data (dal wiki) | statistiche per livello | 6/11/2026, **prima del TH19** |
| [ClashKingAssets](https://github.com/ClashKingInc/ClashKingAssets) | vita e danni di ogni livello fino al TH19, velocità, portate, cadenze (`raw/static_data_2026_11.json`) | 17/11/2026 |
| coc.guide (file di gioco) | comportamento: rimbalzi, catene, raffiche, evocazioni, aure, tempi degli incantesimi, costanti | **25/11/2024** |
| Wiki della comunità (pagine aperte dall'utente) | Candela (`wiki.json`), conferma della Cacciatrice di eroi | 30/11/2026 |
| Guide in rete | Corona oscura, Duca drago, difensori del Municipio, Electromite | 2026 |

I livelli del TH19 vengono dai dati del 17/11/2026. Per le righe nuove (segnate `derived` nel database) vita e
danni al secondo sono quelli pubblicati; i valori secondari (aure, furia, scie, danno alla morte quando manca)
sono presi in proporzione dal livello precedente.

## Cosa è ancora stimato (da tarare)

Le costanti stanno in `S.HYPOTHESIS` nei file del motore. **Nessuna di queste è un valore del gioco.**

| Tema | Scelta attuale |
|---|---|
| Passo di calcolo | 0,05 s (il gioco non lo pubblica) |
| Bersaglio | il più economico da raggiungere tra i 3 edifici preferiti più vicini; difensori ingaggiati entro 7 celle |
| Percorsi | Dijkstra su mezze celle; un muro costa il tempo per abbatterlo |
| Primo colpo | ritardo dei file di gioco, altrimenti una cadenza intera (misurata solo sul barbaro) |
| Attesa delle difese prima del primo sparo | 1,2 s per il mortaio (due prove); nulla per le altre |
| Catene | drago elettrico 5 bersagli, super stregone 10 |
| Super barbaro / pallone a razzo | entità della spinta iniziale (le durate vengono dai file) |
| Super sgherro | portata 10 dei sei colpi lunghi |
| Strega delle rovine, fornace, lanciatori | numero o intervallo di evocazione |
| Veleno | quota applicata subito e salita; sui guardiani 30% |
| Terremoto sui muri | 10, 20, 30, 40% |
| Trappole | ritardo di scoppio; trazione del tornado |
| Mortaio e aquila | spingono solo le truppe fino a 4 posti (la distanza viene dai file) |
| Torre petardo, scagliaschegge, artiglieria TH17 | forma di scintille, cono e raggio delle fiamme |
| Soffiatore | ventaglio di 120° verso il primo bersaglio aereo |
| Difese create | portate, cadenze o raggi non pubblicati di quelle vecchie (`S.HYPOTHESIS.crafted`); soglie di Roaster, Girandola, Lancialava |
| Squadre, castello, eroi in difesa | ritmo di uscita; statistiche degli eroi senza equipaggiamento |
| Difensori del Municipio 19 | 15 barbari, 15 arcieri o 4 stregoni, al primo colpo (guide) |
| Golem meteoritico | vita e danni dei meteormiti, quando si ricompongono |
| Electromite | vita, danni e velocità copiati dallo yetimite |
| Super spaccamuro | danno ai muri anche quando viene abbattuto |
| Frantumasassi, lancia tronchi, catapulta | come si dividono i due valori di danno; durata delle fiamme (file 2024) |
| Zaino a razzo | velocità e lunghezza dello scatto |
| Yeti | dopo la soglia ufficiale, uscita in proporzione al danno |
| Equipaggiamento predefinito | due per eroe, scelti da noi |
| Druido | l'orso ha le statistiche del 2024 |

## Non simulato o semplificato

- Danno del totem all'atterraggio (non pubblicato) e l'eventuale rifacimento della molla del 2025.
- Animazioni, collisioni tra unità, la parte casuale che il gioco ha nella scelta di bersagli e posizioni.
- La regola secondo cui la strega delle rovine ignora i bonus ai soli danni.
- Il livello degli edifici: la mappa riconosciuta non lo dice, si usa il massimo del Municipio scelto
  (si può indicare per singolo oggetto con `level`).

## Cosa verificano i collaudi

`test.js` (122 controlli) controlla che ogni meccanica faccia quello che il motore dichiara.
`audit.js` misura danni al secondo e velocità contro il database (213 misure: 191 entro il 12%, 22
scostamenti voluti e spiegati nel file). **Nessuno dei due dice se il gioco vero si comporta allo stesso modo.**

## Come avvicinarlo al gioco

1. Registrare attacchi veri, cominciando con pochissime truppe, giocati dall'utente. `sim/registra.py` cattura
   la sola finestra dell'emulatore mentre è in primo piano (non clicca e non invia nulla al gioco):

```powershell
python -E sim/registra.py
```

2. Annotare cosa è stato schierato, dove e quando.
3. Rifarlo qui e confrontare quale edificio cade e a che secondo, e quando muore ogni unità.
4. Correggere una regola alla volta, aggiungendo un controllo in `test.js`.

Prove utili, una regola per volta: un barbaro contro un edificio (velocità e cadenza), un gigante davanti a un
muro con un varco (percorsi), un drago sotto una difesa aerea (danni), uno spaccamuro (danni ai muri), un
eroe con un solo equipaggiamento.
