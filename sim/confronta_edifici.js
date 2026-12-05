/* Confronta quali edifici cadono (e quando) nel gioco e nel simulatore, e quali eroi restano vivi.
     node sim/confronta_edifici.js [--robusto] [--json file]
   Servono i "caduti" nel file del replay (sim/macerie.py). Con --robusto ogni edificio ha anche la frequenza con cui
   cade nel simulatore su 60 ripetizioni (vedi robusto.js). */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('./engine.js'), DB = require('./db.js');
const {evaluate, CASTLES} = require('./robusto.js');
const {play, load} = require('./confronta_replay.js');

// negli edifici del motore il codice è "code" e l'angolo è left/top; nei dati del video type, x, y
const key = o => o.code ? `${o.code} ${o.left},${o.top}` : `${o.type} ${o.x},${o.y}`;
const out = [];
for (const [file, test] of load()) {
  if (!test.caduti) continue;
  const end = Math.max(...Object.keys(test.distruzione).map(Number));
  const known = test.castello, castle = (known || []).map(([id, count]) => ({id, count}));
  const run = play(test, {castle});
  const mine = new Map();
  for (let i = 0; i < run.b.buildings.length; i++) {
    const b = run.b.buildings[i];
    if (!b.wall && b.dead) mine.set(key(b), run.fell.get(b.id));
  }
  const game = new Map(test.caduti.map(o => [key(o), o.t]));
  const both = [...game.keys()].filter(k => mine.has(k)), onlyGame = [...game.keys()].filter(k => !mine.has(k)),
        onlySim = [...mine.keys()].filter(k => !game.has(k));
  console.log(`${file}: ${test.nome}`);
  console.log(`  caduti: gioco ${game.size}, simulatore ${mine.size}; in comune ${both.length} ` +
    `(${(100 * both.length / (both.length + onlyGame.length + onlySim.length)).toFixed(0)}% di sovrapposizione)`);
  // quanto farebbe una scelta a caso con lo stesso numero di edifici
  const total = run.b.total, random = game.size * mine.size / total;
  console.log(`  scegliendo a caso, in comune ne capiterebbero circa ${random.toFixed(0)}`);
  const gaps = both.map(k => Math.abs(game.get(k) - mine.get(k))).sort((a, b) => a - b);
  if (gaps.length) console.log(`  differenza di tempo sugli edifici in comune: mediana ${gaps[gaps.length >> 1].toFixed(1)} s`);
  const names = list => Object.entries(list.reduce((m, k) => (m[k.split(' ')[0]] = (m[k.split(' ')[0]] || 0) + 1, m), {}))
    .sort((a, b) => b[1] - a[1]).map(([c, n]) => `${DB.buildings[c]?.name || c}${n > 1 ? ' x' + n : ''}`).join(', ');
  console.log(`  caduti solo nel gioco: ${names(onlyGame) || '-'}`);
  console.log(`  caduti solo nel simulatore: ${names(onlySim) || '-'}`);
  console.log('  eroi alla fine (simulatore):', test.azioni.filter(a => a.tipo === 'eroe').map(a => {
    const h = run.b.units.find(u => u.spec.id === a.id && u.kind === 'hero' && u.side === 'attack');
    return `${a.id} ${h && !h.dead ? 'vivo ' + Math.round(100 * h.hp / h.max) + '%' : 'caduto al secondo ' + (run.died.get(a.id) ?? '?')}`;
  }).join('; '));
  const entry = {file, both, onlyGame, onlySim};
  if (process.argv.includes('--robusto')) {
    const runs = evaluate(scenario => play(test, scenario), {runs: 60, castles: known ? [known] : CASTLES});
    const often = {};
    for (const r of runs) for (const b of r.b.buildings) if (!b.wall && b.dead) often[key(b)] = (often[key(b)] || 0) + 1 / runs.length;
    const all = run.b.buildings.filter(b => !b.wall).map(key);
    const sure = all.filter(k => (often[k] || 0) >= 0.9), never = all.filter(k => (often[k] || 0) <= 0.1);
    console.log(`  in 60 ripetizioni: caduti quasi sempre ${sure.length} (nel gioco ${sure.filter(k => game.has(k)).length} di questi), ` +
      `quasi mai ${never.length} (nel gioco in piedi ${never.filter(k => !game.has(k)).length} di questi), incerti ${all.length - sure.length - never.length}`);
    entry.often = often;
  }
  out.push(entry);
}
const target = process.argv[process.argv.indexOf('--json') + 1];
if (process.argv.includes('--json')) fs.writeFileSync(path.resolve(target), JSON.stringify(out));
