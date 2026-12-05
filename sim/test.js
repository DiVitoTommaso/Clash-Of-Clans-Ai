/* Controlli del motore, una meccanica per volta:  node sim/test.js [filtro]
   Verificano che il motore faccia ciò che dichiara; NON che il gioco vero si comporti allo stesso modo. */
'use strict';
const assert = require('assert');
const S = require('./engine.js');
const DB = require('./db.js');
const {DT} = S;

const make = (objects, options = {}) => new S.Battle({objects: objects.map(o => Array.isArray(o) ? {type: o[0], x: o[1], y: o[2], ...(o[3] || {})} : o)},
  DB, {attackerTH: 18, defenderTH: 18, ...options});
const until = (b, done, limit = 180) => { while (!done() && b.time < limit && !b.over) b.step(); return b.time; };
const near = (value, expected, tolerance, what) =>
  assert.ok(Math.abs(value - expected) <= tolerance, `${what}: ${(+value).toFixed(2)}, atteso ${(+expected).toFixed(2)} ± ${tolerance}`);
const find = (b, code) => b.buildings.find(v => v.code === code);
/* un bersaglio che non si muove e non attacca, per misurare */
const still = u => { u.state.behaviour = () => true; return u; };
const far = ['BK', 40, 40];     // un edificio lontano, perché la battaglia non finisca subito
const walls = (x0, y0, x1, y1) => {
  const out = [];
  for (let i = x0; i <= x1; i++) out.push(['W', i, y0], ['W', i, y1]);
  for (let j = y0 + 1; j < y1; j++) out.push(['W', x0, j], ['W', x1, j]);
  return out;
};
const only = process.argv[2];
let passed = 0, failed = 0;
function test(name, body) {
  if (only && !name.includes(only)) return;
  try { body(); passed++; console.log('ok  ', name); }
  catch (e) { failed++; process.exitCode = 1; console.log('NO  ', name, '\n     ', e.message.split('\n')[0]); }
}

/* ---------------- regole di base ---------------- */
test('zona rossa: vietata accanto a un edificio, permessa accanto a un muro', () => {
  const b = make([['GS', 20, 20], ['W', 10, 10]]);
  assert.strictEqual(b.deploy('barbarian', 21, 21), null);
  assert.ok(b.deploy('barbarian', 10.5, 11.2));
});
test('un barbaro cammina alla velocità del database e abbatte un edificio nel tempo atteso', () => {
  const b = make([['BK', 20, 20]]);
  const t = b.deploy('barbarian', 10, 21.5);
  const arrive = until(b, () => !t.moving && b.time > DT * 2);
  near(arrive, (20.25 - t.range - 10) / t.speed, 0.4, 'arrivo');
  const hp = b.buildings[0].max, end = until(b, () => b.buildings[0].dead);
  near(end - arrive, (Math.ceil(hp / t.hit) - 0.5) * t.every, t.every + 0.2, 'tempo di demolizione');
  assert.deepStrictEqual([b.destruction, b.stars], [100, 3]);
});
test('stesso attacco, stesso risultato', () => {
  const run = () => {
    const b = make([['TH', 20, 20], ['CN', 14, 20], ['AT', 26, 20], ['MO', 20, 14], ['WZ', 20, 28], ['W', 13, 22], ['BM', 12, 21], ['SK', 8, 20]],
      {defenders: {castle: [{id: 'wizard', count: 3}]}});
    for (let i = 0; i < 12; i++) b.deploy(['barbarian', 'archer', 'giant', 'witch'][i % 4], 4 + i * 0.2, 20 + (i % 4));
    b.deployHero('archer-queen', 4, 24, {pet: 'unicorn'});
    b.run(90);
    return JSON.stringify([b.destruction, b.units.map(u => [u.x, u.y, u.hp]), b.buildings.map(v => v.hp)]);
  };
  assert.strictEqual(run(), run());
});
test('stelle: metà villaggio una, municipio un\'altra; fine a tre minuti', () => {
  const b = make([['TH', 20, 20], ['BK', 10, 10], ['BK', 30, 30], ['BK', 30, 10]]);
  b.destroy(b.buildings[0]);
  assert.deepStrictEqual([b.destruction, b.stars], [25, 1]);
  b.destroy(b.buildings[1]);
  assert.deepStrictEqual([b.destruction, b.stars], [50, 2]);
  b.run(500);
  assert.ok(Math.abs(b.time - 180) < 0.1 && b.over);
});
test('stendardi esclusi dalla distruzione', () => assert.strictEqual(make([['BK', 20, 20], ['HB', 10, 10, {variant: 'empty'}]]).total, 1));
test('il livello dei dati segue il Municipio', () => {
  const low = make([['CN', 20, 20]], {attackerTH: 9, defenderTH: 9}), high = make([['CN', 20, 20]]);
  assert.ok(low.buildings[0].max < high.buildings[0].max);
  assert.ok(low.spawn('barbarian', 5, 5).max < high.spawn('barbarian', 5, 5).max);
});

/* ---------------- percorsi e bersagli ---------------- */
test('un recinto chiuso viene rotto per entrare', () => {
  const b = make([['GS', 20, 20], ...walls(16, 16, 27, 27)]);
  b.deploy('pekka', 10, 21.5);
  until(b, () => find(b, 'GS').dead);
  assert.ok(find(b, 'GS').dead && b.buildings.some(v => v.wall && v.dead));
});
test('con un varco vicino si passa dal varco', () => {
  const b = make([['GS', 20, 20], ...Array.from({length: 16}, (_, k) => k === 9 ? null : ['W', 16, 14 + k]).filter(Boolean)]);
  b.deploy('barbarian', 10, 21.5);
  until(b, () => find(b, 'GS').dead);
  assert.strictEqual(b.buildings.filter(v => v.wall && v.dead).length, 0);
});
test('lo spaccamuro apre il muro e muore', () => {
  const b = make([['GS', 20, 20], ...Array.from({length: 16}, (_, k) => ['W', 16, 14 + k])]);
  const list = [0, 1, 2].map(() => b.deploy('wall-breaker', 10, 21.5));
  until(b, () => list.every(u => u.dead), 20);
  assert.ok(list.every(u => u.dead), 'ancora vivi');
  assert.ok(b.buildings.filter(v => v.wall && v.dead).length >= 1, 'nessun muro abbattuto');
});
test('chi vola ignora i muri', () => {
  const b = make([['GS', 20, 20], ...Array.from({length: 24}, (_, k) => ['W', 16, 10 + k])]);
  b.deploy('dragon', 10, 21.5);
  until(b, () => find(b, 'GS').dead, 60);
  assert.ok(find(b, 'GS').dead && !b.buildings.some(v => v.wall && v.hp < v.max));
});
test('il gigante preferisce le difese, lo gnomo le risorse', () => {
  const b = make([['BK', 14, 20], ['CN', 28, 20], ['GS', 20, 30]]);
  const g = b.deploy('giant', 9, 21), o = b.deploy('goblin', 9, 22);
  b.run(2 * DT);
  assert.strictEqual(g.target.code, 'CN'); assert.strictEqual(o.target.code, 'GS');
});
test('chi non ha preferenze si volta contro i difensori vicini, il gigante no', () => {
  const b = make([['BK', 24, 20], ['CN', 24, 26]]);
  const w = b.deploy('wizard', 12, 21), g = b.deploy('giant', 12, 23);
  const foe = still(b.spawn('barbarian', 14, 22, 'defense'));
  b.run(0.2);
  assert.strictEqual(w.target, foe); assert.strictEqual(g.target.type, 'building');
});
test('il cacciatore di eroi punta l\'eroe in difesa', () => {
  const b = make([['BK', 14, 20], far], {defenders: {heroes: [{id: 'barbarian-king', x: 30, y: 30}]}});
  const h = b.deploy('headhunter', 9, 21);
  b.run(10);
  assert.ok(h.target && h.target.kind === 'hero', 'bersaglio non è un eroe');
});

