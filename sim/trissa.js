/* Orchestratore lato browser della ricerca del piano d'attacco: un Web Worker per ogni core del
   dispositivo (vedi plan-worker.js), ricerca evolutiva, si ferma appena trova un piano che trissa quasi
   sempre (o dopo il numero massimo di generazioni). Usa S.plan (engine/plan.js), già caricato dalla pagina. */
(function () {
  'use strict';
  const S = CocSim;

  class Pool {
    constructor(size) {
      size = size || (navigator.hardwareConcurrency || 4);
      this.workers = Array.from({length: size}, () => new Worker('/sim/plan-worker.js'));
      this.next = 0; this.pending = new Map(); this.id = 0;
      for (const w of this.workers) w.onmessage = ({data}) => { this.pending.get(data.id)?.(data); this.pending.delete(data.id); };
    }
    score(villaggio, municipio, groups, plan, seed, trials) {
      return new Promise(resolve => {
        const id = this.id++;
        this.pending.set(id, resolve);
        this.workers[this.next = (this.next + 1) % this.workers.length].postMessage({id, villaggio, municipio, groups, plan, seed, trials});
      });
    }
    close() { for (const w of this.workers) w.terminate(); }
  }

  /* report(gen, top, best) ad ogni generazione; restituisce {plan, groups, zones, fit, p3} del migliore trovato.
     stop(): se restituisce true, la ricerca si interrompe al termine della generazione in corso. */
  async function cerca(villaggio, municipio, groupsIn, {generations = 200, population, keep = 6, trials = 4, seed = 1, stopP3 = 0.9} = {}, report, stop) {
    const DB = SIM_DB;
    const groups = S.plan.withMaxLevels(DB, groupsIn, municipio);
    population = population || (navigator.hardwareConcurrency || 4) * 3;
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
        if (best.p3 >= stopP3 || (stop && stop())) break;
        const survivors = scored.slice(0, keep).map(s => s.plan);
        plans = survivors.concat(Array.from({length: population - keep}, (_, i) => S.plan.mutatePlan(survivors[i % survivors.length], random)));
      }
      const final = await pool.score(villaggio, municipio, groups, best.plan, seed, 24);
      return {plan: best.plan, groups, zones: best.plan.map(g => S.plan.ZONES[g.zone]), ...final};
    } finally { pool.close(); }
  }

  window.Trissa = {cerca};
})();
