/* Pianificatore d'attacco: logica condivisa fra Node (sim/pianifica.js, riga di comando) e il browser
   (sim/plan-worker.js, pagina /trissa). Nessuna rete allenata: il "piano" è trovato cercando (algoritmo
   evolutivo) usando il motore stesso come giudice, nelle condizioni più dure (modificatore "esports",
   livelli delle truppe al massimo o un livello sotto, castello del clan sconosciuto quindi vuoto).

   Un piano assegna a ogni gruppo di truppe (stesso id) un settore (fra i 24 lungo il bordo della mappa) e
   un'ondata: le ondate partono a intervalli fissi, le truppe di un gruppo escono una dopo l'altra aprendosi
   a ventaglio nel loro settore. Eroi e incantesimi escono col gruppo di truppe più vicino nel piano (non
   hanno ancora un settore/ondata proprio): semplificazione di partenza. */
(function (S) {
  'use strict';

  const WAVE_GAP = 4, GROUP_SPREAD = 0.15, CELL_SPREAD = 2;

  function buildZones(perSide = 6) {
    const lo = -2, hi = 46;
    const zones = [];
    const side = (axisFixed, fixedVal, from, to, normal) => {
      for (let k = 0; k < perSide; k++) {
        const a = from + (to - from) * (k + 0.5) / perSide;
        zones.push(axisFixed === 'y' ? {x: a, y: fixedVal, nx: normal[0], ny: normal[1]}
                                      : {x: fixedVal, y: a, nx: normal[0], ny: normal[1]});
      }
    };
    side('y', lo, lo, hi, [0, 1]); side('x', hi, lo, hi, [-1, 0]);
    side('y', hi, hi, lo, [0, -1]); side('x', lo, hi, lo, [1, 0]);
    return zones;
  }
  const ZONES = buildZones();

  const randomPlan = (groups, random) => groups.map(() => ({zone: Math.floor(random() * ZONES.length), wave: Math.floor(random() * 4)}));
  const mutatePlan = (plan, random, rate = 0.25) => plan.map(g => random() < rate
    ? {zone: Math.floor(random() * ZONES.length), wave: Math.max(0, g.wave + (random() < 0.5 ? -1 : 1))}
    : {...g});

  function toActions(groups, plan, random) {
    const actions = [];
    groups.forEach((g, i) => {
      const {zone, wave} = plan[i], z = ZONES[zone], t0 = wave * WAVE_GAP, n = g.conteggio || 1;
      for (let k = 0; k < n; k++) {
        const spread = (k - (n - 1) / 2) * 0.9 + (random() - 0.5) * CELL_SPREAD;
        const x = z.x + (z.ny !== 0 ? spread : z.nx * 0.5), y = z.y + (z.nx !== 0 ? spread : z.ny * 0.5);
        actions.push({t: t0 + k * GROUP_SPREAD, tipo: g.tipo, id: g.id, livello: g.livello, x, y,
                      famiglio: g.famiglio, equipaggiamento: g.equipaggiamento});
      }
    });
    return actions.sort((p, q) => p.t - q.t);
  }

  const pick = (v, random) => Array.isArray(v) ? v[Math.floor(random() * v.length)] : v;
  const tableFor = (DB, tipo) => tipo === 'eroe' ? DB.heroes : tipo === 'incantesimo' ? DB.spells : tipo === 'assedio' ? DB.siege : DB.troops;
  function maxLevel(DB, tipo, id, municipio) {
    const rows = tableFor(DB, tipo)[id]?.dataLevels || [];
    return rows.length ? Math.max(...rows.filter(r => (r.th || 1) <= municipio.attacco).map(r => r.level)) : 1;
  }

  /* g.id e g.livello possono essere un array di alternative quando la truppa letta da uno screenshot non è
     certa (icona troppo piccola per essere sicuri): ad ogni prova se ne sceglie una a caso, così il piano
     trovato è buono "in media" anche se abbiamo indovinato il tipo o il livello sbagliato. */
  function evaluate(DB, villaggio, municipio, groups, plan, random) {
    const jittered = groups.map(g => {
      const id = pick(g.id, random);
      const top = g.livello != null ? pick(g.livello, random) : maxLevel(DB, g.tipo, id, municipio);
      return {...g, id, livello: Math.max(1, top - (random() < 0.5 ? 1 : 0))};
    });
    const b = new S.Battle(villaggio, DB, {attackerTH: municipio.attacco, defenderTH: municipio.difesa,
      difficulty: 'esports', defenders: {castle: []}});
    const queue = toActions(jittered, plan, random);
    const heroes = {};
    let qi = 0;
    while (!b.over) {
      while (qi < queue.length && queue[qi].t <= b.time + 1e-9) {
        const a = queue[qi++];
        if (a.tipo === 'truppa') b.deploy(a.id, a.x, a.y, {anywhere: true, level: a.livello});
        else if (a.tipo === 'eroe') heroes[a.id] = b.deployHero(a.id, a.x, a.y,
          {anywhere: true, level: a.livello, pet: a.famiglio, equipment: a.equipaggiamento});
        else if (a.tipo === 'incantesimo') b.cast(a.id, a.x, a.y);
        else if (a.tipo === 'assedio') b.deploySiege(a.id, a.x, a.y, {anywhere: true, level: a.livello});
      }
      b.step();
    }
    return {destruction: b.destruction, stars: b.stars};
  }

  function score(DB, villaggio, municipio, groups, plan, random, trials) {
    let total = 0, stars3 = 0;
    for (let i = 0; i < trials; i++) { const r = evaluate(DB, villaggio, municipio, groups, plan, random); total += r.destruction; if (r.stars >= 3) stars3++; }
    return {fit: total / trials, p3: stars3 / trials};
  }

  const generator = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

  /* Livello massimo disponibile a quel Municipio, solo per mostrarlo prima di cercare (evaluate ricalcola
     comunque da sé ad ogni prova, risolvendo prima l'id se è incerto/un array di alternative). */
  function withMaxLevels(DB, groupsIn, municipio) {
    return groupsIn.map(g => ({...g, livelloMax: Array.isArray(g.id) || Array.isArray(g.livello) ? null
      : g.livello || maxLevel(DB, g.tipo, g.id, municipio)}));
  }

  S.plan = {ZONES, WAVE_GAP, toActions, evaluate, score, randomPlan, mutatePlan, generator, withMaxLevels};
})(typeof globalThis !== 'undefined' ? (globalThis.CocSim || (globalThis.CocSim = {})) : this);