/* ---------------- truppe speciali ---------------- */
test('la strega evoca scheletri a intervalli, fino al tetto', () => {
  const b = make([far]);
  const w = still(b.spawn('witch', 5, 5));
  w.state.behaviour = null; w.speed = 0; w.hit = 0;
  b.run(1);
  const first = b.units.filter(u => u.spec.id === 'Skeleton' && !u.dead).length;
  assert.strictEqual(first, w.row.skeletonsPerSummon);
  b.run(40);
  assert.strictEqual(b.units.filter(u => u.spec.id === 'Skeleton' && !u.dead).length, w.row.maxSkeletons);
});
test('il golem lascia i golemini e fa danno esplodendo', () => {
  const b = make([['BK', 20, 20], far]);
  const g = b.spawn('golem', 19.2, 21.5);
  const hp = find(b, 'BK').hp;
  b.damage(g, 1e9, null); b.run(1.5);
  assert.strictEqual(b.units.filter(u => u.spec.id === 'Golem Secondary' && !u.dead).length, g.row.golemitesSpawned);
  assert.ok(find(b, 'BK').hp < hp, 'nessun danno alla morte');
});
test('il segugio di lava libera i cuccioli', () => {
  const b = make([far]);
  const l = b.spawn('lava-hound', 10, 10);
  b.damage(l, 1e9, null); b.run(0.2);
  assert.strictEqual(b.units.filter(u => u.spec.id === 'AirDefenceSeekerFragment').length, l.row.pupsOnOffense);
});
test('lo yeti libera yetimiti quando viene ferito', () => {
  const b = make([far]);
  const y = b.spawn('yeti', 10, 10);
  b.damage(y, y.max / 2, null);
  assert.ok(b.units.filter(u => u.spec.id === 'Yetimite').length >= 5);
});
test('il drago elettrico colpisce a catena', () => {
  const b = make([['BK', 20, 20], ['BK', 23.5, 20], ['BK', 27, 20], far]);
  const d = b.spawn('electro-dragon', 18, 21.5);
  until(b, () => b.buildings.filter(v => v.hp < v.max).length >= 3, 12);
  const hurt = b.buildings.filter(v => v.hp < v.max).map(v => v.max - v.hp);
  assert.ok(hurt.length >= 3, `colpiti ${hurt.length}`);
  assert.ok(hurt[0] > hurt[2], 'il danno non cala lungo la catena');
  assert.ok(d.hp > 0);
});
test('il mago fa danno ad area, il barbaro no', () => {
  const damaged = id => { const b = make([['BK', 20, 20], ['BK', 20, 23], far]); b.spawn(id, 19.4, 22.9); b.run(4); return b.buildings.filter(v => v.hp < v.max).length; };
  assert.strictEqual(damaged('barbarian'), 1);
  const b = make([['W', 20, 20], ['W', 20, 21], far]);
  const w = b.spawn('super-wizard', 18, 20.5); w.target = b.buildings[0];
  S.attack(b, w, b.buildings[0]); b.run(1);
  assert.ok(b.buildings[0].hp < b.buildings[0].max);
});
test('la guaritrice cura le truppe di terra', () => {
  const b = make([far]);
  const t = still(b.spawn('giant', 10, 10)); t.hp = t.max / 2;
  b.spawn('healer', 10, 12);
  b.run(8);
  assert.ok(t.hp > t.max * 0.65, `vita ${(t.hp / t.max).toFixed(2)}`);
});
test('il cucciolo di drago si infuria quando è solo', () => {
  const b = make([far]);
  const d = b.spawn('baby-dragon', 10, 10);
  b.run(0.1); assert.strictEqual(d.state.enraged, true);
  b.spawn('dragon', 11, 10); b.run(0.1);
  assert.strictEqual(d.state.enraged, false);
});
test('il golem di ghiaccio morendo congela le difese', () => {
  const b = make([['CN', 20, 20], far]);
  const g = b.spawn('ice-golem', 17, 21);
  b.damage(g, 1e9, null); b.run(0.2);
  assert.strictEqual(find(b, 'CN').mod.frozen, true);
});
test('il demolitore di radici attraversa e schiaccia i muri', () => {
  const b = make([['CN', 20, 20], ...Array.from({length: 24}, (_, k) => ['W', 16, 10 + k])]);
  const r = b.deploy('root-rider', 10, 21.5);
  until(b, () => r.x > 17.5, 20);
  assert.ok(r.x > 17.5 && b.buildings.some(v => v.wall && v.dead));
});
test('il minatore sottoterra non è bersagliabile mentre si muove', () => {
  const b = make([['CN', 20, 20]]);
  const m = b.deploy('miner', 12, 21);
  b.run(0.5);
  assert.strictEqual(m.hp, m.max); assert.strictEqual(S.exposed(m), false);
});
test('l\'inferno drago aumenta il danno restando sullo stesso bersaglio', () => {
  const b = make([['TH', 20, 20], far]);
  const d = b.spawn('inferno-dragon', 18, 22);
  b.run(1.2); const a = find(b, 'TH').hp; b.run(1); const early = a - find(b, 'TH').hp;
  b.run(3); const c = find(b, 'TH').hp; b.run(1); const late = c - find(b, 'TH').hp;
  assert.ok(late > early * 4, `prima ${early.toFixed(0)}/s, dopo ${late.toFixed(0)}/s`);
  assert.ok(d.hp > 0);
});
test('la strega delle rovine ricava cavalieri dalle macerie e senza macerie resta ferma', () => {
  const b = make([['BK', 20, 20], far]);
  const w = b.spawn('ruin-witch', 14, 21);
  b.run(3); near(w.x, 14, 0.01, 'si è mossa senza macerie');
  b.destroy(find(b, 'BK'));
  until(b, () => b.units.some(u => u.spec.id === 'ruin-knight'), 20);
  assert.ok(b.units.some(u => u.spec.id === 'ruin-knight'), 'nessun cavaliere');
});
test('la fornace genera firemite e si consuma', () => {
  const b = make([['BK', 30, 30], far]);
  const f = b.spawn('furnace', 10, 10);
  b.run(20);
  assert.ok(b.units.filter(u => u.spec.id === 'Firemite').length >= 4 && f.hp < f.max);
});

