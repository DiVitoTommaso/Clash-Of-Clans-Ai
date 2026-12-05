# Cosa si sa del motore di attacco di Clash of Clans

Raccolta del 29 novembre 2026. Ogni voce dice da dove viene:
**U** ufficiale (Supercell) · **D** file di dati del gioco pubblicati da terzi · **C** comunità (guide, wiki) ·
**?** non trovato o ipotesi nostra.

## Fonti

| Sigla | Fonte | Aggiornata a |
|---|---|---|
| U19 | [Note di rilascio "The Clash of Titans"](https://supercell.com/en/games/clashofclans/blog/release-notes/the-clash-of-titans-update-is-rolling-out/) | 16/11/2026 |
| D-king | [ClashKingAssets, `static_data.json`](https://github.com/webbywisp/ClashKingAssets) | 23/09/2026 |
| D-pkg | [clash-of-clans-data](https://github.com/chiefpansancolt/clash-of-clans-data) (MIT, dal wiki) | 06/11/2026 (prima del TH19) |
| D-guide | [coc.guide, `/static/json`](https://coc.guide) | **25/11/2024: vecchia di due anni** |
| C | [Goblins Farm](https://goblinsfarm.com/wiki/mechanics/troop-targeting-and-ai.html), [The Click](https://www.theclick.gg/clash-of-clans-spiky-tower/), [TH19 Hub](https://th19.site/new-defenses/) e altre guide trovate con la ricerca | varie |

Non letti perché il sito rifiuta l'accesso automatico: wiki Fandom (HTTP 402) e il preprint
202601.2386 sui percorsi (HTTP 403). Il preprint comunque dichiara che l'implementazione vera è proprietaria.

## Tempo di calcolo

**Nessuna fonte** sul passo di simulazione ("tick rate") né su come il gioco calcola la battaglia (?).
Il nostro passo di 0,05 s è una scelta. Nei file compare `ADJUST_END_SUBTICK_USE_CURRENT_TIME` (D-guide),
che suggerisce passi e sotto-passi ma non ne dà la durata.

## Unità di misura (D)

- Distanze nei file: **100 = 1 cella** (es. mortaio: portata 1100, esplosione 150).
- Velocità interne: 100 = 1 cella al secondo; il numero mostrato in gioco è circa 8 per cella/s (C).
- Tempi in millisecondi.
- I bilanciamenti cambiano i numeri: barbaro 200 nel 2024, 220 nel 2026. Per velocità e portate vale D-king.

## Costanti del motore (D-guide, `globals.json`, nov. 2024)

I nomi sono chiari, **il modo esatto in cui vengono usate no**.

| Costante | Valore | Nel simulatore |
|---|---|---|
| ATTACK_LENGTH_SEC / ATTACK_PREPARATION_LENGTH_SEC | 180 / 30 | 180 s |
| HIDDEN_BUILDING_APPEAR_DESTRUCTION_PERCENTAGE | 50 | usata (tesla) |
| TARGET_LIST_SIZE / MAX_TARGET_LIST_SIZE | 3 / 6 | 3 bersagli candidati (?) |
| WALL_COST_BASE | 1000 | no |
| EXTRA_TARGET_PATH_COST_PENALTY | 5 | no |
| BLOCKED / MAYBE_BLOCKED_ATTACK_POSITION_PENALTY | 6 / 4 | no |
| FORGET_TARGET_TIME | 6000 | no |
| FORCE_NEW_TARGET (default / tesla / salto) MAX_NOISE | 800 / 400 / 100 | no |
| CASTLE_DEFENDER_SEARCH_RADIUS / CLAN_CASTLE_RADIUS | 9 / 13 | no (castello assente) |
| ALLIANCE_ALERT_RADIUS | 700 | no |
| WALL_BREAKER_SMART_RADIUS / CNT_LIMIT / RETARGET_LIMIT | 2500 / 30 / 2000 | no |
| MOVEMENT_OVERRIDE_COOLDOWN_MS | 1000 | no |
| UNDERGROUND_UNIT_GROUND_SPEED_PERCENTAGE | 70 | no |
| MINER_HIDE_TIME (+ casuale) | 1000 (+250) | no |
| HERO_RAGE_SPEED_MULTIPLIER | 50 | no (eroi assenti) |
| USE_HEAT_MAP_IN_ATTACK_POSITION_SELECTION | vero | no |

Ci sono parametri con rumore casuale: il gioco non è del tutto deducibile dalle sole regole.

## Campi disponibili per ogni unità (D-guide)

- Truppe: `Speed, AttackRange, AttackSpeed, DamageRadius, NewTargetAttackDelay, BurstCount, BurstDelay,
  PreferedTargetBuildingClass, PreferedTargetDamageMod, IsFlying, IsJumper, IsUnderground, TargetGroups*,
  ChainAttack*, Penetrating*, DieDamage*`.
- Difese: `AttackRange, MinAttackRange, AttackSpeed, DamageRadius, Projectile, BurstCount, BurstDelay,
  TriggerRadius, PushBack, NewTargetAttackDelay, TargetGroupsRadius`.
- Trappole: `TriggerRadius, DamageRadius, Damage, EjectHousingLimit, ThrowDistance, SpawnInitialDelayMs`.
- Incantesimi: `Radius, NumberOfHits, TimeBetweenHitsMS, DeployTimeMS, ChargingTimeMS, HitTimeMS,
  FreezeTimeMS, JumpBoostMS`.
- Proiettili: `Speed`.

Esempi (2024): mulinello della molla fino a 18 posti; bomba aerea innesco 4, esplosione 3; gelo raggio 3,5,
5,5 s; salto raggio 3,5; invisibilità raggio 4, 18 impulsi ogni 0,25 s. Gli incantesimi hanno circa
0,8 s di lancio e 0,3 s di carica prima dell'effetto: **non ancora simulati**.

## Comportamento delle truppe (C, non verificato)

- Senza preferenza si va sull'edificio valido più vicino; finiti quelli preferiti si torna a quella regola.
- Le guide parlano di una "regola dei tre più vicini" e di posizioni di attacco scelte con un po' di caso.
- Si rompe un muro quando blocca la strada e il giro sarebbe molto più lungo (soglia non pubblicata).
- Spaccamuro: punta l'edificio protetto più vicino; secondo il wiki ungherese ignora muri con meno di tre
  segmenti; dal 2020 risente dell'incantesimo salto. Danno x40 sui muri (D).
- Tesla: innesco indicato come 5 o 6 celle (fonti discordi).
- Molla: un rifacimento annunciato nell'agosto 2025 le farebbe colpire una sola truppa, la più ingombrante.
  Non verificato se sia in gioco: **non applicato**.

## Municipio 19 (U19)

| Cosa | Valori | Nel simulatore |
|---|---|---|
| Torre spinata (2) | PV 5959 / 6363; si sveglia a 11 celle, attiva dopo 1 s; restituisce 6% / 9% dei PV massimi dell'attaccante a ogni colpo **che riceve** (C per questo dettaglio); mischia, proiettili e area sì, incantesimi e abilità no; non sul colpo finale; il gelo non la ferma | sì |
| Torre petardo (2) | portata 10; 483 / 501 per razzo ogni 1,8 s; scintille fino a 365 / 385; PV 6500 / 6700; aria e terra | sì; raggio dell'esplosione (1) e forma delle scintille (3 x 3 celle) sono ipotesi (?) |
| Incantesimo Eroico | raggio 5; 9,75-12,75 s; -34..40% di danni subiti; velocità +5..8 (+2..4 a eroi, famigli e truppe che puntano gli edifici); muri attraversabili; dura 1 s dopo l'uscita; non si somma a furia e rapidità | sì, livello 4 |
| Muri | 350, fino a 150 al livello 20; PV non pubblicati | quantità sì |
| Difese | quinta difesa aerea; decima molla; santuario del guardiano | no |
| Truppe del Municipio | barbari, arcieri o stregoni escono a difenderlo | no |

### Squadre (Squad Barracks, U19)

| Squadra (TH) | Composizione | Posti | Abilità (base / liv. 3) |
|---|---|---|---|
| Barch (8) | 15 barbari, 15 arcieri | 15 | resistenza all'area 6 / 5 |
| Giganti e stregoni (9) | 3 + 5 | 25 | resistenza all'area 5 / 4 |
| Spaccamuro (10) | 5 | 8 | invisibili all'inizio 3 / 4 s |
| Sgherri (11) | 8 | 12 | resistenza all'area 3 / 2 |
| Mongolfiere (12) | 4 | 16 | trappole -15 / -20% |
| Golem e streghe (13) | 1 + 4 | 55 | resistenza all'area 3 / 2 |
| Domatori (14) | 12 | 48 | trappole -30 / -40% |
| Minatori (15) | 10 | 48 | trappole -30 / -40% |
| Guaritrici (16) | 1 mongolfiera, 5 guaritrici | 70 | invulnerabili all'inizio 2 / 3 s |
| P.E.K.K.A e titano (17) | 1 + 1 | 46 (44) | bersaglio comune |
| Draghi (18) | 2 draghi, 2 cavalcadraghi | 85 | invulnerabili all'inizio 2 / 3 s |
| Cuccioli di drago (19) | 3 | 26 (24) | furia propria |

"Resistenza all'area N": un colpo ad area prende al massimo N membri della squadra.

## Aggiunte del 30 novembre 2026

| Cosa | Valore | Fonte |
|---|---|---|
| Resa di più guaritrici sullo stesso ferito | 100, 100, 90, 90, 70, 40, 10, 0% | D-guide, `HEAL_STACK_PERCENT` |
| Furia sugli eroi | metà | D-guide, `HERO_RAGE_MULTIPLIER` |
| Minatore | 1 s allo scoperto prima di scavare | D-guide, `MINER_HIDE_TIME` |
| Tomo eterno | un'unica vampata, raggio 9 | D-guide, incantesimo `Shield` |
| Sfera oscura | proiettile penetrante, raggio 5, 12,5 celle/s | D-guide |
| Yeti / super yeti | primi yetimiti dopo 1200 / 800 danni | U19 |
| Gemme del Gran custode | al massimo 260 posti | U19 |
| Squadre | abilità dal livello 2; sotto il TH19 sono al livello 1 | U19 |
| Smasher al TH19 | fino al livello 10: +1000 PV e +50 danni/s per livello | U19 |
| Golem meteoritico | i meteormiti scavalcano i muri e si ricompongono; i cloni no | [evento Cosmic Rock](https://supercell.com/en/games/clashofclans/blog/news/cosmic-rock-medal-event) |
| Candela | sei fiamme divise tra i più vicini; 4 e poi 3, dal primo schieramento | wiki (pagina aperta dall'utente) |
| Cacciatrice di eroi | portata 9,5, 0,6 s, veleno 3 s da incantesimo di livello 3-12 | wiki (pagina aperta dall'utente), conferma |
| Corona oscura | tre scatti, uno ogni 60 posti caduti | C |
| Duca drago | senza alleati in volo entro 6: danni +100%, cadenza +50%, trappole -20% | C |
| Difensori del Municipio 19 | 15 barbari, 15 arcieri o 4 stregoni | C, quantità provvisorie |
| Electromite | uno ogni 400 danni, catena di 3 | C |

Il wiki Fandom rifiuta l'accesso automatico: si usa solo ciò che l'utente apre di persona.

## Verifica del 30 novembre 2026 (sera): le 11 unità senza parametri

`missing.txt` non vuol dire "statistiche mancanti": vuol dire che coc.guide (fermo al 25/11/2024) non ha il
comportamento di quell'unità, perché è più recente. Vita, danni, velocità e portate per queste 11 unità
**arrivano già correttamente** da `raw/` (pkg/king, aggiornati) e sono finiti in `db.js` da soli, prima ancora di
questa verifica.

Oggi li ho confrontati uno per uno con la pagina del wiki Fandom di ciascuna unità (C, pagine aperte di persona
dall'utente nel browser il 30/11/2026: la wiki rifiuta l'accesso automatico, qui ha funzionato perché l'utente
l'ha aperta lui). La tabella statistiche del wiki è copiata dalla schermata di gioco, quindi vale come il dato
in gioco stesso, non una stima della comunità.

| Unità | Confronto con `db.js` | Novità |
|---|---|---|
| Super spaccaghiaccio (super-yeti) | vita/danni/cadenza/velocità/portata tutti uguali | Electromite dopo 800 danni poi ogni 400: confermato |
| Golem meteoritico | tutto uguale (4 livelli, prima versione temporanea con 13) | moltiplicatore muri **5x** (non 10x come in una vecchia patch), ferita ad area terra+aria; ogni Meteormite nasce con metà vita del Golem al momento dello spacco; non si fondono i Meteormite di cloni o Castello del clan diversi |
| Fornace | tutto uguale; stats del Firemite trovate: danno 50-80, vita a seconda di attacco/difesa 100-325 sopra, portata 2,5, raggio di scoppio 0,8, fiamma 10 s | il tempo di generazione dei Firemite è fisso, non legato ai PV della Fornace |
| Strega delle rovine | tutto uguale (5 livelli, non più 4: il 31/8/2026 il limite è salito da 8 a 10 Cavalieri) | in difesa attacca da sola, danno bassissimo (25-29), ignora le macerie nemiche |
| Cavaliere delle rovine | tutto uguale (5 livelli); moltiplicatore muri **3x** | nasce già alla vita piena della Strega che l'ha generato, non da quella del rottame |
| Carro alato (sky-wagon) | tutto uguale; "danno al secondo" 1-4 è reale, il gioco lo nasconde apposta (lo dice la pagina) | ordine di uscita truppe per spazio e per un ID interno: Mongolfiera prima del Drago (stesso spazio), ecc. |
| Lanciatruppe | tutto uguale | stessa regola di ordine d'uscita del carro alato |
| **Duca drago** | vita/danni/velocità/cadenza uguali; **portata 1,25 era sbagliata, corretto a 0,3** (vedi sotto) | Furia solitaria: raggio 6 celle, +100% danno, +50% cadenza, trappole -20% (sceso da 40% il 14/7/2026, da 50% all'origine); è sempre corpo a corpo, non spara da lontano |
| Corvo goloso (greedy-raven) | tutto uguale | danno x5 su edifici risorsa, raggio 8 celle, bersaglio solo risorse finché l'eroe abbinato è in piedi |
| Sneezy | tutto uguale; stats del Booger trovate: vita 1100-2000, danno 105-150, velocità 16, cadenza 1 s, non attiva trappole né il Castello del clan | diventa un'arma a corto raggio (bersaglio difese) solo dopo che l'eroe abbinato cade; +1% danno permanente da quel momento (dura 300 s, più di una battaglia) |
| Uovo della fenice | **non esiste come unità separata**: è lo stato "uovo" del famiglio Fenice già presente (invulnerabile e non puntabile, ma fa scattare le trappole aeree) | — |

### Corretto in `wiki.json`

`heroes.dragon-duke.range`: da 1,25 a 0,3. Il valore vecchio veniva da un campo del database di terzi che non
corrisponde alla portata mostrata in gioco; la schermata statistiche dice chiaramente 0,3 celle, sempre
mischia. `engine/heroes.js` già faceva bene la Furia solitaria (cambia solo danno e cadenza, non la portata):
il motore era giusto, il dato no.

Dopo la correzione: `test.js` 122/122, `audit.js` 191/213 entro il 12% (uguale a prima). Sul replay 2 (dove
prima "sbagliava strada"): edifici in comune 13→17 su 25 del gioco (sovrapposizione 52%→61%), ma il Duca ora
cade prima (20,2 s contro i precedenti 25 s stimati; nel video resta in piedi oltre i 37 s): corretta parte
del percorso, non ancora la sopravvivenza. Resta da capire se in mischia pura debba anche scegliere un
bersaglio più vicino invece di spingersi verso l'alto.

### Ancora da sapere (comportamento, non statistiche)

Nessuna di queste 11 unità ha, nei file di coc.guide, i campi di comportamento fine (ritardo prima del primo
colpo, raggio di aggro, rumore sulla scelta del bersaglio). Le descrizioni testuali del wiki (non misurabili)
dicono: la Strega delle rovine ignora le macerie dietro muri chiusi e quelle invisibili/ricoperte; il Cavaliere
delle rovine e il Super spaccaghiaccio seguono la stessa regola "più vicino, salvo truppe del Castello/eroi/
scheletri delle trappole nei dintorni" di quasi tutte le truppe non pensanti; il carro alato punta le difese
(non le truppe) a differenza del lanciatruppe.

## Rivalidazione di tutte le difese, trappole e difese create (30 novembre 2026, notte)

Su richiesta esplicita, confronto voce per voce col wiki (pagine aperte di persona dall'utente nel browser,
quindi fonte C ma dalla schermata statistiche in gioco) di tutte le difese del villaggio, le 8 trappole e un
campione delle difese create. Dove non segnato, il confronto ha dato **lo stesso valore già in `db.js`**
(vita, danni, portata, cadenza): Cannone, Torre arciere, Mortaio (tranne la zona morta), Difesa aerea, Torre
stregone, Tesla nascosta, Torre bombe, Arco X, Torre infernale, Soffiatore, Artiglieria aquila, Scagliaschegge,
Torre incantesimi (tutti i 4 modi), Monolito, Torre multi-arciere, Torre della vendetta, Mina cercatrice,
Trappola tornado. Sono quindi affidabili quanto lo erano già (fonte D-king, aggiornata al 17/11/2026).

**Corretto** (vecchio valore → nuovo, con fonte):

| Dove | Prima | Dopo |
|---|---|---|
| Mortaio, zona morta | nessuna (minRange assente) | 4 celle (il wiki lo dice in due punti: tabella "Range 4-11" e testo) |
| Duca drago, portata | 1,25 (campo del repo di terzi) | 0,3, sempre mischia (schermata di gioco) |
| Cannone a rimbalzo, danno in catena lv.5 (TH19) | 230,72 (preso per proporzione) | 246,4 |
| Torre multi-ingranaggio, modo rapido lv.4 (TH19) | dps 782,82 / colpo 187,88 (proporzione) | dps 770 / colpo 184 |
| **Torre petardo**, meccanismo | colpo singolo + scintille fisse (385) in un cono 3x3 dietro il bersaglio (ipotesi) | **stesso meccanismo dello Scagliaschegge**: colpo pieno entro 1 cella, poi cono 90° da 1 a 5 celle a scendere da 385 a 200 (TH19 lv.2). `engine/defenses.js`: `KIND.FC` da `'splash'` a `'scatter'`. Aggiornato anche `test.js` (il valore "scintille" atteso era quello vecchio, sbagliato) |
| Super torre stregone, salto della catena | 3 celle (riserva del motore, campo assente) | 4 celle |
| Costruttore difensore (Capanna costruttore), velocità | 3,5 (= "28" vecchio) | 2,5 (= "20", ridotta dal gioco il 28/1/2025; il motore non l'aveva aggiornata) |
| Trappola scheletrica, scheletri al lv.6 (TH19) | 5 (preso per proporzione dal lv.5) | 6 |
| Scheletro di trappola (terra e aria), livello 2 | assente (si usava sempre il livello 1, anche dal TH18 in su) | aggiunto: vita 45, dps 30, colpo 21 |
| Scheletro di trappola in aria, portata | assente (valore di riserva del motore) | 0,4 celle (mischia, come quello a terra) |
| Roaster (difesa creata), portata | 8 | 10 |
| Roaster, modulo Danno | 50→95 su 10 livelli | 85→135 (quasi doppio ai primi livelli) |
| Roaster, modulo Raffica | 6→15 colpi | 8→17 colpi |

Non toccato: la cadenza della raffica del Roaster resta stimata (0,15 s) — **il wiki stesso segna il suo valore
con un punto interrogativo** ("0,25?s"), quindi non è una fonte più solida dell'ipotesi che c'era.

Dopo ogni correzione: `python -E build_db.py`, poi `node test.js` (122/122) e `node audit.js` (191/213 entro il
12%, invariato). Non ancora riguardate: le altre 11 difese create (il campione fatto, Roaster, aveva due errori
su tre numeri pubblicati — probabile che altre ne abbiano) e le 49 truppe, 19 incantesimi, 43 equipaggiamenti,
12 famigli, 6 eroi, le 12 squadre: lì il controllo pagina per pagina non è ancora cominciato.

## Ricerca sugli internals del motore (30 novembre 2026, notte): nessuna novità

Cercato a fondo (forum di datamining, repository di server emulatori non ufficiali, blog di reverse
engineering, il preprint già escluso) per passo di simulazione, formula di percorso, regola dei bersagli e il
significato combinato di `FORCE_NEW_TARGET_MAX_NOISE`, `EXTRA_TARGET_PATH_COST_PENALTY`,
`BLOCKED_ATTACK_POSITION_PENALTY`, `WALL_COST_BASE`. Risultato: **niente di nuovo, nessuna di queste è
confermabile.**

- Passo di simulazione: nessuna fonte, nemmeno indiretta (Clash Royale usa comandi con marca temporale, ma non
  dice nulla sul passo di Clash of Clans).
- Percorso: solo il preprint 202601.2386 (quello con HTTP 403), che è **modellazione comportamentale degli
  autori**, non codice decompilato: testato sulle loro mappe, non sul gioco vero. Non va preso come fonte più
  solida di un'ipotesi della comunità.
- Soglia di muri del spaccamuro (3 segmenti): le fonti si contraddicono anche tra loro (2 o 3 secondo guide
  diverse) - non è un dato solido nemmeno a livello di guida.
- Bersaglio "3 più vicini": anche la comunità (discussioni Reddit) ammette di non aver mai letto i numeri
  reali da nessuna parte.
- Repository di server non ufficiali trovati (Ultrapowa Clash Server, JavaClash) implementano il protocollo di
  rete per client vecchi, non la logica di battaglia: nessuna formula di percorso o bersaglio dentro.

Non toccare le voci "stimato" in `FIDELITY.md` per questo: nessun risultato qui sale sopra quello che c'è già.
Serve solo a non ripetere la stessa ricerca in futuro.

## Rivalidazione delle 12 difese create (30/11/2026, notte): trovati errori veri

Controllate una per una sul wiki tutte le difese create (crafting station): air-bombs, bomb-hive, cake-a-pult,
crusher-mortar, flame-spinner, hero-bell, hero-hunter, hook-tower, hot-candle, lava-launcher, light-beam, roaster.
Prima di iniziare, trovato e corretto un bug non legato al wiki: `wiki.json` aveva due chiavi `"crafted"`
duplicate, quindi la correzione di `hot-candle` (secondDecay) scritta per prima veniva silenziosamente scartata
dal parsing JSON (tiene solo l'ultima chiave) e non arrivava mai al database. Unite in una sola chiave.

Errori veri trovati e corretti (oltre a vari raggi/cadenze solo stimati, ora confermati dal wiki):
- **lava-launcher**: dati del repo di terzi fermi a prima di DUE bilanciamenti (27/3 e 26/5/2026): vita, danno
  e portata tutti sbagliati di uno scalino. Inoltre il modulo "Damage" è danno al SECONDO, non al colpo (come
  crusher-mortar e hero-hunter): il motore lo usava come se fosse già il danno di un colpo, quindi il colpo
  diretto faceva 7 volte meno del vero (72 invece di 504 al livello 1). Cadenza vera 7s, non 2s stimato; zona
  morta di 6 celle non modellata (mancava del tutto).
- **light-beam**: bug simmetrico e più grosso. Il modulo "Damage" del repo di terzi era il valore MINIMO del
  danno (a portata massima), non il massimo (a bersaglio vicino): il motore applica già una dissolvenza con la
  distanza sopra al valore letto, quindi partiva dal minimo e lo riduceva ancora, arrivando a quasi 1/3 del
  danno vero a bersaglio vicino. Corretto usando il massimo come base; dissolvenza ricavata esatta dal rapporto
  minimo/massimo del wiki (0,7, non 0,6 stimato).
- **crusher-mortar**: cadenza stimata 4s contro gli 1,8s veri (sparava la metà delle volte); portata e zona
  morta sbagliate (10/3 invece di 9/2,5); stesso bug del modulo "Damage" in danno-al-secondo invece che
  danno-al-colpo; rimbalzi 3 (non 2, dal testo del wiki).
- **hook-tower**: mancava del tutto la zona morta (4 celle); portata reale 15, non 10.
- **flame-spinner**: portata reale 8 (non 6 stimato), cadenza ~0,25s (non 0,15s). Trovata anche una meccanica
  non modellata: il wiki descrive una girandola che spara a raffiche (modulo "Burst Fire", già nel database ma
  inutilizzato da questa difesa) e poi si ferma 4 secondi, mentre nel motore gira senza mai fermarsi. Non
  corretto (richiede gestire le pause, non solo un dato): lasciato come nota per chi riprenderà il motore.
- **bomb-hive**: cadenza 1s confermata (non 1,5s stimato). Altra meccanica non modellata: il wiki dice che
  l'Alveare spara sempre, anche senza bersagli in portata, in un ciclo FISSO di 4 direzioni diagonali
  (SE-SO-NO-NE), senza scegliere un bersaglio; il motore invece sceglie un bersaglio con la logica normale
  delle difese e spara dritto verso di lui. Non corretto, stessa ragione di sopra.
- **air-bombs** (quella della crafting station, rimossa dal 31/7/2026): dati del repo di terzi fermi a prima
  del bilanciamento del 26/5/2026: portata 9 invece di 11, nessuna area d'impatto impostata, cadenza e danno
  sfalsati di un livello.
- **cake-a-pult, hero-bell, hero-hunter, hot-candle, roaster**: già corretti o confermati, nessun cambiamento
  di meccanica necessario (hero-hunter aveva già il trattamento corretto per il modulo "Damage" come
  danno-al-secondo, preso a modello per lava-launcher e crusher-mortar).

In generale: quando un modulo si chiama "Damage" nei dati del repo di terzi, **non è garantito** che sia il
danno-al-colpo; per candela, cacciatrice, mortaio frantumatore e lancialava è danno-al-secondo. Vale la pena
controllare con la stessa logica (confronto diretto col "Damage per Hit" del wiki) ogni volta che si aggiunge
o si rivede una difesa creata.

Collaudato dopo ogni correzione: `test.js` sempre 122/122 (un test si è rotto per via della nuova zona morta del
lancialava — bersaglio del test troppo vicino al centro — corretto spostando il bersaglio di prova), `audit.js`
sempre invariato (213 misure, 191 entro il 12%, 22 differenze spiegate, 0 da guardare).

## Rivalidazione eroi, incantesimi e un famiglio (30/11/2026, notte): un bug sistematico

Cercata sul wiki ogni voce del database segnata `"derived": true` (valore preso per proporzione invece che da
una fonte reale) nei 6 eroi, in 5 dei 6 incantesimi che l'avevano, e nel famiglio Gelatina Furiosa (unico pet
con righe `derived`).

Trovato uno schema che si ripete identico su **tutti e 6 gli eroi**: quando il gioco aggiunge nuovi livelli
in cima (es. TH19 sblocca livelli 111-115 per Re Barbaro), il recupero vita della furia/abilità viene preso per
proporzione dal livello precedente per TUTTI i nuovi livelli, ma nel gioco vero resta uguale per un po' e poi
sale di scatto solo all'ULTIMO livello nuovo. Corretto per Re Barbaro (111-114: 3250, 115: 3400, non 3100
fisso), Regina degli Arcieri (115: 460, non 445), Costruttore Supremo/Grand Warden (90: 295, non 285),
Principe dei Famigli (100: 1100, non 1050), Campione Reale (60: 1600, non 1500), Duca Drago (30: 5000, non
4750). Vita, danno al secondo e danno al colpo erano invece già tutti esatti su tutti e 6.

Incantesimi: rapidità livello 8 (TH19) aveva l'aumento di velocità preso per proporzione (56 invece di 60);
cura livello 13 aveva guarigione totale e guarigione sugli eroi rimaste identiche al livello 12 invece di
salire (3485/1916.75, non 3075/1691.25); veleno livello 13 aveva le percentuali di rallentamento e di riduzione
della cadenza sbagliate di un punto (53%/75%, non 52%/74%); totem livello 5 (nuovo, 16/11/2026) aveva la vita
del totem sbagliata (14000, non 13000 per proporzione); fulmine livello 14 era già giusto (760, solo da togliere
il flag). Gelatina furiosa (famiglio): durata del lavaggio del cervello al livello 15 sbagliata (40s, non 35s
per proporzione); vita e danni già giusti.

Un test (`furia: più danni e più velocità...`) si è rotto non per colpa del dato corretto ma perché girava a
TH18 di default, che non sblocca l'ultimo livello (l'8°) della rapidità: con la correzione il test confrontava
il livello sbagliato del database (l'ultimo in assoluto, l'8°) con quello davvero usato in battaglia a TH18 (il
7°). Corretto facendo girare quel test a TH19, dove il livello più alto è davvero raggiungibile.

Non ancora controllate: le decine di truppe, le evocazioni e i pet con righe `derived` (quasi tutte le truppe
"super" ai loro primi livelli, e il livello massimo TH19 di molte truppe base) - sono circa 150 righe in tutto,
troppe per una sola sessione. Lista completa ottenibile filtrando `db.js` per `"derived":true`.

## Rivalidazione di truppe e super-truppe (30/11/2026, notte): da 150 a 65 righe stimate

Controllate sul wiki tutte le 30 truppe base e la macchina d'assedio Lanciafiamme con una riga "stimata" al
livello massimo TH19, e tutte le 15 super-truppe con più righe stimate ai primi livelli.

**Truppe base**: quasi tutte già esatte (bastava togliere il flag), tranne:
- **elettro-titano**: l'aura (danno all'area intorno, non il colpo diretto) era presa per proporzione e
  sbagliata (162.5/65 contro i 166.67/66.67 calcolati).
- **cavaliere delle radici**: il danno ai muri era preso per proporzione come se crescesse coi livelli, ma il
  wiki mostra che è FISSO (10000/4000) a tutti i livelli.
- **drago elettrico**: il danno alla morte (un fulmine che colpisce più bersagli) era preso per proporzione
  (145 contro i 155 del wiki); il wiki lo descrive come "155 x6" (6 fulmini da 155), un dettaglio ("x6", forse
  un limite di 6 bersagli) non modellato nel motore.
- **drago di ghiaccio**: i cuccioli generati alla morte erano sottostimati (16/13 contro i 18/14 veri).
- **cacciatore di teste**: quattro valori su sei presi per proporzione ed errati (danno sugli eroi, veleno
  massimo, rallentamento, riduzione cadenza).
- **druido**: la guarigione sugli eroi era presa per proporzione ed errata (143.75 contro 150; quella sulle
  truppe normali era già giusta).
- **strega delle rovine**: il livello del cavaliere evocato era sbagliato di uno (4 invece di 5).
- **lanciafiamme** (macchina d'assedio): tre valori su cinque presi per proporzione ed errati (danno al colpo,
  danno massimo di fuoco, durata della pozza).

**Super-truppe**: qui la sorpresa è che quasi tutte seguono una progressione lineare pulita, confermata esatta
dal wiki quasi ovunque (Super Barbaro, Super Arciere, Super Gigante, Lanciarazzi, Super Yeti, Super Minion,
Super Valchiria, Super Strega, Super Bowler: tutti i livelli già corretti, bastava solo il flag). Due errori
veri però:
- **Super Spaccamuro**: al livello più alto (TH19) il danno alla morte era rimasto uguale al livello
  precedente (413) invece di salire a 438.
- **Super Mago**: stesso problema sul danno in catena al livello più alto (268 invece di 292).
- **Super Minatore**: il danno dopo 1,5s e dopo 3s di scavo al livello più alto era leggermente sbagliato
  (548.49/795.85 contro 545/785).
- **Super Spaccamuro delle rovine (Super Hog Rider)**: due livelli di fila (7 e 8) avevano il danno preso per
  proporzione troppo alto di 10 (190/210 invece di 180/200).
- **Coboldo Furtivo (Sneaky Goblin)**: stesso schema, solo i livelli medi erano verificabili e giusti; i primi
  due restano stimati perché la progressione non è uniforme nemmeno nel tratto confermato.

**Un caso lasciato aperto, non risolto**: il **Super Drago** ha un disallineamento sistematico su OGNI
livello (non solo quelli "stimati"): il danno al colpo nel database è sempre il 5-5,5% più alto di quello del
wiki, mentre il danno al secondo è quasi giusto (sotto l'1%). Sembra un problema nella cadenza di fuoco
assunta per la sua raffica (10 colpi ogni 0,192s), non un errore dei dati per livello: non toccato perché
cambiarlo a caso avrebbe potuto rompere l'equilibrio fra danno al secondo e danno al colpo senza una base
solida per scegliere il valore giusto. Segnalato per chi riprenderà il motore.

Un'altra cosa scoperta per inciso: molte super-truppe hanno uno sfasamento di 3-4 livelli fra la numerazione
interna del database (parte da dove si sblocca la truppa base) e quella del wiki (parte dal primo livello
della super-truppa quando è stata introdotta): non è un errore, è solo un'indicizzazione diversa, ma va
tenuto a mente se si confrontano a mano i numeri.

Restano stimate circa 65 righe (erano 150): quasi tutte sono i primi 1-6 livelli delle super-truppe, che il
wiki non mostra più (le pagine attuali partono dal livello minimo oggi raggiungibile, più alto di quello di
introduzione). Non derivabili con sicurezza senza una fonte che mostri quei livelli iniziali.

Collaudato dopo ogni correzione: `test.js` sempre 122/122, `audit.js` sempre invariato (213 misure, 191 entro
il 12%, 22 differenze spiegate, 0 da guardare).

## Equipaggiamenti (30/11/2026, notte): tutti i 41 controllati, pochi errori isolati

Controllati uno per uno, su tutta la loro gamma di livelli (18 o 27 secondo il tipo), tutti i 41
equipaggiamenti. La stragrande maggioranza era già perfetta (nessuna riga "stimata": gli equipaggiamenti,
diversamente dalle truppe, non hanno mai bisogno di estrapolazione perché le fonti del repo di terzi li
riportano già completi). Tre errori isolati trovati e corretti:
- **Freccia gigante**: dal livello 9 in su il danno del proiettile cresceva troppo in fretta (una curva
  diversa da quella vera, 1200→1500→1750→2000 invece di 1100→1200→1350→1500); i livelli 1-8 erano giusti.
- **Soffiatore di fiamme**: un valore isolato fuori posto al livello 15 (2700 invece di 2250; il livello 16
  tornava correttamente a 2250, segno di un errore di trascrizione in un solo punto).
- **Zaino missile**: il danno dell'abilità sbagliato ai livelli 21-23 (1925 invece di 1875) e al livello 27
  (2200 invece di 2150).

Un'unica misura isolata ignorata: l'Orbe oscura del wiki mostra un calo improvviso di vita al livello 8 (da
675 a 600, poi di nuovo su a 719), che rompe la progressione altrimenti pulita confermata a tutti gli altri
livelli: sembra un errore di trascrizione della pagina del wiki stessa, non un dato nostro da correggere, e
il valore del database (690, in linea con la progressione) è stato lasciato com'era.

## Evocazioni (30/11/2026, notte): altro bug di chiavi duplicate, più livelli mancanti

Prima di cominciare, trovato e corretto lo STESSO bug di `wiki.json` già visto per `"crafted"`: una seconda
chiave `"summons"` duplicata, che scartava silenziosamente la correzione delle trappole scheletriche
scritta prima. Unite le due chiavi (vale la pena controllare se il file ha altre chiavi duplicate ogni volta
che si aggiunge una sezione nuova: il modo più sicuro è `grep -n '^ "[a-z]*": {' wiki.json official.json`
prima di chiudere la sessione).

Controllate le evocazioni con una pagina dedicata sul wiki (sottopagina della truppa che le genera):
- **Golemita** (generata dal Golem alla morte): vita sbagliata ai livelli 7-11, mancavano del tutto i
  livelli 14 e 16 (il Golem ora arriva al livello 16/TH19), danno alla morte sbagliato al livello 15.
- **Cucciolo di Yeti** (generato dal Super Yeti): mancavano del tutto i livelli 7-9 (lo Yeti ora arriva al
  livello 9/TH19).
- **Cavaliere delle rovine** (evocato dalla Strega delle rovine): mancava il livello 5 (il massimo, usato
  dalla Strega al suo livello più alto, corretto in questa stessa sessione).
- **Orso del Druido**: livello 4 sbagliato, mancavano del tutto i livelli 5-7 (il Druido ora arriva al
  livello 7/TH19).
- **Lavaloon** (evocato dall'equipaggiamento Fantoccio Lavaloon): già tutto corretto su 11 livelli.

Schema che si ripete: quando una truppa riceve nuovi livelli massimi (per i nuovi Municipi), le sue
evocazioni collegate spesso non vengono aggiornate di pari passo nei dati del repo di terzi, restando ferme
all'ultimo livello conosciuto prima dell'aggiornamento. Vale la pena controllarlo di nuovo ogni volta che
esce un nuovo Municipio.

Non trovata nessuna pagina dedicata per "Riderless Hog"/"Hogless Rider" (sembra uno stacco del Cavaliere
delle radici in due pezzi separati alla distruzione, da capire meglio) né per gli altri scheletri/pipistrelli
minori (sotto-unità semplici legate a incantesimi o equipaggiamenti già verificati altrove): lasciati come
sono, nessuna fonte diretta per controllarli.

## Due meccaniche delle difese create corrette (1/12/2026)

Implementate le due meccaniche che erano state scoperte sbagliate durante la rivalidazione col wiki ma non
ancora corrette (serviva riscrivere il codice, non solo i dati):
- **Alveare (bomb-hive)**: ora è sempre attivo e spara in un ciclo fisso di 4 direzioni diagonali
  (sud-est, sud-ovest, nord-ovest, nord-est), senza scegliere un bersaglio, come descritto dal wiki. Prima
  sceglieva un bersaglio con la logica normale delle difese e sparava dritto verso di lui.
- **Girandola di fuoco (flame-spinner)**: ora spara una raffica di colpi (il modulo "Burst Fire" per
  livello) e poi si ferma 4 secondi prima di ricominciare, come descritto dal wiki. Prima girava e sparava
  senza mai fermarsi.

Il collaudo generico delle difese create ("fa il suo effetto") è stato adattato per l'alveare, piazzando il
bersaglio di prova esattamente su una delle quattro diagonali (altrimenti, con la mira ora davvero fissa su
4 direzioni, il bersaglio di prova poteva non essere mai colpito). `test.js` 122/122, `audit.js` invariato.

## Note

Lo stato del motore è in `FIDELITY.md` (la colonna "Nel simulatore" delle sezioni precedenti risale alla prima
raccolta).

## Cosa serve per avvicinarsi davvero

Le regole di percorso, scelta del bersaglio e tempi non si trovano pubblicate: si ricavano solo **confrontando
con attacchi registrati** (vedi `FIDELITY.md`). Numeri di vita, danni e raggi sono invece in gran parte noti.
