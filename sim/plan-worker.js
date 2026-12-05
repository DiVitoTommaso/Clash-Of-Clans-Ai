/* Web Worker: carica motore, dati e logica di pianificazione, poi valuta i piani che riceve.
   Uno di questi gira per ogni core del browser (vedi trissa.html): è l'equivalente, lato browser,
   dei worker_threads di pianifica.js lato Node. */
importScripts('/sim/db.js', '/sim/engine/core.js', '/sim/engine/path.js', '/sim/engine/units.js',
  '/sim/engine/defenses.js', '/sim/engine/spells.js', '/sim/engine/heroes.js', '/sim/engine/crafted.js', '/sim/engine/plan.js');

const S = CocSim, DB = SIM_DB;

onmessage = ({data: {id, villaggio, municipio, groups, plan, seed, trials}}) => {
  const random = S.plan.generator(seed);
  const result = S.plan.score(DB, villaggio, municipio, groups, plan, random, trials);
  postMessage({id, ...result});
};