/* ---------------- difese ---------------- */
test('la difesa aerea ignora la terra e colpisce chi vola', () => {
  const g = make([['AD', 20, 20]]); const t = g.deploy('giant', 15, 21); g.run(5); assert.strictEqual(t.hp, t.max);
  const a = make([['AD', 20, 20]]); const d = a.deploy('dragon', 14, 21); a.run(3); assert.ok(d.hp < d.max);
});
test('il mortaio non colpisce sotto la portata minima', () => {
  const b = make([['MO', 20, 20]]); const t = b.deploy('giant', 18.4, 21.5); b.run(12); assert.strictEqual(t.hp, t.max);
});
test('la torre infernale a bersaglio singolo cresce a 1,5 e 5,25 secondi', () => {
  const b = make([['IT', 20, 20]]);
  const t = still(b.spawn('golem', 16, 21)); t.max = t.hp = 1e7;
  const rate = (from, to) => { b.run(from - b.time); const a = t.hp; b.run(to - from); return (a - t.hp) / (to - from); };
  const w = find(b, 'IT').weapon;
  near(rate(0.3, 1.3), w.stages[0], w.stages[0] * 0.15, 'prima fase');
  near(rate(2.5, 4.5), w.stages[1], w.stages[1] * 0.15, 'seconda fase');
  near(rate(7, 9), w.stages[2], w.stages[2] * 0.15, 'terza fase');
});
test('il monolite toglie una quota della vita massima', () => {
  const b = make([['MN', 20, 20]]);
  const t = still(b.spawn('golem', 15, 21));
  until(b, () => t.hp < t.max, 6);
  const w = find(b, 'MN').weapon;
  near(t.max - t.hp, w.damage + t.max * w.percent / 100, 1, 'primo colpo');
});
test('il multi-arciere colpisce tre bersagli', () => {
  const b = make([['MA', 20, 20]]);
  const list = [0, 1, 2, 3].map(i => still(b.spawn('giant', 15, 19 + i)));
  b.run(0.8);
  assert.strictEqual(list.filter(u => u.hp < u.max).length, 3);
});
test('l\'artiglieria aquila si sveglia a 200 posti schierati', () => {
  const b = make([['EA', 20, 20], far]);
  for (let i = 0; i < 9; i++) still(b.deploy('dragon', 4, 4 + i));
  b.run(15);
  assert.ok(b.units.every(u => u.hp === u.max), 'ha sparato troppo presto');
  still(b.deploy('dragon', 4, 14)); b.run(15);
  assert.ok(b.units.some(u => u.hp < u.max), 'non si è svegliata');
});
test('il soffiatore spinge indietro chi vola', () => {
  const b = make([['AS', 20, 20], far]);
  const d = b.spawn('minion', 25, 21);
  d.speed = 0; d.hit = 0;
  b.run(0.5);
  assert.ok(d.x > 26.5, `x ${d.x.toFixed(1)}`);
});
test('la torre della vendetta si attiva dopo cinque edifici distrutti', () => {
  const b = make([['RT', 20, 20], ...[0, 1, 2, 3, 4].map(i => ['BK', 2 + i * 4, 38]), far]);
  const t = still(b.spawn('giant', 15, 21));
  b.run(3); assert.strictEqual(t.hp, t.max);
  for (const v of b.buildings.filter(v => v.code === 'BK').slice(0, 5)) b.destroy(v);
  b.run(3); assert.ok(t.hp < t.max);
});
test('la tesla è nascosta finché qualcuno si avvicina o al 50% di distruzione', () => {
  const b = make([['TE', 20, 20], far]);
  assert.strictEqual(find(b, 'TE').hidden, true);
  b.destroy(find(b, 'BK')); b.run(DT);
  assert.strictEqual(find(b, 'TE').hidden, false);
  const c = make([['TE', 20, 20], far]); c.deploy('giant', 10, 21); c.run(DT); assert.strictEqual(find(c, 'TE').hidden, true); c.run(8); assert.strictEqual(find(c, 'TE').hidden, false);
});
test('la torre spinata restituisce il 9% a ogni colpo ricevuto, non sul colpo finale né ai fulmini', () => {
  const b = make([['PK', 20, 20], far], {attackerTH: 19, defenderTH: 19});
  const t = still(b.spawn('pekka', 18, 21.5));
  b.run(1.3);
  const tower = find(b, 'PK');
  b.damage(tower, 10, t); near(t.max - t.hp, t.max * 0.09, 0.01, 'riflesso');
  const hp = t.hp;
  b.cast('lightning-spell', 21.5, 21.5); b.run(1.2); assert.strictEqual(t.hp, hp);
  b.damage(tower, 1e9, t); assert.strictEqual(t.hp, hp);
});
test('la torre petardo colpisce il bersaglio e un cono dietro, a scendere come lo scagliaschegge', () => {
  // dal wiki (30/11/2026): stesso meccanismo dello Scagliaschegge, non un colpo + scintille fisse.
  // colpo pieno entro 1 cella dal bersaglio, poi cono 1-5 celle da splashDamageMax a splashDamageMin.
  const b = make([['FC', 20, 20]], {attackerTH: 19, defenderTH: 19});
  const front = still(b.spawn('pekka', 15, 21.5)), back = still(b.spawn('pekka', 13, 21.5));
  until(b, () => front.hp < front.max, 8);
  near(front.max - front.hp, 501.76, 1, 'razzo'); near(back.max - back.hp, 311, 1, 'cono, a quella distanza');
});
test('la torre bombe esplode quando cade', () => {
  const b = make([['BT', 20, 20], far]);
  const t = still(b.spawn('giant', 19.5, 22));
  b.destroy(find(b, 'BT')); b.run(2);
  assert.ok(t.hp < t.max);
});
test('il costruttore ripara gli edifici', () => {
  const b = make([['BH', 20, 20], ['BK', 23, 20]]);
  find(b, 'BK').hp -= 500; b.run(3);
  assert.ok(find(b, 'BK').hp > find(b, 'BK').max - 300);
});
test('la torre incantesimi lancia quando arriva qualcuno', () => {
  const b = make([['ST', 20, 20], far], {spellTowerMode: 'rage'});
  still(b.spawn('giant', 15, 21)); b.run(0.2);
  assert.ok(b.zones.some(z => z.kind === 'rage'));
});

