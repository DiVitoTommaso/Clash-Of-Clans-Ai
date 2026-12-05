/* Eroi con equipaggiamenti, famigli, macchine d'assedio, squadre e difensori del villaggio. */
(function (S) {
  'use strict';
  const {DT} = S;
  const hypot = Math.hypot;
  const B = S.behaviours;

  const H = Object.assign(S.HYPOTHESIS, {
    defaultGear: {'barbarian-king': ['barbarian-puppet', 'rage-vial'], 'archer-queen': ['archer-puppet', 'invisibility-vial'],
      'grand-warden': ['eternal-tome', 'life-gem'], 'royal-champion': ['royal-gem', 'seeking-shield'],
      'minion-prince': ['dark-orb', 'henchmen-puppet'], 'dragon-duke': ['fire-heart', 'flame-blower']},
    auraRadius: 9, gemHousing: 260,            // le gemme del Gran custode toccano al massimo 260 posti (note del TH19)
    rampage: {dmg: 2, rate: 1.5, traps: 0.2, radius: 6}, crownStep: 60, crownStacks: 3, dashSpeed: 14, dashMax: 30,
    darkOrb: {radius: 5, speed: 12.5, length: 60}, shield: {start: 0.93, speed: 20}, fireballSpeed: 12,
    drillStun: 3, drillStunRadius: 1.5, boogerEvery: 8, launcherEvery: 6, skyEvery: 8,
    slammer: {inner: 1, outer: 3, ring: 600 / 1875, walls: 25},     // proporzioni dei file di gioco
    flinger: {radius: 2.5, time: 30, wallMult: 8, fireWallMult: 25},
    barracksEvery: 0.8,
    townHallTroops: {barbarian: 15, archer: 15, wizard: 4}, townHallLeash: 10,   // quantità da guide, non ufficiali
    snakeEveryDamage: 300, castleSpawnEvery: 0.5, defendingHeroWake: 9,
  });

  const nearestBuilding = (battle, x, y, filter) => {
    let best = null, d = Infinity;
    for (const b of battle.buildings) if (S.targetable(b) && !b.wall && (!filter || filter(b))) { const v = hypot(b.x - x, b.y - y); if (v < d) { d = v; best = b; } }
    return best;
  };
  const aimPoint = (battle, u) => u.target && !u.target.dead ? u.target : nearestBuilding(battle, u.x, u.y);
  const allies = (battle, u, radius) => battle.units.filter(v => !v.dead && v.side === u.side && hypot(v.x - u.x, v.y - u.y) <= radius);
  const aura = (battle, u, radius, duration, every, apply, select) => {
    const z = {kind: 'aura', x: u.x, y: u.y, radius, until: battle.time + duration, next: 0, step(b) {
      if (u.dead) { this.until = 0; return; }
      this.x = u.x; this.y = u.y;
      if (b.time >= this.next) { this.next = b.time + every; for (const v of select ? select(b) : allies(b, u, radius)) apply(b, v, every); }
    }};
    battle.zones.push(z);
  };
  const space = v => v.kind === 'hero' ? 25 : v.housing;
  /* gli alleati più vicini fino a riempire la capienza */
  const escort = (battle, u, radius, room) => allies(battle, u, radius).filter(v => v !== u)
    .sort((p, q) => hypot(p.x - u.x, p.y - u.y) - hypot(q.x - u.x, q.y - u.y))
    .filter(v => { if (space(v) > room) return false; room -= space(v); return true; });
  const summon = (battle, u, id, count, level, extra) => S.spawnAround(battle, u, id, count || 0, 1.2, {level}).map(v => { extra?.(v); return v; });
  const strikeBuildings = (battle, u, x, y, radius, damage) => {
    for (const b of battle.buildings) if (!b.dead && !b.hidden && S.rectDistance(x, y, b, 0) <= radius) battle.damage(b, damage, u, 'ability');
    for (const v of battle.units) if (!v.dead && v.side !== u.side && hypot(v.x - x, v.y - y) <= radius) battle.damage(v, damage, u, 'ability');
    battle.fx('blast', {x, y, r: radius}, 0.5);
  };
  /* un proiettile che rimbalza fino a "count" edifici, partendo dalle difese più vicine */
  const bouncing = (battle, u, count, damage, after, {start = 0, speed = 0} = {}) => {
    let x = u.x, y = u.y, wait = start;
    const done = new Set();
    for (let k = 0; k < count; k++) {
      const b = nearestBuilding(battle, x, y, v => !done.has(v) && v.defense) || nearestBuilding(battle, x, y, v => !done.has(v));
      if (!b) break;
      done.add(b); const from = {x, y}; x = b.x; y = b.y;
      wait += speed ? hypot(x - from.x, y - from.y) / speed : 0.3;
      battle.later(wait, () => { battle.fx('shot', {x: from.x, y: from.y, tx: b.x, ty: b.y, friendly: true}, 0.2); battle.damage(b, damage, u, 'ability'); after?.(b); });
    }
  };

  /* ---------- equipaggiamenti attivi: partono insieme quando si usa l'abilità ---------- */

  const ACTIVE = S.ACTIVE_GEAR = {
    'barbarian-puppet': (b, u, r, a) => summon(b, u, 'barbarian', r.summonedBarbarians, null, v =>
      b.status(v, 'puppetRage', {dmg: r.barbarianDamageIncrease, speed: (r.barbarianSpeedIncrease || 0) / 8}, a.barbarianRageDuration || 20)),
    'rage-vial': (b, u, r, a) => b.status(u, 'vial', {dmg: r.damageIncrease, speed: (r.movementSpeedIncrease || 0) / 8}, a.abilityDuration || 10),
    'earthquake-boots': (b, u, r, a) => {
      const radius = a.abilityRadius || 8;
      for (const v of b.buildings) if (!v.dead && S.rectDistance(u.x, u.y, v, 0) <= radius)
        b.damage(v, v.max * (v.wall ? 1 : r.buildingDamagePercent / 100), u, 'ability');
      for (const v of b.units) if (!v.dead && v.side !== u.side && hypot(v.x - u.x, v.y - u.y) <= radius)
        b.damage(v, v.max * r.troopDamagePercent / 100, u, 'ability');
      b.fx('quake', {x: u.x, y: u.y, r: radius}, 1);
    },
    'giant-gauntlet': (b, u, r, a) => {
      const time = r.abilityDuration;
      b.status(u, 'gauntlet', {reduce: r.incomingDamageReduction}, time);
      u.state.splash = a.areaDamageRadius || 2.5; u.state.regen = r.selfHealingPerSecond; u.state.regenUntil = b.time + time;
      b.later(time, () => { u.state.splash = 0; });
    },
    'spiky-ball': (b, u, r) => bouncing(b, u, r.numberOfTargets, r.projectileDamagePerTarget),
    'archer-puppet': (b, u, r) => summon(b, u, 'archer', r.summonedArchers, null, v => b.status(v, 'cloak', {invisible: true}, r.archerInvisibilityDuration)),
    'invisibility-vial': (b, u, r) => {
      b.status(u, 'cloak', {invisible: true}, r.abilityDuration);
      u.state.bonusHit = r.damagePerShotIncrease; b.later(r.abilityDuration, () => { u.state.bonusHit = 0; });
    },
    'giant-arrow': (b, u, r, a) => {
      const t = aimPoint(b, u);
      if (!t) return;
      const d = hypot(t.x - u.x, t.y - u.y) || 1, dx = (t.x - u.x) / d, dy = (t.y - u.y) / d, half = a.damageRadius || 1;
      const hit = (x, y, extra) => (x - u.x) * dx + (y - u.y) * dy >= 0 && Math.abs((x - u.x) * dy - (y - u.y) * dx) <= half + extra;
      for (const v of b.buildings) if (!v.dead && !v.hidden && !v.wall && hit(v.x, v.y, v.size / 2 - 0.25)) b.damage(v, r.projectileDamage, u, 'ability');
      for (const v of b.units) if (!v.dead && v.side !== u.side && hit(v.x, v.y, 0.3)) b.damage(v, r.projectileDamage, u, 'ability');
      b.fx('shot', {x: u.x, y: u.y, tx: u.x + dx * 60, ty: u.y + dy * 60, friendly: true}, 0.4);
    },
    'healer-puppet': (b, u, r) => summon(b, u, 'healer', r.summonedHealers, r.healerLevel),
    'magic-mirror': (b, u, r, a) => {
      b.status(u, 'cloak', {invisible: true}, a.invisibilityDuration || 1);
      for (const v of summon(b, u, u.spec, r.clones, u.row.level)) {
        v.kind = 'summon'; v.max = v.hp = r.cloneHealth; v.hit = r.cloneDps * v.every; v.row = {...v.row, dps: r.cloneDps};
        v.state.expires = b.time + r.cloneDuration; v.state.isClone = true;
      }
    },
    'action-figure': (b, u, r, a) => { b.status(u, 'cloak', {invisible: true}, a.invisibilityDuration || 1); summon(b, u, 'giant', 1, r.giantGiantLevel, v => { v.max = v.hp = v.max * 2; v.hit *= 2; }); },
    'eternal-tome': (b, u, r) => { for (const v of allies(b, u, H.auraRadius)) b.status(v, 'tome', {untouchable: true}, r.abilityDuration); },
    'healing-tome': (b, u, r) => aura(b, u, H.auraRadius, r.abilityDuration, 0.3, (bb, v, every) => bb.heal(v, r.healingPerSecond * every)),
    fireball: (b, u, r) => {
      const t = nearestBuilding(b, u.x, u.y, v => v.defense) || aimPoint(b, u);
      if (t) b.later(hypot(t.x - u.x, t.y - u.y) / H.fireballSpeed, () => strikeBuildings(b, u, t.x, t.y, r.damageRadius || 6, r.projectileDamage));
    },
    'lavaloon-puppet': (b, u, r) => summon(b, u, 'GW equipment Lavaloon', r.summonedLavaloons, r.lavaloonLevel),
    'heroic-torch': (b, u, r) => {      // una sola vampata: vale per chi è nel raggio in quel momento
      for (const v of allies(b, u, H.auraRadius)) if (v.kind !== 'siege')
        b.status(v, 'torch', {reduce: r.incomingDamageReduction, speed: r.speedIncrease / 8, jump: true}, r.abilityDuration);
    },
    'seeking-shield': (b, u, r, a) => bouncing(b, u, a.numberOfTargets || 4, r.projectileDamage, null, H.shield),
    'royal-gem': (b, u, r) => b.heal(u, r.healthRecovery),
    'haste-vial': (b, u, r) => b.status(u, 'hasteVial', {speed: r.speedIncrease / 8, rate: r.abilityAttackSpeedIncrease}, r.abilityDuration),
    'hog-rider-puppet': (b, u, r, a) => { b.status(u, 'cloak', {invisible: true}, a.invisibility || 1); summon(b, u, 'hog-rider', r.summonedHogRiders, r.hogRiderLevel); },
    'rocket-spear': (b, u, r, a) => {
      let left = r.numberOfAttacks; const range = u.range;
      u.range = a.attackRange || 10; u.state.bonusHit = r.damagePerShotIncrease; u.state.splash = a.areaDamageRadius || 0.8; u.state.noPierce = true;
      (u.state.onAttack = u.state.onAttack || []).push(function spear() {
        if (left > 0 && --left === 0) { u.range = range; u.state.bonusHit = 0; u.state.splash = 0; }
      });
    },
    'frost-flake': (b, u, r) => bouncing(b, u, r.numberOfTargets, r.projectileDamage, t => b.status(t, 'frostFlake', {frozen: true}, r.slowDownDuration)),
    'dark-orb': (b, u, r) => {
      const t = nearestBuilding(b, u.x, u.y, v => v.defense) || aimPoint(b, u);
      if (!t) return;
      const {radius, speed, length} = H.darkOrb, x = u.x, y = u.y;
      const d = hypot(t.x - x, t.y - y) || 1, dx = (t.x - x) / d, dy = (t.y - y) / d;
      for (const v of [...b.buildings, ...b.units.filter(v => v.side !== u.side)]) {
        const along = (v.x - x) * dx + (v.y - y) * dy, extra = v.type === 'building' ? v.size / 2 : 0;
        if (v.dead || v.hidden || along < 0 || along > length || Math.abs((v.x - x) * dy - (v.y - y) * dx) > radius + extra) continue;
        b.later(along / speed, () => {
          if (v.dead) return;
          if (!v.wall) b.status(v, 'darkOrb', {slowRate: r.slowDownPercent, slowMove: r.slowDownPercent}, r.slowDownDuration);
          b.damage(v, r.projectileDamage, u, 'ability');
        });
      }
      b.fx('shot', {x, y, tx: x + dx * 30, ty: y + dy * 30, friendly: true}, 0.6);
    },
    'henchmen-puppet': (b, u, r, a) => {
      b.status(u, 'cloak', {invisible: true}, a.invisibilityDuration || 1);
      summon(b, u, 'super-minion', a.henchmenCount || 2, r.henchmenLevel);
    },
    'metal-pants': (b, u, r) => b.status(u, 'pants', {reduce: r.incomingDamageReduction}, r.abilityDuration),
    'portal-pendant': (b, u, r, a) => { // richiama il Principe e chi gli sta vicino: si rischierano altrove
      let room = r.recallCapacity || 400;
      const group = [u, ...allies(b, u, r.portalTileRadius || 10).filter(v => v !== u && v.kind !== 'siege' && !v.state.clone && !v.state.taunt)];
      b.reserve = b.reserve || [];
      for (const v of group) {
        if (space(v) > room) continue;
        room -= space(v);
        v.dead = true; v.hp = Math.max(1, v.hp); v.state.recalled = true;
        v.state.portal = {heal: r.healingOnRedeploy, haste: r.hasteOnRedeploy, speed: (a.redeploySpeedIncrease || 56) / 8};
        b.reserve.push(v);
      }
    },
    'flame-blower': (b, u, r, a) => {
      const t = aimPoint(b, u);
      const angle = t ? Math.atan2(t.y - u.y, t.x - u.x) : 0, radius = a.damageRadius || 12;
      const within = (x, y) => { let d = Math.atan2(y - u.y, x - u.x) - angle; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= Math.PI / 5; };
      for (const v of b.buildings) if (!v.dead && !v.hidden && S.rectDistance(u.x, u.y, v, 0) <= radius && within(v.x, v.y)) b.damage(v, r.abilityDamage, u, 'ability');
      for (const v of b.units) if (!v.dead && v.side !== u.side && hypot(v.x - u.x, v.y - u.y) <= radius && within(v.x, v.y)) b.damage(v, r.abilityDamage, u, 'ability');
      b.fx('blast', {x: u.x + Math.cos(angle) * radius / 2, y: u.y + Math.sin(angle) * radius / 2, r: radius / 3}, 0.8);
    },
    'stun-blaster': (b, u, r, a) => {
      for (const v of S.buildingsNear(b, u.x, u.y, a.damageRadius || 8, v => !v.wall)) {
        b.status(v, 'stun', {frozen: true}, r.stunDuration); b.damage(v, r.abilityTotalDamage, u, 'ability');
      }
      b.fx('blast', {x: u.x, y: u.y, r: a.damageRadius || 8}, 0.6);
    },
    'rocket-backpack': (b, u, r, a) => {   // scatto attraverso il centro del villaggio, intoccabile, bruciando la scia
      const dx = S.GRID / 2 - u.x, dy = S.GRID / 2 - u.y, d = hypot(dx, dy) || 1;
      const length = Math.min(2 * d, H.dashMax);
      u.state.dash = {x: dx / d, y: dy / d, left: length, hit: new Set(), radius: a.damageArea || 4, damage: r.abilityDamage};
      b.status(u, 'dash', {untouchable: true}, length / H.dashSpeed);
    },
  };

  /* ---------- equipaggiamenti passivi (e parti passive degli attivi) ---------- */

  const PASSIVE = {
    vampstache: (b, u, r) => { u.state.healPerHit = r.healPerHit; },
    'frozen-arrow': (b, u, r) => (u.state.onHit = u.state.onHit || []).push((bb, a, t) => bb.status(t, 'frozenArrow', {slowMove: r.slowDown, slowRate: r.slowDown}, r.slowDownDuration)),
    'stick-horse': (b, u, r) => b.status(u, 'stickhorse', {speed: r.movementSpeedIncrease / 8, rate: r.attackSpeedIncrease, jump: true}, r.abilityDuration),
    'life-gem': (b, u, r) => aura(b, u, H.auraRadius, 1e9, 0.3, (bb, v) => S.growth(bb, v, 'lifegem', r.hpIncreasePercent, r.maxHpIncrease, 0.5),
      bb => escort(bb, u, H.auraRadius, H.gemHousing)),
    'rage-gem': (b, u, r) => aura(b, u, H.auraRadius, 1e9, 0.3, (bb, v) => bb.status(v, 'ragegem', {dmg: r.damageIncreasePercent}, 0.5),
      bb => escort(bb, u, H.auraRadius, H.gemHousing)),
    'electro-boots': (b, u, r, a) => aura(b, u, 1, 1e9, a.auraAttackSpeed || 0.4, (bb, v, every) => {
      if (v !== u) return;
      for (const t of bb.buildings) if (!t.dead && !t.wall && !t.hidden && S.rectDistance(u.x, u.y, t) <= (a.auraRadius || 5)) bb.damage(t, r.auraDps * every, u, 'ability');
      for (const t of bb.units) if (!t.dead && t.side !== u.side && hypot(t.x - u.x, t.y - u.y) <= (a.auraRadius || 5)) bb.damage(t, r.auraDps * every, u, 'ability');
      bb.heal(u, r.selfHealingPerSecond * every);
    }),
    'monolith-arrow': (b, u, r) => {
      b.status(u, 'monolith', {reduce: r.incomingDamageReduction}, 1e9);
      (u.state.onHit = u.state.onHit || []).push((bb, a, t) => {
        const space = bb.deployedSpace;
        const pct = space <= 180 ? r.extraDamageBelow180 : space <= 250 ? r.extraDamage181To250 : r.extraDamage251Plus;
        bb.damage(t, t.max * pct / 100, a, 'ability');
      });
    },
    'snake-bracelet': (b, u, r) => { u.state.snakes = {left: r.maxSummonedSnakes, level: r.snakeLevel, taken: 0}; },
    'dark-crown': (b, u, r) => {    // fino a tre scatti, uno ogni 60 posti di truppe cadute
      const hit = u.hit, hp = u.max;
      let stacks = 0;
      u.state.crown = () => {
        const n = Math.min(H.crownStacks, Math.floor((b.lostSpace || 0) / H.crownStep));
        if (n === stacks) return;
        stacks = n;
        u.hit = hit * (1 + r.maxDamageIncrease / 100 * n / H.crownStacks);
        const max = hp * (1 + r.maxHealthIncrease / 100 * n / H.crownStacks);
        u.hp += Math.max(0, max - u.max); u.max = max;
      };
    },
    'meteor-staff': (b, u, r) => { u.state.meteor = {every: r.cooldownTime || 5, damage: r.damagePerHit, next: b.time + (r.cooldownTime || 5)}; },
    'noble-iron': (b, u, r) => {
      let left = r.numberOfAttacks; const range = u.range;
      u.range = r.attackRange; u.state.bonusHit = r.damagePerShotIncrease;
      (u.state.onAttack = u.state.onAttack || []).push(() => { if (left > 0 && --left === 0) { u.range = range; u.state.bonusHit = 0; } });
    },
    'fire-heart': (b, u, r, a) => { u.state.regen = r.selfHealingPerSecond; u.state.regenUntil = 1e9; u.state.deathBlast = {damage: r.damageOnDefeat, radius: a.damageRadius || 4}; },
    'electro-fangs': (b, u, r, a) => {
      u.spec = {...u.spec, chain: {range: a.chainDistance || 3, falloff: Math.abs(a.chainDamageDecay || 20) / 100, delay: 0.128},
                numberOfTargets: r.numberOfTargets, chainBase: r.damagePerHit};
    },
    'revenge-deck': (b, u, r, a) => {
      u.state.revenge = {damage: r.counterDamage, heal: r.healPerCounter, next: 0, range: a.maxCounterRange || 25, every: a.counterCooldown || 0.8};
    },
  };

  /* ---------- eroi ---------- */

  S.Battle.prototype.deployHero = function (id, x, y, opts = {}) {
    const u = this.deploy(id, x, y, opts);
    if (!u) return null;
    const gear = (opts.equipment || H.defaultGear[id] || []).map(slug => this.db.equipment[slug]).filter(Boolean);
    u.state.gear = gear.map(spec => ({spec, row: S.levelRow(spec, this.attackerTH, opts.gearLevels?.[spec.id])}));
    let hp = u.row.hp, dps = u.row.dps, recovery = u.row.healthRecovery || 0;
    for (const g of u.state.gear) { hp += g.row.hp || 0; dps += g.row.dpsIncrease || 0; recovery += g.row.recovery || 0; }
    u.max = u.hp = hp; u.hit = dps * u.every; u.row = {...u.row, dps};
    u.state.recovery = recovery;
    // modificatore di difficoltà: eroi in attacco più deboli (vita e danno) in lega leggenda/esports
    const pct = this.difficulty.offenseHeroes;
    if (pct) { u.max = u.hp = u.max * (1 + pct / 100); u.hit *= 1 + pct / 100; u.row = {...u.row, dps: u.row.dps * (1 + pct / 100)}; }
    for (const g of u.state.gear) {
      // il cavallo di legno accelera solo per un tempo limitato (vedi sotto), gli altri bonus restano
      if (g.row.attackSpeedIncrease && g.spec.id !== 'stick-horse') u.every /= 1 + g.row.attackSpeedIncrease / 100;
      PASSIVE[g.spec.id]?.(this, u, g.row, g.spec.ability || {});
    }
    if (opts.pet) {
      const pet = this.spawn(opts.pet, x + 0.6, y + 0.6, 'attack', {level: opts.petLevel});
      if (pet) { pet.state.owner = u; u.state.pet = pet; }
    }
    return u;
  };

  /* abilità dell'eroe (una sola volta) oppure rilascio anticipato del carico di una macchina d'assedio */
  S.Battle.prototype.activate = function (u) {
    if (!u || u.dead) return false;
    if (u.kind === 'siege') { this.killUnit(u); return true; }
    if (u.kind !== 'hero' || u.state.used) return false;
    u.state.used = true;
    this.heal(u, u.state.recovery || 0);
    // il pendaglio del portale porta via l'eroe: va usato per ultimo
    const order = [...(u.state.gear || [])].sort((p, q) => (p.spec.id === 'portal-pendant') - (q.spec.id === 'portal-pendant'));
    for (const g of order) ACTIVE[g.spec.id]?.(this, u, g.row, g.spec.ability || {});
    this.log.push({t: +this.time.toFixed(2), event: 'abilità', code: u.spec.id});
    this.fx('ability', {x: u.x, y: u.y, r: 2}, 0.6);
    return true;
  };

  B['grand-warden'] = {spawn(b, u) { u.state.follower = true; if (b.options.wardenAir) u.flying = true; }, step(b, u) { return u.side === 'attack' ? S.followGroup(b, u) : false; }};
  B['dragon-duke'] = {
    step(b, u) {
      const st = u.state, dash = st.dash, rule = H.rampage;
      if (dash) {
        const move = Math.min(dash.left, H.dashSpeed * DT);
        u.x += dash.x * move; u.y += dash.y * move; dash.left -= move; u.moving = true;
        for (const v of b.buildings) if (!v.dead && !v.hidden && !dash.hit.has(v) && S.rectDistance(u.x, u.y, v, 0) <= dash.radius) {
          dash.hit.add(v); b.damage(v, dash.damage, u, 'ability');
        }
        for (const v of b.units) if (!v.dead && v.side !== u.side && !dash.hit.has(v) && hypot(v.x - u.x, v.y - u.y) <= dash.radius) {
          dash.hit.add(v); b.damage(v, dash.damage, u, 'ability');
        }
        if (dash.left <= 1e-9) { st.dash = null; u.target = null; u.path = null; }
        return true;
      }
      // furia solitaria: senza alleati in volo vicini (il suo famiglio non conta, tranne Sneezy)
      st.rampage = !b.units.some(v => v !== u && !v.dead && v.side === u.side && v.flying && (v !== st.pet || v.spec.id === 'sneezy')
        && hypot(v.x - u.x, v.y - u.y) <= rule.radius);
      st.baseEvery = st.baseEvery || u.every;
      st.dmgMult = st.rampage ? rule.dmg : 1;
      u.every = st.baseEvery / (st.rampage ? rule.rate : 1);
      return false;
    },
  };
  /* posti di truppe cadute: servono alla Corona oscura */
  S.hooks.death.push((battle, u) => {
    if (u.side === 'attack' && u.kind === 'troop' && !u.state.clone && !u.state.mite && !u.state.silent)
      battle.lostSpace = (battle.lostSpace || 0) + u.housing;
  });

  S.hooks.spawn.push((battle, u) => { if (u.spec.id === 'dragon-duke') u.flying = true; });

  S.hooks.step.push(battle => {
    for (const u of battle.units) {
      if (u.dead) continue;
      const st = u.state;
      if (st.regen && battle.time < st.regenUntil) battle.heal(u, st.regen * DT);
      st.crown?.();
      if (st.meteor && battle.time >= st.meteor.next) {
        st.meteor.next = battle.time + st.meteor.every;
        const t = nearestBuilding(battle, u.x, u.y);
        if (t) battle.damage(t, st.meteor.damage, u, 'ability');
      }
    }
  });

  S.hooks.hit.push((battle, source, target, damage) => {
    if (target.type !== 'unit') return;
    const st = target.state;
    if (st.snakes && st.snakes.left > 0) {
      st.snakes.taken += damage;
      while (st.snakes.taken >= H.snakeEveryDamage && st.snakes.left > 0) {
        st.snakes.taken -= H.snakeEveryDamage; st.snakes.left--;
        S.spawnAround(battle, target, 'BarbKingEquipSnake', 1, 1, {level: st.snakes.level});
      }
    }
    if (st.revenge && source && source.type === 'building' && !source.dead && battle.time >= st.revenge.next
        && hypot(source.x - target.x, source.y - target.y) <= st.revenge.range) {
      st.revenge.next = battle.time + st.revenge.every;
      battle.later(0.2, () => { battle.damage(source, st.revenge.damage, target, 'ability'); battle.heal(target, st.revenge.heal); });
    }
  });

  // chi muore: abilità non ancora usata (si attiva da sola), poi la fenice, poi gli effetti passivi
  S.hooks.death.push((battle, u) => {
    if (u.kind !== 'hero' || u.side !== 'attack' || u.state.silent) return;
    if (!u.state.used) {
      u.hp = 1; battle.activate(u);
      if (u.hp > 1 || u.state.recalled) return;
      u.hp = 0;
    }
    const pet = u.state.pet;
    if (pet && !pet.dead && pet.spec.id === 'phoenix' && !pet.state.spentRevive) {
      pet.state.spentRevive = true; pet.state.hatched = true; pet.state.hidden = false;
      const time = pet.row.reviveDuration || 8;
      u.hp = 1; battle.status(u, 'phoenix', {untouchable: true}, time);
      u.state.expires = battle.time + time;
      return;
    }
    if (u.state.deathBlast) strikeBuildings(battle, u, u.x, u.y, u.state.deathBlast.radius, u.state.deathBlast.damage);
    // yak e Sneezy si infuriano quando il loro eroe cade
    if (pet && !pet.dead && pet.spec.rageDuration)
      battle.status(pet, 'grief', {dmg: pet.spec.rageDamageIncreasePercent || 0, speed: (pet.spec.rageSpeedIncrease || 0) / 8},
        pet.spec.rageDuration);
  });

  /* ---------- famigli ---------- */

  const LEASH = {lassi: 2.5, 'mighty-yak': 7, 'spirit-fox': 4.5, frosty: 4.5};
  const petStep = (battle, u) => {
    const hero = u.state.owner, id = u.spec.id;
    if (id === 'phoenix' && !u.state.hatched && hero && !hero.dead) {    // ancora uovo: segue e non combatte
      if (hypot(hero.x - u.x, hero.y - u.y) > 1.5) S.advance(battle, u, [hero.x, hero.y]); else u.moving = false;
      return true;
    }
    if (!hero || hero.dead) return false;                       // senza eroe si comporta come una truppa
    if (id === 'sneezy') {                                      // resta in disparte finché l'eroe è vivo
      if (hypot(hero.x - u.x, hero.y - u.y) > 3) S.advance(battle, u, [hero.x, hero.y]); else u.moving = false;
      return true;
    }
    if (id === 'unicorn') {
      if (hypot(hero.x - u.x, hero.y - u.y) > u.range) { S.advance(battle, u, [hero.x, hero.y]); return true; }
      u.moving = false; u.cooldown -= DT * u.mod.rate;
      if (u.cooldown <= 0) { u.cooldown += u.every; battle.heal(hero, u.row.healingPerPulse * u.mod.dmg); }
      return true;
    }
    if (id === 'spirit-fox' && battle.time >= (u.state.nextWalk ?? u.born + 3)) {
      u.state.nextWalk = battle.time + (u.row.invisibilityDuration || 4) + 6;
      for (const v of [u, hero]) battle.status(v, 'spiritWalk', {invisible: true}, u.row.invisibilityDuration || 4);
    }
    if (hypot(hero.x - u.x, hero.y - u.y) > (LEASH[id] || 4)) { u.target = null; S.advance(battle, u, [hero.x, hero.y]); return true; }
    // di norma colpisce il bersaglio dell'eroe
    if (!u.prefer && !u.spec.preferHeroes && hero.target && S.validTarget(u, hero.target) && u.target !== hero.target) {
      u.target = hero.target; u.path = null; u.state.engaged = false; u.seen = battle.wallVersion;
    }
    return false;
  };
  for (const id of ['lassi', 'electro-owl', 'mighty-yak', 'unicorn', 'frosty', 'diggy', 'poison-lizard', 'phoenix', 'spirit-fox', 'angry-jelly', 'sneezy', 'greedy-raven'])
    B[id] = {step: petStep};
  S.hooks.spawn.push((battle, u) => {
    const id = u.spec.id, row = u.row;
    if (id === 'mighty-yak' && row.damageVsWalls) u.state.wallMult = row.damageVsWalls / row.damagePerHit;
    if (id === 'sneezy') u.state.onHit = [];
    if (id === 'greedy-raven') u.spec = {...u.spec, preferMult: 5}, u.prefer = 'resource';
    if (id === 'diggy') {
      u.tunnels = true;
      u.state.onArrive = [(b, v, t) => b.status(t, 'stun', {frozen: true}, row.stunDuration || 3)];
    }
    if (id === 'angry-jelly') b_angry(battle, u);
    // l'uovo non è un bersaglio; nei file di gioco risulta come "seconda unità", qui è la fenice stessa
    if (id === 'phoenix') { u.spec = {...u.spec, split: null}; u.state.hidden = true; }
  });
  const b_angry = (battle, pet) => battle.later(0.1, () => {
    const hero = pet.state.owner;
    if (!hero) return;
    battle.status(hero, 'jelly', {angry: true}, pet.row.brainwashDuration || 30);
  });
  S.hooks.step.push(battle => {
    for (const u of battle.units) {
      if (u.dead || u.spec.id !== 'sneezy') continue;
      if (u.state.owner && !u.state.owner.dead) continue;
      if (battle.time >= (u.state.nextBooger || 0)) {
        u.state.nextBooger = battle.time + H.boogerEvery;
        u.state.boogers = (u.state.boogers || 0) + 1;
        if (u.state.boogers <= (u.spec.maxBoogersSummoned || 6)) S.spawnAround(battle, u, 'AirSpawnerPetSpawn', 1, 1);
      }
    }
  });

  /* ---------- macchine d'assedio ---------- */

  S.Battle.prototype.deploySiege = function (id, x, y, opts = {}) {
    const u = this.deploy(id, x, y, opts);
    if (u) u.state.cargo = opts.cargo || [];
    return u;
  };
  S.hooks.spawn.push((battle, u) => {
    const id = u.spec.id;
    if (u.kind !== 'siege') return;
    u.state.cargo = u.state.cargo || [];
    if (id === 'wall-wrecker' || id === 'log-launcher' || id === 'battle-blimp') u.prefer = 'townhall';
    if (id === 'wall-wrecker') { u.state.wallMult = (u.row.damageVsWalls || 0) / (u.row.damagePerHit || 1) || 10; u.state.wallDps = (u.row.damageVsWalls || 8000) / u.every; }
    if (id === 'log-launcher') { u.state.wallMult = (u.row.damageVsWalls || 0) / (u.row.damagePerHit || 1) || 4; u.state.wallDps = (u.row.damageVsWalls || 2000) / u.every; }
    if (id === 'battle-drill') u.state.onArrive = [(b, v) => {     // sbuca stordendo quello che ha intorno
      for (const t of S.buildingsNear(b, v.x, v.y, H.drillStunRadius, t => !t.wall)) b.status(t, 'stun', {frozen: true}, H.drillStun);
    }];
    const impact = (v, t) => [Math.min(Math.max(v.x, t.left + S.INSET), t.left + t.size - S.INSET),
                              Math.min(Math.max(v.y, t.top + S.INSET), t.top + t.size - S.INSET)];
    if (id === 'stone-slammer') {       // masso: pieno in 1 cella (x25 sui muri), onda più debole fino a 3
      const rule = H.slammer;
      u.state.wallMult = rule.walls;
      u.state.onAttack = [(b, v, t) => {
        if (t.type !== 'building') return;
        const [x, y] = impact(v, t);
        for (const w of b.buildings) {
          const d = S.rectDistance(x, y, w, w.wall ? 0 : S.INSET);
          if (!w.dead && !w.hidden && d > rule.inner && d <= rule.outer)
            b.damage(w, v.hit * v.mod.dmg * rule.ring * (w.wall ? rule.walls : 1), v, 'splash');
        }
      }];
    }
    if (id === 'flame-flinger') {       // ogni lancio lascia il terreno in fiamme
      const rule = H.flinger;
      u.state.wallMult = rule.wallMult;
      u.state.onAttack = [(b, v, t) => {
        if (t.type !== 'building') return;
        const [x, y] = impact(v, t);
        b.later(hypot(x - v.x, y - v.y) / (v.spec.projectile || 5), () =>
          S.burnZone(b, v, x, y, rule.radius, v.row.flameMaxDps || 100, rule.time, {ramp: true, wallMult: rule.fireWallMult}));
      }];
    }
  });
  /* chi punta il Municipio si autodistrugge quando lo ha abbattuto */
  S.hooks.destroyed.push((battle, b) => {
    if (b.code !== 'TH') return;
    for (const u of battle.units)
      if (!u.dead && u.kind === 'siege' && u.prefer === 'townhall' && S.reach(u.x, u.y, b) <= 3) battle.later(0, () => battle.killUnit(u));
  });
  /* mongolfiera da battaglia: vola al Municipio sganciando bombe; quando ci arriva si distrugge e libera il carico */
  B['battle-blimp'] = {
    step(b, u) {
      const goal = b.buildings.find(v => v.code === 'TH' && S.targetable(v)) || nearestBuilding(b, u.x, u.y);
      if (!goal) { u.moving = false; return true; }
      const st = u.state;
      st.bombs = st.bombs ?? (u.spec.attacks || 20);
      if (st.bombs > 0 && b.time >= (st.nextBomb ?? u.born + u.every)) {
        st.nextBomb = b.time + u.every; st.bombs--;
        const radius = u.spec.splash || 3;
        S.area(b, u, u.x, u.y, radius, u.hit * u.mod.dmg, {targets: 'ground'});
        b.fx('blast', {x: u.x, y: u.y, r: radius}, 0.4);
      }
      if (hypot(goal.x - u.x, goal.y - u.y) <= 0.8) { b.killUnit(u); return true; }
      u.target = goal;
      S.advance(b, u, [goal.x, goal.y]);
      return true;
    },
  };
  /* lancia tronchi: avanza verso il Municipio e intanto fa rotolare tronchi davanti a sé */
  const rollLog = (b, u, aim) => {
    const d = hypot(aim.x - u.x, aim.y - u.y) || 1, dx = (aim.x - u.x) / d, dy = (aim.y - u.y) / d;
    const length = u.range + (u.spec.pierce?.extra || 19), half = u.spec.pierce?.radius || 1.2, close = u.spec.damage2Radius || 1;
    const onLine = (x, y, extra) => {
      const along = (x - u.x) * dx + (y - u.y) * dy;
      return along >= -0.2 && along <= length && Math.abs((x - u.x) * dy - (y - u.y) * dx) <= half + extra;
    };
    const near = u.row.pointBlankDamage || u.spec.damage2 || u.hit;
    for (const v of b.buildings) {
      if (v.dead || v.hidden) continue;
      const pointBlank = S.rectDistance(u.x, u.y, v, v.wall ? 0 : S.INSET) <= close;
      if (!pointBlank && !onLine(v.x, v.y, v.size / 2 - 0.25)) continue;
      b.damage(v, (pointBlank ? near : u.hit * (v.wall ? u.state.wallMult || 1 : 1)) * u.mod.dmg, u, 'splash');
    }
    for (const v of b.units)
      if (!v.dead && v.side !== u.side && !v.flying && onLine(v.x, v.y, 0.3)) b.damage(v, u.hit * u.mod.dmg, u, 'splash');
    b.fx('shot', {x: u.x, y: u.y, tx: u.x + dx * length, ty: u.y + dy * length, friendly: true}, 0.3);
  };
  B['log-launcher'] = {
    step(b, u) {
      const goal = b.buildings.find(v => v.code === 'TH' && S.targetable(v)) || nearestBuilding(b, u.x, u.y);
      if (!goal) { u.moving = false; return true; }
      if (u.target !== goal || u.seen !== b.wallVersion) {
        u.target = goal; u.seen = b.wallVersion; u.path = S.route(b, u, [goal])?.path || null;
      }
      const wall = S.blocker(b, u);
      const ahead = u.path?.length ? u.path[Math.min(4, u.path.length - 1)] : null;
      const aim = wall || (ahead ? {x: ahead[0], y: ahead[1]} : goal);
      u.state.reload = (u.state.reload ?? u.every * 0.5) - DT * u.mod.rate;
      if (u.state.reload <= 0) { u.state.reload += u.every; rollLog(b, u, aim); }
      if (wall || S.reach(u.x, u.y, goal) <= Math.max(u.range, 0.6)) u.moving = false; else S.advance(b, u);
      return true;
    },
  };
  const unpack = cargo => (cargo || []).flatMap(c => Array(c.count || 1).fill({id: c.id, level: c.level}));
  B['siege-barracks'] = {      // escono P.E.K.K.A, stregoni e poi le truppe del castello; dura 30 secondi
    step(b, u) {
      u.moving = false;
      const st = u.state;
      if (!st.queue) {
        const own = (id, count) => Array(count).fill({id, level: u.row.troopLevel});
        st.queue = [...own('pekka', u.row.pekkasSpawned || 1), ...own('wizard', u.row.wizardsSpawned || 8), ...unpack(st.cargo)];
      }
      if (st.queue.length && b.time >= (st.next ?? u.born + 1)) {
        st.next = b.time + H.barracksEvery;
        const c = st.queue.shift();
        S.spawnAround(b, u, c.id, 1, 1.5, {level: c.level});
      }
      if (b.time - u.born >= (u.spec.lifetime || 30)) b.killUnit(u);
      return true;
    },
  };
  /* lanciatore di truppe e carro volante: barili lanciati a intervalli */
  const barrels = every => ({
    step(b, u) {
      const st = u.state;
      st.left = st.left ?? (u.row.barrelCount || 5);
      if (st.left > 0 && b.time >= (st.next ?? u.born + every)) {
        st.next = b.time + every; st.left--;
        const ids = {barbarians: 'barbarian', archers: 'archer', giants: 'giant', wallBreakers: 'wall-breaker', minions: 'minion', balloons: 'balloon', babyDragons: 'baby-dragon'};
        let where = u;
        const t = u.target;                            // il carro volante lascia i barili sopra la difesa che punta
        if (u.speed > 0 && t && !t.dead && t.type === 'building' && S.reach(u.x, u.y, t) <= u.range + 1)
          where = {x: t.x, y: t.y + t.size / 2 + 0.5, side: 'attack', hall: u.hall};
        if (u.speed === 0) {                           // il lanciatore tira dove c'è l'esercito
          const army = b.units.filter(v => !v.dead && v.side === 'attack' && v !== u);
          if (army.length) where = {x: army.reduce((n, v) => n + v.x, 0) / army.length, y: army.reduce((n, v) => n + v.y, 0) / army.length, side: 'attack', hall: u.hall};
        }
        for (const [key, count] of Object.entries(u.row.troopsSpawnedPerBarrel || {}))
          if (ids[key]) S.spawnAround(b, where, ids[key], count, 1, {level: u.row.troopLevel || u.row.troopLevels?.[key]});
        // in ogni barile anche una truppa del castello del clan
        if (!st.unpacked) { st.unpacked = true; st.cargo = unpack(st.cargo); }
        const extra = st.cargo.shift();
        if (extra) S.spawnAround(b, where, extra.id, 1, 1, {level: extra.level});
      }
      if (u.speed === 0) { u.moving = false; if (st.left <= 0) b.killUnit(u); return true; }
      return false;
    },
  });
  B['troop-launcher'] = barrels(H.launcherEvery);
  B['sky-wagon'] = barrels(H.skyEvery);

  S.hooks.death.push((battle, u) => {
    if (u.kind !== 'siege' || u.state.silent) return;
    const row = u.row;
    if (u.spec.id === 'stone-slammer' && row.damageWhenDestroyedHitbox2) {
      const {inner, outer} = H.slammer;       // al centro il valore più alto, intorno il più basso
      strikeBuildings(battle, u, u.x, u.y, inner, row.damageWhenDestroyedHitbox2);
      for (const v of battle.buildings) {
        const d = S.rectDistance(u.x, u.y, v, 0);
        if (!v.dead && !v.hidden && d > inner && d <= outer) battle.damage(v, row.damageWhenDestroyedHitbox1, u, 'ability');
      }
    } else if (row.damageWhenDestroyed) strikeBuildings(battle, u, u.x, u.y, u.spec.deathRadius || 3, row.damageWhenDestroyed);
    let k = 0;
    for (const c of u.state.queue || u.state.cargo || []) for (let i = 0; i < (c.count || 1); i++, k++) {
      const [x, y] = S.around(u, 1 + (k % 3) * 0.4, k, 8);
      const v = battle.spawn(c.id, x, y, 'attack', {level: c.level});
      if (v) battle.deployedSpace += 0;
    }
  });

  /* ---------- squadre del Municipio 19 (note di rilascio) ---------- */

  // gli identificativi iniziano per "squad-": non devono coincidere con quelli delle truppe
  // le coppie sono i valori dell'abilità al livello 2 e 3 della squadra (note di rilascio del TH19)
  const SQUADS = S.SQUADS = {
    'squad-barch': {name: 'Barch', housing: 15, troops: [['barbarian', 15], ['archer', 15]], resist: [6, 5]},
    'squad-giant-wizard': {name: 'Giganti e stregoni', housing: 25, troops: [['giant', 3], ['wizard', 5]], resist: [5, 4]},
    'squad-wall-breaker': {name: 'Spaccamuro', housing: 8, troops: [['wall-breaker', 5]], invisible: [3, 4]},
    'squad-minion': {name: 'Sgherri', housing: 12, troops: [['minion', 8]], resist: [3, 2]},
    'squad-balloon': {name: 'Mongolfiere', housing: 16, troops: [['balloon', 4]], trapSense: [15, 20]},
    'squad-golem-witch': {name: 'Golem e streghe', housing: 55, troops: [['golem', 1], ['witch', 4]], resist: [3, 2]},
    'squad-hog-rider': {name: 'Domatori', housing: 48, troops: [['hog-rider', 12]], trapSense: [30, 40]},
    'squad-miner': {name: 'Minatori', housing: 48, troops: [['miner', 10]], trapSense: [30, 40]},
    'squad-healer': {name: 'Guaritrici', housing: 70, troops: [['balloon', 1], ['healer', 5]], shielded: [2, 3]},
    'squad-pekka-titan': {name: 'P.E.K.K.A e titano', housing: 46, housingMax: 44, troops: [['pekka', 1], ['electro-titan', 1]], focus: true},
    'squad-dragon': {name: 'Draghi', housing: 85, troops: [['dragon', 2], ['dragon-rider', 2]], shielded: [2, 3]},
    'squad-baby-dragon': {name: 'Cuccioli di drago', housing: 26, housingMax: 24, troops: [['baby-dragon', 3]], tantrum: true},
  };
  S.Battle.prototype.deploySquad = function (id, x, y, opts = {}) {
    const squad = SQUADS[id];
    if (!squad || this.over || !this.canDeploy(x, y)) return null;
    // sotto il TH19 le squadre sono al livello 1, che non ha abilità
    const level = opts.level || (this.attackerTH >= 19 ? 3 : 1);
    const tier = level >= 3 ? 1 : level === 2 ? 0 : -1, has = tier >= 0;
    const group = {id, resist: has ? squad.resist?.[tier] : 0, tantrum: has && !!squad.tantrum};
    this.deployedSpace += level >= 3 && squad.housingMax ? squad.housingMax : squad.housing;
    const members = [];
    let k = 0;
    squad.troops.forEach(([troop, count], wave) => this.later(wave * 0.8, () => {
      for (let i = 0; i < count; i++, k++) {
        const v = this.spawn(troop, x + Math.cos(k * 2.4) * (0.2 + (k % 4) * 0.25), y + Math.sin(k * 2.4) * (0.2 + (k % 4) * 0.25), 'attack');
        if (!v) continue;
        members.push(v);
        v.state.squad = group;
        if (has && squad.invisible) this.status(v, 'stealthStart', {invisible: true}, squad.invisible[tier]);
        if (has && squad.shielded) this.status(v, 'shieldStart', {untouchable: true}, squad.shielded[tier]);
        if (has && squad.trapSense) v.state.trapSense = squad.trapSense[tier];
        if (has && squad.focus) v.state.behaviour = (b, u) => {
          const lead = members.find(m => !m.dead);
          if (lead && lead !== u && S.validTarget(u, lead.target) && u.target !== lead.target) { u.target = lead.target; u.path = null; u.seen = b.wallVersion; }
          return false;
        };
      }
    }));
    return members;
  };
  const basicDamage = S.Battle.prototype.damage;
  S.Battle.prototype.damage = function (target, amount, source, kind) {
    if (kind === 'trap' && target?.state?.trapSense) amount *= 1 - target.state.trapSense / 100;
    if (kind === 'trap' && target?.state?.rampage) amount *= 1 - H.rampage.traps;
    if (source && source.state?.resourceFactor && target?.resource) amount *= source.state.resourceFactor;
    return basicDamage.call(this, target, amount, source, kind);
  };

  /* ---------- difensori: castello del clan, eroi in difesa, guardiano ---------- */

  const defender = (battle, id, x, y, opts, leash, wake) => {
    const v = battle.spawn(id, x, y, 'defense', opts);
    if (!v) return null;
    // modificatore di difficoltà: più vita e più danno per eroi e guardiano in difesa (non per le altre truppe)
    const pct = v.kind === 'hero' ? battle.difficulty.defenseHeroes : v.kind === 'guardian' ? battle.difficulty.guardians : 0;
    // la vita si alza subito; il danno passa da fx/mod.dmg (v.hit * mod.dmg), così non si somma due volte
    if (pct) { v.max = v.hp = v.max * (1 + pct / 100); v.fx.difficulty = {dmg: pct, until: Infinity}; battle.refresh(v); }
    v.state.homeX = x; v.state.homeY = y; v.state.leash = leash;
    if (wake) {
      v.state.hidden = false; v.state.asleep = wake;
      v.state.behaviour = (b, u) => {
        if (!u.state.asleep) return false;
        if (b.units.some(t => t.side === 'attack' && S.exposed(t) && hypot(t.x - u.x, t.y - u.y) <= u.state.asleep)) u.state.asleep = 0;
        return !!u.state.asleep;
      };
      // finché dorme non può essere preso di mira
      v.state.sleeping = true;
    }
    return v;
  };
  const exposed = S.exposed;
  S.exposed = u => exposed(u) && !u.state.asleep;

  /* Municipio 19: al primo colpo escono i difensori scelti (barbari se non si indica altro; "none" per nessuno) */
  S.hooks.hit.push((battle, source, target) => {
    if (target.code !== 'TH' || battle.hallOut) return;
    battle.hallOut = true;
    const id = battle.options.defenders?.townHallTroop ?? (battle.defenderTH >= 19 ? 'barbarian' : null);
    const count = H.townHallTroops[id] || 0;
    for (let k = 0; k < count; k++) battle.later(k * 0.1, () => {
      const angle = k * 2.4, d = target.size / 2 + 0.4 + (k % 3) * 0.3;
      defender(battle, id, target.x + Math.cos(angle) * d, target.y + Math.sin(angle) * d, {}, H.townHallLeash);
    });
  });

  S.setup.push((battle, layout) => {
    const d = battle.options.defenders || {};
    const castle = battle.buildings.find(b => b.code === 'CC');
    if (castle && d.castle?.length) {
      battle.castleQueue = d.castle.flatMap(c => Array(c.count || 1).fill(c));
      battle.castle = castle;
    }
    // eroi in difesa: quelli riconosciuti negli stendardi, oppure indicati nelle opzioni
    const banners = (battle.decor || []).filter(o => o.code === 'HB' && battle.db.heroes[o.variant]);
    const chosen = d.heroes || (d.noHeroes ? [] : banners.map(o => ({id: o.variant, x: o.x, y: o.y})));
    const hall = battle.buildings.find(b => b.code === 'TH') || {x: 22, y: 22};
    chosen.forEach((h, i) => {
      const id = typeof h === 'string' ? h : h.id;
      defender(battle, id, h.x ?? hall.x + 3 + i, h.y ?? hall.y + 3, {level: h.level}, battle.spec(id)?.searchRadius || 10, H.defendingHeroWake);
    });
    // guardiano nel santuario: la variante riconosciuta oppure quella indicata
    const shrine = battle.buildings.find(b => b.code === 'GU');
    const name = d.guardian || shrine?.variant;
    const spec = name && battle.db.guardians[name];
    if (shrine && spec) defender(battle, name, shrine.x + 2, shrine.y, {level: d.guardianLevel}, spec.searchRadius || spec.patrolRadius || 12, spec.triggerRadius || 12);
    else if (shrine) battle.notes.add('guardiano non indicato: il santuario è vuoto');
  });

  S.hooks.step.push(battle => {
    const q = battle.castleQueue;
    if (!q || !q.length) return;
    const c = battle.castle;
    if (!battle.castleAwake) battle.castleAwake = c.dead || battle.units.some(u => u.side === 'attack' && S.exposed(u) && hypot(u.x - c.x, u.y - c.y) <= S.CONST.castleRadius);
    if (!battle.castleAwake || battle.time < (battle.castleNext || 0)) return;
    battle.castleNext = battle.time + (c.dead ? 0 : H.castleSpawnEvery);
    do {
      const t = q.shift();
      defender(battle, t.id, c.x + (q.length % 3 - 1) * 0.6, c.y + c.size / 2 + 0.3, {level: t.level});
    } while (c.dead && q.length);
  });

  S.hooks.destroyed.push((battle, b) => {
    if (b.code !== 'TH') return;
    for (const u of battle.units) if (!u.dead && u.spec.id === 'smasher') {
      const sp = u.spec;
      battle.status(u, 'soreLoser', {dmg: sp.rageDamageIncrease || 60, speed: (sp.rageSpeedIncrease || 12) / 8}, 1e9);
    }
  });
  S.hooks.death.push((battle, u) => {
    if (u.spec.id === 'smasher' && u.side === 'defense')
      battle.zones.push(S.rageZone(battle, u.x, u.y, 4, {dmg: u.spec.rageDamageIncrease || 60, speed: 1}, 10, 'defense'));
  });
})(globalThis.CocSim);
