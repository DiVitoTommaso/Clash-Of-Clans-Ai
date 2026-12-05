/* Difese: scelta del bersaglio e modo di colpire di ogni edificio armato. */
(function (S) {
  'use strict';
  const {DT} = S;
  const hypot = Math.hypot;

  const H = Object.assign(S.HYPOTHESIS, {
    eagleShockwave: 3, scatterCone: {length: 5, half: 2.5}, sparkZone: {length: 3, half: 1.5}, flight: 8,
    sweeperArc: Math.PI / 3, townHallWeaponTargets: 4,
    wakeDelay: {MO: 1.2},                 // attesa di una difesa ferma prima del primo sparo: misurato solo il mortaio
    knockHousing: 4,                      // la spinta di mortaio e aquila sposta solo le truppe fino a 4 posti
    artilleryFire: 1.5,                   // raggio delle fiamme lasciate dall'artiglieria del Municipio 17
    builderRange: 7, builderSpeed: 2.5, builderReach: 0.5,     // velocità e portata: "Defending Builder" nei file; velocità ridotta da 3.5 (28) a 2.5 (20) col 28/1/2025 (wiki)
    spellTowerPoisonHeroes: 0.2,          // PoisonST: agli eroi arriva il 20%
  });

  /* difese con più modi: quello usato se la disposizione non lo dice */
  const DEFAULT_MODE = {XB: 'airAndGround', IT: 'normal', CN: 'normal', AT: 'normal', MO: 'normal', MG: 'normal', ST: null};
  const KIND = {CN: 'single', AT: 'single', MO: 'splash', AD: 'single', WZ: 'splash', TE: 'single', BT: 'splash',
                XB: 'single', IT: 'ramp', SS: 'scatter', MN: 'percent', MA: 'multi', RI: 'chain', FS: 'pierce', MG: 'single',
                SW: 'chain', BH: 'single', FC: 'scatter', EA: 'eagle', AS: 'sweeper', RT: 'revenge', ST: 'spells', PK: 'thorns'};

  S.weaponFor = (battle, b) => {
    const spec = b.spec, row = b.row, g = spec.game || {};
    if (b.code === 'TH') {
      const w = row.weapon;
      if (!w) return null;
      return {kind: 'townhall', range: w.range || 10, min: 0, every: w.attackSpeed || 0.5, dps: w.dps || 0,
              damage: w.damagePerHit || (w.dps || 0) * (w.attackSpeed || 0.5), targets: w.targetType || 'both',
              count: w.targets || H.townHallWeaponTargets, info: w};
    }
    if (b.code === 'CS') return S.craftedWeapon(battle, b);
    if (b.code === 'PK') return {kind: 'thorns', percent: row.reflectPercent || 6, range: spec.thorns?.range || 11, spinUp: spec.thorns?.spinUp || 1};
    const kind = KIND[b.code];
    if (!kind) return null;
    if (kind === 'revenge') return {kind, targets: 'both', thresholds: spec.revengeThresholds || [5, 25, 50]};
    if (kind === 'spells') {
      const unlocked = ['rage', 'poison', 'invisibility', 'earthquake'].slice(0, Math.max(1, row.level || 4));
      const mode = b.mode && spec.modes?.[b.mode] ? b.mode : battle.options.spellTowerMode || unlocked[unlocked.length - 1];
      return {kind, mode, ...spec.modes[mode]};
    }
    const chosen = b.mode || battle.options.modes?.[b.code] || DEFAULT_MODE[b.code] || 'normal';
    const mode = spec.modes?.[chosen] ? chosen : 'normal';
    const m = spec.modes?.[mode] || {};
    const stats = mode !== 'normal' && row[mode] ? row[mode] : row;
    const every = m.attackSpeed || g.every || 1;
    const w = {kind, mode, range: (mode === 'airAndGround' ? m.range || g.altRange : m.range) || g.range || 7,
               min: m.minRange ?? g.min ?? 0, every, dps: stats.dps || 0,
               damage: stats.damagePerShot ?? (stats.dps || 0) * every,
               targets: spec.targets || 'both', splash: m.splashRadius ?? g.splash ?? 0, projectile: g.projectile || 0,
               newTargetDelay: g.newTargetDelay || 0, knock: g.push || 0, stats};
    if (b.code === 'XB' && mode === 'normal') w.targets = 'ground';
    if (b.code === 'IT') {
      if (mode === 'multiTarget') Object.assign(w, {kind: 'multi', count: stats.numberOfTargets || g.altTargets || 6});
      else w.stages = [row.dpsInitial, row.dpsAfter1p5s, row.dps];
    }
    if (kind === 'multi' && !w.count) w.count = m.numberOfTargets || 3;
    if (b.code === 'MN') w.percent = stats.bonusDamagePercent || 0;
    if (b.code === 'RI') Object.assign(w, {count: 2, hop: m.chainRange || 3.5, second: stats.secondaryChainDamagePerShot});
    if (b.code === 'SW') Object.assign(w, {count: m.maxChainTargets || 15, hop: m.chainRange || 3, second: stats.secondaryChainDamagePerShot});
    if (b.code === 'FS') Object.assign(w, {burst: {count: m.shotsPerBurst || 20, delay: every, rest: m.timeBetweenBursts || 1},
                                           pierce: {radius: g.pierceRadius || 0.5, extra: g.pierceExtra || 1}});
    // raffiche (cannone e mortaio potenziati, multi-ingranaggio veloce)
    if (!w.burst && m.shotsPerBurst > 1) w.burst = {count: m.shotsPerBurst, delay: every, rest: m.timeBetweenBursts || 1};
    if (b.code === 'EA') Object.assign(w, {burst: {count: m.shotsPerBurst || 3, delay: m.attackSpeed || 0.75, rest: m.timeBetweenBursts || 10},
                                           wake: m.activationHousingSpace || 200, group: g.groupRadius || 5,
                                           shock: stats.shockwaveDamagePerHit || 0});
    if (b.code === 'AS') Object.assign(w, {push: stats.pushStrength || g.pushStrength || 4, targets: 'air'});
    return w;
  };

  const valid = (battle, b, w, u) => {
    if (u.side !== 'attack' || !S.exposed(u) || !S.canHit(w.targets, u)) return false;
    const d = hypot(u.x - b.x, u.y - b.y);
    return d <= w.range && d >= (w.min || 0);
  };
  const candidates = (battle, b, w) => battle.units.filter(u => valid(battle, b, w, u));
  const byDistance = (b, list) => list.sort((p, q) => hypot(p.x - b.x, p.y - b.y) - hypot(q.x - b.x, q.y - b.y));

  const pick = (battle, b, w) => {
    const list = candidates(battle, b, w);
    if (!list.length) return null;
    const totem = list.find(u => u.state.taunt);
    if (totem) return totem;
    if (w.heroFirst) { const heroes = list.filter(u => u.kind === 'hero'); if (heroes.length) return byDistance(b, heroes)[0]; }
    if (w.kind === 'eagle') {
      const weight = u => list.reduce((n, v) => n + (hypot(v.x - u.x, v.y - u.y) <= w.group ? v.hp : 0), 0);
      return list.reduce((a, c) => weight(c) > weight(a) ? c : a);
    }
    return byDistance(b, list)[0];
  };

  const shot = (battle, b, target) => battle.fx('shot', {x: b.x, y: b.y, tx: target.x, ty: target.y, air: target.flying}, 0.1);
  const hitUnit = (battle, b, w, u, amount) => battle.damage(u, amount * (u.kind === 'hero' ? w.heroMult || 1 : 1), b);

  /* colpo che arriva dopo il volo: sul bersaglio (single) o sul punto dove stava (area) */
  const launch = (battle, b, w, target, amount) => {
    const speed = w.projectile || 0, d = hypot(target.x - b.x, target.y - b.y);
    const delay = speed ? d / speed : 0;
    const run = () => {
      if (!target.dead) hitUnit(battle, b, w, target, amount);
    };
    shot(battle, b, target);
    if (delay > DT) battle.later(delay, run); else run();
  };
  /* esplosione su chi attacca; le squadre con resistenza all'area ne subiscono una parte */
  const blast = (battle, b, w, x, y, radius, amount, targets) => {
    const hit = battle.units.filter(u => u.side === 'attack' && !u.dead && S.canHit(targets, u) && !(u.tunnels && u.moving)
      && hypot(u.x - x, u.y - y) <= radius);
    const struck = S.limitSplash(hit, x, y);
    for (const u of struck) hitUnit(battle, b, w, u, amount);
    battle.fx('blast', {x, y, r: radius}, 0.3);
    return struck;
  };
  const lob = (battle, b, w, target, amount) => {
    const x = target.x, y = target.y, air = !!target.flying;
    const d = hypot(x - b.x, y - b.y), delay = d / (w.projectile || H.flight);
    const radius = Math.max(w.splash || 0, 0.5), dx = (x - b.x) / (d || 1), dy = (y - b.y) / (d || 1);
    shot(battle, b, target);
    battle.later(delay, () => {
      const targets = w.targets === 'both' ? (air ? 'air' : 'ground') : w.targets;
      const struck = blast(battle, b, w, x, y, radius, amount, targets);
      if (w.knock) for (const u of struck) if (u.kind !== 'hero' && !u.flying && u.housing <= H.knockHousing) S.push(u, x, y, w.knock);
      if (w.spark) cone(battle, b, x, y, dx, dy, H.sparkZone, radius, targets, () => w.spark * b.mod.dmg);
    });
  };
  const cone = (battle, b, x, y, dx, dy, zone, inner, targets, damage) => {
    const along = u => (u.x - x) * dx + (u.y - y) * dy;
    const hit = battle.units.filter(u => u.side === 'attack' && !u.dead && S.canHit(targets, u) && along(u) > 0 && along(u) <= zone.length
      && Math.abs((u.x - x) * dy - (u.y - y) * dx) <= zone.half && hypot(u.x - x, u.y - y) > inner);
    for (const u of S.limitSplash(hit, x, y)) battle.damage(u, damage(along(u) / zone.length), b);
  };

  const fire = (battle, b, w, t) => {
    const power = b.mod.dmg;
    switch (w.kind) {
      case 'splash': lob(battle, b, w, t, w.damage * power); break;
      case 'percent': launch(battle, b, w, t, (w.damage + t.max * w.percent / 100) * power); break;
      case 'multi':
        for (const u of byDistance(b, candidates(battle, b, w)).slice(0, w.count)) {
          launch(battle, b, w, u, w.damage * power);
          // artiglieria del TH17: dove cade il colpo resta il fuoco
          if (w.info?.flameMaxDps) S.burnZone(battle, b, u.x, u.y, H.artilleryFire, w.info.flameMaxDps, w.info.flameDuration || 6.8);
        }
        break;
      case 'chain': {
        launch(battle, b, w, t, w.damage * power);
        const done = new Set([t]);
        let from = t;
        for (let k = 1; k < w.count; k++) {
          const next = battle.units.filter(u => u.side === 'attack' && !done.has(u) && S.exposed(u) && S.canHit(w.targets, u)
            && hypot(u.x - from.x, u.y - from.y) <= w.hop).sort((p, q) => hypot(p.x - from.x, p.y - from.y) - hypot(q.x - from.x, q.y - from.y))[0];
          if (!next) break;
          battle.fx('shot', {x: from.x, y: from.y, tx: next.x, ty: next.y, air: next.flying}, 0.1);
          const amount = (k >= 2 && w.third ? w.third : w.second || w.damage) * power;
          done.add(next); from = next;
          battle.damage(next, amount, b);
        }
        break;
      }
      case 'pierce': {
        const d = hypot(t.x - b.x, t.y - b.y) || 1, dx = (t.x - b.x) / d, dy = (t.y - b.y) / d;
        for (const u of battle.units) {
          if (u.side !== 'attack' || !S.exposed(u) || !S.canHit(w.targets, u)) continue;
          const along = (u.x - b.x) * dx + (u.y - b.y) * dy, off = Math.abs((u.x - b.x) * dy - (u.y - b.y) * dx);
          if (along >= 0 && along <= d + w.pierce.extra && off <= w.pierce.radius) battle.damage(u, w.damage * power, b);
        }
        shot(battle, b, t);
        break;
      }
      case 'eagle': {
        const x = t.x, y = t.y, delay = Math.max(1, hypot(x - b.x, y - b.y) / (w.projectile || 5));
        battle.later(delay, () => {
          const near = battle.units.filter(u => u.side === 'attack' && !u.dead && hypot(u.x - x, u.y - y) <= Math.max(w.splash, H.eagleShockwave));
          for (const u of S.limitSplash(near, x, y)) {
            const core = hypot(u.x - x, u.y - y) <= w.splash;
            battle.damage(u, (core ? w.damage : w.shock) * power, b);
            if (core && w.knock && u.kind !== 'hero' && !u.flying && u.housing <= H.knockHousing) S.push(u, x, y, w.knock);
          }
          battle.fx('blast', {x, y, r: H.eagleShockwave}, 0.5);
        });
        break;
      }
      case 'scatter': {
        const x = t.x, y = t.y, d = hypot(x - b.x, y - b.y) || 1, dx = (x - b.x) / d, dy = (y - b.y) / d;
        const targets = w.targets === 'both' ? (t.flying ? 'air' : 'ground') : w.targets;
        shot(battle, b, t);
        battle.later(d / (w.projectile || 12), () => {
          const core = battle.units.filter(u => u.side === 'attack' && !u.dead && S.canHit(targets, u) && hypot(u.x - x, u.y - y) <= Math.max(w.splash, 1));
          for (const u of S.limitSplash(core, x, y)) battle.damage(u, w.damage * power, b);
          const max = w.stats.splashDamageMax || 0, min = w.stats.splashDamageMin || 0;
          cone(battle, b, x, y, dx, dy, H.scatterCone, Math.max(w.splash, 1), targets, share => (max - (max - min) * share) * power);
          battle.fx('blast', {x, y, r: 1.5}, 0.35);
        });
        break;
      }
      default: launch(battle, b, w, t, w.damage * power);
    }
  };

  /* ---------- casi particolari ---------- */

  const spellTower = (battle, b, w) => {
    if (battle.time < (b.state?.ready || 0)) return;
    const near = battle.units.filter(u => u.side === 'attack' && S.exposed(u) && hypot(u.x - b.x, u.y - b.y) <= (w.range || 9));
    if (!near.length) return;
    b.state = {ready: battle.time + (w.rechargeTime || 60)};
    const t = byDistance(b, near)[0], radius = w.spellRadius || 5, duration = w.spellDuration || 10;
    if (w.mode === 'rage') battle.zones.push(S.rageZone(battle, b.x, b.y, radius, {dmg: w.damageIncrease || 60, speed: 0}, duration, 'defense'));
    else if (w.mode === 'poison') battle.zones.push(S.poisonZone(battle, t.x, t.y, radius,
      {maxDps: w.maxDps || 60, slowMove: w.speedDecrease || 35, slowRate: w.attackRateDecrease || 25, heroPart: H.spellTowerPoisonHeroes},
      duration, 'attack'));
    else if (w.mode === 'invisibility') battle.zones.push(S.invisibleZone(battle, b.x, b.y, radius, duration, 'defense'));
    else {
      for (const u of battle.units) if (u.side === 'attack' && !u.dead && u.kind !== 'siege' && hypot(u.x - t.x, u.y - t.y) <= radius)
        battle.damage(u, u.max * (w.troopDamagePercent || 30) / 100, b, 'spell');
      battle.fx('quake', {x: t.x, y: t.y, r: radius}, 1);
    }
  };

  const sweeper = (battle, b, w) => {
    b.cooldown = Math.max(0, (b.cooldown || 0) - DT * b.mod.rate);
    if (b.cooldown > 0) return;
    const first = pick(battle, b, {...w, kind: 'single'});
    if (!first) return;
    b.cooldown = w.every;
    const angle = Math.atan2(first.y - b.y, first.x - b.x);
    for (const u of candidates(battle, b, w)) {
      let diff = Math.atan2(u.y - b.y, u.x - b.x) - angle;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) > H.sweeperArc) continue;
      const d = hypot(u.x - b.x, u.y - b.y) || 1;
      u.x += (u.x - b.x) / d * w.push; u.y += (u.y - b.y) / d * w.push;
      u.path = null; u.state.engaged = false;
    }
    battle.fx('gust', {x: b.x, y: b.y, angle, r: w.range}, 0.5);
  };

  const revengeStage = (battle, b, w) => {
    const n = w.thresholds.filter(t => battle.destroyedCount >= t).length;
    if (!n) return null;
    const key = 'stage' + n, m = b.spec.modes?.[key] || {}, st = b.row[key] || {};
    return {kind: n === 1 ? 'single' : 'chain', range: m.range || 11, min: 0, every: m.attackSpeed || 1, targets: 'both',
            damage: st.damagePerShot, second: st.secondaryChainDamagePerShot, third: st.tertiaryChainDamagePerShot,
            count: n === 2 ? 2 : 3, hop: m.chainRange || 2, projectile: 0, stage: n};
  };

  /* ---------- un passo di un edificio ---------- */

  S.stepBuilding = (battle, b) => {
    if (b.hidden) {
      const trigger = b.spec.game?.trigger || 6;
      if (battle.destruction >= S.CONST.revealPercent
          || battle.units.some(u => u.side === 'attack' && S.exposed(u) && hypot(u.x - b.x, u.y - b.y) <= trigger)) {
        b.hidden = false; battle.version++;
      } else return;
    }
    let w = b.weapon;
    if (!w) return;
    if (w.step) { if (!b.mod.frozen) w.step(battle, b, w); else b.target = null; return; }    // difese create
    if (w.kind === 'thorns') {      // non spara e il gelo non la ferma
      if (b.activeAt === undefined && battle.units.some(u => u.side === 'attack' && !u.dead && hypot(u.x - b.x, u.y - b.y) <= w.range))
        b.activeAt = battle.time + w.spinUp;
      return;
    }
    if (b.mod.frozen) { b.target = null; b.locked = 0; return; }
    if (w.kind === 'townhall' && b.hp >= b.max) return;                 // l'arma del Municipio si sveglia quando è colpito
    if (w.kind === 'spells') return spellTower(battle, b, w);
    if (w.kind === 'sweeper') return sweeper(battle, b, w);
    if (w.kind === 'revenge') { w = revengeStage(battle, b, w); if (!w) return; }
    if (w.kind === 'eagle' && battle.deployedSpace + battle.spellSpace < w.wake) return;
    if (w.kind === 'townhall') w = {...w, kind: 'multi'};

    const taunt = battle.units.find(u => u.state.taunt && valid(battle, b, w, u));
    if (!b.target || !valid(battle, b, w, b.target) || (taunt && b.target !== taunt)) {
      b.target = pick(battle, b, w); b.locked = 0;
      if (b.target && w.newTargetDelay) b.cooldown = Math.max(b.cooldown || 0, w.newTargetDelay);
      if (b.target && b.idle !== false) { b.cooldown = Math.max(b.cooldown || 0, H.wakeDelay[b.code] || 0); b.idle = false; }
    }
    b.cooldown = b.cooldown || 0;
    if (!b.target) { b.idle = true; b.cooldown = Math.max(0, b.cooldown - DT); return; }
    b.locked = (b.locked || 0) + DT * b.mod.rate;
    if (w.kind === 'ramp') {
      const dps = b.locked < 1.5 ? w.stages[0] : b.locked < 5.25 ? w.stages[1] : w.stages[2];
      battle.damage(b.target, dps * DT * b.mod.dmg, b);
      battle.fx('beam', {x: b.x, y: b.y, tx: b.target.x, ty: b.target.y, air: b.target.flying}, DT);
      return;
    }
    b.cooldown -= DT * b.mod.rate;
    if (b.cooldown > 1e-9) return;
    if (w.burst) {
      const {count, delay, rest} = w.burst;
      for (let k = 0; k < count; k++) battle.later(k * delay, () => {
        if (b.dead || b.mod.frozen) return;
        const t = b.target && valid(battle, b, w, b.target) ? b.target : pick(battle, b, w);
        if (t) fire(battle, b, w, t);
      });
      b.cooldown += count * delay + rest;
    } else {
      b.cooldown += w.every;
      if (b.cooldown < 0) b.cooldown = w.every;
      fire(battle, b, w, b.target);
    }
  };

  /* torre spinata (TH19): ogni colpo di un'unità su di lei, se sopravvive, torna indietro in percentuale
     della vita massima di chi colpisce; incantesimi e abilità non la fanno scattare */
  S.hooks.hit.push((battle, source, target, damage, kind) => {
    if (target.code !== 'PK' || target.hp <= 0 || target.activeAt === undefined || battle.time + 1e-9 < target.activeAt) return;
    if (!source || source.type !== 'unit' || source.side !== 'attack' || kind === 'spell' || kind === 'ability') return;
    battle.damage(source, source.max * target.weapon.percent / 100, target, 'attack');
  });

  /* quando la sua capanna non ha nemici, il costruttore raggiunge a piedi l'edificio danneggiato più vicino e lo ripara */
  S.hooks.step.push(battle => {
    for (const b of battle.buildings) {
      if (b.code !== 'BH' || b.dead || b.mod?.frozen || !b.row.builder) continue;
      const man = b.builder || (b.builder = {x: b.x, y: b.y});
      const hurt = b.target ? null : battle.buildings.filter(v => !v.dead && !v.wall && v !== b && v.hp < v.max
        && hypot(v.x - b.x, v.y - b.y) <= H.builderRange).sort((p, q) => hypot(p.x - man.x, p.y - man.y) - hypot(q.x - man.x, q.y - man.y))[0];
      const goal = hurt || b, d = hypot(goal.x - man.x, goal.y - man.y);
      if (hurt && S.rectDistance(man.x, man.y, hurt, 0) <= H.builderReach) {
        hurt.hp = Math.min(hurt.max, hurt.hp + (b.row.builder.repairPerSecond || 0) * DT);
        if (Math.floor(battle.time / 0.5) !== Math.floor((battle.time - DT) / 0.5)) battle.fx('heal', {x: man.x, y: man.y, r: 0.4}, 0.3);
      } else if (d > 0.05) {
        const step = Math.min(d, H.builderSpeed * DT);
        man.x += (goal.x - man.x) / d * step; man.y += (goal.y - man.y) / d * step;
      }
    }
  });

  S.defense = {valid, pick, candidates, byDistance, shot, launch, lob, blast};

  S.setup = S.setup || [];
  S.setup.push(battle => {
    for (const b of battle.buildings) {
      b.weapon = S.weaponFor(battle, b);
      b.hidden = b.code === 'TE';
      if (b.code === 'EA' || b.weapon?.kind === 'townhall' || b.weapon?.kind === 'thorns') b.defense = true;
    }
  });

  /* effetti quando un edificio cade */
  S.hooks.destroyed.push((battle, b) => {
    const row = b.row, g = b.spec.game || {};
    if (b.code === 'BT' && (row.deathDamage || g.dieDamage)) {
      battle.later(g.dieDelay || 1, () => {
        const radius = g.dieRadius || 2.75;
        const hit = battle.units.filter(u => u.side === 'attack' && !u.dead && !u.flying && hypot(u.x - b.x, u.y - b.y) <= radius);
        for (const u of S.limitSplash(hit, b.x, b.y)) battle.damage(u, row.deathDamage || g.dieDamage, b, 'death');
        battle.fx('blast', {x: b.x, y: b.y, r: radius}, 0.5);
      });
    }
    const w = row.weapon;
    if (b.code === 'TH' && w?.deathDamage) {
      const radius = w.deathDamageRadius || 4;
      battle.later(1, () => {
        const hit = battle.units.filter(u => u.side === 'attack' && !u.dead && hypot(u.x - b.x, u.y - b.y) <= radius);
        for (const u of S.limitSplash(hit, b.x, b.y)) battle.damage(u, w.deathDamage, b, 'death');
        if (w.deathPoisonMaxDps) battle.zones.push(S.poisonZone(battle, b.x, b.y, radius,
          {maxDps: w.deathPoisonMaxDps, slowMove: w.deathSpeedDecrease || 0, slowRate: w.deathAttackRateDecrease || 0}, w.deathPoisonDuration || 10, 'attack'));
        battle.fx('blast', {x: b.x, y: b.y, r: radius}, 0.6);
      });
    }
  });
})(globalThis.CocSim);
