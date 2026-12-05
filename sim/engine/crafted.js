/* Difese create: ogni modello colpisce a modo suo. Vita e danni vengono dai moduli (portati al massimo);
   portate, cadenze e raggi che non risultano pubblicati sono ipotesi, raccolte in S.HYPOTHESIS.crafted. */
(function (S) {
  'use strict';
  const {DT} = S;
  const hypot = Math.hypot;
  const D = S.defense;

  const H = Object.assign(S.HYPOTHESIS, {
    crafted: {
      'air-bombs': {range: 11, splash: 1.5},   // confermato dal wiki (30/11/2026); ora letto da stats, questa è solo riserva
      'bomb-hive': {splash: 1, width: 0.5},   // cadenza ora da stats; ciclo di direzioni fisse e "sempre attivo" implementati dal wiki (1/12/2026); raggio scoppio e corridoio restano stimati
      'cake-a-pult': {},
      'crusher-mortar': {bounces: 3, hop: 2},   // portata, min e cadenza confermati dal wiki (30/11/2026) ora letti da stats; rimbalzi 3 (non 2); salto fra un rimbalzo e l'altro resta stimato
      'flame-spinner': {turn: Math.PI / 8, width: 0.7, rest: 4},   // portata e cadenza da stats; pausa di 4s fra una raffica e l'altra dal wiki (1/12/2026); rotazione e larghezza del raggio restano stimate
      'hero-bell': {},
      'hero-hunter': {},
      'hook-tower': {drop: 1},   // portata e raggio morto ora da stats (wiki, 30/11/2026); distanza di strappo (drop) resta stimata
      'hot-candle': {},
      'lava-launcher': {pool: 2.5, poolTime: 20, poolShare: 0.71},   // cadenza, zona morta, raggio lava e durata ora dal wiki (30/11/2026); quota del danno che va nella pozza di lava resta una media stimata (varia poco col livello, 0,69-0,73 nei dati reali)
      'light-beam': {fade: 0.7},   // portata ora da stats (wiki, 30/11/2026); dissolvenza 0,7 ricavata dal rapporto esatto fra danno minimo e massimo del wiki (era stimata 0,6)
      'roaster': {range: 8, every: 0.15, rest: 2},
    },
  });

  /* il momento del primo schieramento: da lì la candela comincia a sciogliersi */
  S.hooks.spawn.push((battle, u) => { if (u.side === 'attack' && battle.firstDeploy === undefined) battle.firstDeploy = battle.time; });

  /* ricarica comune: restituisce il bersaglio quando è ora di sparare */
  const ready = (battle, b, w) => {
    const taunt = battle.units.find(u => u.state.taunt && D.valid(battle, b, w, u));
    if (!b.target || !D.valid(battle, b, w, b.target) || (taunt && b.target !== taunt)) b.target = D.pick(battle, b, w);
    b.cooldown = b.cooldown || 0;
    if (!b.target) { b.cooldown = Math.max(0, b.cooldown - DT); return null; }
    b.cooldown -= DT * b.mod.rate;
    if (b.cooldown > 1e-9) return null;
    b.cooldown += w.every;
    return b.target;
  };
  /* come sopra per chi sceglie da sé i bersagli: vero quando la ricarica è finita */
  const loaded = (b) => { b.cooldown = Math.max(0, (b.cooldown || 0) - DT * b.mod.rate); return b.cooldown <= 1e-9; };
  const shooter = hit => (battle, b, w) => { const t = ready(battle, b, w); if (t) hit(battle, b, w, t, w.damage * b.mod.dmg); };
  const flight = (b, w, t) => hypot(t.x - b.x, t.y - b.y) / (w.projectile || 8);
  const along = (b, t) => { const d = hypot(t.x - b.x, t.y - b.y) || 1; return [(t.x - b.x) / d, (t.y - b.y) / d]; };

  const STEP = {
    'air-bombs': shooter(D.lob),

    // torta esplosiva: colpo ad area, poi la sorpresa che scoppia nello stesso punto
    'cake-a-pult': shooter((battle, b, w, t, amount) => {
      const x = t.x, y = t.y, wait = flight(b, w, t) + w.fuse, power = b.mod.dmg;
      D.lob(battle, b, w, t, amount);
      battle.later(wait, () => D.blast(battle, b, w, x, y, w.boomRadius, w.boom * power, 'both'));
    }),

    // cacciatrice: prima gli eroi (danno doppio); le carte avvelenano e rallentano
    'hero-hunter': shooter((battle, b, w, t, amount) => {
      D.launch(battle, b, w, t, amount);
      battle.later(flight(b, w, t), () => {
        const p = w.poison;
        if (!t.dead && p) battle.status(t, 'cardPoison', {poison: p.maxDamagePerSecond * S.HYPOTHESIS.poisonShare,
          slowMove: p.speedDecrease, slowRate: p.attackRateDecrease}, w.poisonTime);
      });
    }),

    /* candela: sei fiammelle divise tra i più vicini (se sono meno, a giro: il più vicino ne prende di più),
       poi quattro e tre man mano che si scioglie */
    'hot-candle': (battle, b, w) => {
      if (!loaded(b)) return;
      const list = D.byDistance(b, D.candidates(battle, b, w));
      if (!list.length) return;
      const since = battle.firstDeploy === undefined ? 0 : battle.time - battle.firstDeploy;
      const phase = since >= w.secondDecay ? 2 : since >= w.seconds + 1 ? 1 : 0;
      b.cooldown = w.every;
      const taunt = list.find(u => u.state.taunt);
      for (let k = 0; k < w.counts[phase]; k++) D.launch(battle, b, w, taunt || list[k % list.length], w.damage * b.mod.dmg);
    },

    // arpione: tira a sé il più lontano (non le macchine d'assedio) e lo stordisce
    'hook-tower': (battle, b, w) => {
      if (!loaded(b)) return;
      const list = D.byDistance(b, D.candidates(battle, b, w).filter(u => u.kind !== 'siege'));
      const u = list[list.length - 1];
      if (!u) return;
      b.cooldown = w.every;
      const [dx, dy] = along(b, u), reach = b.size / 2 + H.crafted['hook-tower'].drop;
      battle.fx('shot', {x: b.x, y: b.y, tx: u.x, ty: u.y, air: u.flying}, 0.3);
      if (hypot(u.x - b.x, u.y - b.y) > reach) { u.x = b.x + dx * reach; u.y = b.y + dy * reach; u.path = null; u.state.engaged = false; }
      battle.status(u, 'hooked', {frozen: true}, w.stun);
    },

    // alveare: sempre attivo anche senza bersagli, spara dritto in un ciclo fisso di 4 direzioni diagonali
    // (sud-est, sud-ovest, nord-ovest, nord-est), senza scegliere un bersaglio (dal wiki, 1/12/2026)
    'bomb-hive': (battle, b, w) => {
      if (!loaded(b)) return;
      const DIRS = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
      b.dir = b.dir === undefined ? 0 : (b.dir + 1) % 4;
      const [ux, uy] = DIRS[b.dir], len = hypot(ux, uy), dx = ux / len, dy = uy / len;
      const width = H.crafted['bomb-hive'].width;
      const first = D.byDistance(b, D.candidates(battle, b, w).filter(u => Math.abs((u.x - b.x) * dy - (u.y - b.y) * dx) <= width
        && (u.x - b.x) * dx + (u.y - b.y) * dy > 0))[0];
      battle.fx('shot', {x: b.x, y: b.y, tx: b.x + dx * w.range, ty: b.y + dy * w.range}, 0.2);
      if (!first) return;
      const x = first.x, y = first.y, air = first.flying, amount = w.damage * b.mod.dmg;
      battle.later(flight(b, w, first), () => D.blast(battle, b, w, x, y, w.splash, amount, air ? 'air' : 'ground'));
    },

    // mortaio frantumatore: il masso rimbalza oltre il punto colpito
    'crusher-mortar': shooter((battle, b, w, t, amount) => {
      const [dx, dy] = along(b, t), x = t.x, y = t.y, rule = H.crafted['crusher-mortar'];
      D.lob(battle, b, w, t, amount);
      for (let k = 1; k <= rule.bounces; k++)
        battle.later(flight(b, w, t) + 0.4 * k, () => D.blast(battle, b, w, x + dx * rule.hop * k, y + dy * rule.hop * k, w.splash, amount, 'ground'));
    }),

    // girandola di fuoco: spara una raffica di colpi, poi si ferma qualche secondo prima di ricominciare
    // (modulo "Burst Fire" e pausa fra le raffiche, dal wiki, 1/12/2026)
    'flame-spinner': (battle, b, w) => {
      const list = D.candidates(battle, b, w);
      if (!list.length) return;
      const rule = H.crafted['flame-spinner'];
      b.cooldown = Math.max(0, (b.cooldown || 0) - DT * b.mod.rate);
      if (b.cooldown > 1e-9) return;
      b.burstLeft = b.burstLeft === undefined ? w.burst : b.burstLeft;
      if (b.burstLeft <= 0) { b.cooldown += rule.rest; b.burstLeft = w.burst; return; }
      b.cooldown += w.every;
      b.burstLeft--;
      b.angle = (b.angle || 0) + rule.turn;
      const dx = Math.cos(b.angle), dy = Math.sin(b.angle);
      for (const u of list)
        if ((u.x - b.x) * dx + (u.y - b.y) * dy > 0 && Math.abs((u.x - b.x) * dy - (u.y - b.y) * dx) <= rule.width)
          battle.damage(u, w.damage * b.mod.dmg, b);
      battle.fx('beam', {x: b.x, y: b.y, tx: b.x + dx * w.range, ty: b.y + dy * w.range}, DT * 2);
    },

    // lancialava: colpo singolo che lascia lava a terra
    'lava-launcher': shooter((battle, b, w, t, amount) => {
      const x = t.x, y = t.y, rule = H.crafted['lava-launcher'];
      D.launch(battle, b, w, t, amount);
      battle.later(flight(b, w, t), () => S.burnZone(battle, b, x, y, rule.pool, amount / w.every * rule.poolShare, rule.poolTime));
    }),

    // raggio di luce: più il bersaglio è lontano, meno fa male
    'light-beam': shooter((battle, b, w, t, amount) =>
      D.launch(battle, b, w, t, amount * (1 - H.crafted['light-beam'].fade * hypot(t.x - b.x, t.y - b.y) / w.range))),

    // rosticciere: raffica di plasma e pausa
    'roaster': shooter((battle, b, w, t, amount) => {
      for (let k = 0; k < w.burst; k++) battle.later(k * H.crafted.roaster.every, () => {
        if (b.dead || b.mod.frozen) return;
        const u = b.target && D.valid(battle, b, w, b.target) ? b.target : D.pick(battle, b, w);
        if (u) D.launch(battle, b, w, u, amount);
      });
    }),

    'hero-bell': () => {},      // non spara: rinforza gli eroi in difesa
  };

  S.craftedWeapon = (battle, b) => {
    const table = battle.db.crafted;
    const slug = b.mode || battle.options.craftedDefense || Object.keys(table).find(k => table[k].current);
    const c = table[slug];
    if (!c || !STEP[slug]) return null;
    const stats = c.stats, own = H.crafted[slug] || {};
    const top = name => c.modules[name]?.[c.modules[name].length - 1];
    const hp = top('Hitpoints');
    if (hp && !b.craftedHp) { b.craftedHp = true; b.hp = b.max = hp; }
    battle.notes.add(`difesa creata ${c.name}: portate, cadenze o raggi in parte stimati`);
    let every = stats.attackSpeed ?? top('Attack Cooldown') ?? own.every ?? 1;
    const burst = top('Burst Fire') || 1;
    if (slug === 'roaster') every = burst * own.every + own.rest;
    // per cacciatrice, candela, mortaio frantumatore e lancialava il modulo "Damage" è il danno al secondo, non al colpo (confermato dal wiki)
    const damage = (top('Damage') || 0) * (slug === 'hero-hunter' || slug === 'hot-candle' || slug === 'crusher-mortar' || slug === 'lava-launcher' ? every : 1);
    const poisonRows = battle.db.spells['poison-spell']?.dataLevels || [];
    const seconds = top('Seconds Active') || 59, activeLevel = c.modules['Seconds Active']?.length || 1;
    return {
      kind: 'crafted', crafted: slug, step: STEP[slug], targets: c.targets || 'both', every, damage, burst,
      range: stats.range ?? top('Range') ?? own.range ?? 9, min: stats.minRange ?? own.min ?? 0,
      splash: top('Splash Radius') ?? stats.splashRadius ?? own.splash ?? 0,
      heroMult: stats.heroDamageMultiplier || 1, heroFirst: /hero/i.test(stats.favoriteTarget || ''), projectile: S.HYPOTHESIS.flight,
      boom: top('Explosion Damage') || 0, boomRadius: stats.bombExplosionRadius || 2.5, fuse: stats.bombDetonationDelay || 3,
      poison: poisonRows.find(r => r.level === top('Poison Level')), poisonTime: stats.poisonDuration || 3,
      stun: top('Stun Time') || 3, seconds, secondDecay: c.secondDecay?.[activeLevel - 1] ?? seconds + 55,
      counts: [stats.targetsBaseForm || 6, stats.targetsFirstDecay || 4, stats.targetsSecondDecay || 3],
      boost: {hp: top('Hero HP Boost') || 0, dps: top('Hero DPS Boost') || 0},
    };
  };

  /* campana degli eroi: finché è in piedi, gli eroi in difesa hanno più vita e più danni */
  const ring = (battle, b, up) => {
    const {hp, dps} = b.weapon.boost;
    for (const u of battle.units) {
      if (u.side !== 'defense' || u.kind !== 'hero' || u.dead) continue;
      const life = up ? 1 + hp / 100 : 1 / (1 + hp / 100);
      u.max *= life; u.hp = up ? u.hp * life : Math.min(u.hp, u.max);
      u.hit *= up ? 1 + dps / 100 : 1 / (1 + dps / 100);
    }
  };
  S.setup.push(battle => { for (const b of battle.buildings) if (b.weapon?.crafted === 'hero-bell') ring(battle, b, true); });
  S.hooks.destroyed.push((battle, b) => { if (b.weapon?.crafted === 'hero-bell') ring(battle, b, false); });
})(globalThis.CocSim);
