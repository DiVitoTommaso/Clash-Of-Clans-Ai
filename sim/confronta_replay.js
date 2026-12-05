/* Rifà nel simulatore un attacco trascritto da un replay (sim/replay/*.json) e confronta la distruzione
   secondo per secondo.   node sim/confronta_replay.js [--robusto]
   --robusto ripete l'attacco 60 volte facendo variare ciò che non si conosce (vedi robusto.js). */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('./engine.js'), DB = require('./db.js');
const {evaluate, percentile, CASTLES} = require('./robusto.js');

// a.id o a.livello possono essere un array di alternative quando la truppa letta dal replay non è certa
// (es. icona troppo piccola per essere sicuri): pick(opzioni) ne sceglie una, diversa a ogni prova "robusta".
const resolve = (v, pick) => Array.isArray(v) ? pick(v) : v;

function play(test, {castle = [], noise = () => 0, pick = opts => opts[0]} = {}) {
  const b = new S.Battle(test.villaggio, DB, {attackerTH: test.municipio.attacco, defenderTH: test.municipio.difesa,
    difficulty: test.difficolta, defenders: {castle}});
  const queue = test.azioni.map(a => ({...a, id: resolve(a.id, pick), livello: resolve(a.livello, pick),
    t: Math.max(0, a.t + noise() * 0.2), x: a.x + noise(), y: a.y + noise()}))
    .sort((p, q) => p.t - q.t);
  const heroes = {}, curve = {}, failed = [], fell = new Map(), died = new Map();
  const end = Math.max(...Object.keys(test.distruzione).map(Number));
  let next = 0.5;
  while (b.time < end + 1e-9 && !b.over) {
    while (queue.length && queue[0].t <= b.time + 1e-9) {
      const a = queue.shift();
      let ok = true;
      if (a.tipo === 'truppa') ok = b.deploy(a.id, a.x, a.y, {anywhere: true, level: a.livello});
      else if (a.tipo === 'eroe') ok = heroes[a.id] = b.deployHero(a.id, a.x, a.y,
        {anywhere: true, level: a.livello, pet: a.famiglio, equipment: a.equipaggiamento});
      else if (a.tipo === 'incantesimo') ok = b.cast(a.id, a.x, a.y);
      else if (a.tipo === 'assedio') ok = b.deploySiege(a.id, a.x, a.y, {anywhere: true, level: a.livello});
      else b.activate(heroes[a.id]);        // un eroe già caduto non usa nulla
      if (!ok) failed.push(a.id);
    }
    b.step();
    for (const v of b.buildings) if (v.dead && !v.wall && !fell.has(v.id)) fell.set(v.id, +b.time.toFixed(1));
    for (const [id, h] of Object.entries(heroes)) if (h && h.dead && !died.has(id)) died.set(id, +b.time.toFixed(1));
    if (b.time + 1e-9 >= next) { curve[next.toFixed(1)] = b.destruction; next += 1; }
  }
  return {b, curve, failed, fell, died, at: t => curve[(+t).toFixed(1)] ?? b.destruction};
}

const folder = path.join(__dirname, 'replay');
const load = () => fs.readdirSync(folder).filter(f => f.endsWith('.json'))
  .map(f => [f, JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'))]);
module.exports = {play, load};
if (require.main === module) for (const [file, test] of load()) {
  // se il castello è noto si usa quello; altrimenti il caso prudente ne prova diversi
  const known = test.castello, castles = known ? [known] : CASTLES;
  const nominal = play(test, {castle: (known || []).map(([id, count]) => ({id, count}))}), times = Object.keys(test.distruzione);
  console.log(`${file}: ${test.nome}\n  ${test.note}`);
  if (nominal.failed.length) console.log('  comandi non riusciti:', nominal.failed.join(', '));
  if (nominal.b.unsupported.size) console.log('  non simulati:', [...nominal.b.unsupported].join(', '));
  const runs = process.argv.includes('--robusto') ? evaluate(scenario => play(test, scenario), {runs: 60, castles}) : null;
  console.log('  secondo   gioco   simulatore' + (runs ? '   robusto: 10%  metà  90%' : ''));
  let error = 0;
  times.forEach((t, i) => {
    const real = test.distruzione[t], mine = nominal.at(t);
    error += Math.abs(mine - real);
    if (i % 3) return;
    const band = runs ? [0.1, 0.5, 0.9].map(p => String(percentile(runs.map(r => r.at(t)), p)).padStart(5) + '%').join('') : '';
    console.log(`  ${(+t).toFixed(1).padStart(7)}${String(real).padStart(7)}%${String(mine).padStart(10)}%        ${band}`);
  });
  console.log(`  scarto medio: ${(error / times.length).toFixed(1)} punti`);
  if (!runs) continue;
  const finals = runs.map(r => r.b.destruction);
  console.log(`  voto prudente (10° percentile): ${percentile(finals, 0.1)}%; metà dei casi: ${percentile(finals, 0.5)}%; gioco vero: ${test.distruzione[times[times.length - 1]]}%`);
  if (known) continue;
  console.log('  effetto del castello (media finale):');
  CASTLES.forEach((c, k) => {
    const mine = runs.filter((r, i) => i % CASTLES.length === k).map(r => r.b.destruction);
    console.log(`    ${(c.map(([id, n]) => `${n} ${id}`).join(' + ') || 'vuoto').padEnd(48)} ${(mine.reduce((a, v) => a + v, 0) / mine.length).toFixed(0)}%`);
  });
}
