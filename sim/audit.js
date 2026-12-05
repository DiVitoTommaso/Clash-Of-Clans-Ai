/* Verifica sistematica:  node sim/audit.js
   Misura nel motore i danni al secondo, la velocità e la portata di ogni unità e difesa e li confronta con il
   database. Le differenze oltre la tolleranza vengono elencate (alcune sono volute e spiegate accanto). */
'use strict';
const S = require('./engine.js');
const DB = require('./db.js');
const rows = [];
const village = objects => new S.Battle({objects}, DB, {attackerTH: 19, defenderTH: 19});
const report = (kind, id, what, measured, expected, note = '') => {
  const off = expected ? Math.abs(measured - expected) / expected : (measured ? 1 : 0);
  rows.push({kind, id, what, measured, expected, off, note});
};
// perché una differenza è prevista
const EXPECTED = {
  'baby-dragon': 'solo, quindi infuriato', 'inferno-dragon': 'danno a fasi', 'super-miner': 'danno a fasi',
  'electro-titan': 'colpi più aura', 'wall-breaker': 'un colpo solo', 'super-wall-breaker': 'un colpo solo',
  'dragon-duke': 'furia solitaria: danni x2 e cadenza x1,5', 'battle-blimp': 'arrivata al Municipio si distrugge',
  'log-launcher': 'da vicino usa il danno ravvicinato', Electromite: 'un colpo solo', 'super-minion': 'primi colpi a lunga portata', 'super-barbarian': 'furia iniziale',
  'ruin-witch': 'non attacca', furnace: 'non attacca', healer: 'cura', druid: 'cura', unicorn: 'cura',
  'super-bowler': 'i rimbalzi colpiscono due volte gli edifici grandi', Icemite: 'un colpo solo',
  'flame-flinger': 'spara a raffiche: la finestra di misura non è un multiplo del ciclo',
  'apprentice-warden': '', Yetimite: 'un colpo solo', Firemite: 'un colpo solo', 'siege-barracks': 'non attacca',
  'troop-launcher': 'non attacca', PhoenixEgg: '', 'grand-warden': '',
};

const attackers = [...Object.keys(DB.troops), ...Object.keys(DB.heroes), ...Object.keys(DB.pets), ...Object.keys(DB.siege), ...Object.keys(DB.summons)];
for (const id of attackers) {
  // danni al secondo: contro un edificio enorme e disarmato, di cui è anche il bersaglio preferito
  const probe = village([{type: 'BK', x: 20, y: 20}, {type: 'BK', x: 40, y: 40}]);
  const prefer = probe.spawn(id, 1, 1)?.prefer;
  const code = prefer === 'defense' ? 'CN' : prefer === 'resource' ? 'GS' : prefer === 'wall' ? 'W' : prefer === 'townhall' ? 'TH' : 'BK';
  const b = village([{type: code, x: 20, y: 20}, {type: 'BK', x: 40, y: 40}]);
  const target = b.buildings[0];
  target.max = target.hp = 1e9; target.weapon = null;
  const u = b.spawn(id, 19, 20 + target.size / 2);
  if (!u) continue;
  // senza evocazioni né barili: si misurano solo i colpi dell'unità
  u.max = u.hp = 1e9; u.spec = {...u.spec, decay: null, summon: null, split: null};
  if (id === 'sky-wagon') u.state.left = 0;
  b.run(6);
  const from = target.hp, t0 = b.time;
  b.run(24);
  const dps = (from - target.hp) / (b.time - t0);
  let expected = u.row.dps || 0;
  const mult = target.wall && u.state.wallMult ? u.state.wallMult : (u.spec.preferMult > 1 && S.matches(target, u.prefer) ? u.spec.preferMult : 1);
  expected *= mult;
  if (u.kind !== 'summon' || expected) report(u.kind, id, 'danni/s', dps, expected, EXPECTED[id] || '');
  // velocità: in campo aperto verso un edificio lontano
  const c = village([{type: 'BK', x: 40, y: 20}]);
  const v = c.spawn(id, 2, 21.5);
  if (!v || !v.speed || ['ruin-witch', 'healer', 'druid', 'unicorn'].includes(id)) continue;
  v.max = v.hp = 1e9;
  c.run(0.3);
  const x = v.x, t1 = c.time; c.run(2);
  if (v.x > x) report(v.kind, id, 'velocità', (v.x - x) / (c.time - t1), v.speed, ['rocket-balloon', 'super-barbarian', 'spirit-fox'].includes(id) ? 'spinta iniziale' : '');
}

// difese: contro un bersaglio fermo con moltissima vita, alla portata giusta
const NOTE = {IT: 'danno a fasi (qui l\'ultima)', EA: 'si sveglia a 200 posti', SS: 'colpo più schegge', MN: '',
  FS: 'raffiche', BH: 'ripara e spara', RT: 'a stadi', TH: 'arma: si sveglia se colpita', AS: 'non fa danni', PK: 'riflette', CS: 'difesa creata',
  ST: 'incantesimi', MA: 'fino a tre bersagli', RI: 'rimbalzo', SW: 'catena'};
for (const [code, spec] of Object.entries(DB.buildings)) {
  const probe = village([{type: code, x: 20, y: 20}]);
  const d = probe.buildings[0];
  if (!d || !d.weapon || ['AS', 'PK', 'ST', 'RT', 'EA', 'TH'].includes(code)) continue;
  const b = village([{type: code, x: 20, y: 20}, {type: 'BK', x: 40, y: 40}]);
  const def = b.buildings[0], w = def.weapon;
  const air = w.targets === 'air';
  const distance = Math.max((w.min || 0) + 1.5, Math.min(5, w.range - 1));
  const u = b.spawn(air ? 'dragon' : 'golem', def.x - distance, def.y);
  // vita massima piccola (conta per i danni in percentuale), vita attuale enorme
  u.state.behaviour = () => true; u.max = 1000; u.hp = 1e9; u.spec = {...u.spec, split: null};
  def.hidden = false;
  b.run(12);
  const from = u.hp, t0 = b.time; b.run(40);
  let expected = def.row.dps || w.dps || 0;
  if (w.kind === 'ramp') expected = w.stages[2];
  if (w.kind === 'percent') expected = (w.damage + 1000 * w.percent / 100) / w.every;
  if (code === 'FC') expected = w.damage / w.every;
  if (expected) report('difesa', code, 'danni/s', (from - u.hp) / (b.time - t0), expected, NOTE[code] || '');
}

const bad = rows.filter(r => r.off > 0.12);
const explained = bad.filter(r => r.note), unexplained = bad.filter(r => !r.note);
console.log(`misure: ${rows.length}; entro il 12%: ${rows.length - bad.length}; differenze spiegate: ${explained.length}; da guardare: ${unexplained.length}`);
const line = r => `  ${r.kind.padEnd(8)} ${r.id.padEnd(26)} ${r.what.padEnd(9)} misurato ${r.measured.toFixed(2).padStart(10)}  atteso ${r.expected.toFixed(2).padStart(10)}  ${r.note}`;
if (unexplained.length) console.log('DA GUARDARE\n' + unexplained.map(line).join('\n'));
if (process.argv.includes('--tutto')) console.log('SPIEGATE\n' + explained.map(line).join('\n'));
