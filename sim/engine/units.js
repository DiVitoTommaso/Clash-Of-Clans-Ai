/* Comportamento delle unità: attacco, effetti alla morte, evocazioni, aure e casi particolari.
   I parametri vengono dal database; dove un valore non è pubblicato la costante qui sotto è un'ipotesi. */
(function (S) {
  'use strict';
  const {DT, INSET} = S;
  const hypot = Math.hypot;

  const H = S.HYPOTHESIS = {
    chainTargets: {'electro-dragon': 5, 'super-wizard': 10, 'electro-owl': 2},   // numero massimo di bersagli in catena
    superRage: {dmg: 50, speed: 0.5},           // furia iniziale del super barbaro
    superGiantWalls: 5,                         // moltiplicatore del super gigante sui muri
    rocketBoost: {speed: 2, time: 4},           // spinta iniziale del pallone a razzo
    superMinionRange: 10,                       // portata dei primi colpi del super sgherro
    ruinKnights: 10, firemiteTime: 60, babyDragonAlone: 4.5, meteormite: {hp: 0.4, dps: 0.5},
    poisonShare: 0.5,                           // quota del danno massimo del veleno applicata subito
    firePool: {radius: 0.8, dps: 125, time: 10},   // pozza del firemite (FireSpiritBurn nei file di gioco)
    mergeIdle: 3, mergeAge: 2,                  // meteormiti: si cercano se il bersaglio è lontano, dopo qualche secondo
  };

  const B = S.behaviours = {};
  const key = u => u.spec.id;
  const around = (u, distance, i, n) =>
    [u.x + Math.cos(2 * Math.PI * i / n + 0.7) * distance, u.y + Math.sin(2 * Math.PI * i / n + 0.7) * distance];
  S.around = around;

  S.spawnAround = (battle, parent, id, count, distance, opts = {}) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = around(parent, distance, i, Math.max(count, 3));
      const u = battle.spawn(id, x, y, parent.side, {hall: parent.hall, parent, ...opts});
      if (u) out.push(u);
    }
    return out;
  };

  /* ---------- un colpo ---------- */

  const impactPoint = (u, t) => t.type === 'building'
    ? [Math.min(Math.max(u.x, t.left + INSET), t.left + t.size - INSET), Math.min(Math.max(u.y, t.top + INSET), t.top + t.size - INSET)]
    : [t.x, t.y];

  const multiplier = (u, t) => {
    if (t.wall && u.spec.wallMult) return u.spec.wallMult;
    if (t.wall && u.state.wallMult) return u.state.wallMult;
    if (t.type === 'unit' && t.kind === 'hero' && u.row.dpsOnHeroes) return u.row.dpsOnHeroes / u.row.dps;
    const prefer = u.spec.preferName === 'Air Defense' ? 'air-defense' : u.prefer;
    return u.spec.preferMult > 1 && S.matches(t, prefer) ? u.spec.preferMult : 1;
  };

  /* danno base di un colpo, con furia, fasi crescenti e forme speciali */
  S.hitDamage = (battle, u, t) => {
    let base = u.hit;
    const row = u.row;
    if (u.spec.ramp && row.stage2) {
      const dps = u.locked < u.spec.ramp[0] ? row.dps : u.locked < u.spec.ramp[1] ? row.stage2.dps : row.stage3.dps;
      base = dps * u.every;
    }
    if (u.state.enraged && row.enraged) base = row.enraged.damagePerShot;
    return base * u.mod.dmg * (u.state.dmgMult || 1) + (u.state.bonusHit || 0) * u.mod.dmg;
  };

  const onHit = (battle, u, t) => {
    if (u.spec.frost && !t.dead)
      battle.status(t, 'frost', {slowMove: u.spec.frost.percent, slowRate: u.spec.frost.percent}, u.spec.frost.time);
    if (u.row.poisonMaxDps && t.type === 'unit' && !t.dead)
      battle.status(t, 'unitPoison', {poison: u.row.poisonMaxDps * H.poisonShare,
        slowMove: u.row.poisonSpeedDecrease || u.row.poisonSpeedDecreasePercent || 0,
        slowRate: u.row.poisonAttackRateDecrease || u.row.poisonAttackRateDecreasePercent || 0}, 3);
    if (u.state.healPerHit) battle.heal(u, u.state.healPerHit);
    if (u.state.onHit) for (const f of u.state.onHit) f(battle, u, t);
  };

  /* applica un colpo di u sul bersaglio t (dopo l'eventuale volo del proiettile) */
  const deliver = (battle, u, t, amount, from) => {
    const spec = u.spec, side = u.side;
    const [px, py] = from.impact;
    const splash = u.state.splash || spec.splash || 0;
    const opts = {targets: u.targets, side, kind: 'attack', prefer: u.prefer, preferMult: spec.preferMult, wallMult: spec.wallMult || u.state.wallMult};
    if (spec.pierce && !u.state.noPierce) {
      const d = hypot(px - from.x, py - from.y) || 1, dx = (px - from.x) / d, dy = (py - from.y) / d;
      const length = d + spec.pierce.extra, half = spec.pierce.radius;
      const onLine = (x, y, extra) => {
        const along = (x - from.x) * dx + (y - from.y) * dy, off = Math.abs((x - from.x) * dy - (y - from.y) * dx);
        return along >= -0.2 && along <= length && off <= half + extra;
      };
      for (const v of battle.units) if (!v.dead && v.side !== side && S.canHit(u.targets, v) && onLine(v.x, v.y, 0.3)) {
        battle.damage(v, amount, u);
        if (spec.push) S.push(v, from.x, from.y, spec.push);
      }
      if (side === 'attack')
        for (const b of battle.buildings) if (!b.dead && !b.hidden && onLine(b.x, b.y, b.size / 2 - 0.25))
          battle.damage(b, amount * multiplier(u, b), u);
      if (!t.dead) onHit(battle, u, t);
      return;
    }
    if (spec.bounce && !spec.heals) {
      const d = hypot(px - from.x, py - from.y) || 1, dx = (px - from.x) / d, dy = (py - from.y) / d;
      for (let k = 0; k < spec.bounce.count; k++) {
        const x = px + dx * spec.bounce.distance * k, y = py + dy * spec.bounce.distance * k;
        battle.later(0.35 * k, () => {
          S.area(battle, u, x, y, Math.max(splash, 0.6), amount, opts);
          battle.fx('splash', {x, y, r: Math.max(splash, 0.6)}, 0.2);
        });
      }
      return;
    }
    if (splash > 0) {
      const cx = spec.around ? u.x : px, cy = spec.around ? u.y : py;
      const radius = spec.around ? splash + 0.6 : splash;
      S.area(battle, u, cx, cy, radius, amount, opts);
      // il bersaglio scelto viene colpito anche se il centro dell'area è appena fuori dal suo bordo
      if (spec.around && !t.dead && S.reach(cx, cy, t) > radius) battle.damage(t, amount * multiplier(u, t), u);
      battle.fx('splash', {x: cx, y: cy, r: radius}, 0.2);
    } else battle.damage(t, amount * multiplier(u, t), u);
    if (!t.dead) onHit(battle, u, t);
    if (spec.chain) chain(battle, u, t, amount);
  };

  /* la scarica salta da un bersaglio al vicino: perde potenza a ogni salto, oppure ha un danno suo */
  const chain = (battle, u, t, amount) => {
    const spec = u.spec, side = u.side;
    const max = spec.chainBase ? spec.numberOfTargets + 1 : H.chainTargets[key(u)] || spec.numberOfTargets || 5;
    const flat = u.row.chainDamagePerShot ? u.row.chainDamagePerShot * u.mod.dmg : null;
    const done = new Set([t]);
    let last = t, value = amount;
    for (let k = 1; k < max; k++) {
      const pool = [...battle.units.filter(v => !v.dead && v.side !== side && S.canHit(u.targets, v)),
                    ...(side === 'attack' ? battle.buildings.filter(b => !b.wall && S.targetable(b)) : [])];
      let next = null, best = spec.chain.range;
      for (const v of pool) if (!done.has(v)) { const d2 = S.reach(last.x, last.y, v); if (d2 <= best) { best = d2; next = v; } }
      if (!next) break;
      done.add(next);
      value = flat ?? (spec.chainBase && k === 1 ? spec.chainBase * u.mod.dmg : value * (1 - spec.chain.falloff));
      const target = next, power = value, origin = last;
      battle.later(spec.chain.delay * k, () => {
        battle.damage(target, power * multiplier(u, target), u); if (!target.dead) onHit(battle, u, target);
        battle.fx('shot', {x: origin.x, y: origin.y, tx: target.x, ty: target.y, friendly: true}, 0.1);
      });
      last = next;
    }
  };

  S.attack = (battle, u, t) => {
    const amount = S.hitDamage(battle, u, t);
    u.hits++;
    if (u.state.onAttack) for (const f of u.state.onAttack) f(battle, u, t);
    if (u.spec.attacks === 1) {                        // spaccamuro, yetimite, firemite: un solo colpo
      const radius = Math.max(u.spec.splash || 0, u.prefer === 'wall' ? 1.6 : 0.8);
      S.area(battle, u, u.x, u.y, radius, amount, {targets: u.targets, side: u.side, kind: 'attack', prefer: u.prefer,
        preferMult: u.spec.preferMult, wallMult: u.prefer === 'wall' ? u.spec.preferMult : null});
      if (!t.dead && S.reach(u.x, u.y, t) > radius) battle.damage(t, amount * multiplier(u, t), u);
      if (u.spec.chain) chain(battle, u, t, amount);
      battle.fx('blast', {x: u.x, y: u.y, r: radius}, 0.35);
      u.state.spent = true;
      battle.killUnit(u);
      return;
    }
    const from = {x: u.x, y: u.y, impact: impactPoint(u, t)};
    const distance = hypot(from.impact[0] - u.x, from.impact[1] - u.y);
    const speed = u.state.projectile || u.spec.projectile;
    battle.fx('shot', {x: u.x, y: u.y, tx: t.x, ty: t.y, air: u.flying, friendly: u.side === 'attack'}, 0.1);
    if (speed && distance > 1.2) battle.later(distance / speed, () => { if (!t.dead || u.spec.splash) deliver(battle, u, t, amount, from); });
    else deliver(battle, u, t, amount, from);
  };

  /* ---------- guarigione ---------- */

  const wounded = (battle, u) => battle.units.filter(v => !v.dead && v.side === u.side && v !== u && !v.flying && !v.spec.noHeal
    && v.spec.kind !== 'siege');
  B.healer = {
    step(battle, u) {
      const list = wounded(battle, u);
      if (!list.length) { u.moving = false; return true; }
      // chi curare: i feriti, dando più peso agli eroi e ai più pesanti; a pari merito il più vicino
      const score = v => ((v.max - v.hp) > 0 ? 1000 : 0) + (v.spec.healerWeight || v.housing || 1) * (v.state.clone ? 0.4 : 1) * 4
        - hypot(v.x - u.x, v.y - u.y);
      if (!u.target || u.target.dead || u.target.hp >= u.target.max || battle.time >= (u.state.nextPick || 0)) {
        u.target = list.reduce((a, b) => score(b) > score(a) ? b : a);
        u.state.nextPick = battle.time + 1.5;
      }
      const t = u.target, reach = u.range;
      if (hypot(t.x - u.x, t.y - u.y) > reach) { S.advance(battle, u, [t.x, t.y]); return true; }
      u.moving = false;
      u.cooldown -= DT * u.mod.rate;
      if (u.cooldown > 1e-9) return true;
      u.cooldown += u.every;
      const ahead = battle.units.filter(v => v !== u && !v.dead && v.side === u.side && v.spec.heals && v.target === t && v.id < u.id
        && hypot(v.x - t.x, v.y - t.y) <= v.range + 0.5).length;
      const share = S.CONST.healStack[Math.min(ahead, S.CONST.healStack.length - 1)] / 100;
      const pulse = v => (v.kind === 'hero' ? (u.row.healingPerPulseOnHeroes || u.row.healingPerPulse) : u.row.healingPerPulse)
        * u.mod.dmg * share || 0;
      if (u.spec.bounce || u.spec.damageType === 'chain') {      // druido: la cura rimbalza tra i feriti
        const done = new Set();
        let from = t;
        for (let k = 0; k < (u.spec.numberOfTargets || 4); k++) {
          done.add(from); battle.heal(from, pulse(from));
          const next = list.filter(v => !done.has(v) && hypot(v.x - from.x, v.y - from.y) <= 3 && v.hp < v.max)
            .sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
          if (!next) break;
          from = next;
        }
      } else for (const v of list) if (hypot(v.x - t.x, v.y - t.y) <= (u.spec.splash || 1.5)) battle.heal(v, pulse(v));
      battle.fx('heal', {x: t.x, y: t.y, r: u.spec.splash || 1}, 0.25);
      return true;
    },
  };
  /* il druido cura, poi (a tempo, oppure quando cade) diventa un orso */
  B.druid = {
    step(battle, u) {
      if (battle.time - u.born >= (u.spec.evolveTime || 30)) {
        S.spawnAround(battle, u, 'Druid_Tank', 1, 0.05, {level: u.row.level});
        u.dead = true; u.state.evolved = true;
        return true;
      }
      return B.healer.step(battle, u);
    },
  };

  /* ---------- aure ---------- */

  const auraDamage = (battle, u, radius, amount) => {
    for (const v of battle.units) if (!v.dead && v.side !== u.side && hypot(v.x - u.x, v.y - u.y) <= radius)
      battle.damage(v, amount * (v.kind === 'hero' && u.spec.aura.heroPercent ? u.spec.aura.heroPercent / 100 : 1), u, 'splash');
    if (u.side === 'attack')
      for (const b of battle.buildings) if (!b.dead && !b.wall && !b.hidden && S.rectDistance(u.x, u.y, b) <= radius) battle.damage(b, amount, u, 'splash');
  };

  B['electro-titan'] = {
    step(battle, u) {
      const every = u.spec.aura?.between || 0.4;
      if (battle.time >= (u.state.nextAura || 0)) {
        u.state.nextAura = battle.time + every;
        const radius = u.spec.auraRange || u.spec.aura?.radius || 3.5;
        auraDamage(battle, u, radius, (u.row.aura?.dps || 100) * every * u.mod.dmg);
      }
      return false;
    },
  };

  B['root-rider'] = {
    // i muri non li scavalca: li schiaccia (aura e colpi) e prosegue
    spawn(battle, u) { u.jumps = false; u.state.wallDps = u.row.wall?.dps || 10000; u.state.wallMult = (u.row.wall?.damagePerShot || 4000) / (u.hit || 275); },
    step(battle, u) {
      if (battle.time + 1e-9 >= (u.state.nextRoots || 0)) {
        u.state.nextRoots = (u.state.nextRoots || battle.time) + 0.4;
        for (const w of battle.buildings) if (w.wall && !w.dead && S.rectDistance(u.x, u.y, w, 0) <= 0.8)
          battle.damage(w, u.row.wall?.damagePerShot || 4000, u, 'ability');
      }
      return false;
    },
  };

  /* accompagna il gruppo più pesante di alleati; attacca quello che ha a portata */
  S.followGroup = (battle, u, radius = 4) => {
    const friends = battle.units.filter(v => !v.dead && v.side === u.side && v !== u && !v.state.follower && v.speed > 0
      && v.kind !== 'pet' && !v.spec.heals);
    if (!friends.length) return false;
    const weight = v => friends.reduce((n, w) => n + (hypot(w.x - v.x, w.y - v.y) <= 5 ? w.housing : 0), 0);
    if (!u.state.leader || u.state.leader.dead || battle.time >= (u.state.nextLeader || 0)) {
      u.state.leader = friends.reduce((a, b) => weight(b) - hypot(b.x - u.x, b.y - u.y) / 2 > weight(a) - hypot(a.x - u.x, a.y - u.y) / 2 ? b : a);
      u.state.nextLeader = battle.time + 2;
    }
    const leader = u.state.leader;
    if (hypot(leader.x - u.x, leader.y - u.y) > radius) { S.advance(battle, u, [leader.x, leader.y]); return true; }
    const foes = [...battle.units.filter(v => S.validTarget(u, v)), ...(u.side === 'attack' ? battle.buildings.filter(b => !b.wall && S.targetable(b)) : [])];
    const wanted = leader.target && S.validTarget(u, leader.target) && S.reach(u.x, u.y, leader.target) <= u.range ? leader.target
      : foes.filter(t => S.reach(u.x, u.y, t) <= u.range).sort((a, b) => S.reach(u.x, u.y, a) - S.reach(u.x, u.y, b))[0];
    u.moving = false;
    if (!wanted) { if (leader.moving) S.advance(battle, u, [leader.x, leader.y]); return true; }
    if (wanted !== u.target) { u.target = wanted; u.cooldown = Math.max(u.cooldown, u.every * 0.5); }
    u.cooldown -= DT * u.mod.rate;
    if (u.cooldown <= 1e-9) { u.cooldown += u.every; S.attack(battle, u, wanted); }
    return true;
  };

  B['apprentice-warden'] = {
    spawn(battle, u) { u.state.follower = true; },
    step(battle, u) {
      if (battle.time >= (u.state.nextAura || 0)) {
        u.state.nextAura = battle.time + 0.3;
        const radius = u.spec.auraRange || 7, pct = u.row.auraHpIncrease || 0;
        for (const v of battle.units)
          if (!v.dead && v.side === u.side && v !== u && hypot(v.x - u.x, v.y - u.y) <= radius) S.growth(battle, v, 'apprentice', pct, 1e9, 0.5);
      }
      return S.followGroup(battle, u);
    },
  };

  /* aumento temporaneo dei punti vita (aure): si toglie quando l'effetto scade */
  S.growth = (battle, v, source, percent, cap, time) => {
    v.state.growth = v.state.growth || {};
    const bonus = Math.min(cap, v.state.baseMax ? v.state.baseMax * percent / 100 : v.max * percent / 100);
    const old = v.state.growth[source];
    if (!old) {
      v.state.baseMax = v.state.baseMax || v.max;
      v.max += bonus; v.hp += bonus;
      v.state.growth[source] = {bonus, until: battle.time + time};
    } else old.until = battle.time + time;
  };
  S.hooks.step.push(battle => {
    for (const v of battle.units) {
      if (v.dead) continue;
      for (const source in v.state.growth || {}) {
        const g = v.state.growth[source];
        if (battle.time > g.until) { v.max -= g.bonus; v.hp = Math.min(v.hp, v.max); delete v.state.growth[source]; }
      }
      if (v.mod.poison) battle.damage(v, v.mod.poison * DT, null, 'spell');
    }
  });

  /* ---------- casi particolari ---------- */

  B['baby-dragon'] = {
    step(battle, u) {
      const squad = u.state.squad;      // nella squadra dei cuccioli i compagni non spengono la furia
      u.state.enraged = !battle.units.some(v => v !== u && !v.dead && v.side === u.side && v.flying
        && !(squad?.tantrum && v.state.squad === squad) && hypot(v.x - u.x, v.y - u.y) <= H.babyDragonAlone);
      if (u.state.enraged && u.row.enraged) u.every = u.row.enraged.damagePerShot / u.row.enraged.dps;
      else u.every = u.state.baseEvery;
      return false;
    },
    spawn(battle, u) { u.state.baseEvery = u.every; },
  };
  B['super-barbarian'] = {spawn(battle, u) { battle.status(u, 'superRage', H.superRage, u.spec.abilities?.[0]?.duration || 8); }};
  B['sneaky-goblin'] = {spawn(battle, u) { battle.status(u, 'cloak', {invisible: true}, u.spec.abilities?.[0]?.duration || 5); }};
  B['rocket-balloon'] = {spawn(battle, u) { battle.status(u, 'boosters', {speed: H.rocketBoost.speed}, H.rocketBoost.time); }};
  B['super-giant'] = {spawn(battle, u) { u.state.wallMult = H.superGiantWalls; }};
  /* il firemite colpisce una volta sola e lascia una pozza di fuoco dove arriva */
  B.Firemite = {
    spawn(battle, u) {
      u.state.onAttack = [(b, v, t) => {
        const [x, y] = impactPoint(v, t), pool = H.firePool;
        b.later(hypot(x - v.x, y - v.y) / (v.spec.projectile || 4), () => S.burnZone(b, v, x, y, pool.radius, pool.dps, pool.time));
      }];
    },
  };
  /* il tronco del Logger prosegue oltre il bersaglio e spinge chi travolge */
  B.logger = {
    spawn(battle, u) { u.spec = {...u.spec, pierce: {extra: u.row.postHitTileRange || 8, radius: 1}, push: u.spec.pushbackRange || 1}; },
  };
  /* golem meteoritico: caduto, si divide in due meteormiti che scavalcano i muri; due senza bersagli vicini
     tornano insieme (i cloni no) */
  B['meteor-golem'] = {
    step(battle, u) {
      const idle = v => v.state.mite && !v.dead && !v.state.clone && battle.time - v.born >= H.mergeAge
        && v.target && !v.target.dead && S.reach(v.x, v.y, v.target) > H.mergeIdle;
      if (!idle(u)) return false;
      let mate = null, best = Infinity;
      for (const v of battle.units) {
        if (v === u || v.side !== u.side || v.spec.id !== 'meteor-golem' || !idle(v)) continue;
        const d = hypot(v.x - u.x, v.y - u.y);
        if (d < best) { best = d; mate = v; }
      }
      if (!mate) return false;
      if (best > 1) { S.advance(battle, u, [mate.x, mate.y]); return true; }
      const hp = u.hp + mate.hp;
      const golem = battle.spawn('meteor-golem', (u.x + mate.x) / 2, (u.y + mate.y) / 2, u.side, {level: u.row.level, hall: u.hall, hp});
      golem.state.pool = hp;
      u.dead = mate.dead = true;
      return true;
    },
  };
  B['super-minion'] = {
    spawn(battle, u) {
      u.state.longShots = 6; u.state.baseRange = u.range; u.range = H.superMinionRange;
      u.state.onAttack = [(b, v) => { if (--v.state.longShots <= 0) v.range = v.state.baseRange; }];
    },
  };

  /* evocatori (streghe, famigli): a intervalli, con un tetto di evocati vivi */
  S.summoner = (battle, u) => {
    const s = u.spec.summon;
    if (!s || battle.time < (u.state.nextSummon ?? u.born + 0.5)) return;
    u.state.nextSummon = battle.time + (u.spec.summonCooldown || s.every || 7);
    const limit = u.row.maxSkeletons || u.row.maxFrostmites || u.spec.maxBoogersSummoned || s.limit || 10;
    const count = u.row.skeletonsPerSummon || u.row.frostmitesPerSummon || s.count;
    u.state.children = (u.state.children || []).filter(c => !c.dead);
    const free = limit - u.state.children.length;
    if (free > 0)
      u.state.children.push(...S.spawnAround(battle, u, s.id, Math.min(count, free), s.distance, {level: u.row.skeletonLevel || u.row.level}));
  };

  B.furnace = {
    spawn(battle, u) {
      const total = u.row.firemitesSpawned || 20;
      u.state.every = H.firemiteTime / total; u.state.left = total; u.state.decay = u.max / H.firemiteTime;
    },
    step(battle, u) {
      u.moving = false;
      battle.damage(u, u.state.decay * DT, null, 'spell');
      if (!u.dead && u.state.left > 0 && battle.time >= (u.state.next ?? u.born + u.state.every)) {
        u.state.next = battle.time + u.state.every; u.state.left--;
        S.spawnAround(battle, u, 'Firemite', 1, 1, {level: u.row.level});
      }
      return true;
    },
  };

  /* Strega delle rovine (note di rilascio, giugno 2026): lavora 4 s su una maceria, il cavaliere esce 2 s dopo,
     poi altri 2 s di animazione; senza macerie raggiungibili resta ferma */
  B['ruin-witch'] = {
    spawn(battle, u) { u.state.left = H.ruinKnights; },
    step(battle, u) {
      const st = u.state;
      if (st.busyUntil > battle.time) { u.moving = false; return true; }
      if (st.left <= 0) { u.state.spent = true; battle.killUnit(u); return true; }
      if (!st.rubble || st.rubble.used || u.target !== st.spot) {     // anche dopo un richiamo
        st.rubble = null;
        const open = battle.rubble.filter(r => !r.used).sort((a, b) => hypot(a.x - u.x, a.y - u.y) - hypot(b.x - u.x, b.y - u.y));
        for (const r of open.slice(0, 6)) {
          const fake = {type: 'building', left: r.x - r.size / 2, top: r.y - r.size / 2, size: r.size, x: r.x, y: r.y, dead: false, wall: false};
          const found = S.route(battle, {...u, state: {wallDps: 1e-6}}, [fake]);
          // un percorso che attraversa un muro non vale: la strega non rompe né salta
          if (found && !found.path.some(p => battle.wallAt[p[2]] && !S.openWall(battle, battle.wallAt[p[2]]))) {
            st.rubble = r; st.spot = fake; u.path = found.path; u.target = fake; break;
          }
        }
        if (!st.rubble) { u.moving = false; return true; }
      }
      if (S.rectDistance(u.x, u.y, st.spot) > 1) { S.advance(battle, u); return true; }
      const r = st.rubble;
      u.moving = false; r.used = true; st.rubble = null;
      st.busyUntil = battle.time + 8; st.left--;
      battle.later(4, () => {
        if (u.dead) { r.used = false; return; }
        battle.later(2, () => {
          const knight = battle.spawn('ruin-knight', u.x + 0.6, u.y, u.side, {hall: u.hall, parent: u, level: u.row.ruinKnightLevel});
          if (knight) knight.state.wallMult = knight.spec.wallMult || 4;
        });
      });
      return true;
    },
  };

  /* ---------- alla morte ---------- */

  const freezeAround = (battle, u, radius, time) => {
    if (u.side === 'attack') {
      for (const b of S.buildingsNear(battle, u.x, u.y, radius, b => !b.wall)) battle.status(b, 'freeze', {frozen: true}, time);
    }
    for (const v of S.unitsNear(battle, u.x, u.y, radius, v => v.side !== u.side)) battle.status(v, 'freeze', {frozen: true}, time);
    battle.fx('freeze', {x: u.x, y: u.y, r: radius}, 0.8);
  };

  S.hooks.death.push((battle, u) => {
    const spec = u.spec, row = u.row;
    if (u.state.silent) return;
    if (row.deathDamage && !u.state.spent) {
      const radius = spec.deathRadius || spec.deathDamageRadius || 1.2, x = u.x, y = u.y;
      battle.later(spec.deathDelay || 0, () => {
        S.area(battle, u, x, y, radius, row.deathDamage * (u.mod.dmg || 1), {side: u.side, targets: u.flying ? 'both' : u.targets, kind: 'death',
          wallMult: spec.id === 'super-wall-breaker' ? spec.preferMult : null});
        battle.fx('blast', {x, y, r: radius}, 0.35);
      });
    }
    if (spec.id === 'ice-golem') {
      const time = (u.side === 'attack' ? row.deathFreezeTimeOnOffense : row.deathFreezeTimeOnDefense) || 6;
      freezeAround(battle, u, (u.side === 'attack' ? spec.freezeRadiusOnOffense : spec.freezeRadiusOnDefense) || 7, time);
    }
    if (spec.id === 'ice-hound') freezeAround(battle, u, 6.5, row.freezeTime || 4.25);
    for (const a of spec.abilities || []) {
      if (spec.id === 'electro-dragon' && a.spell) {
        const x = u.x, y = u.y, damage = row.deathDamage || a.spell.damage;
        for (let k = 0; k < (a.spell.hits || 6); k++) battle.later((a.spell.deploy || 0.8) + k * (a.spell.between || 0.4), () => {
          const angle = k * 2.4;
          const px = x + Math.cos(angle) * 1.5, py = y + Math.sin(angle) * 1.5;
          S.area(battle, u, px, py, a.spell.radius || 2, damage, {side: u.side, targets: 'both', kind: 'death'});
          battle.fx('bolt', {x: px, y: py, r: a.spell.radius || 2}, 0.3);
        });
      }
    }
    if (spec.id === 'super-valkyrie') battle.zones.push(S.rageZone(battle, u.x, u.y, 4, {dmg: 60, speed: 1}, 18, u.side));
    if (spec.split && spec.id !== 'druid') {
      let count = spec.split.count;
      if (row.golemitesSpawned) count = row.golemitesSpawned;
      if (row.pupsOnOffense) count = u.side === 'attack' ? row.pupsOnOffense : row.pupsOnDefense;
      if (spec.yetimites) count = Math.max(0, u.state.mites ?? S.yetimiteTotal(u));
      S.spawnAround(battle, u, spec.split.id, count, spec.split.distance, {level: row.level});
    }
    if (spec.id === 'druid') S.spawnAround(battle, u, 'Druid_Tank', 1, 0.3, {level: row.level});
    if (spec.id === 'super-hog-rider') for (const id of ['Hogless Rider', 'Riderless Hog']) S.spawnAround(battle, u, id, 1, 0.5, {level: row.level});
    if (spec.id === 'meteor-golem' && !u.state.mite) {
      // un golem ricomposto ha solo la vita rimessa insieme: ogni volta se ne perde
      const pool = u.state.pool || row.hp;
      for (const mite of S.spawnAround(battle, u, 'meteor-golem', 2, 1, {level: row.level, hp: pool * H.meteormite.hp})) {
        Object.assign(mite, {jumps: true, range: 0.8, housing: 20});
        mite.hit *= H.meteormite.dps;
        Object.assign(mite.state, {mite: true, clone: u.state.clone});
      }
    }
  });

  /* lo yeti libera gli yetimiti man mano che perde punti vita: niente prima della soglia iniziale (note del TH19),
     poi in proporzione al danno (uno ogni "step" danni per il super yeti) */
  S.yetimiteTotal = u => u.spec.yetimites.step ? Math.floor(u.max / u.spec.yetimites.step) : u.spec.split.count;
  S.hooks.hit.push((battle, source, target) => {
    if (target.type !== 'unit' || !target.spec.yetimites || !target.spec.split) return;
    const rule = target.spec.yetimites, total = S.yetimiteTotal(target), step = rule.step || target.max / total;
    if (target.state.mites === undefined) target.state.mites = total;
    const taken = target.max - Math.max(0, target.hp);
    const due = taken + 1e-9 < rule.first ? 0 : Math.min(total, Math.floor(taken / step + 1e-9));
    while (total - target.state.mites < due && target.state.mites > 0 && target.hp > 0) {
      target.state.mites--;
      S.spawnAround(battle, target, target.spec.split.id, 1, 1, {level: target.row.level});
    }
  });

  /* la prima volta che si crea un'unità: durata, spec particolari, cadenza coerente con i danni al secondo */
  S.hooks.spawn.push((battle, u) => {
    const spec = u.spec, row = u.row;
    if (spec.id === 'valkyrie' || spec.id === 'super-valkyrie') u.spec = {...spec, around: true};
    if (spec.id === 'healer' || spec.id === 'druid' || spec.id === 'unicorn') u.spec = {...u.spec, heals: true};
    // dove danno per colpo, cadenza e danni al secondo non tornano, vale il danno al secondo
    if (row.dps > 0 && u.hit > 0 && !spec.burst && !spec.ramp && Math.abs(u.hit / u.every - row.dps) > 0.15 * row.dps) u.every = u.hit / row.dps;
    if (spec.ramp && row.dps) u.hit = row.dps * u.every;
    B[spec.id]?.spawn?.(battle, u);
  });

  /* ---------- un passo di un'unità ---------- */

  S.stepUnit = (battle, u) => {
    if (u.dead || u.mod.frozen) { u.moving = false; return; }
    const st = u.state;
    if (st.expires && battle.time >= st.expires) { st.silent = !st.deathOnExpire; battle.killUnit(u); return; }
    if (u.spec.decay) battle.damage(u, u.spec.decay.hp * DT / u.spec.decay.every, null, 'spell');
    if (u.dead || st.waitUntil > battle.time) return;
    if (u.spec.summon) S.summoner(battle, u);
    if (st.behaviour?.(battle, u)) return;
    const own = B[u.spec.id] || (u.spec.heals ? B.healer : null);
    if (own?.step?.(battle, u)) return;
    if (u.hit <= 0) { u.moving = false; return; }

    if (!S.validTarget(u, u.target) || (!u.flying && !S.canJump(u) && u.seen !== battle.wallVersion)
        || (st.retargetAt && battle.time >= st.retargetAt)) {
      const before = u.target;
      st.retargetAt = null;
      S.chooseTarget(battle, u);
      if (u.target !== before) {
        // finito un bersaglio, il minatore resta fuori terra un momento prima di scavare
        if (st.engaged && u.tunnels && u.spec.id.endsWith('miner')) { st.waitUntil = battle.time + S.CONST.minerHide; u.moving = false; }
        u.locked = 0; u.cooldown = Math.max(u.cooldown, u.spec.newTargetDelay || 0); st.engaged = false;
        if (st.waitUntil > battle.time) return;
      }
    } else if (u.side === 'attack' && u.target.type === 'building' && battle.time >= (st.nextLook || 0)) {
      // chi non ha preferenze si volta contro i difensori che si avvicinano
      st.nextLook = battle.time + 0.5;
      if ((!u.prefer || u.prefer === 'heroes') && !u.mod.angry
          && battle.units.some(v => S.validTarget(u, v) && hypot(v.x - u.x, v.y - u.y) <= S.CONST.engageRadius)) st.retargetAt = battle.time;
    }
    const target = u.target;
    if (!target) { u.moving = false; return; }
    const blocker = S.blocker(battle, u);
    const goal = blocker || target;
    const reach = blocker ? Math.max(u.range, 0.6) : goal.type === 'unit' ? Math.max(u.range, 0.6) : Math.max(u.range, u.flying ? 0.05 : 0.35);
    if (S.reach(u.x, u.y, goal) <= reach + 1e-6) {
      if (!st.engaged) {
        // primo colpo dopo l'arrivo: il ritardo dei file di gioco, altrimenti una cadenza intera (misurata sul barbaro)
        st.engaged = true; u.cooldown = u.spec.newTargetDelay || u.every;
        if (st.onArrive) for (const f of st.onArrive) f(battle, u, goal);
      }
      u.moving = false;
      if (u.spec.ramp) u.locked += DT;
      u.cooldown -= DT * u.mod.rate;
      if (u.cooldown <= 1e-9) {
        if (u.spec.burst) {
          const {count, delay} = u.spec.burst;
          for (let k = 0; k < count; k++) battle.later(k * delay, () => { if (!u.dead && !goal.dead && !u.mod.frozen) S.attack(battle, u, goal); });
          u.cooldown += Math.max(count * delay, count * u.hit / (u.row.dps || u.hit / u.every));
        } else { u.cooldown += u.every; S.attack(battle, u, goal); }
      }
      return;
    }
    st.engaged = false;
    S.advance(battle, u);
  };
})(globalThis.CocSim);
