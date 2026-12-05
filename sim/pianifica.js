/* Pianificatore d'attacco da riga di comando (la stessa ricerca gira anche nel browser: vedi plan-worker.js
   e la pagina /trissa). Logica condivisa in engine/plan.js.
   Uso:  node sim/pianifica.js esercito.json villaggio.json [generazioni] [popolazione]
   esercito.json: [{"tipo":"truppa","id":"dragon","conteggio":10}, {"tipo":"eroe","id":"archer-queen"}, ...]
   villaggio.json: {"villaggio": {"objects":[...]}, "municipio": {"attacco":19,"difesa":19}} */
'use strict';
const os = require('os');
const {Worker, isMainThread, parentPort} = require('worker_threads');

if (!isMainThread) {
  const S = require('./engine.js'), DB = require('./db.js');
  require('./engine/plan.js');
  parentPort.on('message', ({id, villaggio, municipio, groups, plan, seed, trials}) => {
    const random = S.plan.generator(seed);
    const result = S.plan.score(DB, villaggio, municipio, groups, plan, random, trials);
    parentPort.postMessage({id, ...result});
  });
}

class Pool {
  constructor(size = os.cpus().length) {
    this.workers = Array.from({length: Math.max(1, size)}, () => new Worker(__filename));
    this.next = 0; this.pending = new Map(); this.id = 0;
    for (const w of this.workers) w.on('message', r => { this.pending.get(r.id)?.(r); this.pending.delete(r.id); });
  }
  score(villaggio, municipio, groups, plan, seed, trials) {
    return new Promise(resolve => {
      const id = this.id++;
      this.pending.set(id, resolve);
      this.workers[this.next = (this.next + 1) % this.workers.length].postMessage({id, villaggio, municipio, groups, plan, seed, trials});
    });
  }
  async close() { await Promise.all(this.workers.map(w => w.terminate())); }
}

/* ricerca evolutiva (mu+lambda) in parallelo sui core disponibili; si ferma prima se trova un piano che
   trissa quasi sempre (p3 >= stopP3), altrimenti dopo "generations" generazioni. */
async function searchParallel(S, villaggio, municipio, groups, {generations = 100, population = 24, keep = 6, trials = 4, seed = 1, stopP3 = 0.9} = {}, report) {
  const pool = new Pool();
  const random = S.plan.generator(seed);
  let plans = Array.from({length: population}, () => S.plan.randomPlan(groups, random));
  let best = null;
  try {
    for (let gen = 0; gen < generations; gen++) {
      const results = await Promise.all(plans.map((plan, i) => pool.score(villaggio, municipio, groups, plan, seed * 1000 + gen * 31 + i, trials)));
      const scored = plans.map((plan, i) => ({plan, ...results[i], rank: results[i].fit + results[i].p3 * 50})).sort((a, b) => b.rank - a.rank);
      if (!best || scored[0].rank > best.rank) best = scored[0];
      if (report) report(gen, scored[0], best);
      if (best.p3 >= stopP3) break;
      const survivors = scored.slice(0, keep).map(s => s.plan);
      plans = survivors.concat(Array.from({length: population - keep}, (_, i) => S.plan.mutatePlan(survivors[i % survivors.length], random)));
    }
    const final = await pool.score(villaggio, municipio, groups, best.plan, seed, 24);
    return {plan: best.plan, groups, zones: best.plan.map(g => S.plan.ZONES[g.zone]), ...final};
  } finally { await pool.close(); }
}

if (isMainThread && require.main === module) {
  const fs = require('fs');
  const S = require('./engine.js'), DB = require('./db.js');
  require('./engine/plan.js');
  const [, , armyFile, villageFile, gens, pop] = process.argv;
  if (!armyFile || !villageFile) {
    console.log('uso: node sim/pianifica.js esercito.json villaggio.json [generazioni] [popolazione]');
    process.exit(1);
  }
  const groupsIn = JSON.parse(fs.readFileSync(armyFile, 'utf8'));
  const village = JSON.parse(fs.readFileSync(villageFile, 'utf8'));
  const municipio = village.municipio || {attacco: 19, difesa: 19};
  const villaggio = village.villaggio || village;
  const groups = S.plan.withMaxLevels(DB, groupsIn, municipio);
  searchParallel(S, villaggio, municipio, groups, {generations: gens ? +gens : 100, population: pop ? +pop : 24},
    (gen, top, best) => console.log(`generazione ${gen + 1}: migliore ${top.fit.toFixed(1)}% (tris ${(top.p3 * 100).toFixed(0)}%)  record ${best.fit.toFixed(1)}% (tris ${(best.p3 * 100).toFixed(0)}%)`))
    .then(result => {
      console.log(`\nPiano trovato: ${result.fit.toFixed(1)}% di distruzione media, tris in ${(result.p3 * 100).toFixed(0)}% delle 24 prove (sotto esports)`);
      result.groups.forEach((g, i) => console.log(`  ${g.tipo} ${g.id}${g.conteggio ? ' x' + g.conteggio : ''}: settore ${result.plan[i].zone} (x${result.zones[i].x.toFixed(1)},y${result.zones[i].y.toFixed(1)}), ondata ${result.plan[i].wave}`));
    });
}

module.exports = {searchParallel};
