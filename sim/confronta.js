/* Rifà nel simulatore le prove registrate dal gioco vero (sim/prove/*.json) e mette a confronto i tempi.
   node sim/confronta.js */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('./engine.js'), DB = require('./db.js');
const folder = path.join(__dirname, 'prove');
for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.json'))) {
  const test = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')), d = test.schieramento, m = test.misure;
  const b = new S.Battle(test.villaggio, DB, {attackerTH: test.municipio.attacco, defenderTH: test.municipio.difesa,
    defenders: {townHallTroop: 'none', noHeroes: true}});
  const u = b.deploy(d.unita, d.x, d.y, {level: d.livello, anywhere: true});
  const goal = b.buildings.find(v => v.code === test.bersaglio.type && v.left === test.bersaglio.x && v.top === test.bersaglio.y);
  const got = {fermo: null, colpi: [], colpo_mortaio: null, morte: null, difese: new Set()};
  let hp = goal.hp;
  while (b.time < 30 && !u.dead) {
    b.step();
    if (got.fermo === null && !u.moving && b.time > 0.1) got.fermo = b.time;
    if (goal.hp < hp) { got.colpi.push(b.time); hp = goal.hp; }
    for (const v of b.buildings) if (v.target === u) got.difese.add(v.code);
    if (got.colpo_mortaio === null && b.effects.some(e => e.kind === 'shot' && b.buildings.some(v => v.code === 'MO' && v.x === e.x && v.y === e.y)))
      got.colpo_mortaio = b.time;
  }
  got.morte = u.dead ? b.time : null;
  const t = v => v === null ? '-' : v.toFixed(2);
  console.log(`${file}: ${test.nome}`);
  console.log('  evento            gioco (s)           simulatore (s)');
  for (const [key, label] of [['fermo', 'si ferma'], ['colpo_mortaio', 'mortaio spara'], ['morte', 'muore']])
    console.log(`  ${label.padEnd(18)}${`${t(m[key][0])} ±${m[key][1]}`.padEnd(20)}${t(got[key])}`);
  console.log(`  ${'colpi inferti'.padEnd(18)}${m.colpi[0].map(t).join(' ').padEnd(20)}${got.colpi.map(t).join(' ')}`);
  console.log(`  ${'chi lo attacca'.padEnd(18)}${m.difese_che_lo_attaccano.join(' ').padEnd(20)}${[...got.difese].join(' ')}`);
}