/* ---------------- trappole ---------------- */
test('la bomba esplode una volta sola, ad area', () => {
  const b = make([['BM', 15, 21], far]);
  const list = [still(b.spawn('giant', 15.5, 21.2)), still(b.spawn('giant', 15.6, 21.8))];
  b.run(3);
  assert.ok(!b.traps[0].armed && list.every(u => u.max - u.hp === b.traps[0].row.damage));
});
test('la molla espelle fino alla capienza e ferisce l\'eroe', () => {
  const b = make([['SP', 15, 21], far]);
  const small = [0, 1, 2].map(i => still(b.spawn('giant', 15.5, 21.5 + i * 0.1)));
  const hero = still(b.spawn('barbarian-king', 15.5, 21.4));
  b.run(0.1);
  assert.ok(small.filter(u => u.dead).length === 3, 'giganti non espulsi');
  assert.ok(!hero.dead && hero.hp < hero.max, 'eroe non ferito');
});
test('la mina cercatrice colpisce solo chi vola; la bomba aerea ad area', () => {
  const b = make([['SM', 15, 21], far]);
  const g = still(b.spawn('giant', 15.5, 21.5)); b.run(2); assert.strictEqual(g.hp, g.max);
  const d = still(b.spawn('dragon', 15.5, 22)); b.run(2); assert.ok(d.hp < d.max);
});
test('la trappola scheletrica genera difensori e la giga bomba aspetta 18 posti', () => {
  const b = make([['SK', 15, 21], ['GG', 25, 21], far]);
  still(b.spawn('barbarian', 15.5, 21.5)); still(b.spawn('barbarian', 26, 22)); b.run(3);
  assert.ok(b.units.some(u => u.side === 'defense'));
  assert.strictEqual(b.traps[1].armed, true);
  for (let i = 0; i < 4; i++) still(b.spawn('giant', 26, 21.5 + i * 0.2));
  b.run(0.1); assert.strictEqual(b.traps[1].armed, false);
});
test('il tornado trascina verso il centro', () => {
  const b = make([['TN', 20, 20], far]);
  const u = still(b.spawn('giant', 22.4, 20.5)); b.run(1);
  assert.ok(u.x < 21.5, `x ${u.x.toFixed(2)}`);
});
test('gli scheletri evocati non fanno scattare le trappole', () => {
  const b = make([['BM', 15, 21], far]);
  b.cast('skeleton-spell', 15.5, 21.5); b.run(2);
  assert.strictEqual(b.traps[0].armed, true);
});

/* ---------------- incantesimi ---------------- */
test('fulmine: danneggia le difese ma non Municipio e depositi', () => {
  const b = make([['CN', 20, 20], ['GS', 23, 20], ['TH', 20, 23]]);
  b.cast('lightning-spell', 22.5, 22.5); b.run(1);
  const lost = c => find(b, c).max - find(b, c).hp;
  assert.ok(lost('GS') === 0 && lost('TH') === 0);
  const c = make([['CN', 20, 20]]); c.cast('lightning-spell', 21.5, 21.5); c.run(1);
  assert.ok(find(c, 'CN').hp < find(c, 'CN').max);
});
test('gelo: le difese si fermano per la durata', () => {
  const b = make([['CN', 20, 20], far]);
  const t = still(b.spawn('giant', 15, 21)); b.cast('freeze-spell', 21.5, 21.5); b.run(5);
  const hp = t.hp; b.run(1); assert.strictEqual(t.hp, hp); b.run(5); assert.ok(t.hp < hp);
});
test('furia: più danni e più velocità, senza sommarsi con la rapidità', () => {
  // TH19 fisso: la rapidità ha un livello (l'8°) che si sblocca solo da lì, altrimenti il test
  // prenderebbe per sbaglio l'ultimo livello del database invece di quello davvero usabile in battaglia
  const b = make([far], {attackerTH: 19, defenderTH: 19});
  const u = b.spawn('barbarian', 10, 10);
  b.cast('rage-spell', 10, 10); b.cast('haste-spell', 10, 10); u.state.behaviour = () => true; b.run(1.2);
  b.refresh(u);
  assert.ok(u.mod.dmg > 1.5 && u.mod.dmg < 2.2, `danno x${u.mod.dmg}`);
  const rage = DB.spells['rage-spell'].dataLevels.at(-1).speedIncrease / 8, haste = DB.spells['haste-spell'].dataLevels.at(-1).speedIncrease / 8;
  near(u.mod.speed, Math.max(rage, haste), 0.01, 'velocità');
});
test('cura: ripristina vita a impulsi', () => {
  const b = make([far]);
  const u = still(b.spawn('golem', 10, 10)); u.hp = 100; b.cast('healing-spell', 10, 10); b.run(14);
  const row = S.levelRow(DB.spells['healing-spell'], 18);
  near(u.hp - 100, row.healingPerPulse * DB.spells['healing-spell'].pulses, row.healingPerPulse * 2, 'cura totale');
});
test('salto: si attraversano i muri senza romperli', () => {
  const b = make([['GS', 20, 20], ...Array.from({length: 24}, (_, k) => ['W', 16, 10 + k])]);
  const u = b.deploy('barbarian', 12, 21.5); b.cast('jump-spell', 16.5, 21.5); b.run(8);
  assert.ok(u.x > 17 && !b.buildings.some(v => v.wall && v.hp < v.max), `x ${u.x.toFixed(1)}`);
});
test('terremoto: quattro abbattono qualsiasi muro; sugli edifici rende sempre meno', () => {
  const b = make([['W', 20, 20], ['CN', 23, 20], far]);
  const hits = [];
  for (let i = 0; i < 4; i++) { const hp = find(b, 'CN').hp; b.cast('earthquake-spell', 21.5, 20.5); b.run(1.4); hits.push(hp - find(b, 'CN').hp); }
  assert.ok(find(b, 'W').dead, 'muro in piedi');
  assert.ok(hits[0] > hits[1] && hits[1] > hits[2]);
});
test('veleno: rallenta e consuma i difensori, non gli edifici', () => {
  const b = make([['CN', 20, 20], far]);
  const d = still(b.spawn('dragon', 21, 24, 'defense')); b.cast('poison-spell', 21, 23); b.run(6);
  assert.ok(d.hp < d.max && find(b, 'CN').hp === find(b, 'CN').max);
  b.refresh(d); assert.ok(d.mod.move < 1);
});
test('invisibilità: le difese non vedono le truppe dentro l\'area', () => {
  const b = make([['CN', 20, 20], far]);
  const t = still(b.spawn('giant', 16, 21)); b.cast('invisibility-spell', 16, 21); b.run(1.6);
  const hp = t.hp; b.run(2.5);
  assert.strictEqual(t.hp, hp); b.run(5); assert.ok(t.hp < hp);
});
test('clonazione, richiamo e rianimazione', () => {
  const b = make([far]);
  still(b.spawn('pekka', 10, 10)); b.cast('clone-spell', 10, 10); b.run(2);
  assert.strictEqual(b.units.filter(u => u.state.clone).length, 1);
  b.cast('recall-spell', 10, 10); b.run(2);
  assert.ok(b.reserve && b.reserve.length >= 1);
  assert.ok(b.redeploy(0, 6, 6));
  const h = b.deployHero('barbarian-king', 20, 5); h.state.used = true; b.damage(h, 1e9, null); assert.ok(h.dead);
  b.cast('revive-spell', 20, 5); b.run(1.5); assert.ok(!h.dead && h.hp > 0);
});
test('ira: anche gli arcieri puntano le difese', () => {
  const b = make([['BK', 14, 20], ['CN', 28, 20], far]);
  const a = b.deploy('archer', 9, 21); b.cast('angry-spell', 9, 21); b.run(1.5);
  assert.strictEqual(a.target.code, 'CN');
});
test('sovracrescita: edificio fermo e ignorato', () => {
  const b = make([['CN', 20, 20], ['BK', 30, 20]]);
  b.cast('overgrowth-spell', 21.5, 21.5); b.run(1.4);
  const t = b.deploy('barbarian', 15, 21); b.run(1);
  assert.ok(t.target.code === 'BK' && t.hp === t.max);
});
test('totem: attira le difese', () => {
  const b = make([['CN', 20, 20], far]);
  const g = still(b.spawn('giant', 17, 24)); b.cast('totem-spell', 15, 21); b.run(1.9);
  const hp = g.hp; b.run(4);
  const totem = b.units.find(u => u.state.taunt);
  assert.ok(totem && totem.hp < totem.max && g.hp === hp);
});
test('blocco di ghiaccio: quasi immuni ma fermi', () => {
  const b = make([far]);
  const g = b.spawn('giant', 10, 10); b.cast('ice-block-spell', 10, 10); b.run(1.4);
  const x = g.x, hp = g.hp; b.damage(g, 1000, null); b.run(0.5);
  assert.ok(g.x === x && hp - g.hp < 100);
});
test('Eroico: meno danni e muri attraversati', () => {
  const b = make([['GS', 20, 20], ...Array.from({length: 24}, (_, k) => ['W', 16, 10 + k])], {attackerTH: 19, defenderTH: 19});
  const t = b.deploy('barbarian', 13, 21.5); b.cast('heroic-spell', 16.5, 21.5); b.run(1.4);
  const hp = t.hp; b.damage(t, 100, null); near(hp - t.hp, 60, 0.01, 'danno ridotto');
  b.run(6); assert.ok(t.x > 17);
});

