/* Motore di battaglia per Node: carica i moduli nell'ordine giusto (nel browser li carica index.html).
   const S = require('./engine.js'); const DB = require('./db.js');
   const battle = new S.Battle({objects}, DB, {attackerTH: 18, defenderTH: 18}); */
'use strict';
for (const name of ['core', 'path', 'units', 'defenses', 'spells', 'heroes', 'crafted']) require(`./engine/${name}.js`);
module.exports = globalThis.CocSim;
