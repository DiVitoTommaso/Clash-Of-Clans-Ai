/* Incantesimi dell'attaccante, zone ad area (usate anche da difese ed eroi) e trappole. */
(function (S) {
  'use strict';
  const {DT, INSET} = S;
  const hypot = Math.hypot;

  const H = Object.assign(S.HYPOTHESIS, {
    spellDelay: 0.8, spellCharge: 0.3,     // lancio e carica (DeployTimeMS, ChargingTimeMS nei file di gioco)
    quakeWalls: [0.1, 0.2, 0.3, 0.4],      // quattro terremoti abbattono qualsiasi muro, con danni crescenti
    totemStun: 1, totemLife: 40, trapDelay: {BM: 0.8, GB: 0.8, GG: 1.5, AB: 0.8}, tornadoPull: 2,
    poisonRamp: 0.5,                       // quota della durata dopo cui il veleno è al massimo
    noTrigger: ['SpellBat', 'ShieldedSkeleton', 'UnshieldedSkeleton'],
  });

  const inside = (z, e) => e.type === 'building' ? S.rectDistance(z.x, z.y, e, 0) <= z.radius : hypot(e.x - z.x, e.y - z.y) <= z.radius;
  const zone = (battle, kind, x, y, radius, duration, apply, extra = {}) => {
    const z = {kind, x, y, radius, from: battle.time, until: battle.time + duration, ...extra,
               step(b) { apply?.(b, this); }};
    return z;
  };
  // le macchine d'assedio sono immuni agli incantesimi
  const sideUnits = (battle, z, side) => battle.units.filter(u => !u.dead && u.side === side && u.kind !== 'siege' && inside(z, u));

  S.rageZone = (battle, x, y, radius, boost, duration, side) => zone(battle, 'rage', x, y, radius, duration, (b, z) => {
    for (const u of sideUnits(b, z, side)) {
      const part = u.kind === 'hero' && side === 'attack' ? S.CONST.heroRage : 1;
      b.status(u, 'rage:' + side, {dmg: boost.dmg * part, speed: boost.speed * part}, boost.linger || 1);
    }
    if (side === 'defense')
      for (const v of b.buildings) if (!v.dead && !v.wall && inside(z, v)) b.status(v, 'rage:defense', {dmg: boost.dmg}, 0.3);
  });

  S.poisonZone = (battle, x, y, radius, p, duration, victims) => zone(battle, 'poison', x, y, radius, duration, (b, z) => {
    const grow = Math.min(1, (b.time - z.from) / (duration * H.poisonRamp) + 0.15);
    for (const u of sideUnits(b, z, victims)) {
      const part = u.kind === 'guardian' ? 0.3 : u.kind === 'hero' && p.heroPart != null ? p.heroPart : 1;
      b.status(u, 'poison', {poison: p.maxDps * grow * part, slowMove: p.slowMove, slowRate: p.slowRate}, 0.5);
    }
  });

  S.invisibleZone = (battle, x, y, radius, duration, side) => zone(battle, 'invisibility', x, y, radius, duration, (b, z) => {
    for (const u of sideUnits(b, z, side)) if (u.kind !== 'siege') b.status(u, 'invisZone', {invisible: true}, 0.25);
    for (const v of b.buildings) if (!v.dead && !v.wall && inside(z, v) && (side === 'defense' || z.both)) b.status(v, 'invisZone', {invisible: true}, 0.25);
  });

  const hostileBuildings = (battle, z) => battle.buildings.filter(b => !b.dead && !b.wall && inside(z, b));

  /* ---------- incantesimi ---------- */

  const SPELLS = S.SPELLS = {
    'lightning-spell'(battle, z, row) {
      for (const b of hostileBuildings(battle, z))
        if (!['TH', 'CC', 'GS', 'ES', 'DS'].includes(b.code)) { battle.damage(b, row.damage, null, 'spell'); battle.status(b, 'stun', {frozen: true}, 0.4); }
      for (const u of sideUnits(battle, z, 'defense')) { battle.damage(u, row.damage, null, 'spell'); battle.status(u, 'stun', {frozen: true}, 0.4); }
      battle.fx('bolt', {x: z.x, y: z.y, r: z.radius}, 0.4);
    },
    'healing-spell'(battle, z, row, spec) {
      const pulses = spec.pulses || 40, every = spec.between || 0.3;
      let done = 0, next = battle.time;
      battle.zones.push(zone(battle, 'heal', z.x, z.y, z.radius, pulses * every + 0.1, (b, me) => {
        while (done < pulses && b.time + 1e-9 >= next) {
          for (const u of sideUnits(b, me, 'attack')) b.heal(u, row.healingPerPulse * (u.kind === 'hero' ? (spec.game?.heroPercent || 55) / 100 : 1));
          done++; next += every;
        }
      }));
    },
    'rage-spell'(battle, z, row, spec) {
      const pct = row.damageIncrease >= 100 ? row.damageIncrease - 100 : row.damageIncrease;
      battle.zones.push(S.rageZone(battle, z.x, z.y, z.radius, {dmg: pct, speed: row.speedIncrease / 8, linger: spec.boost || 1},
        (spec.pulses || 60) * (spec.between || 0.3), 'attack'));
    },
    'haste-spell'(battle, z, row) {
      battle.zones.push(zone(battle, 'haste', z.x, z.y, z.radius, row.spellDuration, (b, me) => {
        for (const u of sideUnits(b, me, 'attack')) b.status(u, 'haste', {speed: row.speedIncrease / 8}, 1);
      }));
    },
    'jump-spell'(battle, z, row) {
      battle.zones.push(zone(battle, 'jump', z.x, z.y, z.radius, row.spellDuration, (b, me) => {
        for (const u of sideUnits(b, me, 'attack')) b.status(u, 'jump', {jump: true}, 0.4);
      }, {opensWalls: true}));
      battle.wallVersion++;
    },
    'heroic-spell'(battle, z, row) {
      battle.zones.push(zone(battle, 'heroic', z.x, z.y, z.radius, row.spellDuration, (b, me) => {
        for (const u of sideUnits(b, me, 'attack')) {
          if (u.kind === 'siege' || u.state.taunt) continue;
          const slow = u.kind === 'hero' || u.kind === 'pet' || ['defense', 'wall'].includes(u.prefer);
          b.status(u, 'heroic', {reduce: row.incomingDamageReduction, speed: (slow ? row.speedSlow : row.speedIncrease) / 8, jump: true}, 1);
        }
      }, {opensWalls: true}));
      battle.wallVersion++;
    },
    'freeze-spell'(battle, z, row) {
      const time = row.spellDuration || 5;
      for (const b of hostileBuildings(battle, z)) battle.status(b, 'freeze', {frozen: true}, time);
      for (const u of sideUnits(battle, z, 'defense')) battle.status(u, 'freeze', {frozen: true}, time);
      battle.fx('freeze', {x: z.x, y: z.y, r: z.radius}, time);
    },
    'poison-spell'(battle, z, row, spec) {
      battle.zones.push(S.poisonZone(battle, z.x, z.y, z.radius, {maxDps: row.maxDamagePerSecond, slowMove: row.speedDecrease,
        slowRate: row.attackRateDecrease, heroPart: (spec.game?.heroPercent ?? 100) / 100}, spec.duration || 16, 'defense'));
    },
    'earthquake-spell'(battle, z, row) {
      for (const b of battle.buildings) {
        if (b.dead || !inside(z, b) || ['GS', 'ES', 'DS'].includes(b.code)) continue;
        b.quakes = (b.quakes || 0) + 1;
        const share = b.wall ? H.quakeWalls[Math.min(b.quakes, H.quakeWalls.length) - 1] + 1e-9
          : row.buildingDamagePercent / 100 / (2 * b.quakes - 1);
        battle.damage(b, b.max ? b.max * share : (b.max = b.row.hp, b.row.hp * share), null, 'spell');
      }
      for (const u of sideUnits(battle, z, 'defense')) battle.damage(u, u.max * (row.troopDamagePercent || 0) / 100, null, 'spell');
      battle.fx('quake', {x: z.x, y: z.y, r: z.radius}, 1);
    },
    'invisibility-spell'(battle, z, row) {
      const field = S.invisibleZone(battle, z.x, z.y, z.radius, row.spellDuration, 'attack');
      field.both = true;
      battle.zones.push(field);
    },
    'overgrowth-spell'(battle, z, row) {
      for (const b of hostileBuildings(battle, z)) battle.status(b, 'overgrowth', {frozen: true, invisible: true, untouchable: true}, row.spellDuration);
      battle.fx('overgrowth', {x: z.x, y: z.y, r: z.radius}, row.spellDuration);
    },
    'clone-spell'(battle, z, row, spec) {
      let room = row.clonedCapacity;
      const done = new Set();
      battle.zones.push(zone(battle, 'clone', z.x, z.y, z.radius, spec.duration || 18, (b, me) => {
        for (const u of sideUnits(b, me, 'attack')) {
          if (done.has(u) || u.state.clone || u.kind === 'hero' || u.kind === 'siege' || u.kind === 'pet' || u.state.taunt || u.housing > room) continue;
          done.add(u); room -= u.housing;
          const copy = b.spawn(u.spec, u.x + 0.4, u.y + 0.4, 'attack', {level: u.row.level, parent: u});
          if (!copy) continue;
          copy.state.clone = true; copy.state.expires = b.time + (spec.clonedLifespan || 30);
          // il clone di un meteormite è un meteormite
          if (u.state.mite) { Object.assign(copy, {jumps: true, range: u.range, hit: u.hit, housing: u.housing}); copy.state.mite = true; }
        }
      }));
    },
    'recall-spell'(battle, z, row) {
      let room = row.recalledCapacity;
      const list = sideUnits(battle, z, 'attack').filter(u => u.kind !== 'siege' && !u.state.clone && !u.state.taunt)
        .sort((a, b) => (b.kind === 'hero') - (a.kind === 'hero') || b.housing - a.housing);
      battle.reserve = battle.reserve || [];
      for (const u of list) {
        const space = u.kind === 'hero' ? 25 : u.housing;
        if (space > room) continue;
        room -= space; u.dead = true; u.state.recalled = true;
        battle.reserve.push(u);
      }
    },
    'revive-spell'(battle, z, row) {
      const hero = battle.units.find(u => u.dead && u.kind === 'hero' && u.side === 'attack' && !u.state.recalled && !u.state.revived && inside(z, u));
      if (!hero) return;
      hero.dead = false; hero.state.revived = true; hero.hp = hero.max * row.heroHealPercent / 100; hero.target = null; hero.fx = {}; battle.refresh(hero);
    },
    'skeleton-spell'(battle, z, row, spec) { summonSpell(battle, z, 'ShieldedSkeleton', row.skeletonsGenerated, spec); },
    'bat-spell'(battle, z, row, spec) { summonSpell(battle, z, 'SpellBat', row.batsGenerated, spec); },
    'totem-spell'(battle, z, row, spec) {
      for (const b of hostileBuildings(battle, z)) battle.status(b, 'stun', {frozen: true}, H.totemStun);
      for (const u of sideUnits(battle, z, 'defense')) battle.status(u, 'stun', {frozen: true}, H.totemStun);
      const totem = battle.spawn({id: 'totem', name: 'Totem', kind: 'summon', speed: 0, range: 0, every: 1, targets: 'ground', housing: 0,
        noHeal: false, dataLevels: [{level: row.level, th: 1, hp: row.totemHitpoints, dps: 0, damagePerShot: 0}]}, z.x, z.y, 'attack');
      totem.state.taunt = true;
      totem.state.behaviour = (b, u) => { b.damage(u, (spec.hitpointDecayPerSecond || u.max / H.totemLife) * DT, null, 'spell'); return true; };
    },
    'ice-block-spell'(battle, z, row) {
      for (const u of sideUnits(battle, z, 'attack')) battle.status(u, 'iceblock', {frozen: true, reduce: row.incomingDamageReduction}, row.spellDuration);
    },
    'angry-spell'(battle, z, row, spec) {
      const done = new Set();
      battle.zones.push(zone(battle, 'angry', z.x, z.y, z.radius, row.spellDuration || 5, (b, me) => {
        for (const u of sideUnits(b, me, 'attack')) {
          if (done.has(u) || u.kind === 'siege' || u.spec.heals || u.spec.id === 'ruin-witch' || u.state.taunt) continue;
          done.add(u);
          b.status(u, 'angry', {angry: true, speed: row.movementSpeedIncrease / 8}, row.angerDuration);
          b.refresh(u); u.target = null; u.path = null;
        }
      }));
    },
  };

  const summonSpell = (battle, z, id, count, spec) => {
    // le evocazioni escono distribuite nella durata indicata dai file di gioco (SpawnDuration)
    const stats = id === 'SpellBat' ? spec.batStats : spec.skeletonStats, every = (spec.game?.spawnTime || count * 0.3) / count;
    for (let k = 0; k < count; k++) battle.later(k * every, () => {
      const angle = k * 2.4, d = 0.3 + (k % 5) * 0.5;
      const u = battle.spawn(id, z.x + Math.cos(angle) * d, z.y + Math.sin(angle) * d, 'attack');
      if (!u) return;
      u.state.noTrigger = true;
      if (stats) {
        u.max = u.hp = stats.hitpoints;
        u.every = stats.attackSpeed || u.every; u.hit = stats.damagePerSecond * u.every; u.row = {...u.row, dps: stats.damagePerSecond};
        if (stats.damageVsResources) u.state.resourceFactor = stats.damageVsResources;
      }
    });
  };

  /* lancia un incantesimo; l'effetto parte dopo il tempo di lancio */
  S.Battle.prototype.cast = function (id, x, y, opts = {}) {
    const spec = this.db.spells[id], run = SPELLS[id];
    if (!spec || !run || this.over) return false;
    const row = S.levelRow(spec, this.attackerTH, opts.level);
    const radius = row.radius || spec.radius || spec.game?.radius || 4;
    this.spellSpace += 5 * (spec.housing || 1);
    // lancio, poi carica (o ritardo del primo effetto), come nei file di gioco
    const game = spec.game || {};
    const delay = (game.deploy || H.spellDelay) + (game.charge || game.hitDelay || H.spellCharge);
    this.fx('cast', {x, y, r: radius}, delay);
    this.later(delay, () => run(this, {x, y, radius}, row, spec));
    return true;
  };

  /* un'unità richiamata torna in campo con i punti vita che aveva */
  S.Battle.prototype.redeploy = function (index, x, y) {
    const u = this.reserve?.[index];
    if (!u || !this.canDeploy(x, y) || this.over) return null;
    this.reserve.splice(index, 1);
    Object.assign(u, {x, y, dead: false, target: null, path: null});
    u.state.recalled = false;
    const portal = u.state.portal;
    if (portal) {
      u.state.portal = null;
      this.heal(u, u.max * portal.heal / 100);
      this.status(u, 'portal', {speed: portal.speed}, portal.haste);
    }
    return u;
  };

  /* ---------- trappole ---------- */

  const explode = (battle, t, radius, damage, targets) => {
    const hit = [];
    for (const u of battle.units)
      if (u.side === 'attack' && !u.dead && S.canHit(targets, u) && !(u.tunnels && u.moving) && hypot(u.x - t.x, u.y - t.y) <= radius)
        hit.push(u);
    for (const u of S.limitSplash(hit, t.x, t.y)) battle.damage(u, damage, t, 'trap');
    battle.fx('blast', {x: t.x, y: t.y, r: radius}, 0.4);
  };

  S.stepTrap = (battle, t) => {
    const spec = t.spec, row = t.row;
    const mode = t.mode || battle.options.modes?.[t.code];
    const targets = t.code === 'SK' ? (mode || 'ground') : spec.targets;
    const near = battle.units.filter(u => u.side === 'attack' && S.exposed(u) && S.canHit(targets, u) && !u.state.noTrigger
      && !H.noTrigger.includes(u.spec.id) && !u.state.taunt && hypot(u.x - t.x, u.y - t.y) <= spec.trigger);
    if (!near.length) return;
    if (spec.triggerSpace && near.reduce((n, u) => n + (u.kind === 'hero' ? 25 : u.housing), 0) < spec.triggerSpace) return;
    t.armed = false;
    battle.log.push({t: +battle.time.toFixed(2), event: 'trappola', code: t.code});
    battle.fx('trap', {x: t.x, y: t.y, r: spec.radius || 1}, 0.8);
    if (t.code === 'SP') {                 // la molla espelle fino alla sua capienza, chi non ci sta subisce danni
      let room = row.springCapacity || 10;
      const list = near.sort((a, b) => b.housing - a.housing);
      let hurt = false;
      for (const u of list) {
        const space = u.kind === 'hero' ? 25 : u.housing;
        if (u.kind !== 'hero' && u.kind !== 'siege' && space <= room) { room -= space; u.state.silent = true; u.hp = 0; u.dead = true; u.state.ejected = true; }
        else if (!hurt) { hurt = true; battle.damage(u, row.damage || 0, t, 'trap'); }
      }
    } else if (t.code === 'SM') {
      const victim = near.reduce((a, b) => b.housing > a.housing ? b : a);
      battle.later(0.6, () => battle.damage(victim, row.damage, t, 'trap'));
    } else if (t.code === 'SK') {
      const id = targets === 'air' ? 'TrapSkeletonAir' : 'TrapSkeletonGround';
      for (let k = 0; k < (row.spawnedUnits || 2); k++) battle.later((spec.spawnDelay || 0.6) + k * (spec.spawnEvery || 0.15), () => {
        battle.spawn(id, t.x + Math.cos(k * 2.4) * 0.6, t.y + Math.sin(k * 2.4) * 0.6, 'defense', {level: row.skeletonLevel});
      });
    } else if (t.code === 'TN') {
      const duration = row.duration || 7, radius = spec.radius || row.damageRadius || 3;
      battle.zones.push(zone(battle, 'tornado', t.x, t.y, radius, duration, (b, me) => {
        for (const u of b.units) {
          if (u.side !== 'attack' || u.dead || u.kind === 'siege') continue;
          const d = hypot(u.x - me.x, u.y - me.y);
          if (d > me.radius) continue;
          b.damage(u, (row.damage || 0) * DT / duration, t, 'trap');
          const pull = Math.min(d, (H.tornadoPull + S.moveSpeed(u)) * DT);
          if (d > 0.05) { u.x += (me.x - u.x) / d * pull; u.y += (me.y - u.y) / d * pull; u.path = null; }
        }
      }));
    } else {
      const radius = row.damageRadius || spec.radius || 3;
      battle.later(H.trapDelay[t.code] || 0.8, () => {
        if (spec.throw)                    // la giga bomba spinge via chi sopravvive
          for (const u of battle.units) if (u.side === 'attack' && !u.dead && !u.flying) {
            const d = hypot(u.x - t.x, u.y - t.y);
            if (d <= radius && d > 0.05) { u.x += (u.x - t.x) / d * spec.throw; u.y += (u.y - t.y) / d * spec.throw; u.path = null; }
          }
        explode(battle, t, radius + (spec.throw || 0), row.damage, targets);
      });
    }
  };
})(globalThis.CocSim);
