# Aggiornare il riconoscimento

## Livelli nuovi

```powershell
python ml/aggiorna.py
```

Manda codice, catalogo e ritagli al PC con la GPU e avvia il giro:

1. scarica i disegni mancanti (i livelli nuovi);
2. etichetta gli screenshot non ancora etichettati in `data/sites_th17`, `data/th19_real`, `data/real_raw`;
3. cerca per confronto diretto gli edifici che il modello non trova ancora;
4. allena il rilevatore partendo da quello in uso;
5. allena il modello dei muri;
6. confronta nuovo e vecchio sulle stesse immagini di prova.

Il modello nuovo viene attivato **solo se non peggiora**; il precedente resta come `rilevatore_precedente.pt`.
Il rapporto finisce in `risultati/giro_<data>.json`. Poi si riavvia il server della mappa.

Il giro dura diverse ore. Per non lasciare acceso questo computer:

```powershell
python ml/aggiorna.py avvia
```

```powershell
python ml/aggiorna.py stato
```

```powershell
python ml/aggiorna.py raccogli
```

Perché impari i livelli nuovi servono anche screenshot che li contengano: sul PC, `fetch_sites.py` ne raccoglie.

## Un aspetto molto diverso dai disegni

Se un edificio continua a non essere trovato (è successo con torre spinata e caserma delle squadre):

1. scegliere uno screenshot in cui si vede bene e che **non** sia tra le immagini di prova
   (`data/nuove`, `data/mai_viste`, quelle segnate "prova" in `ml/walls_hand.json`, `ml/holdout.json`);
2. ritagliarlo, dando i punti del contorno in pixel:

```powershell
python ml/ritaglia.py PK data/th19_real/th19_war_1.jpg "1010,512 1030,520 1040,600 980,600"
```

3. controllare che nel catalogo la voce abbia `soglia_ritaglio` (si parte da 0.66);
4. lanciare il giro: il ritaglio nuovo viene cercato in tutte le immagini. Il foglio dei candidati è in
   `/work/ricerche/<CLASSE>.jpg` sul PC: conviene guardarlo per correggere la soglia.

## Un edificio nuovo

Aggiungere una voce **in fondo** a `ml/catalogo.json`:

| Campo | Significato |
|---|---|
| `codice`, `nome` | sigla di due lettere e nome mostrato nella mappa |
| `lato` | celle occupate |
| `larghezza` | larghezza del disegno rispetto alla base (si misura con `ml/calibrate.py`) |
| `limite` | quantità massima in un villaggio |
| `unico` | al massimo uno |
| `nascosta` | trappola che chi attacca non vede |
| `cartelle` | cartelle dei disegni in `data/spr/images/home` |
| `soglia_ritaglio`, `soglia_ricerca` | ricerca per confronto diretto, con ritagli veri o con i disegni |

Le classi già note conservano quanto imparato. Per le icone della mappa: `python ml/make_icons.py`.

## Collegamento al PC

`ml/pc.json` (opzioni SSH, utente e indirizzo, cartella). Docker Desktop deve essere avviato e il PC non deve
andare in sospensione.