/* ---------------- eroi, famigli, assedio, difensori ---------------- */
test('gli equipaggiamenti aggiungono vita e danni all\'eroe', () => {
  const b = make([far]);
  const plain = b.spawn('barbarian-king', 5, 5), geared = b.deployHero('barbarian-king', 6, 6, {equipment: ['spiky-ball', 'snake-bracelet']});
  assert.ok(geared.max > plain.max && geared.row.dps > plain.row.dps);
});
test('l\'abilità si attiva da sola quando l\'eroe sta per morire, una volta', () => {
  const b = make([far]);
  const h = b.deployHero('barbarian-king', 6, 6, {equipment: ['barbarian-puppet', 'rage-vial']});
  b.damage(h, 1e9, null);
  assert.ok(!h.dead && h.state.used && h.hp > 1);
  assert.ok(b.units.filter(u => u.spec.id === 'barbarian').length > 10);
  b.damage(h, 1e9, null); assert.ok(h.dead);
});
test('tomo eterno: alleati invulnerabili', () => {
  const b = make([far]);
  const w = b.deployHero('grand-warden', 6, 6, {equipment: ['eternal-tome', 'life-gem']});
  const g = still(b.spawn('giant', 7, 7));
  b.activate(w); b.run(0.5);
  assert.strictEqual(b.damage(g, 500, null), 0);
});
test('palla spinata e palla di fuoco colpiscono gli edifici', () => {
  const b = make([['CN', 20, 20], ['AT', 24, 20], far]);
  const k = b.deployHero('barbarian-king', 6, 21, {equipment: ['spiky-ball']}); b.activate(k); b.run(2);
  assert.ok(find(b, 'CN').hp < find(b, 'CN').max && find(b, 'AT').hp < find(b, 'AT').max);
});
test('la campionessa reale salta i muri e punta le difese', () => {
  const b = make([['CN', 24, 20], ['BK', 14, 24], ...Array.from({length: 24}, (_, k) => ['W', 18, 10 + k])]);
  const c = b.deployHero('royal-champion', 12, 21);
  b.run(3); assert.strictEqual(c.target.code, 'CN');
  until(b, () => find(b, 'CN').dead, 40);
  assert.ok(!b.buildings.some(v => v.wall && v.hp < v.max));
});
test('l\'unicorno cura l\'eroe; la fenice lo tiene in vita un\'ultima volta', () => {
  const b = make([far]);
  const h = b.deployHero('barbarian-king', 6, 6, {pet: 'unicorn'}); h.state.behaviour = () => true; h.hp = 1000; b.run(5);
  assert.ok(h.hp > 1200);
  const c = make([far]);
  const q = c.deployHero('archer-queen', 6, 6, {pet: 'phoenix'}); q.state.used = true; c.damage(q, 1e9, null);
  assert.ok(!q.dead && c.damage(q, 1e9, null) === 0);
  c.run(12); assert.ok(q.dead);
});
test('lo sfondamuro avanza verso il Municipio e libera il carico quando muore', () => {
  const b = make([['TH', 26, 20], ...Array.from({length: 24}, (_, k) => ['W', 18, 10 + k])]);
  const w = b.deploySiege('wall-wrecker', 10, 21.5, {cargo: [{id: 'pekka', count: 2}]});
  until(b, () => b.buildings.some(v => v.wall && v.dead), 40);
  assert.ok(b.buildings.some(v => v.wall && v.dead), 'muri intatti');
  b.activate(w);
  assert.strictEqual(b.units.filter(u => u.spec.id === 'pekka').length, 2);
});
test('la caserma d\'assedio genera truppe', () => {
  const b = make([['BK', 30, 30], far]);
  b.deploySiege('siege-barracks', 6, 6); b.run(15);
  assert.ok(b.units.filter(u => u.spec.id === 'wizard' || u.spec.id === 'pekka').length >= 5);
});
test('squadra del TH19: composizione e invulnerabilità iniziale', () => {
  const b = make([far], {attackerTH: 19, defenderTH: 19});
  b.deploySquad('squad-dragon', 6, 6); b.run(1.2);
  const list = b.units.filter(u => u.side === 'attack');
  assert.strictEqual(list.length, 4);
  assert.strictEqual(b.damage(list[2], 100, null), 0);
});
test('il castello del clan libera i difensori quando ci si avvicina', () => {
  const b = make([['CC', 20, 20], far], {defenders: {castle: [{id: 'dragon', count: 2}]}});
  b.run(1); assert.strictEqual(b.alive('defense').length, 0);
  still(b.spawn('giant', 12, 21)); b.run(2);
  assert.strictEqual(b.alive('defense').length, 2);
});
test('eroe in difesa dallo stendardo riconosciuto; il guardiano dal santuario', () => {
  const b = make([['HB', 20, 20, {variant: 'archer-queen'}], ['GU', 26, 20, {variant: 'longshot'}], far]);
  assert.deepStrictEqual(b.alive('defense').map(u => u.spec.id).sort(), ['archer-queen', 'longshot']);
  const g = b.alive('defense').find(u => u.spec.id === 'longshot');
  const t = still(b.spawn('giant', 20, 28)); b.run(6);
  assert.ok(t.hp < t.max && g.hp > 0);
});
test('le truppe e i difensori si combattono', () => {
  const b = make([['CC', 20, 20]], {defenders: {castle: [{id: 'barbarian', count: 5}]}});
  for (let i = 0; i < 3; i++) b.deploy('pekka', 14, 20 + i);
  b.run(30);
  assert.strictEqual(b.alive('defense').length, 0);
});

