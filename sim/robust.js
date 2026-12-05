/* Valutazione prudente di un attacco: lo stesso piano ripetuto molte volte facendo variare solo ciò che non si
   conosce. Il motore resta quello "nominale"; qui si campionano:
     - le truppe nel castello del clan (composizioni difensive plausibili, scelte da noi, castello vuoto compreso)
     - l'attesa di ogni difesa prima del primo sparo (misurata solo per il mortaio)
     - punto (±1 cella) e istante (±0,2 s) di ogni comando
   Il voto prudente di un piano è il 10° percentile della distruzione: nove volte su dieci va almeno così bene. */
'use strict';
const S = require('./engine.js');

const CASTLES = [
  [], [['electro-dragon', 2]], [['dragon', 3]], [['super-dragon', 1], ['dragon', 1]], [['inferno-dragon', 4]],
  [['lava-hound', 1], ['headhunter', 5]], [['ice-golem', 2], ['headhunter', 5]], [['super-minion', 5]],
  [['super-wizard', 4], ['headhunter', 3], ['archer', 2]], [['rocket-balloon', 3], ['super-minion', 3]],
];

const generator = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/* play(scenario) deve restituire la battaglia conclusa; scenario = {castle, noise(), pick(opzioni)} con noise
   in [-1, 1] e pick che sceglie a caso una delle alternative (per le truppe lette col dubbio da un replay) */
function evaluate(play, {runs = 100, seed = 11, castles = CASTLES} = {}) {
  const random = generator(seed), saved = S.HYPOTHESIS.wakeDelay, results = [];
  const defences = ['CN', 'AT', 'MO', 'AD', 'WZ', 'TE', 'XB', 'IT', 'SS', 'MN', 'MA', 'RI', 'FS', 'MG', 'SW', 'FC', 'RT', 'BH', 'CS', 'EA'];
  try {
    for (let i = 0; i < runs; i++) {
      const wake = {};
      for (const code of defences) wake[code] = (saved[code] ?? 0) ? saved[code] + (random() - 0.5) * 0.8 : random() * 1.2;
      S.HYPOTHESIS.wakeDelay = wake;
      const castle = castles[i % castles.length].map(([id, count]) => ({id, count}));
      const pick = opts => opts[Math.floor(random() * opts.length)];
      results.push(play({castle, noise: () => random() * 2 - 1, pick}));
    }
  } finally { S.HYPOTHESIS.wakeDelay = saved; }
  return results;
}

const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(p * values.length))];

module.exports = {CASTLES, evaluate, percentile};