test("nessun identificativo di squadra coincide con quello di un'unità o di un incantesimo", () => {
  const taken = new Set(['troops', 'siege', 'heroes', 'pets', 'summons', 'guardians', 'spells'].flatMap(k => Object.keys(DB[k])));
  assert.deepStrictEqual(Object.keys(S.SQUADS).filter(id => taken.has(id)), []);
});

/* ---------------- meccaniche aggiunte il 30/11/2026 ---------------- */
const nineteen = {attackerTH: 19, defenderTH: 19};
const all = (b, id) => b.units.filter(u => u.spec.id === id && !u.dead);

test('squadre: resistenza all\'area al livello 3, nessuna abilità sotto il TH19', () => {
  const b = make([far], nineteen);
  b.deploySquad('squad-barch', 6, 6); b.run(1.2);
  const list = all(b, 'barbarian');
  S.area(b, null, 6, 6, 8, 5, {side: 'defense'});
  assert.strictEqual(b.units.filter(u => u.side === 'attack' && u.hp < u.max).length, 5);
  assert.strictEqual(list.length, 15);
  const low = make([far]);
  low.deploySquad('squad-dragon', 6, 6); low.run(1.2);
  assert.ok(low.damage(low.units[0], 100, null) > 0);
});
test('squadra di cuccioli: i compagni non spengono la furia', () => {
  const b = make([far], nineteen);
  b.deploySquad('squad-baby-dragon', 6, 6); b.run(0.5);
  assert.ok(all(b, 'baby-dragon').every(u => u.state.enraged));
});
test('la cacciatrice di teste fa molto più male agli eroi', () => {
  const b = make([far]);
  const king = still(b.spawn('barbarian-king', 12, 20, 'defense')), h = b.spawn('headhunter', 10, 20);
  until(b, () => king.hp < king.max, 5);
  assert.ok(king.max - king.hp > 3 * h.hit, `danno ${king.max - king.hp}`);
});
test('super stregone: i salti della catena fanno il danno indicato', () => {
  const b = make([['BK', 20, 20], ['BK', 24, 20], ['BK', 28, 20]]);
  const w = b.spawn('super-wizard', 17.5, 21.5);
  until(b, () => b.buildings[1].hp < b.buildings[1].max, 8); b.run(0.5);
  near(b.buildings[2].max - b.buildings[2].hp, w.row.chainDamagePerShot, 1, 'terzo bersaglio');
});
test('otto guaritrici sullo stesso ferito rendono come cinque', () => {
  const heal = n => {
    const b = make([far]);
    const g = still(b.spawn('golem', 10, 10)); g.max = g.hp = 1e6; g.hp = 1000;
    for (let i = 0; i < n; i++) b.spawn('healer', 12, 10 + i * 0.05);
    b.run(1); const from = g.hp; b.run(7); return g.hp - from;
  };
  near(heal(8) / heal(1), 5, 0.4, 'resa');
});
test('il druido diventa orso a tempo', () => {
  const b = make([far]);
  b.spawn('druid', 6, 6); b.run(29); assert.strictEqual(all(b, 'Druid_Tank').length, 0);
  b.run(2); assert.deepStrictEqual([all(b, 'druid').length, all(b, 'Druid_Tank').length], [0, 1]);
});
test('yetimiti solo dopo i primi 1200 danni; il super yeti libera electromiti da 800', () => {
  const b = make([far]);
  const y = still(b.spawn('yeti', 6, 6)), s = still(b.spawn('super-yeti', 12, 6));
  b.damage(y, 1100, null); b.damage(s, 700, null);
  assert.deepStrictEqual([all(b, 'Yetimite').length, all(b, 'Electromite').length], [0, 0]);
  b.damage(y, 200, null); b.damage(s, 200, null);
  assert.ok(all(b, 'Yetimite').length > 0); assert.strictEqual(all(b, 'Electromite').length, 2);
});
test('golem meteoritico: due meteormiti che scavalcano i muri e, senza bersagli vicini, si ricompongono', () => {
  const b = make([['BK', 38, 38]]);
  const g = b.spawn('meteor-golem', 6, 6); b.damage(g, 1e9, null);
  const mites = all(b, 'meteor-golem');
  assert.ok(mites.length === 2 && mites.every(m => m.state.mite && m.jumps));
  b.run(8);
  const left = all(b, 'meteor-golem');
  assert.ok(left.length === 1 && !left[0].state.mite && left[0].max < g.max);
});
test('il firemite lascia una pozza di fuoco', () => {
  const b = make([['BK', 20, 20]]);
  b.spawn('Firemite', 17, 21.5); b.run(2);
  assert.ok(b.zones.some(z => z.kind === 'burn'));
  const hp = b.buildings[0].hp; b.run(3); assert.ok(b.buildings[0].hp < hp);
});
test('il tronco del Logger travolge e spinge anche chi sta dietro', () => {
  const b = make([far]);
  b.spawn('logger', 10, 20, 'defense');
  const front = still(b.spawn('giant', 15, 20)), back = still(b.spawn('giant', 18, 20));
  until(b, () => front.hp < front.max, 8);
  assert.ok(back.hp < back.max && back.x > 18);
});
test('corona oscura: tre scatti, uno ogni 60 posti caduti', () => {
  const b = make([far]);
  const p = b.deployHero('minion-prince', 6, 6, {equipment: ['dark-crown']}); p.state.behaviour = () => true;
  const hit = p.hit; b.step();
  assert.strictEqual(p.hit, hit);
  for (let i = 0; i < 6; i++) b.damage(b.spawn('dragon', 20, 20), 1e9, null);
  b.step(); const two = p.hit;
  for (let i = 0; i < 10; i++) b.damage(b.spawn('dragon', 20, 20), 1e9, null);
  b.step(); assert.ok(two > hit && p.hit > two);
  near(p.hit / hit, 1.3, 0.01, 'massimo');
});
test('zaino a razzo: attraversa il villaggio intoccabile e brucia la scia', () => {
  const b = make([['CN', 14, 14], ['AT', 26, 26], far]);
  const d = b.deployHero('dragon-duke', 6, 6, {equipment: ['rocket-backpack']}); b.activate(d); b.run(0.1);
  assert.strictEqual(b.damage(d, 100, null), 0);
  b.run(2.5);
  assert.ok(d.x > 20 && find(b, 'CN').hp < find(b, 'CN').max && find(b, 'AT').hp < find(b, 'AT').max);
});
test('pendaglio del portale: richiama Principe e vicini, che tornano curati e veloci', () => {
  const b = make([far]);
  const p = b.deployHero('minion-prince', 6, 6, {equipment: ['portal-pendant']}), g = b.spawn('giant', 7, 7), away = b.spawn('giant', 30, 5);
  g.hp = 100; b.activate(p);
  assert.ok(p.dead && g.dead && !away.dead && b.reserve.length === 2);
  const back = b.redeploy(b.reserve.indexOf(g), 10, 10); b.step();
  assert.ok(back.hp > 100 && back.mod.speed > 0);
});
test('il Principe che cade senza aver usato il pendaglio viene richiamato', () => {
  const b = make([far]);
  const p = b.deployHero('minion-prince', 6, 6, {equipment: ['portal-pendant']});
  b.damage(p, 1e9, null);
  assert.ok(b.reserve.includes(p) && p.hp > 0);
});
test('cavallo di legno: salta i muri solo per un tempo', () => {
  const b = make([far]);
  const k = b.deployHero('barbarian-king', 6, 6, {equipment: ['stick-horse']}); k.state.behaviour = () => true;
  b.run(1); assert.ok(k.mod.jump && k.mod.speed > 0);
  b.run(40); assert.ok(!k.mod.jump && !k.mod.speed);
});
test('duca drago: furia solo senza alleati in volo vicini', () => {
  const b = make([far]);
  const d = b.deployHero('dragon-duke', 6, 6); b.step();
  assert.strictEqual(d.state.dmgMult, 2);
  still(b.spawn('dragon', 8, 6)); b.step(); assert.strictEqual(d.state.dmgMult, 1);
});
test('le gemme del custode toccano al massimo 260 posti', () => {
  const b = make([far]);
  const w = b.deployHero('grand-warden', 10, 10, {equipment: ['rage-gem', 'life-gem']}); w.state.behaviour = () => true;
  for (let i = 0; i < 20; i++) still(b.spawn('dragon', 10 + (i % 5) * 0.3, 10 + Math.floor(i / 5) * 0.3));
  b.run(1);
  assert.strictEqual(all(b, 'dragon').filter(u => u.mod.dmg > 1).length, 13);
});
test('furia: sugli eroi rende la metà; le macchine d\'assedio ne sono immuni', () => {
  const b = make([far]);
  const k = still(b.spawn('barbarian-king', 10, 10)), g = still(b.spawn('giant', 10.5, 10)), s = still(b.spawn('wall-wrecker', 10, 10.5));
  b.cast('rage-spell', 10, 10); b.run(2);
  near(k.mod.dmg - 1, (g.mod.dmg - 1) / 2, 0.001, 'eroe');
  assert.strictEqual(s.mod.dmg, 1);
});
test('gli incantesimi agiscono dopo lancio e carica', () => {
  const b = make([['CN', 20, 20], far]);
  b.cast('freeze-spell', 21.5, 21.5); b.run(1); assert.ok(!find(b, 'CN').fx.freeze);
  b.run(0.2); assert.ok(find(b, 'CN').fx.freeze);
});
test('mongolfiera da battaglia: bombarda in volo e al Municipio libera il carico', () => {
  const b = make([['TH', 26, 20], ['CN', 18, 20], far]);
  const s = b.deploySiege('battle-blimp', 10, 22, {cargo: [{id: 'pekka', count: 2}]});
  until(b, () => s.dead, 30);
  assert.ok(s.dead && all(b, 'pekka').length === 2 && find(b, 'CN').hp < find(b, 'CN').max);
});
test('lancia tronchi: colpisce da lontano quello che ha davanti', () => {
  const b = make([['TH', 27, 20], ['CN', 22, 20]]);
  b.deploySiege('log-launcher', 10, 21.7); b.run(3);
  assert.ok(find(b, 'TH').hp < find(b, 'TH').max && find(b, 'CN').hp < find(b, 'CN').max);
});
test('frantumasassi: colpo pieno al centro e onda più debole intorno', () => {
  const b = make([['CN', 20, 20], ['BK', 23, 20]]);
  b.deploySiege('stone-slammer', 17, 21.5); until(b, () => b.buildings[0].hp < b.buildings[0].max, 10);
  const core = b.buildings[0].max - b.buildings[0].hp, ring = b.buildings[1].max - b.buildings[1].hp;
  assert.ok(ring > 0 && ring < core);
});
test('catapulta di fiamme: lascia il terreno in fiamme', () => {
  const b = make([['CN', 24, 20], far]);
  b.deploySiege('flame-flinger', 15, 21.5); b.run(8);
  assert.ok(b.zones.some(z => z.kind === 'burn'));
});
test('caserma d\'assedio: dopo le sue truppe esce il carico; dura 30 secondi', () => {
  const b = make([far]);
  b.buildings[0].max = b.buildings[0].hp = 1e9;
  const s = b.deploySiege('siege-barracks', 6, 6, {cargo: [{id: 'dragon', count: 1}]});
  b.run(29); assert.ok(!s.dead && all(b, 'dragon').length === 1);
  b.run(2); assert.ok(s.dead && all(b, 'dragon').length === 1);
});
test('Municipio 19: al primo colpo escono i difensori scelti', () => {
  const run = options => {
    const b = make([['TH', 20, 20], far], {...nineteen, ...options});
    b.damage(find(b, 'TH'), 10, null); b.run(2); return b.alive('defense').map(u => u.spec.id);
  };
  assert.strictEqual(run({}).filter(id => id === 'barbarian').length, 15);
  assert.strictEqual(run({defenders: {townHallTroop: 'wizard'}}).length, 4);
  assert.strictEqual(run({defenders: {townHallTroop: 'none'}}).length, 0);
});
test('il mortaio spinge le truppe leggere', () => {
  const b = make([['MO', 20, 20], far]);
  const a = still(b.spawn('barbarian', 14, 21.5)), c = still(b.spawn('barbarian', 14.5, 21.5));
  a.max = a.hp = c.max = c.hp = 1e6; b.run(8);
  assert.ok(Math.abs(a.x - 14) + Math.abs(c.x - 14.5) > 0.5);
});
test('il costruttore cammina fino all\'edificio prima di ripararlo', () => {
  const b = make([['BH', 20, 20], ['BK', 26, 20]]);
  const house = find(b, 'BK'); house.hp -= 500;
  b.run(0.5); assert.strictEqual(house.hp, house.max - 500);
  b.run(4); assert.ok(house.hp > house.max - 500);
});
test('artiglieria del Municipio 17: i colpi lasciano fuoco', () => {
  const b = make([['TH', 20, 20], far], {attackerTH: 17, defenderTH: 17});
  const g = still(b.spawn('golem', 15, 21.5)); b.damage(find(b, 'TH'), 10, null); b.run(8);
  assert.ok(g.hp < g.max && b.log !== null && b.zones.some(z => z.kind === 'burn'));
});
for (const slug of Object.keys(DB.crafted)) test(`difesa creata ${slug}: fa il suo effetto`, () => {
  const b = make([['CS', 20, 20], ['HB', 30, 30, {variant: 'barbarian-king'}], far], {craftedDefense: slug});
  if (slug === 'hero-bell') {
    const king = b.alive('defense')[0], plain = make([['HB', 30, 30, {variant: 'barbarian-king'}], far]).alive('defense')[0];
    assert.ok(king.max > plain.max && king.hit > plain.hit);
    b.destroy(find(b, 'CS')); near(king.max, plain.max, 0.5, 'dopo la caduta');
    return;
  }
  const air = DB.crafted[slug].targets === 'air';
  // il lancialava ha una zona morta di 6 celle (dal wiki): va piazzato più lontano dal centro
  const tx = slug === 'lava-launcher' ? 12 : 17;
  // l'alveare spara solo lungo 4 direzioni diagonali fisse: il bersaglio va messo esattamente su una di quelle
  const cs = find(b, 'CS');
  const [sx, sy] = slug === 'bomb-hive' ? [cs.x + 5, cs.y + 5] : [tx, 21.5];
  const t = still(b.spawn(air ? 'dragon' : 'golem', sx, sy)); t.max = t.hp = 1e6;
  b.run(10);
  assert.ok(t.hp < t.max || t.x !== sx || t.fx.hooked, 'nessun effetto');
});
test('la candela passa da sei a quattro a tre fiamme', () => {
  const hurt = from => {
    const b = make([['CS', 20, 20], far], {craftedDefense: 'hot-candle'});
    const t = still(b.spawn('golem', 15, 21.5)); t.max = t.hp = 1e7;
    b.time = from; b.firstDeploy = 0; const hp = t.hp; b.run(10); return hp - t.hp;
  };
  const first = hurt(0);
  near(hurt(90) / first, 4 / 6, 0.05, 'primo scioglimento'); near(hurt(150) / first, 3 / 6, 0.05, 'secondo');
});
test('la strega delle rovine richiamata e rimessa in campo riparte', () => {
  const b = make([['BK', 20, 20], ['GS', 30, 30], far]);
  b.destroy(find(b, 'BK'));
  const w = b.deploy('ruin-witch', 12, 21.5); b.run(0.5);
  b.cast('recall-spell', w.x, w.y); b.run(1.5);
  assert.ok(w.dead && b.reserve.includes(w));
  b.redeploy(0, 12, 21.5); b.run(12);
  assert.ok(all(b, 'ruin-knight').length >= 1);
});
test('sfera oscura: attraversa il villaggio e rallenta quello che tocca', () => {
  const b = make([['CN', 20, 20], ['AT', 30, 22], far]);
  const p = b.deployHero('minion-prince', 6, 21.5, {equipment: ['dark-orb']}); p.state.behaviour = () => true;
  b.activate(p); b.run(3);
  assert.ok(['CN', 'AT'].every(c => find(b, c).hp < find(b, c).max && find(b, c).fx.darkOrb));
});
test('i minatori restano allo scoperto un secondo prima di scavare di nuovo', () => {
  const b = make([['GM', 20, 20], ['GM', 28, 20], far]);
  const m = b.deploy('miner', 17, 21.5);
  until(b, () => b.buildings[0].dead, 60); b.run(0.5);
  assert.ok(S.exposed(m)); b.run(1.2); assert.ok(!S.exposed(m));
});
test('i pipistrelli escono un po\' alla volta', () => {
  const b = make([far]);
  b.cast('bat-spell', 10, 10); b.run(3);
  const early = all(b, 'SpellBat').length; b.run(14);
  assert.ok(early > 0 && all(b, 'SpellBat').length > early * 2);
});
test('dalle registrazioni: primo colpo del barbaro dopo una cadenza; il mortaio aspetta prima di sparare', () => {
  const b = make([['BK', 20, 20], far]);
  const t = b.deploy('barbarian', 17, 21.5), hp = b.buildings[0].hp;
  const arrive = until(b, () => !t.moving && b.time > DT * 2), hit = until(b, () => b.buildings[0].hp < hp);
  near(hit - arrive, t.every, 0.11, 'primo colpo');
  const m = make([['MO', 20, 20], far]);
  still(m.spawn('golem', 12, 21.5));
  const shot = until(m, () => m.effects.some(e => e.kind === 'shot'), 5);
  near(shot, 1.2, 0.11, 'primo sparo');
});
test('la fenice è un uovo finché l\'eroe sta per cadere, poi combatte', () => {
  const b = make([['CN', 20, 20], far]);
  const q = b.deployHero('minion-prince', 14, 21.5, {pet: 'phoenix', equipment: []}), egg = q.state.pet;
  q.state.used = true; b.run(1);
  assert.ok(!S.exposed(egg) && b.unsupported.size === 0);
  b.damage(q, 1e9, null); b.run(0.5);
  assert.ok(!egg.dead && S.exposed(egg) && egg.state.hatched);
});

/* ---------------- prestazioni ---------------- */
test('un villaggio pieno con un esercito grande si calcola in fretta', () => {
  const objects = [];
  for (let i = 0; i < 90; i++) objects.push([['CN', 'AT', 'GS', 'WZ', 'BK'][i % 5], 4 + (i % 10) * 4, 4 + Math.floor(i / 10) * 4]);
  for (let i = 3; i <= 40; i++) objects.push(['W', i, 3], ['W', i, 40]);
  for (let j = 4; j <= 39; j++) objects.push(['W', 3, j], ['W', 40, j]);
  const b = make(objects);
  for (let i = 0; i < 80; i++) b.deploy(['barbarian', 'giant', 'wizard', 'balloon', 'witch'][i % 5], -2 + (i % 3) * 0.5, 5 + (i % 30));
  const start = Date.now();
  b.run(180);
  const ms = Date.now() - start;
  console.log(`      ${b.units.length} unità in tutto, distruzione ${b.destruction}%, calcolo ${ms} ms`);
  assert.ok(ms < 20000);
});

console.log(`${passed} superati, ${failed} falliti`);
